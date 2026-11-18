import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Scenariusz z planu (zadanie 24): Technik skanuje laptop z magazynu i przypisuje go
// Użytkownikowi; Użytkownik potwierdza odbiór; Technik widzi potwierdzenie na karcie.
const stamp = Date.now().toString(36).toUpperCase();
const inventoryNumber = `E2E/AC/${stamp}`;
let userId = '';

test.beforeAll(async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
  userId = user.id;
  const category = await prisma.category.create({ data: { name: `Kategoria E2E AC ${stamp}`, mobility: 'MOBILE' } });
  await prisma.equipment.create({
    data: {
      inventoryNumber, name: 'Laptop E2E AC', categoryId: category.id, roomId: 'room_warehouse',
      qrCode: `C${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'H').slice(0, 7),
    },
  });
});

test.afterAll(async () => {
  const equipment = { inventoryNumber: { startsWith: 'E2E/AC/' } };
  await prisma.assignment.deleteMany({ where: { equipment } });
  await prisma.equipment.deleteMany({ where: equipment });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E AC' } } });
  await prisma.$disconnect();
});

test('przypisanie przez Technika i potwierdzenie odbioru przez Użytkownika', async ({ browser }) => {
  const tech = await browser.newContext({ storageState: authFile('technician') });
  const page = await tech.newPage();
  await page.goto('/skanuj');
  await page.getByLabel('Numer inwentarzowy lub kod z naklejki').fill(inventoryNumber);
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('heading', { name: 'Laptop E2E AC' })).toBeVisible();
  const cardUrl = page.url();

  await page.getByRole('button', { name: 'Przypisz' }).click();
  const dialog = page.getByRole('dialog');
  // Osoba wybierana po identyfikatorze: konta testowe mogą mieć to samo imię i nazwisko.
  await dialog.getByLabel('Osoba').selectOption(userId);
  await dialog.getByLabel('Wydany do pracy poza siedzibą').check();
  await dialog.getByLabel('Stan przy wydaniu').fill('sprawny, z zasilaczem');
  await dialog.getByRole('button', { name: 'Przypisz' }).click();
  await expect(page.getByText(/Protokół P\/\d{4}\/\d{3,}/).first()).toBeVisible();
  await expect(page.getByText('Oczekuje na potwierdzenie')).toBeVisible();

  const user = await browser.newContext({ storageState: authFile('user') });
  const mine = await user.newPage();
  await mine.goto('/moj-sprzet');
  const task = mine.getByRole('region', { name: 'Potwierdź odbiór: Laptop E2E AC' });
  await task.getByRole('button', { name: 'Potwierdzam odbiór' }).click();
  await expect(task).toHaveCount(0);
  await mine.getByRole('link', { name: /Laptop E2E AC/ }).click();
  await expect(mine.getByText('Potwierdzone', { exact: true })).toBeVisible();
  // Protokół jest dostępny dla odbiorcy; numer seryjny i kod QR nie są pokazywane.
  await expect(mine.getByRole('link', { name: /^P\/\d{4}\/\d{3,}$/ })).toBeVisible();
  await expect(mine.getByText('Numer seryjny')).toHaveCount(0);
  await user.close();

  await page.goto(cardUrl);
  await expect(page.getByText('Potwierdzenie odbioru')).toBeVisible(); // wpis w historii
  await expect(page.getByText(/· Potwierdzone/)).toBeVisible();
  await tech.close();
});
