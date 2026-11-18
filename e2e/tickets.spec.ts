import { expect, test, type Page } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Zgłoszenie awarii od początku do końca: Użytkownik zgłasza z „Mój sprzęt”,
// Technik przyjmuje, odbiera do naprawy i oddaje; status sprzętu idzie za etapem.
const stamp = Date.now().toString(36).toUpperCase();
const prefix = 'E2E/ZG/';
const inventoryNumber = `${prefix}${stamp}`;
let equipmentId = '';
let ticketUrl = '';

test.beforeAll(async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
  const tech = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_TECHNICIAN_EMAIL! } });
  const category = await prisma.category.create({ data: { name: `Kategoria E2E ZG ${stamp}`, mobility: 'MOBILE' } });
  const e = await prisma.equipment.create({
    data: {
      inventoryNumber, name: 'Laptop E2E ZG', categoryId: category.id, roomId: 'room_offsite',
      status: 'ASSIGNED', holderId: user.id,
      qrCode: `Z${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'D').slice(0, 7),
    },
  });
  equipmentId = e.id;
  await prisma.assignment.create({
    data: {
      equipmentId: e.id, userId: user.id, conditionOut: 'sprawny', offsite: true,
      protocolNumber: `E2E/ZG/${stamp}`, issuedById: tech.id, confirmation: 'CONFIRMED', confirmedAt: new Date(),
    },
  });
});

test.afterAll(async () => {
  const equipment = { inventoryNumber: { startsWith: prefix } };
  await prisma.ticket.deleteMany({ where: { equipment } });
  await prisma.assignment.deleteMany({ where: { equipment } });
  await prisma.equipment.deleteMany({ where: equipment });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E ZG' } } });
  await prisma.$disconnect();
});

const stage = (page: Page, text: string | RegExp) => page.getByText(text, { exact: true }).first();

test.describe.serial('zgłoszenie awarii', () => {
  test('Użytkownik zgłasza awarię własnego sprzętu', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user') });
    const page = await context.newPage();
    await page.goto(`/moj-sprzet/${equipmentId}`);
    await page.getByRole('link', { name: 'Zgłoś awarię' }).click();
    await expect(page.getByRole('heading', { name: 'Zgłoszenie awarii' })).toBeVisible();
    await expect(page.getByText(`Laptop E2E ZG · ${inventoryNumber}`)).toBeVisible();

    await page.getByLabel('Co się dzieje ze sprzętem?').fill('Nie włącza się po zamknięciu klapy.');
    await page.getByRole('button', { name: 'Wyślij zgłoszenie' }).click();
    await expect(page).toHaveURL(/\/zgloszenia\/(?!nowe)[^/]+$/);
    ticketUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('heading', { name: 'Awaria: Laptop E2E ZG' })).toBeVisible();
    await expect(stage(page, 'Nowe')).toBeVisible();
    await expect(page.getByText('Nie włącza się po zamknięciu klapy.')).toBeVisible();
    // Zgłaszający nie ma przycisków obsługi.
    await expect(page.getByRole('button', { name: 'Przyjmij zgłoszenie' })).toHaveCount(0);

    // Drugiego zgłoszenia na ten sam sprzęt nie da się założyć.
    await page.goto(`/moj-sprzet/${equipmentId}`);
    await expect(page.getByRole('link', { name: 'Zgłoś awarię' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Otwarte zgłoszenie' })).toBeVisible();
    await page.goto(`/zgloszenia/nowe?sprzet=${equipmentId}&typ=zaginiecie`);
    await expect(page.getByRole('heading', { name: 'Nie można założyć zgłoszenia' })).toBeVisible();

    await page.goto('/zgloszenia');
    await expect(page.getByRole('link', { name: /Laptop E2E ZG/ })).toContainText('Nowe');
    await context.close();
  });

  test('Technik przyjmuje, odbiera do naprawy i oddaje naprawiony sprzęt', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto('/zgloszenia?etap=nowe');
    await page.getByRole('link', { name: /Laptop E2E ZG/ }).click();
    await expect(page).toHaveURL(new RegExp(`${ticketUrl}$`));

    // Nowe: nie można jeszcze odebrać do naprawy ani zamknąć jako naprawione.
    await expect(page.getByRole('button', { name: 'Odbierz do naprawy' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Naprawiony' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Przyjmij zgłoszenie' }).click();
    await expect(stage(page, 'Przyjęte')).toBeVisible();
    await expect(page.getByText('Wydany', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Odbierz do naprawy' }).click();
    await expect(stage(page, 'W realizacji')).toBeVisible();
    await expect(page.getByText('W naprawie', { exact: true })).toBeVisible();

    // Karta sprzętu: Serwis IT, posiadacz bez zmian, zwykłe operacje niedostępne.
    await page.goto(`/sprzet/${equipmentId}`);
    await expect(page.getByText('Serwis IT').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Przenieś' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Zgłoś awarię' })).toHaveCount(0);
    await page.getByRole('link', { name: /^Z\/\d{4}\/\d{3,}$/ }).click();

    await page.getByRole('button', { name: 'Naprawiony' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('wróci do stanu sprzed naprawy');
    await dialog.getByRole('button', { name: 'Zamknij zgłoszenie' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(stage(page, 'Zamknięte: naprawiony')).toBeVisible();
    await expect(page.getByText('Wydany', { exact: true })).toBeVisible();
    const history = page.locator('section', { hasText: 'Przebieg' }).getByRole('listitem');
    await expect(history).toHaveText([/zamknięte/, /w realizacji/, /przyjęte/, /utworzone/]);

    await page.goto('/zgloszenia?etap=zamkniete');
    await expect(page.getByRole('link', { name: /Laptop E2E ZG/ })).toContainText('Zamknięte: naprawiony');
    await context.close();
  });

  test('Użytkownik widzi wynik i znów może zgłaszać; cudze zgłoszenie to brak strony', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user') });
    const page = await context.newPage();
    await page.goto(ticketUrl);
    await expect(stage(page, 'Zamknięte: naprawiony')).toBeVisible();
    await page.goto(`/moj-sprzet/${equipmentId}`);
    await expect(page.getByText('Poza siedzibą')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Zgłoś zaginięcie' })).toBeVisible();

    const response = await page.goto('/zgloszenia/nie-ma-takiego');
    expect(response?.status()).toBe(404);
    await context.close();
  });
});
