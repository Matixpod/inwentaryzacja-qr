import type { ScanResult, SessionScope, SessionStatus } from '@prisma/client';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';

// Podgląd sesji inwentaryzacyjnej (projekt systemu, §9.6): postęp, checklisty
// pokoi i lista problemów. Tylko odczyt; ekrany odpytują te funkcje co kilka sekund.

const PROBLEM_KINDS = ['OTHER_ROOM', 'SURPLUS', 'UNKNOWN_CODE', 'SUSPICIOUS'] as const;
type ProblemKind = (typeof PROBLEM_KINDS)[number];

export type SessionProgress = {
  /** Wszystkie pozycje listy oczekiwanej. */
  total: number;
  /** Pozycje obowiązkowe: tylko ich brak jest brakiem. */
  mandatory: number;
  /** Zaliczone pozycje obowiązkowe. */
  counted: number;
  /** Zaliczone pozycje nieobowiązkowe (sprzęt mobilny z posiadaczem). */
  optionalCounted: number;
  rooms: { roomId: string; name: string; expected: number; counted: number }[];
  members: { userId: string; name: string; scans: number }[];
  recent: { at: Date; by: string; equipmentName: string | null; roomName: string | null; result: ScanResult }[];
  problems: { kind: ProblemKind; scanId: string; label: string }[];
  remote: { equipmentId: string; name: string; holder: string; confirmed: boolean }[];
};

const RECENT_LIMIT = 20;
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;
const roomLabel = (r: { name: string; building: { name: string } | null }) =>
  r.building ? `${r.building.name} / ${r.name}` : r.name;

/**
 * Dostęp do podglądu: Technik i Admin zawsze, pozostali tylko jako członkowie
 * zespołu tej sesji (także po jej zamknięciu: zespół ogląda wynik swojej pracy).
 */
export async function requireSessionAccess(actor: Actor, sessionId: string) {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');
  const session = await prisma.inventorySession.findUnique({
    where: { id: sessionId },
    include: { members: { where: { userId: actor.id }, select: { userId: true } } },
  });
  if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji inwentaryzacyjnej');
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const member = session.members.length > 0;
  if (!staff && !member) throw new DomainError('FORBIDDEN', 'Brak uprawnień do tej operacji');
  return { session, staff, member };
}

/** Identyfikatory sprzętu z zaliczonym, niecofniętym skanem w sesji. */
async function countedEquipment(sessionId: string): Promise<Set<string>> {
  const rows = await prisma.scan.findMany({
    where: { sessionId, undone: false, result: { in: COUNTED_RESULTS }, equipmentId: { not: null } },
    select: { equipmentId: true },
    distinct: ['equipmentId'],
  });
  return new Set(rows.map((r) => r.equipmentId as string));
}

