import type { EquipmentStatus } from '@prisma/client';
import { formatTime } from '@/lib/format';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import type { CsvColumn } from '@/server/csv';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { AUDIT_EVENT_LABELS, OUTCOME_LABELS, STATUS_LABELS } from '@/server/domain/labels';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';
import type { StocktakeItem } from '@/server/pdf/stocktake';
import { requireSessionAccess } from './session-progress';

// Zestawienia do eksportu (projekt systemu, §13). Zwracają zwykłe wiersze;
// format pliku (CSV, PDF) nadaje warstwa wyżej.

export type Row = Record<string, unknown>;

const STAFF = ['ADMIN', 'TECHNICIAN'] as const;
const NO_DEPARTMENT = 'Bez działu';
const roomLabel = (r: { name: string; building: { name: string } | null }) =>
  r.building ? `${r.building.name} / ${r.name}` : r.name;

export const COLUMNS = {
  byDepartment: [
    { key: 'department', label: 'Dział' },
    { key: 'holder', label: 'Posiadacz' },
    { key: 'inventoryNumber', label: 'Nr inwentarzowy' },
    { key: 'name', label: 'Nazwa' },
    { key: 'category', label: 'Kategoria' },
    { key: 'status', label: 'Status' },
    { key: 'room', label: 'Pomieszczenie' },
    { key: 'value', label: 'Wartość' },
  ],
  byPerson: [
    { key: 'holder', label: 'Posiadacz' },
    { key: 'department', label: 'Dział' },
    { key: 'inventoryNumber', label: 'Nr inwentarzowy' },
    { key: 'name', label: 'Nazwa' },
    { key: 'serialNumber', label: 'Nr seryjny' },
    { key: 'status', label: 'Status' },
    { key: 'room', label: 'Pomieszczenie' },
    { key: 'since', label: 'Wydany' },
    { key: 'protocolNumber', label: 'Protokół' },
  ],
  history: [
    { key: 'at', label: 'Data' },
    { key: 'time', label: 'Godzina' },
    { key: 'event', label: 'Zdarzenie' },
    { key: 'actor', label: 'Kto' },
    { key: 'change', label: 'Zmiana' },
    { key: 'context', label: 'Kontekst' },
  ],
  session: [
    { key: 'inventoryNumber', label: 'Nr inwentarzowy' },
    { key: 'name', label: 'Nazwa' },
    { key: 'room', label: 'Pomieszczenie' },
    { key: 'outcome', label: 'Wynik' },
    { key: 'manual', label: 'Wpisano ręcznie' },
  ],
} satisfies Record<string, CsvColumn[]>;

/** Sprzęt w ewidencji (bez zlikwidowanego) z działem posiadacza; sprzęt bez działu na końcu. */
export async function equipmentByDepartment(actor: Actor): Promise<Row[]> {
  requireRole(actor, ...STAFF);
  const items = await prisma.equipment.findMany({
    where: { status: { not: 'DISPOSED' } },
    include: { category: true, room: { include: { building: true } }, holder: { include: { department: true } } },
    orderBy: { inventoryNumber: 'asc' },
  });
  return items
    .map((e) => ({
      department: e.holder?.department?.name ?? NO_DEPARTMENT,
      holder: e.holder ? `${e.holder.firstName} ${e.holder.lastName}` : '',
      inventoryNumber: e.inventoryNumber,
      name: e.name,
      category: e.category.name,
      status: STATUS_LABELS[e.status],
      room: roomLabel(e.room),
      value: e.value,
    }))
    .sort((a, b) =>
      Number(a.department === NO_DEPARTMENT) - Number(b.department === NO_DEPARTMENT) ||
      a.department.localeCompare(b.department, 'pl') ||
      a.inventoryNumber.localeCompare(b.inventoryNumber),
    );
}

/** Sprzęt z posiadaczem, uporządkowany według osoby; opcjonalnie jedna osoba. */
export async function equipmentByPerson(actor: Actor, userId?: string): Promise<Row[]> {
  requireRole(actor, ...STAFF);
  const items = await prisma.equipment.findMany({
    where: { holderId: userId ? userId : { not: null }, status: { not: 'DISPOSED' } },
    include: {
      room: { include: { building: true } },
      holder: { include: { department: true } },
      assignments: { where: { endedAt: null }, take: 1 },
    },
    orderBy: [{ holder: { lastName: 'asc' } }, { holder: { firstName: 'asc' } }, { inventoryNumber: 'asc' }],
  });
  return items.map((e) => ({
    holder: e.holder ? `${e.holder.lastName} ${e.holder.firstName}` : '',
    department: e.holder?.department?.name ?? '',
    inventoryNumber: e.inventoryNumber,
    name: e.name,
    serialNumber: e.serialNumber ?? '',
    status: STATUS_LABELS[e.status],
    room: roomLabel(e.room),
    since: e.assignments[0]?.startedAt ?? null,
    protocolNumber: e.assignments[0]?.protocolNumber ?? '',
  }));
}

