import type { Prisma, Role, User } from '@prisma/client';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { getIdentityProvider, type IdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { withDbErrors } from './db-errors';

// Administracja użytkownikami (projekt systemu, §15.3). Wszystko tylko dla Admina.
//
// Operacje nadające lub zmieniające dostęp (zaproszenie, zmiana roli, reaktywacja):
// zmiana w bazie → wywołanie Auth0 → zatwierdzenie. Błąd Auth0 wycofuje zmianę,
// więc baza nie twierdzi czegoś, czego Auth0 nie wykonało.
// Odebranie dostępu (dezaktywacja) działa odwrotnie: najpierw zatwierdzenie
// w bazie, potem Auth0 — awaria usługi zewnętrznej nie może zostawić dostępu.

/** Transakcje z wywołaniem Auth0 potrzebują więcej niż domyślne 5 s. */
const TX_OPTIONS = { timeout: 20_000, maxWait: 5_000 };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value: string, label: string): string {
  const text = value.trim();
  if (!text) throw new DomainError('VALIDATION', `${label} jest wymagane`);
  if (text.length > 100) throw new DomainError('VALIDATION', `${label}: najwyżej 100 znaków`);
  return text;
}

export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) {
    throw new DomainError('VALIDATION', 'Podaj poprawny adres e-mail');
  }
  return email;
}

/** Wywołanie Auth0: awaria usługi zewnętrznej staje się błędem domenowym EXTERNAL. */
async function callIdentity<T>(fn: (identity: IdentityProvider) => Promise<T>): Promise<T> {
  try {
    return await fn(await getIdentityProvider());
  } catch (e) {
    console.error('Błąd dostawcy tożsamości', e);
    throw new DomainError(
      'EXTERNAL',
      'Usługa logowania nie wykonała operacji. Zmiana nie została zapisana, spróbuj ponownie.',
    );
  }
}

async function findUser(tx: Prisma.TransactionClient, id: string): Promise<User> {
  const user = await tx.user.findUnique({ where: { id } });
  if (!user) throw new DomainError('NOT_FOUND', 'Nie znaleziono użytkownika');
  return user;
}

async function assertDepartment(tx: Prisma.TransactionClient, departmentId: string | null) {
  if (departmentId === null) return;
  const found = await tx.department.findUnique({ where: { id: departmentId }, select: { id: true } });
  if (!found) throw new DomainError('NOT_FOUND', 'Nie znaleziono działu');
}

export type InviteInput = {
  email: string;
  firstName: string;
  lastName: string;
  departmentId: string | null;
  role: Role;
};

/** Zakłada profil i konto Auth0; Auth0 wysyła e-mail z linkiem do ustawienia hasła. */
export async function inviteUser(actor: Actor, input: InviteInput): Promise<User> {
  requireRole(actor, 'ADMIN');
  if (input.role === 'AUDITOR') {
    throw new DomainError(
      'VALIDATION',
      'Osoby z zewnątrz (rola Inwentaryzacja) dodaje się w sesji inwentaryzacyjnej',
    );
  }
  const email = normalizeEmail(input.email);
  const firstName = cleanText(input.firstName, 'Imię');
  const lastName = cleanText(input.lastName, 'Nazwisko');
  const conflict = 'Użytkownik o tym adresie e-mail już istnieje';

  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
          throw new DomainError('CONFLICT', conflict);
        }
        await assertDepartment(tx, input.departmentId);
        const { auth0Id } = await callIdentity((identity) =>
          identity.inviteUser({ email, firstName, lastName, role: input.role }),
        );
        const user = await tx.user.create({
          data: { email, firstName, lastName, departmentId: input.departmentId, role: input.role, auth0Id },
        });
        await recordEvent(tx, {
          actorId: actor.id, type: 'USER_INVITED', entityType: 'USER', entityId: user.id,
          after: { email, firstName, lastName, departmentId: input.departmentId, role: input.role },
        });
        return user;
      }, TX_OPTIONS),
    { conflict },
  );
}

export async function updateUser(
  actor: Actor,
  id: string,
  input: { firstName: string; lastName: string; departmentId: string | null },
): Promise<User> {
  requireRole(actor, 'ADMIN');
  const next = {
    firstName: cleanText(input.firstName, 'Imię'),
    lastName: cleanText(input.lastName, 'Nazwisko'),
    departmentId: input.departmentId,
  };
  return prisma.$transaction(async (tx) => {
    const current = await findUser(tx, id);
    await assertDepartment(tx, next.departmentId);
    const keys = (Object.keys(next) as (keyof typeof next)[]).filter((k) => current[k] !== next[k]);
    if (keys.length === 0) return current;
    const user = await tx.user.update({ where: { id }, data: next });
    await recordEvent(tx, {
      actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'USER', entityId: id,
      before: Object.fromEntries(keys.map((k) => [k, current[k]])),
      after: Object.fromEntries(keys.map((k) => [k, next[k]])),
    });
    return user;
  });
}

