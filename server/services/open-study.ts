import type { StudyCampaign, StudyEvent, StudyRun } from '@prisma/client';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import {
  AGE_OPTIONS, buildDataset, classifyStudyScan, EXPERIENCE_OPTIONS, gaps, normalizeNumber, PREFERENCE_OPTIONS, rankRuns, ROOM_CODE,
  scoreApp, scoreManual, susScore, type Dataset, type Ranking, type StudyItem, type StudyScanResult,
} from '@/server/domain/open-study';
import { mean, median, standardDeviation, wilcoxon, type Wilcoxon } from '@/server/domain/stats';
import { withDbErrors } from './db-errors';

// Otwarte badanie porównawcze (punkt D1.3.8 pracy). Funkcje uczestnika NIE wymagają konta:
// kluczem dostępu jest losowy identyfikator podejścia. Zapisują wyłącznie do tabel Study*,
// więc nie obowiązuje ich reguła requireRole ani rejestr zdarzeń. Funkcje wyników są dla Admina.

const MAX_EVENTS = 1500;
const MAX_TEXT = 100;
const MAX_NOTE = 1000;
/** Najwyżej tyle nowych podejść na godzinę w jednej kampanii: ochrona otwartego adresu przed zalaniem. */
const MAX_RUNS_PER_HOUR = 60;

export type Method = 'manual' | 'app';
export type Phase = 'connect' | 'manual-intro' | 'manual' | 'app-intro' | 'app' | 'survey' | 'done';

const notFound = () => new DomainError('NOT_FOUND', 'Nie znaleziono badania. Sprawdź adres z zaproszenia.');

// ----------------------------------------------------------------- kampanie

export async function createCampaign(actor: Actor, input: { code: string; label: string }): Promise<StudyCampaign> {
  requireRole(actor, 'ADMIN');
  const code = typeof input.code === 'string' ? input.code.trim() : '';
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!/^[a-z0-9-]{3,30}$/.test(code)) {
    throw new DomainError('VALIDATION', 'Kod kampanii: od 3 do 30 małych liter, cyfr lub myślników');
  }
  if (!label || label.length > 80) throw new DomainError('VALIDATION', 'Podaj opis kampanii (najwyżej 80 znaków)');
  return withDbErrors(() => prisma.studyCampaign.create({ data: { code, label } }), {
    conflict: 'Kampania o tym kodzie już istnieje',
  });
}

export async function setCampaignActive(actor: Actor, code: string, active: boolean): Promise<void> {
  requireRole(actor, 'ADMIN');
  const { count } = await prisma.studyCampaign.updateMany({ where: { code }, data: { active } });
  if (count === 0) throw new DomainError('NOT_FOUND', 'Nie znaleziono kampanii');
}

export type CampaignRow = { code: string; label: string; active: boolean; started: number; finished: number };

