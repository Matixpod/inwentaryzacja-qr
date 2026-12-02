'use server';

import { revalidatePath } from 'next/cache';
import { runAction, type Result } from '@/server/actions';
import { createCampaign, deleteRun, setCampaignActive, setExcluded } from '@/server/services/open-study';
import { createStudy } from '@/server/services/study';

export async function createStudyAction(code: string): Promise<Result<{ id: string }>> {
  const result = await runAction(async (actor) => {
    const session = await createStudy(actor, code);
    return { id: session.id };
  });
  if (result.ok) {
    revalidatePath('/badanie');
    revalidatePath('/inwentaryzacja', 'layout');
  }
  return result;
}

// --------------------------------------------- otwarte badanie: kampanie i wyniki (Admin)

export async function createCampaignAction(code: string, label: string): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    await createCampaign(actor, { code, label });
    return null;
  });
  if (result.ok) revalidatePath('/badanie/wyniki');
  return result;
}

export async function setCampaignActiveAction(code: string, active: boolean): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    await setCampaignActive(actor, code, active === true);
    return null;
  });
  if (result.ok) revalidatePath('/badanie/wyniki');
  return result;
}

export async function setExcludedAction(runId: string, excluded: boolean): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    await setExcluded(actor, runId, excluded === true);
    return null;
  });
  if (result.ok) revalidatePath('/badanie/wyniki');
  return result;
}

export async function deleteRunAction(runId: string): Promise<Result<null>> {
  const result = await runAction(async (actor) => {
    await deleteRun(actor, runId);
    return null;
  });
  if (result.ok) revalidatePath('/badanie/wyniki');
  return result;
}
