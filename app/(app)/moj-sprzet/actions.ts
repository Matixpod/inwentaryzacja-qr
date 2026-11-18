'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import { confirmReceipt, reportReceiptDiscrepancy } from '@/server/services/my-equipment';

const idSchema = z.string().min(1).max(64);

function parseId(value: unknown): string {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
  return parsed.data;
}

function refresh(): void {
  revalidatePath('/moj-sprzet', 'layout');
  revalidatePath('/');
}

export async function confirmReceiptAction(assignmentId: string): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    await confirmReceipt(actor, parseId(assignmentId));
    return null;
  });
  if (result.ok) refresh();
  return result;
}

export async function reportDiscrepancyAction(assignmentId: string, note: string): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    await reportReceiptDiscrepancy(actor, parseId(assignmentId), typeof note === 'string' ? note : '');
    return null;
  });
  if (result.ok) refresh();
  return result;
}
