import type { User } from '@prisma/client';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { getIdentityProvider, type IdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { withDbErrors } from './db-errors';
import { holdOpenSession } from './session-lock';
import { normalizeEmail } from './users';

// Osoby z zewnątrz w zespole spisowym (projekt systemu, §9.3): audytor albo
// pracownik firmy spisowej. Dostają rolę „Inwentaryzacja” i dostęp wyłącznie
// do skanowania w sesjach, do których je dodano. Zbieramy tylko imię,
// nazwisko, adres e-mail i opcjonalnie nazwę firmy.

/** Transakcja z wywołaniem Auth0 potrzebuje więcej niż domyślne 5 s. */
const TX_OPTIONS = { timeout: 20_000, maxWait: 5_000 };

function cleanText(value: string | undefined, label: string, required: boolean): string | null {
  const text = (typeof value === 'string' ? value : '').trim();
  if (!text) {
    if (required) throw new DomainError('VALIDATION', `${label} jest wymagane`);
    return null;
  }
  if (text.length > 100) throw new DomainError('VALIDATION', `${label}: najwyżej 100 znaków`);
  return text;
}

/** Nadanie dostępu: awaria Auth0 wycofuje całą operację (baza nie twierdzi czegoś, czego Auth0 nie zrobiło). */
async function callIdentity<T>(fn: (identity: IdentityProvider) => Promise<T>): Promise<T> {
  try {
    return await fn(await getIdentityProvider());
  } catch (e) {
    console.error('Błąd dostawcy tożsamości', e);
    throw new DomainError('EXTERNAL', 'Usługa logowania nie wykonała operacji. Osoba nie została dodana, spróbuj ponownie.');
  }
}

export async function addExternalMember(
  actor: Actor,
  sessionId: string,
  input: { firstName: string; lastName: string; email: string; company?: string },
): Promise<User> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const email = normalizeEmail(input.email);
  const firstName = cleanText(input.firstName, 'Imię', true) as string;
  const lastName = cleanText(input.lastName, 'Nazwisko', true) as string;
  const company = cleanText(input.company, 'Firma', false);

  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        // Blokada trzyma sesję otwartą także na czas wywołania Auth0: zamknięcie poczeka
        // i odbierze dostęp już z tą osobą w zespole.
        const open = await holdOpenSession(tx, sessionId);
        const session = await tx.inventorySession.findUnique({ where: { id: sessionId }, select: { status: true } });
        if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
        if (!open || session.status !== 'OPEN') throw new DomainError('VALIDATION', 'Sesja jest już zamknięta');

        const context = { sessionId };
        let user = await tx.user.findUnique({ where: { email } });

        if (!user) {
          // Nowe konto: zawsze rola „Inwentaryzacja”, bez działu. Technik nie nada tędy innej roli.
          const { auth0Id } = await callIdentity((identity) =>
            identity.inviteUser({ email, firstName, lastName, role: 'AUDITOR' }),
          );
          user = await tx.user.create({
            data: { email, firstName, lastName, company, role: 'AUDITOR', departmentId: null, auth0Id },
          });
          await recordEvent(tx, {
            actorId: actor.id, type: 'USER_INVITED', entityType: 'USER', entityId: user.id,
            after: { email, firstName, lastName, company, role: 'AUDITOR' }, context,
          });
        } else if (user.role === 'AUDITOR') {
          if (!user.isActive) {
            // Ten sam adres wraca do pracy: reaktywacja istniejącego konta zamiast duplikatu.
            const auth0Id = user.auth0Id;
            if (auth0Id) await callIdentity((identity) => identity.unblock(auth0Id));
            user = await tx.user.update({ where: { id: user.id }, data: { isActive: true } });
            await recordEvent(tx, {
              actorId: actor.id, type: 'USER_REACTIVATED', entityType: 'USER', entityId: user.id,
              before: { isActive: false }, after: { isActive: true }, context,
            });
          }
        } else if (!user.isActive) {
          // Konto pracownika przywraca Admin w Administracji, nie formularz sesji.
          throw new DomainError('VALIDATION', 'Ten adres należy do nieaktywnego konta pracownika. Reaktywuje je Admin.');
        }

        const member = await tx.sessionMember.findUnique({
          where: { sessionId_userId: { sessionId, userId: user.id } },
        });
        if (member) throw new DomainError('CONFLICT', 'Ta osoba jest już w zespole spisowym');
        await tx.sessionMember.create({ data: { sessionId, userId: user.id } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'SESSION_MEMBER_ADDED', entityType: 'SESSION', entityId: sessionId,
          after: { userId: user.id }, context,
        });
        return user;
      }, TX_OPTIONS),
    { conflict: 'Użytkownik o tym adresie e-mail już istnieje' },
  );
}
