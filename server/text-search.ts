// Wyszukiwanie bez względu na wielkość polskich liter.
//
// PostgreSQL pomija wielkość liter (ILIKE) zgodnie z ustawieniami regionalnymi
// bazy. W bazie z ustawieniem „C” (m.in. lokalna baza deweloperska) dotyczy to
// tylko liter ASCII: „żółta” nie pasuje do „Żółta”. Zamiast uzależniać wynik
// od konfiguracji serwera, szukamy kilku zapisów słowa naraz.

const NON_ASCII = /[^\x00-\x7f]/;

/**
 * Zapisy tekstu, w jakich zwykle występuje w danych: jak wpisano, małymi,
 * wielkimi i z wielką pierwszą literą. Dla tekstu z samych znaków ASCII
 * wystarczy jeden zapis: resztę załatwia baza.
 */
export function caseVariants(text: string): string[] {
  if (!NON_ASCII.test(text)) return [text];
  const lower = text.toLocaleLowerCase('pl');
  const upper = text.toLocaleUpperCase('pl');
  const title = lower.charAt(0).toLocaleUpperCase('pl') + lower.slice(1);
  return [...new Set([text, lower, upper, title])];
}
