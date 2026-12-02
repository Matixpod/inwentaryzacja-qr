import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import QRCode from 'qrcode';
import { authFile } from './roles';

// Odczyt kodu QR z obrazu kamery. Przeglądarka dostaje zamiast kamery plik wideo z jedną
// klatką: kod QR z tekstem, którego nie ma w systemie. Jeśli skaner go odczyta, strona
// pokaże „Nieznany kod”; bez odczytu komunikat się nie pojawi.

const TEXT = 'ZZZZZZZ';
const WIDTH = 640;
const HEIGHT = 480;

/** Plik Y4M (nieskompresowane YUV 4:2:0): biały kadr z czarnym kodem QR pośrodku. */
function qrVideo(text: string): string {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const scale = Math.floor(HEIGHT / (modules.size + 8));
  const left = Math.floor((WIDTH - modules.size * scale) / 2);
  const top = Math.floor((HEIGHT - modules.size * scale) / 2);
  const luma = Buffer.alloc(WIDTH * HEIGHT, 255);
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (!modules.get(row, col)) continue;
      for (let y = 0; y < scale; y += 1) luma.fill(0, (top + row * scale + y) * WIDTH + left + col * scale, (top + row * scale + y) * WIDTH + left + (col + 1) * scale);
    }
  }
  const chroma = Buffer.alloc((WIDTH * HEIGHT) / 2, 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma]);
  const file = join(mkdtempSync(join(tmpdir(), 'qr-kamera-')), 'kod.y4m');
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F10:1 Ip A1:1 C420jpeg\n`), ...Array<Buffer>(10).fill(frame)]));
  return file;
}

test.use({
  storageState: authFile('user'),
  permissions: ['camera'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${qrVideo(TEXT)}`],
  },
});

test('skaner odczytuje kod QR z obrazu kamery w mniej niż 3 sekundy', async ({ page }) => {
  await page.goto('/skanuj');
  await expect(page.getByLabel('Podgląd kamery')).toBeVisible();
  const started = Date.now();
  await expect(page.getByRole('status').filter({ hasText: 'Nieznany kod' })).toBeVisible({ timeout: 10_000 });
  expect(Date.now() - started).toBeLessThan(3000);
  // Kod zostaje w kadrze: skaner mówi, że go złapał, i nie zgłasza go w kółko.
  await expect(page.getByRole('status').filter({ hasText: /Zeskanowano|Ten sam kod/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Ten sam kod. Skieruj na następny' })).toBeVisible({ timeout: 5000 });
  if (process.env.STUDY_SHOTS) await page.screenshot({ path: `${process.env.STUDY_SHOTS}/skaner-sygnal.png` });
});
