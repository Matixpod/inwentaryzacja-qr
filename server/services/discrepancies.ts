import type {
  Equipment, EquipmentStatus, ExpectedOutcome, PrismaClient, ResolutionAction, SessionScope, SessionStatus,
} from '@prisma/client';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { STATUS_LABELS } from '@/server/domain/labels';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';
import { resolveTransition } from '@/server/domain/status-machine';
import { getSystemRoom } from './dictionaries';
import { assertNotLocked, lockEquipment } from './session-lock';
import { closeTicketInTx, createAcceptedLossTicket } from './tickets';

// Raport różnic zamkniętej sesji i akcje korygujące (projekt systemu, §9.7).
// Raport niczego nie zmienia sam: każdą różnicę rozstrzyga Technik lub Admin,
// a akcja zapisuje się w historii z odniesieniem do sesji.

type Kind = 'OTHER_ROOM' | 'SURPLUS' | 'MISSING' | 'UNKNOWN_CODE' | 'SUSPICIOUS';
type Target = { equipmentId: string } | { scanId: string };

export type DiscrepancyLine = {
  target: Target;
  kind: Kind;
  label: string;
  /** Numer zgłoszenia, które zmieniło sprzęt w trakcie sesji (§9.2 p. 4). */
  changedByTicket?: string;
  /** Sprzęt wpisany ręcznie zamiast skanu: naklejka do ponownego druku. */
  manual: boolean;
  allowed: ResolutionAction[];
  resolution?: { action: ResolutionAction; by: string; at: Date; note?: string };
};

export type DiscrepancyReport = {
  session: {
    id: string; name: string; scope: SessionScope; openedAt: Date; closedAt: Date | null; members: string[];
  };
  counts: Record<ExpectedOutcome | 'SURPLUS' | 'UNKNOWN_CODE' | 'SUSPICIOUS', number>;
  lines: DiscrepancyLine[];
  /** Numery inwentarzowe sprzętu wpisanego ręcznie. */
  reprintLabels: string[];
};

const STAFF = ['ADMIN', 'TECHNICIAN'] as const;
const REPORTABLE: EquipmentStatus[] = ['IN_STOCK', 'IN_USE', 'ASSIGNED'];
const KIND_ORDER: Kind[] = ['MISSING', 'OTHER_ROOM', 'SURPLUS', 'SUSPICIOUS', 'UNKNOWN_CODE'];
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

/** Pozycja raportu z danymi potrzebnymi do wykonania akcji. */
type Line = DiscrepancyLine & {
  equipment: Equipment | null;
  /** Pokój, w którym sprzęt faktycznie znaleziono. */
  foundRoomId: string | null;
};

function allowedFor(kind: Kind, equipment: Equipment | null, foundRoomId: string | null, hasOpenTicket: boolean): ResolutionAction[] {
  switch (kind) {
    case 'OTHER_ROOM':
      return foundRoomId ? ['UPDATE_LOCATION', 'NOTE'] : ['NOTE'];
    case 'SURPLUS':
      if (equipment?.status === 'LOST') return ['MARK_FOUND', 'NOTE'];
      return foundRoomId ? ['UPDATE_LOCATION', 'NOTE'] : ['NOTE'];
    case 'MISSING':
      // Zagubić można tylko sprzęt w zwykłym stanie i bez otwartego zgłoszenia.
      return equipment && REPORTABLE.includes(equipment.status) && !hasOpenTicket
        ? ['MARK_LOST', 'TO_CLARIFY', 'NOTE']
        : ['TO_CLARIFY', 'NOTE'];
    case 'UNKNOWN_CODE':
    case 'SUSPICIOUS':
      return ['NOTE'];
  }
}

