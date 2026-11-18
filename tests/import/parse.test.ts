import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { IMPORT_COLUMNS, parseImportFile } from '@/server/import/parse';

const BOM = '﻿';
const HEADER = 'numer_inwentarzowy;numer_seryjny;nazwa;kategoria;data_zakupu;wartosc;budynek;pomieszczenie';
const csv = (text: string) => Buffer.from(text, 'utf8');
const code = (c: string) => ({ code: c });

async function xlsx(rows: unknown[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sprzęt');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('parseImportFile: CSV', () => {
  it('CSV z BOM, średnikami i pustymi wierszami na końcu → 3 wiersze', async () => {
    const rows = await parseImportFile(
      csv(`${BOM}${HEADER}\r\nIT/1;SN1;Laptop Dell;Laptopy;05.11.2026;4 800,50;Biurowiec A;2.14\r\nIT/2;;Monitor;Monitory;;;;\r\nIT/3;SN3;Żółta drukarka;Drukarki;2026-11-05;900;;Magazyn\r\n;;;;;;;\r\n\r\n`),
      'sprzet.csv',
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      line: 2,
      cells: {
        numer_inwentarzowy: 'IT/1', numer_seryjny: 'SN1', nazwa: 'Laptop Dell', kategoria: 'Laptopy',
        data_zakupu: '05.11.2026', wartosc: '4 800,50', budynek: 'Biurowiec A', pomieszczenie: '2.14',
      },
    });
    expect(rows[1]).toMatchObject({ line: 3, cells: { numer_inwentarzowy: 'IT/2', numer_seryjny: '', pomieszczenie: '' } });
    expect(rows[2]).toMatchObject({ line: 4, cells: { nazwa: 'Żółta drukarka' } });
  });

  it('przecinek jako separator też działa; pola w cudzysłowach zachowują separator', async () => {
    const rows = await parseImportFile(
      csv('numer_inwentarzowy,nazwa,kategoria\nIT/1,"Monitor 27"", zakrzywiony",Monitory\n'),
      'export.CSV',
    );
    expect(rows).toEqual([
      expect.objectContaining({ line: 2, cells: expect.objectContaining({ nazwa: 'Monitor 27", zakrzywiony', kategoria: 'Monitory' }) }),
    ]);
  });

  it('nagłówek „Numer Inwentarzowy” rozpoznany', async () => {
    const rows = await parseImportFile(
      csv('Numer Inwentarzowy;Nazwa;KATEGORIA;Wartość;Data zakupu\nIT/1;Laptop;Laptopy;100;\n'),
      'a.csv',
    );
    expect(rows[0].cells).toMatchObject({ numer_inwentarzowy: 'IT/1', nazwa: 'Laptop', kategoria: 'Laptopy', wartosc: '100' });
  });

  it('plik zapisany przez Excela w Windows-1250 zachowuje polskie znaki', async () => {
    // „Żółta” w kodowaniu Windows-1250: bajty niepoprawne jako UTF-8.
    const body = Buffer.concat([
      Buffer.from('numer_inwentarzowy;nazwa;kategoria\r\nIT/1;', 'latin1'),
      Buffer.from([0xaf, 0xf3, 0xb3, 0x74, 0x61]),
      Buffer.from(';Drukarki\r\n', 'latin1'),
    ]);
    expect((await parseImportFile(body, 'a.csv'))[0].cells.nazwa).toBe('Żółta');
  });

  it('brak wymaganej kolumny, zły typ pliku, pusty plik → VALIDATION', async () => {
    await expect(parseImportFile(csv('nazwa;kategoria\nLaptop;Laptopy\n'), 'a.csv')).rejects.toMatchObject(code('VALIDATION'));
    await expect(parseImportFile(csv(HEADER), 'a.txt')).rejects.toMatchObject(code('VALIDATION'));
    await expect(parseImportFile(csv(HEADER), 'a.xls')).rejects.toMatchObject(code('VALIDATION'));
    await expect(parseImportFile(csv(`${HEADER}\r\n`), 'a.csv')).rejects.toMatchObject(code('VALIDATION'));
    await expect(parseImportFile(csv(''), 'a.csv')).rejects.toMatchObject(code('VALIDATION'));
  });

  it('więcej niż 2000 wierszy albo plik ponad 2 MB → VALIDATION', async () => {
    const many = Array.from({ length: 2001 }, (_, i) => `IT/${i};;Laptop;Laptopy;;;;`).join('\n');
    await expect(parseImportFile(csv(`${HEADER}\n${many}\n`), 'a.csv')).rejects.toMatchObject(code('VALIDATION'));
    await expect(parseImportFile(Buffer.alloc(2 * 1024 * 1024 + 1, 0x41), 'a.csv')).rejects.toMatchObject(code('VALIDATION'));
  });

  it('lista kolumn szablonu', () => {
    expect(IMPORT_COLUMNS).toEqual([
      'numer_inwentarzowy', 'numer_seryjny', 'nazwa', 'kategoria', 'data_zakupu', 'wartosc', 'budynek', 'pomieszczenie',
    ]);
  });
});

