import type {
  Assignment, ConfirmationState, EquipmentStatus, Prisma, TicketStage, TicketType,
} from '@prisma/client';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { allowedActions } from '@/server/domain/equipment-actions';
import { DomainError } from '@/server/domain/errors';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';

// „Mój sprzęt” (§8.2, §10.2): sprzęt zalogowanej osoby, jej zadania
// i potwierdzenie odbioru. Wszystko jest ograniczone do własnych danych:
// identyfikator osoby pochodzi z sesji, nigdy z żądania.

const OWNERS = ['ADMIN', 'TECHNICIAN', 'USER'] as const;

type OpenTicket = { id: string; number: string; type: TicketType; stage: TicketStage };

export type MyEquipmentItem = {
  id: string;
  name: string;
  inventoryNumber: string;
  status: EquipmentStatus;
  /** „Budynek / pokój”, nazwa pomieszczenia systemowego albo „Poza siedzibą”. */
  location: string;
  openTicket: OpenTicket | null;
  /** Trwające przypisanie, które czeka na potwierdzenie odbioru. */
  pendingAssignmentId: string | null;
};

// Bez numeru seryjnego i kodu QR: przy potwierdzeniu zdalnym (§9.5) są dowodem,
// że posiadacz ma sprzęt w ręku, więc aplikacja nie może mu ich podpowiadać.
export type MyEquipmentDetails = MyEquipmentItem & {
  category: string;
  assignment: {
    id: string;
    protocolNumber: string;
    startedAt: Date;
    conditionOut: string;
    confirmation: ConfirmationState;
    confirmationNote: string | null;
  } | null;
  /** Można założyć zgłoszenie awarii lub zaginięcia (brak otwartego zgłoszenia). */
  canReport: boolean;
};

export type MyTask =
  | {
      kind: 'CONFIRM_RECEIPT';
      assignmentId: string;
      equipmentId: string;
      equipmentName: string;
      inventoryNumber: string;
      protocolNumber: string;
    }
  | { kind: 'REMOTE_CONFIRM'; sessionId: string; equipmentId: string; equipmentName: string; inventoryNumber: string }
  | { kind: 'SESSION_MEMBER'; sessionId: string; name: string };

const itemInclude = {
  room: { include: { building: true } },
  tickets: { where: { stage: { not: 'CLOSED' } }, take: 1 },
  assignments: { where: { endedAt: null }, take: 1 },
} satisfies Prisma.EquipmentInclude;

type ItemRecord = Prisma.EquipmentGetPayload<{ include: typeof itemInclude }>;

function toItem(e: ItemRecord, actor: Actor): MyEquipmentItem {
  const ticket = e.tickets[0];
  // Przypisanie liczy się tylko wtedy, gdy należy do pytającego (sprzęt zagubiony
  // lub w naprawie zachowuje posiadacza, więc w praktyce zawsze tak jest).
  const assignment = e.assignments.find((a) => a.userId === actor.id);
  return {
    id: e.id,
    name: e.name,
    inventoryNumber: e.inventoryNumber,
    status: e.status,
    location: e.room.building ? `${e.room.building.name} / ${e.room.name}` : e.room.name,
    openTicket: ticket ? { id: ticket.id, number: ticket.number, type: ticket.type, stage: ticket.stage } : null,
    pendingAssignmentId: assignment?.confirmation === 'PENDING' ? assignment.id : null,
  };
}

/** Sprzęt, którego posiadaczem jest zalogowana osoba (także w naprawie i zagubiony). */
export async function getMyEquipment(actor: Actor): Promise<MyEquipmentItem[]> {
  requireRole(actor, ...OWNERS);
  const items = await prisma.equipment.findMany({
    where: { holderId: actor.id },
    include: itemInclude,
    orderBy: [{ name: 'asc' }, { inventoryNumber: 'asc' }],
  });
  return items.map((e) => toItem(e, actor));
}

/** Szczegóły jednej pozycji. Cudzy sprzęt wygląda tak samo jak nieistniejący. */
export async function getMyEquipmentItem(actor: Actor, equipmentId: string): Promise<MyEquipmentDetails> {
  requireRole(actor, ...OWNERS);
  const e = await prisma.equipment.findFirst({
    where: { id: equipmentId, holderId: actor.id },
    include: { ...itemInclude, category: true },
  });
  if (!e) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');

  const item = toItem(e, actor);
  const assignment = e.assignments.find((a) => a.userId === actor.id);
  const lock = await prisma.expectedItem.findFirst({
    where: { equipmentId: e.id, session: { status: 'OPEN' } },
    select: { id: true },
  });
  const actions = allowedActions(actor, {
    status: e.status, holderId: e.holderId, hasOpenTicket: item.openTicket !== null, locked: lock !== null,
  });
  return {
    ...item,
    category: e.category.name,
    assignment: assignment
      ? {
          id: assignment.id,
          protocolNumber: assignment.protocolNumber,
          startedAt: assignment.startedAt,
          conditionOut: assignment.conditionOut,
          confirmation: assignment.confirmation,
          confirmationNote: assignment.confirmationNote,
        }
      : null,
    canReport: actions.includes('REPORT_FAILURE') || actions.includes('REPORT_LOSS'),
  };
}

