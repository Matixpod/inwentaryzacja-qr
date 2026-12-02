import { expect, test } from '@playwright/test';
import { authFile } from './roles';

// Strona badania porównawczego nie ma pozycji w menu; dostęp ma obsługa.
// Test niczego nie zakłada: dane badania tworzy Admin i nie da się ich usunąć.

test.describe('Badanie: dostęp', () => {
  test.describe('Użytkownik', () => {
    test.use({ storageState: authFile('user') });
    test('nie widzi strony badania', async ({ page }) => {
      await page.goto('/badanie');
      await expect(page.getByRole('heading', { name: 'Brak uprawnień' })).toBeVisible();
    });
  });

  test.describe('Technik', () => {
    test.use({ storageState: authFile('technician') });
    test('widzi wybór sesji, a w menu nie ma odnośnika do badania', async ({ page }) => {
      await page.goto('/badanie');
      await expect(page.getByRole('heading', { name: 'Badanie', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Badanie', exact: true })).toHaveCount(0);
      // Zakładanie danych jest tylko dla Admina.
      await expect(page.getByRole('button', { name: 'Załóż badanie' })).toHaveCount(0);
    });
  });
});
