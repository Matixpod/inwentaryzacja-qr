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
