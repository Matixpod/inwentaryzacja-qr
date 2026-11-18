import type { Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import {
  assignEquipment, installEquipment, moveEquipment, retireEquipment, returnEquipment,
} from '@/server/services/equipment-ops';
import {
  addMember, buildExpectedList, createSession, getSessionFormOptions, listSessions,
} from '@/server/services/sessions';
import { createTicket } from '@/server/services/tickets';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let anna: User; // Księgowość
let marek: User; // Programiści
let tomek: User; // Administracja, członek zespołu
let accounting: string;
let developers: string;
let room214: string;
let room215: string;
let laptopAnna: Equipment; // MOBILE, wydany Annie, 2.14
let monitor: Equipment; // STATIONARY, w użyciu, 2.14
let laptopMarek: Equipment; // MOBILE, wydany Markowi, Poza siedzibą
let spare: Equipment; // IN_STOCK, Magazyn

beforeEach(async () => {
  await resetDb();
  accounting = (await makeDepartment({ name: 'Księgowość' })).id;
  developers = (await makeDepartment({ name: 'Programiści' })).id;
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska', departmentId: accounting });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak', departmentId: developers });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik' });
  const building = await makeBuilding({ name: 'Biurowiec A' });
  room214 = (await makeRoom({ name: '2.14', buildingId: building.id })).id;
  room215 = (await makeRoom({ name: '2.15', buildingId: building.id })).id;
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;
  const stationary = (await makeCategory({ mobility: 'STATIONARY' })).id;

  laptopAnna = await makeEquipment({ categoryId: mobile, name: 'Laptop Anny' });
  monitor = await makeEquipment({ categoryId: stationary, name: 'Monitor' });
  // Zagubiona drukarka zapisana w 2.14: nie jest oczekiwana.
  await makeEquipment({ categoryId: stationary, name: 'Drukarka', roomId: room214, status: 'LOST' });
  laptopMarek = await makeEquipment({ categoryId: mobile, name: 'Laptop Marka' });
  spare = await makeEquipment({ categoryId: stationary, name: 'Monitor zapasowy' });
  await assignEquipment(tech, { equipmentId: laptopAnna.id, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'sprawny' });
  await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
  await assignEquipment(tech, { equipmentId: laptopMarek.id, userId: marek.id, offsite: true, conditionOut: 'sprawny' });
});

const code = (c: string) => ({ code: c });
const roomsSession = (roomIds = [room214], over: Partial<{ name: string; memberIds: string[] }> = {}) =>
  createSession(tech, { name: 'Pokój 2.14, listopad 2026', scope: 'ROOMS', roomIds, memberIds: [tomek.id], ...over });
const expectedOf = (sessionId: string) =>
  prisma.expectedItem.findMany({ where: { sessionId }, orderBy: { equipment: { name: 'asc' } }, include: { equipment: true } });

describe('buildExpectedList', () => {
  it('ROOMS: laptop Anny w 2.14 jest nieobowiązkowy, monitor obowiązkowy, LOST pominięty', async () => {
    const list = await prisma.$transaction((tx) => buildExpectedList(tx, { scope: 'ROOMS', roomIds: [room214] }));
    expect(list.sort((a, b) => a.equipmentId.localeCompare(b.equipmentId))).toEqual(
      [
        { equipmentId: laptopAnna.id, expectedRoomId: room214, holderId: anna.id, optional: true },
        { equipmentId: monitor.id, expectedRoomId: room214, holderId: null, optional: false },
      ].sort((a, b) => a.equipmentId.localeCompare(b.equipmentId)),
    );
  });

  it('ROOMS: sprzęt stacjonarny z posiadaczem jest obowiązkowy; zlikwidowany pominięty', async () => {
    const desktop = await makeEquipment({ name: 'Komputer stacjonarny' });
    await assignEquipment(tech, { equipmentId: desktop.id, userId: anna.id, roomId: room215, offsite: false, conditionOut: 'ok' });
    await makeEquipment({ name: 'Stary skaner', roomId: room215, status: 'DISPOSED' });
    const list = await prisma.$transaction((tx) => buildExpectedList(tx, { scope: 'ROOMS', roomIds: [room215] }));
    expect(list).toEqual([{ equipmentId: desktop.id, expectedRoomId: room215, holderId: anna.id, optional: false }]);
  });

  it('DEPARTMENT: obejmuje laptop Marka „Poza siedzibą”', async () => {
    const list = await prisma.$transaction((tx) => buildExpectedList(tx, { scope: 'DEPARTMENT', departmentId: developers }));
    expect(list).toEqual([
      { equipmentId: laptopMarek.id, expectedRoomId: 'room_offsite', holderId: marek.id, optional: false },
    ]);
  });
});

