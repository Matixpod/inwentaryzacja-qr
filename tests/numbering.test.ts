import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { nextNumber } from '@/server/numbering';
import { resetDb } from '@/tests/helpers/db';

beforeEach(resetDb);

describe('nextNumber', () => {
  it('numeruje kolejno w obrębie roku i serii', async () => {
    const a = await prisma.$transaction((tx) => nextNumber(tx, 'PROTOCOL', 2026));
    const b = await prisma.$transaction((tx) => nextNumber(tx, 'PROTOCOL', 2026));
    const c = await prisma.$transaction((tx) => nextNumber(tx, 'TICKET', 2026));
    expect([a, b, c]).toEqual(['P/2026/001', 'P/2026/002', 'Z/2026/001']);
  });

  it('nowy rok zaczyna numerację od początku', async () => {
    await prisma.$transaction((tx) => nextNumber(tx, 'PROTOCOL', 2026));
    const next = await prisma.$transaction((tx) => nextNumber(tx, 'PROTOCOL', 2027));
    expect(next).toBe('P/2027/001');
  });

  it('20 równoległych numerów jest unikalnych', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () =>
        prisma.$transaction((tx) => nextNumber(tx, 'PROTOCOL', 2026)),
      ),
    );
    expect(new Set(numbers).size).toBe(20);
    expect([...numbers].sort().at(-1)).toBe('P/2026/020');
  });

  it('wycofana transakcja nie zużywa numeru', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await nextNumber(tx, 'TICKET', 2026);
        throw new Error('x');
      }),
    ).rejects.toThrow('x');
    expect(await prisma.$transaction((tx) => nextNumber(tx, 'TICKET', 2026))).toBe('Z/2026/001');
  });

  it('powyżej 999 numer się wydłuża zamiast się powtarzać', async () => {
    await prisma.counter.create({ data: { series: 'PROTOCOL', year: 2026, value: 999 } });
    expect(await prisma.$transaction((tx) => nextNumber(tx, 'PROTOCOL', 2026))).toBe('P/2026/1000');
  });
});
