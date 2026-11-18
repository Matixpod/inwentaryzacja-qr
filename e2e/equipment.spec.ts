import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Sprzętu nie da się usunąć z aplikacji (likwidacja to status), więc dane
// testowe sprzątamy bezpośrednio w bazie deweloperskiej.
const stamp = Date.now().toString(36).toUpperCase();
const category = `Kategoria E2E ${stamp}`;
const inventoryNumber = `E2E/${stamp}`;

test.beforeAll(async () => {
  await prisma.category.create({ data: { name: category, mobility: 'MOBILE' } });
});

test.afterAll(async () => {
  await prisma.equipment.deleteMany({ where: { inventoryNumber: { startsWith: 'E2E/' } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E' } } });
  await prisma.$disconnect();
});

test.describe.serial('sprzęt', () => {
  test('Admin dodaje sprzęt, widzi kartę, edytuje dane i znajduje go na liście', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('admin') });
    const page = await context.newPage();

    await page.goto('/sprzet');
    await page.getByRole('link', { name: 'Dodaj sprzęt' }).click();
    await page.getByLabel('Numer inwentarzowy').fill(inventoryNumber);
    await page.getByLabel('Numer seryjny (opcjonalnie)').fill(`SN-${stamp}`);
    await page.getByLabel('Nazwa / model').fill('Dell Latitude 7440');
    await page.getByLabel('Kategoria').selectOption({ label: category });
    await page.getByLabel('Data zakupu (opcjonalnie)').fill('2026-03-01');
    await page.getByLabel('Wartość w zł (opcjonalnie)').fill('4 800,50');
    await page.getByRole('button', { name: 'Dodaj sprzęt' }).click();

    // Karta sprzętu: status początkowy, Magazyn, kod QR, pierwszy wpis historii.
    await expect(page.getByRole('heading', { name: 'Dell Latitude 7440' })).toBeVisible();
    await expect(page.getByText(inventoryNumber)).toBeVisible();
    await expect(page.getByText('W magazynie')).toBeVisible();
    await expect(page.getByText('Magazyn', { exact: true })).toBeVisible();
    await expect(page.getByText(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}$/)).toBeVisible();
    await expect(page.getByText('01.03.2026')).toBeVisible();
    await expect(page.getByText(/4\s800,50\szł/)).toBeVisible();
    await expect(page.getByText('Utworzenie')).toBeVisible();

    // Duplikat numeru: komunikat w formularzu, bez utraty danych.
    await page.goto('/sprzet/nowy');
    await page.getByLabel('Numer inwentarzowy').fill(inventoryNumber);
    await page.getByLabel('Nazwa / model').fill('Duplikat');
    await page.getByLabel('Kategoria').selectOption({ label: category });
    await page.getByRole('button', { name: 'Dodaj sprzęt' }).click();
    await expect(page.locator('main').getByRole('alert')).toContainText('już istnieje');
    await expect(page.getByLabel('Nazwa / model')).toHaveValue('Duplikat');

    // Edycja danych zapisuje się w historii.
    await page.goto('/sprzet');
    await page.getByLabel('Szukaj').fill(stamp);
    await page.getByRole('button', { name: 'Filtruj' }).click();
    await page.getByRole('link', { name: inventoryNumber }).click();
    await page.getByRole('link', { name: 'Edytuj dane' }).click();
    await page.getByLabel('Nazwa / model').fill('Dell Latitude 7450');
    await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
    await expect(page.getByRole('heading', { name: 'Dell Latitude 7450' })).toBeVisible();
    await expect(page.getByText('Edycja danych')).toBeVisible();

    // Filtr statusu: sprzęt w magazynie nie jest „Wydany”.
    await page.goto(`/sprzet?q=${stamp}&status=ASSIGNED`);
    await expect(page.getByText('Żaden sprzęt nie pasuje do filtrów.')).toBeVisible();
    await context.close();
  });

  test('Technik widzi listę i kartę, ale nie dodaje sprzętu', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto(`/sprzet?q=${stamp}`);
    await expect(page.getByRole('link', { name: inventoryNumber })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Dodaj sprzęt' })).toHaveCount(0);
    await page.goto('/sprzet/nowy');
    await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
    await context.close();
  });

  test('Użytkownik nie ma dostępu do listy ani karty', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user') });
    const page = await context.newPage();
    await page.goto('/sprzet');
    await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
    const equipment = await prisma.equipment.findUniqueOrThrow({ where: { inventoryNumber } });
    await page.goto(`/sprzet/${equipment.id}`);
    await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
    await expect(page.getByText(inventoryNumber)).toHaveCount(0);
    await context.close();
  });
});
