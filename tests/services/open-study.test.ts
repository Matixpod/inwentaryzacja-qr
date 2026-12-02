import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { buildDataset, ROOM_CODE } from '@/server/domain/open-study';
import {
  beginMethod, createCampaign, deleteRun, finishApp, finishManual, getRunView, getStudyResults, listCampaigns,
  phoneOpened, recordCheck, recordHidden, scanInRun, setCampaignActive, setExcluded, startRun, submitSurvey,
} from '@/server/services/open-study';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeUser } from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
const profile = { age: '25–34', experience: 'nigdy' };
const SUS_BEST = [5, 1, 5, 1, 5, 1, 5, 1, 5, 1];
const survey = { sus: SUS_BEST, preferred: 'spis aplikacją', preferredLarge: 'spis aplikacją', easeManual: 2, easeApp: 5, comment: '' };

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  await createCampaign(admin, { code: 'znajomi', label: 'Znajomi' });
});

async function practice(runId: string) {
  for (const item of buildDataset(runId).practice) await scanInRun(runId, item.number, false);
}

/** Całe podejście bez błędów; zwraca identyfikator. */
async function fullRun(): Promise<string> {
  const { id } = await startRun('znajomi', profile);
  const data = buildDataset(id);
  await phoneOpened(id, 'Mozilla/5.0 (Linux; Android 14; SM-S928B)');
  await practice(id);
  const view = await getRunView(id);
  const order = view.manualFirst ? (['manual', 'app'] as const) : (['app', 'manual'] as const);
  for (const method of order) {
    await beginMethod(id, method);
    if (method === 'manual') {
      for (const item of data.manual.stations.flat()) {
        if (!data.manual.surplus.includes(item.number)) await recordCheck(id, item.number, true);
      }
      await finishManual(id, { missing: data.manual.missing.join(' '), extra: data.manual.surplus.join(' ') });
    } else {
      await scanInRun(id, ROOM_CODE, false);
      for (const item of data.app.stations.flat()) await scanInRun(id, item.number, false);
      await finishApp(id);
    }
  }
  await submitSurvey(id, { ...survey, comment: 'Bez uwag' });
  return id;
}

