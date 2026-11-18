import { defineConfig, devices } from '@playwright/test';
import { config } from 'dotenv';

// Konta testowe: E2E_<ROLA>_EMAIL i E2E_<ROLA>_PASSWORD w .env (poza repozytorium).
config({ quiet: true });

const baseURL = process.env.APP_BASE_URL ?? 'http://localhost:3100';
// Testy logują się prawdziwymi kontami testowymi: tylko lokalna aplikacja.
if (new URL(baseURL).hostname !== 'localhost') {
  throw new Error(`Testy e2e działają wyłącznie na localhost (APP_BASE_URL=${baseURL})`);
}

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // Testy współdzielą bazę deweloperską i konta Auth0, więc idą po kolei.
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL, locale: 'pl-PL', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run dev', url: `${baseURL}/brak-dostepu`, reuseExistingServer: !process.env.CI },
  projects: [
    // Logowanie bez śladów i zrzutów: zapis śladu zawierałby wpisane hasło.
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
      use: { trace: 'off', screenshot: 'off', video: 'off' },
    },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
  ],
});
