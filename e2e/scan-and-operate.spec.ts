import { expect, test, type Page } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Koniec Etapu 1: Technik skanuje sprzęt (tu: wpisuje numer zamiast kamery),
// przypisuje go osobie, przenosi i przyjmuje zwrot; każda zmiana jest w historii.
const stamp = Date.now().toString(36).toUpperCase();
const inventoryNumber = `E2E/OP/${stamp}`;
const building = `Budynek E2E OP ${stamp}`;
let equipmentCode = '';
let roomCode = '';
let userName = '';

test.beforeAll(async () => {
  const category = await prisma.category.create({ data: { name: `Kategoria E2E OP ${stamp}`, mobility: 'MOBILE' } });
  const b = await prisma.building.create({ data: { name: building } });
  const room = await prisma.room.create({ data: { name: '2.14', buildingId: b.id, qrCode: `R${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'A').slice(0, 7) } });
  roomCode = room.qrCode;
  const e = await prisma.equipment.create({
    data: {
      inventoryNumber, name: 'Laptop E2E', categoryId: category.id, roomId: 'room_warehouse',
      qrCode: `E${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'B').slice(0, 7),
    },
  });
  equipmentCode = e.qrCode;
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
  userName = `${user.lastName} ${user.firstName}`;
});

test.afterAll(async () => {
  const where = { equipment: { inventoryNumber: { startsWith: 'E2E/OP/' } } };
  await prisma.assignment.deleteMany({ where });
  await prisma.equipment.deleteMany({ where: { inventoryNumber: { startsWith: 'E2E/OP/' } } });
  await prisma.room.deleteMany({ where: { building: { name: { startsWith: 'Budynek E2E OP' } } } });
  await prisma.building.deleteMany({ where: { name: { startsWith: 'Budynek E2E OP' } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E OP' } } });
  await prisma.$disconnect();
});

const dialog = (page: Page) => page.getByRole('dialog');

test.describe.serial('skan i operacje', () => {
  test('Technik: skan → przypisanie → przeniesienie → zwrot', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();

    // Bez kamery (przeglądarka testowa) ręczne wpisanie jest nadal dostępne.
    await page.goto('/skanuj');
    await page.getByLabel('Numer inwentarzowy lub kod z naklejki').fill(inventoryNumber.toLowerCase());
    await page.getByRole('button', { name: 'Szukaj' }).click();
    await expect(page.getByRole('heading', { name: 'Laptop E2E' })).toBeVisible();
    await expect(page.getByRole('img', { name: `Kod QR sprzętu ${inventoryNumber}` })).toBeVisible();

    // W magazynie: dostępne przypisanie, niedostępny zwrot ani likwidacja.
    await expect(page.getByRole('button', { name: 'Zwrot' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Zlikwiduj' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Przypisz' }).click();
    await dialog(page).getByLabel('Osoba').selectOption({ label: userName });
    await dialog(page).getByLabel('Pomieszczenie').selectOption({ label: `${building} / 2.14` });
    await dialog(page).getByLabel('Stan przy wydaniu').fill('sprawny, z zasilaczem');
    await dialog(page).getByRole('button', { name: 'Przypisz' }).click();
    await expect(page.getByText(/Protokół P\/\d{4}\/\d{3,}/).first()).toBeVisible();
    await expect(page.getByText('Wydany', { exact: true })).toBeVisible();
    // Pomieszczenie jest w danych karty i w opisie zmiany na osi czasu.
    await expect(page.getByText(`${building} / 2.14`).first()).toBeVisible();
    await expect(page.getByText('Oczekuje na potwierdzenie')).toBeVisible();

    // Wydany: przeniesienie do Magazynu.
    await page.getByRole('button', { name: 'Przenieś' }).click();
    await dialog(page).getByLabel('Pomieszczenie').selectOption({ label: 'Magazyn' });
    await dialog(page).getByRole('button', { name: 'Przenieś' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('Przeniesienie')).toBeVisible();

    // Zwrot bez opisu stanu nie przejdzie (pole wymagane); z opisem wraca do magazynu.
    await page.getByRole('button', { name: 'Zwrot' }).click();
    await dialog(page).getByLabel('Stan przy zwrocie').fill('sprawny');
    await dialog(page).getByRole('button', { name: 'Przyjmij zwrot' }).click();
    await expect(page.getByText('W magazynie', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Przypisz' })).toBeVisible();

    // Oś czasu: trzy operacje, najnowsza na górze.
    const history = page.locator('section', { hasText: 'Rejestr zdarzeń' }).getByRole('listitem');
    await expect(history).toHaveText([/Zwrot/, /Przeniesienie/, /Przypisanie/]);
    await context.close();
  });

  test('Technik: adres z naklejki otwiera kartę sprzętu i widok pomieszczenia', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto(`/s/${equipmentCode.toLowerCase()}`);
    await expect(page).toHaveURL(/\/sprzet\//);
    await expect(page.getByRole('heading', { name: 'Laptop E2E' })).toBeVisible();

    await page.goto(`/s/${roomCode}`);
    await expect(page).toHaveURL(/\/pomieszczenia\//);
    await expect(page.getByRole('heading', { name: `${building} / 2.14` })).toBeVisible();
    await expect(page.getByText('W tym pomieszczeniu nie ma sprzętu.')).toBeVisible();
    await context.close();
  });

  test('śmieci ze skanera dają „Nieznany kod”, bez błędu', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto('/skanuj');
    for (const text of ['WIFI:S:Biuro;T:WPA;P:haslo;;', 'https://inna-strona.pl/produkt/123']) {
      await page.getByLabel('Numer inwentarzowy lub kod z naklejki').fill(text);
      await page.getByRole('button', { name: 'Szukaj' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Nieznany kod' })).toBeVisible();
      await expect(page).toHaveURL(/\/skanuj$/);
    }
    await page.goto('/s/ZZZZZZZ');
    await expect(page.getByRole('heading', { name: 'Nieznany kod' })).toBeVisible();
    await context.close();
  });

  test('Użytkownik: cudzy sprzęt pokazuje tylko nazwę i numer; pomieszczenie jest nieznane', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user') });
    const page = await context.newPage();
    await page.goto(`/s/${equipmentCode}`);
    await expect(page.getByRole('heading', { name: 'Ten sprzęt nie jest przypisany do Ciebie' })).toBeVisible();
    await expect(page.getByText(`Laptop E2E · ${inventoryNumber}`)).toBeVisible();
    await expect(page.getByText('Magazyn')).toHaveCount(0);

    await page.goto(`/s/${roomCode}`);
    await expect(page.getByRole('heading', { name: 'Nieznany kod' })).toBeVisible();
    await context.close();
  });

  test('niezalogowany: po zeskanowaniu trafia do logowania tenanta', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`/s/${equipmentCode}`);
    await page.waitForURL((url) => url.hostname === process.env.AUTH0_DOMAIN);
    await context.close();
  });
});
