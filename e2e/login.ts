import { expect, type Page } from '@playwright/test';
import { credentials, type TestRole } from './roles';

/**
 * Wypełnia stronę logowania Auth0, na której przeglądarka właśnie się znajduje,
 * i czeka na powrót do aplikacji. Testy, które tego używają, muszą mieć
 * wyłączone ślady i zrzuty (zapis zawierałby wpisane hasło).
 */
export async function logInOnAuth0(page: Page, role: TestRole): Promise<void> {
  const { email, password } = credentials(role);
  // Dane logowania wpisujemy wyłącznie na stronie naszego tenanta (dokładny host, https).
  const onTenant = (url: URL) =>
    url.protocol === 'https:' && url.hostname === process.env.AUTH0_DOMAIN;
  await page.waitForURL(onTenant);

  await page.locator('input[name="username"], input[name="email"]').first().fill(email);
  const passwordInput = page.locator('input[name="password"]');
  if (!(await passwordInput.isVisible())) {
    // Wariant strony logowania, w którym hasło jest na drugim ekranie.
    await page.locator('button[type="submit"][data-action-button-primary="true"]').click();
  }
  expect(onTenant(new URL(page.url()))).toBe(true);
  await passwordInput.fill(password);
  await page.locator('button[type="submit"][data-action-button-primary="true"]').click();

  // Dla adresu localhost Auth0 przy pierwszym logowaniu prosi o zgodę na dostęp.
  const consent = page.locator('button[value="accept"]');
  await Promise.race([
    page.waitForURL((url) => url.host.startsWith('localhost')),
    consent.waitFor({ state: 'visible' }),
  ]);
  if (await consent.isVisible()) await consent.click();
  await page.waitForURL((url) => url.host.startsWith('localhost'));
}
