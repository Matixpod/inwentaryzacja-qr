import { DomainError, type ErrorCode } from '@/server/domain/errors';

// Wspólne odpowiedzi tras API (dokumenty, podgląd sesji). Trasy nie mają
// własnej logiki uprawnień: błąd domenowy z serwisu zamieniają na kod HTTP.

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  INVALID_TRANSITION: 409,
  LOCKED_BY_SESSION: 409,
  CONFLICT: 409,
  IN_USE: 409,
  EXTERNAL: 502,
};

export const NO_STORE = { 'Cache-Control': 'no-store' };

/** Odpowiedź JSON dla błędu domenowego; każdy inny błąd jest awarią i idzie dalej. */
export function errorResponse(e: unknown): Response {
  if (e instanceof DomainError) {
    return Response.json({ code: e.code, message: e.message }, { status: STATUS[e.code], headers: NO_STORE });
  }
  throw e;
}
