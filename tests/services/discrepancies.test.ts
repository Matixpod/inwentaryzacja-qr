import type { Equipment, InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { assignEquipment, installEquipment } from '@/server/services/equipment-ops';
import { getDiscrepancyReport, resolveDiscrepancy, type DiscrepancyLine } from '@/server/services/discrepancies';
import { scanInSession } from '@/server/services/scanning';
import { closeSession, createSession } from '@/server/services/sessions';
import { acceptTicket, closeTicket, createTicket, startRepair } from '@/server/services/tickets';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let tech: Actor;
let anna: User;
let tomek: User;
let room214: string;
let room215: string;
let room300: string;
let laptop: Equipment; // Anny, stacjonarnie w 2.14 → obowiązkowy (kategoria stacjonarna)
let monitor: Equipment; // 2.14
let chair: Equipment; // 2.14
let printer: Equipment; // 2.15
let outsider: Equipment; // 3.00, poza listą
let lost: Equipment; // LOST z otwartym zgłoszeniem, zapisany w 3.00
let writtenOff: Equipment; // LOST po potwierdzonej utracie
let session: InventorySession;

beforeEach(async () => {
  await resetDb();
  setIdentityProvider(new FakeIdentityProvider());
  tech = actorOf(await makeUser({ role: 'TECHNICIAN', firstName: 'Tomasz', lastName: 'Technik' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Nowak' });
  const building = await makeBuilding({ name: 'A' });
  room214 = (await makeRoom({ name: '2.14', buildingId: building.id })).id;
  room215 = (await makeRoom({ name: '2.15', buildingId: building.id })).id;
  room300 = (await makeRoom({ name: '3.00', buildingId: building.id })).id;
  const stationary = (await makeCategory({ mobility: 'STATIONARY' })).id;
  laptop = await makeEquipment({ categoryId: stationary, name: 'Komputer Anny' });
  monitor = await makeEquipment({ categoryId: stationary, name: 'Monitor' });
  chair = await makeEquipment({ categoryId: stationary, name: 'Fotel' });
  printer = await makeEquipment({ categoryId: stationary, name: 'Drukarka' });
  outsider = await makeEquipment({ categoryId: stationary, name: 'Projektor' });
  lost = await makeEquipment({ categoryId: stationary, name: 'Skaner zagubiony' });
  writtenOff = await makeEquipment({ categoryId: stationary, name: 'Tablet spisany' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'ok' });
  for (const [e, roomId] of [[monitor, room214], [chair, room214], [printer, room215], [outsider, room300], [lost, room300], [writtenOff, room300]] as const) {
    await installEquipment(tech, { equipmentId: e.id, roomId });
  }
  // Dwa egzemplarze zagubione przed sesją: jeden z otwartym zgłoszeniem, drugi z potwierdzoną utratą.
  await acceptTicket(tech, (await createTicket(tech, { equipmentId: lost.id, type: 'LOSS', description: 'zniknął' })).id);
  const t = await createTicket(tech, { equipmentId: writtenOff.id, type: 'LOSS', description: 'zniknął' });
  await acceptTicket(tech, t.id);
  await closeTicket(tech, t.id, 'LOSS_CONFIRMED');

  session = await createSession(tech, {
    name: 'Piętro 2', scope: 'ROOMS', roomIds: [room214, room215], memberIds: [tomek.id],
  });
});

const code = (c: string) => ({ code: c });
const fresh = (id: string) => prisma.equipment.findUniqueOrThrow({ where: { id } });
const scan = (rawText: string, roomId = room214, manual = false) =>
  scanInSession(actorOf(tomek), session.id, { rawText, roomId, manual });
const report = () => getDiscrepancyReport(tech, session.id);
const lineFor = async (label: string): Promise<DiscrepancyLine> => {
  const line = (await report()).lines.find((l) => l.label.includes(label));
  if (!line) throw new Error(`Brak pozycji raportu: ${label}`);
  return line;
};
const resolve = (line: DiscrepancyLine, action: Parameters<typeof resolveDiscrepancy>[1]['action'], note?: string) =>
  resolveDiscrepancy(tech, { sessionId: session.id, target: line.target, action, note });

/** Typowy przebieg: monitor zgodny, drukarka w innym pokoju, fotel i komputer nieznalezione, nadwyżki i śmieci. */
async function typicalSession() {
  await scan(monitor.qrCode);
  await scan(printer.qrCode, room214); // OTHER_ROOM
  await scan(outsider.qrCode); // SURPLUS
  await scan(lost.qrCode, room215); // SURPLUS (zagubiony)
  await scan(writtenOff.qrCode, room215); // SURPLUS (utrata potwierdzona)
  await scan('WIFI:S:Biuro;;'); // UNKNOWN_CODE
  await scan(monitor.qrCode, room215); // SUSPICIOUS
  await closeSession(tech, session.id);
}

describe('getDiscrepancyReport', () => {
  it('raport: liczniki, pozycje i dozwolone akcje', async () => {
    await typicalSession();
    const r = await report();
    expect(r.session).toMatchObject({ id: session.id, name: 'Piętro 2', scope: 'ROOMS', members: ['Tomasz Nowak'] });
    expect(r.session.closedAt).toBeInstanceOf(Date);
    expect(r.counts).toEqual({
      MATCH: 1, MATCH_REMOTE: 0, OTHER_ROOM: 1, MISSING: 2, OPTIONAL_NOT_SCANNED: 0,
      SURPLUS: 3, UNKNOWN_CODE: 1, SUSPICIOUS: 1,
    });
    const byKind = (kind: string) => r.lines.filter((l) => l.kind === kind);
    expect(byKind('OTHER_ROOM')).toMatchObject([
      { target: { equipmentId: printer.id }, allowed: ['UPDATE_LOCATION', 'NOTE'] },
    ]);
    expect(byKind('OTHER_ROOM')[0].label).toContain('zapisany w 2.15, znaleziony w 2.14');
    expect(byKind('MISSING').map((l) => l.allowed)).toEqual([
      ['MARK_LOST', 'TO_CLARIFY', 'NOTE'], ['MARK_LOST', 'TO_CLARIFY', 'NOTE'],
    ]);
    expect((await lineFor('Projektor')).allowed).toEqual(['UPDATE_LOCATION', 'NOTE']);
    expect((await lineFor('Skaner zagubiony')).allowed).toEqual(['MARK_FOUND', 'NOTE']);
    expect((await lineFor('Tablet spisany')).allowed).toEqual(['MARK_FOUND', 'NOTE']);
    expect(byKind('UNKNOWN_CODE')[0]).toMatchObject({ allowed: ['NOTE'] });
    expect(byKind('SUSPICIOUS')[0]).toMatchObject({ allowed: ['NOTE'] });
    expect(r.lines.every((l) => l.resolution === undefined)).toBe(true);
  });

  it('raport oznacza pozycje zmienione zgłoszeniem w trakcie sesji i ręcznie wpisane', async () => {
    // Fotel oddany do naprawy w trakcie sesji; drukarka wpisana ręcznie.
    const ticket = await createTicket(tech, { equipmentId: chair.id, type: 'FAILURE', description: 'pęknięty' });
    await acceptTicket(tech, ticket.id);
    await startRepair(tech, ticket.id);
    await scan(printer.inventoryNumber, room214, true);
    await closeSession(tech, session.id);

    const r = await report();
    expect(await lineFor('Fotel')).toMatchObject({ kind: 'MISSING', changedByTicket: ticket.number, manual: false });
    expect(await lineFor('Drukarka')).toMatchObject({ kind: 'OTHER_ROOM', manual: true });
    expect(r.reprintLabels).toEqual([printer.inventoryNumber]);
    // Sprzęt w naprawie nie może zostać oznaczony jako zagubiony (ma otwarte zgłoszenie).
    expect((await lineFor('Fotel')).allowed).toEqual(['TO_CLARIFY', 'NOTE']);
  });

  it('tylko sesje zamknięte; dostęp: obsługa i zespół', async () => {
    await expect(report()).rejects.toMatchObject(code('VALIDATION'));
    await closeSession(tech, session.id);
    await expect(getDiscrepancyReport(actorOf(tomek), session.id)).resolves.toMatchObject({ session: { id: session.id } });
    await expect(getDiscrepancyReport(actorOf(anna), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getDiscrepancyReport(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});

describe('resolveDiscrepancy', () => {
  beforeEach(typicalSession);

  it('UPDATE_LOCATION dla OTHER_ROOM przenosi sprzęt do pokoju, w którym go znaleziono', async () => {
    await resolve(await lineFor('Drukarka'), 'UPDATE_LOCATION');
    expect(await fresh(printer.id)).toMatchObject({ roomId: room214, status: 'IN_USE' });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'CORRECTIVE_ACTION' } });
    expect(event).toMatchObject({
      entityType: 'EQUIPMENT', entityId: printer.id, actorId: tech.id,
      before: { roomId: room215 }, after: { roomId: room214 },
      context: { sessionId: session.id },
    });
    expect((await lineFor('Drukarka')).resolution).toMatchObject({ action: 'UPDATE_LOCATION', by: 'Tomasz Technik' });
    expect((await lineFor('Drukarka')).allowed).toEqual([]);
  });

  it('UPDATE_LOCATION dla nadwyżki przenosi sprzęt do pokoju skanu', async () => {
    await resolve(await lineFor('Projektor'), 'UPDATE_LOCATION');
    expect(await fresh(outsider.id)).toMatchObject({ roomId: room214, status: 'IN_USE' });
  });

  it('MARK_LOST tworzy zgłoszenie zaginięcia ACCEPTED z sessionId i status LOST; posiadacz zostaje', async () => {
    await resolve(await lineFor('Komputer Anny'), 'MARK_LOST');
    expect(await fresh(laptop.id)).toMatchObject({ status: 'LOST', holderId: anna.id });
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { equipmentId: laptop.id } });
    expect(ticket).toMatchObject({
      type: 'LOSS', stage: 'ACCEPTED', sessionId: session.id, reporterId: tech.id,
      prevStatus: 'ASSIGNED', prevHolderId: anna.id, prevRoomId: room214,
    });
    expect((await lineFor('Komputer Anny')).resolution?.action).toBe('MARK_LOST');
  });

  it('TO_CLARIFY zostawia sprzęt bez zmian', async () => {
    await resolve(await lineFor('Fotel'), 'TO_CLARIFY', 'pytamy dział');
    expect(await fresh(chair.id)).toMatchObject({ status: 'IN_USE', roomId: room214 });
    expect((await lineFor('Fotel')).resolution).toMatchObject({ action: 'TO_CLARIFY', note: 'pytamy dział' });
  });

  it('MARK_FOUND dla nadwyżki ze statusem LOST przywraca status i ustawia pokój ze skanu', async () => {
    await resolve(await lineFor('Skaner zagubiony'), 'MARK_FOUND');
    expect(await fresh(lost.id)).toMatchObject({ status: 'IN_USE', roomId: room215, holderId: null });
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { equipmentId: lost.id } });
    expect(ticket).toMatchObject({ stage: 'CLOSED', result: 'FOUND' });
  });

  it('MARK_FOUND po potwierdzonej utracie (brak otwartego zgłoszenia) → IN_STOCK bez posiadacza', async () => {
    await resolve(await lineFor('Tablet spisany'), 'MARK_FOUND');
    expect(await fresh(writtenOff.id)).toMatchObject({ status: 'IN_STOCK', roomId: room215, holderId: null });
  });

  it('NOTE wymaga treści; zamyka pozycję nieznanego kodu i podejrzanego skanu', async () => {
    const unknown = (await report()).lines.find((l) => l.kind === 'UNKNOWN_CODE')!;
    await expect(resolve(unknown, 'NOTE', '  ')).rejects.toMatchObject(code('VALIDATION'));
    await resolve(unknown, 'NOTE', 'kod sieci Wi-Fi z tablicy');
    const suspicious = (await report()).lines.find((l) => l.kind === 'SUSPICIOUS')!;
    await resolve(suspicious, 'NOTE', 'zdublowana naklejka, do wymiany');
    const after = await report();
    expect(after.lines.find((l) => l.kind === 'UNKNOWN_CODE')?.resolution?.note).toBe('kod sieci Wi-Fi z tablicy');
    expect(after.lines.find((l) => l.kind === 'SUSPICIOUS')?.resolution?.action).toBe('NOTE');
    // Zdarzenie bez sprzętu trafia do historii sesji.
    expect(await prisma.auditEvent.count({ where: { type: 'CORRECTIVE_ACTION', entityType: 'SESSION', entityId: session.id } })).toBe(1);
  });

  it('druga rezolucja tej samej pozycji → CONFLICT; niedozwolona akcja → VALIDATION', async () => {
    const line = await lineFor('Drukarka');
    await expect(resolve(line, 'MARK_LOST')).rejects.toMatchObject(code('VALIDATION'));
    await expect(resolve(await lineFor('Fotel'), 'UPDATE_LOCATION')).rejects.toMatchObject(code('VALIDATION'));
    await expect(resolve(await lineFor('Projektor'), 'MARK_FOUND')).rejects.toMatchObject(code('VALIDATION'));
    await resolve(line, 'UPDATE_LOCATION');
    await expect(resolve(line, 'UPDATE_LOCATION')).rejects.toMatchObject(code('CONFLICT'));
    await expect(resolve(line, 'NOTE', 'x')).rejects.toMatchObject(code('CONFLICT'));
    expect(await prisma.resolution.count()).toBe(1);
  });

  it('dwie jednoczesne rezolucje tej samej pozycji: jedna przechodzi', async () => {
    const line = await lineFor('Komputer Anny');
    const results = await Promise.allSettled([resolve(line, 'MARK_LOST'), resolve(line, 'TO_CLARIFY')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.resolution.count()).toBe(1);
  });

  it('pozycja zgodna albo spoza raportu → NOT_FOUND; USER → FORBIDDEN', async () => {
    await expect(resolveDiscrepancy(tech, { sessionId: session.id, target: { equipmentId: monitor.id }, action: 'NOTE', note: 'x' }))
      .rejects.toMatchObject(code('NOT_FOUND'));
    await expect(resolveDiscrepancy(tech, { sessionId: session.id, target: { scanId: 'nie-ma' }, action: 'NOTE', note: 'x' }))
      .rejects.toMatchObject(code('NOT_FOUND'));
    await expect(resolveDiscrepancy(actorOf(tomek), { sessionId: session.id, target: { equipmentId: printer.id }, action: 'UPDATE_LOCATION' }))
      .rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('resolveDiscrepancy: sesja otwarta', () => {
  it('akcje korygujące dopiero po zamknięciu sesji → VALIDATION', async () => {
    await scan(printer.qrCode, room214);
    await expect(resolveDiscrepancy(tech, { sessionId: session.id, target: { equipmentId: printer.id }, action: 'UPDATE_LOCATION' }))
      .rejects.toMatchObject(code('VALIDATION'));
  });
});
