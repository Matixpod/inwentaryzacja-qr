import type { EquipmentStatus } from '@prisma/client';
import { recordEvents } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { resolveTransition } from '@/server/domain/status-machine';
import { parseImportFile } from '@/server/import/parse';
import { validateImportRows, type ImportPreview } from '@/server/import/validate';
import { generateCodes } from '@/server/qr/codes';
import { withDbErrors } from './db-errors';
import { parseMoney } from './equipment';

// Import sprzętu z pliku (projekt systemu, §15.2): podgląd z błędami, potem
// zapis wszystkiego albo niczego w jednej transakcji.

/** Podgląd: odczyt i walidacja pliku, bez żadnego zapisu. */
export async function previewImport(actor: Actor, buf: Buffer, filename: string): Promise<ImportPreview> {
  requireRole(actor, 'ADMIN');
  return validateImportRows(prisma, await parseImportFile(buf, filename));
}

export async function commitImport(
  actor: Actor,
  buf: Buffer,
  filename: string,
): Promise<{ importNumber: number; count: number }> {
  requireRole(actor, 'ADMIN');
  // Import tworzy sprzęt, więc przechodzi przez to samo zdarzenie maszyny stanów co formularz.
  const status = resolveTransition('CREATE', null, actor.role) as EquipmentStatus;
  const rows = await parseImportFile(buf, filename);

  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        // Ponowna walidacja w transakcji zapisu: od podglądu baza mogła się zmienić.
        const preview = await validateImportRows(tx, rows);
        if (preview.errors.length > 0) {
          throw new DomainError(
            'VALIDATION',
            `Plik ma błędy (wierszy z błędami: ${preview.errors.length}). Nic nie zostało zapisane.`,
          );
        }
        const record = await tx.import.create({ data: { createdById: actor.id, rowCount: preview.valid.length } });
        const codes = await generateCodes(tx, preview.valid.length);
        const data = preview.valid.map((row, i) => ({
          inventoryNumber: row.data.inventoryNumber,
          serialNumber: row.data.serialNumber ?? null,
          name: row.data.name,
          categoryId: row.data.categoryId,
          purchaseDate: row.data.purchaseDate ?? null,
          value: parseMoney(row.data.value),
          roomId: row.data.roomId as string,
          status,
          qrCode: codes[i],
          importId: record.id,
        }));
        const created = await tx.equipment.createManyAndReturn({ data, select: { id: true, inventoryNumber: true } });
        const idOf = new Map(created.map((e) => [e.inventoryNumber, e.id]));
        await recordEvents(
          tx,
          data.map(({ qrCode: _qr, importId: _importId, ...after }) => {
            void _qr;
            void _importId;
            return {
              actorId: actor.id,
              type: 'IMPORT' as const,
              entityType: 'EQUIPMENT' as const,
              entityId: idOf.get(after.inventoryNumber) as string,
              after,
              context: { importId: record.id },
            };
          }),
        );
        return { importNumber: record.number, count: created.length };
      }, { timeout: 60_000, maxWait: 10_000 }),
    { conflict: 'W trakcie importu ktoś dodał sprzęt o takim samym numerze. Wgraj plik ponownie.' },
  );
}
