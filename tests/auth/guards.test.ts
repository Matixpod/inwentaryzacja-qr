import { beforeEach, describe, expect, it } from 'vitest';
import { requireRole, requireSessionMember } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeUser } from '@/tests/helpers/factories';

beforeEach(resetDb);

const forbidden = expect.objectContaining({ code: 'FORBIDDEN' });

describe('requireRole', () => {
  it('przepuszcza wymienione role, inne → FORBIDDEN', async () => {
    const tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
    const user = actorOf(await makeUser({ role: 'USER' }));
    expect(() => requireRole(tech, 'TECHNICIAN', 'ADMIN')).not.toThrow();
    expect(() => requireRole(user, 'TECHNICIAN', 'ADMIN')).toThrow(forbidden);
  });

  it('bez listy ról nikogo nie przepuszcza', async () => {
    const admin = actorOf(await makeUser({ role: 'ADMIN' }));
    expect(() => requireRole(admin)).toThrow(forbidden);
  });

  it('nieaktywny aktor → FORBIDDEN mimo właściwej roli', async () => {
    const admin = actorOf(await makeUser({ role: 'ADMIN', isActive: false }));
    expect(() => requireRole(admin, 'ADMIN')).toThrow(forbidden);
  });
});

describe('requireSessionMember', () => {
  async function setup() {
    const tech = await makeUser({ role: 'TECHNICIAN' });
    const member = await makeUser();
    const outsider = await makeUser();
    const session = await prisma.inventorySession.create({
      data: {
        name: 'Pokój 2.14',
        scope: 'ROOMS',
        createdById: tech.id,
        members: { create: { userId: member.id } },
      },
    });
    return { tech, member, outsider, session };
  }

  it('członek otwartej sesji → OK', async () => {
    const { member, session } = await setup();
    await expect(requireSessionMember(prisma, actorOf(member), session.id)).resolves.toBeUndefined();
  });

  it('osoba spoza zespołu → FORBIDDEN', async () => {
    const { outsider, session } = await setup();
    await expect(requireSessionMember(prisma, actorOf(outsider), session.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('zakładający sesję nie jest automatycznie w zespole (§6.3)', async () => {
    const { tech, session } = await setup();
    await expect(requireSessionMember(prisma, actorOf(tech), session.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('zamknięta sesja → FORBIDDEN także dla członka', async () => {
    const { member, session } = await setup();
    await prisma.inventorySession.update({
      where: { id: session.id },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
    await expect(requireSessionMember(prisma, actorOf(member), session.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('nieistniejąca sesja → NOT_FOUND', async () => {
    const { member } = await setup();
    await expect(requireSessionMember(prisma, actorOf(member), 'brak')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('działa także wewnątrz transakcji', async () => {
    const { member, session } = await setup();
    await expect(
      prisma.$transaction((tx) => requireSessionMember(tx, actorOf(member), session.id)),
    ).resolves.toBeUndefined();
  });
});
