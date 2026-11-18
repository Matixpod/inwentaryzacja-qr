'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import { addMember, createSession } from '@/server/services/sessions';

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
