import {
  Prisma,
  type ConfirmationState, type Equipment, type EquipmentStatus, type Mobility, type RoomKind,
  type TicketStage, type TicketType,
} from '@prisma/client';
import { recordEvent, toAuditRow, type AuditRow } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { allowedActions, type EquipmentAction } from '@/server/domain/equipment-actions';
import { DomainError } from '@/server/domain/errors';
import { resolveTransition } from '@/server/domain/status-machine';
import { generateCode, qrUrl } from '@/server/qr/codes';
import { caseVariants } from '@/server/text-search';
import { withDbErrors } from './db-errors';
import { getSystemRoom } from './dictionaries';

// Sprzęt: tworzenie, edycja danych, lista i karta (projekt systemu, §8.1, §12, §15.2).
// Status, pomieszczenie i posiadacz zmieniają się wyłącznie przez operacje
// z equipment-ops.ts, nigdy przez edycję danych.

export type EquipmentInput = {
  inventoryNumber: string;
  serialNumber?: string;
  name: string;
  categoryId: string;
  purchaseDate?: Date;
  /** Kwota jako tekst, np. „4800.50” lub „4 800,50”. */
  value?: string;
  roomId?: string;
};

export const PAGE_SIZE = 50;
const DUPLICATE = 'Sprzęt o takim numerze inwentarzowym lub seryjnym już istnieje';

function required(value: string, label: string, max = 150): string {
  const text = value.trim();
  if (!text) throw new DomainError('VALIDATION', `${label}: pole wymagane`);
  if (text.length > max) throw new DomainError('VALIDATION', `${label}: najwyżej ${max} znaków`);
  return text;
}

function optionalText(value: string | undefined): string | null {
  const text = value?.trim() ?? '';
  if (text.length > 100) throw new DomainError('VALIDATION', 'Numer seryjny: najwyżej 100 znaków');
  return text || null;
}

/** „4 800,50” → Decimal(4800.50); pusty tekst → null. */
export function parseMoney(value: string | undefined): Prisma.Decimal | null {
  const text = (value ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (!text) return null;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(text)) {
    throw new DomainError('VALIDATION', 'Wartość: podaj kwotę, np. 4800,50');
  }
  return new Prisma.Decimal(text);
}

function validDate(value: Date | undefined): Date | null {
  if (value === undefined) return null;
  if (Number.isNaN(value.getTime())) throw new DomainError('VALIDATION', 'Niepoprawna data zakupu');
  return value;
}

const sameValue = (a: unknown, b: unknown): boolean => {
  if (a instanceof Prisma.Decimal && b instanceof Prisma.Decimal) return a.equals(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
};

export async function createEquipment(actor: Actor, input: EquipmentInput): Promise<Equipment> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  // Tworzenie to zdarzenie maszyny stanów: z tabeli przejść wynika, że tylko Admin.
  const status = resolveTransition('CREATE', null, actor.role) as EquipmentStatus;

  const data = {
    inventoryNumber: required(input.inventoryNumber, 'Numer inwentarzowy', 50),
    serialNumber: optionalText(input.serialNumber),
    name: required(input.name, 'Nazwa'),
    purchaseDate: validDate(input.purchaseDate),
    value: parseMoney(input.value),
  };

  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const category = await tx.category.findUnique({ where: { id: input.categoryId } });
        if (!category) throw new DomainError('NOT_FOUND', 'Nie znaleziono kategorii');

        const room = input.roomId
          ? await tx.room.findUnique({ where: { id: input.roomId } })
          : await getSystemRoom(tx, 'WAREHOUSE');
        if (!room) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
        if (room.kind === 'OFFSITE') {
          throw new DomainError('VALIDATION', 'Poza siedzibą może być tylko sprzęt wydany osobie');
        }

        const equipment = await tx.equipment.create({
          data: { ...data, categoryId: category.id, roomId: room.id, status, qrCode: await generateCode(tx) },
        });
        await recordEvent(tx, {
          actorId: actor.id, type: 'CREATE', entityType: 'EQUIPMENT', entityId: equipment.id,
          after: { ...data, categoryId: category.id, status, roomId: room.id },
        });
        return equipment;
      }),
    { conflict: DUPLICATE },
  );
}

