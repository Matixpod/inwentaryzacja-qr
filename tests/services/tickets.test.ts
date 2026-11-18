import type { Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { assignEquipment, disposeEquipment, installEquipment, moveEquipment } from '@/server/services/equipment-ops';
import { getMyEquipment } from '@/server/services/my-equipment';
import {
  acceptTicket,
  closeTicket,
  createAcceptedLossTicket,
  createTicket,
  getTicket,
  getTicketTarget,
  listMyTickets,
  listTicketQueue,
  startRepair,
  startSearch,
} from '@/server/services/tickets';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeCategory, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let anna: User;
let marek: User;
let room214: string;
let room102: string;
let laptop: Equipment; // ASSIGNED: Anna, 2.14
let projector: Equipment; // IN_USE: 1.02, bez posiadacza
let spare: Equipment; // IN_STOCK: Magazyn

const YEAR = new Date().getFullYear();

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN', firstName: 'Tomasz', lastName: 'Technik' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak' });
  room214 = (await makeRoom({ name: '2.14' })).id;
  room102 = (await makeRoom({ name: '1.02' })).id;
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;
  laptop = await makeEquipment({ categoryId: mobile, name: 'Laptop Dell' });
  projector = await makeEquipment({ name: 'Projektor' });
  spare = await makeEquipment({ name: 'Monitor zapasowy' });
  await assignEquipment(tech, {
    equipmentId: laptop.id, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'sprawny',
  });
  await installEquipment(tech, { equipmentId: projector.id, roomId: room102 });
});

const code = (c: string) => ({ code: c });
const fresh = (id: string) => prisma.equipment.findUniqueOrThrow({ where: { id } });
const activeAssignments = (equipmentId: string) => prisma.assignment.count({ where: { equipmentId, endedAt: null } });
const failure = (actor: Actor = actorOf(anna), equipmentId = laptop.id) =>
  createTicket(actor, { equipmentId, type: 'FAILURE', description: 'nie włącza się' });
const loss = (actor: Actor = actorOf(anna), equipmentId = laptop.id) =>
  createTicket(actor, { equipmentId, type: 'LOSS', description: 'zostawiony w pociągu' });
const eventTypes = async (entityType: 'TICKET' | 'EQUIPMENT', entityId: string) =>
  (await prisma.auditEvent.findMany({ where: { entityType, entityId }, orderBy: { id: 'asc' } })).map((e) => e.type);

async function openSessionWith(equipment: Equipment) {
  return prisma.inventorySession.create({
    data: {
      name: 'Sesja', scope: 'ROOMS', createdById: tech.id,
      expected: { create: { equipmentId: equipment.id, expectedRoomId: equipment.roomId, optional: false } },
    },
  });
}

