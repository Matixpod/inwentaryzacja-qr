import type { AuditEntity, AuditEvent, AuditEventType, Prisma, User } from '@prisma/client';
import { describeChanges } from '@/server/audit/describe';
import { toAuditRow, type AuditRow } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';

// Przegląd rejestru zdarzeń (projekt systemu, §14). Rejestr jest tylko do
// odczytu: wpisy powstają razem ze zmianami, w serwisach.

export const AUDIT_PAGE_SIZE = 50;

export type AuditFilters = {
  equipmentId?: string;
  /** Osoba jako wykonawca zdarzenia albo jako konto, którego zdarzenie dotyczy. */
  userId?: string;
  from?: Date;
  to?: Date;
  types?: AuditEventType[];
  page?: number;
};

/** Wpis z opisem zmiany słowami. */
export type HistoryRow = AuditRow & { change: string };

export type AuditLogRow = HistoryRow & {
  entityType: AuditEntity;
  entityId: string;
  /** Nazwa obiektu, którego dotyczy wpis; `null`, gdy obiektu już nie ma albo nie ma nazwy. */
  entityLabel: string | null;
  href: string | null;
};

type EventWithActor = AuditEvent & { actor: User | null };

async function withChanges(events: EventWithActor[]): Promise<HistoryRow[]> {
  const changes = await describeChanges(prisma, events);
  return events.map((e) => ({ ...toAuditRow(e), change: changes.get(e.id.toString()) ?? '' }));
}

/** Nazwy i adresy obiektów dla wpisów: jedno zapytanie na rodzaj obiektu. */
async function entityLabels(events: AuditEvent[]): Promise<Map<string, { label: string; href: string | null }>> {
  const ids = (type: AuditEntity) => [...new Set(events.filter((e) => e.entityType === type).map((e) => e.entityId))];
  const where = (type: AuditEntity) => ({ where: { id: { in: ids(type) } } });
  const [equipment, users, tickets, sessions, buildings, rooms, departments, categories] = await Promise.all([
    prisma.equipment.findMany({ ...where('EQUIPMENT'), select: { id: true, name: true, inventoryNumber: true } }),
    prisma.user.findMany({ ...where('USER'), select: { id: true, firstName: true, lastName: true } }),
    prisma.ticket.findMany({ ...where('TICKET'), select: { id: true, number: true } }),
    prisma.inventorySession.findMany({ ...where('SESSION'), select: { id: true, name: true } }),
    prisma.building.findMany({ ...where('BUILDING'), select: { id: true, name: true } }),
    prisma.room.findMany({ ...where('ROOM'), select: { id: true, name: true } }),
    prisma.department.findMany({ ...where('DEPARTMENT'), select: { id: true, name: true } }),
    prisma.category.findMany({ ...where('CATEGORY'), select: { id: true, name: true } }),
  ]);
  const map = new Map<string, { label: string; href: string | null }>();
  const put = (type: AuditEntity, id: string, label: string, href: string | null) => map.set(`${type}:${id}`, { label, href });
  equipment.forEach((e) => put('EQUIPMENT', e.id, `${e.inventoryNumber} · ${e.name}`, `/sprzet/${e.id}`));
  users.forEach((u) => put('USER', u.id, `${u.firstName} ${u.lastName}`, null));
  tickets.forEach((t) => put('TICKET', t.id, t.number, `/zgloszenia/${t.id}`));
  sessions.forEach((s) => put('SESSION', s.id, s.name, `/inwentaryzacja/${s.id}`));
  buildings.forEach((b) => put('BUILDING', b.id, b.name, null));
  rooms.forEach((r) => put('ROOM', r.id, r.name, `/pomieszczenia/${r.id}`));
  departments.forEach((d) => put('DEPARTMENT', d.id, d.name, null));
  categories.forEach((c) => put('CATEGORY', c.id, c.name, null));
  return map;
}

/** Cały rejestr zdarzeń z filtrami: tylko Admin. */
export async function listAuditEvents(actor: Actor, f: AuditFilters): Promise<{ items: AuditLogRow[]; total: number }> {
  requireRole(actor, 'ADMIN');
  const and: Prisma.AuditEventWhereInput[] = [];
  if (f.equipmentId) and.push({ entityType: 'EQUIPMENT', entityId: f.equipmentId });
  if (f.userId) and.push({ OR: [{ actorId: f.userId }, { entityType: 'USER', entityId: f.userId }] });
  if (f.from || f.to) and.push({ at: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } });
  if (f.types?.length) and.push({ type: { in: f.types } });
  const where: Prisma.AuditEventWhereInput = { AND: and };
  const page = Math.max(1, Math.floor(f.page ?? 1));

  const [events, total] = await Promise.all([
    prisma.auditEvent.findMany({
      where,
      include: { actor: true },
      orderBy: { id: 'desc' },
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
    }),
    prisma.auditEvent.count({ where }),
  ]);
  const [rows, labels] = await Promise.all([withChanges(events), entityLabels(events)]);
  return {
    items: rows.map((row, i) => {
      const entity = labels.get(`${events[i].entityType}:${events[i].entityId}`);
      return {
        ...row,
        entityType: events[i].entityType,
        entityId: events[i].entityId,
        entityLabel: entity?.label ?? null,
        href: entity?.href ?? null,
      };
    }),
    total,
  };
}

/**
 * Historia jednego urządzenia, najnowsze wpisy na górze: zdarzenia samego
 * sprzętu (w tym kroki zgłoszeń i akcje korygujące) oraz jego skany w sesjach.
 */
export async function getEquipmentHistory(actor: Actor, equipmentId: string): Promise<HistoryRow[]> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const equipment = await prisma.equipment.findUnique({ where: { id: equipmentId }, select: { id: true } });
  if (!equipment) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');
  const events = await prisma.auditEvent.findMany({
    where: {
      OR: [
        { entityType: 'EQUIPMENT', entityId: equipmentId },
        // Skan w sesji jest zapisany na sesji; sprzęt wskazuje pole w treści wpisu.
        { type: 'SESSION_SCAN', after: { path: ['equipmentId'], equals: equipmentId } },
        { type: 'SCAN_UNDONE', before: { path: ['equipmentId'], equals: equipmentId } },
      ],
    },
    include: { actor: true },
    orderBy: { id: 'desc' },
  });
  return withChanges(events);
}
