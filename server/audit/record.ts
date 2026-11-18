import type { AuditEntity, AuditEvent, AuditEventType, Prisma, User } from '@prisma/client';
import type { Tx } from '@/server/db';
import { AUDIT_EVENT_LABELS } from '@/server/domain/labels';

export type AuditContext = {
  sessionId?: string;
  ticketId?: string;
  importId?: string;
  assignmentId?: string;
  reason?: string;
};

export type AuditInput = {
  /** `null` dla zdarzeń systemowych (bez zalogowanej osoby). */
  actorId: string | null;
  type: AuditEventType;
  entityType: AuditEntity;
  entityId: string;
  before?: unknown;
  after?: unknown;
  context?: AuditContext;
};

/** Decimal → tekst, Date → ISO 8601, BigInt → tekst; `undefined` oznacza brak wartości. */
function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as Prisma.InputJsonValue;
}

/**
 * Dopisuje zdarzenie do rejestru. Przyjmuje wyłącznie klienta transakcji:
 * wpis powstaje w tej samej transakcji co zmiana, którą opisuje, więc
 * albo zapisują się oba, albo żadne.
 */
export async function recordEvent(tx: Tx, e: AuditInput): Promise<void> {
  await tx.auditEvent.create({
    data: {
      actorId: e.actorId,
      type: e.type,
      entityType: e.entityType,
      entityId: e.entityId,
      before: toJson(e.before),
      after: toJson(e.after),
      context: toJson(e.context),
    },
  });
}

/** Wiele zdarzeń jednym poleceniem (import): te same zasady co `recordEvent`. */
export async function recordEvents(tx: Tx, events: AuditInput[]): Promise<void> {
  if (events.length === 0) return;
  await tx.auditEvent.createMany({
    data: events.map((e) => ({
      actorId: e.actorId,
      type: e.type,
      entityType: e.entityType,
      entityId: e.entityId,
      before: toJson(e.before),
      after: toJson(e.after),
      context: toJson(e.context),
    })),
  });
}

/** Wiersz historii w postaci dla interfejsu, raportów i eksportu. */
export type AuditRow = {
  id: string;
  at: Date;
  actor: string | null;
  type: AuditEventType;
  label: string;
  before: unknown;
  after: unknown;
  context: unknown;
};

export function toAuditRow(e: AuditEvent & { actor: User | null }): AuditRow {
  return {
    id: e.id.toString(),
    at: e.at,
    actor: e.actor ? `${e.actor.firstName} ${e.actor.lastName}` : null,
    type: e.type,
    label: AUDIT_EVENT_LABELS[e.type],
    before: e.before,
    after: e.after,
    context: e.context,
  };
}
