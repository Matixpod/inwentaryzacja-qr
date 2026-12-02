import { classifyScan } from './scan-classify';
import { buildStation } from './study-station';

// Otwarte badanie porównawcze (punkt D1.3.8 pracy): dane jednego podejścia, klasyfikacja skanu
// i ocena wyniku. Piaskownica: nic tu nie dotyka ewidencji. Moduł jest czysty, a dane wynikają
// wyłącznie z identyfikatora podejścia, więc każdy uczestnik ma inne różnice.

export type StudyItem = { number: string; name: string };
export type RoomData = {
  /** Lista oczekiwana, według numeru: treść arkusza. */
  expected: StudyItem[];
  /** Stan faktyczny pokazywany na ekranie, po trzy pozycje na stanowisko. */
  stations: StudyItem[][];
  missing: string[];
  surplus: string[];
};
export type Dataset = { practice: StudyItem[]; manual: RoomData; app: RoomData };

export const ROOM_CODE = 'POKOJ/2';
export const ROOM_SIZE = 30;

const MODELS = [
  'Laptop Dell Latitude 5450', 'Monitor Dell U2723QE', 'Telefon Samsung Galaxy A55', 'Komputer HP ProDesk 400',
  'Drukarka Brother HL-L2350', 'Przełącznik MikroTik hEX S', 'Monitor LG 27UP850', 'Laptop Lenovo ThinkPad T14',
  'Projektor Epson EB-W51', 'Monitor iiyama ProLite XUB2792',
];

const items = (prefix: string, count: number, offset = 0): StudyItem[] =>
  Array.from({ length: count }, (_, i) => ({
    number: `${prefix}/${String(i + 1).padStart(2, '0')}`,
    name: MODELS[(i + offset) % MODELS.length],
  }));

function room(prefix: string, extras: StudyItem[], seed: string): RoomData {
  const expected = items(prefix, ROOM_SIZE);
  const station = buildStation(expected, extras, seed);
  return {
    expected,
    stations: station.stations,
    missing: station.missing.map((i) => i.number).sort(),
    surplus: station.surplus.map((i) => i.number),
  };
}

export function buildDataset(seed: string): Dataset {
  const extras = items('INW/9', 6, 4);
  return {
    practice: items('PROBA', 3, 2),
    manual: room('INW/1', extras.slice(0, 3), `${seed}:reczny`),
    app: room('INW/2', extras.slice(3), `${seed}:aplikacja`),
  };
}

export type StudyScanResult = 'ROOM' | 'NO_ROOM' | 'MATCH' | 'SURPLUS' | 'ALREADY_SCANNED' | 'UNKNOWN_CODE';
export type ScanState = { phase: 'practice' | 'app'; roomScanned: boolean; counted: ReadonlySet<string> };

export const normalizeNumber = (text: string) => text.trim().toUpperCase();

/**
 * Wynik skanu w piaskownicy. O zgodności, nadwyżce i powtórce rozstrzyga ta sama funkcja
 * co w sesjach systemu (`classifyScan`); tutaj dochodzą tylko reguły samego badania.
 */
export function classifyStudyScan(data: Dataset, state: ScanState, text: string): StudyScanResult {
  const code = normalizeNumber(text);
  const prior = state.counted.has(code) ? { roomId: 'room' } : null;
  if (state.phase === 'practice') {
    if (!data.practice.some((i) => i.number === code)) return 'UNKNOWN_CODE';
    return prior ? 'ALREADY_SCANNED' : 'MATCH';
  }
  if (code === ROOM_CODE) return 'ROOM';
  const expected = data.app.expected.some((i) => i.number === code);
  const known = expected || data.app.surplus.includes(code);
  if (known && !state.roomScanned) return 'NO_ROOM';
  const result = classifyScan({
    equipment: known ? { id: code, holderId: null } : null,
    expected: expected ? { expectedRoomId: 'room' } : null,
    scope: 'ROOMS',
    scannedRoomId: 'room',
    scannerId: 'uczestnik',
    priorCounted: prior,
  });
  return result === 'MATCH' || result === 'SURPLUS' || result === 'ALREADY_SCANNED' ? result : 'UNKNOWN_CODE';
}

/** Numery wpisane przez uczestnika: rozdzielone spacjami, przecinkami, średnikami lub liniami; bez powtórzeń. */
export function parseNumbers(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map(normalizeNumber).filter(Boolean))];
}

export type ManualScore = { undetected: number; falseDifference: number; typo: number; errors: number };

/**
 * Błędy spisu ręcznego: różnica niewykryta, różnica zgłoszona mimo jej braku (pozycja obecna
 * wpisana jako brak albo pozycja z listy wpisana jako nadwyżka) oraz numer, którego nie ma w badaniu.
 */
