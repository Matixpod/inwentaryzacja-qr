'use server';

import type { Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import {
  beginMethod, finishApp, finishManual, getRunView, phoneOpened, recordCheck, recordHidden, scanInRun, startRun,
  submitSurvey, type Method, type RunView, type StudyScanFeedback, type SurveyInput,
} from '@/server/services/open-study';

// Akcje otwartego badania: bez konta, kluczem jest identyfikator podejścia.
// Zapisują wyłącznie do tabel badania (piaskownica).

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, code: e.code, message: e.message };
    console.error(e);
    throw e;
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');

export async function startRunAction(campaign: string, age: string, experience: string): Promise<Result<{ id: string }>> {
  return run(() => startRun(text(campaign), { age: text(age), experience: text(experience) }));
}

export async function runViewAction(runId: string): Promise<Result<RunView>> {
  return run(() => getRunView(text(runId)));
}

export async function beginMethodAction(runId: string, method: Method): Promise<Result<RunView>> {
  return run(async () => {
    await beginMethod(text(runId), method === 'manual' ? 'manual' : 'app');
    return getRunView(text(runId));
  });
}

export async function checkAction(runId: string, number: string, checked: boolean): Promise<Result<null>> {
  return run(async () => {
    await recordCheck(text(runId), text(number), checked === true);
    return null;
  });
}

export async function finishManualAction(runId: string, missing: string, extra: string): Promise<Result<RunView>> {
  return run(async () => {
    await finishManual(text(runId), { missing: text(missing), extra: text(extra) });
    return getRunView(text(runId));
  });
}

export async function finishAppAction(runId: string): Promise<Result<RunView>> {
  return run(async () => {
    await finishApp(text(runId));
    return getRunView(text(runId));
  });
}

export async function submitSurveyAction(runId: string, input: SurveyInput): Promise<Result<RunView>> {
  return run(async () => {
    await submitSurvey(text(runId), {
      sus: Array.isArray(input?.sus) ? input.sus : [],
      preferred: text(input?.preferred),
      preferredLarge: text(input?.preferredLarge),
      easeManual: Number(input?.easeManual),
      easeApp: Number(input?.easeApp),
      comment: text(input?.comment),
    });
    return getRunView(text(runId));
  });
}

export async function hiddenAction(runId: string): Promise<void> {
  await run(() => recordHidden(text(runId)));
}

export async function phoneOpenedAction(runId: string, userAgent: string): Promise<Result<null>> {
  return run(async () => {
    await phoneOpened(text(runId), text(userAgent));
    return null;
  });
}

export async function scanAction(runId: string, rawText: string, manual: boolean): Promise<Result<StudyScanFeedback>> {
  return run(() => scanInRun(text(runId), text(rawText), manual === true));
}
