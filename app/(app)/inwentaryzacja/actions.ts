'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import { resolveSessionRoom, scanInSession, undoScan, type ScanFeedback } from '@/server/services/scanning';
import { addMember, closeSession, createSession } from '@/server/services/sessions';
import { resolveDiscrepancy } from '@/server/services/discrepancies';
import { addExternalMember } from '@/server/services/external';
import { confirmRemotely, grantRemoteException } from '@/server/services/remote';

const id = z.string().min(1).max(64);
const ids = z.array(id).max(500);

const createSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('ROOMS'), name: z.string(), roomIds: ids, memberIds: ids }),
  z.object({ scope: z.literal('DEPARTMENT'), name: z.string(), departmentId: id, memberIds: ids }),
]);

export type CreateSessionValues = {
  scope: 'ROOMS' | 'DEPARTMENT';
  name: string;
  roomIds: string[];
  departmentId: string;
  memberIds: string[];
};

function refresh(): void {
  revalidatePath('/inwentaryzacja', 'layout');
  revalidatePath('/sprzet', 'layout');
  revalidatePath('/');
}

export async function createSessionAction(values: CreateSessionValues): Promise<Result<{ id: string }>> {
  const result = await runAction(async (actor) => {
    const parsed = createSchema.safeParse(values);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION',
        values?.scope === 'DEPARTMENT' ? 'Wybierz dział' : 'Niepoprawne dane formularza',
      );
    }
    const session = await createSession(actor, parsed.data);
    return { id: session.id };
  });
  if (result.ok) refresh();
  return result;
}

export async function addMemberAction(sessionId: string, userId: string): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    const parsed = z.tuple([id, id]).safeParse([sessionId, userId]);
    if (!parsed.success) throw new DomainError('VALIDATION', 'Wybierz osobę');
    await addMember(actor, parsed.data[0], parsed.data[1]);
    return null;
  });
  if (result.ok) refresh();
  return result;
}

// ------------------------------------------------------------- skanowanie

const scanSchema = z.object({
  rawText: z.string().max(5000),
  roomId: id.nullable(),
  manual: z.boolean(),
});

export type SessionScanOutcome =
  | { kind: 'room'; room: { id: string; name: string } }
  | { kind: 'scan'; feedback: ScanFeedback };

/**
 * Jeden punkt wejścia dla skanera w sesji: kod pomieszczenia ustawia bieżący
 * pokój, każdy inny tekst jest skanem sprzętu. Postępu nie odświeżamy tutaj:
 * ekrany sesji odpytują serwer same.
 */
export async function sessionScanAction(
  sessionId: string,
  values: { rawText: string; roomId: string | null; manual: boolean },
): Promise<Result<SessionScanOutcome>> {
  return runAction(async (actor) => {
    const parsedId = id.safeParse(sessionId);
    const parsed = scanSchema.safeParse(values);
    if (!parsedId.success || !parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane skanu');
    const room = await resolveSessionRoom(actor, parsedId.data, parsed.data.rawText);
    if (room) return { kind: 'room', room } as const;
    return { kind: 'scan', feedback: await scanInSession(actor, parsedId.data, parsed.data) } as const;
  });
}

export async function undoScanAction(scanId: string): Promise<Result<null>> {
  return runAction(async (actor) => {
    const parsed = id.safeParse(scanId);
    if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane');
    await undoScan(actor, parsed.data);
    return null;
  });
}

// ------------------------------------------------- zamknięcie i raport różnic

export async function closeSessionAction(sessionId: string): Promise<Result<{ blockFailed: number }>> {
  const result = await runAction(async (actor) => {
    const parsed = id.safeParse(sessionId);
    if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane');
    const closed = await closeSession(actor, parsed.data);
    return { blockFailed: closed.blockFailed.length };
  });
  if (result.ok) refresh();
  return result;
}

const resolveSchema = z.object({
  target: z.union([z.object({ equipmentId: id }).strict(), z.object({ scanId: id }).strict()]),
  action: z.enum(['UPDATE_LOCATION', 'MARK_LOST', 'MARK_FOUND', 'TO_CLARIFY', 'NOTE']),
  note: z.string().max(2000).optional(),
});

export async function resolveDiscrepancyAction(
  sessionId: string,
  values: { target: { equipmentId: string } | { scanId: string }; action: string; note?: string },
): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    const parsedId = id.safeParse(sessionId);
    const parsed = resolveSchema.safeParse(values);
    if (!parsedId.success || !parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    await resolveDiscrepancy(actor, { sessionId: parsedId.data, ...parsed.data });
    return null;
  });
  if (result.ok) {
    refresh();
    revalidatePath('/zgloszenia', 'layout');
  }
  return result;
}

// ------------------------------------- osoby z zewnątrz i potwierdzenie zdalne

const externalSchema = z.object({
  firstName: z.string().max(200),
  lastName: z.string().max(200),
  email: z.string().max(300),
  company: z.string().max(200).optional(),
});

export async function addExternalMemberAction(
  sessionId: string,
  values: { firstName: string; lastName: string; email: string; company?: string },
): Promise<Result<{ name: string }>> {
  const result = await runAction(async (actor) => {
    const parsedId = id.safeParse(sessionId);
    const parsed = externalSchema.safeParse(values);
    if (!parsedId.success || !parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    const user = await addExternalMember(actor, parsedId.data, parsed.data);
    return { name: `${user.firstName} ${user.lastName}` };
  });
  if (result.ok) refresh();
  return result;
}

export async function grantRemoteAction(sessionId: string, equipmentId: string, reason: string): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    const parsed = z.tuple([id, id, z.string().max(1000)]).safeParse([sessionId, equipmentId, reason]);
    if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    await grantRemoteException(actor, { sessionId: parsed.data[0], equipmentId: parsed.data[1], reason: parsed.data[2] });
    return null;
  });
  if (result.ok) {
    refresh();
    revalidatePath('/moj-sprzet', 'layout');
  }
  return result;
}

export async function confirmRemotelyAction(
  sessionId: string,
  values: { rawText: string; serialSuffix: string },
): Promise<Result<{ equipmentName: string }>> {
  const result = await runAction(async (actor) => {
    const parsedId = id.safeParse(sessionId);
    const parsed = z.object({ rawText: z.string().max(5000), serialSuffix: z.string().max(50) }).safeParse(values);
    if (!parsedId.success || !parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    const feedback = await confirmRemotely(actor, { sessionId: parsedId.data, ...parsed.data });
    return { equipmentName: feedback.equipment?.name ?? '' };
  });
  // Także po błędnej próbie: licznik pozostałych prób na stronie musi się odświeżyć.
  revalidatePath('/moj-sprzet', 'layout');
  revalidatePath('/');
  return result;
}
