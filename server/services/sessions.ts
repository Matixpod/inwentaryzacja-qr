import type { ExpectedOutcome, InventorySession, SessionScope, SessionStatus } from '@prisma/client';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { getIdentityProvider } from '@/server/auth/identity';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { withDbErrors } from './db-errors';
import { holdOpenSession } from './session-lock';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';

// Sesje inwentaryzacyjne (projekt systemu, §9.1–9.2): zakres, zespół spisowy,
// zamrożona lista oczekiwana i blokada ruchów sprzętu z tej listy.

const STAFF = ['ADMIN', 'TECHNICIAN'] as const;

/** Klucz blokady doradczej: sesje zakłada się pojedynczo, żeby zakresy się nie nałożyły. */
const SESSION_LOCK_KEY = 4242;

type RoomsScope = { scope: 'ROOMS'; roomIds: string[] };
type DepartmentScope = { scope: 'DEPARTMENT'; departmentId: string };

export type CreateSessionInput =
  | ({ name: string; memberIds: string[] } & RoomsScope)
  | ({ name: string; memberIds: string[] } & DepartmentScope);

export type ExpectedDraft = {
  equipmentId: string;
  expectedRoomId: string;
  holderId: string | null;
  optional: boolean;
};

/**
 * Lista oczekiwana dla zakresu (§9.1). Pomieszczenia: cały sprzęt, który tam
 * stoi; sprzęt mobilny z posiadaczem jest nieobowiązkowy, bo właściciel mógł
 * go zabrać. Dział: sprzęt osób z działu, gdziekolwiek jest.
 * Sprzęt zagubiony i zlikwidowany nie jest oczekiwany.
 */
