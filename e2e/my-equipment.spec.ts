import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// „Mój sprzęt”: Użytkownik widzi wyłącznie własny sprzęt, potwierdza odbiór
// albo zgłasza niezgodność. Dane zakładane wprost w bazie deweloperskiej.
const stamp = Date.now().toString(36).toUpperCase();
const prefix = 'E2E/MS/';
const code = (letter: string) => `${letter}${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'C').slice(0, 7);
let laptopId = '';
let foreignId = '';

test.beforeAll(async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
  const tech = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_TECHNICIAN_EMAIL! } });
  const category = await prisma.category.create({ data: { name: `Kategoria E2E MS ${stamp}`, mobility: 'MOBILE' } });
  const make = (n: number, name: string, holderId: string | null) =>
    prisma.equipment.create({
      data: {
        inventoryNumber: `${prefix}${stamp}/${n}`, name, categoryId: category.id,
        roomId: holderId ? 'room_offsite' : 'room_warehouse',
        status: holderId ? 'ASSIGNED' : 'IN_STOCK', holderId, qrCode: code(String.fromCharCode(70 + n)),
      },
    });
  const laptop = await make(1, 'Laptop E2E MS', user.id);
  const phone = await make(2, 'Telefon E2E MS', user.id);
  const foreign = await make(3, 'Monitor E2E MS', null);
  laptopId = laptop.id;
  foreignId = foreign.id;
  for (const [i, e] of [laptop, phone].entries()) {
    await prisma.assignment.create({
      data: {
        equipmentId: e.id, userId: user.id, conditionOut: 'sprawny', offsite: true,
        protocolNumber: `E2E/MS/${stamp}/${i}`, issuedById: tech.id,
      },
    });
  }
});

test.afterAll(async () => {
  const equipment = { inventoryNumber: { startsWith: prefix } };
  await prisma.assignment.deleteMany({ where: { equipment } });
  await prisma.equipment.deleteMany({ where: equipment });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E MS' } } });
  await prisma.$disconnect();
});

test.describe.serial('mój sprzęt', () => {
  test.use({ storageState: authFile('user') });

  test('lista pokazuje własny sprzęt i zadania odbioru; cudzego nie ma', async ({ page }) => {
    await page.goto('/moj-sprzet');
    await expect(page.getByRole('heading', { name: 'Mój sprzęt' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Laptop E2E MS/ })).toContainText('Poza siedzibą');
    await expect(page.getByRole('link', { name: /Telefon E2E MS/ })).toContainText('Czeka na potwierdzenie odbioru');
    await expect(page.getByText('Monitor E2E MS')).toHaveCount(0);
    await expect(page.getByRole('region', { name: /Potwierdź odbiór/ })).toHaveCount(2);
  });

  test('potwierdzenie odbioru zamyka zadanie', async ({ page }) => {
    await page.goto('/moj-sprzet');
    const task = page.getByRole('region', { name: 'Potwierdź odbiór: Laptop E2E MS' });
    await task.getByRole('button', { name: 'Potwierdzam odbiór' }).click();
    await expect(task).toHaveCount(0);

    await page.getByRole('link', { name: /Laptop E2E MS/ }).click();
    await expect(page).toHaveURL(new RegExp(`/moj-sprzet/${laptopId}$`));
    await expect(page.getByText('Potwierdzone', { exact: true })).toBeVisible();
    await expect(page.getByText('Wydany', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Zgłoś awarię' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Zgłoś zaginięcie' })).toBeVisible();
  });

  test('niezgodność wymaga opisu i trafia na kartę', async ({ page }) => {
    await page.goto('/moj-sprzet');
    const task = page.getByRole('region', { name: 'Potwierdź odbiór: Telefon E2E MS' });
    await task.getByRole('button', { name: 'Zgłaszam niezgodność' }).click();
    await task.getByLabel('Co się nie zgadza?').fill('brak ładowarki');
    await task.getByRole('button', { name: 'Wyślij zgłoszenie niezgodności' }).click();
    await expect(task).toHaveCount(0);

    await page.getByRole('link', { name: /Telefon E2E MS/ }).click();
    await expect(page.getByText('Zgłoszono niezgodność')).toBeVisible();
    await expect(page.getByText('brak ładowarki')).toBeVisible();
  });

  test('cudzy sprzęt pod adresem „Mój sprzęt” to brak strony', async ({ page }) => {
    const response = await page.goto(`/moj-sprzet/${foreignId}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Nie ma takiej strony' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Nawigacja główna' }).first()).toBeVisible();
    await expect(page.getByText('Monitor E2E MS')).toHaveCount(0);
  });

  test('telefon: dolny pasek ze skanerem zamiast paska górnego', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/moj-sprzet');
    const nav = page.getByRole('navigation', { name: 'Nawigacja główna' });
    await expect(nav).toHaveCount(1);
    await expect(nav.getByRole('link')).toHaveText(['Pulpit', 'Mój sprzęt', 'Skanuj', 'Zgłoszenia']);
    await expect(nav.getByRole('link', { name: 'Mój sprzęt' })).toHaveAttribute('aria-current', 'page');
    await nav.getByRole('link', { name: 'Skanuj' }).click();
    await expect(page).toHaveURL(/\/skanuj$/);
  });
});

test('Technik na telefonie: pozostałe pozycje pod „Więcej”', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('technician'), viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Nawigacja główna' });
  await expect(nav.getByRole('link')).toHaveText(['Pulpit', 'Sprzęt', 'Skanuj', 'Zgłoszenia']);
  await nav.getByRole('button', { name: 'Więcej' }).click();
  await nav.getByRole('link', { name: 'Mój sprzęt' }).click();
  await expect(page).toHaveURL(/\/moj-sprzet$/);
  await expect(page.getByRole('heading', { name: 'Mój sprzęt' })).toBeVisible();
  await context.close();
});
