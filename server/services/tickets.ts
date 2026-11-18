import type {
  AuditEventType, Equipment, EquipmentStatus, Prisma, Ticket, TicketResult, TicketStage, TicketType,
} from '@prisma/client';
import { recordEvent, toAuditRow, type AuditRow } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { STATUS_LABELS, TICKET_STAGE_LABELS } from '@/server/domain/labels';
import { resolveTransition, type EquipmentEvent } from '@/server/domain/status-machine';
import { allowedResults, allowedSteps, type TicketStep } from '@/server/domain/ticket-flow';
import { nextNumber } from '@/server/numbering';
import { getSystemRoom } from './dictionaries';
import { lockEquipment } from './session-lock';

// Zgłoszenia awarii i zaginięć (projekt systemu, §8.6–8.8).
// Do statusów „W naprawie” i „Zagubiony” sprzęt wchodzi wyłącznie tędy (§7.2):
// zgłoszenie zapamiętuje stan sprzed zmiany i na końcu go przywraca.
//
// Każdy krok ma tę samą kolejność: rola → transakcja → blokada wiersza sprzętu
// → ponowny odczyt zgłoszenia → reguły etapu → maszyna stanów → zapis
// → wpisy w historii zgłoszenia i sprzętu.
// Blokada inwentaryzacji tu nie obowiązuje (§9.2 p. 4): zamiast odmowy pozycja
// listy oczekiwanej dostaje oznaczenie „zmieniony przez zgłoszenie”.

const STAFF = ['ADMIN', 'TECHNICIAN'] as const;
const REPORTABLE: EquipmentStatus[] = ['IN_STOCK', 'IN_USE', 'ASSIGNED'];
const MAX_DESCRIPTION = 2000;

type State = { status: EquipmentStatus; roomId: string; holderId: string | null };
const stateOf = (e: Equipment): State => ({ status: e.status, roomId: e.roomId, holderId: e.holderId });

/** Zmiana stanu sprzętu wykonana w ramach kroku zgłoszenia (`null`: sprzęt bez zmian). */
type Change = { before: State; after: State } | null;

/** Jeden krok = wpis w historii zgłoszenia i wpis w historii sprzętu (§8.8). */
async function recordStep(
  tx: Tx,
  actor: Actor,
  type: AuditEventType,
  ticket: Ticket,
  stage: { before: TicketStage | null; after: TicketStage },
  change: Change,
): Promise<void> {
  const context = { ticketId: ticket.id, reason: ticket.number, ...(ticket.sessionId ? { sessionId: ticket.sessionId } : {}) };
  await recordEvent(tx, {
    actorId: actor.id, type, entityType: 'TICKET', entityId: ticket.id,
    before: stage.before ? { stage: stage.before } : undefined,
    after: { stage: stage.after, ...(ticket.result ? { result: ticket.result } : {}) },
    context,
  });
  await recordEvent(tx, {
    actorId: actor.id, type, entityType: 'EQUIPMENT', entityId: ticket.equipmentId,
    before: change?.before, after: change?.after, context,
  });
}

async function applyChange(tx: Tx, equipment: Equipment, ticketId: string, after: State): Promise<Change> {
  await tx.equipment.update({ where: { id: equipment.id }, data: after });
  // Sprzęt objęty otwartą sesją: raport różnic pokaże, że zmieniło go zgłoszenie.
  await tx.expectedItem.updateMany({
    where: { equipmentId: equipment.id, session: { status: 'OPEN' } },
    data: { changedByTicketId: ticketId },
  });
  return { before: stateOf(equipment), after };
}

async function endAssignment(tx: Tx, equipmentId: string): Promise<void> {
  await tx.assignment.updateMany({ where: { equipmentId, endedAt: null }, data: { endedAt: new Date() } });
}

/** Stan zapamiętany w zgłoszeniu przy wejściu w „W naprawie” lub „Zagubiony”. */
function previousState(ticket: Ticket): State {
  if (!ticket.prevStatus || !ticket.prevRoomId) {
    throw new Error(`Zgłoszenie ${ticket.number} nie ma zapisanego stanu sprzed zmiany`);
  }
  return { status: ticket.prevStatus, roomId: ticket.prevRoomId, holderId: ticket.prevHolderId };
}

