'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import * as dict from '@/server/services/dictionaries';

// Akcje serwerowe to cienka warstwa: sprawdzenie kształtu danych z przeglądarki
// i wywołanie serwisu. Uprawnienia i reguły sprawdza serwis.

type Values = Record<string, string>;

const nameSchema = z.object({ name: z.string() });
const roomSchema = z.object({ name: z.string(), buildingId: z.string().min(1) });
const categorySchema = z.object({ name: z.string(), mobility: z.enum(['MOBILE', 'STATIONARY']) });
const idSchema = z.string().min(1);

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
  return parsed.data;
}

async function done<T>(result: Result<T>): Promise<Result<null>> {
  if (!result.ok) return result;
  revalidatePath('/admin', 'layout');
  return { ok: true, data: null };
}

export async function createBuildingAction(v: Values) {
  return done(await runAction((a) => dict.createBuilding(a, parse(nameSchema, v))));
}
export async function updateBuildingAction(id: string, v: Values) {
  return done(await runAction((a) => dict.updateBuilding(a, parse(idSchema, id), parse(nameSchema, v))));
}
export async function deleteBuildingAction(id: string) {
  return done(await runAction((a) => dict.deleteBuilding(a, parse(idSchema, id))));
}

export async function createRoomAction(v: Values) {
  return done(await runAction((a) => dict.createRoom(a, parse(roomSchema, v))));
}
export async function updateRoomAction(id: string, v: Values) {
  return done(await runAction((a) => dict.updateRoom(a, parse(idSchema, id), parse(roomSchema, v))));
}
export async function deleteRoomAction(id: string) {
  return done(await runAction((a) => dict.deleteRoom(a, parse(idSchema, id))));
}

export async function createDepartmentAction(v: Values) {
  return done(await runAction((a) => dict.createDepartment(a, parse(nameSchema, v))));
}
export async function updateDepartmentAction(id: string, v: Values) {
  return done(await runAction((a) => dict.updateDepartment(a, parse(idSchema, id), parse(nameSchema, v))));
}
export async function deleteDepartmentAction(id: string) {
  return done(await runAction((a) => dict.deleteDepartment(a, parse(idSchema, id))));
}

export async function createCategoryAction(v: Values) {
  return done(await runAction((a) => dict.createCategory(a, parse(categorySchema, v))));
}
export async function updateCategoryAction(id: string, v: Values) {
  return done(await runAction((a) => dict.updateCategory(a, parse(idSchema, id), parse(categorySchema, v))));
}
export async function deleteCategoryAction(id: string) {
  return done(await runAction((a) => dict.deleteCategory(a, parse(idSchema, id))));
}
