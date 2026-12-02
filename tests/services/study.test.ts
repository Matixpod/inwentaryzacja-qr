import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { createStudy, getStudyStation, listStudySessions } from '@/server/services/study';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeUser } from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let user: Actor;

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  user = actorOf(await makeUser({ role: 'USER' }));
});

const roomsOf = async (sessionId: string) => {
  const rows = await prisma.sessionRoom.findMany({ where: { sessionId }, include: { room: true }, orderBy: { room: { name: 'asc' } } });
  return rows.map((r) => r.room);
};

describe('createStudy', () => {
  it('zakłada budynek, trzy pomieszczenia, 66 pozycji i otwartą sesję dla A i B z obsługą w zespole', async () => {
    const session = await createStudy(admin, 'mp');
    expect(session.name).toBe('Badanie MP');
    expect(session.status).toBe('OPEN');

    const building = await prisma.building.findFirstOrThrow({ where: { name: 'Badanie MP' }, include: { rooms: true } });
    expect(building.rooms.map((r) => r.name).sort()).toEqual(['A', 'B', 'C']);
    expect(await prisma.equipment.count({ where: { inventoryNumber: { startsWith: 'BAD-MP/' } } })).toBe(66);
    expect((await roomsOf(session.id)).map((r) => r.name)).toEqual(['A', 'B']);
    expect(await prisma.expectedItem.count({ where: { sessionId: session.id } })).toBe(60);

    const members = await prisma.sessionMember.findMany({ where: { sessionId: session.id } });
    expect(members.map((m) => m.userId).sort()).toEqual([admin.id, tech.id].sort());
  });

  it('zapisuje utworzenie sprzętu w rejestrze zdarzeń', async () => {
    await createStudy(admin, 'MP');
    const item = await prisma.equipment.findFirstOrThrow({ where: { inventoryNumber: 'BAD-MP/A/01' } });
    expect(await prisma.auditEvent.count({ where: { entityType: 'EQUIPMENT', entityId: item.id } })).toBe(1);
  });

  it('jest dostępne tylko dla Admina', async () => {
    await expect(createStudy(tech, 'MP')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createStudy(user, 'MP')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('odrzuca niepoprawny kod i kod już użyty', async () => {
    await expect(createStudy(admin, 'm p')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createStudy(admin, 'ZADLUGI')).rejects.toMatchObject({ code: 'VALIDATION' });
    await createStudy(admin, 'MP');
    await expect(createStudy(admin, 'MP')).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('pozwala założyć badania dla kilku osób jednocześnie', async () => {
    await createStudy(admin, 'MP');
    await createStudy(admin, 'KM');
    expect((await listStudySessions(tech)).map((s) => s.name)).toEqual(['Badanie KM', 'Badanie MP']);
  });
});

describe('listStudySessions i getStudyStation', () => {
  it('lista zawiera otwarte sesje badania z pomieszczeniami; inne role nie mają dostępu', async () => {
    const session = await createStudy(admin, 'MP');
    const list = await listStudySessions(tech);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: session.id, name: 'Badanie MP' });
    expect(list[0].rooms.map((r) => r.name)).toEqual(['A', 'B']);
    await expect(listStudySessions(user)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('stanowisko: 28 pozycji z listy i 3 spoza niej, po trzy na ekran, z kodem pomieszczenia', async () => {
    const session = await createStudy(admin, 'MP');
    const [roomA, roomB] = await roomsOf(session.id);
    const a = await getStudyStation(tech, session.id, roomA.id);
    expect(a.sessionName).toBe('Badanie MP');
    expect(a.room).toMatchObject({ name: 'A', qrCode: roomA.qrCode });

    expect(a.sheet).toHaveLength(30);
    expect(a.sheet[0]).toEqual({ inventoryNumber: 'BAD-MP/A/01', name: 'Laptop Dell Latitude 5450' });

    const shown = a.stations.flat();
    expect(shown).toHaveLength(31);
    expect(a.stations).toHaveLength(11);
    expect(shown.every((i) => /^[A-Z0-9]{7}$/.test(i.qrCode))).toBe(true);
    expect(a.key.missing).toHaveLength(2);
    expect(a.key.missing.every((n) => n.startsWith('BAD-MP/A/'))).toBe(true);
    expect(a.key.surplus).toEqual(['BAD-MP/C/01', 'BAD-MP/C/02', 'BAD-MP/C/03']);
    const numbers = shown.map((i) => i.inventoryNumber);
    expect(numbers.filter((n) => n.startsWith('BAD-MP/A/'))).toHaveLength(28);
    for (const n of a.key.missing) expect(numbers).not.toContain(n);

    const b = await getStudyStation(tech, session.id, roomB.id);
    expect(b.key.surplus).toEqual(['BAD-MP/C/04', 'BAD-MP/C/05', 'BAD-MP/C/06']);
    // Układ jest stały: odświeżenie strony nie zmienia stanowisk.
    expect(await getStudyStation(tech, session.id, roomA.id)).toEqual(a);
  });

  it('odmawia innym rolom i nie zna pomieszczeń spoza sesji', async () => {
    const session = await createStudy(admin, 'MP');
    const [roomA] = await roomsOf(session.id);
    await expect(getStudyStation(user, session.id, roomA.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(getStudyStation(tech, session.id, 'room_warehouse')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(getStudyStation(tech, 'brak', roomA.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