describe('parseImportFile: XLSX', () => {
  it('XLSX z datą Excela → 05.11.2026', async () => {
    const file = await xlsx([
      ['Numer inwentarzowy', 'Numer seryjny', 'Nazwa', 'Kategoria', 'Data zakupu', 'Wartość', 'Budynek', 'Pomieszczenie'],
      ['IT/1', 'SN1', 'Laptop Dell', 'Laptopy', new Date(Date.UTC(2026, 10, 5)), 4800.5, 'Biurowiec A', 2.14],
      [null, null, null, null, null, null, null, null],
      ['IT/2', null, 'Monitor', 'Monitory', '2026-11-05', null, null, null],
    ]);
    const rows = await parseImportFile(file, 'sprzet.xlsx');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      line: 2,
      cells: {
        numer_inwentarzowy: 'IT/1', numer_seryjny: 'SN1', nazwa: 'Laptop Dell', kategoria: 'Laptopy',
        data_zakupu: '05.11.2026', wartosc: '4800.5', budynek: 'Biurowiec A', pomieszczenie: '2.14',
      },
    });
    expect(rows[1]).toMatchObject({ line: 4, cells: { numer_inwentarzowy: 'IT/2', data_zakupu: '2026-11-05', wartosc: '' } });
  });

  it('plik, który nie jest arkuszem → VALIDATION', async () => {
    await expect(parseImportFile(Buffer.from('to nie jest xlsx'), 'a.xlsx')).rejects.toMatchObject(code('VALIDATION'));
  });
});

describe('parseImportFile: ograniczenia arkusza (ochrona pamięci serwera)', () => {
  it('arkusz, który po rozpakowaniu przekracza budżet, jest odrzucany przed odczytem', async () => {
    // 21 MB powtarzalnego tekstu kompresuje się do kilkudziesięciu kilobajtów: limit rozmiaru pliku tego nie zatrzyma.
    const file = await xlsx([
      ['numer_inwentarzowy', 'nazwa', 'kategoria'],
      ['IT/1', 'A'.repeat(21 * 1024 * 1024), 'Laptopy'],
    ]);
    expect(file.length).toBeLessThan(2 * 1024 * 1024);
    await expect(parseImportFile(file, 'bomba.xlsx')).rejects.toMatchObject({
      code: 'VALIDATION', message: expect.stringContaining('po rozpakowaniu'),
    });
  });

  it('arkusz o setkach kolumn jest odrzucany', async () => {
    const wide = await xlsx([
      ['numer_inwentarzowy', 'nazwa', 'kategoria', ...Array.from({ length: 200 }, (_, i) => `kolumna_${i}`)],
      ['IT/1', 'Laptop', 'Laptopy'],
    ]);
    await expect(parseImportFile(wide, 'szeroki.xlsx')).rejects.toMatchObject({
      code: 'VALIDATION', message: expect.stringContaining('kolumn'),
    });
  });

  it('kilka dodatkowych kolumn (np. uwagi) nie przeszkadza', async () => {
    const file = await xlsx([
      ['numer_inwentarzowy', 'nazwa', 'kategoria', 'uwagi', 'dostawca'],
      ['IT/1', 'Laptop', 'Laptopy', 'pilne', 'Sklep'],
    ]);
    expect(await parseImportFile(file, 'a.xlsx')).toHaveLength(1);
  });
});
