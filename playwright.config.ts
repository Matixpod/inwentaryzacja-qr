import { defineConfig, devices } from '@playwright/test';
import { config } from 'dotenv';

// Konta testowe: E2E_<ROLA>_EMAIL i E2E_<ROLA>_PASSWORD w .env (poza repozytorium).
config({ quiet: true });

const baseURL = process.env.APP_BASE_URL ?? 'http://localhost:3100';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // Testy współdzielą bazę deweloperską i konta Auth0, więc idą po kolei.
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL, locale: 'pl-PL', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run dev', url: `${baseURL}/brak-dostepu`, reuseExistingServer: true },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
  ],
});
