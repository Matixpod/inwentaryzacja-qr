import { getActor, type Actor } from '@/server/auth/actor';
import { DomainError, type ErrorCode } from '@/server/domain/errors';

/** Wynik akcji serwerowej w postaci bezpiecznej do przekazania do przeglądarki. */
export type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string };

/**
 * Wspólna otoczka akcji serwerowych: ustala aktora, wywołuje serwis
 * i zamienia błędy domenowe na wynik z kodem i komunikatem po polsku.
 * Każdy inny błąd jest awarią: trafia do logu i na stronę błędu Next.js,
 * a jego treść nie jest pokazywana użytkownikowi.
 */
export async function runAction<T>(
  fn: (actor: Actor) => Promise<T>,
  resolveActor: () => Promise<Actor> = getActor,
): Promise<Result<T>> {
  try {
    const actor = await resolveActor();
    return { ok: true, data: await fn(actor) };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, code: e.code, message: e.message };
    // Transakcja nie doczekała się blokady albo przegrała z inną (Prisma P2028, P2034):
    // nic nie zostało zapisane, wystarczy ponowić.
    const code = (e as { code?: unknown } | null)?.code;
    if (code === 'P2028' || code === 'P2034') {
      console.error(e);
      return { ok: false, code: 'CONFLICT', message: 'Inna operacja właśnie zmienia te dane. Spróbuj ponownie za chwilę.' };
    }
    console.error(e);
    throw e;
  }
}
