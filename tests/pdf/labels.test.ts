import { describe, expect, it } from 'vitest';
import { LABELS_PER_SHEET, labelPosition, renderLabelSheet, type Label } from '@/server/pdf/labels';
import { countPages, infoTitle } from '@/tests/helpers/pdf';

const label = (i: number): Label => ({
  code: 'ABCDEFG',
  title: `IT/2026/${String(i).padStart(4, '0')}`,
  subtitle: 'Przykładowa Firma IT sp. z o.o.',
});

describe('renderLabelSheet', () => {
  it('50 etykiet → 3 strony', async () => {
    const pdf = await renderLabelSheet(Array.from({ length: 50 }, (_, i) => label(i)));
    expect(countPages(pdf)).toBe(3);
  });

  it('24 etykiety mieszczą się na jednym arkuszu, 25. otwiera drugi', async () => {
    expect(LABELS_PER_SHEET).toBe(24);
    expect(countPages(await renderLabelSheet(Array.from({ length: 24 }, (_, i) => label(i))))).toBe(1);
    expect(countPages(await renderLabelSheet(Array.from({ length: 25 }, (_, i) => label(i))))).toBe(2);
  });

  it('to poprawny PDF z osadzoną czcionką Noto i tytułem', async () => {
    const pdf = await renderLabelSheet([{ code: 'ABCDEFG', title: 'Sala Żółta', subtitle: 'Budynek Główny' }]);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.toString('latin1')).toMatch(/NotoSans/);
    expect(pdf.toString('latin1')).not.toMatch(/Helvetica/);
    expect(infoTitle(pdf)).toBe('Naklejki QR (1)');
  });

  it('pusta lista → błąd, nie pusty dokument', async () => {
    await expect(renderLabelSheet([])).rejects.toThrow();
  });
});

describe('labelPosition (siatka 3 × 8, etykieta 70 × 37 mm, bez górnego marginesu)', () => {
  const MM = 72 / 25.4;
  it('pierwsza etykieta zaczyna się w lewym górnym rogu kartki', () => {
    expect(labelPosition(0)).toEqual({ x: 0, y: 0, width: 70 * MM, height: 37 * MM });
  });

  it('czwarta etykieta otwiera drugi wiersz; ostatnia kończy się na krawędzi A4', () => {
    expect(labelPosition(3)).toMatchObject({ x: 0, y: 37 * MM });
    const last = labelPosition(23);
    expect(last.x + last.width).toBeCloseTo(210 * MM, 5);
    expect(last.y + last.height).toBeCloseTo(296 * MM, 5);
  });

  it('25. etykieta ma to samo miejsce co pierwsza (nowy arkusz)', () => {
    expect(labelPosition(24)).toEqual(labelPosition(0));
  });
});