export function scoreManual(room: RoomData, missingText: string, extraText: string): ManualScore {
  const missing = parseNumbers(missingText);
  const extra = parseNumbers(extraText);
  const known = new Set([...room.expected.map((i) => i.number), ...room.surplus]);
  const undetected =
    room.missing.filter((n) => !missing.includes(n)).length + room.surplus.filter((n) => !extra.includes(n)).length;
  const falseDifference =
    missing.filter((n) => known.has(n) && !room.missing.includes(n)).length +
    extra.filter((n) => known.has(n) && !room.surplus.includes(n)).length;
  const typo = [...missing, ...extra].filter((n) => !known.has(n)).length;
  return { undetected, falseDifference, typo, errors: undetected + falseDifference + typo };
}

export type AppScore = { undetected: number; falseDifference: number; errors: number };

/** Błędy spisu aplikacją: niezeskanowana nadwyżka (niewykryta) i niezeskanowana pozycja obecna (fałszywy brak). */
export function scoreApp(room: RoomData, counted: ReadonlySet<string>): AppScore {
  const undetected = room.surplus.filter((n) => !counted.has(n)).length;
  const falseDifference = room.stations.flat()
    .filter((i) => !room.surplus.includes(i.number) && !counted.has(i.number)).length;
  return { undetected, falseDifference, errors: undetected + falseDifference };
}

/** Wynik SUS (0–100): stwierdzenia nieparzyste dają (odpowiedź − 1), parzyste (5 − odpowiedź), suma razy 2,5. */
export function susScore(answers: readonly number[]): number {
  if (answers.length !== 10 || answers.some((a) => !Number.isInteger(a) || a < 1 || a > 5)) {
    throw new Error('SUS: potrzeba 10 odpowiedzi w skali 1–5');
  }
  return answers.reduce((sum, a, i) => sum + (i % 2 === 0 ? a - 1 : 5 - a), 0) * 2.5;
}

/** Odstępy w sekundach między kolejnymi zdarzeniami, pierwszy liczony od startu. */
export function gaps(start: Date, times: readonly Date[]): number[] {
  let previous = start.getTime();
  return times.map((t) => {
    const gap = (t.getTime() - previous) / 1000;
    previous = t.getTime();
    return gap;
  });
}

/** Odpowiedzi na pytania porównujące obie metody. */
export const PREFERENCE_OPTIONS = ['spis ręczny', 'spis aplikacją', 'bez różnicy'] as const;

// W stwierdzeniach SUS słowo „system” zastąpiono nazwą ocenianego produktu (aplikacja),
// co skala dopuszcza; uczestnik ma oceniać skanowanie telefonem, a nie arkusz.
export const SUS_STATEMENTS = [
  'Myślę, że chciałbym lub chciałabym często korzystać z tej aplikacji.',
  'Aplikacja wydała mi się niepotrzebnie skomplikowana.',
  'Uważam, że aplikacja była łatwa w użyciu.',
  'Myślę, że do korzystania z tej aplikacji potrzebna byłaby mi pomoc osoby technicznej.',
  'Funkcje aplikacji były moim zdaniem dobrze ze sobą połączone.',
  'Uważam, że w aplikacji było zbyt wiele niespójności.',
  'Sądzę, że większość osób bardzo szybko nauczyłaby się korzystać z tej aplikacji.',
  'Korzystanie z aplikacji było dla mnie uciążliwe.',
  'Korzystając z aplikacji, czułem się lub czułam się pewnie.',
  'Zanim zacząłem lub zaczęłam korzystać z aplikacji, musiałem lub musiałam nauczyć się wielu rzeczy.',
] as const;

export const AGE_OPTIONS = ['do 24', '25–34', '35–44', '45–54', '55 i więcej'] as const;
export const EXPERIENCE_OPTIONS = ['nigdy', 'raz lub kilka razy', 'regularnie'] as const;

export type RankEntry = { id: string; errors: number; seconds: number };
export type RankRow = { place: number; errors: number; seconds: number; own: boolean };
export type Ranking = {
  place: number;
  total: number;
  /** Ile procent pozostałych uczestników wypadło gorzej; `null`, gdy uczestnik jest jedyny. */
  betterThanPercent: number | null;
  /** Pierwsza piątka oraz własny wynik, jeśli jest dalej. Bez danych pozwalających kogokolwiek rozpoznać. */
  top: RankRow[];
};

const TOP = 5;

/**
 * Ranking jednej metody: najpierw mniej błędów, potem krótszy czas. Taka kolejność nagradza
 * staranny spis, więc pośpiech kosztem poprawności nie daje wyższego miejsca.
 */
export function rankRuns(entries: readonly RankEntry[], ownId: string): Ranking {
  const sorted = [...entries].sort((a, b) => a.errors - b.errors || a.seconds - b.seconds);
  const rows = sorted.map((e, i): RankRow => ({ place: i + 1, errors: e.errors, seconds: e.seconds, own: e.id === ownId }));
  const own = rows.find((r) => r.own);
  const place = own?.place ?? rows.length;
  return {
    place,
    total: rows.length,
    betterThanPercent: rows.length > 1 ? Math.round(((rows.length - place) / (rows.length - 1)) * 100) : null,
    top: [...rows.slice(0, TOP), ...(own && own.place > TOP ? [own] : [])],
  };
}
