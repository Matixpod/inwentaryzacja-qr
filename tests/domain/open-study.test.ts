import { describe, expect, it } from 'vitest';
import {
  buildDataset, classifyStudyScan, gaps, parseNumbers, ROOM_CODE, scoreApp, scoreManual, susScore,
} from '@/server/domain/open-study';
import { mean, median, standardDeviation, wilcoxon } from '@/server/domain/stats';

describe('buildDataset', () => {
  const data = buildDataset('podejscie-1');

  it('daje dwa pomieszczenia po 30 pozycji, każde z dwoma brakami i trzema nadwyżkami', () => {
    for (const room of [data.manual, data.app]) {
      expect(room.expected).toHaveLength(30);
      expect(room.missing).toHaveLength(2);
      expect(room.surplus).toHaveLength(3);
      const shown = room.stations.flat().map((i) => i.number);
      expect(shown).toHaveLength(31);
      for (const m of room.missing) expect(shown).not.toContain(m);
      for (const s of room.surplus) expect(shown).toContain(s);
      expect(room.stations.every((g) => g.length <= 3)).toBe(true);
    }
    expect(data.practice).toHaveLength(3);
  });

  it('numery obu pomieszczeń, nadwyżek i próby nie nakładają się', () => {
    const all = [
      ...data.manual.expected.map((i) => i.number), ...data.app.expected.map((i) => i.number),
      ...data.manual.surplus, ...data.app.surplus, ...data.practice.map((i) => i.number),
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it('jest stały dla podejścia i inny dla innego podejścia', () => {
    expect(buildDataset('podejscie-1')).toEqual(data);
    const other = buildDataset('podejscie-2');
    expect([other.manual.missing, other.app.missing]).not.toEqual([data.manual.missing, data.app.missing]);
  });
});

describe('classifyStudyScan', () => {
  const data = buildDataset('podejscie-1');
  const present = data.app.stations.flat().map((i) => i.number).find((n) => !data.app.surplus.includes(n)) as string;
  const base = { phase: 'app' as const, roomScanned: true, counted: new Set<string>() };

  it('kod pomieszczenia, pozycja z listy, nadwyżka, powtórka i nieznany kod', () => {
    expect(classifyStudyScan(data, base, ROOM_CODE)).toBe('ROOM');
    expect(classifyStudyScan(data, base, ` ${present.toLowerCase()} `)).toBe('MATCH');
    expect(classifyStudyScan(data, base, data.app.surplus[0])).toBe('SURPLUS');
    expect(classifyStudyScan(data, { ...base, counted: new Set([present]) }, present)).toBe('ALREADY_SCANNED');
    expect(classifyStudyScan(data, base, 'WIFI:S:Biuro')).toBe('UNKNOWN_CODE');
    // Pozycja z arkusza ręcznego nie należy do pomieszczenia spisywanego aplikacją.
    expect(classifyStudyScan(data, base, data.manual.expected[0].number)).toBe('UNKNOWN_CODE');
  });

  it('przed kodem pomieszczenia sprzętu się nie skanuje', () => {
    expect(classifyStudyScan(data, { ...base, roomScanned: false }, present)).toBe('NO_ROOM');
  });

  it('w próbie liczą się tylko kody próbne, bez kodu pomieszczenia', () => {
    const practice = { phase: 'practice' as const, roomScanned: false, counted: new Set<string>() };
    expect(classifyStudyScan(data, practice, data.practice[0].number)).toBe('MATCH');
    expect(classifyStudyScan(data, practice, present)).toBe('UNKNOWN_CODE');
  });
});

describe('wynik spisu', () => {
  const data = buildDataset('podejscie-1');

  it('parseNumbers rozdziela numery po spacjach, przecinkach i liniach', () => {
    expect(parseNumbers(' inw/1/05, INW/1/07\nINW/9/01;inw/1/05 ')).toEqual(['INW/1/05', 'INW/1/07', 'INW/9/01']);
    expect(parseNumbers('')).toEqual([]);
  });

  it('spis ręczny bezbłędny i z każdym rodzajem błędu', () => {
    const { missing, surplus, expected } = data.manual;
    expect(scoreManual(data.manual, missing.join(', '), surplus.join('\n')).errors).toBe(0);
    const presentItem = expected.map((i) => i.number).find((n) => !missing.includes(n)) as string;
    const score = scoreManual(data.manual, `${missing[0]} ${presentItem} INW/1/99`, surplus.slice(0, 2).join(' '));
    expect(score).toEqual({ undetected: 2, falseDifference: 1, typo: 1, errors: 4 });
  });

  it('spis aplikacją: błąd to niezeskanowana pozycja obecna albo niezeskanowana nadwyżka', () => {
    const shown = data.app.stations.flat().map((i) => i.number);
    expect(scoreApp(data.app, new Set(shown)).errors).toBe(0);
    const partial = new Set(shown.filter((n) => n !== data.app.surplus[0]).slice(1));
    expect(scoreApp(data.app, partial).errors).toBe(2);
  });

  it('susScore i odstępy między zdarzeniami', () => {
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100);
    expect(susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3])).toBe(50);
    expect(() => susScore([1, 2, 3])).toThrow();
    const t = (s: number) => new Date(1_000_000 + s * 1000);
    expect(gaps(t(0), [t(2), t(5), t(5.5)])).toEqual([2, 3, 0.5]);
  });
});