const rememberState = (e: Equipment) => ({ prevStatus: e.status, prevRoomId: e.roomId, prevHolderId: e.holderId });

async function assertNoOpenTicket(tx: Tx, equipmentId: string): Promise<void> {
  const open = await tx.ticket.findFirst({
    where: { equipmentId, stage: { not: 'CLOSED' } },
    select: { number: true },
  });
  if (open) {
    throw new DomainError('CONFLICT', `Ten sprzęt ma już otwarte zgłoszenie ${open.number}`);
  }
}

function assertReportable(equipment: Equipment): void {
  if (!REPORTABLE.includes(equipment.status)) {
    throw new DomainError(
      'VALIDATION',
      `Dla sprzętu w statusie „${STATUS_LABELS[equipment.status]}” nie można założyć zgłoszenia`,
    );
  }
}

/**
 * Wspólna część kroków obsługi: blokada sprzętu i odczyt zgłoszenia pod blokadą.
 * Wszystkie operacje na zgłoszeniach danego sprzętu blokują ten sam wiersz,
 * więc dwa jednoczesne kroki wykonują się po kolei, a drugi widzi nowy etap.
 */
async function runStep<T>(
  actor: Actor,
  ticketId: string,
  body: (ctx: { tx: Tx; ticket: Ticket; equipment: Equipment }) => Promise<T>,
): Promise<T> {
  requireRole(actor, ...STAFF);
  return prisma.$transaction((tx) => stepInTx(tx, ticketId, body));
}

async function stepInTx<T>(
  tx: Tx,
  ticketId: string,
  body: (ctx: { tx: Tx; ticket: Ticket; equipment: Equipment }) => Promise<T>,
): Promise<T> {
  const found = await tx.ticket.findUnique({ where: { id: ticketId }, select: { equipmentId: true } });
  if (!found) throw new DomainError('NOT_FOUND', 'Nie znaleziono zgłoszenia');
  const equipment = await lockEquipment(tx, found.equipmentId);
  const ticket = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
  return body({ tx, ticket, equipment });
}

function assertStep(ticket: Ticket, step: TicketStep): void {
  if (!allowedSteps(ticket.type, ticket.stage).includes(step)) {
    throw new DomainError(
      'VALIDATION',
      `Ten krok nie jest dostępny dla zgłoszenia w etapie „${TICKET_STAGE_LABELS[ticket.stage]}”`,
    );
  }
}

// ---------------------------------------------------------------- założenie

export async function createTicket(
  actor: Actor,
  input: { equipmentId: string; type: TicketType; description: string },
): Promise<Ticket> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (!description) throw new DomainError('VALIDATION', 'Opisz, co się stało');
  if (description.length > MAX_DESCRIPTION) {
    throw new DomainError('VALIDATION', `Opis: najwyżej ${MAX_DESCRIPTION} znaków`);
  }
  return prisma.$transaction(async (tx) => {
    const equipment = await lockEquipment(tx, input.equipmentId);
    // Użytkownik zgłasza tylko własny sprzęt (§8.8).
    if (actor.role === 'USER' && equipment.holderId !== actor.id) {
      throw new DomainError('FORBIDDEN', 'Możesz zgłaszać tylko sprzęt przypisany do Ciebie');
    }
    assertReportable(equipment);
    // Sprawdzenie pod blokadą wiersza; indeks częściowy w bazie pilnuje tego samego.
    await assertNoOpenTicket(tx, equipment.id);
    const ticket = await tx.ticket.create({
      data: {
        number: await nextNumber(tx, 'TICKET', new Date().getFullYear()),
        equipmentId: equipment.id,
        type: input.type,
        description,
        reporterId: actor.id,
      },
    });
    await recordStep(tx, actor, 'TICKET_CREATED', ticket, { before: null, after: 'NEW' }, null);
    return ticket;
  });
}

/**
 * Zgłoszenie zaginięcia od razu w etapie „przyjęte”: akcja korygująca
 * „oznacz jako zagubiony” z raportu różnic (§7.2, §9.7). Działa w transakcji
 * wywołującego, żeby akcja i zgłoszenie zapisały się razem.
 */