export async function changeRole(actor: Actor, id: string, role: Role): Promise<User> {
  requireRole(actor, 'ADMIN');
  if (id === actor.id) throw new DomainError('FORBIDDEN', 'Nie można zmienić własnej roli');
  return prisma.$transaction(async (tx) => {
    const current = await findUser(tx, id);
    // Formularz edycji zawsze przesyła rolę: brak zmiany nie jest operacją ani błędem.
    if (current.role === role) return current;
    if (role === 'AUDITOR' || current.role === 'AUDITOR') {
      throw new DomainError(
        'VALIDATION',
        'Rola Inwentaryzacja jest przeznaczona dla osób z zewnątrz i nie podlega zmianie',
      );
    }
    const user = await tx.user.update({ where: { id }, data: { role } });
    await recordEvent(tx, {
      actorId: actor.id, type: 'ROLE_CHANGED', entityType: 'USER', entityId: id,
      before: { role: current.role }, after: { role },
    });
    if (current.auth0Id) {
      const auth0Id = current.auth0Id;
      await callIdentity((identity) => identity.setRole(auth0Id, role));
    }
    return user;
  }, TX_OPTIONS);
}

export type DeactivationResult = {
  user: User;
  /** `false`: dostęp odebrano lokalnie, ale blokada konta w Auth0 się nie powiodła. */
  blockedInAuth0: boolean;
};

/**
 * Dezaktywacja zamiast usuwania; zablokowana, dopóki osoba ma przypisany sprzęt.
 *
 * Odebranie dostępu nie może zależeć od usługi zewnętrznej: zmiana w bazie
 * jest zatwierdzana najpierw i to ona odcina dostęp (autoryzacja czyta
 * `isActive` przy każdym żądaniu). Blokada w Auth0 następuje potem; jej
 * niepowodzenie nie cofa dezaktywacji, a ponowne wywołanie ją ponawia.
 */
export async function deactivateUser(actor: Actor, id: string): Promise<DeactivationResult> {
  requireRole(actor, 'ADMIN');
  if (id === actor.id) throw new DomainError('FORBIDDEN', 'Nie można dezaktywować własnego konta');

  const user = await prisma.$transaction(async (tx) => {
    const current = await findUser(tx, id);
    if (!current.isActive) return current; // ponowienie samej blokady w Auth0
    const held = await tx.equipment.count({ where: { holderId: id } });
    if (held > 0) {
      throw new DomainError(
        'IN_USE',
        `Nie można dezaktywować: osoba ma przypisany sprzęt (${held} szt.). Najpierw przyjmij zwrot.`,
      );
    }
    const updated = await tx.user.update({ where: { id }, data: { isActive: false } });
    await recordEvent(tx, {
      actorId: actor.id, type: 'USER_DEACTIVATED', entityType: 'USER', entityId: id,
      before: { isActive: true }, after: { isActive: false },
    });
    return updated;
  });

  if (!user.auth0Id) return { user, blockedInAuth0: true };
  const auth0Id = user.auth0Id;
  try {
    await callIdentity((identity) => identity.block(auth0Id));
    return { user, blockedInAuth0: true };
  } catch {
    return { user, blockedInAuth0: false };
  }
}

export async function reactivateUser(actor: Actor, id: string): Promise<User> {
  requireRole(actor, 'ADMIN');
  return prisma.$transaction(async (tx) => {
    const current = await findUser(tx, id);
    if (current.isActive) throw new DomainError('VALIDATION', 'Konto jest już aktywne');
    const user = await tx.user.update({ where: { id }, data: { isActive: true } });
    await recordEvent(tx, {
      actorId: actor.id, type: 'USER_REACTIVATED', entityType: 'USER', entityId: id,
      before: { isActive: false }, after: { isActive: true },
    });
    if (current.auth0Id) {
      const auth0Id = current.auth0Id;
      await callIdentity((identity) => identity.unblock(auth0Id));
    }
    return user;
  }, TX_OPTIONS);
}

export type UserFilters = { role?: Role; departmentId?: string; active?: boolean };

export type UserRow = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  company: string | null;
  role: Role;
  isActive: boolean;
  departmentId: string | null;
  department: string | null;
  equipmentCount: number;
  /** Czy osoba zalogowała się choć raz albo ma konto Auth0. */
  hasAccount: boolean;
};

export async function listUsers(actor: Actor, filters: UserFilters): Promise<UserRow[]> {
  requireRole(actor, 'ADMIN');
  const users = await prisma.user.findMany({
    where: { role: filters.role, departmentId: filters.departmentId, isActive: filters.active },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    include: { department: true, _count: { select: { heldEquipment: true } } },
  });
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    company: u.company,
    role: u.role,
    isActive: u.isActive,
    departmentId: u.departmentId,
    department: u.department?.name ?? null,
    equipmentCount: u._count.heldEquipment,
    hasAccount: u.auth0Id !== null,
  }));
}
