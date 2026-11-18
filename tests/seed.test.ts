import { beforeAll, describe, expect, it } from 'vitest';
import { seed } from '@/prisma/seed';
import { prisma } from '@/server/db';
import { resetDb } from '@/tests/helpers/db';
import { setIdentityProvider } from '@/server/auth/identity';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

// Dane demonstracyjne powstają przez serwisy, więc zakładamy je raz dla całego pliku.
beforeAll(async () => {
  await resetDb();
  setIdentityProvider(new FakeIdentityProvider());
  await seed(prisma);
}, 180_000);

const counts = async () => ({
  equipment: await prisma.equipment.count(),
  users: await prisma.user.count(),
  rooms: await prisma.room.count(),
  buildings: await prisma.building.count(),
  departments: await prisma.department.count(),
  categories: await prisma.category.count(),
  tickets: await prisma.ticket.count(),
  sessions: await prisma.inventorySession.count(),
  assignments: await prisma.assignment.count(),
  events: await prisma.auditEvent.count(),
});

describe('seed', () => {
  it('seed tworzy 300 sztuk, 41 osób i co najmniej jedno zdarzenie historii na sztukę', async () => {
    const c = await counts();
    expect(c).toMatchObject({ equipment: 300, users: 41, buildings: 2, departments: 4, categories: 7, tickets: 5, sessions: 1 });
    expect(c.rooms).toBe(14 + 3); // 14 pomieszczeń i 3 systemowe

    const withHistory = await prisma.auditEvent.findMany({
      where: { entityType: 'EQUIPMENT' }, select: { entityId: true }, distinct: ['entityId'],
    });
    expect(withHistory).toHaveLength(300);
  });

  it('role: 1 Admin, 2 Techników, 37 Użytkowników i 1 nieaktywna osoba z zewnątrz', async () => {
    const byRole = await prisma.user.groupBy({ by: ['role', 'isActive'], _count: { _all: true } });
    const count = (role: string, isActive: boolean) => byRole.find((r) => r.role === role && r.isActive === isActive)?._count._all ?? 0;
    expect([count('ADMIN', true), count('TECHNICIAN', true), count('USER', true), count('AUDITOR', false)]).toEqual([1, 2, 37, 1]);
    // Konta demo, które skrypt łączy z Auth0.
    const emails = (await prisma.user.findMany({ select: { email: true } })).map((u) => u.email);
    expect(emails).toEqual(expect.arrayContaining([
      'admin@demo.example', 'technik@demo.example', 'uzytkownik@demo.example', 'audytor@demo.example',
    ]));
  });

  it('mieszanka statusów zgodna z regułami: poza siedzibą, w użyciu, w naprawie, zagubiony', async () => {
    const byStatus = Object.fromEntries(
      (await prisma.equipment.groupBy({ by: ['status'], _count: { _all: true } })).map((s) => [s.status, s._count._all]),
    );
    for (const status of ['IN_STOCK', 'IN_USE', 'ASSIGNED', 'IN_REPAIR', 'LOST', 'TO_DISPOSE', 'DISPOSED']) {
      expect(byStatus[status] ?? 0, status).toBeGreaterThan(0);
    }
    expect(await prisma.equipment.count({ where: { roomId: 'room_offsite', category: { name: 'Laptopy' } } })).toBe(5);
    // Niezmienniki modelu (§7.2): wydany ma posiadacza, w użyciu nie ma i nie stoi w magazynie.
    expect(await prisma.equipment.count({ where: { status: 'ASSIGNED', holderId: null } })).toBe(0);
    expect(await prisma.equipment.count({ where: { status: 'IN_USE', OR: [{ holderId: { not: null } }, { roomId: 'room_warehouse' }] } })).toBe(0);
    expect(await prisma.equipment.count({ where: { category: { name: { in: ['Projektory', 'Drukarki'] } }, status: 'IN_USE' } })).toBeGreaterThan(0);
  });

  it('zgłoszenia w różnych etapach i zamknięta sesja z różnicami', async () => {
    const stages = (await prisma.ticket.findMany({ select: { stage: true } })).map((t) => t.stage).sort();
    expect(new Set(stages).size).toBeGreaterThanOrEqual(4);
    const session = await prisma.inventorySession.findFirstOrThrow({ include: { expected: true } });
    expect(session.status).toBe('CLOSED');
    const outcomes = new Set(session.expected.map((e) => e.outcome));
    expect(outcomes.has('MATCH')).toBe(true);
    expect(outcomes.has('MISSING') || outcomes.has('OTHER_ROOM')).toBe(true);
  });

  it('seed uruchomiony dwa razy daje te same liczności', async () => {
    const before = await counts();
    await seed(prisma);
    expect(await counts()).toEqual(before);
  });
});
