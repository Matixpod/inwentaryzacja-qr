import type { SessionStatus, TicketStage } from '@prisma/client';
import { toAuditRow, type AuditRow } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';
import { getMyEquipment, getMyTasks, type MyEquipmentItem, type MyTask } from './my-equipment';
import { listMyTickets, type TicketRow } from './tickets';

// Pulpit zależny od roli (projekt systemu, §11). Użytkownik i osoba z zewnątrz
// dostają wyłącznie własne sprawy: żadna liczba o całej ewidencji do nich nie trafia.

export type GlobalStats = {
  /** Sprzęt w ewidencji, bez zlikwidowanego. */
  total: number;
  /** Wolny = tylko „W magazynie”; sprzęt „W użyciu” jest zajęty. */
  free: number;
  byDepartment: { departmentId: string | null; department: string; count: number }[];
};

export type Dashboard =
  | {
      role: 'ADMIN';
      stats: GlobalStats;
      lost: number;
      toDispose: number;
      valueByDepartment: { department: string; value: string }[];
      recentEvents: AuditRow[];
      tasks: MyTask[];
    }
  | {
      role: 'TECHNICIAN';
      stats: GlobalStats;
      ticketsByStage: Record<TicketStage, number>;
      inRepair: number;
      openSessions: { id: string; name: string; counted: number; mandatory: number }[];
      /** Braki z sesji zamkniętych w ostatnich 30 dniach. */
      recentMissing: number;
      unconfirmedAssignments: number;
      discrepancies: number;
      tasks: MyTask[];
    }
  | { role: 'USER'; items: MyEquipmentItem[]; tickets: TicketRow[]; tasks: MyTask[] }
  | { role: 'AUDITOR'; sessions: { id: string; name: string; status: SessionStatus }[] };

const NO_DEPARTMENT = 'Bez działu';
const RECENT_EVENTS = 10;
const RECENT_DAYS = 30;

type DepartmentRow = { id: string | null; name: string | null; count: number; value: string };

/** Liczba i wartość sprzętu według działu posiadacza; sprzęt bez posiadacza trafia do „Bez działu”. */
async function byDepartment(): Promise<DepartmentRow[]> {
  return prisma.$queryRaw<DepartmentRow[]>`
    SELECT d.id, d.name, count(*)::int AS count, coalesce(sum(e.value), 0)::numeric(14, 2)::text AS value
    FROM "Equipment" e
    LEFT JOIN "User" u ON u.id = e."holderId"
    LEFT JOIN "Department" d ON d.id = u."departmentId"
    WHERE e.status <> 'DISPOSED'
    GROUP BY d.id, d.name`;
}

async function globalStats(rows: DepartmentRow[]): Promise<GlobalStats> {
  const free = await prisma.equipment.count({ where: { status: 'IN_STOCK' } });
  return {
    total: rows.reduce((sum, r) => sum + r.count, 0),
    free,
    byDepartment: rows
      .map((r) => ({ departmentId: r.id, department: r.name ?? NO_DEPARTMENT, count: r.count }))
      .sort((a, b) => b.count - a.count || a.department.localeCompare(b.department, 'pl')),
  };
}

async function openSessions() {
  const sessions = await prisma.inventorySession.findMany({
    where: { status: 'OPEN' },
    select: {
      id: true,
      name: true,
      expected: { where: { optional: false }, select: { equipmentId: true } },
      scans: {
        where: { undone: false, result: { in: COUNTED_RESULTS }, equipmentId: { not: null } },
        select: { equipmentId: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  return sessions.map((s) => {
    const counted = new Set(s.scans.map((x) => x.equipmentId));
    return {
      id: s.id,
      name: s.name,
      mandatory: s.expected.length,
      counted: s.expected.filter((e) => counted.has(e.equipmentId)).length,
    };
  });
}

export async function getDashboard(actor: Actor): Promise<Dashboard> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');

  if (actor.role === 'AUDITOR') {
    const sessions = await prisma.inventorySession.findMany({
      where: { members: { some: { userId: actor.id } } },
      select: { id: true, name: true, status: true },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
    return { role: 'AUDITOR', sessions };
  }

  if (actor.role === 'USER') {
    const [items, tickets, tasks] = await Promise.all([getMyEquipment(actor), listMyTickets(actor), getMyTasks(actor)]);
    return { role: 'USER', items, tickets, tasks };
  }

  const rows = await byDepartment();
  const [stats, tasks] = await Promise.all([globalStats(rows), getMyTasks(actor)]);

  if (actor.role === 'ADMIN') {
    const [lost, toDispose, events] = await Promise.all([
      prisma.equipment.count({ where: { status: 'LOST' } }),
      prisma.equipment.count({ where: { status: 'TO_DISPOSE' } }),
      // Krok zgłoszenia ma dwa wpisy (historia zgłoszenia i sprzętu): na pulpicie pokazujemy ten ze sprzętem.
      prisma.auditEvent.findMany({
        where: { entityType: { not: 'TICKET' } },
        include: { actor: true },
        orderBy: { id: 'desc' },
        take: RECENT_EVENTS,
      }),
    ]);
    return {
      role: 'ADMIN',
      stats,
      lost,
      toDispose,
      valueByDepartment: rows
        .map((r) => ({ department: r.name ?? NO_DEPARTMENT, value: r.value }))
        .sort((a, b) => Number(b.value) - Number(a.value) || a.department.localeCompare(b.department, 'pl')),
      recentEvents: events.map(toAuditRow),
      tasks,
    };
  }

  const since = new Date(Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000);
  const [stages, inRepair, sessions, recentMissing, unconfirmedAssignments, discrepancies] = await Promise.all([
    prisma.ticket.groupBy({ by: ['stage'], _count: { _all: true } }),
    prisma.equipment.count({ where: { status: 'IN_REPAIR' } }),
    openSessions(),
    prisma.expectedItem.count({
      where: { outcome: 'MISSING', session: { status: 'CLOSED', closedAt: { gte: since } } },
    }),
    prisma.assignment.count({ where: { endedAt: null, confirmation: 'PENDING' } }),
    prisma.assignment.count({ where: { endedAt: null, confirmation: 'DISCREPANCY' } }),
  ]);
  const ticketsByStage: Record<TicketStage, number> = { NEW: 0, ACCEPTED: 0, IN_PROGRESS: 0, CLOSED: 0 };
  for (const s of stages) ticketsByStage[s.stage] = s._count._all;

  return {
    role: 'TECHNICIAN',
    stats,
    ticketsByStage,
    inRepair,
    openSessions: sessions,
    recentMissing,
    unconfirmedAssignments,
    discrepancies,
    tasks,
  };
}
