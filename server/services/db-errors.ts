import { Prisma } from '@prisma/client';
import { DomainError } from '@/server/domain/errors';

/**
 * Zamienia naruszenia ograniczeń bazy na błędy domenowe:
 * unikalność → CONFLICT, klucz obcy przy usuwaniu → IN_USE.
 * Baza pozostaje ostatecznym strażnikiem także przy równoległych operacjach.
 */
export async function withDbErrors<T>(
  fn: () => Promise<T>,
  messages: { conflict?: string; inUse?: string } = {},
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') {
        throw new DomainError('CONFLICT', messages.conflict ?? 'Taki wpis już istnieje');
      }
      if (e.code === 'P2003') {
        throw new DomainError('IN_USE', messages.inUse ?? 'Nie można usunąć: wpis jest używany');
      }
    }
    throw e;
  }
}
