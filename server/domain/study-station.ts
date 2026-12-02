// Stanowiska badania porównawczego (punkt D1.3.8 pracy): z listy oczekiwanej pomieszczenia
// powstaje „stan faktyczny” pokazywany na ekranie. Dwie pozycje znikają (braki), trzy spoza
// listy dochodzą (nadwyżki), a całość jest wymieszana i podzielona na stanowiska po trzy.
// Moduł jest czysty; układ zależy wyłącznie od ziarna, więc odświeżenie strony go nie zmienia.

export const STATION_SIZE = 3;
export const MISSING_COUNT = 2;
export const SURPLUS_COUNT = 3;

/** Generator liczb pseudolosowych mulberry32 z ziarnem wyliczonym z tekstu (FNV-1a). */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export type Station<T> = { stations: T[][]; missing: T[]; surplus: T[] };

export function buildStation<T>(expected: readonly T[], extras: readonly T[], seed: string): Station<T> {
  const random = seededRandom(seed);
  const order = shuffled(expected, random);
  // Bardzo krótka lista zostaje w całości: ukrycie dwóch pozycji z dwóch nie miałoby sensu.
  const missing = expected.length > MISSING_COUNT * 2 ? order.slice(0, MISSING_COUNT) : [];
  const surplus = extras.slice(0, SURPLUS_COUNT);
  const shown = shuffled([...order.slice(missing.length), ...surplus], random);
  const stations: T[][] = [];
  for (let i = 0; i < shown.length; i += STATION_SIZE) stations.push(shown.slice(i, i + STATION_SIZE));
  return { stations, missing, surplus };
}