export async function updateEquipment(
  actor: Actor,
  id: string,
  input: Partial<Omit<EquipmentInput, 'roomId'>>,
): Promise<Equipment> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');

  // Przepisujemy wyłącznie pola danych: status, pomieszczenie i posiadacz
  // nie przejdą tędy, nawet jeśli znajdą się w danych wejściowych.
  const next: Partial<Pick<Equipment, 'inventoryNumber' | 'serialNumber' | 'name' | 'categoryId' | 'purchaseDate' | 'value'>> = {};
  if (input.inventoryNumber !== undefined) next.inventoryNumber = required(input.inventoryNumber, 'Numer inwentarzowy', 50);
  if (input.serialNumber !== undefined) next.serialNumber = optionalText(input.serialNumber);
  if (input.name !== undefined) next.name = required(input.name, 'Nazwa');
  if (input.categoryId !== undefined) next.categoryId = input.categoryId;
  if (input.purchaseDate !== undefined) next.purchaseDate = validDate(input.purchaseDate);
  if (input.value !== undefined) next.value = parseMoney(input.value);

  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const current = await tx.equipment.findUnique({ where: { id } });
        if (!current) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');
        if (current.status === 'DISPOSED') {
          throw new DomainError('INVALID_TRANSITION', 'Zlikwidowanego sprzętu nie można edytować');
        }
        if (next.categoryId !== undefined && next.categoryId !== current.categoryId) {
          const category = await tx.category.findUnique({ where: { id: next.categoryId } });
          if (!category) throw new DomainError('NOT_FOUND', 'Nie znaleziono kategorii');
        }

        const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
          (key) => !sameValue(current[key], next[key]),
        );
        if (changed.length === 0) return current;

        const data = Object.fromEntries(changed.map((key) => [key, next[key]]));
        const equipment = await tx.equipment.update({ where: { id }, data });
        await recordEvent(tx, {
          actorId: actor.id, type: 'EDIT', entityType: 'EQUIPMENT', entityId: id,
          before: Object.fromEntries(changed.map((key) => [key, current[key]])),
          after: data,
        });
        return equipment;
      }),
    { conflict: DUPLICATE },
  );
}

// ------------------------------------------------------------------ lista

export type EquipmentFilters = {
  q?: string;
  categoryId?: string;
  holderId?: string;
  roomId?: string;
  departmentId?: string;
  status?: EquipmentStatus[];
  includeDisposed?: boolean;
  page?: number;
};

export type EquipmentRow = {
  id: string;
  inventoryNumber: string;
  serialNumber: string | null;
  name: string;
  category: string;
  status: EquipmentStatus;
  room: string;
  building: string | null;
  holderId: string | null;
  holder: string | null;
  department: string | null;
};

const rowInclude = {
  category: true,
  room: { include: { building: true } },
  holder: { include: { department: true } },
} satisfies Prisma.EquipmentInclude;

type EquipmentWithRelations = Prisma.EquipmentGetPayload<{ include: typeof rowInclude }>;

export function toEquipmentRow(e: EquipmentWithRelations): EquipmentRow {
  return {
    id: e.id,
    inventoryNumber: e.inventoryNumber,
    serialNumber: e.serialNumber,
    name: e.name,
    category: e.category.name,
    status: e.status,
    room: e.room.name,
    building: e.room.building?.name ?? null,
    holderId: e.holderId,
    holder: e.holder ? `${e.holder.firstName} ${e.holder.lastName}` : null,
    department: e.holder?.department?.name ?? null,
  };
}

