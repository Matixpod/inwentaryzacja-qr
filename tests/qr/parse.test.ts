import { describe, expect, it } from 'vitest';
import { normalizeCode, parseScannedText, qrUrl } from '@/server/qr/codes';

describe('parseScannedText', () => {
  it.each([
    ['https://app.example.pl/s/K7X2Q9A', 'K7X2Q9A'],
    ['http://192.168.1.25:3100/s/K7X2Q9A', 'K7X2Q9A'],
    ['https://app.example.pl/s/k7x2q9a/', 'K7X2Q9A'],
    ['https://app.example.pl/s/K7X2Q9A?utm=1#x', 'K7X2Q9A'],
    ['  k7x2q9a  ', 'K7X2Q9A'],
    ['K7X2Q9A\n', 'K7X2Q9A'],
    ['WIFI:S:Biuro;T:WPA;P:haslo;;', null],
    ['https://inna-strona.pl/produkt/123', null],
    ['https://app.example.pl/s/K7X2Q9A/edytuj', null],
    ['https://app.example.pl/x/s/K7X2Q9A', null],
    ['javascript:alert(1)//s/K7X2Q9A', null],
    ['K7X2Q', null], // za krótki
    ['K7X2Q9AB', null], // za długi
    ['K7X2Q0A', null], // znak spoza alfabetu (0)
    ['K7X2QIA', null], // znak spoza alfabetu (I)
    ['K7X 2Q9A', null],
    ['', null],
  ])('parseScannedText(%j) → %j', (input, expected) => {
    expect(parseScannedText(input)).toBe(expected);
  });

  it('bardzo długi tekst nie powoduje błędu', () => {
    expect(parseScannedText('A'.repeat(100_000))).toBeNull();
  });
});

describe('normalizeCode', () => {
  it('przycina i zamienia na wielkie litery, bez podmiany podobnych znaków', () => {
    expect(normalizeCode(' k7x2q9a ')).toBe('K7X2Q9A');
    expect(normalizeCode('K7X2Q9O')).toBeNull(); // O nie staje się zerem ani odwrotnie
  });
});

describe('qrUrl', () => {
  it('buduje adres z APP_BASE_URL', () => {
    expect(qrUrl('K7X2Q9A')).toBe('https://app.example.pl/s/K7X2Q9A');
    expect(parseScannedText(qrUrl('K7X2Q9A'))).toBe('K7X2Q9A');
  });
});
