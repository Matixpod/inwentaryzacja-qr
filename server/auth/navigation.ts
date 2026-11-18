import type { Role } from '@prisma/client';

export type NavItem = { label: string; href: string };

const OWN: NavItem[] = [
  { label: 'Pulpit', href: '/' },
  { label: 'Mój sprzęt', href: '/moj-sprzet' },
  { label: 'Skanuj', href: '/skanuj' },
];

const STAFF: NavItem[] = [
  { label: 'Sprzęt', href: '/sprzet' },
  { label: 'Zgłoszenia', href: '/zgloszenia' },
  { label: 'Inwentaryzacja', href: '/inwentaryzacja' },
  { label: 'Szukaj', href: '/szukaj' },
];

const ADMIN: NavItem[] = [
  { label: 'Historia', href: '/historia' },
  { label: 'Administracja', href: '/admin' },
];

/**
 * Pozycje nawigacji widoczne dla roli. Ukrycie pozycji to wygoda:
 * dostępu do danych bronią serwisy, nie menu.
 */
export function navigationFor(role: Role): NavItem[] {
  switch (role) {
    case 'AUDITOR':
      return [
        { label: 'Moje sesje', href: '/' },
        { label: 'Skanuj', href: '/skanuj' },
      ];
    case 'USER':
      return OWN;
    case 'TECHNICIAN':
      return [...OWN, ...STAFF];
    case 'ADMIN':
      return [...OWN, ...STAFF, ...ADMIN];
  }
}
