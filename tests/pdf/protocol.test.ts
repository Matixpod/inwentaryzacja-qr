import { describe, expect, it } from 'vitest';
import { protocolFileName, renderProtocol, type ProtocolData } from '@/server/pdf/protocol';
import { countPages, infoTitle } from '@/tests/helpers/pdf';

const sample: ProtocolData = {
  number: 'P/2026/001',
  kind: 'OUT',
  date: new Date('2026-11-18T09:00:00.000Z'),
  issuer: 'Tomasz Technik',
  receiver: { name: 'Anna Kowalska', department: 'Księgowość' },
  equipment: { name: 'Laptop Dell Latitude', inventoryNumber: 'IT/2026/0153', serialNumber: 'ABC-7KQ2' },
  condition: 'sprawny, z zasilaczem',
};

describe('renderProtocol', () => {
  it('osadza czcionkę Noto (polskie znaki)', async () => {
    const pdf = await renderProtocol({ ...sample, receiver: { name: 'Zażółć Gęślą-Jaźń', department: 'Księgowość' } });
    expect(pdf.toString('latin1')).toMatch(/NotoSans/);
    expect(pdf.toString('latin1')).not.toMatch(/Helvetica/);
  });

  it('protokół zawiera numer w nazwie dokumentu', async () => {
    const pdf = await renderProtocol(sample);
    expect(infoTitle(pdf)).toBe('Protokół P/2026/001');
    expect(countPages(pdf)).toBe(1);
  });

  it('protokół zwrotu i brak numeru seryjnego też się generują', async () => {
    const pdf = await renderProtocol({
      ...sample, kind: 'IN', number: 'P/2026/002', equipment: { ...sample.equipment, serialNumber: null },
      receiver: { name: 'Tomasz Technik', department: null },
    });
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(infoTitle(pdf)).toBe('Protokół P/2026/002');
  });

  it('bardzo długi opis stanu nie rozsypuje dokumentu', async () => {
    const pdf = await renderProtocol({ ...sample, condition: 'rysa na obudowie, '.repeat(28) });
    expect(countPages(pdf)).toBe(1);
  });
});

describe('protocolFileName', () => {
  it('numer w nazwie pliku bez ukośników', () => {
    expect(protocolFileName('P/2026/001')).toBe('protokol-P-2026-001.pdf');
  });
});