export async function listCampaigns(actor: Actor): Promise<CampaignRow[]> {
  requireRole(actor, 'ADMIN');
  const [campaigns, finished] = await Promise.all([
    prisma.studyCampaign.findMany({ include: { _count: { select: { runs: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.studyRun.groupBy({ by: ['campaignCode'], where: { finishedAt: { not: null } }, _count: true }),
  ]);
  const done = new Map(finished.map((f) => [f.campaignCode, f._count]));
  return campaigns.map((c) => ({
    code: c.code, label: c.label, active: c.active, started: c._count.runs, finished: done.get(c.code) ?? 0,
  }));
}

/** Czy pod tym kodem można zacząć badanie (strona startowa). */
export async function isCampaignOpen(code: string): Promise<boolean> {
  const campaign = await prisma.studyCampaign.findUnique({ where: { code }, select: { active: true } });
  return campaign?.active === true;
}

// ---------------------------------------------------------------- uczestnik

export async function startRun(campaignCode: string, input: { age: string; experience: string }): Promise<{ id: string }> {
  if (!(await isCampaignOpen(campaignCode))) throw notFound();
  if (!(AGE_OPTIONS as readonly string[]).includes(input.age) || !(EXPERIENCE_OPTIONS as readonly string[]).includes(input.experience)) {
    throw new DomainError('VALIDATION', 'Odpowiedz na oba pytania wstępne');
  }
  const [total, recent] = await Promise.all([
    prisma.studyRun.count({ where: { campaignCode } }),
    prisma.studyRun.count({ where: { campaignCode, startedAt: { gt: new Date(Date.now() - 3_600_000) } } }),
  ]);
  if (recent >= MAX_RUNS_PER_HOUR) throw new DomainError('CONFLICT', 'Zbyt wiele osób zaczęło badanie w ostatniej godzinie. Spróbuj później.');
  const run = await prisma.studyRun.create({
    // Naprzemienna kolejność metod wyrównuje wpływ wprawy i zmęczenia.
    data: { campaignCode, manualFirst: total % 2 === 0, age: input.age, experience: input.experience },
    select: { id: true },
  });
  return run;
}

type RunWithEvents = StudyRun & { events: StudyEvent[] };

async function loadRun(runId: string): Promise<RunWithEvents> {
  if (typeof runId !== 'string' || runId.length > 40) throw notFound();
  const run = await prisma.studyRun.findUnique({ where: { id: runId }, include: { events: { orderBy: { id: 'asc' } } } });
  if (!run) throw notFound();
  return run;
}

const countedCodes = (events: StudyEvent[], phase: string) =>
  new Set(events.filter((e) => e.kind === 'SCAN' && e.phase === phase && (e.result === 'MATCH' || e.result === 'SURPLUS')).map((e) => e.code as string));

function checkedNumbers(events: StudyEvent[]): string[] {
  const checked = new Set<string>();
  for (const e of events) {
    if (e.kind === 'CHECK') checked.add(e.code as string);
    else if (e.kind === 'UNCHECK') checked.delete(e.code as string);
  }
  return [...checked].sort();
}

function phaseOf(run: RunWithEvents): Phase {
  if (run.finishedAt) return 'done';
  const started = run.manualStartedAt || run.appStartedAt;
  if (!started && countedCodes(run.events, 'practice').size < 3) return 'connect';
  const order: Method[] = run.manualFirst ? ['manual', 'app'] : ['app', 'manual'];
  for (const method of order) {
    if (!run[`${method}StartedAt`]) return `${method}-intro`;
    if (!run[`${method}FinishedAt`]) return method;
  }
  return 'survey';
}

const seconds = (from: Date | null, to: Date | null) => (from && to ? (to.getTime() - from.getTime()) / 1000 : null);

type Scores = { manualSeconds: number | null; appSeconds: number | null; manualErrors: number; appErrors: number; sus: number | null };

function scores(run: RunWithEvents, data: Dataset): Scores {
  return {
    manualSeconds: seconds(run.manualStartedAt, run.manualFinishedAt),
    appSeconds: seconds(run.appStartedAt, run.appFinishedAt),
    manualErrors: scoreManual(data.manual, run.manualMissing ?? '', run.manualExtra ?? '').errors,
    appErrors: scoreApp(data.app, countedCodes(run.events, 'app')).errors,
    sus: run.sus.length === 10 ? susScore(run.sus) : null,
  };
}

export type RunView = {
  id: string;
  phase: Phase;
  manualFirst: boolean;
  phoneConnected: boolean;
  practice: StudyItem[];
  practiceScanned: number;
  /** Arkusz i stanowiska spisu ręcznego; bez klucza różnic. */
  sheet: StudyItem[];
  manualStations: StudyItem[][];
  checked: string[];
  appStations: StudyItem[][];
  roomCode: string;
  roomScanned: boolean;
  scanned: number;
  /** Własny wynik uczestnika, dopiero po przesłaniu ankiety. */
  summary: Scores | null;
  /** Miejsce uczestnika w każdej metodzie na tle innych ukończonych podejść; po przesłaniu ankiety. */
  ranking: { manual: Ranking; app: Ranking } | null;
};

/** Ranking obu metod dla ukończonego podejścia: wszystkie niewykluczone podejścia oraz własne. */
async function rankingFor(own: RunWithEvents): Promise<{ manual: Ranking; app: Ranking }> {
  const others = await prisma.studyRun.findMany({
    where: { finishedAt: { not: null }, excluded: false, id: { not: own.id } },
    include: { events: { orderBy: { id: 'asc' } } },
  });
  const all = [own, ...others].map((run) => ({ id: run.id, ...scores(run, buildDataset(run.id)) }));
  return {
    manual: rankRuns(all.map((r) => ({ id: r.id, errors: r.manualErrors, seconds: r.manualSeconds ?? 0 })), own.id),
    app: rankRuns(all.map((r) => ({ id: r.id, errors: r.appErrors, seconds: r.appSeconds ?? 0 })), own.id),
  };
}

export async function getRunView(runId: string): Promise<RunView> {
  const run = await loadRun(runId);
  const data = buildDataset(run.id);
  const phase = phaseOf(run);
  return {
    id: run.id,
    phase,
    manualFirst: run.manualFirst,
    phoneConnected: run.phoneAgent !== null || run.events.some((e) => e.kind === 'SCAN'),
    practice: data.practice,
    practiceScanned: countedCodes(run.events, 'practice').size,
    sheet: data.manual.expected,
    manualStations: data.manual.stations,
    checked: checkedNumbers(run.events),
    appStations: data.app.stations,
    roomCode: ROOM_CODE,
    roomScanned: run.events.some((e) => e.kind === 'SCAN' && e.phase === 'app' && e.result === 'ROOM'),
    scanned: countedCodes(run.events, 'app').size,
    summary: phase === 'done' ? scores(run, data) : null,
    ranking: phase === 'done' ? await rankingFor(run) : null,
  };
}

function assertRoom(run: RunWithEvents): void {
  if (run.events.length >= MAX_EVENTS) throw new DomainError('CONFLICT', 'To podejście ma już zbyt wiele zapisanych zdarzeń');
}

async function addEvent(runId: string, data: { kind: string; phase: string; code?: string; result?: string; manual?: boolean }) {
  await prisma.studyEvent.create({ data: { runId, ...data } });
}

/** Telefon otworzył skaner tego podejścia: zapamiętujemy przeglądarkę telefonu. */
export async function phoneOpened(runId: string, userAgent: string): Promise<void> {
  const run = await loadRun(runId);
  if (run.phoneAgent === null) {
    await prisma.studyRun.update({ where: { id: run.id }, data: { phoneAgent: String(userAgent).slice(0, 200) } });
  }
}

export async function beginMethod(runId: string, method: Method): Promise<void> {
  const run = await loadRun(runId);
  if (phaseOf(run) !== `${method}-intro`) throw new DomainError('CONFLICT', 'Ten etap badania nie jest teraz dostępny');
  await prisma.studyRun.update({
    where: { id: run.id },
    data: method === 'manual' ? { manualStartedAt: new Date() } : { appStartedAt: new Date() },
  });
}

export async function recordCheck(runId: string, number: string, checked: boolean): Promise<void> {
  const run = await loadRun(runId);
  if (phaseOf(run) !== 'manual') throw new DomainError('CONFLICT', 'Arkusz można wypełniać tylko w trakcie spisu ręcznego');
  assertRoom(run);
  const code = normalizeNumber(String(number).slice(0, MAX_TEXT));
  if (!buildDataset(run.id).manual.expected.some((i) => i.number === code)) {
    throw new DomainError('VALIDATION', 'Tej pozycji nie ma na arkuszu');
  }
  await addEvent(run.id, { kind: checked ? 'CHECK' : 'UNCHECK', phase: 'manual', code });
}

export async function finishManual(runId: string, input: { missing: string; extra: string }): Promise<void> {
  const run = await loadRun(runId);
  if (phaseOf(run) !== 'manual') throw new DomainError('CONFLICT', 'Spis ręczny nie jest teraz w toku');
  await prisma.studyRun.update({
    where: { id: run.id },
    data: {
      manualFinishedAt: new Date(),
      manualMissing: String(input.missing ?? '').slice(0, MAX_NOTE),
      manualExtra: String(input.extra ?? '').slice(0, MAX_NOTE),
    },
  });
}

export async function finishApp(runId: string): Promise<void> {
  const run = await loadRun(runId);
  if (phaseOf(run) !== 'app') throw new DomainError('CONFLICT', 'Spis aplikacją nie jest teraz w toku');
  await prisma.studyRun.update({ where: { id: run.id }, data: { appFinishedAt: new Date() } });
}

export type StudyScanFeedback = { result: StudyScanResult; number: string; name: string | null; scanned: number };

export async function scanInRun(runId: string, rawText: string, manual: boolean): Promise<StudyScanFeedback> {
  if (typeof rawText !== 'string' || rawText.length > MAX_TEXT) throw new DomainError('VALIDATION', 'Nieznany kod');
  const run = await loadRun(runId);
  const phase = phaseOf(run);
  if (phase !== 'connect' && phase !== 'app') {
    throw new DomainError('CONFLICT', 'Teraz nie skanuj. Skanowanie jest częścią spisu aplikacją: zacznij go na komputerze.');
  }
  assertRoom(run);
  const scanPhase = phase === 'connect' ? 'practice' : 'app';
  const data = buildDataset(run.id);
  const counted = countedCodes(run.events, scanPhase);
  const roomScanned = run.events.some((e) => e.kind === 'SCAN' && e.phase === 'app' && e.result === 'ROOM');
  const result = classifyStudyScan(data, { phase: scanPhase, roomScanned, counted }, rawText);
  const number = normalizeNumber(rawText);
  await addEvent(run.id, { kind: 'SCAN', phase: scanPhase, code: number, result, manual: manual === true });
  const item = [...data.practice, ...data.app.stations.flat()].find((i) => i.number === number);
  return {
    result,
    number,
    name: item?.name ?? null,
    scanned: counted.size + (result === 'MATCH' || result === 'SURPLUS' ? 1 : 0),
  };
}

/** Uczestnik opuścił kartę w trakcie pomiaru: wynik dostaje znacznik, nie jest odrzucany. */
export async function recordHidden(runId: string): Promise<void> {
  const run = await loadRun(runId);
  const phase = phaseOf(run);
  if (phase !== 'manual' && phase !== 'app') return;
  assertRoom(run);
  await addEvent(run.id, { kind: 'HIDDEN', phase });
}

export type SurveyInput = {
  sus: number[];
  /** Która metoda była wygodniejsza i którą uczestnik wybrałby do spisu 300 sztuk. */
  preferred: string;
  preferredLarge: string;
  /** Ocena trudności każdej metody: 1 bardzo łatwy, 5 bardzo trudny. */
  easeManual: number;
  easeApp: number;
  comment: string;
};

const isPreference = (v: unknown): v is string => (PREFERENCE_OPTIONS as readonly unknown[]).includes(v);
const isRating = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;

export async function submitSurvey(runId: string, input: SurveyInput): Promise<void> {
  const run = await loadRun(runId);
  if (phaseOf(run) !== 'survey') throw new DomainError('CONFLICT', 'Ankieta jest dostępna po obu spisach');
  const sus = Array.isArray(input.sus) ? input.sus.map(Number) : [];
  try {
    susScore(sus);
  } catch {
    throw new DomainError('VALIDATION', 'Oceń wszystkie dziesięć stwierdzeń');
  }
  if (!isPreference(input.preferred) || !isPreference(input.preferredLarge) || !isRating(input.easeManual) || !isRating(input.easeApp)) {
    throw new DomainError('VALIDATION', 'Odpowiedz na wszystkie pytania porównujące obie metody');
  }
  await prisma.studyRun.update({
    where: { id: run.id },
    data: {
      sus,
      preferred: input.preferred,
      preferredLarge: input.preferredLarge,
      easeManual: input.easeManual,
      easeApp: input.easeApp,
      comment: String(input.comment ?? '').trim().slice(0, MAX_NOTE) || null,
      finishedAt: new Date(),
    },
  });
}

// ------------------------------------------------------------------- wyniki

export type ResultRow = Scores & {
  id: string;
  campaign: string;
  startedAt: Date;
  manualFirst: boolean;
  age: string;
  experience: string;
  manualSeconds: number;
  appSeconds: number;
  sus: number;
  /** Czasy kolejnych zaznaczeń na arkuszu i kolejnych skanów sprzętu [s]. */
  manualLaps: number[];
  appLaps: number[];
  /** Ile razy uczestnik opuścił kartę w trakcie pomiaru. */
  hidden: number;
  /** Ile kodów wpisał ręcznie zamiast zeskanować. */
  manualEntries: number;
  phone: string | null;
  preferred: string | null;
  preferredLarge: string | null;
  easeManual: number | null;
  easeApp: number | null;
  comment: string | null;
  excluded: boolean;
};

type Describe = { median: number | null; mean: number | null; sd: number | null };
const describe = (x: number[]): Describe => ({ median: median(x), mean: mean(x), sd: standardDeviation(x) });

export type StudySummary = {
  count: number;
  manualSeconds: Describe;
  appSeconds: Describe;
  manualErrors: Describe;
  appErrors: Describe;
  sus: Describe & { min: number | null; max: number | null };
  /** O ile procent mediana czasu spisu aplikacją jest krótsza od mediany spisu ręcznego. */
  savingPercent: number | null;
  timeTest: Wilcoxon | null;
  errorTest: Wilcoxon | null;
  /** Mediana czasu jednej pozycji [s]. */
  manualItem: number | null;
  appItem: number | null;
  /** Liczba wskazań każdej odpowiedzi: wygodniejsza metoda i metoda do dużego spisu. */
  preferred: Record<string, number>;
  preferredLarge: Record<string, number>;
  /** Średnia ocena trudności (1 bardzo łatwy, 5 bardzo trudny). */
  easeManual: number | null;
  easeApp: number | null;
};

const tally = (values: (string | null)[]) =>
  Object.fromEntries(PREFERENCE_OPTIONS.map((option) => [option, values.filter((v) => v === option).length]));
const ratings = (values: (number | null)[]) => mean(values.filter((v): v is number => v !== null));

export function summarize(rows: ResultRow[]): StudySummary {
  const used = rows.filter((r) => !r.excluded);
  const col = <K extends keyof ResultRow>(key: K) => used.map((r) => r[key] as number);
  const manual = describe(col('manualSeconds'));
  const app = describe(col('appSeconds'));
  const sus = col('sus');
  return {
    count: used.length,
    manualSeconds: manual,
    appSeconds: app,
    manualErrors: describe(col('manualErrors')),
    appErrors: describe(col('appErrors')),
    sus: { ...describe(sus), min: sus.length ? Math.min(...sus) : null, max: sus.length ? Math.max(...sus) : null },
    savingPercent: manual.median && app.median !== null ? (1 - app.median / manual.median) * 100 : null,
    timeTest: used.length >= 2 ? wilcoxon(col('manualSeconds'), col('appSeconds')) : null,
    errorTest: used.length >= 2 ? wilcoxon(col('manualErrors'), col('appErrors')) : null,
    manualItem: median(used.flatMap((r) => r.manualLaps)),
    appItem: median(used.flatMap((r) => r.appLaps)),
    preferred: tally(used.map((r) => r.preferred)),
    preferredLarge: tally(used.map((r) => r.preferredLarge)),
    easeManual: ratings(used.map((r) => r.easeManual)),
    easeApp: ratings(used.map((r) => r.easeApp)),
  };
}

export type StudyResults = { rows: ResultRow[]; summary: StudySummary; unfinished: number };

export async function getStudyResults(actor: Actor): Promise<StudyResults> {
  requireRole(actor, 'ADMIN');
  const [runs, unfinished] = await Promise.all([
    prisma.studyRun.findMany({
      where: { finishedAt: { not: null } },
      include: { events: { orderBy: { id: 'asc' } } },
      orderBy: { startedAt: 'asc' },
    }),
    prisma.studyRun.count({ where: { finishedAt: null } }),
  ]);
  const rows = runs.map((run): ResultRow => {
    const s = scores(run, buildDataset(run.id));
    const checks = run.events.filter((e) => e.kind === 'CHECK').map((e) => e.at);
    const scans = run.events.filter((e) => e.kind === 'SCAN' && e.phase === 'app' && (e.result === 'MATCH' || e.result === 'SURPLUS'));
    return {
      ...s,
      manualSeconds: s.manualSeconds ?? 0,
      appSeconds: s.appSeconds ?? 0,
      sus: s.sus ?? 0,
      id: run.id,
      campaign: run.campaignCode,
      startedAt: run.startedAt,
      manualFirst: run.manualFirst,
      age: run.age,
      experience: run.experience,
      manualLaps: run.manualStartedAt ? gaps(run.manualStartedAt, checks) : [],
      appLaps: run.appStartedAt ? gaps(run.appStartedAt, scans.map((e) => e.at)) : [],
      hidden: run.events.filter((e) => e.kind === 'HIDDEN').length,
      manualEntries: run.events.filter((e) => e.kind === 'SCAN' && e.phase === 'app' && e.manual).length,
      phone: run.phoneAgent,
      preferred: run.preferred,
      preferredLarge: run.preferredLarge,
      easeManual: run.easeManual,
      easeApp: run.easeApp,
      comment: run.comment,
      excluded: run.excluded,
    };
  });
  return { rows, summary: summarize(rows), unfinished };
}

export async function setExcluded(actor: Actor, runId: string, excluded: boolean): Promise<void> {
  requireRole(actor, 'ADMIN');
  const { count } = await prisma.studyRun.updateMany({ where: { id: runId }, data: { excluded } });
  if (count === 0) throw new DomainError('NOT_FOUND', 'Nie znaleziono podejścia');
}

/** Usuwa podejście ze zdarzeniami (np. próbne). Dane badania nie są częścią rejestru zdarzeń. */
export async function deleteRun(actor: Actor, runId: string): Promise<void> {
  requireRole(actor, 'ADMIN');
  const { count } = await prisma.studyRun.deleteMany({ where: { id: runId } });
  if (count === 0) throw new DomainError('NOT_FOUND', 'Nie znaleziono podejścia');
}
