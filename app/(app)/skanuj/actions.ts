'use server';

import { runAction, type Result } from '@/server/actions';
import { resolveCode, type ResolveResult } from '@/server/services/scan-resolve';

export type ScanTarget =
  | { kind: 'go'; href: string }
  | { kind: 'foreign'; name: string; inventoryNumber: string }
  | { kind: 'unknown' };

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
    return targetFor(result, actor.role === 'ADMIN' || actor.role === 'TECHNICIAN');
  });
}
