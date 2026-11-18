'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import * as users from '@/server/services/users';

const roleSchema = z.enum(['ADMIN', 'TECHNICIAN', 'AUDITOR', 'USER']);
const personSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  // Pusty wybór w formularzu oznacza brak działu.
  departmentId: z.string().transform((v) => (v === '' ? null : v)),
});
const inviteSchema = personSchema.extend({ email: z.string(), role: roleSchema });
const idSchema = z.string().min(1);

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
  return parsed.data;
}

async function done<T>(result: Result<T>): Promise<Result<null>> {
  if (!result.ok) return result;
  revalidatePath('/admin', 'layout');
  return { ok: true, data: null };
}

export async function inviteUserAction(values: Record<string, string>) {
  return done(await runAction((a) => users.inviteUser(a, parse(inviteSchema, values))));
}

export async function updateUserAction(id: string, values: Record<string, string>) {
  return done(
    await runAction(async (a) => {
      const userId = parse(idSchema, id);
      await users.updateUser(a, userId, parse(personSchema, values));
      // Rola jest w tym samym formularzu; serwis pomija ją, gdy się nie zmieniła.
      if (values.role !== undefined && userId !== a.id) {
        await users.changeRole(a, userId, parse(roleSchema, values.role));
      }
    }),
  );
}

/** `warning`: operacja się powiodła, ale wymaga uwagi administratora. */
export async function setUserActiveAction(
  id: string,
  active: boolean,
): Promise<Result<{ warning: string | null }>> {
  const result = await runAction(async (a) => {
    const userId = parse(idSchema, id);
    if (active) {
      await users.reactivateUser(a, userId);
      return { warning: null };
    }
    const { blockedInAuth0 } = await users.deactivateUser(a, userId);
    return {
      warning: blockedInAuth0
        ? null
        : 'Konto nie ma już dostępu do systemu, ale nie udało się zablokować go w usłudze logowania. Zablokuj je ręcznie w panelu Auth0.',
    };
  });
  if (result.ok) revalidatePath('/admin', 'layout');
  return result;
}
