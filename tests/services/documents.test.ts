import type { Assignment, Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { getLabels, getProtocolData } from '@/server/services/documents';
import { assignEquipment, returnEquipment } from '@/server/services/equipment-ops';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let anna: User;
let marek: User;
let laptop: Equipment;
let monitor: Equipment;
let room: { id: string; qrCode: string };
let assignment: Assignment;

beforeEach(async () => {
  await resetDb();
  process.env.COMPANY_NAME = 'Firma Testowa sp. z o.o.';
  const accounting = await makeDepartment({ name: 'Księgowość' });
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN', firstName: 'Tomasz', lastName: 'Technik' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska', departmentId: accounting.id });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak' });
  const building = await makeBuilding({ name: 'Biurowiec A' });
  room = await makeRoom({ name: '2.14', buildingId: building.id });
  laptop = await makeEquipment({ name: 'Laptop Dell', inventoryNumber: 'IT/2026/0153', serialNumber: 'ABC-7KQ2' });
  monitor = await makeEquipment({ name: 'Monitor', inventoryNumber: 'IT/2026/0007' });
  assignment = await assignEquipment(tech, {
    equipmentId: laptop.id, userId: anna.id, roomId: room.id, offsite: false, conditionOut: 'sprawny, z zasilaczem',
  });
});

const code = (c: string) => ({ code: c });

describe('getLabels', () => {
  it('sprzęt: numer inwentarzowy i nazwa firmy; pokój: nazwa i budynek', async () => {
    const labels = await getLabels(tech, { equipmentIds: [laptop.id, monitor.id], roomIds: [room.id] });
    expect(labels).toEqual([
      { code: monitor.qrCode, title: 'IT/2026/0007', subtitle: 'Firma Testowa sp. z o.o.' },
      { code: laptop.qrCode, title: 'IT/2026/0153', subtitle: 'Firma Testowa sp. z o.o.' },
      { code: room.qrCode, title: '2.14', subtitle: 'Biurowiec A' },
    ]);
  });

  it('pomieszczenie systemowe ma etykietę; „Poza siedzibą” nie', async () => {
    expect(await getLabels(admin, { equipmentIds: [], roomIds: ['room_warehouse'] }))
      .toEqual([{ code: 'MAGAZYN', title: 'Magazyn', subtitle: '' }]);
    await expect(getLabels(admin, { equipmentIds: [], roomIds: ['room_offsite'] })).rejects.toMatchObject(code('VALIDATION'));
  });

  it('pusty wybór, nieistniejący obiekt i zbyt wiele etykiet są odrzucane', async () => {
    await expect(getLabels(tech, { equipmentIds: [], roomIds: [] })).rejects.toMatchObject(code('VALIDATION'));
    await expect(getLabels(tech, { equipmentIds: [laptop.id, 'nie-ma'], roomIds: [] })).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(getLabels(tech, { equipmentIds: Array.from({ length: 481 }, (_, i) => `id${i}`), roomIds: [] }))
      .rejects.toMatchObject(code('VALIDATION'));
  });

  it('powtórzone identyfikatory dają jedną etykietę', async () => {
    expect(await getLabels(tech, { equipmentIds: [laptop.id, laptop.id], roomIds: [] })).toHaveLength(1);
  });

  it('USER → FORBIDDEN (także dla własnego sprzętu)', async () => {
    await expect(getLabels(actorOf(anna), { equipmentIds: [laptop.id], roomIds: [] })).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getProtocolData', () => {
  it('protokół przekazania: wydający, odbierający z działem, sprzęt i stan', async () => {
    const data = await getProtocolData(tech, assignment.id, 'OUT');
    expect(data).toMatchObject({
      number: assignment.protocolNumber,
      kind: 'OUT',
      issuer: 'Tomasz Technik',
      receiver: { name: 'Anna Kowalska', department: 'Księgowość' },
      equipment: { name: 'Laptop Dell', inventoryNumber: 'IT/2026/0153', serialNumber: 'ABC-7KQ2' },
      condition: 'sprawny, z zasilaczem',
    });
    expect(data.date).toEqual(assignment.startedAt);
  });

  it('protokół zwrotu: zwraca pracownik, przyjmuje osoba, która zapisała zwrot', async () => {
    await expect(getProtocolData(tech, assignment.id, 'IN')).rejects.toMatchObject(code('NOT_FOUND'));
    const returned = await returnEquipment(admin, { equipmentId: laptop.id, conditionIn: 'porysowany' });
    const data = await getProtocolData(tech, assignment.id, 'IN');
    expect(data).toMatchObject({
      number: returned.returnProtocolNumber,
      kind: 'IN',
      issuer: 'Anna Kowalska',
      condition: 'porysowany',
    });
    expect(data.receiver.name).toMatch(/^Osoba Testowa/); // Admin z fabryki
    expect(data.date).toEqual(returned.endedAt);
  });

  it('odbiorca pobiera własny protokół', async () => {
    await expect(getProtocolData(actorOf(anna), assignment.id, 'OUT')).resolves.toMatchObject({ kind: 'OUT' });
  });

  it('USER nie pobiera cudzego protokołu (route)', async () => {
    await expect(getProtocolData(actorOf(marek), assignment.id, 'OUT')).rejects.toMatchObject(code('NOT_FOUND'));
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(getProtocolData(auditor, assignment.id, 'OUT')).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getProtocolData(tech, 'nie-ma', 'OUT')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});
