'use server';

import { runAction, type Result } from '@/server/actions';
import { getMyTasks } from '@/server/services/my-equipment';
import { resolveCode, type ResolveResult } from '@/server/services/scan-resolve';

export type ScanTarget =
  | { kind: 'go'; href: string }
  | { kind: 'foreign'; name: string; inventoryNumber: string }
  /** `sessionHref`: pytający jest w zespole otwartej sesji i pewnie chciał skanować w niej. */
  | { kind: 'unknown'; sessionHref?: string };

/** Adres widoku dla rozpoznanego obiektu, zależnie od roli. */
function targetFor(result: ResolveResult, staff: boolean): ScanTarget {
  switch (result.kind) {
    case 'equipment':
      return { kind: 'go', href: staff ? `/sprzet/${result.id}` : `/moj-sprzet/${result.id}` };
    case 'room':
      return { kind: 'go', href: `/pomieszczenia/${result.id}` };
    case 'foreign':
      return result;
    case 'unknown':
      return result;
  }
}

export async function resolveScanAction(text: string): Promise<Result<ScanTarget>> {
  return runAction(async (actor) => {
    const result = await resolveCode(actor, typeof text === 'string' ? text : '');
    const target = targetFor(result, actor.role === 'ADMIN' || actor.role === 'TECHNICIAN');
    if (target.kind !== 'unknown') return target;
    // Kod pomieszczenia albo sprzętu z sesji zeskanowany poza nią: podpowiadamy właściwy ekran (§10.3).
    const membership = (await getMyTasks(actor)).find((t) => t.kind === 'SESSION_MEMBER');
    return membership ? { kind: 'unknown', sessionHref: `/inwentaryzacja/${membership.sessionId}/skanuj` } : target;
  });
}
