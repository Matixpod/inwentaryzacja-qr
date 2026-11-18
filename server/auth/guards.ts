import type { PrismaClient, Role } from '@prisma/client';
import type { Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import type { Actor } from './actor';

const FORBIDDEN = 'Brak uprawnień do tej operacji';

/** Przepuszcza aktywnego aktora o jednej z podanych ról; w przeciwnym razie FORBIDDEN. */
export function requireRole(actor: Actor, ...roles: Role[]): void {
  if (!actor.isActive || !roles.includes(actor.role)) {
    throw new DomainError('FORBIDDEN', FORBIDDEN);
  }
}

/**
 * Uprawnienie kontekstowe zespołu spisowego (§6.3):
 * członek zespołu tej sesji ∧ sesja otwarta. Rola nie ma znaczenia.
 */
export async function requireSessionMember(
  db: Tx | PrismaClient,
  actor: Actor,
  sessionId: string,
): Promise<void> {
  const session = await db.inventorySession.findUnique({
    where: { id: sessionId },
    select: { status: true, members: { where: { userId: actor.id }, select: { userId: true } } },
  });
  if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
  if (!actor.isActive || session.status !== 'OPEN' || session.members.length === 0) {
    throw new DomainError('FORBIDDEN', FORBIDDEN);
  }
}
