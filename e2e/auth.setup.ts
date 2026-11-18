import { expect, test as setup } from '@playwright/test';
import { ROLES, authFile, credentials } from './roles';

// Loguje każde konto testowe przez stronę logowania Auth0 i zapisuje sesję,
// żeby właściwe testy nie logowały się za każdym razem.
for (const role of ROLES) {
  setup(`logowanie: ${role}`, async ({ page }) => {
    const { email, password } = credentials(role);
    await page.goto('/');
    await page.waitForURL(/auth0\.com/);

    await page.locator('input[name="username"], input[name="email"]').first().fill(email);
    const passwordInput = page.locator('input[name="password"]');
    if (!(await passwordInput.isVisible())) {
      // Wariant strony logowania, w którym hasło jest na drugim ekranie.
      await page.locator('button[type="submit"][data-action-button-primary="true"]').click();
    }
    await passwordInput.fill(password);
    await page.locator('button[type="submit"][data-action-button-primary="true"]').click();

    // Dla adresu localhost Auth0 przy pierwszym logowaniu prosi o zgodę na dostęp.
    const consent = page.locator('button[value="accept"]');
    await Promise.race([
      page.waitForURL((url) => url.host.startsWith('localhost')),
      consent.waitFor({ state: 'visible' }),
    ]);
    if (await consent.isVisible()) await consent.click();

    await page.waitForURL((url) => url.host.startsWith('localhost') && url.pathname === '/');
    await expect(page.getByRole('heading', { name: 'Pulpit' })).toBeVisible();
    await page.context().storageState({ path: authFile(role) });
  });
}