describe('createSession', () => {
  it('zakłada sesję: zakres, zespół, zamrożona lista i wpis w rejestrze', async () => {
    const session = await roomsSession([room214], { memberIds: [tomek.id, anna.id] });
    expect(session).toMatchObject({
      name: 'Pokój 2.14, listopad 2026', scope: 'ROOMS', status: 'OPEN', createdById: tech.id, departmentId: null,
    });
    expect((await prisma.sessionRoom.findMany({ where: { sessionId: session.id } })).map((r) => r.roomId)).toEqual([room214]);
    expect((await prisma.sessionMember.findMany({ where: { sessionId: session.id } })).map((m) => m.userId).sort())
      .toEqual([tomek.id, anna.id].sort());
    expect((await expectedOf(session.id)).map((e) => [e.equipment.name, e.optional])).toEqual([
      ['Laptop Anny', true], ['Monitor', false],
    ]);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { entityType: 'SESSION', entityId: session.id } });
    expect(event).toMatchObject({
      type: 'SESSION_OPENED', actorId: tech.id,
      after: { name: 'Pokój 2.14, listopad 2026', scope: 'ROOMS', expected: 2 },
    });
  });

  it('sesja działu zapisuje dział i nie ma pokoi', async () => {
    const session = await createSession(admin, {
      name: 'Programiści', scope: 'DEPARTMENT', departmentId: developers, memberIds: [tomek.id],
    });
    expect(session).toMatchObject({ scope: 'DEPARTMENT', departmentId: developers });
    expect(await prisma.sessionRoom.count({ where: { sessionId: session.id } })).toBe(0);
    expect((await expectedOf(session.id)).map((e) => e.equipment.name)).toEqual(['Laptop Marka']);
  });

  it('nakładające się sesje → CONFLICT', async () => {
    await roomsSession([room214]);
    // Ten sam pokój.
    await expect(roomsSession([room214, room215], { name: 'Druga' })).rejects.toMatchObject(code('CONFLICT'));
    // Dział, którego sprzęt stoi w pokoju objętym pierwszą sesją (laptop Anny).
    await expect(createSession(tech, { name: 'Księgowość', scope: 'DEPARTMENT', departmentId: accounting, memberIds: [tomek.id] }))
      .rejects.toMatchObject(code('CONFLICT'));
    // Rozłączny zakres działa.
    await expect(createSession(tech, { name: 'Programiści', scope: 'DEPARTMENT', departmentId: developers, memberIds: [tomek.id] }))
      .resolves.toMatchObject({ status: 'OPEN' });
    expect(await prisma.inventorySession.count()).toBe(2);
  });

  it('dwie jednoczesne sesje o tym samym zakresie: powstaje jedna', async () => {
    const results = await Promise.allSettled([roomsSession([room214]), roomsSession([room214], { name: 'Równoległa' })]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: code('CONFLICT') });
    expect(await prisma.inventorySession.count()).toBe(1);
  });

  it('po zamknięciu sesji ten sam zakres można spisać ponownie', async () => {
    const first = await roomsSession();
    await prisma.inventorySession.update({ where: { id: first.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await expect(roomsSession([room214], { name: 'Grudzień' })).resolves.toMatchObject({ status: 'OPEN' });
  });

  it('po założeniu przypisanie sprzętu z listy → LOCKED_BY_SESSION; sprzęt spoza listy działa', async () => {
    await roomsSession();
    await expect(returnEquipment(tech, { equipmentId: laptopAnna.id, conditionIn: 'sprawny' }))
      .rejects.toMatchObject(code('LOCKED_BY_SESSION'));
    await expect(moveEquipment(tech, { equipmentId: monitor.id, roomId: room215 }))
      .rejects.toMatchObject(code('LOCKED_BY_SESSION'));
    await expect(retireEquipment(tech, monitor.id)).rejects.toMatchObject(code('LOCKED_BY_SESSION'));

    await expect(assignEquipment(tech, { equipmentId: spare.id, userId: anna.id, roomId: room215, offsite: false, conditionOut: 'ok' }))
      .resolves.toMatchObject({ userId: anna.id });
    // Zgłoszenia działają mimo blokady (§9.2 p. 4).
    await expect(createTicket(actorOf(anna), { equipmentId: laptopAnna.id, type: 'FAILURE', description: 'pęknięty ekran' }))
      .resolves.toMatchObject({ stage: 'NEW' });
  });

  it('lista jest zamrożona: przeniesienie spoza sesji do pokoju sesji nie dopisuje pozycji', async () => {
    const session = await roomsSession();
    await installEquipment(tech, { equipmentId: spare.id, roomId: room214 });
    expect((await expectedOf(session.id)).map((e) => e.equipment.name)).toEqual(['Laptop Anny', 'Monitor']);
    // Dopisany sprzęt nie jest też zablokowany.
    await expect(moveEquipment(tech, { equipmentId: spare.id, roomId: room215 })).resolves.toBeUndefined();
  });

  it('walidacja: nazwa, pokoje, zespół, pusty zakres', async () => {
    await expect(roomsSession([room214], { name: '  ' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(roomsSession([])).rejects.toMatchObject(code('VALIDATION'));
    await expect(roomsSession([room214], { memberIds: [] })).rejects.toMatchObject(code('VALIDATION'));
    // Pusty pokój: nie ma czego spisywać.
    await expect(roomsSession([room215])).rejects.toMatchObject(code('VALIDATION'));
    await expect(roomsSession(['nie-ma'])).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(createSession(tech, { name: 'X', scope: 'DEPARTMENT', departmentId: 'nie-ma', memberIds: [tomek.id] }))
      .rejects.toMatchObject(code('NOT_FOUND'));
    expect(await prisma.inventorySession.count()).toBe(0);
  });

  it('pokój „Poza siedzibą” nie może być w zakresie → VALIDATION', async () => {
    await expect(roomsSession([room214, 'room_offsite'])).rejects.toMatchObject(code('VALIDATION'));
  });

  it('członkowie: aktywni, dowolna rola; nieaktywny i nieistniejący odrzuceni', async () => {
    const auditor = await makeUser({ role: 'AUDITOR' });
    const session = await roomsSession([room214], { memberIds: [auditor.id, tomek.id, tomek.id] });
    expect(await prisma.sessionMember.count({ where: { sessionId: session.id } })).toBe(2);
    await prisma.inventorySession.update({ where: { id: session.id }, data: { status: 'CLOSED', closedAt: new Date() } });

    const inactive = await makeUser({ isActive: false });
    await expect(roomsSession([room214], { memberIds: [inactive.id] })).rejects.toMatchObject(code('VALIDATION'));
    await expect(roomsSession([room214], { memberIds: ['nie-ma'] })).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('USER nie zakłada sesji', async () => {
    await expect(createSession(actorOf(anna), { name: 'S', scope: 'ROOMS', roomIds: [room214], memberIds: [tomek.id] }))
      .rejects.toMatchObject(code('FORBIDDEN'));
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(createSession(auditor, { name: 'S', scope: 'ROOMS', roomIds: [room214], memberIds: [tomek.id] }))
      .rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('addMember', () => {
  it('dodaje członka do otwartej sesji i zapisuje zdarzenie', async () => {
    const session = await roomsSession();
    await addMember(tech, session.id, marek.id);
    expect((await prisma.sessionMember.findMany({ where: { sessionId: session.id } })).map((m) => m.userId).sort())
      .toEqual([tomek.id, marek.id].sort());
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'SESSION_MEMBER_ADDED' } });
    expect(event).toMatchObject({ entityType: 'SESSION', entityId: session.id, actorId: tech.id, after: { userId: marek.id } });
  });

  it('już członek → CONFLICT; nieaktywny → VALIDATION; sesja zamknięta → VALIDATION', async () => {
    const session = await roomsSession();
    await expect(addMember(tech, session.id, tomek.id)).rejects.toMatchObject(code('CONFLICT'));
    const inactive = await makeUser({ isActive: false });
    await expect(addMember(tech, session.id, inactive.id)).rejects.toMatchObject(code('VALIDATION'));
    await prisma.inventorySession.update({ where: { id: session.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await expect(addMember(tech, session.id, marek.id)).rejects.toMatchObject(code('VALIDATION'));
  });

  it('USER → FORBIDDEN; nieistniejąca sesja → NOT_FOUND', async () => {
    const session = await roomsSession();
    await expect(addMember(actorOf(tomek), session.id, marek.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(addMember(tech, 'nie-ma', marek.id)).rejects.toMatchObject(code('NOT_FOUND'));
  });
});

describe('listSessions', () => {
  it('Technik i Admin widzą wszystkie; pozostali tylko te, w których są członkami', async () => {
    const a = await roomsSession();
    const b = await createSession(admin, { name: 'Programiści', scope: 'DEPARTMENT', departmentId: developers, memberIds: [anna.id] });

    const all = await listSessions(tech);
    expect(all.map((s) => s.name)).toEqual(['Programiści', 'Pokój 2.14, listopad 2026']);
    expect(all.find((s) => s.id === a.id)).toMatchObject({
      scope: 'ROOMS', status: 'OPEN', scopeLabel: 'Biurowiec A / 2.14', expected: 2, members: 1,
    });
    expect(all.find((s) => s.id === b.id)).toMatchObject({ scope: 'DEPARTMENT', scopeLabel: 'Dział: Programiści', expected: 1 });

    expect((await listSessions(actorOf(tomek))).map((s) => s.id)).toEqual([a.id]);
    expect((await listSessions(actorOf(anna))).map((s) => s.id)).toEqual([b.id]);
    expect(await listSessions(actorOf(marek))).toEqual([]);
  });
});

describe('getSessionFormOptions', () => {
  it('pokoje bez „Poza siedzibą”, działy i aktywne osoby; tylko dla obsługi', async () => {
    const options = await getSessionFormOptions(tech);
    expect(options.rooms.map((r) => r.label)).toEqual(
      expect.arrayContaining(['Biurowiec A / 2.14', 'Biurowiec A / 2.15', 'Magazyn', 'Serwis IT']),
    );
    expect(options.rooms.map((r) => r.label)).not.toContain('Poza siedzibą');
    expect(options.departments.map((d) => d.label)).toEqual(['Księgowość', 'Programiści']);
    expect(options.people.map((p) => p.id)).toContain(tomek.id);
    await expect(getSessionFormOptions(actorOf(anna))).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('osoby o tym samym imieniu i nazwisku są rozróżnione adresem e-mail', async () => {
    const twin = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik', email: 'drugi.tomasz@firma.test' });
    const labels = (await getSessionFormOptions(tech)).people;
    expect(labels.find((p) => p.id === twin.id)?.label).toBe('Wójcik Tomasz · drugi.tomasz@firma.test');
    expect(labels.find((p) => p.id === tomek.id)?.label).toBe(`Wójcik Tomasz · ${tomek.email}`);
    // Osoba bez imiennika zostaje bez adresu.
    expect(labels.find((p) => p.id === anna.id)?.label).toBe('Kowalska Anna (Księgowość)');
  });
});