type State = { status?: EquipmentStatus; roomId?: string; holderId?: string | null };
const asState = (value: unknown): State => (value && typeof value === 'object' ? (value as State) : {});

/** Historia jednego urządzenia z rejestru zdarzeń, od najstarszego wpisu. */
export async function equipmentHistoryRows(actor: Actor, equipmentId: string): Promise<Row[]> {
  requireRole(actor, ...STAFF);
  const equipment = await prisma.equipment.findUnique({ where: { id: equipmentId }, select: { id: true } });
  if (!equipment) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');
  const events = await prisma.auditEvent.findMany({
    where: { entityType: 'EQUIPMENT', entityId: equipmentId },
    include: { actor: true },
    orderBy: { id: 'asc' },
  });

  // Identyfikatory pokoi i osób ze stanów przed/po zamieniamy na nazwy.
  const states = events.flatMap((e) => [asState(e.before), asState(e.after)]);
  const roomIds = [...new Set(states.flatMap((s) => (s.roomId ? [s.roomId] : [])))];
  const userIds = [...new Set(states.flatMap((s) => (s.holderId ? [s.holderId] : [])))];
  const [rooms, users] = await Promise.all([
    prisma.room.findMany({ where: { id: { in: roomIds } }, include: { building: true } }),
    prisma.user.findMany({ where: { id: { in: userIds } } }),
  ]);
  const roomName = new Map(rooms.map((r) => [r.id, roomLabel(r)]));
  const userName = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  const holder = (id: string | null | undefined) => (id ? (userName.get(id) ?? '?') : '—');

  return events.map((e) => {
    const before = asState(e.before);
    const after = asState(e.after);
    const changes: string[] = [];
    if (before.status && after.status && before.status !== after.status) {
      changes.push(`${STATUS_LABELS[before.status]} → ${STATUS_LABELS[after.status]}`);
    }
    if (before.roomId && after.roomId && before.roomId !== after.roomId) {
      changes.push(`pomieszczenie: ${roomName.get(before.roomId) ?? '?'} → ${roomName.get(after.roomId) ?? '?'}`);
    }
    if ('holderId' in before && 'holderId' in after && before.holderId !== after.holderId) {
      changes.push(`posiadacz: ${holder(before.holderId)} → ${holder(after.holderId)}`);
    }
    const context = e.context && typeof e.context === 'object' ? (e.context as { reason?: unknown }).reason : undefined;
    return {
      at: e.at,
      time: formatTime(e.at),
      event: AUDIT_EVENT_LABELS[e.type],
      actor: e.actor ? `${e.actor.firstName} ${e.actor.lastName}` : 'system',
      change: changes.join('; '),
      context: typeof context === 'string' ? context : '',
    };
  });
}

/** Pozycje arkusza spisu: cała lista oczekiwana zamkniętej sesji z wynikami. */
export async function getStocktakeItems(actor: Actor, sessionId: string): Promise<StocktakeItem[]> {
  const { session } = await requireSessionAccess(actor, sessionId);
  if (session.status !== 'CLOSED') {
    throw new DomainError('VALIDATION', 'Arkusz spisu powstaje po zamknięciu sesji');
  }
  const [items, manualScans] = await Promise.all([
    prisma.expectedItem.findMany({
      where: { sessionId },
      include: {
        equipment: { select: { inventoryNumber: true, name: true } },
        expectedRoom: { include: { building: true } },
      },
      orderBy: { equipment: { inventoryNumber: 'asc' } },
    }),
    prisma.scan.findMany({
      where: { sessionId, undone: false, manual: true, result: { in: COUNTED_RESULTS }, equipmentId: { not: null } },
      select: { equipmentId: true },
    }),
  ]);
  const manual = new Set(manualScans.map((s) => s.equipmentId));
  return items.map((i) => ({
    inventoryNumber: i.equipment.inventoryNumber,
    name: i.equipment.name,
    room: roomLabel(i.expectedRoom),
    // Zamknięta sesja ma wynik każdej pozycji; „brak” to bezpieczna wartość zapasowa.
    outcome: i.outcome ?? 'MISSING',
    manual: manual.has(i.equipmentId),
  }));
}

/** Te same pozycje jako wiersze eksportu CSV (wynik po polsku). */
export async function sessionRows(actor: Actor, sessionId: string): Promise<Row[]> {
  const items = await getStocktakeItems(actor, sessionId);
  return items.map((i) => ({ ...i, outcome: OUTCOME_LABELS[i.outcome] }));
}