export async function buildExpectedList(tx: Tx, scope: RoomsScope | DepartmentScope): Promise<ExpectedDraft[]> {
  const where =
    scope.scope === 'ROOMS'
      ? { roomId: { in: scope.roomIds } }
      : { holder: { departmentId: scope.departmentId } };
  // Blokada wierszy: operacja na sprzęcie, która właśnie trwa, kończy się przed
  // zamrożeniem listy, a każda późniejsza zobaczy już blokadę sesji.
  // Rzutowanie: Prisma zwraca identyfikatory jako tekst, zapytanie surowe wymaga tablicy.
  const candidates = await tx.equipment.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } });
  const ids = candidates.map((c) => c.id);
  if (ids.length === 0) return [];
  await tx.$queryRaw`SELECT id FROM "Equipment" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;

  const items = await tx.equipment.findMany({
    where: { ...where, id: { in: ids }, status: { notIn: ['LOST', 'DISPOSED'] } },
    select: { id: true, roomId: true, holderId: true, category: { select: { mobility: true } } },
    orderBy: { id: 'asc' },
  });
  return items.map((e) => ({
    equipmentId: e.id,
    expectedRoomId: e.roomId,
    holderId: e.holderId,
    optional: scope.scope === 'ROOMS' && e.category.mobility === 'MOBILE' && e.holderId !== null,
  }));
}

function cleanName(value: string): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new DomainError('VALIDATION', 'Podaj nazwę sesji');
  if (name.length > 100) throw new DomainError('VALIDATION', 'Nazwa sesji: najwyżej 100 znaków');
  return name;
}

/** Członek zespołu spisowego: aktywna osoba, dowolna rola (§6.3). */
async function assertMembers(tx: Tx, memberIds: string[]): Promise<void> {
  const users = await tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, isActive: true } });
  if (users.length !== memberIds.length) throw new DomainError('NOT_FOUND', 'Nie znaleziono osoby z zespołu');
  if (users.some((u) => !u.isActive)) {
    throw new DomainError('VALIDATION', 'Do zespołu spisowego można dodać tylko aktywne osoby');
  }
}

export async function createSession(actor: Actor, input: CreateSessionInput): Promise<InventorySession> {
  requireRole(actor, ...STAFF);
  const name = cleanName(input.name);
  const memberIds = [...new Set(input.memberIds)];
  if (memberIds.length === 0) throw new DomainError('VALIDATION', 'Wybierz co najmniej jedną osobę do zespołu spisowego');
  const roomIds = input.scope === 'ROOMS' ? [...new Set(input.roomIds)] : [];
  if (input.scope === 'ROOMS' && roomIds.length === 0) {
    throw new DomainError('VALIDATION', 'Wybierz co najmniej jedno pomieszczenie');
  }

  return prisma.$transaction(async (tx) => {
    // Jedna sesja naraz przechodzi przez sprawdzenie nakładania się zakresów.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SESSION_LOCK_KEY})`;

    if (input.scope === 'ROOMS') {
      const rooms = await tx.room.findMany({ where: { id: { in: roomIds } }, select: { kind: true } });
      if (rooms.length !== roomIds.length) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
      if (rooms.some((r) => r.kind === 'OFFSITE')) {
        throw new DomainError('VALIDATION', '„Poza siedzibą” nie jest pomieszczeniem do spisania: użyj zakresu „dział”');
      }
    } else if (!(await tx.department.findUnique({ where: { id: input.departmentId }, select: { id: true } }))) {
      throw new DomainError('NOT_FOUND', 'Nie znaleziono działu');
    }
    await assertMembers(tx, memberIds);

    const expected = await buildExpectedList(
      tx,
      input.scope === 'ROOMS' ? { scope: 'ROOMS', roomIds } : { scope: 'DEPARTMENT', departmentId: input.departmentId },
    );
    if (expected.length === 0) throw new DomainError('VALIDATION', 'W wybranym zakresie nie ma sprzętu do spisania');

    // Jeden sprzęt może być w co najwyżej jednej otwartej sesji (§9.2 p. 5).
    const overlap = await tx.expectedItem.findFirst({
      where: { equipmentId: { in: expected.map((e) => e.equipmentId) }, session: { status: 'OPEN' } },
      select: { session: { select: { name: true } }, equipment: { select: { inventoryNumber: true } } },
    });
    if (overlap) {
      throw new DomainError(
        'CONFLICT',
        `Zakres nakłada się na otwartą sesję „${overlap.session.name}” (np. sprzęt ${overlap.equipment.inventoryNumber})`,
      );
    }

    const session = await tx.inventorySession.create({
      data: {
        name,
        scope: input.scope,
        departmentId: input.scope === 'DEPARTMENT' ? input.departmentId : null,
        createdById: actor.id,
        rooms: { create: roomIds.map((roomId) => ({ roomId })) },
        members: { create: memberIds.map((userId) => ({ userId })) },
      },
    });
    await tx.expectedItem.createMany({ data: expected.map((e) => ({ ...e, sessionId: session.id })) });
    await recordEvent(tx, {
      actorId: actor.id, type: 'SESSION_OPENED', entityType: 'SESSION', entityId: session.id,
      after: {
        name, scope: input.scope, roomIds, departmentId: session.departmentId, memberIds,
        expected: expected.length,
      },
      context: { sessionId: session.id },
    });
    return session;
  }, { timeout: 20_000 });
}

export async function addMember(actor: Actor, sessionId: string, userId: string): Promise<void> {
  requireRole(actor, ...STAFF);
  await withDbErrors(() => prisma.$transaction(async (tx) => {
    // Sesja zostaje otwarta do końca transakcji: nie da się dodać osoby do sesji, która właśnie się zamyka.
    const open = await holdOpenSession(tx, sessionId);
    const session = await tx.inventorySession.findUnique({
      where: { id: sessionId },
      select: { status: true, members: { where: { userId }, select: { userId: true } } },
    });
    if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
    if (!open || session.status !== 'OPEN') throw new DomainError('VALIDATION', 'Sesja jest już zamknięta');
    if (session.members.length > 0) throw new DomainError('CONFLICT', 'Ta osoba jest już w zespole spisowym');
    await assertMembers(tx, [userId]);
    await tx.sessionMember.create({ data: { sessionId, userId } });
    await recordEvent(tx, {
      actorId: actor.id, type: 'SESSION_MEMBER_ADDED', entityType: 'SESSION', entityId: sessionId,
      after: { userId }, context: { sessionId },
    });
  }), { conflict: 'Ta osoba jest już w zespole spisowym' });
}

