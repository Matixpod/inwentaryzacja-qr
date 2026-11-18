import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { logInOnAuth0 } from './login';

// Ten plik wpisuje hasło, więc nie zapisuje śladów ani zrzutów.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const stamp = Date.now().toString(36).toUpperCase();
const inventoryNumber = `E2E/RT/${stamp}`;
let code = '';

test.beforeAll(async () => {
  const category = await prisma.category.create({ data: { name: `Kategoria E2E RT ${stamp}`, mobility: 'MOBILE' } });
  const e = await prisma.equipment.create({
    data: {
      inventoryNumber, name: 'Laptop po logowaniu', categoryId: category.id, roomId: 'room_warehouse',
      qrCode: `T${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'C').slice(0, 7),
    },
  });
  code = e.qrCode;
});

test.afterAll(async () => {
  await prisma.equipment.deleteMany({ where: { inventoryNumber: { startsWith: 'E2E/RT/' } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E RT' } } });
  await prisma.$disconnect();
});

test('niezalogowany skanuje naklejkę, loguje się i wraca do zeskanowanego sprzętu', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/s/${code}`);
  await logInOnAuth0(page, 'technician');
  await expect(page).toHaveURL(/\/sprzet\//);
  await expect(page.getByRole('heading', { name: 'Laptop po logowaniu' })).toBeVisible();
  await context.close();
});