describe('statystyki', () => {
  it('mediana, średnia, odchylenie z próby', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(mean([1, 2, 3])).toBe(2);
    expect(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 9);
    expect(median([])).toBeNull();
    expect(standardDeviation([5])).toBeNull();
  });

  it('test Wilcoxona dla par: dokładny, dwustronny', () => {
    const w = wilcoxon([11, 12, 13, 14, 15, 16, 17, 18], Array(8).fill(10));
    expect(w).toMatchObject({ n: 8, W: 0 });
    expect(w.p).toBeCloseTo(2 / 256, 9);
    expect(wilcoxon([1, 0, 3], [0, 2, 0])).toMatchObject({ n: 3, W: 2, p: 0.75 });
    expect(wilcoxon([5, 5, 7], [5, 5, 6]).n).toBe(1);
  });
});

describe('rankRuns (ranking po zakończeniu badania)', () => {
  const entries = [
    { id: 'a', errors: 0, seconds: 120 },
    { id: 'b', errors: 1, seconds: 60 },
    { id: 'c', errors: 0, seconds: 90 },
    { id: 'd', errors: 0, seconds: 200 },
    { id: 'e', errors: 2, seconds: 30 },
    { id: 'f', errors: 0, seconds: 150 },
    { id: 'g', errors: 0, seconds: 100 },
  ];

  it('najpierw liczy się poprawność, potem czas: szybki spis z błędem przegrywa z bezbłędnym', async () => {
    const { rankRuns } = await import('@/server/domain/open-study');
    const ranking = rankRuns(entries, 'b');
    expect(ranking.total).toBe(7);
    expect(ranking.place).toBe(6);
    expect(ranking.top.slice(0, 5).map((r) => r.seconds)).toEqual([90, 100, 120, 150, 200]);
  });

  it('pokazuje pierwszą piątkę i własny wynik, jeśli jest dalej', async () => {
    const { rankRuns } = await import('@/server/domain/open-study');
    const far = rankRuns(entries, 'e');
    expect(far.top).toHaveLength(6);
    expect(far.top.at(-1)).toEqual({ place: 7, errors: 2, seconds: 30, own: true });
    const first = rankRuns(entries, 'c');
    expect(first.place).toBe(1);
    expect(first.top).toHaveLength(5);
    expect(first.top[0]).toEqual({ place: 1, errors: 0, seconds: 90, own: true });
  });

  it('podaje, ile procent uczestników wypadło gorzej', async () => {
    const { rankRuns } = await import('@/server/domain/open-study');
    expect(rankRuns(entries, 'c').betterThanPercent).toBe(100);
    expect(rankRuns(entries, 'e').betterThanPercent).toBe(0);
    expect(rankRuns([{ id: 'x', errors: 0, seconds: 10 }], 'x')).toMatchObject({ place: 1, total: 1, betterThanPercent: null });
  });
});