export type CloseResult = {
  session: InventorySession;
  /** Konta osób z zewnątrz, które straciły dostęp (brak innych otwartych sesji). */
  deactivated: string[];
  /** Konta, których nie udało się zablokować w Auth0; lokalnie są już nieaktywne. */
  blockFailed: string[];
};

/**
 * Zamknięcie sesji (§9.7): wynik każdej pozycji listy oczekiwanej, koniec
 * blokady ruchów, odebranie dostępu osobom z zewnątrz.
 *
 * Odebranie dostępu działa jak dezaktywacja użytkownika: najpierw zatwierdzenie
 * w bazie, dopiero potem blokada w Auth0. Awaria usługi zewnętrznej nie może
 * ani zatrzymać zamknięcia, ani zostawić komuś dostępu: autoryzacja czyta bazę.
 */
export async function closeSession(actor: Actor, sessionId: string): Promise<CloseResult> {
  requireRole(actor, ...STAFF);
  const closed = await prisma.$transaction(async (tx) => {
    // Zamknięcia idą pojedynczo (ta sama blokada co zakładanie sesji): dwie sesje jednej osoby
    // z zewnątrz zamykane naraz muszą widzieć nawzajem swój wynik, inaczej żadna nie odbierze jej dostępu.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SESSION_LOCK_KEY})`;
    // FOR UPDATE: czeka na trwające skany (trzymają sesję FOR SHARE) i wyklucza drugie zamknięcie.
    const rows = await tx.$queryRaw<{ status: SessionStatus }[]>`
      SELECT status FROM "InventorySession" WHERE id = ${sessionId} FOR UPDATE`;
    if (rows.length === 0) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
    if (rows[0].status !== 'OPEN') throw new DomainError('VALIDATION', 'Sesja jest już zamknięta');

    const [expected, scans] = await Promise.all([
      tx.expectedItem.findMany({ where: { sessionId }, select: { id: true, equipmentId: true, optional: true } }),
      tx.scan.findMany({
        where: { sessionId, undone: false, result: { in: COUNTED_RESULTS }, equipmentId: { not: null } },
        select: { equipmentId: true, result: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    // Zaliczony skan jest najwyżej jeden na sprzęt: kolejne dostają „już zeskanowany”.
    const scanned = new Map<string, ExpectedOutcome>();
    for (const scan of scans) {
      if (scan.equipmentId && scan.result !== 'SURPLUS' && !scanned.has(scan.equipmentId)) {
        scanned.set(scan.equipmentId, scan.result as ExpectedOutcome);
      }
    }
    const byOutcome = new Map<ExpectedOutcome, string[]>();
    for (const item of expected) {
      const outcome = scanned.get(item.equipmentId) ?? (item.optional ? 'OPTIONAL_NOT_SCANNED' : 'MISSING');
      byOutcome.set(outcome, [...(byOutcome.get(outcome) ?? []), item.id]);
    }
    for (const [outcome, ids] of byOutcome) {
      await tx.expectedItem.updateMany({ where: { id: { in: ids } }, data: { outcome } });
    }
    const session = await tx.inventorySession.update({
      where: { id: sessionId },
      data: { status: 'CLOSED', closedAt: new Date() },
    });

    // Osoby z zewnątrz tracą dostęp, gdy zamknięte są wszystkie ich sesje (§9.3).
    const leaving = await tx.user.findMany({
      where: {
        role: 'AUDITOR',
        isActive: true,
        memberships: { some: { sessionId }, none: { session: { status: 'OPEN' } } },
      },
      select: { id: true, auth0Id: true },
      orderBy: { id: 'asc' },
    });
    for (const user of leaving) {
      await tx.user.update({ where: { id: user.id }, data: { isActive: false } });
      await recordEvent(tx, {
        actorId: actor.id, type: 'USER_DEACTIVATED', entityType: 'USER', entityId: user.id,
        before: { isActive: true }, after: { isActive: false },
        context: { sessionId, reason: 'zamknięcie ostatniej sesji osoby z zewnątrz' },
      });
    }
    await recordEvent(tx, {
      actorId: actor.id, type: 'SESSION_CLOSED', entityType: 'SESSION', entityId: sessionId,
      after: Object.fromEntries([...byOutcome].map(([outcome, ids]) => [outcome, ids.length])),
      context: { sessionId },
    });
    return { session, leaving };
  }, { timeout: 20_000 });

  const blockFailed: string[] = [];
  for (const user of closed.leaving) {
    if (!user.auth0Id) continue;
    try {
      await (await getIdentityProvider()).block(user.auth0Id);
    } catch (e) {
      console.error('Nie udało się zablokować konta w Auth0', e);
      blockFailed.push(user.id);
    }
  }
  return { session: closed.session, deactivated: closed.leaving.map((u) => u.id), blockFailed };
}

export type SessionRow = {
  id: string;
  name: string;
  scope: SessionScope;
  status: SessionStatus;
  /** „Budynek / pokój, …” albo „Dział: nazwa”. */
  scopeLabel: string;
  expected: number;
  members: number;
  createdAt: Date;
  closedAt: Date | null;
};

const roomLabel = (r: { name: string; building: { name: string } | null }) =>
  r.building ? `${r.building.name} / ${r.name}` : r.name;

/** Technik i Admin: wszystkie sesje; pozostali: tylko te, w których są w zespole. */
export async function listSessions(actor: Actor): Promise<SessionRow[]> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const sessions = await prisma.inventorySession.findMany({
    where: staff ? {} : { members: { some: { userId: actor.id } } },
    include: {
      department: { select: { name: true } },
      rooms: { include: { room: { include: { building: true } } }, orderBy: { room: { name: 'asc' } } },
      _count: { select: { expected: true, members: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 200,
  });
  return sessions.map((s) => ({
    id: s.id,
    name: s.name,
    scope: s.scope,
    status: s.status,
    scopeLabel:
      s.scope === 'DEPARTMENT'
        ? `Dział: ${s.department?.name ?? '—'}`
        : s.rooms.slice(0, 3).map((r) => roomLabel(r.room)).join(', ') +
          (s.rooms.length > 3 ? ` i ${s.rooms.length - 3} innych` : ''),
    expected: s._count.expected,
    members: s._count.members,
    createdAt: s.createdAt,
    closedAt: s.closedAt,
  }));
}

export type SessionFormOptions = {
  rooms: { id: string; label: string; building: string | null }[];
  departments: { id: string; label: string }[];
  people: { id: string; label: string }[];
};

/** Opcje formularza nowej sesji: pokoje do spisania, działy i osoby do zespołu. */
export async function getSessionFormOptions(actor: Actor): Promise<SessionFormOptions> {
  requireRole(actor, ...STAFF);
  const [rooms, departments, people] = await Promise.all([
    prisma.room.findMany({
      where: { kind: { not: 'OFFSITE' } },
      include: { building: true },
      orderBy: [{ building: { name: 'asc' } }, { name: 'asc' }],
    }),
    prisma.department.findMany({ orderBy: { name: 'asc' } }),
    prisma.user.findMany({
      where: { isActive: true },
      include: { department: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
  ]);
  const base = (p: (typeof people)[number]) =>
    `${p.lastName} ${p.firstName}${p.department ? ` (${p.department.name})` : p.company ? ` (${p.company})` : ''}`;
  // Imiennicy (także w tym samym dziale) muszą dać się odróżnić: dopisujemy adres e-mail.
  const seen = new Map<string, number>();
  for (const p of people) seen.set(base(p), (seen.get(base(p)) ?? 0) + 1);

  return {
    rooms: rooms.map((r) => ({ id: r.id, label: roomLabel(r), building: r.building?.name ?? null })),
    departments: departments.map((d) => ({ id: d.id, label: d.name })),
    people: people.map((p) => ({
      id: p.id,
      label: (seen.get(base(p)) ?? 0) > 1 ? `${base(p)} · ${p.email}` : base(p),
    })),
  };
}
