import type { PrismaClient } from '@prisma/client';
import type { Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { parseMoney, type EquipmentInput } from '@/server/services/equipment';
import type { RawRow } from './parse';

// Walidacja wierszy importu (projekt systemu, §15.2). Zbiera wszystkie błędy
// każdego wiersza naraz, żeby plik dało się poprawić za jednym podejściem.
// Brakujących kategorii i pomieszczeń nie tworzy.

export type ImportRow = { line: number; data: EquipmentInput };
export type ImportPreview = { valid: ImportRow[]; errors: { line: number; messages: string[] }[] };

const key = (text: string) => text.trim().toLowerCase();

/** `dd.mm.rrrr` albo `rrrr-mm-dd` → północ UTC; data nieistniejąca (31.02) → `null`. */
function parseDate(text: string): Date | null {
  const polish = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const [year, month, day] = polish
    ? [Number(polish[3]), Number(polish[2]), Number(polish[1])]
    : iso
      ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
      : [0, 0, 0];
  if (!year) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && year >= 1990 && year <= 2100 ? date : null;
}

/** Numery, które powtarzają się w pliku: numer → linie, w których występuje. */
function occurrences(rows: RawRow[], column: string): Map<string, number[]> {
  const seen = new Map<string, number[]>();
  for (const row of rows) {
    const value = key(row.cells[column] ?? '');
    if (value) seen.set(value, [...(seen.get(value) ?? []), row.line]);
  }
  return seen;
}

async function existing(db: Tx | PrismaClient, column: 'inventoryNumber' | 'serialNumber', values: string[]): Promise<Set<string>> {
  if (values.length === 0) return new Set();
  // Porównanie bez wielkości liter: „IT/1” i „it/1” to dla człowieka ten sam numer.
  const rows =
    column === 'inventoryNumber'
      ? await db.$queryRaw<{ value: string }[]>`
          SELECT lower("inventoryNumber") AS value FROM "Equipment" WHERE lower("inventoryNumber") = ANY(${values}::text[])`
      : await db.$queryRaw<{ value: string }[]>`
          SELECT lower("serialNumber") AS value FROM "Equipment" WHERE lower("serialNumber") = ANY(${values}::text[])`;
  return new Set(rows.map((r) => r.value));
}

export async function validateImportRows(db: Tx | PrismaClient, rows: RawRow[]): Promise<ImportPreview> {
  const [categories, rooms] = await Promise.all([
    db.category.findMany({ select: { id: true, name: true } }),
    db.room.findMany({ select: { id: true, name: true, kind: true, building: { select: { name: true } } } }),
  ]);
  const categoryId = new Map(categories.map((c) => [key(c.name), c.id]));
  const warehouse = rooms.find((r) => r.kind === 'WAREHOUSE');

  const numbers = occurrences(rows, 'numer_inwentarzowy');
  const serials = occurrences(rows, 'numer_seryjny');
  const [takenNumbers, takenSerials] = await Promise.all([
    existing(db, 'inventoryNumber', [...numbers.keys()]),
    existing(db, 'serialNumber', [...serials.keys()]),
  ]);

  /** Linia, z którą dany wiersz się dubluje: dla pierwszego wystąpienia następna, dla kolejnych pierwsza. */
  const otherLine = (lines: number[], line: number) => (lines[0] === line ? lines[1] : lines[0]);

  const preview: ImportPreview = { valid: [], errors: [] };
  for (const row of rows) {
    const c = row.cells;
    const messages: string[] = [];
    const inventoryNumber = (c.numer_inwentarzowy ?? '').trim();
    const serialNumber = (c.numer_seryjny ?? '').trim();
    const name = (c.nazwa ?? '').trim();
    const category = (c.kategoria ?? '').trim();
    const building = (c.budynek ?? '').trim();
    const roomName = (c.pomieszczenie ?? '').trim();

    if (!inventoryNumber) messages.push('Numer inwentarzowy: pole wymagane');
    else if (inventoryNumber.length > 50) messages.push('Numer inwentarzowy: najwyżej 50 znaków');
    else {
      const lines = numbers.get(key(inventoryNumber)) ?? [];
      if (lines.length > 1) messages.push(`Numer inwentarzowy powtarza się w pliku (linia ${otherLine(lines, row.line)})`);
      else if (takenNumbers.has(key(inventoryNumber))) messages.push('Numer inwentarzowy jest już w ewidencji');
    }

    if (serialNumber.length > 100) messages.push('Numer seryjny: najwyżej 100 znaków');
    else if (serialNumber) {
      const lines = serials.get(key(serialNumber)) ?? [];
      if (lines.length > 1) messages.push(`Numer seryjny powtarza się w pliku (linia ${otherLine(lines, row.line)})`);
      else if (takenSerials.has(key(serialNumber))) messages.push('Numer seryjny jest już w ewidencji');
    }

    if (!name) messages.push('Nazwa: pole wymagane');
    else if (name.length > 150) messages.push('Nazwa: najwyżej 150 znaków');

    let resolvedCategory: string | undefined;
    if (!category) messages.push('Kategoria: pole wymagane');
    else {
      resolvedCategory = categoryId.get(key(category));
      if (!resolvedCategory) messages.push(`Nie ma kategorii „${category}”`);
    }

    let purchaseDate: Date | undefined;
    if (c.data_zakupu) {
      const date = parseDate(c.data_zakupu.trim());
      if (date) purchaseDate = date;
      else messages.push(`Data zakupu: „${c.data_zakupu}” nie jest datą w postaci dd.mm.rrrr ani rrrr-mm-dd`);
    }

    let value: string | undefined;
    try {
      value = parseMoney(c.wartosc)?.toString();
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      messages.push(e.message);
    }

    let roomId = warehouse?.id;
    if (!roomName) {
      if (building) messages.push(`Podaj pomieszczenie w budynku „${building}”`);
    } else {
      const matches = rooms.filter(
        (r) => key(r.name) === key(roomName) && (building ? key(r.building?.name ?? '') === key(building) : true),
      );
      if (matches.length === 0) {
        messages.push(`Nie ma pomieszczenia „${building ? `${building} / ` : ''}${roomName}”`);
      } else if (matches.length > 1) {
        messages.push(`Pomieszczenie „${roomName}” jest w kilku budynkach: podaj budynek`);
      } else if (matches[0].kind === 'OFFSITE') {
        messages.push('„Poza siedzibą” nie może być miejscem nowego sprzętu');
      } else {
        roomId = matches[0].id;
      }
    }

    if (messages.length > 0 || !resolvedCategory) {
      preview.errors.push({ line: row.line, messages });
    } else {
      preview.valid.push({
        line: row.line,
        data: {
          inventoryNumber,
          serialNumber: serialNumber || undefined,
          name,
          categoryId: resolvedCategory,
          purchaseDate,
          value,
          roomId,
        },
      });
    }
  }
  return preview;
}
