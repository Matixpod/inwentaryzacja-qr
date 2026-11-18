'use server';

import { revalidatePath } from 'next/cache';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import { MAX_FILE_BYTES } from '@/server/import/parse';
import { commitImport, previewImport } from '@/server/services/import';

export type ImportPreviewView = {
  validCount: number;
  /** Pierwsze poprawne wiersze, żeby było widać, że kolumny zostały rozpoznane. */
  sample: { line: number; inventoryNumber: string; name: string }[];
  errors: { line: number; messages: string[] }[];
};

const SAMPLE = 10;
const MAX_ERRORS_SHOWN = 200;

async function readFile(formData: FormData): Promise<{ buf: Buffer; name: string }> {
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) throw new DomainError('VALIDATION', 'Wybierz plik .csv albo .xlsx');
  // Rozmiar sprawdzamy przed wczytaniem pliku do pamięci.
  if (file.size > MAX_FILE_BYTES) throw new DomainError('VALIDATION', 'Plik jest za duży (najwyżej 2 MB)');
  return { buf: Buffer.from(await file.arrayBuffer()), name: file.name };
}

export async function previewImportAction(formData: FormData): Promise<Result<ImportPreviewView>> {
  return runAction(async (actor) => {
    const { buf, name } = await readFile(formData);
    const preview = await previewImport(actor, buf, name);
    return {
      validCount: preview.valid.length,
      sample: preview.valid.slice(0, SAMPLE).map((row) => ({
        line: row.line, inventoryNumber: row.data.inventoryNumber, name: row.data.name,
      })),
      errors: preview.errors.slice(0, MAX_ERRORS_SHOWN),
    };
  });
}

export async function commitImportAction(formData: FormData): Promise<Result<{ importNumber: number; count: number }>> {
  const result = await runAction(async (actor) => {
    const { buf, name } = await readFile(formData);
    return commitImport(actor, buf, name);
  });
  if (result.ok) {
    revalidatePath('/sprzet', 'layout');
    revalidatePath('/');
  }
  return result;
}
