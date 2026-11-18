import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { toCsv } from '@/server/csv';

const BOM = '﻿';

describe('toCsv', () => {
  it('CSV zaczyna się od BOM i używa ; oraz CRLF', () => {
    const csv = toCsv(
      [{ a: 'Łódź; centrum', b: new Prisma.Decimal('4800.5') }],
      [{ key: 'a', label: 'Miasto' }, { key: 'b', label: 'Wartość' }],
    );
    expect(csv).toBe(`${BOM}Miasto;Wartość\r\n"Łódź; centrum";4800,50\r\n`);
  });

  it('cudzysłów i nowa linia w polu: pole w cudzysłowach, cudzysłów podwojony', () => {
    const csv = toCsv(
      [{ a: 'monitor 24"', b: 'pierwsza\nlinia' }],
      [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }],
    );
    expect(csv).toBe(`${BOM}A;B\r\n"monitor 24""";"pierwsza\nlinia"\r\n`);
  });

  it('daty jako dd.mm.rrrr, brak wartości jako puste pole, liczby i wartości logiczne', () => {
    const csv = toCsv(
      [{ d: new Date('2026-03-01T12:00:00.000Z'), n: null, u: undefined, i: 12, t: true, f: false }],
      ['d', 'n', 'u', 'i', 't', 'f'].map((key) => ({ key, label: key })),
    );
    expect(csv).toBe(`${BOM}d;n;u;i;t;f\r\n01.03.2026;;;12;tak;nie\r\n`);
  });

  it('kolumny wyznaczają kolejność i zakres: nadmiarowe pola wiersza są pomijane', () => {
    const csv = toCsv([{ x: 1, y: 2, sekret: 'nie eksportuj' }], [{ key: 'y', label: 'Y' }, { key: 'x', label: 'X' }]);
    expect(csv).toBe(`${BOM}Y;X\r\n2;1\r\n`);
  });

  it('tekst zaczynający się jak formuła arkusza jest unieszkodliwiany', () => {
    const csv = toCsv(
      [{ a: '=HYPERLINK("http://zly.example";"kliknij")', b: '+48 600 100 200', c: '@SUM(A1)', d: '-1', e: 'IT/2026/0001' }],
      ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, label: key })),
    );
    const fields = csv.split('\r\n')[1];
    expect(fields).toBe(`"'=HYPERLINK(""http://zly.example"";""kliknij"")";'+48 600 100 200;'@SUM(A1);'-1;IT/2026/0001`);
  });

  it('sam nagłówek, gdy nie ma wierszy', () => {
    expect(toCsv([], [{ key: 'a', label: 'Kolumna' }])).toBe(`${BOM}Kolumna\r\n`);
  });
});