/** Sprawy czekające na zalogowaną osobę: odbiór sprzętu, potwierdzenie zdalne, sesje. */
export async function getMyTasks(actor: Actor): Promise<MyTask[]> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');
  const [assignments, remote, memberships] = await Promise.all([
    prisma.assignment.findMany({
      where: { userId: actor.id, endedAt: null, confirmation: 'PENDING' },
      include: { equipment: { select: { name: true, inventoryNumber: true } } },
      orderBy: { startedAt: 'asc' },
    }),
    // Zgoda Admina na potwierdzenie zdalne dotyczy jednej pozycji jednej sesji (§9.4).
    prisma.expectedItem.findMany({
      where: {
        holderId: actor.id, outcome: null, remoteGrantedById: { not: null },
        session: { status: 'OPEN' },
      },
      include: { equipment: { select: { name: true, inventoryNumber: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.sessionMember.findMany({
      where: { userId: actor.id, session: { status: 'OPEN' } },
      include: { session: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  // Zgoda zostaje do zamknięcia sesji, ale po udanym potwierdzeniu zadania już nie ma.
  const confirmed = remote.length
    ? await prisma.scan.findMany({
        where: {
          undone: false, result: { in: COUNTED_RESULTS },
          OR: remote.map((r) => ({ sessionId: r.sessionId, equipmentId: r.equipmentId })),
        },
        select: { sessionId: true, equipmentId: true },
      })
    : [];
  const done = new Set(confirmed.map((s) => `${s.sessionId}:${s.equipmentId}`));

  return [
    ...assignments.map((a): MyTask => ({
      kind: 'CONFIRM_RECEIPT',
      assignmentId: a.id,
      equipmentId: a.equipmentId,
      equipmentName: a.equipment.name,
      inventoryNumber: a.equipment.inventoryNumber,
      protocolNumber: a.protocolNumber,
    })),
    ...remote.filter((r) => !done.has(`${r.sessionId}:${r.equipmentId}`)).map((r): MyTask => ({
      kind: 'REMOTE_CONFIRM',
      sessionId: r.sessionId,
      equipmentId: r.equipmentId,
      equipmentName: r.equipment.name,
      inventoryNumber: r.equipment.inventoryNumber,
    })),
    ...memberships.map((m): MyTask => ({ kind: 'SESSION_MEMBER', sessionId: m.sessionId, name: m.session.name })),
  ];
}

/**
 * Rozstrzyga oczekujące potwierdzenie odbioru. Status sprzętu się nie zmienia:
 * zmienił się już przy przypisaniu, potwierdzenie to osobna informacja (§8.2 p. 4).
 */
async function settleReceipt(
  actor: Actor,
  assignmentId: string,
  next: { confirmation: 'CONFIRMED' } | { confirmation: 'DISCREPANCY'; note: string },
): Promise<Assignment> {
  requireRole(actor, ...OWNERS);
  return prisma.$transaction(async (tx) => {
    const assignment = await tx.assignment.findUnique({ where: { id: assignmentId } });
    if (!assignment) throw new DomainError('NOT_FOUND', 'Nie znaleziono przypisania');
    // Odbiór potwierdza wyłącznie odbiorca: nie Technik, który sprzęt wydał.
    if (assignment.userId !== actor.id) throw new DomainError('FORBIDDEN', 'Brak uprawnień do tej operacji');

    // Warunek w zapytaniu, nie tylko w kodzie: przy dwóch jednoczesnych
    // kliknięciach drugi zapis nie znajdzie już wiersza w stanie PENDING.
    const changed = await tx.assignment.updateMany({
      where: { id: assignmentId, endedAt: null, confirmation: 'PENDING' },
      data: {
        confirmation: next.confirmation,
        confirmationNote: next.confirmation === 'DISCREPANCY' ? next.note : null,
        confirmedAt: new Date(),
      },
    });
    if (changed.count === 0) {
      throw new DomainError(
        'VALIDATION',
        assignment.endedAt ? 'To przypisanie zostało już zakończone' : 'Odbiór został już rozstrzygnięty',
      );
    }
    await recordEvent(tx, {
      actorId: actor.id,
      type: next.confirmation === 'CONFIRMED' ? 'RECEIPT_CONFIRMED' : 'RECEIPT_DISCREPANCY',
      // Wpis należy do historii sprzętu, tak jak przypisanie, którego dotyczy.
      entityType: 'EQUIPMENT',
      entityId: assignment.equipmentId,
      before: { confirmation: 'PENDING' },
      after: { confirmation: next.confirmation },
      context: {
        assignmentId,
        ...(next.confirmation === 'DISCREPANCY' ? { reason: next.note } : {}),
      },
    });
    return tx.assignment.findUniqueOrThrow({ where: { id: assignmentId } });
  });
}

export async function confirmReceipt(actor: Actor, assignmentId: string): Promise<Assignment> {
  return settleReceipt(actor, assignmentId, { confirmation: 'CONFIRMED' });
}

export async function reportReceiptDiscrepancy(
  actor: Actor,
  assignmentId: string,
  note: string,
): Promise<Assignment> {
  // Rola przed walidacją treści: osoba bez uprawnień nie dowiaduje się niczego o formularzu.
  requireRole(actor, ...OWNERS);
  const text = typeof note === 'string' ? note.trim() : '';
  if (!text) throw new DomainError('VALIDATION', 'Opisz, co się nie zgadza');
  if (text.length > 500) throw new DomainError('VALIDATION', 'Opis niezgodności: najwyżej 500 znaków');
  return settleReceipt(actor, assignmentId, { confirmation: 'DISCREPANCY', note: text });
}
