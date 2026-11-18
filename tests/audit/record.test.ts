import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { recordEvent, toAuditRow } from '@/server/audit/record';
import { prisma } from '@/server/db';
import { resetDb } from '@/tests/helpers/db';
import { makeUser } from '@/tests/helpers/factories';

beforeEach(resetDb);

describe('recordEvent', () => {
  it('zapisuje stan przed i po jako JSON', async () => {
    await prisma.$transaction((tx) =>
      recordEvent(tx, {
        actorId: null,
        type: 'EDIT',
        entityType: 'EQUIPMENT',
        entityId: 'e1',
        before: { value: new Prisma.Decimal('4800.50') },
        after: { value: new Prisma.Decimal('4900') },
      }),
    );
    const ev = await prisma.auditEvent.findFirstOrThrow();
    expect(ev.before).toEqual({ value: '4800.5' });
    expect(ev.after).toEqual({ value: '4900' });
    expect(ev.context).toBeNull();
  });

  it('zamienia daty na ISO, także w zagnieżdżonych obiektach', async () => {
    await prisma.$transaction((tx) =>
      recordEvent(tx, {
        actorId: null,
        type: 'EDIT',
        entityType: 'EQUIPMENT',
        entityId: 'e1',
        before: { purchaseDate: null },
        after: { purchaseDate: new Date('2026-11-05T00:00:00.000Z'), tags: [{ at: new Date(0) }] },
      }),
    );
    const ev = await prisma.auditEvent.findFirstOrThrow();
    expect(ev.before).toEqual({ purchaseDate: null });
    expect(ev.after).toEqual({
      purchaseDate: '2026-11-05T00:00:00.000Z',
      tags: [{ at: '1970-01-01T00:00:00.000Z' }],
    });
  });

  it('zapisuje aktora, obiekt i kontekst', async () => {
    const tech = await makeUser({ role: 'TECHNICIAN' });
    await prisma.$transaction((tx) =>
      recordEvent(tx, {
        actorId: tech.id,
        type: 'ASSIGN',
        entityType: 'EQUIPMENT',
        entityId: 'e1',
        after: { status: 'ASSIGNED' },
        context: { assignmentId: 'a1' },
      }),
    );
    const ev = await prisma.auditEvent.findFirstOrThrow();
    expect(ev).toMatchObject({
      actorId: tech.id,
      type: 'ASSIGN',
      entityType: 'EQUIPMENT',
      entityId: 'e1',
      before: null,
      context: { assignmentId: 'a1' },
    });
    expect(ev.at).toBeInstanceOf(Date);
  });

  it('wycofanie transakcji usuwa też wpis historii', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await recordEvent(tx, {
          actorId: null,
          type: 'EDIT',
          entityType: 'EQUIPMENT',
          entityId: 'e1',
        });
        throw new Error('x');
      }),
    ).rejects.toThrow('x');
    expect(await prisma.auditEvent.count()).toBe(0);
  });
});

describe('toAuditRow', () => {
  it('zwraca polską etykietę zdarzenia i imię z nazwiskiem aktora', async () => {
    const tech = await makeUser({ firstName: 'Tomasz', lastName: 'Nowak' });
    await prisma.$transaction((tx) =>
      recordEvent(tx, {
        actorId: tech.id,
        type: 'RETURN',
        entityType: 'EQUIPMENT',
        entityId: 'e1',
        before: { status: 'ASSIGNED' },
        after: { status: 'IN_STOCK' },
      }),
    );
    const ev = await prisma.auditEvent.findFirstOrThrow({ include: { actor: true } });
    expect(toAuditRow(ev)).toEqual({
      id: '1',
      at: ev.at,
      actor: 'Tomasz Nowak',
      type: 'RETURN',
      label: 'Zwrot',
      before: { status: 'ASSIGNED' },
      after: { status: 'IN_STOCK' },
      context: null,
    });
  });

  it('zdarzenie bez aktora (systemowe) ma actor = null', async () => {
    await prisma.$transaction((tx) =>
      recordEvent(tx, { actorId: null, type: 'CREATE', entityType: 'EQUIPMENT', entityId: 'e1' }),
    );
    const ev = await prisma.auditEvent.findFirstOrThrow({ include: { actor: true } });
    expect(toAuditRow(ev).actor).toBeNull();
  });
});
