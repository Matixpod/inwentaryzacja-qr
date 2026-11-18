import type { Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { getEquipmentHistory, listAuditEvents } from '@/server/services/audit-log';
import { createDepartment } from '@/server/services/dictionaries';
import { assignEquipment, installEquipment } from '@/server/services/equipment-ops';
import { scanInSession, undoScan } from '@/server/services/scanning';
import { createSession } from '@/server/services/sessions';
import { acceptTicket, createTicket } from '@/server/services/tickets';
import { updateUser } from '@/server/services/users';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeEquipment, makeRoom, makeUser } from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let admin: Actor;
let tech: Actor;
let anna: User;
let tomek: User;
let laptop: Equipment;
let monitor: Equipment;
let room: string;

beforeEach(async () => {
  await resetDb();
  setIdentityProvider(new FakeIdentityProvider());
  admin = actorOf(await makeUser({ role: 'ADMIN', firstName: 'Adam', lastName: 'Admin' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN', firstName: 'Tomasz', lastName: 'Technik' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik' });
  room = (await makeRoom({ name: '2.14' })).id;
  laptop = await makeEquipment({ name: 'Laptop', inventoryNumber: 'IT/0001' });
  monitor = await makeEquipment({ name: 'Monitor', inventoryNumber: 'IT/0002' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: room, offsite: false, conditionOut: 'ok' });
  await installEquipment(tech, { equipmentId: monitor.id, roomId: room });
  await createDepartment(admin, { name: 'Nowy dział' });
  await updateUser(admin, anna.id, { firstName: 'Anna', lastName: 'Nowak', departmentId: null });
});

const code = (c: string) => ({ code: c });
const types = async (f: Parameters<typeof listAuditEvents>[1]) => (await listAuditEvents(admin, f)).items.map((i) => i.type);

describe('listAuditEvents', () => {
  it('historia globalna tylko Admin; filtr typu i dat działa', async () => {
    await expect(listAuditEvents(tech, {})).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(listAuditEvents(actorOf(anna), {})).rejects.toMatchObject(code('FORBIDDEN'));

    const all = await listAuditEvents(admin, {});
    expect(all.total).toBe(4);
    expect(all.items.map((i) => i.type)).toEqual(['ADMIN_CHANGE', 'ADMIN_CHANGE', 'INSTALL', 'ASSIGN']);

    expect(await types({ types: ['ASSIGN', 'INSTALL'] })).toEqual(['INSTALL', 'ASSIGN']);
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    expect(await types({ from: tomorrow })).toEqual([]);
    expect(await types({ to: yesterday })).toEqual([]);
    expect(await types({ from: yesterday, to: tomorrow })).toHaveLength(4);
  });

  it('każdy wpis ma opis obiektu i odnośnik tam, gdzie to możliwe', async () => {
    const { items } = await listAuditEvents(admin, {});
    const assign = items.find((i) => i.type === 'ASSIGN');
    expect(assign).toMatchObject({
      entityType: 'EQUIPMENT', entityId: laptop.id, entityLabel: 'IT/0001 · Laptop', href: `/sprzet/${laptop.id}`,
      actor: 'Tomasz Technik', label: 'Przypisanie',
    });
    expect(assign?.change).toContain('W magazynie → Wydany');
    expect(assign?.change).toContain('posiadacz: — → Anna Nowak');
    const userEdit = items.find((i) => i.entityType === 'USER');
    expect(userEdit).toMatchObject({ entityLabel: 'Anna Nowak', href: null });
    expect(items.find((i) => i.entityType === 'DEPARTMENT')).toMatchObject({ entityLabel: 'Nowy dział' });
  });

  it('filtr sprzętu i osoby: osoba jako aktor lub jako obiekt zmiany', async () => {
    expect(await types({ equipmentId: laptop.id })).toEqual(['ASSIGN']);
    // Anna niczego nie zrobiła, ale jej konto zostało zmienione.
    expect(await types({ userId: anna.id })).toEqual(['ADMIN_CHANGE']);
    expect((await types({ userId: tech.id })).sort()).toEqual(['ASSIGN', 'INSTALL']);
  });

  it('stronicowanie: 50 wpisów na stronę, total liczy wszystkie', async () => {
    await prisma.auditEvent.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({ type: 'ADMIN_CHANGE' as const, entityType: 'CATEGORY' as const, entityId: `c${i}` })),
    });
    const first = await listAuditEvents(admin, {});
    expect(first.total).toBe(64);
    expect(first.items).toHaveLength(50);
    expect((await listAuditEvents(admin, { page: 2 })).items).toHaveLength(14);
    expect((await listAuditEvents(admin, { page: 99 })).items).toEqual([]);
  });
});

describe('getEquipmentHistory', () => {
  it('historia sprzętu zawiera zdarzenia z sesji i zgłoszeń dotyczące tego sprzętu', async () => {
    const ticket = await createTicket(actorOf(anna), { equipmentId: laptop.id, type: 'LOSS', description: 'zgubiony' });
    await acceptTicket(tech, ticket.id);
    const session = await createSession(tech, { name: 'Sesja', scope: 'ROOMS', roomIds: [room], memberIds: [tomek.id] });
    const scan = await scanInSession(actorOf(tomek), session.id, { rawText: monitor.qrCode, roomId: room, manual: false });
    await undoScan(actorOf(tomek), scan.scanId);
    await scanInSession(actorOf(tomek), session.id, { rawText: laptop.qrCode, roomId: room, manual: false });

    const laptopHistory = await getEquipmentHistory(tech, laptop.id);
    expect(laptopHistory.map((h) => h.type)).toEqual(['SESSION_SCAN', 'TICKET_ACCEPTED', 'TICKET_CREATED', 'ASSIGN']);
    expect(laptopHistory[1].change).toContain('Wydany → Zagubiony');
    expect(laptopHistory[0].change).toContain('Nadwyżka'); // zagubiony sprzęt nie jest na liście sesji

    const monitorHistory = await getEquipmentHistory(admin, monitor.id);
    expect(monitorHistory.map((h) => h.type)).toEqual(['SCAN_UNDONE', 'SESSION_SCAN', 'INSTALL']);
    // Skany innego sprzętu z tej samej sesji nie trafiają do historii.
    expect(monitorHistory.filter((h) => h.type === 'SESSION_SCAN')).toHaveLength(1);
  });

  it('tylko Admin i Technik; nieistniejący sprzęt → NOT_FOUND', async () => {
    await expect(getEquipmentHistory(actorOf(anna), laptop.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getEquipmentHistory(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});
