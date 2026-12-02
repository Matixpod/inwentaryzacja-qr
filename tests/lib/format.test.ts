import { describe, expect, it } from 'vitest';
import { formatDateOnly, formatDateTime, formatMoney, formatTime, toDateInput } from '@/lib/format';

// Intl wstawia twarde spacje; do porównań zamieniamy je na zwykłe.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('formatowanie', () => {
  it('data z zerami wiodącymi', () => {
    expect(formatDateOnly(new Date('2026-03-01T00:00:00.000Z'))).toBe('01.03.2026');
  });

  it('data z godziną w strefie polskiej', () => {
    expect(plain(formatDateTime(new Date('2026-11-18T08:58:00.000Z')))).toBe('18.11.2026, 09:58');
  });

  it('sama godzina w strefie polskiej', () => {
    expect(formatTime(new Date('2026-11-18T08:58:00.000Z'))).toBe('09:58');
    expect(formatTime(new Date('2026-07-01T22:05:00.000Z'))).toBe('00:05');
  });

  it('kwota z odstępem tysięcy i przecinkiem', () => {
    expect(plain(formatMoney('4800.5'))).toBe('4 800,50 zł');
    expect(plain(formatMoney('1234567.89'))).toBe('1 234 567,89 zł');
  });

  it('wartość pola daty', () => {
    expect(toDateInput(new Date('2026-03-01T00:00:00.000Z'))).toBe('2026-03-01');
    expect(toDateInput(null)).toBe('');
  });
});

describe('formatDuration (stoper badania)', () => {
  it('poniżej minuty pokazuje sekundy z dziesiątymi', async () => {
    const { formatDuration } = await import('@/lib/format');
    expect(formatDuration(0)).toBe('0,0 s');
    expect(formatDuration(45_240)).toBe('45,2 s');
    expect(formatDuration(59_990)).toBe('59,9 s');
  });

  it('od minuty pokazuje minuty i sekundy, od godziny także godziny', async () => {
    const { formatDuration } = await import('@/lib/format');
    expect(formatDuration(60_000)).toBe('1 min 00,0 s');
    expect(formatDuration(125_340)).toBe('2 min 05,3 s');
    expect(formatDuration(3_600_000)).toBe('1 h 00 min 00 s');
    expect(formatDuration(3_725_900)).toBe('1 h 02 min 05 s');
  });
});
