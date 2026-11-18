import type { Tx } from '@/server/db';

export type NumberSeries = 'PROTOCOL' | 'TICKET';

const PREFIX: Record<NumberSeries, string> = {
  PROTOCOL: 'P', // protokoły przekazania i zwrotu
  TICKET: 'Z', // zgłoszenia
};

/**
 * Kolejny numer dokumentu w serii i roku, np. `P/2026/001`.
 *
 * Jedno polecenie INSERT … ON CONFLICT DO UPDATE zwiększa licznik atomowo:
 * równoległe transakcje czekają na blokadę wiersza, więc numery się nie
 * powtarzają. Wycofanie transakcji cofa też licznik (numeracja bez luk).
 */
export async function nextNumber(tx: Tx, series: NumberSeries, year: number): Promise<string> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" (series, year, value)
    VALUES (${series}, ${year}, 1)
    ON CONFLICT (series, year) DO UPDATE SET value = "Counter".value + 1
    RETURNING value`;
  return `${PREFIX[series]}/${year}/${String(rows[0].value).padStart(3, '0')}`;
}
