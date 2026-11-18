import { expect, test } from '@playwright/test';
import { prisma } from '../server/db';
import { authFile } from './roles';

// Inwentaryzacja od założenia sesji do raportu różnic. Technik zakłada sesję
// dla dwóch pokoi, Użytkownik z zespołu skanuje na telefonie (numer wpisywany
// ręcznie, bo przeglądarka testowa nie ma kamery), Technik ogląda postęp.
const stamp = Date.now().toString(36).toUpperCase();
const building = `Budynek E2E INW ${stamp}`;
const sessionName = `Sesja E2E ${stamp}`;
const inv = (n: number) => `E2E/INW/${stamp}/${n}`;
const code = (letter: string) => `${letter}${stamp.slice(-6).replace(/[01ILO]/g, 'X')}`.padEnd(7, 'E').slice(0, 7);
let monitorId = '';
let techId = '';
let userId = '';
let sessionUrl = '';

test.beforeAll(async () => {
  const tech = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_TECHNICIAN_EMAIL! } });
  const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
  techId = tech.id;
  userId = user.id;
  const category = await prisma.category.create({ data: { name: `Kategoria E2E INW ${stamp}`, mobility: 'STATIONARY' } });
  const b = await prisma.building.create({ data: { name: building } });
  const roomA = await prisma.room.create({ data: { name: 'A', buildingId: b.id, qrCode: code('J') } });
  const roomB = await prisma.room.create({ data: { name: 'B', buildingId: b.id, qrCode: code('K') } });
  const make = (n: number, name: string, roomId: string, letter: string) =>
    prisma.equipment.create({
      data: { inventoryNumber: inv(n), name, categoryId: category.id, roomId, status: 'IN_USE', qrCode: code(letter) },
    });
  monitorId = (await make(1, 'Monitor E2E INW', roomA.id, 'M')).id;
  await make(2, 'Drukarka E2E INW', roomB.id, 'N');
  await make(3, 'Fotel E2E INW', roomB.id, 'P');
});

