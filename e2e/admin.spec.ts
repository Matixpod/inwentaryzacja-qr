import { expect, test, type Page } from '@playwright/test';
import { authFile } from './roles';

// Unikalne nazwy: testy działają na bazie deweloperskiej i sprzątają po sobie.
const stamp = Date.now().toString(36).toUpperCase();
const building = `Budynek E2E ${stamp}`;
const room = `Pokój ${stamp}`;

const row = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text });

async function addEntry(page: Page, button: string, name: string) {
  await page.getByRole('button', { name: button }).click();
  await page.getByLabel('Nazwa').fill(name);
  await page.getByRole('button', { name: 'Zapisz' }).click();
}

test.describe('Admin: słowniki', () => {
  test.use({ storageState: authFile('admin') });

  test('budynek i pomieszczenie: dodanie, duplikat, blokada usunięcia, sprzątanie', async ({ page }) => {
    await page.goto('/admin/budynki');
    await addEntry(page, 'Dodaj budynek', building);
    await expect(row(page, building)).toBeVisible();

    // Duplikat: komunikat zostaje w oknie.
    await addEntry(page, 'Dodaj budynek', building);
    await expect(page.getByRole('alert')).toHaveText('Budynek o tej nazwie już istnieje');
    await page.getByRole('button', { name: 'Anuluj' }).click();

    await page.goto('/admin/pomieszczenia');
    await page.getByRole('button', { name: 'Dodaj pomieszczenie' }).click();
    await page.getByLabel('Nazwa').fill(room);
    await page.getByLabel('Budynek').selectOption({ label: building });
    await page.getByRole('button', { name: 'Zapisz' }).click();
    await expect(row(page, room)).toContainText(/[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}/);

    // Pomieszczenia systemowe nie mają przycisków.
    const magazyn = row(page, 'Magazyn');
    await expect(magazyn).toContainText('systemowe');
    await expect(magazyn.getByRole('button')).toHaveCount(0);

    // Budynku z pomieszczeniem nie da się usunąć.
    await page.goto('/admin/budynki');
    await row(page, building).getByRole('button', { name: 'Usuń' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Usuń' }).click();
    await expect(page.getByRole('alert')).toHaveText('Nie można usunąć budynku, który ma pomieszczenia');
    await page.getByRole('button', { name: 'Anuluj' }).click();

    // Sprzątanie: najpierw pomieszczenie, potem budynek.
    await page.goto('/admin/pomieszczenia');
    await row(page, room).getByRole('button', { name: 'Usuń' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Usuń' }).click();
    await expect(row(page, room)).toHaveCount(0);
    await page.goto('/admin/budynki');
    await row(page, building).getByRole('button', { name: 'Usuń' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Usuń' }).click();
    await expect(row(page, building)).toHaveCount(0);
  });

  test('dział i kategoria: dodanie, edycja, usunięcie', async ({ page }) => {
    const dept = `Dział E2E ${stamp}`;
    const cat = `Kategoria E2E ${stamp}`;

    await page.goto('/admin/dzialy');
    await addEntry(page, 'Dodaj dział', dept);
    await row(page, dept).getByRole('button', { name: 'Edytuj' }).click();
    await page.getByLabel('Nazwa').fill(`${dept} 2`);
    await page.getByRole('button', { name: 'Zapisz' }).click();
    await expect(row(page, `${dept} 2`)).toBeVisible();
    await row(page, `${dept} 2`).getByRole('button', { name: 'Usuń' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Usuń' }).click();
    await expect(row(page, dept)).toHaveCount(0);

    await page.goto('/admin/kategorie');
    await page.getByRole('button', { name: 'Dodaj kategorię' }).click();
    await page.getByLabel('Nazwa').fill(cat);
    await page.getByLabel('Rodzaj').selectOption('MOBILE');
    await page.getByRole('button', { name: 'Zapisz' }).click();
    await expect(row(page, cat)).toContainText('mobilny');
    await row(page, cat).getByRole('button', { name: 'Usuń' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Usuń' }).click();
    await expect(row(page, cat)).toHaveCount(0);
  });

  test('użytkownicy: lista, filtr roli, własne konto bez dezaktywacji i zmiany roli', async ({ page }) => {
    await page.goto('/admin/uzytkownicy');
    const me = row(page, process.env.E2E_ADMIN_EMAIL!);
    await expect(me).toBeVisible();
    await expect(me.getByRole('button', { name: 'Dezaktywuj' })).toHaveCount(0);

    await me.getByRole('button', { name: 'Edytuj' }).click();
    await expect(page.getByRole('dialog').getByLabel('Rola')).toBeDisabled();
    await expect(page.getByText('Własnej roli nie można zmienić.')).toBeVisible();
    await page.getByRole('button', { name: 'Anuluj' }).click();

    await page.locator('select[name="rola"]').selectOption('TECHNICIAN');
    await page.getByRole('button', { name: 'Filtruj' }).click();
    await expect(page).toHaveURL(/rola=TECHNICIAN/);
    await expect(row(page, process.env.E2E_TECHNICIAN_EMAIL!)).toBeVisible();
    await expect(row(page, process.env.E2E_ADMIN_EMAIL!)).toHaveCount(0);
  });

  test('nawigacja Admina ma wszystkie pozycje', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Nawigacja główna' });
    await expect(nav.getByRole('link')).toHaveText([
      'Pulpit', 'Mój sprzęt', 'Skanuj', 'Sprzęt', 'Zgłoszenia', 'Inwentaryzacja', 'Szukaj',
      'Historia', 'Administracja',
    ]);
  });
});

test.describe('Technik', () => {
  test.use({ storageState: authFile('technician') });

  test('nie widzi Administracji w menu i nie wchodzi na jej strony', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Nawigacja główna' });
    await expect(nav.getByRole('link', { name: 'Sprzęt', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Administracja' })).toHaveCount(0);

    await page.goto('/admin/uzytkownicy');
    await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zaproś użytkownika' })).toHaveCount(0);
  });
});

test.describe('Użytkownik', () => {
  test.use({ storageState: authFile('user') });

  test('widzi tylko własne sprawy', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Nawigacja główna' });
    await expect(nav.getByRole('link')).toHaveText(['Pulpit', 'Mój sprzęt', 'Skanuj', 'Zgłoszenia']);
    // Pulpit Użytkownika: wyłącznie własne sprawy, żadnych statystyk ewidencji.
    await expect(page.getByRole('heading', { name: 'Moje zgłoszenia' })).toBeVisible();
    await expect(page.getByText('Sprzęt w ewidencji')).toHaveCount(0);

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
  });
});

test.describe('Pulpit', () => {
  test('Admin: kafelki ewidencji prowadzą do przefiltrowanej listy', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('admin') });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Wartość sprzętu według działu' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ostatnie zdarzenia' })).toBeVisible();
    await page.getByRole('link', { name: /^Wolny/ }).click();
    await expect(page).toHaveURL(/\/sprzet\?status=IN_STOCK$/);
    await context.close();
  });

  test('Technik: zgłoszenia, sesje i odbiory zamiast wartości sprzętu', async ({ browser }) => {
    const context = await browser.newContext({ storageState: authFile('technician') });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('link', { name: /^Nowe zgłoszenia/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Niepotwierdzone odbiory/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Otwarte inwentaryzacje' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Wartość sprzętu według działu' })).toHaveCount(0);
    await context.close();
  });
});