export async function getSessionProgress(actor: Actor, sessionId: string): Promise<SessionProgress> {
  await requireSessionAccess(actor, sessionId);
  const [expected, counted, sessionRooms, members, scansByMember, recent, problems] = await Promise.all([
    prisma.expectedItem.findMany({
      where: { sessionId },
      include: { equipment: { select: { name: true } }, expectedRoom: true, holder: true },
    }),
    countedEquipment(sessionId),
    prisma.sessionRoom.findMany({ where: { sessionId }, include: { room: { include: { building: true } } } }),
    prisma.sessionMember.findMany({ where: { sessionId }, include: { user: true } }),
    prisma.scan.groupBy({
      by: ['scannedById'],
      where: { sessionId, undone: false, result: { in: COUNTED_RESULTS } },
      _count: { _all: true },
    }),
    prisma.scan.findMany({
      where: { sessionId, undone: false },
      include: { scannedBy: true, equipment: { select: { name: true } }, room: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: RECENT_LIMIT,
    }),
    prisma.scan.findMany({
      where: { sessionId, undone: false, result: { in: [...PROBLEM_KINDS] } },
      include: { equipment: { select: { name: true, inventoryNumber: true } }, room: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const mandatory = expected.filter((e) => !e.optional);
  const expectedRoomName = new Map(expected.map((e) => [e.equipmentId, e.expectedRoom.name]));
  const scanCount = new Map(scansByMember.map((s) => [s.scannedById, s._count._all]));

  return {
    total: expected.length,
    mandatory: mandatory.length,
    counted: mandatory.filter((e) => counted.has(e.equipmentId)).length,
    optionalCounted: expected.filter((e) => e.optional && counted.has(e.equipmentId)).length,
    rooms: sessionRooms
      .map((r) => {
        const inRoom = mandatory.filter((e) => e.expectedRoomId === r.roomId);
        return {
          roomId: r.roomId,
          name: roomLabel(r.room),
          expected: inRoom.length,
          // Sprzęt znaleziony gdzie indziej też jest odnaleziony: liczy się w swoim pokoju.
          counted: inRoom.filter((e) => counted.has(e.equipmentId)).length,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    members: members
      .map((m) => ({ userId: m.userId, name: fullName(m.user), scans: scanCount.get(m.userId) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    recent: recent.map((s) => ({
      at: s.createdAt,
      by: fullName(s.scannedBy),
      equipmentName: s.equipment?.name ?? null,
      roomName: s.room?.name ?? null,
      result: s.result,
    })),
    problems: problems.map((s) => {
      const item = s.equipment ? `${s.equipment.name} (${s.equipment.inventoryNumber})` : '';
      const room = s.room?.name ?? '—';
      const kind = s.result as ProblemKind;
      const label =
        kind === 'UNKNOWN_CODE'
          ? `Nieznany kod „${s.rawCode.slice(0, 60)}” w ${room}`
          : kind === 'OTHER_ROOM'
            ? `${item}: zapisany w ${expectedRoomName.get(s.equipmentId ?? '') ?? '—'}, znaleziony w ${room}`
            : kind === 'SURPLUS'
              ? `${item}: nadwyżka w ${room}`
              : `${item}: ten sam kod zeskanowany także w ${room}`;
      return { kind, scanId: s.id, label };
    }),
    remote: expected
      .filter((e) => e.remoteGrantedById !== null)
      .map((e) => ({
        equipmentId: e.equipmentId,
        name: e.equipment.name,
        holder: e.holder ? fullName(e.holder) : '—',
        confirmed: e.outcome === 'MATCH_REMOTE' || counted.has(e.equipmentId),
      })),
  };
}

export type ChecklistItem = {
  equipmentId: string;
  name: string;
  inventoryNumber: string;
  optional: boolean;
  counted: boolean;
};

/** Lista oczekiwana pokoju z ptaszkami (§9.4 p. 2); bez pokoju: cała lista sesji. */
export async function getRoomChecklist(actor: Actor, sessionId: string, roomId: string | null): Promise<ChecklistItem[]> {
  await requireSessionAccess(actor, sessionId);
  const [items, counted] = await Promise.all([
    prisma.expectedItem.findMany({
      where: { sessionId, ...(roomId ? { expectedRoomId: roomId } : {}) },
      include: { equipment: { select: { name: true, inventoryNumber: true } } },
    }),
    countedEquipment(sessionId),
  ]);
  return items
    .map((i) => ({
      equipmentId: i.equipmentId,
      name: i.equipment.name,
      inventoryNumber: i.equipment.inventoryNumber,
      optional: i.optional,
      counted: counted.has(i.equipmentId),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl') || a.inventoryNumber.localeCompare(b.inventoryNumber));
}

export type SessionOverview = {
  id: string;
  name: string;
  scope: SessionScope;
  status: SessionStatus;
  scopeLabel: string;
  createdBy: string;
  createdAt: Date;
  closedAt: Date | null;
  members: { userId: string; name: string; external: boolean }[];
  /** Pytający jest Technikiem lub Adminem (zarządza sesją). */
  staff: boolean;
  /** Pytający jest w zespole spisowym (może skanować, gdy sesja jest otwarta). */
  member: boolean;
};

export async function getSessionOverview(actor: Actor, sessionId: string): Promise<SessionOverview> {
  const { staff, member } = await requireSessionAccess(actor, sessionId);
  const s = await prisma.inventorySession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      department: true,
      createdBy: true,
      rooms: { include: { room: { include: { building: true } } } },
      members: { include: { user: true } },
    },
  });
  return {
    id: s.id,
    name: s.name,
    scope: s.scope,
    status: s.status,
    scopeLabel:
      s.scope === 'DEPARTMENT'
        ? `Dział: ${s.department?.name ?? '—'}`
        : s.rooms.map((r) => roomLabel(r.room)).sort((a, b) => a.localeCompare(b, 'pl')).join(', '),
    createdBy: fullName(s.createdBy),
    createdAt: s.createdAt,
    closedAt: s.closedAt,
    members: s.members
      .map((m) => ({ userId: m.userId, name: fullName(m.user), external: m.user.role === 'AUDITOR' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    staff,
    member,
  };
}
