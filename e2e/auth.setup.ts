import { expect, test as setup } from '@playwright/test';
import { logInOnAuth0 } from './login';
import { ROLES, authFile } from './roles';

// Loguje każde konto testowe przez stronę logowania Auth0 i zapisuje sesję,
// żeby właściwe testy nie logowały się za każdym razem.
for (const role of ROLES) {
  setup(`logowanie: ${role}`, async ({ page }) => {
    await page.goto('/');
    await logInOnAuth0(page, role);
    await page.waitForURL((url) => url.pathname === '/');
    await expect(page.getByRole('heading', { name: 'Pulpit' })).toBeVisible();
    await page.context().storageState({ path: authFile(role) });
  });
}