export async function createAcceptedLossTicket(
  tx: Tx,
  actor: Actor,
  equipmentId: string,
  sessionId: string,
): Promise<Ticket> {
  requireRole(actor, ...STAFF);
  const equipment = await lockEquipment(tx, equipmentId);
  await assertNoOpenTicket(tx, equipment.id);
  const target = resolveTransition('LOSS', equipment.status, actor.role);
  const session = await tx.inventorySession.findUnique({ where: { id: sessionId }, select: { name: true } });
  if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');

  const ticket = await tx.ticket.create({
    data: {
      number: await nextNumber(tx, 'TICKET', new Date().getFullYear()),
      equipmentId: equipment.id,
      type: 'LOSS',
      stage: 'ACCEPTED',
      description: `Brak w inwentaryzacji „${session.name}”`,
      reporterId: actor.id,
      assigneeId: actor.id,
      sessionId,
      ...rememberState(equipment),
    },
  });
  const change = await applyChange(tx, equipment, ticket.id, { ...stateOf(equipment), status: target as EquipmentStatus });
  await recordStep(tx, actor, 'TICKET_CREATED', ticket, { before: null, after: 'ACCEPTED' }, change);
  return ticket;
}

// ------------------------------------------------------------------- kroki

/** Technik bierze zgłoszenie na siebie. Zaginięcie: sprzęt dopiero teraz staje się „Zagubiony”. */
export async function acceptTicket(actor: Actor, ticketId: string): Promise<Ticket> {
  return runStep(actor, ticketId, async ({ tx, ticket, equipment }) => {
    assertStep(ticket, 'ACCEPT');
    let change: Change = null;
    let remembered = {};
    if (ticket.type === 'LOSS') {
      const target = resolveTransition('LOSS', equipment.status, actor.role);
      remembered = rememberState(equipment);
      // Posiadacz zostaje do zamknięcia zgłoszenia (§7.2).
      change = await applyChange(tx, equipment, ticket.id, { ...stateOf(equipment), status: target as EquipmentStatus });
    }
    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: { stage: 'ACCEPTED', assigneeId: actor.id, ...remembered },
    });
    await recordStep(tx, actor, 'TICKET_ACCEPTED', updated, { before: ticket.stage, after: 'ACCEPTED' }, change);
    return updated;
  });
}

/** Odbiór sprzętu do naprawy: „W naprawie”, Serwis IT, posiadacz bez zmian. */
export async function startRepair(actor: Actor, ticketId: string): Promise<Ticket> {
  return runStep(actor, ticketId, async ({ tx, ticket, equipment }) => {
    assertStep(ticket, 'START_REPAIR');
    const target = resolveTransition('REPAIR_START', equipment.status, actor.role);
    const service = await getSystemRoom(tx, 'SERVICE');
    const change = await applyChange(tx, equipment, ticket.id, {
      status: target as EquipmentStatus, roomId: service.id, holderId: equipment.holderId,
    });
    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: { stage: 'IN_PROGRESS', ...rememberState(equipment) },
    });
    await recordStep(tx, actor, 'TICKET_IN_PROGRESS', updated, { before: ticket.stage, after: 'IN_PROGRESS' }, change);
    return updated;
  });
}

/** Poszukiwania: zmienia się tylko etap, sprzęt jest już „Zagubiony”. */
export async function startSearch(actor: Actor, ticketId: string): Promise<Ticket> {
  return runStep(actor, ticketId, async ({ tx, ticket }) => {
    assertStep(ticket, 'START_SEARCH');
    const updated = await tx.ticket.update({ where: { id: ticket.id }, data: { stage: 'IN_PROGRESS' } });
    await recordStep(tx, actor, 'TICKET_IN_PROGRESS', updated, { before: ticket.stage, after: 'IN_PROGRESS' }, null);
    return updated;
  });
}

