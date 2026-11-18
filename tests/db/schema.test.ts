import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { resetDb } from '@/tests/helpers/db';
import { makeEquipment, makeUser } from '@/tests/helpers/factories';

beforeEach(resetDb);

describe('AuditEvent', () => {
  it('blokuje UPDATE i DELETE w AuditEvent', async () => {
    const e = await prisma.auditEvent.create({
      data: { type: 'CREATE', entityType: 'EQUIPMENT', entityId: 'x' },
    });
    await expect(
      prisma.auditEvent.update({ where: { id: e.id }, data: { entityId: 'y' } }),
    ).rejects.toThrow(/tylko do odczytu/);
    await expect(prisma.auditEvent.delete({ where: { id: e.id } })).rejects.toThrow(
      /tylko do odczytu/,
    );
    expect(await prisma.auditEvent.count()).toBe(1);
  });

  it('blokuje TRUNCATE w AuditEvent', async () => {
    await prisma.auditEvent.create({
      data: { type: 'CREATE', entityType: 'EQUIPMENT', entityId: 'x' },
    });
    await expect(prisma.$executeRawUnsafe('TRUNCATE "AuditEvent"')).rejects.toThrow(
      /tylko do odczytu/,
    );
    expect(await prisma.auditEvent.count()).toBe(1);
  });
});

describe('indeksy częściowe', () => {
  it('pozwala na jedno otwarte zgłoszenie na sprzęt', async () => {
    const reporter = await makeUser();
    const equipment = await makeEquipment();
    const ticket = (number: string) =>
      prisma.ticket.create({
        data: {
          number,
          equipmentId: equipment.id,
          type: 'FAILURE',
          description: 'Nie włącza się',
          reporterId: reporter.id,
        },
      });

    const first = await ticket('Z/2026/001');
    await expect(ticket('Z/2026/002')).rejects.toMatchObject({ code: 'P2002' });

    await prisma.ticket.update({
      where: { id: first.id },
      data: { stage: 'CLOSED', result: 'UNFOUNDED', closedAt: new Date() },
    });
    await expect(ticket('Z/2026/003')).resolves.toMatchObject({ stage: 'NEW' });
  });

  it('pozwala na jedno trwające przypisanie na sprzęt', async () => {
    const tech = await makeUser({ role: 'TECHNICIAN' });
    const anna = await makeUser();
    const marek = await makeUser();
    const equipment = await makeEquipment();
    const assign = (userId: string, protocolNumber: string, endedAt?: Date) =>
      prisma.assignment.create({
        data: {
          equipmentId: equipment.id,
          userId,
          conditionOut: 'sprawny',
          offsite: false,
          protocolNumber,
          issuedById: tech.id,
          endedAt,
        },
      });

    await assign(anna.id, 'P/2026/001', new Date());
    await assign(anna.id, 'P/2026/002');
    await expect(assign(marek.id, 'P/2026/003')).rejects.toMatchObject({ code: 'P2002' });
  });
});

describe('dane systemowe', () => {
  it('ma po jednym pomieszczeniu WAREHOUSE, SERVICE, OFFSITE po resetDb', async () => {
    const rooms = await prisma.room.findMany({ where: { kind: { not: 'STANDARD' } } });
    expect(rooms.map((r) => r.kind).sort()).toEqual(['OFFSITE', 'SERVICE', 'WAREHOUSE']);
    expect(rooms.every((r) => r.buildingId === null)).toBe(true);
  });

  it('ma rozszerzenie pg_trgm', async () => {
    const rows = await prisma.$queryRaw<{ extname: string }[]>`
      SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'`;
    expect(rows).toHaveLength(1);
  });
});

describe('integralność (ograniczenia w bazie)', () => {
  it('nie pozwala usunąć użytkownika, który jest aktorem zdarzenia w historii', async () => {
    const user = await makeUser();
    await prisma.auditEvent.create({
      data: { actorId: user.id, type: 'CREATE', entityType: 'EQUIPMENT', entityId: 'x' },
    });
    await expect(prisma.user.delete({ where: { id: user.id } })).rejects.toThrow(
      /AuditEvent_actorId_fkey/,
    );
    expect((await prisma.auditEvent.findFirstOrThrow()).actorId).toBe(user.id);
  });

  it('nie pozwala na drugie pomieszczenie systemowe tego samego rodzaju', async () => {
    await expect(
      prisma.room.create({ data: { name: 'Magazyn 2', kind: 'WAREHOUSE', qrCode: 'AAAAAA2' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('zwykłe pomieszczenie musi mieć budynek', async () => {
    await expect(
      prisma.room.create({ data: { name: 'Bez budynku', qrCode: 'AAAAAA3' } }),
    ).rejects.toThrow(/room_standard_has_building/);
  });

  it('kod QR jest unikalny łącznie dla sprzętu i pomieszczeń', async () => {
    const equipment = await makeEquipment();
    const building = await prisma.building.create({ data: { name: 'A' } });
    await expect(
      prisma.room.create({
        data: { name: '1.01', buildingId: building.id, qrCode: equipment.qrCode },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    // Trigger zgłasza naruszenie unikalności, więc Prisma mapuje je na P2002.
    await expect(makeEquipment({ qrCode: 'MAGAZYN' })).rejects.toMatchObject({ code: 'P2002' });
  });
});
