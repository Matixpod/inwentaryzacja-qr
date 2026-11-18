import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Dokumenty PDF: naklejki tylko dla obsługi, protokół dla obsługi i odbiorcy.
const stamp = Date.now().toString(36).toUpperCase();
const prefix = 'E2E/PDF/';
let equipmentId = '';
let assignmentId = '';

test.beforeAll(async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
  const tech = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_TECHNICIAN_EMAIL! } });
  const category = await prisma.category.create({ data: { name: `Kategoria E2E PDF ${stamp}`, mobility: 'MOBILE' } });
  const e = await prisma.equipment.create({
    data: {
      inventoryNumber: `${prefix}${stamp}`, name: 'Laptop E2E PDF', categoryId: category.id, roomId: 'room_offsite',
      status: 'ASSIGNED', holderId: user.id,
      qrCode: `Q${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'F').slice(0, 7),
    },
  });
  equipmentId = e.id;
  const a = await prisma.assignment.create({
    data: {
      equipmentId: e.id, userId: user.id, conditionOut: 'sprawny', offsite: true,
      protocolNumber: `E2E/PDF/${stamp}`, issuedById: tech.id, confirmation: 'CONFIRMED', confirmedAt: new Date(),
    },
  });
  assignmentId = a.id;
});

test.afterAll(async () => {
  const equipment = { inventoryNumber: { startsWith: prefix } };
  await prisma.assignment.deleteMany({ where: { equipment } });
  await prisma.equipment.deleteMany({ where: equipment });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E PDF' } } });
  await prisma.$disconnect();
});

test('Technik: naklejka z karty sprzętu i protokół to pliki PDF', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('technician') });
  const page = await context.newPage();
  await page.goto(`/sprzet/${equipmentId}`);
  await expect(page.getByRole('link', { name: 'Drukuj naklejkę' })).toHaveAttribute('href', `/api/pdf/labels?equipment=${equipmentId}`);

  const labels = await page.request.get(`/api/pdf/labels?equipment=${equipmentId}&rooms=room_warehouse`);
  expect(labels.status()).toBe(200);
  expect(labels.headers()['content-type']).toBe('application/pdf');
  expect(labels.headers()['cache-control']).toContain('no-store');
  expect((await labels.body()).subarray(0, 5).toString()).toBe('%PDF-');

  const protocol = await page.request.get(`/api/pdf/protocol/${assignmentId}`);
  expect(protocol.status()).toBe(200);
  expect(protocol.headers()['content-disposition']).toContain('protokol-E2E-PDF-');
  // Zwrotu jeszcze nie było: protokół zwrotu nie istnieje.
  expect((await page.request.get(`/api/pdf/protocol/${assignmentId}?kind=IN`)).status()).toBe(404);
  expect((await page.request.get('/api/pdf/labels')).status()).toBe(400);
  await context.close();
});

test('Użytkownik: własny protokół tak, naklejki i cudze dokumenty nie', async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile('user') });
  const page = await context.newPage();
  await page.goto(`/moj-sprzet/${equipmentId}`);
  await expect(page.getByRole('link', { name: `E2E/PDF/${stamp}` })).toHaveAttribute('href', `/api/pdf/protocol/${assignmentId}`);
  expect((await page.request.get(`/api/pdf/protocol/${assignmentId}`)).status()).toBe(200);
  expect((await page.request.get(`/api/pdf/labels?equipment=${equipmentId}`)).status()).toBe(403);
  expect((await page.request.get('/api/pdf/protocol/nie-ma')).status()).toBe(404);
  await context.close();
});

test('niezalogowany nie pobiera dokumentów', async ({ browser }) => {
  const context = await browser.newContext();
  const response = await context.request.get(`/api/pdf/protocol/${assignmentId}`, { maxRedirects: 0 });
  expect([401, 302, 307]).toContain(response.status());
  expect(response.headers()['content-type'] ?? '').not.toContain('application/pdf');
  await context.close();
});

test('zestawienia CSV: obsługa pobiera, Użytkownik nie', async ({ browser }) => {
  const staff = await browser.newContext({ storageState: authFile('technician') });
  const byPerson = await staff.request.get('/api/csv/by-person');
  expect(byPerson.status()).toBe(200);
  expect(byPerson.headers()['content-type']).toContain('text/csv');
  const body = await byPerson.body();
  // BOM i polski nagłówek: plik otwiera się poprawnie w Excelu.
  expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = body.toString('utf8');
  expect(text).toContain('Posiadacz;Dział;Nr inwentarzowy');
  expect(text).toContain(`E2E/PDF/${stamp}`);
  expect((await staff.request.get(`/api/csv/history-${equipmentId}`)).status()).toBe(200);
  expect((await staff.request.get('/api/csv/nie-ma-takiego')).status()).toBe(404);
  expect((await staff.request.get('/api/pdf/sessions/nie-ma/sheet')).status()).toBe(404);
  await staff.close();

  const user = await browser.newContext({ storageState: authFile('user') });
  expect((await user.request.get('/api/csv/by-department')).status()).toBe(403);
  expect((await user.request.get(`/api/csv/history-${equipmentId}`)).status()).toBe(403);
  await user.close();
});
