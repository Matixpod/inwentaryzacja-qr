import { describe, expect, it } from 'vitest';
import {
  buildStocktakeModel, renderDiscrepancyReport, renderStocktakeSheet, type StocktakeItem,
} from '@/server/pdf/stocktake';
import type { DiscrepancyReport } from '@/server/services/discrepancies';
import { countPages, infoTitle } from '@/tests/helpers/pdf';

const report: DiscrepancyReport = {
  session: {
    id: 's1', name: 'Dział Programistów, listopad 2026', scope: 'ROOMS',
    openedAt: new Date('2026-11-18T08:00:00.000Z'), closedAt: new Date('2026-11-18T12:30:00.000Z'),
    members: ['Anna Kowalska', 'Tomasz Wójcik', 'Zażółć Gęślą-Jaźń'],
  },
  counts: { MATCH: 2, MATCH_REMOTE: 0, OTHER_ROOM: 1, MISSING: 1, OPTIONAL_NOT_SCANNED: 0, SURPLUS: 1, UNKNOWN_CODE: 0, SUSPICIOUS: 0 },
  lines: [
    { target: { equipmentId: 'e3' }, kind: 'MISSING', label: 'Fotel (IT/2026/0003): brak w 2.14', manual: false, allowed: [], changedByTicket: 'Z/2026/004' },
    {
      target: { equipmentId: 'e2' }, kind: 'OTHER_ROOM', label: 'Drukarka (IT/2026/0002): zapisany w 2.15, znaleziony w 2.14', manual: true, allowed: [],
      resolution: { action: 'UPDATE_LOCATION', by: 'Tomasz Technik', at: new Date('2026-11-18T13:00:00.000Z') },
    },
    { target: { scanId: 'x1' }, kind: 'SURPLUS', label: 'Projektor (IT/2026/0009): nadwyżka w 2.14', manual: false, allowed: [] },
  ],
  reprintLabels: ['IT/2026/0002'],
};

const items: StocktakeItem[] = [
  { inventoryNumber: 'IT/2026/0001', name: 'Monitor', room: '2.14', outcome: 'MATCH', manual: false },
  { inventoryNumber: 'IT/2026/0002', name: 'Drukarka', room: '2.15', outcome: 'OTHER_ROOM', manual: true },
  { inventoryNumber: 'IT/2026/0003', name: 'Fotel', room: '2.14', outcome: 'MISSING', manual: false },
];

describe('buildStocktakeModel', () => {
  it('arkusz spisu ma po jednym miejscu na podpis dla każdego członka zespołu', () => {
    const model = buildStocktakeModel(report, items);
    expect(model.signatures).toEqual(['Anna Kowalska', 'Tomasz Wójcik', 'Zażółć Gęślą-Jaźń']);
  });

  it('wiersze: liczba porządkowa, numer, nazwa, pokój, wynik po polsku, znacznik ręcznego wpisu', () => {
    const model = buildStocktakeModel(report, items);
    expect(model.columns).toEqual(['Lp.', 'Nr inwentarzowy', 'Nazwa', 'Pomieszczenie', 'Wynik']);
    expect(model.rows).toEqual([
      ['1', 'IT/2026/0001', 'Monitor', '2.14', 'Zgodny (fizycznie)'],
      ['2', 'IT/2026/0002', 'Drukarka', '2.15', 'W innym pomieszczeniu (wpisano ręcznie)'],
      ['3', 'IT/2026/0003', 'Fotel', '2.14', 'Brak'],
    ]);
    expect(model.title).toBe('Arkusz spisu z natury');
    expect(model.summary).toContain('Dział Programistów, listopad 2026');
  });
});

describe('renderStocktakeSheet', () => {
  it('generuje PDF z czcionką Noto i tytułem z nazwą sesji', async () => {
    const pdf = await renderStocktakeSheet(report, items);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.toString('latin1')).toMatch(/NotoSans/);
    expect(infoTitle(pdf)).toBe('Arkusz spisu z natury: Dział Programistów, listopad 2026');
    expect(countPages(pdf)).toBe(1);
  });

  it('długa lista przechodzi na kolejne strony, podpisy zostają w całości', async () => {
    const many = Array.from({ length: 180 }, (_, i): StocktakeItem => ({
      inventoryNumber: `IT/2026/${String(i).padStart(4, '0')}`, name: `Sprzęt o dość długiej nazwie numer ${i}`,
      room: 'Biurowiec A / 2.14', outcome: 'MATCH', manual: false,
    }));
    expect(countPages(await renderStocktakeSheet(report, many))).toBeGreaterThan(3);
  });
});

describe('renderDiscrepancyReport', () => {
  it('generuje PDF także dla sesji bez różnic', async () => {
    const pdf = await renderDiscrepancyReport(report);
    expect(infoTitle(pdf)).toBe('Raport różnic: Dział Programistów, listopad 2026');
    expect(pdf.toString('latin1')).toMatch(/NotoSans/);
    const empty = await renderDiscrepancyReport({ ...report, lines: [], reprintLabels: [] });
    expect(countPages(empty)).toBe(1);
  });
});
