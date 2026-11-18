import type { Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import {
  assignEquipment,
  disposeEquipment,
  installEquipment,
  moveEquipment,
  retireEquipment,
  returnEquipment,
  transferEquipment,
  uninstallEquipment,
  unretireEquipment,
} from '@/server/services/equipment-ops';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeCategory, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let anna: User;
let marek: User;
let room214: string;
let room215: string;
let laptop: Equipment; // MOBILE, IN_STOCK, Magazyn
let monitor: Equipment; // STATIONARY, IN_STOCK, Magazyn

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak' });
  room214 = (await makeRoom({ name: '2.14' })).id;
  room215 = (await makeRoom({ name: '2.15' })).id;
  laptop = await makeEquipment({ categoryId: (await makeCategory({ mobility: 'MOBILE' })).id });
  monitor = await makeEquipment({ categoryId: (await makeCategory({ mobility: 'STATIONARY' })).id });
});

const code = (c: string) => ({ code: c });
const fresh = (id: string) => prisma.equipment.findUniqueOrThrow({ where: { id } });
const assignToAnna = (equipmentId = laptop.id) =>
  assignEquipment(tech, { equipmentId, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'sprawny, z zasilaczem' });

/** Otwarta sesja inwentaryzacyjna z podanym sprzętem na liście oczekiwanej. */
async function openSessionWith(equipment: Equipment) {
  return prisma.inventorySession.create({
    data: {
      name: 'Sesja', scope: 'ROOMS', createdById: tech.id,
      expected: { create: { equipmentId: equipment.id, expectedRoomId: equipment.roomId, optional: false } },
    },
  });
}