describe('kampanie', () => {
  it('zakłada tylko Admin; kod musi być poprawny i wolny', async () => {
    await expect(createCampaign(tech, { code: 'studenci', label: 'S' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createCampaign(admin, { code: 'Zły kod', label: 'S' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createCampaign(admin, { code: 'znajomi', label: 'S' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await listCampaigns(admin)).map((c) => c.code)).toEqual(['znajomi']);
  });

  it('podejście startuje tylko w aktywnej kampanii, z poprawnymi odpowiedziami wstępnymi', async () => {
    await expect(startRun('brak', profile)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(startRun('znajomi', { age: 'sto lat', experience: 'nigdy' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await setCampaignActive(admin, 'znajomi', false);
    await expect(startRun('znajomi', profile)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('kolejność metod zmienia się naprzemiennie', async () => {
    const a = await getRunView((await startRun('znajomi', profile)).id);
    const b = await getRunView((await startRun('znajomi', profile)).id);
    expect(a.manualFirst).not.toBe(b.manualFirst);
  });
});

describe('przebieg podejścia', () => {
  it('etapy: połączenie telefonu, dwie metody, ankieta, koniec', async () => {
    const { id } = await startRun('znajomi', profile);
    let view = await getRunView(id);
    expect(view.phase).toBe('connect');
    expect(view.phoneConnected).toBe(false);
    await phoneOpened(id, 'Telefon');
    await practice(id);
    view = await getRunView(id);
    expect(view.phoneConnected).toBe(true);
    const first = view.manualFirst ? 'manual' : 'app';
    expect(view.phase).toBe(`${first}-intro`);
    // Druga metoda nie może zacząć się przed pierwszą.
    await expect(beginMethod(id, first === 'manual' ? 'app' : 'manual')).rejects.toMatchObject({ code: 'CONFLICT' });
    await beginMethod(id, first);
    expect((await getRunView(id)).phase).toBe(first);
  });

  it('widok nie zdradza klucza różnic w trakcie spisu', async () => {
    const { id } = await startRun('znajomi', profile);
    const view = await getRunView(id);
    expect(JSON.stringify(view)).not.toContain('missing');
    expect(view.summary).toBeNull();
  });

  it('skan: próba, potem pomieszczenie i sprzęt; poza etapem skanowania odmowa', async () => {
    const { id } = await startRun('znajomi', profile);
    const data = buildDataset(id);
    expect((await scanInRun(id, data.practice[0].number, false)).result).toBe('MATCH');
    expect((await scanInRun(id, data.practice[0].number, false)).result).toBe('ALREADY_SCANNED');
    await practice(id);
    const view = await getRunView(id);
    if (view.manualFirst) {
      await expect(scanInRun(id, ROOM_CODE, false)).rejects.toMatchObject({ code: 'CONFLICT' });
      await beginMethod(id, 'manual');
      await finishManual(id, { missing: '', extra: '' });
    }
    await beginMethod(id, 'app');
    const item = data.app.stations.flat()[0].number;
    expect((await scanInRun(id, item, false)).result).toBe('NO_ROOM');
    expect((await scanInRun(id, ROOM_CODE, false)).result).toBe('ROOM');
    expect(['MATCH', 'SURPLUS']).toContain((await scanInRun(id, item, true)).result);
    expect((await scanInRun(id, item, false)).result).toBe('ALREADY_SCANNED');
    expect((await scanInRun(id, 'śmieci', false)).result).toBe('UNKNOWN_CODE');
    expect((await getRunView(id)).scanned).toBe(1);
  });

  it('zaznaczenia arkusza zapisują się i wracają w widoku; obcy numer jest odrzucany', async () => {
    const { id } = await startRun('znajomi', profile);
    await practice(id);
    if (!(await getRunView(id)).manualFirst) {
      await beginMethod(id, 'app');
      await finishApp(id);
    }
    await beginMethod(id, 'manual');
    await recordCheck(id, 'INW/1/03', true);
    await recordCheck(id, 'INW/1/04', true);
    await recordCheck(id, 'INW/1/04', false);
    expect((await getRunView(id)).checked).toEqual(['INW/1/03']);
    await expect(recordCheck(id, 'INW/2/03', true)).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('nieznane podejście i zbyt długie dane są odrzucane', async () => {
    await expect(getRunView('brak')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { id } = await startRun('znajomi', profile);
    await expect(scanInRun(id, 'x'.repeat(200), false)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(submitSurvey(id, survey)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('wyniki', () => {
  it('ukończone podejście: czasy, zero błędów, SUS 100, podsumowanie dla uczestnika', async () => {
    const id = await fullRun();
    await recordHidden(id);
    const view = await getRunView(id);
    expect(view.phase).toBe('done');
    expect(view.summary).toMatchObject({ manualErrors: 0, appErrors: 0, sus: 100 });

    const results = await getStudyResults(admin);
    expect(results.rows).toHaveLength(1);
    expect(results.rows[0]).toMatchObject({
      id, campaign: 'znajomi', age: '25–34', experience: 'nigdy', manualErrors: 0, appErrors: 0, sus: 100,
      manualEntries: 0, excluded: false, comment: 'Bez uwag',
      preferred: 'spis aplikacją', preferredLarge: 'spis aplikacją', easeManual: 2, easeApp: 5,
    });
    expect(results.summary.preferred).toEqual({ 'spis ręczny': 0, 'spis aplikacją': 1, 'bez różnicy': 0 });
    expect(results.summary.easeApp).toBe(5);
    expect(results.rows[0].manualSeconds).toBeGreaterThanOrEqual(0);
    expect(results.rows[0].manualLaps).toHaveLength(28);
    expect(results.rows[0].appLaps).toHaveLength(31);
    expect(results.summary.count).toBe(1);
    expect(results.summary.sus.mean).toBe(100);
    expect(results.unfinished).toBe(0);
  });

  it('błędy są liczone względem klucza', async () => {
    const { id } = await startRun('znajomi', profile);
    const data = buildDataset(id);
    await practice(id);
    const order = (await getRunView(id)).manualFirst ? ['manual', 'app'] : ['app', 'manual'];
    for (const method of order) {
      await beginMethod(id, method as 'manual' | 'app');
      if (method === 'manual') await finishManual(id, { missing: data.manual.missing[0], extra: '' });
      else {
        await scanInRun(id, ROOM_CODE, false);
        for (const item of data.app.stations.flat().slice(2)) await scanInRun(id, item.number, false);
        await finishApp(id);
      }
    }
    await expect(submitSurvey(id, { ...survey, preferred: 'obie' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(submitSurvey(id, { ...survey, easeApp: 7 })).rejects.toMatchObject({ code: 'VALIDATION' });
    await submitSurvey(id, survey);
    const row = (await getStudyResults(admin)).rows[0];
    expect(row.manualErrors).toBe(4); // jeden brak i trzy nadwyżki niewykryte
    expect(row.appErrors).toBe(2);
  });

  it('wykluczone podejście nie wchodzi do podsumowania; nieukończone jest liczone osobno', async () => {
    const id = await fullRun();
    await startRun('znajomi', profile);
    await setExcluded(admin, id, true);
    const results = await getStudyResults(admin);
    expect(results.summary.count).toBe(0);
    expect(results.rows[0].excluded).toBe(true);
    expect(results.unfinished).toBe(1);
    await deleteRun(admin, id);
    expect((await getStudyResults(admin)).rows).toHaveLength(0);
    expect(await prisma.studyEvent.count({ where: { runId: id } })).toBe(0);
  });

  it('po zakończeniu uczestnik widzi swoje miejsce wśród ukończonych, niewykluczonych podejść', async () => {
    const first = await fullRun();
    const second = await fullRun();
    const pending = await startRun('znajomi', profile);
    expect((await getRunView(pending.id)).ranking).toBeNull();

    const view = await getRunView(second);
    expect(view.ranking?.app.total).toBe(2);
    expect(view.ranking?.manual.total).toBe(2);
    expect([1, 2]).toContain(view.ranking?.app.place);
    expect(view.ranking?.app.top.filter((r) => r.own)).toHaveLength(1);
    // Ranking nie zawiera identyfikatorów innych podejść.
    expect(JSON.stringify(view.ranking)).not.toContain(first);

    await setExcluded(admin, first, true);
    expect((await getRunView(second)).ranking?.app).toMatchObject({ place: 1, total: 1 });
    // Wykluczony uczestnik nadal widzi siebie na tle pozostałych.
    expect((await getRunView(first)).ranking?.app.total).toBe(2);
  });

  it('wyniki widzi tylko Admin', async () => {
    await expect(getStudyResults(tech)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(setExcluded(tech, 'x', true)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(deleteRun(tech, 'x')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
