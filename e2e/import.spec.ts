import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Import sprzętu: podgląd z błędami, potem zapis wszystkiego albo niczego.
const stamp = Date.now().toString(36).toUpperCase();
const category = `Kategoria E2E IMP ${stamp}`;
const number = (n: number) => `E2E/IMP/${stamp}/${n}`;
const HEADER = 'numer_inwentarzowy;numer_seryjny;nazwa;kategoria;data_zakupu;wartosc;budynek;pomieszczenie';
const csv = (...lines: string[]) => Buffer.from(`﻿${HEADER}\r\n${lines.join('\r\n')}\r\n`, 'utf8');
const upload = { name: 'sprzet.csv', mimeType: 'text/csv' };

test.beforeAll(async () => {
  await prisma.category.create({ data: { name: category, mobility: 'STATIONARY' } });
});

test.afterAll(async () => {
  const where = { inventoryNumber: { startsWith: 'E2E/IMP/' } };
  const imports = await prisma.equipment.findMany({ where, select: { importId: true }, distinct: ['importId'] });
  await prisma.equipment.deleteMany({ where });
  await prisma.import.deleteMany({ where: { id: { in: imports.flatMap((i) => (i.importId ? [i.importId] : [])) } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E IMP' } } });
  await prisma.$disconnect();
});

test('Admin: plik z błędem nie da się zaimportować; poprawiony trafia do ewidencji', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('admin') });
  const page = await context.newPage();
  await page.goto('/admin/import');
  await expect(page.getByRole('link', { name: 'Pobierz szablon (CSV)' })).toHaveAttribute('href', '/szablon-importu.csv');

  const file = page.getByLabel(/Plik z listą sprzętu/);
  await file.setInputFiles({
    ...upload,
    buffer: csv(
      `${number(1)};;Monitor Żółty 27;${category};05.11.2026;1 200,50;;`,
      `${number(1)};;Monitor zdublowany;${category};;;;`,
      `${number(3)};;Tablet;Nie ma takiej kategorii;31.02.2026;;;`,
    ),
  });
  await expect(page.getByText('Poprawne wiersze: 0 · wiersze z błędami: 3')).toBeVisible();
  await expect(page.getByText('Linia 2: Numer inwentarzowy powtarza się w pliku (linia 3)')).toBeVisible();
  await expect(page.getByText(/Linia 4: Nie ma kategorii „Nie ma takiej kategorii”; Data zakupu/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Importuj/ })).toHaveCount(0);

  await file.setInputFiles({
    ...upload,
    buffer: csv(
      `${number(1)};;Monitor Żółty 27;${category};05.11.2026;1 200,50;;`,
      `${number(2)};SN-${stamp};Monitor drugi;${category};;;;Magazyn`,
    ),
  });
  await expect(page.getByText('Poprawne wiersze: 2 · wiersze z błędami: 0')).toBeVisible();
  await page.getByRole('button', { name: 'Importuj 2 szt.' }).click();
  await expect(page.getByText(/Import nr \d+ zakończony: dodano 2 szt\./)).toBeVisible();

  // Sprzęt jest w ewidencji: w magazynie, z historią „Utworzenie (import)” i kodem QR.
  await page.goto(`/sprzet?q=${encodeURIComponent(number(1))}`);
  await page.getByRole('link', { name: number(1) }).first().click();
  await expect(page.getByRole('heading', { name: 'Monitor Żółty 27' })).toBeVisible();
  await expect(page.getByText('W magazynie', { exact: true })).toBeVisible();
  await expect(page.getByText('Utworzenie (import)')).toBeVisible();
  await expect(page.getByRole('img', { name: `Kod QR sprzętu ${number(1)}` })).toBeVisible();

  // Ten sam plik drugi raz: numery są już w ewidencji.
  await page.goto('/admin/import');
  await page.getByLabel(/Plik z listą sprzętu/).setInputFiles({
    ...upload, buffer: csv(`${number(1)};;Monitor Żółty 27;${category};;;;`),
  });
  await expect(page.getByText('Linia 2: Numer inwentarzowy jest już w ewidencji')).toBeVisible();
  await context.close();
});

test('Technik nie ma dostępu do importu', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('technician') });
  const page = await context.newPage();
  await page.goto('/admin/import');
  await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
  await expect(page.getByLabel(/Plik z listą sprzętu/)).toHaveCount(0);
  await context.close();
});
