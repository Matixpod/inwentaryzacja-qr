'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import {
  acceptTicket, closeTicket, createTicket, startRepair, startSearch,
} from '@/server/services/tickets';

const id = z.string().min(1).max(64);

const createSchema = z.object({
  equipmentId: id,
  type: z.enum(['FAILURE', 'LOSS']),
  description: z.string(),
});

const stepSchema = z.discriminatedUnion('step', [
  z.object({ step: z.enum(['ACCEPT', 'START_REPAIR', 'START_SEARCH']) }),
  z.object({
    step: z.literal('CLOSE'),
    result: z.enum(['RESOLVED_ON_SITE', 'REPAIRED', 'UNREPAIRABLE', 'FOUND', 'LOSS_CONFIRMED', 'UNFOUNDED']),
  }),
]);

/** Zgłoszenie zmienia też kartę sprzętu, „Mój sprzęt” i liczniki na pulpicie. */
function refresh(): void {
  revalidatePath('/zgloszenia', 'layout');
  revalidatePath('/moj-sprzet', 'layout');
  revalidatePath('/sprzet', 'layout');
  revalidatePath('/');
}

export async function createTicketAction(values: Record<string, string>): Promise<Result<{ id: string }>> {
  const result = await runAction(async (actor) => {
    const parsed = createSchema.safeParse(values);
    if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    const ticket = await createTicket(actor, parsed.data);
    return { id: ticket.id };
  });
  if (result.ok) refresh();
  return result;
}

/** Jedna akcja dla wszystkich kroków obsługi; reguły etapów sprawdza serwis. */
export async function ticketStepAction(ticketId: string, values: Record<string, string>): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    const parsedId = id.safeParse(ticketId);
    const parsed = stepSchema.safeParse(values);
    if (!parsedId.success || !parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    const v = parsed.data;
    switch (v.step) {
      case 'ACCEPT':
        await acceptTicket(actor, parsedId.data);
        break;
      case 'START_REPAIR':
        await startRepair(actor, parsedId.data);
        break;
      case 'START_SEARCH':
        await startSearch(actor, parsedId.data);
        break;
      case 'CLOSE':
        await closeTicket(actor, parsedId.data, v.result);
        break;
    }
    return null;
  });
  if (result.ok) refresh();
  return result;
}