describe('assignEquipment', () => {
  it('przypisanie: ASSIGNED, posiadacz, Assignment z P/RRRR/001 i PENDING', async () => {
    const a = await assignToAnna();
    expect(a).toMatchObject({
      equipmentId: laptop.id, userId: anna.id, endedAt: null, conditionOut: 'sprawny, z zasilaczem',
      offsite: false, confirmation: 'PENDING', issuedById: tech.id,
    });
    expect(a.protocolNumber).toMatch(/^P\/\d{4}\/001$/);
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
  });

  it('zapisuje dokładnie jeden wpis ASSIGN ze stanem przed i po', async () => {
    const a = await assignToAnna();
    const events = await prisma.auditEvent.findMany({ where: { entityType: 'EQUIPMENT', entityId: laptop.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'ASSIGN', actorId: tech.id });
    expect(events[0].before).toEqual({ status: 'IN_STOCK', roomId: 'room_warehouse', holderId: null });
    expect(events[0].after).toEqual({ status: 'ASSIGNED', roomId: room214, holderId: anna.id });
    expect(events[0].context).toMatchObject({ assignmentId: a.id });
  });

  it('bez wskazania pomieszczenia sprzęt zostaje tam, gdzie był', async () => {
    await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, offsite: false, conditionOut: 'sprawny' });
    expect((await fresh(laptop.id)).roomId).toBe('room_warehouse');
  });

  it('„poza siedzibą” ustawia lokalizację systemową dla sprzętu mobilnego', async () => {
    const a = await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, offsite: true, conditionOut: 'sprawny' });
    expect(a.offsite).toBe(true);
    expect((await fresh(laptop.id)).roomId).toBe('room_offsite');
  });

  it('przypisanie „poza siedzibą” monitora (STATIONARY) → VALIDATION', async () => {
    await expect(
      assignEquipment(tech, { equipmentId: monitor.id, userId: anna.id, offsite: true, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('VALIDATION'));
    expect(await fresh(monitor.id)).toMatchObject({ status: 'IN_STOCK', holderId: null });
  });

  it('pomieszczenie „Poza siedzibą” bez zaznaczenia opcji → VALIDATION', async () => {
    await expect(
      assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: 'room_offsite', offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('VALIDATION'));
  });

  it('przypisanie z IN_USE działa bez pośredniego demontażu', async () => {
    await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
    await assignToAnna(monitor.id);
    expect(await fresh(monitor.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id });
  });

  it('przypisanie dezaktywowanej osobie lub audytorowi → VALIDATION', async () => {
    const off = await makeUser({ isActive: false });
    const auditor = await makeUser({ role: 'AUDITOR' });
    for (const userId of [off.id, auditor.id]) {
      await expect(
        assignEquipment(tech, { equipmentId: laptop.id, userId, offsite: false, conditionOut: 'sprawny' }),
      ).rejects.toMatchObject(code('VALIDATION'));
    }
    await expect(
      assignEquipment(tech, { equipmentId: laptop.id, userId: 'brak', offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('pusty opis stanu → VALIDATION; nieistniejący sprzęt → NOT_FOUND', async () => {
    await expect(
      assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, offsite: false, conditionOut: '  ' }),
    ).rejects.toMatchObject(code('VALIDATION'));
    await expect(
      assignEquipment(tech, { equipmentId: 'brak', userId: anna.id, offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('wydanego sprzętu nie można przypisać ponownie; USER nie przypisuje', async () => {
    await assignToAnna();
    await expect(
      assignEquipment(tech, { equipmentId: laptop.id, userId: marek.id, offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('INVALID_TRANSITION'));
    await expect(
      assignEquipment(actorOf(anna), { equipmentId: monitor.id, userId: anna.id, offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('przypisanie sprzętu w otwartej sesji → LOCKED_BY_SESSION; po zamknięciu działa', async () => {
    const session = await openSessionWith(laptop);
    await expect(assignToAnna()).rejects.toMatchObject(code('LOCKED_BY_SESSION'));
    await expect(assignToAnna(monitor.id)).resolves.toBeDefined(); // spoza listy sesji
    await prisma.inventorySession.update({ where: { id: session.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await expect(assignToAnna()).resolves.toBeDefined();
  });

  it('równoległe przypisanie tego samego sprzętu dwóm osobom: jedno OK, drugie INVALID_TRANSITION', async () => {
    const input = (userId: string) => ({ equipmentId: laptop.id, userId, offsite: false, conditionOut: 'sprawny' });
    const r = await Promise.allSettled([
      assignEquipment(tech, input(anna.id)),
      assignEquipment(admin, input(marek.id)),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const rejected = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject(code('INVALID_TRANSITION'));
    expect(await prisma.assignment.count({ where: { endedAt: null } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { type: 'ASSIGN' } })).toBe(1);
  });
});

describe('transferEquipment', () => {
  it('przekazanie kończy stare przypisanie i tworzy nowe z nowym protokołem', async () => {
    const first = await assignToAnna();
    const second = await transferEquipment(tech, {
      equipmentId: laptop.id, userId: marek.id, roomId: room215, offsite: false, conditionOut: 'sprawny, rysa na obudowie',
    });
    expect(second.protocolNumber).toMatch(/^P\/\d{4}\/002$/);
    expect(second).toMatchObject({ userId: marek.id, endedAt: null, confirmation: 'PENDING' });
    const ended = await prisma.assignment.findUniqueOrThrow({ where: { id: first.id } });
    expect(ended.endedAt).not.toBeNull();
    expect(ended.conditionIn).toBe('sprawny, rysa na obudowie');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: marek.id, roomId: room215 });
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'TRANSFER' } });
    expect(ev.before).toMatchObject({ holderId: anna.id });
    expect(ev.after).toMatchObject({ holderId: marek.id });
    expect(ev.context).toMatchObject({ assignmentId: second.id, reason: 'Anna Kowalska → Marek Nowak' });
  });

  it('przekazanie tej samej osobie → VALIDATION; sprzętu z magazynu → INVALID_TRANSITION', async () => {
    await assignToAnna();
    await expect(
      transferEquipment(tech, { equipmentId: laptop.id, userId: anna.id, offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('VALIDATION'));
    await expect(
      transferEquipment(tech, { equipmentId: monitor.id, userId: marek.id, offsite: false, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('INVALID_TRANSITION'));
  });
});

describe('returnEquipment', () => {
  it('zwrot: IN_STOCK, Magazyn, holder null, numer protokołu zwrotu', async () => {
    const a = await assignToAnna();
    const returned = await returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'sprawny' });
    expect(returned.id).toBe(a.id);
    expect(returned.endedAt).not.toBeNull();
    expect(returned.conditionIn).toBe('sprawny');
    expect(returned.returnProtocolNumber).toMatch(/^P\/\d{4}\/002$/);
    expect(await fresh(laptop.id)).toMatchObject({ status: 'IN_STOCK', holderId: null, roomId: 'room_warehouse' });
    expect(await prisma.assignment.count({ where: { endedAt: null } })).toBe(0);
  });

  it('zwrot do wskazanego pomieszczenia; „Poza siedzibą” → VALIDATION', async () => {
    await assignToAnna();
    await expect(
      returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'sprawny', roomId: 'room_offsite' }),
    ).rejects.toMatchObject(code('VALIDATION'));
    await returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'sprawny', roomId: room215 });
    expect((await fresh(laptop.id)).roomId).toBe(room215);
  });

  it('po zwrocie sprzęt można wydać ponownie', async () => {
    await assignToAnna();
    await returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'sprawny' });
    await expect(
      assignEquipment(tech, { equipmentId: laptop.id, userId: marek.id, offsite: false, conditionOut: 'sprawny' }),
    ).resolves.toMatchObject({ userId: marek.id });
    expect(await prisma.assignment.count({ where: { equipmentId: laptop.id } })).toBe(2);
  });
});

describe('moveEquipment', () => {
  it('przeniesienie zmienia tylko pomieszczenie', async () => {
    await assignToAnna();
    await moveEquipment(tech, { equipmentId: laptop.id, roomId: room215 });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room215 });
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'MOVE' } });
    expect(ev.before).toMatchObject({ roomId: room214 });
    expect(ev.after).toMatchObject({ roomId: room215, status: 'ASSIGNED' });
  });

  it('to samo pomieszczenie → VALIDATION', async () => {
    await expect(moveEquipment(tech, { equipmentId: laptop.id, roomId: 'room_warehouse' })).rejects.toMatchObject(code('VALIDATION'));
  });

  it('„Poza siedzibą” tylko dla sprzętu mobilnego z posiadaczem', async () => {
    await expect(moveEquipment(tech, { equipmentId: laptop.id, roomId: 'room_offsite' })).rejects.toMatchObject(code('VALIDATION'));
    await assignToAnna(monitor.id);
    await expect(moveEquipment(tech, { equipmentId: monitor.id, roomId: 'room_offsite' })).rejects.toMatchObject(code('VALIDATION'));
    await assignToAnna();
    await moveEquipment(tech, { equipmentId: laptop.id, roomId: 'room_offsite' });
    expect((await fresh(laptop.id)).roomId).toBe('room_offsite');
  });

  it('sprzęt W użyciu nie trafia do Magazynu przez przeniesienie', async () => {
    await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
    await expect(moveEquipment(tech, { equipmentId: monitor.id, roomId: 'room_warehouse' })).rejects.toMatchObject(code('VALIDATION'));
    await moveEquipment(tech, { equipmentId: monitor.id, roomId: room215 });
    expect(await fresh(monitor.id)).toMatchObject({ status: 'IN_USE', roomId: room215 });
  });
});

describe('installEquipment / uninstallEquipment', () => {
  it('instalacja: IN_USE we wskazanym pomieszczeniu, bez posiadacza', async () => {
    await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
    expect(await fresh(monitor.id)).toMatchObject({ status: 'IN_USE', roomId: room214, holderId: null });
    expect(await prisma.auditEvent.count({ where: { type: 'INSTALL' } })).toBe(1);
  });

  it('instalacja w Magazynie lub „Poza siedzibą” → VALIDATION; w Serwisie IT dozwolona', async () => {
    await expect(installEquipment(tech, { equipmentId: monitor.id, roomId: 'room_warehouse' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(installEquipment(tech, { equipmentId: monitor.id, roomId: 'room_offsite' })).rejects.toMatchObject(code('VALIDATION'));
    await installEquipment(tech, { equipmentId: monitor.id, roomId: 'room_service' });
    expect((await fresh(monitor.id)).status).toBe('IN_USE');
  });

  it('demontaż: IN_STOCK, domyślnie Magazyn', async () => {
    await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
    await uninstallEquipment(tech, { equipmentId: monitor.id });
    expect(await fresh(monitor.id)).toMatchObject({ status: 'IN_STOCK', roomId: 'room_warehouse' });
    expect(await prisma.auditEvent.count({ where: { type: 'UNINSTALL' } })).toBe(1);
  });
});

describe('likwidacja', () => {
  it('oznaczenie do likwidacji i cofnięcie (tylko Admin) do Magazynu', async () => {
    await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
    await retireEquipment(tech, monitor.id);
    expect(await fresh(monitor.id)).toMatchObject({ status: 'TO_DISPOSE', roomId: room214 });
    await expect(unretireEquipment(tech, monitor.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await unretireEquipment(admin, monitor.id);
    expect(await fresh(monitor.id)).toMatchObject({ status: 'IN_STOCK', roomId: 'room_warehouse' });
  });

  it('wydanego sprzętu nie można oznaczyć do likwidacji', async () => {
    await assignToAnna();
    await expect(retireEquipment(tech, laptop.id)).rejects.toMatchObject(code('INVALID_TRANSITION'));
  });

  it('likwidacja tylko Admin; z DISPOSED nie ma wyjścia', async () => {
    await retireEquipment(tech, monitor.id);
    await expect(disposeEquipment(tech, monitor.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await disposeEquipment(admin, monitor.id);
    expect((await fresh(monitor.id)).status).toBe('DISPOSED');
    await expect(unretireEquipment(admin, monitor.id)).rejects.toMatchObject(code('INVALID_TRANSITION'));
    await expect(assignToAnna(monitor.id)).rejects.toMatchObject(code('INVALID_TRANSITION'));
    await expect(moveEquipment(admin, { equipmentId: monitor.id, roomId: room214 })).rejects.toMatchObject(code('INVALID_TRANSITION'));
  });

  it('likwidacja zagubionego sprzętu kończy przypisanie i czyści posiadacza', async () => {
    const a = await assignToAnna();
    await prisma.equipment.update({ where: { id: laptop.id }, data: { status: 'LOST' } });
    await disposeEquipment(admin, laptop.id);
    expect(await fresh(laptop.id)).toMatchObject({ status: 'DISPOSED', holderId: null });
    expect((await prisma.assignment.findUniqueOrThrow({ where: { id: a.id } })).endedAt).not.toBeNull();
  });

  it('nie likwiduje sprzętu z otwartym zgłoszeniem', async () => {
    await prisma.equipment.update({ where: { id: laptop.id }, data: { status: 'LOST' } });
    await prisma.ticket.create({
      data: { number: 'Z/2026/001', equipmentId: laptop.id, type: 'LOSS', stage: 'ACCEPTED', description: 'Zaginął', reporterId: anna.id },
    });
    await expect(disposeEquipment(admin, laptop.id)).rejects.toMatchObject(code('VALIDATION'));
    expect((await fresh(laptop.id)).status).toBe('LOST');
  });
});

describe('blokada sesji i historia', () => {
  it('otwarta sesja blokuje przekazanie, zwrot, przeniesienie, instalację i oznaczenie do likwidacji', async () => {
    await assignToAnna();
    await openSessionWith(await fresh(laptop.id));
    await openSessionWith(monitor);
    const locked = code('LOCKED_BY_SESSION');
    await expect(transferEquipment(tech, { equipmentId: laptop.id, userId: marek.id, offsite: false, conditionOut: 'ok' })).rejects.toMatchObject(locked);
    await expect(returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'ok' })).rejects.toMatchObject(locked);
    await expect(moveEquipment(tech, { equipmentId: laptop.id, roomId: room215 })).rejects.toMatchObject(locked);
    await expect(installEquipment(tech, { equipmentId: monitor.id, roomId: room214 })).rejects.toMatchObject(locked);
    await expect(retireEquipment(tech, monitor.id)).rejects.toMatchObject(locked);
  });

  it('każda operacja zapisuje dokładnie jeden wpis historii z before i after', async () => {
    await assignToAnna();
    await moveEquipment(tech, { equipmentId: laptop.id, roomId: room215 });
    await transferEquipment(tech, { equipmentId: laptop.id, userId: marek.id, offsite: false, conditionOut: 'ok' });
    await returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'ok' });
    await installEquipment(tech, { equipmentId: laptop.id, roomId: room214 });
    await uninstallEquipment(tech, { equipmentId: laptop.id });
    await retireEquipment(tech, laptop.id);
    await unretireEquipment(admin, laptop.id);
    await retireEquipment(tech, laptop.id);
    await disposeEquipment(admin, laptop.id);

    const events = await prisma.auditEvent.findMany({ where: { entityId: laptop.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.type)).toEqual([
      'ASSIGN', 'MOVE', 'TRANSFER', 'RETURN', 'INSTALL', 'UNINSTALL', 'RETIRE', 'UNRETIRE', 'RETIRE', 'DISPOSE',
    ]);
    for (const e of events) {
      expect(e.before).toEqual({ status: expect.any(String), roomId: expect.any(String), holderId: expect.toBeOneOf([expect.any(String), null]) });
      expect(e.after).toEqual({ status: expect.any(String), roomId: expect.any(String), holderId: expect.toBeOneOf([expect.any(String), null]) });
    }
    // Stan „po” jednego wpisu jest stanem „przed” następnego: łańcuch bez luk.
    for (let i = 1; i < events.length; i += 1) expect(events[i].before).toEqual(events[i - 1].after);
  });

  it('nieudana operacja nie zostawia wpisu ani numeru protokołu', async () => {
    await expect(
      assignEquipment(tech, { equipmentId: monitor.id, userId: anna.id, offsite: true, conditionOut: 'sprawny' }),
    ).rejects.toMatchObject(code('VALIDATION'));
    expect(await prisma.auditEvent.count()).toBe(0);
    expect(await prisma.counter.count()).toBe(0);
  });
});
