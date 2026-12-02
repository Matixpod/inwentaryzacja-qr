// Formatowanie dla interfejsu po polsku. Strefa czasowa jest stała, żeby
// serwer i przeglądarka pokazywały to samo.
const TIME_ZONE = 'Europe/Warsaw';

// Zawsze dwie cyfry dnia i miesiąca (05.11.2026), jak w dokumentach.
const DMY = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;
const dateFormat = new Intl.DateTimeFormat('pl-PL', { ...DMY, timeZone: TIME_ZONE });
const dateOnlyFormat = new Intl.DateTimeFormat('pl-PL', { ...DMY, timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat('pl-PL', {
  ...DMY, hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE,
});
const timeFormat = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE });
// useGrouping: 'always' - odstęp tysięcy także dla liczb czterocyfrowych (4 800,50 zł).
const moneyFormat = new Intl.NumberFormat('pl-PL', {
  style: 'currency', currency: 'PLN', useGrouping: 'always',
});

export const formatDate = (d: Date) => dateFormat.format(d);
/** Dla kolumn typu data (bez godziny), zapisanych jako północ UTC. */
export const formatDateOnly = (d: Date) => dateOnlyFormat.format(d);
export const formatDateTime = (d: Date) => dateTimeFormat.format(d);
/** Sama godzina, np. 10:42 (komunikaty skanowania). */
export const formatTime = (d: Date) => timeFormat.format(d);
export const formatMoney = (value: string) => moneyFormat.format(Number(value));
/** Wartość dla pola <input type="date">. */
export const toDateInput = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/**
 * Czas trwania ze stopera: „45,2 s”, „2 min 05,3 s”, „1 h 02 min 05 s”.
 * Dziesiąte części sekundy są obcinane, nie zaokrąglane, żeby stoper nie wyprzedzał czasu.
 */
export function formatDuration(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100));
  const hours = Math.floor(tenths / 36_000);
  const minutes = Math.floor((tenths % 36_000) / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  const two = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours} h ${two(minutes)} min ${two(seconds)} s`;
  if (minutes > 0) return `${minutes} min ${two(seconds)},${tenths % 10} s`;
  return `${seconds},${tenths % 10} s`;
}
