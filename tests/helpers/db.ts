import { prisma } from '@/server/db';
import { SYSTEM_ROOMS } from '@/server/system-rooms';

/**
 * Czyści bazę testową i odtwarza pomieszczenia systemowe.
 * Trigger blokujący TRUNCATE na AuditEvent jest wyłączany tylko na czas
 * tej jednej transakcji (wymaga roli właściciela tabeli — baza testowa).
 */
export async function resetDb(): Promise<void> {
  if (!process.env.DATABASE_URL?.includes('_test')) {
    throw new Error('resetDb wolno uruchamiać wyłącznie na bazie testowej');
  }
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((t) => `"${t.tablename}"`).join(', ');

  await prisma.$transaction([
    prisma.$executeRawUnsafe('ALTER TABLE "AuditEvent" DISABLE TRIGGER audit_event_no_truncate'),
    prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`),
    prisma.$executeRawUnsafe('ALTER TABLE "AuditEvent" ENABLE TRIGGER audit_event_no_truncate'),
    prisma.room.createMany({ data: SYSTEM_ROOMS.map((r) => ({ ...r, buildingId: null })) }),
  ]);
}