async function loadLines(db: Tx | PrismaClient, sessionId: string): Promise<Line[]> {
  const [items, scans, resolutions] = await Promise.all([
    db.expectedItem.findMany({
      where: { sessionId, outcome: { in: ['OTHER_ROOM', 'MISSING'] } },
      include: { equipment: true, expectedRoom: true, changedByTicket: { select: { number: true } } },
    }),
    db.scan.findMany({
      where: { sessionId, undone: false },
      include: { equipment: true, room: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    db.resolution.findMany({ where: { sessionId }, include: { by: true } }),
  ]);
  const equipmentIds = [...new Set([...items.map((i) => i.equipmentId), ...scans.flatMap((s) => (s.equipmentId ? [s.equipmentId] : []))])];
  const openTickets = new Set(
    (await db.ticket.findMany({
      where: { equipmentId: { in: equipmentIds }, stage: { not: 'CLOSED' } },
      select: { equipmentId: true },
    })).map((t) => t.equipmentId),
  );
  const counted = new Map(
    scans.filter((s) => s.equipmentId && COUNTED_RESULTS.includes(s.result)).map((s) => [s.equipmentId as string, s]),
  );
  const resolutionOf = (target: Target) => {
    const r = resolutions.find((x) =>
      'scanId' in target ? x.scanId === target.scanId : x.scanId === null && x.equipmentId === target.equipmentId,
    );
    return r ? { action: r.action, by: fullName(r.by), at: r.createdAt, ...(r.note ? { note: r.note } : {}) } : undefined;
  };
  const describe = (e: Equipment) => `${e.name} (${e.inventoryNumber})`;

  const lines: Line[] = [];
  for (const item of items) {
    const kind = item.outcome as 'OTHER_ROOM' | 'MISSING';
    const scan = counted.get(item.equipmentId);
    const target = { equipmentId: item.equipmentId };
    const resolution = resolutionOf(target);
    const foundRoomId = kind === 'OTHER_ROOM' ? (scan?.roomId ?? null) : null;
    lines.push({
      target,
      kind,
      label:
        kind === 'OTHER_ROOM'
          ? `${describe(item.equipment)}: zapisany w ${item.expectedRoom.name}, znaleziony w ${scan?.room?.name ?? '—'}`
          : `${describe(item.equipment)}: brak w ${item.expectedRoom.name}`,
      ...(item.changedByTicket ? { changedByTicket: item.changedByTicket.number } : {}),
      manual: scan?.manual ?? false,
      allowed: resolution ? [] : allowedFor(kind, item.equipment, foundRoomId, openTickets.has(item.equipmentId)),
      resolution,
      equipment: item.equipment,
      foundRoomId,
    });
  }
  for (const scan of scans) {
    if (scan.result !== 'SURPLUS' && scan.result !== 'UNKNOWN_CODE' && scan.result !== 'SUSPICIOUS') continue;
    const kind: Kind = scan.result;
    const target = { scanId: scan.id };
    const resolution = resolutionOf(target);
    const room = scan.room?.name ?? '—';
    lines.push({
      target,
      kind,
      label:
        kind === 'UNKNOWN_CODE' || !scan.equipment
          ? `Nieznany kod „${scan.rawCode.slice(0, 60)}” w ${room}`
          : kind === 'SURPLUS'
            ? `${describe(scan.equipment)}: nadwyżka w ${room}${scan.equipment.status === 'LOST' ? ` (status: ${STATUS_LABELS.LOST})` : ''}`
            : `${describe(scan.equipment)}: ten sam kod zeskanowany także w ${room}`,
      manual: scan.manual,
      allowed: resolution ? [] : allowedFor(kind, scan.equipment, scan.roomId, scan.equipmentId ? openTickets.has(scan.equipmentId) : false),
      resolution,
      equipment: scan.equipment,
      foundRoomId: scan.roomId,
    });
  }
  return lines.sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.label.localeCompare(b.label, 'pl'),
  );
}

const toPublic = ({ equipment: _e, foundRoomId: _r, ...line }: Line): DiscrepancyLine => {
  void _e;
  void _r;
  return line;
};

export async function getDiscrepancyReport(actor: Actor, sessionId: string): Promise<DiscrepancyReport> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');
  const session = await prisma.inventorySession.findUnique({
    where: { id: sessionId },
    include: { members: { include: { user: true } } },
  });
  if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  // Zespół spisowy może obejrzeć wynik swojej pracy; akcje korygujące są tylko dla obsługi.
  if (!staff && !session.members.some((m) => m.userId === actor.id)) {
    throw new DomainError('FORBIDDEN', 'Brak uprawnień do tej operacji');
  }
  if (session.status !== 'CLOSED') {
    throw new DomainError('VALIDATION', 'Raport różnic powstaje po zamknięciu sesji');
  }

  const [lines, outcomes, scanCounts, manualScans] = await Promise.all([
    loadLines(prisma, sessionId),
    prisma.expectedItem.groupBy({ by: ['outcome'], where: { sessionId }, _count: { _all: true } }),
    prisma.scan.groupBy({
      by: ['result'],
      where: { sessionId, undone: false, result: { in: ['SURPLUS', 'UNKNOWN_CODE', 'SUSPICIOUS'] } },
      _count: { _all: true },
    }),
    prisma.scan.findMany({
      where: { sessionId, undone: false, manual: true, equipmentId: { not: null } },
      select: { equipment: { select: { inventoryNumber: true } } },
    }),
  ]);
  const counts: DiscrepancyReport['counts'] = {
    MATCH: 0, MATCH_REMOTE: 0, OTHER_ROOM: 0, MISSING: 0, OPTIONAL_NOT_SCANNED: 0,
    SURPLUS: 0, UNKNOWN_CODE: 0, SUSPICIOUS: 0,
  };
  for (const o of outcomes) if (o.outcome) counts[o.outcome] = o._count._all;
  for (const s of scanCounts) counts[s.result as 'SURPLUS' | 'UNKNOWN_CODE' | 'SUSPICIOUS'] = s._count._all;

  return {
    session: {
      id: session.id,
      name: session.name,
      scope: session.scope,
      openedAt: session.createdAt,
      closedAt: session.closedAt,
      members: session.members.map((m) => fullName(m.user)).sort((a, b) => a.localeCompare(b, 'pl')),
    },
    counts,
    // Osoba spoza obsługi widzi raport bez przycisków akcji.
    lines: lines.map(toPublic).map((l) => (staff ? l : { ...l, allowed: [] })),
    reprintLabels: [...new Set(manualScans.flatMap((s) => (s.equipment ? [s.equipment.inventoryNumber] : [])))].sort(),
  };
}

type State = { status: EquipmentStatus; roomId: string; holderId: string | null };
const stateOf = (e: Equipment): State => ({ status: e.status, roomId: e.roomId, holderId: e.holderId });

/** Niezmiennik z §7.2: sprzęt „W użyciu” nie stoi w Magazynie. */
async function assertRoomFits(tx: Tx, status: EquipmentStatus, roomId: string): Promise<void> {
  const room = await tx.room.findUnique({ where: { id: roomId }, select: { kind: true } });
  if (!room) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
  if (status === 'IN_USE' && room.kind === 'WAREHOUSE') {
    throw new DomainError(
      'VALIDATION',
      'Sprzęt „W użyciu” znaleziono w Magazynie: zdemontuj go z karty sprzętu, a pozycję raportu zamknij notatką',
    );
  }
}

/** Wykonuje akcję na sprzęcie i zwraca jego stan przed i po (albo `null`, gdy sprzęt się nie zmienia). */
async function perform(
  tx: Tx,
  actor: Actor,
  sessionId: string,
  line: Line,
  action: ResolutionAction,
): Promise<{ before: State; after: State } | null> {
  if (action === 'NOTE' || action === 'TO_CLARIFY' || !line.equipment) return null;
  const equipmentId = line.equipment.id;

  if (action === 'MARK_LOST') {
    const before = stateOf(await lockEquipment(tx, equipmentId));
    await createAcceptedLossTicket(tx, actor, equipmentId, sessionId);
    return { before, after: stateOf(await tx.equipment.findUniqueOrThrow({ where: { id: equipmentId } })) };
  }

  const equipment = await lockEquipment(tx, equipmentId);
  const before = stateOf(equipment);

  if (action === 'UPDATE_LOCATION') {
    if (!line.foundRoomId) throw new DomainError('VALIDATION', 'Skan nie ma zapisanego pomieszczenia');
    // Sprzęt mógł w międzyczasie trafić do nowej otwartej sesji: wtedy jest zablokowany.
    await assertNotLocked(tx, equipmentId);
    resolveTransition('MOVE', equipment.status, actor.role);
    await assertRoomFits(tx, equipment.status, line.foundRoomId);
    const after = { ...before, roomId: line.foundRoomId };
    await tx.equipment.update({ where: { id: equipmentId }, data: after });
    return { before, after };
  }

  // MARK_FOUND: nadwyżka o statusie „Zagubiony”.
  resolveTransition('FOUND', equipment.status, actor.role);
  const openLoss = await tx.ticket.findFirst({
    where: { equipmentId, type: 'LOSS', stage: { not: 'CLOSED' } },
    select: { id: true },
  });
  let after: State;
  if (openLoss) {
    // Zgłoszenie przywraca stan sprzed zaginięcia; pokój bierzemy ze skanu.
    await closeTicketInTx(tx, actor, openLoss.id, 'FOUND');
    const restored = stateOf(await tx.equipment.findUniqueOrThrow({ where: { id: equipmentId } }));
    after = { ...restored, roomId: line.foundRoomId ?? restored.roomId };
  } else {
    // Utrata była już potwierdzona: sprzęt wraca jako wolny (§7.1 „lub W magazynie”).
    after = {
      status: 'IN_STOCK',
      roomId: line.foundRoomId ?? (await getSystemRoom(tx, 'WAREHOUSE')).id,
      holderId: null,
    };
  }
  await assertRoomFits(tx, after.status, after.roomId);
  await tx.equipment.update({ where: { id: equipmentId }, data: after });
  return { before, after };
}

export async function resolveDiscrepancy(
  actor: Actor,
  input: { sessionId: string; target: Target; action: ResolutionAction; note?: string },
): Promise<void> {
  requireRole(actor, ...STAFF);
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 500) throw new DomainError('VALIDATION', 'Notatka: najwyżej 500 znaków');
  if (input.action === 'NOTE' && !note) throw new DomainError('VALIDATION', 'Wpisz notatkę');

  await prisma.$transaction(async (tx) => {
    // Blokada wiersza sesji: rezolucje w jednej sesji wykonują się po kolei.
    const rows = await tx.$queryRaw<{ status: SessionStatus }[]>`
      SELECT status FROM "InventorySession" WHERE id = ${input.sessionId} FOR UPDATE`;
    if (rows.length === 0) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
    if (rows[0].status !== 'CLOSED') {
      throw new DomainError('VALIDATION', 'Akcje korygujące są dostępne po zamknięciu sesji');
    }

    const lines = await loadLines(tx, input.sessionId);
    const line = lines.find((l) =>
      'scanId' in input.target
        ? 'scanId' in l.target && l.target.scanId === input.target.scanId
        : 'equipmentId' in l.target && l.target.equipmentId === input.target.equipmentId,
    );
    if (!line) throw new DomainError('NOT_FOUND', 'Nie znaleziono pozycji raportu');
    if (line.resolution) throw new DomainError('CONFLICT', 'Ta pozycja ma już wybraną akcję');
    if (!line.allowed.includes(input.action)) {
      throw new DomainError('VALIDATION', 'Ta akcja nie jest dostępna dla tej pozycji raportu');
    }

    const change = await perform(tx, actor, input.sessionId, line, input.action);
    await tx.resolution.create({
      data: {
        sessionId: input.sessionId,
        // Rezolucja skanu wskazuje skan, rezolucja pozycji listy: sprzęt.
        ...('scanId' in line.target ? { scanId: line.target.scanId } : { equipmentId: line.target.equipmentId }),
        action: input.action,
        note: note || null,
        byId: actor.id,
      },
    });
    await recordEvent(tx, {
      actorId: actor.id,
      type: 'CORRECTIVE_ACTION',
      // Akcja dotycząca sprzętu trafia do jego historii, pozostałe do historii sesji.
      entityType: line.equipment ? 'EQUIPMENT' : 'SESSION',
      entityId: line.equipment ? line.equipment.id : input.sessionId,
      before: change?.before,
      after: change?.after,
      context: { sessionId: input.sessionId, reason: note ? `${input.action}: ${note}` : input.action },
    });
  }, { timeout: 20_000 });
}
