import type { Role, User } from '@prisma/client';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';

/** Zalogowana osoba w postaci używanej przez serwisy. Rola i aktywność pochodzą z lokalnej bazy. */
export type Actor = {
  id: string;
  role: Role;
  isActive: boolean;
  departmentId: string | null;
};

/** Minimalne dane z sesji Auth0: identyfikator konta, e-mail i informacja, czy adres potwierdzono. */
export type SessionIdentity = { sub: string; email: string; emailVerified: boolean };

/** Prefiks identyfikatorów kont z bazy użytkowników Auth0 (e-mail + hasło). */
const DATABASE_ACCOUNT_PREFIX = 'auth0|';

const NO_ACCESS = 'To konto nie ma dostępu do systemu';

function toActor(user: User): Actor {
  return { id: user.id, role: user.role, isActive: user.isActive, departmentId: user.departmentId };
}

/**
 * Zamienia tożsamość z Auth0 na aktora. Auth0 mówi, kim jest osoba;
 * rola i aktywność są czytane z bazy przy każdym wywołaniu, więc zmiana roli
 * i dezaktywacja działają od następnego żądania, bez czekania na wygaśnięcie sesji.
 */
export async function actorFromSession(session: SessionIdentity | null): Promise<Actor> {
  if (!session) throw new DomainError('UNAUTHENTICATED', 'Zaloguj się, aby kontynuować');

  let user = await prisma.user.findUnique({ where: { auth0Id: session.sub } });

  // Pierwsze logowanie: profil dodany bez konta Auth0 nie ma jeszcze auth0Id.
  // Sam adres e-mail nie dowodzi tożsamości, dlatego łączymy wyłącznie konto
  // z bazy użytkowników Auth0 (nie logowanie społecznościowe) z adresem
  // potwierdzonym przez Auth0. Warunek `auth0Id: null` w zapisie chroni profil,
  // który jest już połączony z innym kontem.
  const mayLink = session.emailVerified && session.sub.startsWith(DATABASE_ACCOUNT_PREFIX);

  if (!user && mayLink) {
    const email = session.email.trim().toLowerCase();
    const linked = await prisma.user.updateMany({
      where: { email, auth0Id: null, isActive: true },
      data: { auth0Id: session.sub },
    });
    if (linked.count === 1) {
      user = await prisma.user.findUnique({ where: { auth0Id: session.sub } });
    }
  }

  if (!user || !user.isActive) throw new DomainError('FORBIDDEN', NO_ACCESS);
  return toActor(user);
}

/** Aktor bieżącego żądania (sesja Auth0 z ciasteczka). */
export async function getActor(): Promise<Actor> {
  // Import dynamiczny: klient Auth0 wymaga zmiennych środowiskowych,
  // których testy logiki nie potrzebują.
  const { auth0 } = await import('@/lib/auth0');
  const session = await auth0.getSession();
  const user = session?.user;
  if (!user?.sub || !user.email) return actorFromSession(null);
  return actorFromSession({
    sub: user.sub,
    email: user.email,
    emailVerified: user.email_verified === true,
  });
}
