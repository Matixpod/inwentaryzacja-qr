import { expect, test, type Page } from '@playwright/test';
import { authFile } from './roles';

// Otwarte badanie porównawcze: uczestnik bez konta przechodzi całość (telefon zastępuje druga
// karta z ręcznym wpisywaniem numerów), a Admin widzi wynik. Test sprząta: usuwa podejście
// i wyłącza kampanię.

const CAMPAIGN = 'e2e-test';

/** Zrzuty ekranu do pracy: tylko gdy ustawiono katalog w zmiennej STUDY_SHOTS. */
async function shot(page: Page, name: string) {
  if (process.env.STUDY_SHOTS) await page.screenshot({ path: `${process.env.STUDY_SHOTS}/${name}.png` });
}

async function type(phone: Page, text: string) {
  await phone.getByLabel('Numer inwentarzowy lub kod z naklejki').fill(text);
  await phone.getByRole('button', { name: 'Szukaj' }).click();
}

test('otwarte badanie: całe podejście uczestnika i wynik u Admina', async ({ browser }) => {
  test.setTimeout(120_000);
  const adminContext = await browser.newContext({ storageState: authFile('admin') });
  const admin = await adminContext.newPage();
  await admin.goto('/badanie/wyniki');
  const campaignRow = admin.getByRole('listitem').filter({ hasText: `/b/${CAMPAIGN}` });
  if ((await campaignRow.count()) === 0) {
    await admin.getByLabel('Kod w adresie (np. znajomi)').fill(CAMPAIGN);
    await admin.getByLabel('Opis grupy').fill('Test automatyczny');
    await admin.getByRole('button', { name: 'Dodaj kampanię' }).click();
    await expect(campaignRow).toBeVisible();
  } else if ((await campaignRow.getByRole('button', { name: 'Włącz' }).count()) > 0) {
    await campaignRow.getByRole('button', { name: 'Włącz' }).click();
    await expect(campaignRow.getByRole('button', { name: 'Wyłącz' })).toBeVisible();
  }

  // Uczestnik: bez logowania.
  const guest = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await guest.newPage();
  await page.goto('/b/nie-ma-takiej');
  await expect(page.getByText('Ten odnośnik jest nieaktywny')).toBeVisible();
  await page.goto(`/b/${CAMPAIGN}`);
  await page.getByText('25–34', { exact: true }).click();
  await page.getByText('nigdy', { exact: true }).click();
  await page.getByRole('button', { name: 'Zgadzam się i zaczynam' }).click();
  await page.waitForURL(/\/b\/r\//);
  const runId = page.url().split('/b/r/')[1];
  await expect(page.getByRole('heading', { name: 'Krok 1 z 4: połącz telefon' })).toBeVisible();
  await shot(page, 'badanie-polaczenie');
  // Instrukcja jest widoczna i daje się zwinąć.
  await expect(page.getByText('Otwórz aparat w telefonie')).toBeVisible();
  await page.getByRole('button', { name: /Instrukcja: Połącz telefon/ }).click();
  await expect(page.getByRole('button', { name: 'Instrukcja', exact: true })).toBeVisible();
  await expect(page.getByText('Otwórz aparat w telefonie')).toHaveCount(0);

  const phone = await guest.newPage();
  await phone.goto(`/b/t/${runId}`);
  // Po kilku sekundach bez odczytu telefon podpowiada, jak ustawić aparat.
  await expect(phone.getByText('Kod się nie łapie?')).toBeVisible({ timeout: 10_000 });
  for (const n of ['PROBA/01', 'PROBA/02', 'PROBA/03']) {
    await type(phone, n);
    await expect(phone.getByRole('status').filter({ hasText: n })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 10_000 });

  for (let round = 0; round < 2; round += 1) {
    const manual = (await page.getByRole('heading', { name: 'Spis ręczny', exact: true }).count()) > 0;
    // Instruktaż przed spisem: pojęcia przy spisie ręcznym, wyniki skanu przy aplikacji.
    if (manual) await expect(page.getByText('Dwa rodzaje różnic, których szukasz')).toBeVisible();
    else await expect(page.getByText('Co zobaczysz w telefonie po skanie i co wtedy robić')).toBeVisible();
    await shot(page, manual ? 'badanie-instruktaz-reczny' : 'badanie-instruktaz-aplikacja');
    await page.getByRole('button', { name: 'Start' }).click();
    if (manual) {
      await expect(page.getByRole('button', { name: 'Zakończ spis ręczny' })).toBeVisible();
      // Przy pierwszym stanowisku jest wskazówka, że kolejne są niżej; przy następnych już nie.
      await expect(page.getByText('Zaznaczone? Przewiń w dół do stanowiska 2')).toBeVisible();
      await expect(page.getByRole('button', { name: /^Przewiń do stanowiska/ })).toHaveCount(1);
      const sheet = await page.getByRole('checkbox').evaluateAll((boxes) => boxes.map((b) => (b.getAttribute('aria-label') ?? '').replace('Jest: ', '')));
      const shown = await page.locator('section li span.font-mono').allTextContents();
      for (const n of shown.filter((x) => sheet.includes(x))) await page.getByRole('checkbox', { name: `Jest: ${n}` }).check();
      await page.getByLabel('Sprzęt, którego nie ma na arkuszu (wpisz numery)').fill(shown.filter((x) => !sheet.includes(x)).join(' '));
      await page.getByLabel('Wynik spisu: brakuje (wpisz numery niezaznaczone)').fill(sheet.filter((x) => !shown.includes(x)).join(' '));
      await shot(page, 'badanie-reczny');
      await page.getByRole('button', { name: 'Zakończ spis ręczny' }).click();
    } else {
      await expect(page.getByRole('button', { name: 'Zakończ spis aplikacją' })).toBeVisible();
      const shown = await page.locator('section li span.font-mono').allTextContents();
      expect(shown).toHaveLength(31);
      await type(phone, shown[0]);
      await expect(phone.getByText('Najpierw zeskanuj kod pomieszczenia')).toBeVisible();
      await type(phone, 'POKOJ/2');
      // Po skanie pomieszczenia komputer kieruje w dół, do pierwszego stanowiska.
      await expect(page.getByText('Teraz przewiń w dół do stanowiska 1')).toBeVisible({ timeout: 10_000 });
      await shot(page, 'badanie-przewin');
      // Strzałka podskakuje bez przerwy, więc klik nie czeka na jej zatrzymanie.
      await page.getByRole('button', { name: 'Przewiń do stanowiska 1' }).click({ force: true });
      await expect(page.getByText('Stanowisko 1 z 11')).toBeInViewport();
      // Powiększenie kodów nie zmienia zestawu pozycji.
      await page.getByRole('button', { name: 'Powiększ kody' }).click();
      await expect(page.getByRole('button', { name: 'Zmniejsz kody' })).toBeVisible();
      await page.getByText('Stanowisko 1 z 11').scrollIntoViewIfNeeded();
      await shot(page, 'badanie-aplikacja');
      await shot(phone, 'badanie-telefon');
      for (const n of shown) {
        await type(phone, n);
        await expect(phone.getByRole('status').filter({ hasText: n })).toBeVisible();
      }
      await expect(page.getByText('Zeskanowano pozycji: 31')).toBeVisible({ timeout: 10_000 });
      await page.getByRole('button', { name: 'Zakończ spis aplikacją' }).click();
    }
  }

  await expect(page.getByRole('heading', { name: 'Krok 4 z 4: ankieta' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Prześlij wynik' })).toBeDisabled();
  await page.getByLabel('Która metoda była dla Ciebie wygodniejsza? spis aplikacją').check({ force: true });
  await page.getByLabel(/spisać 300 sztuk sprzętu w firmie\? spis aplikacją/).check({ force: true });
  await page.getByLabel('Jak trudny był spis ręczny na arkuszu? 4').check({ force: true });
  await page.getByLabel('Jak trudny był spis aplikacją w telefonie? 1').check({ force: true });
  for (let i = 1; i <= 10; i += 1) {
    await page.getByLabel(`Stwierdzenie ${i}: ocena ${i % 2 === 1 ? 5 : 1}`).check({ force: true });
  }
  await page.getByLabel(/Co sprawiło Ci największą trudność/).fill('Test automatyczny');
  await shot(page, 'badanie-ankieta');
  await page.getByRole('button', { name: 'Prześlij wynik' }).click();
  await expect(page.getByRole('heading', { name: 'Dziękujemy, wynik jest zapisany' })).toBeVisible();
  await expect(page.getByText('Pomyłki w spisie ręcznym').locator('..')).toContainText('0');
  // Ranking: własny wiersz jest oznaczony w obu metodach.
  await expect(page.getByRole('heading', { name: 'Ranking' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Ranking: Spis aplikacją' }).getByText('(Ty)')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Ranking: Spis ręczny' }).getByText('(Ty)')).toBeVisible();
  await shot(page, 'badanie-ranking');

  // Admin: wynik bez błędów, SUS 100; potem sprzątanie.
  await admin.goto('/badanie/wyniki');
  const row = admin.getByRole('row').filter({ hasText: 'Test automatyczny' });
  await expect(row).toContainText('100,0');
  await expect(row).toContainText(CAMPAIGN);
  await expect(admin.getByRole('img', { name: 'Czas spisu jednego pomieszczenia' })).toBeVisible();
  await expect(admin.getByRole('img', { name: 'Wybór metody (liczba osób)' })).toBeVisible();
  await admin.screenshot({ path: process.env.STUDY_SHOTS ? `${process.env.STUDY_SHOTS}/badanie-wyniki.png` : undefined, fullPage: true });
  admin.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Usuń' }).click();
  await expect(row).toHaveCount(0);
  await campaignRow.getByRole('button', { name: 'Wyłącz' }).click();
  await expect(campaignRow.getByRole('button', { name: 'Włącz' })).toBeVisible();
  await adminContext.close();
  await guest.close();
});

test.describe('wyniki badania: dostęp', () => {
  test.use({ storageState: authFile('technician') });
  test('Technik nie widzi wyników', async ({ page }) => {
    await page.goto('/badanie/wyniki');
    await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
  });
});
