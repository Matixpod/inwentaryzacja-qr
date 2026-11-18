import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import type { RawRow } from '@/server/import/parse';
import { validateImportRows } from '@/server/import/validate';
import { resetDb } from '@/tests/helpers/db';
import { makeBuilding, makeCategory, makeEquipment, makeRoom } from '@/tests/helpers/factories';

let laptops: string;
let room214: string;

beforeEach(async () => {
  await resetDb();
  laptops = (await makeCategory({ name: 'Laptopy', mobility: 'MOBILE' })).id;
  const a = await makeBuilding({ name: 'Biurowiec A' });
  const b = await makeBuilding({ name: 'Biurowiec B' });
  room214 = (await makeRoom({ name: '2.14', buildingId: a.id })).id;
  await makeRoom({ name: '1.01', buildingId: a.id });
  await makeRoom({ name: '1.01', buildingId: b.id });
});

const row = (line: number, cells: Partial<Record<string, string>>): RawRow => ({
  line,
  cells: {
    numer_inwentarzowy: `IT/${line}`, numer_seryjny: '', nazwa: 'Laptop', kategoria: 'Laptopy',
    data_zakupu: '', wartosc: '', budynek: '', pomieszczenie: '', ...cells,
  } as Record<string, string>,
});
const validate = (rows: RawRow[]) => validateImportRows(prisma, rows);
const messagesFor = async (cells: Partial<Record<string, string>>) => (await validate([row(2, cells)])).errors[0]?.messages ?? [];

describe('validateImportRows', () => {
  it('poprawny wiersz: kategoria i pokój po nazwach, data i kwota przeliczone', async () => {
    const preview = await validate([row(2, {
      numer_inwentarzowy: ' IT/2026/0001 ', numer_seryjny: 'SN-1', nazwa: 'Laptop Dell', kategoria: 'laptopy',
      data_zakupu: '05.11.2026', wartosc: '4 800,50', budynek: 'biurowiec a', pomieszczenie: '2.14',
    })]);
    expect(preview.errors).toEqual([]);
    expect(preview.valid).toEqual([{
      line: 2,
      data: {
        inventoryNumber: 'IT/2026/0001', serialNumber: 'SN-1', name: 'Laptop Dell', categoryId: laptops,
        purchaseDate: new Date('2026-11-05T00:00:00.000Z'), value: '4800.5', roomId: room214,
      },
    }]);
  });

  it.each([['4 800,50', '4800.5'], ['4800.50', '4800.5'], ['4800', '4800']])('wartość %s', async (text, expected) => {
    const preview = await validate([row(2, { wartosc: text })]);
    expect(preview.valid[0].data.value).toBe(expected);
  });

  it('data: dd.mm.rrrr i rrrr-mm-dd; nieistniejąca i w złym formacie → błąd', async () => {
    expect((await validate([row(2, { data_zakupu: '2026-11-05' })])).valid[0].data.purchaseDate)
      .toEqual(new Date('2026-11-05T00:00:00.000Z'));
    expect(await messagesFor({ data_zakupu: '31.02.2026' })).toEqual([expect.stringContaining('Data zakupu')]);
    expect(await messagesFor({ data_zakupu: '11/05/2026' })).toEqual([expect.stringContaining('Data zakupu')]);
  });

  it('puste pomieszczenie = Magazyn; pokój systemowy po nazwie', async () => {
    const preview = await validate([row(2, {}), row(3, { pomieszczenie: 'Serwis IT' })]);
    expect(preview.valid.map((v) => v.data.roomId)).toEqual(['room_warehouse', 'room_service']);
  });

  it('pomieszczenie: nieistniejące, niejednoznaczne bez budynku, „Poza siedzibą”, budynek bez pokoju', async () => {
    expect(await messagesFor({ budynek: 'Biurowiec A', pomieszczenie: '9.99' })).toEqual([expect.stringContaining('Nie ma pomieszczenia')]);
    expect(await messagesFor({ pomieszczenie: '1.01' })).toEqual([expect.stringContaining('podaj budynek')]);
    expect(await messagesFor({ pomieszczenie: 'Poza siedzibą' })).toEqual([expect.stringContaining('Poza siedzibą')]);
    expect(await messagesFor({ budynek: 'Biurowiec A' })).toEqual([expect.stringContaining('Podaj pomieszczenie')]);
    // Jednoznaczna nazwa nie wymaga budynku.
    expect((await validate([row(2, { pomieszczenie: '2.14' })])).valid[0].data.roomId).toBe(room214);
  });

  it('nieistniejąca kategoria → błąd, kategoria nie powstaje', async () => {
    expect(await messagesFor({ kategoria: 'Tablety' })).toEqual(['Nie ma kategorii „Tablety”']);
    expect(await prisma.category.count()).toBe(1);
  });

  it('wymagane pola i długości: wszystkie błędy wiersza naraz', async () => {
    const messages = await messagesFor({ numer_inwentarzowy: '', nazwa: ' ', kategoria: '', wartosc: 'dużo' });
    expect(messages).toHaveLength(4);
    expect(messages).toEqual(expect.arrayContaining([
      'Numer inwentarzowy: pole wymagane', 'Nazwa: pole wymagane', 'Kategoria: pole wymagane',
      expect.stringContaining('Wartość'),
    ]));
    expect(await messagesFor({ numer_inwentarzowy: 'x'.repeat(51) })).toEqual([expect.stringContaining('najwyżej 50')]);
  });

  it('duplikat w pliku i duplikat względem bazy → błędy w konkretnych liniach', async () => {
    await makeEquipment({ inventoryNumber: 'IT/STARY', serialNumber: 'SN-STARY' });
    const preview = await validate([
      row(2, { numer_inwentarzowy: 'IT/A', numer_seryjny: 'SN-A' }),
      row(3, { numer_inwentarzowy: 'it/a' }), // ten sam numer inną wielkością liter
      row(4, { numer_inwentarzowy: 'IT/STARY' }),
      row(5, { numer_inwentarzowy: 'IT/B', numer_seryjny: 'sn-stary' }),
      row(6, { numer_inwentarzowy: 'IT/C', numer_seryjny: 'SN-A' }),
      row(7, { numer_inwentarzowy: 'IT/D' }),
    ]);
    expect(preview.valid.map((v) => v.line)).toEqual([7]);
    expect(preview.errors).toEqual([
      { line: 2, messages: ['Numer inwentarzowy powtarza się w pliku (linia 3)', 'Numer seryjny powtarza się w pliku (linia 6)'] },
      { line: 3, messages: ['Numer inwentarzowy powtarza się w pliku (linia 2)'] },
      { line: 4, messages: ['Numer inwentarzowy jest już w ewidencji'] },
      { line: 5, messages: ['Numer seryjny jest już w ewidencji'] },
      { line: 6, messages: ['Numer seryjny powtarza się w pliku (linia 2)'] },
    ]);
  });
});