export async function listEquipment(
  actor: Actor,
  f: EquipmentFilters,
): Promise<{ items: EquipmentRow[]; total: number }> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const q = f.q?.trim();
  const where: Prisma.EquipmentWhereInput = {
    categoryId: f.categoryId,
    holderId: f.holderId,
    roomId: f.roomId,
    // Sprzęt należy do działu przez posiadacza (§5).
    holder: f.departmentId ? { departmentId: f.departmentId } : undefined,
    status: f.status?.length ? { in: f.status } : f.includeDisposed ? undefined : { not: 'DISPOSED' },
    // Kilka zapisów tekstu: wielkość polskich liter nie zależy od ustawień bazy.
    OR: q
      ? caseVariants(q).flatMap((variant) => [
          { name: { contains: variant, mode: 'insensitive' as const } },
          { inventoryNumber: { contains: variant, mode: 'insensitive' as const } },
          { serialNumber: { contains: variant, mode: 'insensitive' as const } },
        ])
      : undefined,
  };
  const page = Math.max(1, Math.floor(f.page ?? 1));
  const [items, total] = await Promise.all([
    prisma.equipment.findMany({
      where,
      include: rowInclude,
      orderBy: { inventoryNumber: 'asc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.equipment.count({ where }),
  ]);
  return { items: items.map(toEquipmentRow), total };
}

// ------------------------------------------------------------------ karta

export type EquipmentCard = {
  id: string;
  inventoryNumber: string;
  serialNumber: string | null;
  name: string;
  status: EquipmentStatus;
  qrCode: string;
  purchaseDate: Date | null;
  value: string | null;
  category: { id: string; name: string; mobility: Mobility };
  room: { id: string; name: string; kind: RoomKind; building: string | null };
  holder: { id: string; name: string; department: string | null } | null;
  openTicket: { id: string; number: string; type: TicketType; stage: TicketStage } | null;
  assignments: {
    id: string;
    user: string;
    startedAt: Date;
    endedAt: Date | null;
    protocolNumber: string;
    returnProtocolNumber: string | null;
    confirmation: ConfirmationState;
  }[];
  timeline: AuditRow[];
  /** Adres zapisany w kodzie QR naklejki. */
  qrUrl: string;
  /** Akcje dozwolone dla pytającego przy bieżącym statusie. */
  actions: EquipmentAction[];
  /** Nazwa otwartej sesji inwentaryzacyjnej, która blokuje ruchy tego sprzętu. */
  lockedBy: string | null;
};

export async function getEquipmentCard(actor: Actor, id: string): Promise<EquipmentCard> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const e = await prisma.equipment.findUnique({
    where: { id },
    include: {
      ...rowInclude,
      tickets: { where: { stage: { not: 'CLOSED' } }, take: 1 },
      assignments: { include: { user: true }, orderBy: { startedAt: 'desc' } },
    },
  });
  if (!e) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');

  const events = await prisma.auditEvent.findMany({
    where: { entityType: 'EQUIPMENT', entityId: id },
    include: { actor: true },
    orderBy: { id: 'desc' },
  });
  const ticket = e.tickets[0];
  const lock = await prisma.expectedItem.findFirst({
    where: { equipmentId: id, session: { status: 'OPEN' } },
    select: { session: { select: { name: true } } },
  });

  return {
    id: e.id,
    inventoryNumber: e.inventoryNumber,
    serialNumber: e.serialNumber,
    name: e.name,
    status: e.status,
    qrCode: e.qrCode,
    purchaseDate: e.purchaseDate,
    value: e.value?.toString() ?? null,
    category: { id: e.category.id, name: e.category.name, mobility: e.category.mobility },
    room: { id: e.room.id, name: e.room.name, kind: e.room.kind, building: e.room.building?.name ?? null },
    holder: e.holder
      ? {
          id: e.holder.id,
          name: `${e.holder.firstName} ${e.holder.lastName}`,
          department: e.holder.department?.name ?? null,
        }
      : null,
    openTicket: ticket
      ? { id: ticket.id, number: ticket.number, type: ticket.type, stage: ticket.stage }
      : null,
    assignments: e.assignments.map((a) => ({
      id: a.id,
      user: `${a.user.firstName} ${a.user.lastName}`,
      startedAt: a.startedAt,
      endedAt: a.endedAt,
      protocolNumber: a.protocolNumber,
      returnProtocolNumber: a.returnProtocolNumber,
      confirmation: a.confirmation,
    })),
    timeline: events.map(toAuditRow),
    qrUrl: qrUrl(e.qrCode),
    actions: allowedActions(actor, {
      status: e.status, holderId: e.holderId, hasOpenTicket: ticket !== undefined, locked: lock !== null,
    }),
    lockedBy: lock?.session.name ?? null,
  };
}

// -------------------------------------------------- opcje filtrów i formularzy

export type Option = { id: string; label: string };

export type EquipmentFormOptions = {
  categories: (Option & { mobility: Mobility })[];
  rooms: (Option & { kind: RoomKind })[];
  departments: Option[];
  /** Osoby, które mogą być posiadaczami: aktywne, bez roli Inwentaryzacja. */
  people: Option[];
};

/** Słowniki do filtrów listy i formularzy sprzętu (Admin i Technik: tylko odczyt). */
export async function getEquipmentFormOptions(actor: Actor): Promise<EquipmentFormOptions> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const [categories, rooms, departments, people] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: 'asc' } }),
    prisma.room.findMany({ include: { building: true }, orderBy: [{ kind: 'desc' }, { name: 'asc' }] }),
    prisma.department.findMany({ orderBy: { name: 'asc' } }),
    prisma.user.findMany({
      where: { isActive: true, role: { not: 'AUDITOR' } },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
  ]);
  return {
    categories: categories.map((c) => ({ id: c.id, label: c.name, mobility: c.mobility })),
    rooms: rooms.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.building ? `${r.building.name} / ${r.name}` : r.name,
    })),
    departments: departments.map((d) => ({ id: d.id, label: d.name })),
    people: people.map((p) => ({ id: p.id, label: `${p.lastName} ${p.firstName}` })),
  };
}
