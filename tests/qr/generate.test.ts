import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { CODE_ALPHABET, CODE_LENGTH, generateCode } from '@/server/qr/codes';
import { resetDb } from '@/tests/helpers/db';

beforeEach(resetDb);

describe('generateCode', () => {
  it('kod ma 7 znaków z alfabetu', async () => {
    expect(await prisma.$transaction(generateCode)).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}$/);
  });

  it('alfabet nie zawiera znaków mylących (0, 1, I, L, O)', () => {
    expect(CODE_ALPHABET).toHaveLength(31);
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
    expect(CODE_LENGTH).toBe(7);
  });

  it('kolejne kody są różne', async () => {
    const codes = await Promise.all(
      Array.from({ length: 50 }, () => prisma.$transaction(generateCode)),
    );
    expect(new Set(codes).size).toBe(50);
  });

  it('pomija kod zajęty przez pomieszczenie lub sprzęt i losuje ponownie', async () => {
    // Generator testowy: dwa pierwsze losowania dają kody zajęte, trzecie wolny.
    const taken = ['MAGAZYN', 'SERW2CE'];
    const queue = [...taken, 'AAAAAA2'];
    const code = await prisma.$transaction((tx) => generateCode(tx, () => queue.shift()!));
    expect(code).toBe('AAAAAA2');
  });

  it('po 5 nieudanych próbach zgłasza błąd zamiast zapętlać się', async () => {
    await expect(
      prisma.$transaction((tx) => generateCode(tx, () => 'MAGAZYN')),
    ).rejects.toThrow(/kodu QR/);
  });
});

describe('generateCodes (hurtowo, dla importu)', () => {
  it('zwraca żądaną liczbę różnych, wolnych kodów', async () => {
    const { generateCodes } = await import('@/server/qr/codes');
    const codes = await prisma.$transaction((tx) => generateCodes(tx, 300));
    expect(codes).toHaveLength(300);
    expect(new Set(codes).size).toBe(300);
    expect(codes.every((c) => /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}$/.test(c))).toBe(true);
  });

  it('pomija kody zajęte w bazie i powtórzone w losowaniu', async () => {
    const { generateCodes } = await import('@/server/qr/codes');
    const queue = ['MAGAZYN', 'AAAAAA2', 'AAAAAA2', 'SERW2CE', 'AAAAAA3', 'AAAAAA4'];
    const codes = await prisma.$transaction((tx) => generateCodes(tx, 3, () => queue.shift()!));
    expect(codes).toEqual(['AAAAAA2', 'AAAAAA3', 'AAAAAA4']);
  });

  it('gdy nie da się wylosować wolnych kodów, zgłasza błąd', async () => {
    const { generateCodes } = await import('@/server/qr/codes');
    await expect(prisma.$transaction((tx) => generateCodes(tx, 2, () => 'MAGAZYN'))).rejects.toThrow(/kod/);
  });
});