describe('createTicket', () => {
  it('§8.6 krok 1: zgłoszenie awarii jest nowe, sprzęt bez zmian, numer Z/RRRR/001', async () => {
    const ticket = await failure();
    expect(ticket).toMatchObject({
      number: `Z/${YEAR}/001`, type: 'FAILURE', stage: 'NEW', result: null,
      description: 'nie włącza się', reporterId: anna.id, assigneeId: null, prevStatus: null,
    });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
    expect(await eventTypes('TICKET', ticket.id)).toEqual(['TICKET_CREATED']);
    expect(await eventTypes('EQUIPMENT', laptop.id)).toEqual(['ASSIGN', 'TICKET_CREATED']);
  });

  it('opis jest wymagany i ograniczony', async () => {
    await expect(createTicket(actorOf(anna), { equipmentId: laptop.id, type: 'FAILURE', description: '  ' }))
      .rejects.toMatchObject(code('VALIDATION'));
    await expect(createTicket(actorOf(anna), { equipmentId: laptop.id, type: 'FAILURE', description: 'x'.repeat(2001) }))
      .rejects.toMatchObject(code('VALIDATION'));
    expect(await prisma.ticket.count()).toBe(0);
  });

  it('USER nie zgłasza cudzego sprzętu', async () => {
    await expect(failure(actorOf(marek))).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(failure(actorOf(anna), projector.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('Technik i Admin zgłaszają dowolny sprzęt, także bez posiadacza', async () => {
    expect((await failure(tech, projector.id)).reporterId).toBe(tech.id);
    expect((await loss(admin, spare.id)).reporterId).toBe(admin.id);
  });

  it('drugie otwarte zgłoszenie na ten sam sprzęt → CONFLICT', async () => {
    await failure();
    await expect(loss()).rejects.toMatchObject(code('CONFLICT'));
    await expect(failure(tech)).rejects.toMatchObject(code('CONFLICT'));
    expect(await prisma.ticket.count()).toBe(1);
  });

  it('dwa jednoczesne zgłoszenia: powstaje jedno', async () => {
    const results = await Promise.allSettled([failure(), loss(tech)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: code('CONFLICT') });
    expect(await prisma.ticket.count()).toBe(1);
  });

  it('po zamknięciu można założyć kolejne zgłoszenie', async () => {
    const first = await failure();
    await closeTicket(tech, first.id, 'UNFOUNDED');
    expect((await failure()).number).toBe(`Z/${YEAR}/002`);
  });

  it('zlikwidowany i wycofany sprzęt → VALIDATION', async () => {
    await prisma.equipment.update({ where: { id: spare.id }, data: { status: 'DISPOSED' } });
    await expect(failure(tech, spare.id)).rejects.toMatchObject(code('VALIDATION'));
    await prisma.equipment.update({ where: { id: spare.id }, data: { status: 'TO_DISPOSE' } });
    await expect(failure(tech, spare.id)).rejects.toMatchObject(code('VALIDATION'));
  });

  it('nieistniejący sprzęt → NOT_FOUND; AUDITOR → FORBIDDEN', async () => {
    await expect(failure(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(failure(auditor)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('awaria (§8.6)', () => {
  it('krok 2: Technik bierze zgłoszenie na siebie, sprzęt bez zmian', async () => {
    const ticket = await failure();
    const accepted = await acceptTicket(tech, ticket.id);
    expect(accepted).toMatchObject({ stage: 'ACCEPTED', assigneeId: tech.id, prevStatus: null });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
    expect(await eventTypes('TICKET', ticket.id)).toEqual(['TICKET_CREATED', 'TICKET_ACCEPTED']);
  });

  it('krok 3a: rozwiązane na miejscu zamyka zgłoszenie, sprzęt bez zmian', async () => {
    const ticket = await failure();
    await acceptTicket(tech, ticket.id);
    const closed = await closeTicket(tech, ticket.id, 'RESOLVED_ON_SITE');
    expect(closed).toMatchObject({ stage: 'CLOSED', result: 'RESOLVED_ON_SITE' });
    expect(closed.closedAt).toBeInstanceOf(Date);
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
  });

  it('awaria: odbiór → IN_REPAIR, Serwis IT, posiadacz Anna; naprawiony → ASSIGNED, Anna, pokój 2.14', async () => {
    const ticket = await failure();
    await acceptTicket(tech, ticket.id);
    const started = await startRepair(tech, ticket.id);
    expect(started).toMatchObject({
      stage: 'IN_PROGRESS', prevStatus: 'ASSIGNED', prevHolderId: anna.id, prevRoomId: room214,
    });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'IN_REPAIR', roomId: 'room_service', holderId: anna.id });
    // Posiadacz nadal widzi sprzęt u siebie, z etapem zgłoszenia.
    expect(await getMyEquipment(actorOf(anna))).toMatchObject([
      { id: laptop.id, status: 'IN_REPAIR', location: 'Serwis IT', openTicket: { stage: 'IN_PROGRESS' } },
    ]);

    const closed = await closeTicket(tech, ticket.id, 'REPAIRED');
    expect(closed).toMatchObject({ stage: 'CLOSED', result: 'REPAIRED' });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', roomId: room214, holderId: anna.id });
    expect(await activeAssignments(laptop.id)).toBe(1);

    expect(await eventTypes('TICKET', ticket.id)).toEqual([
      'TICKET_CREATED', 'TICKET_ACCEPTED', 'TICKET_IN_PROGRESS', 'TICKET_CLOSED',
    ]);
    const history = await prisma.auditEvent.findMany({
      where: { entityType: 'EQUIPMENT', entityId: laptop.id }, orderBy: { id: 'asc' },
    });
    expect(history.map((e) => e.type)).toEqual([
      'ASSIGN', 'TICKET_CREATED', 'TICKET_ACCEPTED', 'TICKET_IN_PROGRESS', 'TICKET_CLOSED',
    ]);
    expect(history[3]).toMatchObject({
      before: { status: 'ASSIGNED', roomId: room214, holderId: anna.id },
      after: { status: 'IN_REPAIR', roomId: 'room_service', holderId: anna.id },
      context: { ticketId: ticket.id },
    });
    expect(history[4]).toMatchObject({
      before: { status: 'IN_REPAIR' },
      after: { status: 'ASSIGNED', roomId: room214, holderId: anna.id },
    });
  });

  it('naprawa sprzętu wspólnego przywraca „W użyciu” w jego sali', async () => {
    const ticket = await failure(tech, projector.id);
    await acceptTicket(tech, ticket.id);
    await startRepair(tech, ticket.id);
    expect(await fresh(projector.id)).toMatchObject({ status: 'IN_REPAIR', roomId: 'room_service', holderId: null });
    await closeTicket(tech, ticket.id, 'REPAIRED');
    expect(await fresh(projector.id)).toMatchObject({ status: 'IN_USE', roomId: room102, holderId: null });
  });

  it('nienaprawialny → TO_DISPOSE, holder null, przypisanie zakończone', async () => {
    const ticket = await failure();
    await acceptTicket(tech, ticket.id);
    await startRepair(tech, ticket.id);
    const closed = await closeTicket(tech, ticket.id, 'UNREPAIRABLE');
    expect(closed).toMatchObject({ stage: 'CLOSED', result: 'UNREPAIRABLE' });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'TO_DISPOSE', holderId: null, roomId: 'room_service' });
    expect(await activeAssignments(laptop.id)).toBe(0);
    expect(await getMyEquipment(actorOf(anna))).toEqual([]);
  });

  it('fałszywy alarm: niezasadne z każdego etapu; po odbiorze przywraca stan', async () => {
    const fromNew = await failure();
    await closeTicket(tech, fromNew.id, 'UNFOUNDED');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });

    const fromAccepted = await failure();
    await acceptTicket(tech, fromAccepted.id);
    await closeTicket(tech, fromAccepted.id, 'UNFOUNDED');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });

    const fromRepair = await failure();
    await acceptTicket(tech, fromRepair.id);
    await startRepair(tech, fromRepair.id);
    await closeTicket(tech, fromRepair.id, 'UNFOUNDED');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
  });
});

describe('zaginięcie (§8.7)', () => {
  it('zaginięcie: LOST dopiero po przyjęciu, nie przy utworzeniu', async () => {
    const ticket = await loss();
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED' });

    const accepted = await acceptTicket(tech, ticket.id);
    expect(accepted).toMatchObject({
      stage: 'ACCEPTED', assigneeId: tech.id, prevStatus: 'ASSIGNED', prevHolderId: anna.id, prevRoomId: room214,
    });
    // Posiadacz zostaje do zamknięcia zgłoszenia (§7.2).
    expect(await fresh(laptop.id)).toMatchObject({ status: 'LOST', holderId: anna.id, roomId: room214 });
    expect(await activeAssignments(laptop.id)).toBe(1);
  });

  it('krok 3: poszukiwania zmieniają tylko etap', async () => {
    const ticket = await loss();
    await acceptTicket(tech, ticket.id);
    const searching = await startSearch(tech, ticket.id);
    expect(searching.stage).toBe('IN_PROGRESS');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'LOST', holderId: anna.id });
  });

  it('odnaleziony przywraca status sprzed zaginięcia', async () => {
    const ticket = await loss();
    await acceptTicket(tech, ticket.id);
    await startSearch(tech, ticket.id);
    const closed = await closeTicket(tech, ticket.id, 'FOUND');
    expect(closed).toMatchObject({ stage: 'CLOSED', result: 'FOUND' });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
    expect(await activeAssignments(laptop.id)).toBe(1);
  });

  it('odnaleziony sprzęt z magazynu wraca jako wolny', async () => {
    const ticket = await loss(tech, spare.id);
    await acceptTicket(tech, ticket.id);
    await closeTicket(tech, ticket.id, 'FOUND');
    expect(await fresh(spare.id)).toMatchObject({ status: 'IN_STOCK', holderId: null, roomId: 'room_warehouse' });
  });

  it('utrata potwierdzona: zostaje LOST, przypisanie zakończone; Admin może zlikwidować', async () => {
    const ticket = await loss();
    await acceptTicket(tech, ticket.id);
    const closed = await closeTicket(tech, ticket.id, 'LOSS_CONFIRMED');
    expect(closed).toMatchObject({ stage: 'CLOSED', result: 'LOSS_CONFIRMED' });
    expect(await fresh(laptop.id)).toMatchObject({ status: 'LOST', holderId: null });
    expect(await activeAssignments(laptop.id)).toBe(0);
    expect(await getMyEquipment(actorOf(anna))).toEqual([]);

    await disposeEquipment(admin, laptop.id);
    expect((await fresh(laptop.id)).status).toBe('DISPOSED');
  });

  it('fałszywy alarm: przed przyjęciem bez zmian, po przyjęciu przywraca stan', async () => {
    const early = await loss();
    await closeTicket(tech, early.id, 'UNFOUNDED');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id });

    const late = await loss();
    await acceptTicket(tech, late.id);
    await closeTicket(tech, late.id, 'UNFOUNDED');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
  });
});

