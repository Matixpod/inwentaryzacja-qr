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
    console.error(e);
    throw e;
  }
}
