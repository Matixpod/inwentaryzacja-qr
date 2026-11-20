import { describe, expect, it } from 'vitest';
import { mobileNavigationFor, navigationFor } from '@/server/auth/navigation';

describe('mobileNavigationFor (dolny pasek na telefonie)', () => {
  const bar = (role: Parameters<typeof navigationFor>[0]) => mobileNavigationFor(role).bar.map((i) => i.label);
  const more = (role: Parameters<typeof navigationFor>[0]) => mobileNavigationFor(role).more.map((i) => i.label);

  it('Użytkownik: cztery pozycje, nic w „Więcej”', () => {
    expect(bar('USER')).toEqual(['Pulpit', 'Mój sprzęt', 'Skanuj', 'Zgłoszenia']);
    expect(more('USER')).toEqual([]);
  });

  it('Inwentaryzacja: sesje i skaner', () => {
    // Osoba z zewnątrz skanuje tylko w sesji: przycisk „Skanuj” jest przy sesji na pulpicie.
    expect(bar('AUDITOR')).toEqual(['Moje sesje']);
    expect(more('AUDITOR')).toEqual([]);
  });

  it('Technik: cztery pozycje w pasku, reszta w „Więcej”', () => {
    expect(bar('TECHNICIAN')).toEqual(['Pulpit', 'Sprzęt', 'Skanuj', 'Zgłoszenia']);
    expect(more('TECHNICIAN')).toEqual(['Mój sprzęt', 'Inwentaryzacja', 'Szukaj']);
  });

  it('Admin: historia i administracja w „Więcej”', () => {
    expect(bar('ADMIN')).toEqual(['Pulpit', 'Sprzęt', 'Skanuj', 'Zgłoszenia']);
    expect(more('ADMIN')).toEqual(['Mój sprzęt', 'Inwentaryzacja', 'Szukaj', 'Historia', 'Administracja']);
  });

  it('pasek razem z „Więcej” to dokładnie pozycje nawigacji roli, najwyżej cztery w pasku', () => {
    for (const role of ['USER', 'AUDITOR', 'TECHNICIAN', 'ADMIN'] as const) {
      const { bar: b, more: m } = mobileNavigationFor(role);
      expect(b.length).toBeLessThanOrEqual(4);
      expect([...b, ...m].map((i) => i.href).sort()).toEqual(navigationFor(role).map((i) => i.href).sort());
    }
  });
});

const labels = (role: Parameters<typeof navigationFor>[0]) => navigationFor(role).map((i) => i.label);

describe('navigationFor', () => {
  it('Użytkownik widzi tylko własne sprawy', () => {
    expect(labels('USER')).toEqual(['Pulpit', 'Mój sprzęt', 'Skanuj', 'Zgłoszenia']);
  });

  it('Inwentaryzacja: tylko sesje i skaner', () => {
    expect(labels('AUDITOR')).toEqual(['Moje sesje']);
  });

  it('Technik: dodatkowo sprzęt, zgłoszenia, inwentaryzacja i wyszukiwarka', () => {
    expect(labels('TECHNICIAN')).toEqual([
      'Pulpit', 'Mój sprzęt', 'Skanuj', 'Sprzęt', 'Zgłoszenia', 'Inwentaryzacja', 'Szukaj',
    ]);
  });

  it('Admin: dodatkowo historia i administracja', () => {
    expect(labels('ADMIN')).toEqual([
      'Pulpit', 'Mój sprzęt', 'Skanuj', 'Sprzęt', 'Zgłoszenia', 'Inwentaryzacja', 'Szukaj',
      'Historia', 'Administracja',
    ]);
  });
});
