import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { DomainError } from '@/server/domain/errors';

// Odczyt pliku importu sprzętu (projekt systemu, §15.2): CSV albo XLSX
// → wiersze tekstowe z numerem linii. Znaczenie pól sprawdza walidacja.

export const IMPORT_COLUMNS = [
  'numer_inwentarzowy', 'numer_seryjny', 'nazwa', 'kategoria', 'data_zakupu', 'wartosc', 'budynek', 'pomieszczenie',
] as const;
const REQUIRED_COLUMNS = ['numer_inwentarzowy', 'nazwa', 'kategoria'] as const;

export type RawRow = { line: number; cells: Record<string, string> };

export const MAX_ROWS = 2000;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** „Numer Inwentarzowy” → „numer_inwentarzowy”: bez wielkości liter, polskich znaków i odstępów. */
function normalizeHeader(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replaceAll('ł', 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s-]+/g, '_');
}

/** CSV z Excela bywa w Windows-1250: gdy plik nie jest poprawnym UTF-8, czytamy go tym kodowaniem. */
function decode(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1250').decode(buf);
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Wartość komórki arkusza jako tekst; daty Excela w postaci dd.mm.rrrr. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    // Excel przechowuje daty bez strefy; ExcelJS oddaje je jako północ UTC.
    return `${pad(value.getUTCDate())}.${pad(value.getUTCMonth() + 1)}.${value.getUTCFullYear()}`;
  }
  if (typeof value === 'object') {
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('text' in value) return String(value.text);
    return '';
  }
  return String(value);
}

function parseCsv(buf: Buffer): string[][] {
  const text = decode(buf).replace(/^﻿/, '');
  const parsed = Papa.parse<string[]>(text, { delimitersToGuess: [';', ','], skipEmptyLines: false });
  return parsed.data;
}

async function parseXlsx(buf: Buffer): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  try {
    // Rzutowanie: typy ExcelJS oczekują starszej definicji bufora Node.
    await workbook.xlsx.load(buf as unknown as ExcelJS.Buffer);
  } catch {
    throw new DomainError('VALIDATION', 'Nie udało się odczytać pliku Excela. Zapisz go jako .xlsx albo .csv.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new DomainError('VALIDATION', 'Plik nie zawiera żadnego arkusza');
  if (sheet.rowCount > MAX_ROWS + 500) {
    throw new DomainError('VALIDATION', `Plik ma za dużo wierszy (najwyżej ${MAX_ROWS})`);
  }
  const table: string[][] = [];
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= sheet.columnCount; c += 1) cells.push(cellText(row.getCell(c).value));
    table.push(cells);
  }
  return table;
}

export async function parseImportFile(buf: Buffer, filename: string): Promise<RawRow[]> {
  if (buf.length > MAX_FILE_BYTES) throw new DomainError('VALIDATION', 'Plik jest za duży (najwyżej 2 MB)');
  const extension = filename.toLowerCase().split('.').pop();
  let table: string[][];
  if (extension === 'csv') table = parseCsv(buf);
  else if (extension === 'xlsx') table = await parseXlsx(buf);
  else throw new DomainError('VALIDATION', 'Obsługiwane formaty to .csv i .xlsx');

  const headerIndex = table.findIndex((row) => row.some((cell) => cell.trim() !== ''));
  if (headerIndex < 0) throw new DomainError('VALIDATION', 'Plik jest pusty');
  const header = table[headerIndex].map(normalizeHeader);
  const missing = REQUIRED_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    throw new DomainError('VALIDATION', `W pliku brakuje kolumn: ${missing.join(', ')}. Pobierz szablon importu.`);
  }

  const rows: RawRow[] = [];
  for (let i = headerIndex + 1; i < table.length; i += 1) {
    const source = table[i];
    if (!source.some((cell) => cell.trim() !== '')) continue;
    // Zawsze komplet kolumn szablonu; nieznane kolumny pliku są pomijane.
    const cells: Record<string, string> = Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, '']));
    header.forEach((column, index) => {
      if ((IMPORT_COLUMNS as readonly string[]).includes(column)) cells[column] = (source[index] ?? '').trim();
    });
    rows.push({ line: i + 1, cells });
    if (rows.length > MAX_ROWS) {
      throw new DomainError('VALIDATION', `Plik ma za dużo wierszy (najwyżej ${MAX_ROWS}). Podziel go na części.`);
    }
  }
  if (rows.length === 0) throw new DomainError('VALIDATION', 'Plik nie zawiera żadnego wiersza ze sprzętem');
  return rows;
}