/** Skutek zamknięcia dla sprzętu, zależnie od wyniku (tabele §8.6 i §8.7). */
async function closeEffect(
  tx: Tx,
  actor: Actor,
  ticket: Ticket,
  equipment: Equipment,
  result: TicketResult,
): Promise<Change> {
  const restore = async (event: EquipmentEvent): Promise<Change> => {
    resolveTransition(event, equipment.status, actor.role);
    return applyChange(tx, equipment, ticket.id, previousState(ticket));
  };
  switch (result) {
    case 'RESOLVED_ON_SITE':
      return null;
    case 'REPAIRED':
      return restore('REPAIR_DONE');
    case 'FOUND':
      return restore('FOUND');
    case 'UNFOUNDED':
      // Fałszywy alarm po odbiorze do naprawy lub po przyjęciu zaginięcia: cofamy zmianę.
      if (!ticket.prevStatus) return null;
      return restore(ticket.type === 'FAILURE' ? 'REPAIR_DONE' : 'FOUND');
    case 'UNREPAIRABLE': {
      const target = resolveTransition('REPAIR_FAILED', equipment.status, actor.role);
      // Do likwidacji trafia sprzęt bez posiadacza: przypisanie kończy się automatycznie (§7.2).
      await endAssignment(tx, equipment.id);
      return applyChange(tx, equipment, ticket.id, {
        status: target as EquipmentStatus, roomId: equipment.roomId, holderId: null,
      });
    }
    case 'LOSS_CONFIRMED':
      await endAssignment(tx, equipment.id);
      return applyChange(tx, equipment, ticket.id, { ...stateOf(equipment), holderId: null });
  }
}

export async function closeTicket(actor: Actor, ticketId: string, result: TicketResult): Promise<Ticket> {
  return runStep(actor, ticketId, (ctx) => closeStep(actor, ctx, result));
}

/**
 * Zamknięcie zgłoszenia w transakcji wywołującego: akcja korygująca
 * „odnaleziony” z raportu różnic zamyka zgłoszenie razem ze swoim zapisem.
 */
export async function closeTicketInTx(tx: Tx, actor: Actor, ticketId: string, result: TicketResult): Promise<Ticket> {
  requireRole(actor, ...STAFF);
  return stepInTx(tx, ticketId, (ctx) => closeStep(actor, ctx, result));
}

async function closeStep(
  actor: Actor,
  { tx, ticket, equipment }: { tx: Tx; ticket: Ticket; equipment: Equipment },
  result: TicketResult,
): Promise<Ticket> {
    if (!allowedResults(ticket.type, ticket.stage).includes(result)) {
      throw new DomainError(
        'VALIDATION',
        ticket.stage === 'CLOSED'
          ? 'Zgłoszenie jest już zamknięte'
          : `Tego wyniku nie można użyć dla zgłoszenia w etapie „${TICKET_STAGE_LABELS[ticket.stage]}”`,
      );
    }
    const change = await closeEffect(tx, actor, ticket, equipment, result);
    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: { stage: 'CLOSED', result, closedAt: new Date() },
    });
    await recordStep(tx, actor, 'TICKET_CLOSED', updated, { before: ticket.stage, after: 'CLOSED' }, change);
    return updated;
}

// ------------------------------------------------------------------- odczyt

const rowInclude = {
  equipment: { select: { id: true, name: true, inventoryNumber: true, status: true } },
  reporter: { select: { firstName: true, lastName: true } },
  assignee: { select: { firstName: true, lastName: true } },
} satisfies Prisma.TicketInclude;

type TicketRecord = Prisma.TicketGetPayload<{ include: typeof rowInclude }>;

export type TicketRow = {
  id: string;
  number: string;
  type: TicketType;
  stage: TicketStage;
  result: TicketResult | null;
  equipmentId: string;
  equipmentName: string;
  inventoryNumber: string;
  reporter: string;
  assignee: string | null;
  createdAt: Date;
  closedAt: Date | null;
};

const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

function toRow(t: TicketRecord): TicketRow {
  return {
    id: t.id,
    number: t.number,
    type: t.type,
    stage: t.stage,
    result: t.result,
    equipmentId: t.equipment.id,
    equipmentName: t.equipment.name,
    inventoryNumber: t.equipment.inventoryNumber,
    reporter: fullName(t.reporter),
    assignee: t.assignee ? fullName(t.assignee) : null,
    createdAt: t.createdAt,
    closedAt: t.closedAt,
  };
}

const OPEN_STAGES: TicketStage[] = ['NEW', 'ACCEPTED', 'IN_PROGRESS'];
const QUEUE_LIMIT = 200;

