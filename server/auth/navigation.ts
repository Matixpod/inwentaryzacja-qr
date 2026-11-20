import type { Role } from '@prisma/client';

export type NavItem = { label: string; href: string };

const OWN: NavItem[] = [
  { label: 'Pulpit', href: '/' },
  { label: 'Mój sprzęt', href: '/moj-sprzet' },
  { label: 'Skanuj', href: '/skanuj' },
];

const TICKETS: NavItem = { label: 'Zgłoszenia', href: '/zgloszenia' };

const STAFF: NavItem[] = [
  { label: 'Sprzęt', href: '/sprzet' },
  TICKETS,
  { label: 'Inwentaryzacja', href: '/inwentaryzacja' },
  { label: 'Szukaj', href: '/szukaj' },
];

const ADMIN: NavItem[] = [
  { label: 'Historia', href: '/historia' },
  { label: 'Administracja', href: '/admin' },
];

/** Kolejność w dolnym pasku telefonu: skaner pośrodku (DESIGN.md, sekcja 5). */
const BAR_STAFF = ['/', '/sprzet', '/skanuj', '/zgloszenia'];
const BAR_OWN = ['/', '/moj-sprzet', '/skanuj', '/zgloszenia'];

/**
 * Nawigacja na telefonie: do czterech pozycji w dolnym pasku, pozostałe
 * pod przyciskiem „Więcej”. Zbiór pozycji jest ten sam co na komputerze.
 */
export function mobileNavigationFor(role: Role): { bar: NavItem[]; more: NavItem[] } {
  const items = navigationFor(role);
  const order = role === 'ADMIN' || role === 'TECHNICIAN' ? BAR_STAFF : BAR_OWN;
  const bar = order
    .map((href) => items.find((i) => i.href === href))
    .filter((i): i is NavItem => i !== undefined);
  return { bar, more: items.filter((i) => !bar.includes(i)) };
}

/**
 * Pozycje nawigacji widoczne dla roli. Ukrycie pozycji to wygoda:
 * dostępu do danych bronią serwisy, nie menu.
 */
export function navigationFor(role: Role): NavItem[] {
  switch (role) {
    case 'AUDITOR':
      // Osoba z zewnątrz skanuje wyłącznie w sesji: przycisk „Skanuj” jest przy każdej sesji na pulpicie.
      return [{ label: 'Moje sesje', href: '/' }];
    case 'USER':
      // Użytkownik widzi tu własne zgłoszenia, obsługa: całą kolejkę.
      return [...OWN, TICKETS];
    case 'TECHNICIAN':
      return [...OWN, ...STAFF];
    case 'ADMIN':
      return [...OWN, ...STAFF, ...ADMIN];
  }
}
