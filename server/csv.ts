import { Prisma } from '@prisma/client';
import { formatDate } from '@/lib/format';

// Eksport CSV dla polskiego Excela: BOM (polskie znaki), średnik jako
// separator, CRLF, przecinek dziesiętny w kwotach.

export type CsvColumn = { key: string; label: string };

const BOM = '﻿';
/** Znaki, od których arkusz kalkulacyjny zaczyna interpretować pole jako formułę. */
const FORMULA_START = /^[=+\-@\t\r]/;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value);
  if (Prisma.Decimal.isDecimal(value)) return value.toFixed(2).replace('.', ',');
  if (typeof value === 'boolean') return value ? 'tak' : 'nie';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  const text = String(value);
  // Tekst wpisany przez użytkownika (opis, notatka) nie może stać się formułą w Excelu.
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function field(value: unknown): string {
  const text = toText(value);
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Zamienia wiersze na CSV. Eksportowane są tylko kolumny z listy, w podanej kolejności. */
export function toCsv(rows: Record<string, unknown>[], columns: CsvColumn[]): string {
  const lines = [
    columns.map((c) => field(c.label)).join(';'),
    ...rows.map((row) => columns.map((c) => field(row[c.key])).join(';')),
  ];
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

export function csvHeaders(fileName: string): Record<string, string> {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, '-')}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
}
