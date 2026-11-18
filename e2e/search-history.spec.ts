import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Wyszukiwarka globalna i przegląd rejestru zdarzeń.
const stamp = Date.now().toString(36).toUpperCase();
const prefix = 'E2E/SZ/';
const name = `Żółta Ładowarka ${stamp}`;
let equipmentId = '';

test.beforeAll(async () => {
  const category = await prisma.category.create({ data: { name: `Kategoria E2E SZ ${stamp}`, mobility: 'MOBILE' } });
  const e = await prisma.equipment.create({
    data: {
      inventoryNumber: `${prefix}${stamp}`, name, categoryId: category.id, roomId: 'room_warehouse',
      qrCode: `S${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'G').slice(0, 7),
    },
  });
  equipmentId = e.id;
});

test.afterAll(async () => {
  await prisma.equipment.deleteMany({ where: { inventoryNumber: { startsWith: prefix } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E SZ' } } });
  await prisma.$disconnect();
});

test('Technik: wyszukiwarka znajduje sprzęt mimo małych liter i polskich znaków', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('technician') });
  const page = await context.newPage();
  await page.goto('/szukaj');
  await page.getByRole('searchbox').fill(`żółta ładowarka ${stamp.toLowerCase()}`);
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page).toHaveURL(/\/szukaj\?q=/);
  const hits = page.getByRole('region', { name: 'Sprzęt' });
  await expect(hits.getByRole('link', { name: new RegExp(name) })).toContainText(`${prefix}${stamp} · W magazynie`);

  // Pomieszczenie systemowe też jest w wynikach.
  await page.getByRole('searchbox').fill('magazyn');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('region', { name: 'Pomieszczenia' }).getByRole('link', { name: /Magazyn/ })).toBeVisible();

  await page.getByRole('searchbox').fill('zzzqqqxxx');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('status')).toContainText('Nic nie znaleziono');

  // Rejestr zdarzeń jest tylko dla Admina.
  await page.goto('/historia');
  await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
  await context.close();
});

test('Admin: przenosi sprzęt i widzi wpis w historii z opisem zmiany; filtr rodzaju działa', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('admin') });
  const page = await context.newPage();
  await page.goto(`/sprzet/${equipmentId}`);
  await page.getByRole('button', { name: 'Przenieś' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Pomieszczenie').selectOption({ label: 'Serwis IT' });
  await dialog.getByRole('button', { name: 'Przenieś' }).click();
  await expect(dialog).toHaveCount(0);
  // Oś czasu na karcie opisuje zmianę słowami.
  await expect(page.getByText('pomieszczenie: Magazyn → Serwis IT')).toBeVisible();

  await page.goto(`/historia?sprzet=${equipmentId}`);
  await expect(page.getByText('Pokazuję wpisy jednego urządzenia.')).toBeVisible();
  const entries = page.getByRole('list').last().getByRole('listitem');
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText('Przeniesienie');
  await expect(entries.first()).toContainText(`${prefix}${stamp} · ${name}`);
  await expect(entries.first()).toContainText('pomieszczenie: Magazyn → Serwis IT');

  await page.goto(`/historia?sprzet=${equipmentId}&typ=ASSIGN`);
  await expect(page.getByText('Żaden wpis nie pasuje do filtrów.')).toBeVisible();
  await page.goto('/historia?od=2099-01-01');
  await expect(page.getByText('Żaden wpis nie pasuje do filtrów.')).toBeVisible();
  await context.close();
});

test('Użytkownik nie ma wyszukiwarki ani historii', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('user') });
  const page = await context.newPage();
  await page.goto('/szukaj?q=dell');
  await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
  await page.goto('/historia');
  await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
  await context.close();
});
