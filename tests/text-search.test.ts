import { describe, expect, it } from 'vitest';
import { caseVariants } from '@/server/text-search';

describe('caseVariants', () => {
  it('daje zapis małymi, wielkimi i z wielką pierwszą literą (polskie znaki)', () => {
    expect(caseVariants('żółta')).toEqual(['żółta', 'ŻÓŁTA', 'Żółta']);
    expect(caseVariants('ŁÓDŹ')).toEqual(['ŁÓDŹ', 'łódź', 'Łódź']);
    expect(caseVariants('Łódź')).toEqual(['Łódź', 'łódź', 'ŁÓDŹ']);
  });

  it('tekst bez liter spoza ASCII nie potrzebuje wariantów: baza sama pomija wielkość liter', () => {
    expect(caseVariants('dell')).toEqual(['dell']);
    expect(caseVariants('IT/2026/0153')).toEqual(['IT/2026/0153']);
    expect(caseVariants('100%')).toEqual(['100%']);
  });
});