test.afterAll(async () => {
  const session = { name: { startsWith: 'Sesja E2E ' } };
  const equipment = { inventoryNumber: { startsWith: 'E2E/INW/' } };
  await prisma.resolution.deleteMany({ where: { session } });
  await prisma.scan.deleteMany({ where: { session } });
  await prisma.expectedItem.deleteMany({ where: { session } });
  await prisma.ticket.deleteMany({ where: { equipment } });
  await prisma.sessionMember.deleteMany({ where: { session } });
  await prisma.sessionRoom.deleteMany({ where: { session } });
  await prisma.inventorySession.deleteMany({ where: session });
  await prisma.equipment.deleteMany({ where: equipment });
  await prisma.room.deleteMany({ where: { building: { name: { startsWith: 'Budynek E2E INW' } } } });
  await prisma.building.deleteMany({ where: { name: { startsWith: 'Budynek E2E INW' } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E INW' } } });
  await prisma.$disconnect();
});

const manualLabel = 'Numer inwentarzowy lub kod z naklejki';

test.describe.serial('inwentaryzacja', () => {
  test('Technik zakłada sesję dla dwóch pokoi; sprzęt z listy jest zablokowany', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto('/inwentaryzacja/nowa');
    await page.getByLabel('Nazwa sesji').fill(sessionName);
    await page.getByLabel(`${building} / A`, { exact: true }).check();
    await page.getByLabel(`${building} / B`, { exact: true }).check();
    // Osoby wybierane po identyfikatorze: konta testowe mogą mieć to samo imię i nazwisko.
    await page.locator(`input[type=checkbox][value="${userId}"]`).check();
    await page.locator(`input[type=checkbox][value="${techId}"]`).check();
    await page.getByRole('button', { name: 'Rozpocznij inwentaryzację' }).click();

    await expect(page.getByRole('heading', { name: sessionName })).toBeVisible();
    sessionUrl = new URL(page.url()).pathname;
    await expect(page.getByRole('region', { name: 'Postęp ogólny' })).toContainText('0 / 3');
    await expect(page.getByText(`${building} / A, ${building} / B`)).toBeVisible();

    // Blokada ruchów: karta wyjaśnia przyczynę, operacje znikają, zgłoszenia zostają.
    await page.goto(`/sprzet/${monitorId}`);
    await expect(page.getByText(`Trwa inwentaryzacja „${sessionName}”`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Przenieś' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Zgłoś awarię' })).toBeVisible();

    // Drugiej sesji na ten sam pokój nie da się założyć.
    await page.goto('/inwentaryzacja/nowa');
    await page.getByLabel('Nazwa sesji').fill(`${sessionName} bis`);
    await page.getByLabel(`${building} / A`, { exact: true }).check();
    await page.locator(`input[type=checkbox][value="${techId}"]`).check();
    await page.getByRole('button', { name: 'Rozpocznij inwentaryzację' }).click();
    await expect(page.locator('form').getByRole('alert')).toContainText('nakłada się na otwartą sesję');
    await context.close();
  });

  test('członek zespołu skanuje na telefonie: wynik, checklista, cofnięcie', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user'), viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto('/inwentaryzacja');
    await page.getByRole('link', { name: new RegExp(sessionName) }).click();
    await expect(page).toHaveURL(/\/skanuj$/);

    const result = page.getByRole('status', { name: 'Wynik skanu' });
    const scan = async (text: string) => {
      await page.getByLabel(manualLabel).fill(text);
      await page.getByRole('button', { name: 'Szukaj' }).click();
    };
    const checklist = page.getByRole('region', { name: 'Lista oczekiwana' });

    // Bez wybranego pokoju skan nie jest zapisywany.
    await scan(inv(1));
    await expect(result).toContainText('Skan nie został zapisany');

    await page.getByLabel('Bieżące pomieszczenie').selectOption({ label: `${building} / A` });
    await expect(checklist).toContainText('0 / 1');
    await scan(inv(1));
    await expect(result).toContainText('Zgodny (fizycznie)');
    await expect(result).toContainText('Monitor E2E INW');
    await expect(checklist).toContainText('1 / 1');
    await expect(checklist.getByText('(zeskanowany)')).toHaveCount(1);

    await scan(inv(1));
    await expect(result).toContainText('Już zeskanowany');
    await expect(result).toContainText(/Zeskanowany już przez .+ o \d{2}:\d{2} w A/);

    // Drukarka z pokoju B znaleziona w A.
    await scan(inv(2));
    await expect(result).toContainText('W innym pomieszczeniu');
    await expect(result).toContainText('Zapisany w B, znaleziony w A');

    await scan('WIFI:S:Biuro;T:WPA;P:haslo;;');
    await expect(result).toContainText('Nieznany kod');

    // Omyłkowy skan można cofnąć.
    const own = page.getByRole('region', { name: 'Twoje ostatnie skany' });
    await own.getByRole('listitem').first().getByRole('button', { name: 'Cofnij' }).click();
    await expect(own.getByText('cofnięty')).toHaveCount(1);

    // Bieżący pokój przetrwa odświeżenie strony.
    await page.reload();
    await expect(page.getByLabel('Bieżące pomieszczenie')).toHaveValue(/.+/);
    await expect(checklist).toContainText('1 / 1');
    await context.close();
  });

  test('Technik widzi postęp i listę problemów', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto(sessionUrl);
    await expect(page.getByRole('region', { name: 'Postęp ogólny' })).toContainText('2 / 3');
    const problems = page.locator('section', { hasText: 'Do wyjaśnienia (1)' });
    await expect(problems).toContainText('Drukarka E2E INW');
    await expect(problems).toContainText('zapisany w B, znaleziony w A');
    await expect(page.locator('section', { hasText: 'Ostatnie skany' }).getByRole('listitem').first()).toContainText('Drukarka E2E INW');
    await context.close();
  });

  test('osoba spoza zespołu nie widzi sesji ani nie skanuje', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('admin') });
    const page = await context.newPage();
    // Admin widzi sesję, ale nie jest w zespole: skanowanie jest dla niego niedostępne.
    await page.goto(`${sessionUrl}/skanuj`);
    await expect(page.getByRole('heading', { name: 'Skanowanie niedostępne' })).toBeVisible();
    const response = await page.request.get(`/api/sessions/nie-ma/progress`);
    expect(response.status()).toBe(404);
    await context.close();
  });

  test('Technik zamyka sesję i rozstrzyga raport różnic', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto(sessionUrl);
    await page.getByRole('button', { name: 'Zamknij sesję' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Niezeskanowane pozycje obowiązkowe (1) zostaną zapisane jako braki');
    await dialog.getByRole('button', { name: 'Zamknij sesję' }).click();

    await expect(page).toHaveURL(/\/raport$/);
    await expect(page.getByRole('heading', { name: 'Raport różnic' })).toBeVisible();
    await expect(page.getByText('Do rozstrzygnięcia: 2')).toBeVisible();

    // Drukarka znaleziona w A: lokalizacja idzie za stanem faktycznym.
    const printer = page.getByRole('listitem').filter({ hasText: 'Drukarka E2E INW' });
    await expect(printer).toContainText('zapisany w B, znaleziony w A');
    await printer.getByRole('button', { name: 'Zaktualizuj lokalizację' }).click();
    await expect(printer).toContainText(/Zaktualizuj lokalizację · .+, \d{2}\.\d{2}\.\d{4}/);
    await expect(printer.getByRole('button')).toHaveCount(0);

    // Fotel nieznaleziony: zgłoszenie zaginięcia powiązane z sesją.
    const chair = page.getByRole('listitem').filter({ hasText: 'Fotel E2E INW' });
    await expect(chair).toContainText('Brak');
    await chair.getByRole('button', { name: 'Oznacz jako zagubiony' }).click();
    await expect(chair).toContainText('Oznacz jako zagubiony ·');
    await expect(page.getByText('Wszystkie pozycje rozstrzygnięte.')).toBeVisible();

    // Dokumenty zamkniętej sesji.
    const sheet = await page.request.get(`/api/pdf/sessions/${sessionUrl.split('/').pop()}/sheet`);
    expect(sheet.status()).toBe(200);
    expect((await sheet.body()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await page.request.get(`/api/pdf/sessions/${sessionUrl.split('/').pop()}/discrepancies`)).status()).toBe(200);
    const csv = await page.request.get(`/api/csv/session-${sessionUrl.split('/').pop()}`);
    expect(await csv.text()).toContain('Zgodny (fizycznie)');

    await page.goto('/zgloszenia?typ=zaginiecie');
    const ticket = page.getByRole('link', { name: /Fotel E2E INW/ });
    await expect(ticket).toContainText('Przyjęte');
    await ticket.click();
    await expect(page.getByText(`Brak w inwentaryzacji „${sessionName}”`)).toBeVisible();
    await expect(page.getByText('Zagubiony', { exact: true })).toBeVisible();

    // Blokada ruchów zniknęła razem z sesją.
    await page.goto(`/sprzet/${monitorId}`);
    await expect(page.getByText('Trwa inwentaryzacja')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Przenieś' })).toBeVisible();
    await context.close();
  });

  test('po zamknięciu zespół nie skanuje, ale widzi raport bez akcji', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user') });
    const page = await context.newPage();
    await page.goto(`${sessionUrl}/skanuj`);
    await expect(page.getByRole('heading', { name: 'Skanowanie niedostępne' })).toBeVisible();
    await page.goto(`${sessionUrl}/raport`);
    await expect(page.getByRole('heading', { name: 'Raport różnic' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zaktualizuj lokalizację' })).toHaveCount(0);
    await context.close();
  });
});

// Sesja działu: osoba z zewnątrz w zespole i potwierdzenie zdalne sprzętu poza siedzibą.
// Zaproszenia Auth0 nie wysyłamy z testów: formularz osoby z zewnątrz sprawdzamy do walidacji.
test.describe.serial('sesja działu i potwierdzenie zdalne', () => {
  const deptName = `Dział E2E ZD ${stamp}`;
  const sessionDept = `Sesja E2E ZD ${stamp}`;
  const serial = `SN-${stamp}-7KQ2`;
  let laptopId = '';
  let laptopCode = '';
  let sessionId = '';
  let previousDepartment: string | null = null;
  let userDbId = '';

  test.beforeAll(async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_USER_EMAIL! } });
    const tech = await prisma.user.findUniqueOrThrow({ where: { email: process.env.E2E_TECHNICIAN_EMAIL! } });
    userDbId = user.id;
    previousDepartment = user.departmentId;
    const department = await prisma.department.create({ data: { name: deptName } });
    await prisma.user.update({ where: { id: user.id }, data: { departmentId: department.id } });
    const category = await prisma.category.create({ data: { name: `Kategoria E2E ZD ${stamp}`, mobility: 'MOBILE' } });
    const laptop = await prisma.equipment.create({
      data: {
        inventoryNumber: `E2E/INW/${stamp}/ZD`, name: 'Laptop E2E zdalny', categoryId: category.id, serialNumber: serial,
        roomId: 'room_offsite', status: 'ASSIGNED', holderId: user.id, qrCode: code('R'),
      },
    });
    laptopId = laptop.id;
    laptopCode = laptop.qrCode;
    await prisma.assignment.create({
      data: {
        equipmentId: laptop.id, userId: user.id, conditionOut: 'ok', offsite: true,
        protocolNumber: `E2E/ZD/${stamp}`, issuedById: tech.id, confirmation: 'CONFIRMED', confirmedAt: new Date(),
      },
    });
    const session = await prisma.inventorySession.create({
      data: {
        name: sessionDept, scope: 'DEPARTMENT', departmentId: department.id, createdById: tech.id,
        members: { create: { userId: tech.id } },
        expected: { create: { equipmentId: laptop.id, expectedRoomId: 'room_offsite', holderId: user.id, optional: false } },
      },
    });
    sessionId = session.id;
  });

  test.afterAll(async () => {
    const session = { name: { startsWith: 'Sesja E2E ZD ' } };
    await prisma.scan.deleteMany({ where: { session } });
    await prisma.expectedItem.deleteMany({ where: { session } });
    await prisma.sessionMember.deleteMany({ where: { session } });
    await prisma.inventorySession.deleteMany({ where: session });
    await prisma.assignment.deleteMany({ where: { equipmentId: laptopId } });
    await prisma.equipment.deleteMany({ where: { id: laptopId } });
    await prisma.user.update({ where: { id: userDbId }, data: { departmentId: previousDepartment } });
    await prisma.department.deleteMany({ where: { name: { startsWith: 'Dział E2E ZD' } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: 'Kategoria E2E ZD' } } });
  });

  test('Technik nie widzi zgód; formularz osoby z zewnątrz pilnuje danych', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto(`/inwentaryzacja/${sessionId}`);
    await expect(page.getByRole('heading', { name: sessionDept })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Sprzęt poza siedzibą' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Dodaj osobę z zewnątrz' }).click();
    await page.getByLabel('Imię').fill('Jan');
    await page.getByLabel('Nazwisko').fill('Audytor');
    // Adres istniejącego pracownika z zespołu: bez zaproszenia, od razu informacja o konflikcie.
    await page.getByLabel('Adres e-mail').fill(process.env.E2E_TECHNICIAN_EMAIL!);
    await page.getByRole('button', { name: 'Zaproś i dodaj' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'już w zespole spisowym' })).toBeVisible();
    await context.close();
  });

  test('Admin zezwala na potwierdzenie zdalne', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('admin') });
    const page = await context.newPage();
    await page.goto(`/inwentaryzacja/${sessionId}`);
    const offsite = page.getByRole('region', { name: 'Sprzęt poza siedzibą' });
    await expect(offsite).toContainText('Laptop E2E zdalny');
    await offsite.getByLabel('Uzasadnienie zgody: Laptop E2E zdalny').fill('praca z innego miasta');
    await offsite.getByRole('button', { name: 'Zezwól na potwierdzenie zdalne' }).click();
    await expect(offsite).toContainText('Zgoda przyznana: czeka na potwierdzenie posiadacza.');
    await context.close();
  });

  test('posiadacz potwierdza zdalnie: zła końcówka zmniejsza liczbę prób, dobra zalicza pozycję', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('user'), viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto('/moj-sprzet');
    await page.getByRole('link', { name: /Potwierdź posiadanie/ }).click();
    await expect(page.getByRole('heading', { name: 'Potwierdź posiadanie' })).toBeVisible();
    await expect(page.getByText('Pozostało prób: 5')).toBeVisible();

    await page.getByLabel(/Przepisz kod/).fill(laptopCode);
    await page.getByLabel(/4 ostatnie znaki/).fill('0000');
    await page.getByRole('button', { name: 'Potwierdź posiadanie' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Pozostało prób: 4' })).toBeVisible();

    await page.getByLabel(/4 ostatnie znaki/).fill('7kq-2');
    await page.getByRole('button', { name: 'Potwierdź posiadanie' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Potwierdzono posiadanie sprzętu' })).toBeVisible();

    await page.goto('/moj-sprzet');
    await expect(page.getByRole('link', { name: /Potwierdź posiadanie/ })).toHaveCount(0);
    await context.close();

    const staff = await browser.newContext({ storageState: authFile('technician') });
    const view = await staff.newPage();
    await view.goto(`/inwentaryzacja/${sessionId}`);
    await expect(view.getByRole('region', { name: 'Postęp ogólny' })).toContainText('1 / 1');
    await expect(view.locator('section', { hasText: 'Potwierdzenia zdalne' })).toContainText('potwierdzone');
    await staff.close();
  });
});