/** Kolejka zgłoszeń Technika i Admina: domyślnie otwarte, najstarsze na górze. */
export async function listTicketQueue(
  actor: Actor,
  filter: { stage?: TicketStage[]; type?: TicketType },
): Promise<{ rows: TicketRow[]; newCount: number }> {
  requireRole(actor, ...STAFF);
  const stages = filter.stage?.length ? filter.stage : OPEN_STAGES;
  const closedOnly = stages.every((s) => s === 'CLOSED');
  const [tickets, newCount] = await Promise.all([
    prisma.ticket.findMany({
      where: { stage: { in: stages }, ...(filter.type ? { type: filter.type } : {}) },
      include: rowInclude,
      // Zamknięte: najnowsze na górze; otwarte: najdłużej czekające na górze.
      orderBy: closedOnly ? [{ closedAt: 'desc' }, { number: 'desc' }] : [{ createdAt: 'asc' }, { number: 'asc' }],
      take: QUEUE_LIMIT,
    }),
    prisma.ticket.count({ where: { stage: 'NEW' } }),
  ]);
  return { rows: tickets.map(toRow), newCount };
}

/**
 * Zgłoszenia widoczne dla zwykłej osoby: te, które sama założyła, otwarte
 * zgłoszenia jej sprzętu oraz te, w których była posiadaczem przed zmianą.
 * Nowy posiadacz nie widzi zamkniętych zgłoszeń poprzednika.
 */
function visibleTo(actor: Actor): Prisma.TicketWhereInput {
  return {
    OR: [
      { reporterId: actor.id },
      { prevHolderId: actor.id },
      { stage: { not: 'CLOSED' }, equipment: { holderId: actor.id } },
    ],
  };
}

export async function listMyTickets(actor: Actor): Promise<TicketRow[]> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const tickets = await prisma.ticket.findMany({
    where: visibleTo(actor),
    include: rowInclude,
    orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
    take: QUEUE_LIMIT,
  });
  return tickets.map(toRow);
}

export type TicketDetails = TicketRow & {
  description: string;
  equipment: { id: string; name: string; inventoryNumber: string; status: EquipmentStatus };
  session: { id: string; name: string } | null;
  /** Kroki i wyniki dostępne dla pytającego (puste dla osoby bez roli obsługi). */
  steps: TicketStep[];
  results: TicketResult[];
  history: AuditRow[];
};

export async function getTicket(actor: Actor, ticketId: string): Promise<TicketDetails> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const ticket = await prisma.ticket.findFirst({
    // Cudze zgłoszenie wygląda dla Użytkownika tak samo jak nieistniejące.
    where: { id: ticketId, ...(staff ? {} : visibleTo(actor)) },
    include: { ...rowInclude, session: { select: { id: true, name: true } } },
  });
  if (!ticket) throw new DomainError('NOT_FOUND', 'Nie znaleziono zgłoszenia');
  const events = await prisma.auditEvent.findMany({
    where: { entityType: 'TICKET', entityId: ticket.id },
    include: { actor: true },
    orderBy: { id: 'desc' },
  });
  return {
    ...toRow(ticket),
    description: ticket.description,
    equipment: ticket.equipment,
    session: ticket.session,
    steps: staff ? allowedSteps(ticket.type, ticket.stage) : [],
    results: staff ? allowedResults(ticket.type, ticket.stage) : [],
    history: events.map(toAuditRow),
  };
}

export type TicketTarget = { id: string; name: string; inventoryNumber: string; canReport: boolean };

/** Sprzęt wskazany w formularzu nowego zgłoszenia. Cudzy sprzęt: jak nieistniejący. */
export async function getTicketTarget(actor: Actor, equipmentId: string): Promise<TicketTarget> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const equipment = await prisma.equipment.findFirst({
    where: { id: equipmentId, ...(actor.role === 'USER' ? { holderId: actor.id } : {}) },
    include: { tickets: { where: { stage: { not: 'CLOSED' } }, take: 1, select: { id: true } } },
  });
  if (!equipment) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');
  return {
    id: equipment.id,
    name: equipment.name,
    inventoryNumber: equipment.inventoryNumber,
    canReport: REPORTABLE.includes(equipment.status) && equipment.tickets.length === 0,
  };
}