describe('reguły kroków', () => {
  it('niedozwolony wynik dla etapu → VALIDATION', async () => {
    const f = await failure();
    await expect(closeTicket(tech, f.id, 'RESOLVED_ON_SITE')).rejects.toMatchObject(code('VALIDATION')); // NEW
    await expect(closeTicket(tech, f.id, 'REPAIRED')).rejects.toMatchObject(code('VALIDATION'));
    await expect(closeTicket(tech, f.id, 'FOUND')).rejects.toMatchObject(code('VALIDATION')); // wynik zaginięcia
    await acceptTicket(tech, f.id);
    await expect(closeTicket(tech, f.id, 'UNREPAIRABLE')).rejects.toMatchObject(code('VALIDATION')); // ACCEPTED
    await startRepair(tech, f.id);
    await expect(closeTicket(tech, f.id, 'RESOLVED_ON_SITE')).rejects.toMatchObject(code('VALIDATION'));
    await closeTicket(tech, f.id, 'REPAIRED');
    await expect(closeTicket(tech, f.id, 'UNFOUNDED')).rejects.toMatchObject(code('VALIDATION')); // CLOSED

    const l = await loss();
    await expect(closeTicket(tech, l.id, 'FOUND')).rejects.toMatchObject(code('VALIDATION')); // NEW
    await expect(closeTicket(tech, l.id, 'REPAIRED')).rejects.toMatchObject(code('VALIDATION'));
  });

  it('kroki w złym etapie lub dla złego rodzaju → VALIDATION', async () => {
    const f = await failure();
    await expect(startRepair(tech, f.id)).rejects.toMatchObject(code('VALIDATION')); // NEW
    await acceptTicket(tech, f.id);
    await expect(acceptTicket(tech, f.id)).rejects.toMatchObject(code('VALIDATION'));
    await expect(startSearch(tech, f.id)).rejects.toMatchObject(code('VALIDATION')); // awaria
    await closeTicket(tech, f.id, 'RESOLVED_ON_SITE');

    const l = await loss();
    await acceptTicket(tech, l.id);
    await expect(startRepair(tech, l.id)).rejects.toMatchObject(code('VALIDATION')); // zaginięcie
  });

  it('kroki obsługi tylko dla Technika i Admina', async () => {
    const ticket = await failure();
    const user = actorOf(anna);
    await expect(acceptTicket(user, ticket.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(startRepair(user, ticket.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(startSearch(user, ticket.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(closeTicket(user, ticket.id, 'UNFOUNDED')).rejects.toMatchObject(code('FORBIDDEN'));
    expect((await acceptTicket(admin, ticket.id)).assigneeId).toBe(admin.id);
  });

  it('nieistniejące zgłoszenie → NOT_FOUND', async () => {
    await expect(acceptTicket(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(closeTicket(tech, 'nie-ma', 'UNFOUNDED')).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('dwa jednoczesne przyjęcia: jedno przechodzi', async () => {
    const ticket = await loss();
    const results = await Promise.allSettled([acceptTicket(tech, ticket.id), acceptTicket(admin, ticket.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await eventTypes('TICKET', ticket.id)).filter((t) => t === 'TICKET_ACCEPTED')).toHaveLength(1);
  });

  it('sprzęt w naprawie nie przyjmuje zwykłych operacji', async () => {
    const ticket = await failure();
    await acceptTicket(tech, ticket.id);
    await startRepair(tech, ticket.id);
    await expect(moveEquipment(tech, { equipmentId: laptop.id, roomId: room102 }))
      .rejects.toMatchObject(code('INVALID_TRANSITION'));
  });
});

describe('zgłoszenia a inwentaryzacja (§9.2 p. 4)', () => {
  it('zgłoszenie w trakcie sesji działa i oznacza ExpectedItem.changedByTicketId', async () => {
    const session = await openSessionWith(await fresh(laptop.id));
    const item = () => prisma.expectedItem.findFirstOrThrow({ where: { sessionId: session.id } });

    const ticket = await failure();
    await acceptTicket(tech, ticket.id);
    // Samo zgłoszenie nie zmienia sprzętu, więc pozycja nie jest jeszcze oznaczona.
    expect((await item()).changedByTicketId).toBeNull();

    await startRepair(tech, ticket.id);
    expect((await fresh(laptop.id)).status).toBe('IN_REPAIR');
    expect((await item()).changedByTicketId).toBe(ticket.id);
  });

  it('przyjęcie zaginięcia w trakcie sesji też oznacza pozycję', async () => {
    const session = await openSessionWith(await fresh(laptop.id));
    const ticket = await loss();
    await acceptTicket(tech, ticket.id);
    const item = await prisma.expectedItem.findFirstOrThrow({ where: { sessionId: session.id } });
    expect(item.changedByTicketId).toBe(ticket.id);
  });

  it('zamknięta sesja nie jest oznaczana', async () => {
    const session = await openSessionWith(await fresh(laptop.id));
    await prisma.inventorySession.update({ where: { id: session.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    const ticket = await loss();
    await acceptTicket(tech, ticket.id);
    const item = await prisma.expectedItem.findFirstOrThrow({ where: { sessionId: session.id } });
    expect(item.changedByTicketId).toBeNull();
  });
});

describe('createAcceptedLossTicket (akcja korygująca z raportu różnic)', () => {
  it('tworzy przyjęte zgłoszenie zaginięcia powiązane z sesją i ustawia LOST', async () => {
    const session = await prisma.inventorySession.create({
      data: { name: 'Listopad 2026', scope: 'ROOMS', createdById: tech.id, status: 'CLOSED', closedAt: new Date() },
    });
    const ticket = await prisma.$transaction((tx) => createAcceptedLossTicket(tx, tech, laptop.id, session.id));
    expect(ticket).toMatchObject({
      type: 'LOSS', stage: 'ACCEPTED', sessionId: session.id, reporterId: tech.id, assigneeId: tech.id,
      prevStatus: 'ASSIGNED', prevHolderId: anna.id, prevRoomId: room214,
    });
    expect(ticket.description).toContain('Listopad 2026');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'LOST', holderId: anna.id });

    // Odnalezienie działa tak samo jak w zwykłej ścieżce (§7.2).
    await closeTicket(tech, ticket.id, 'FOUND');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
  });

  it('otwarte zgłoszenie na sprzęcie → CONFLICT; USER → FORBIDDEN', async () => {
    const session = await prisma.inventorySession.create({
      data: { name: 'S', scope: 'ROOMS', createdById: tech.id, status: 'CLOSED', closedAt: new Date() },
    });
    await failure();
    await expect(prisma.$transaction((tx) => createAcceptedLossTicket(tx, tech, laptop.id, session.id)))
      .rejects.toMatchObject(code('CONFLICT'));
    await expect(prisma.$transaction((tx) => createAcceptedLossTicket(tx, actorOf(anna), spare.id, session.id)))
      .rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('listy i podgląd', () => {
  it('kolejka: otwarte zgłoszenia, filtr etapu i rodzaju, licznik nowych', async () => {
    const a = await failure();
    const b = await loss(tech, spare.id);
    const c = await failure(tech, projector.id);
    await acceptTicket(tech, b.id);
    await closeTicket(tech, c.id, 'UNFOUNDED');

    const queue = await listTicketQueue(tech, {});
    expect(queue.rows.map((r) => r.number)).toEqual([a.number, b.number]);
    expect(queue.newCount).toBe(1);
    expect(queue.rows[0]).toMatchObject({
      id: a.id, type: 'FAILURE', stage: 'NEW', equipmentName: 'Laptop Dell',
      inventoryNumber: laptop.inventoryNumber, reporter: 'Anna Kowalska', assignee: null,
    });
    expect(queue.rows[1]).toMatchObject({ stage: 'ACCEPTED', assignee: 'Tomasz Technik' });

    expect((await listTicketQueue(tech, { stage: ['CLOSED'] })).rows.map((r) => r.number)).toEqual([c.number]);
    expect((await listTicketQueue(admin, { type: 'LOSS' })).rows.map((r) => r.number)).toEqual([b.number]);
    await expect(listTicketQueue(actorOf(anna), {})).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('Użytkownik widzi zgłoszenia swoje i dotyczące jego sprzętu, nie cudze', async () => {
    const mine = await failure();
    await closeTicket(tech, mine.id, 'UNFOUNDED');
    const byTech = await loss(tech); // Technik zgłasza laptop Anny
    await failure(tech, projector.id);

    expect((await listMyTickets(actorOf(anna))).map((r) => r.number)).toEqual([byTech.number, mine.number]);
    expect(await listMyTickets(actorOf(marek))).toEqual([]);
  });

  it('podgląd: Technik każde; Użytkownik tylko swoje (cudze → NOT_FOUND)', async () => {
    const ticket = await failure();
    await acceptTicket(tech, ticket.id);

    const forTech = await getTicket(tech, ticket.id);
    expect(forTech).toMatchObject({
      number: ticket.number, type: 'FAILURE', stage: 'ACCEPTED', description: 'nie włącza się',
      equipment: { id: laptop.id, name: 'Laptop Dell' },
      reporter: 'Anna Kowalska', assignee: 'Tomasz Technik',
      steps: ['START_REPAIR'], results: ['RESOLVED_ON_SITE', 'UNFOUNDED'],
    });
    expect(forTech.history.map((h) => h.type)).toEqual(['TICKET_ACCEPTED', 'TICKET_CREATED']);

    const forAnna = await getTicket(actorOf(anna), ticket.id);
    expect(forAnna).toMatchObject({ number: ticket.number, steps: [], results: [] });
    await expect(getTicket(actorOf(marek), ticket.id)).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(getTicket(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('posiadacz widzi zgłoszenie założone przez Technika na jego sprzęt, także po utracie', async () => {
    const ticket = await loss(tech);
    await acceptTicket(tech, ticket.id);
    await closeTicket(tech, ticket.id, 'LOSS_CONFIRMED');
    expect((await getTicket(actorOf(anna), ticket.id)).result).toBe('LOSS_CONFIRMED');
  });

  it('formularz zgłoszenia: własny sprzęt tak, cudzy jak nieistniejący', async () => {
    expect(await getTicketTarget(actorOf(anna), laptop.id)).toMatchObject({
      id: laptop.id, name: 'Laptop Dell', inventoryNumber: laptop.inventoryNumber, canReport: true,
    });
    await expect(getTicketTarget(actorOf(anna), projector.id)).rejects.toMatchObject(code('NOT_FOUND'));
    expect((await getTicketTarget(tech, projector.id)).canReport).toBe(true);
    await failure();
    expect((await getTicketTarget(actorOf(anna), laptop.id)).canReport).toBe(false);
  });
});
