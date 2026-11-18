import { describe, expect, it } from 'vitest';
import { navigationFor } from '@/server/auth/navigation';

const labels = (role: Parameters<typeof navigationFor>[0]) => navigationFor(role).map((i) => i.label);

describe('navigationFor', () => {
  it('Użytkownik widzi tylko własne sprawy', () => {
    expect(labels('USER')).toEqual(['Pulpit', 'Mój sprzęt', 'Skanuj']);
  });

  it('Inwentaryzacja: tylko sesje i skaner', () => {
    expect(labels('AUDITOR')).toEqual(['Moje sesje', 'Skanuj']);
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
