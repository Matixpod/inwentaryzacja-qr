import type { Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { assignEquipment, returnEquipment, transferEquipment } from '@/server/services/equipment-ops';
import {
  confirmReceipt,
  getMyEquipment,
  getMyEquipmentItem,
  getMyTasks,
  reportReceiptDiscrepancy,
} from '@/server/services/my-equipment';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let tech: Actor;
let anna: User;
let marek: User;
let room214: string;
let laptop: Equipment;
let phone: Equipment;

beforeEach(async () => {
  await resetDb();
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak' });
  const building = await makeBuilding({ name: 'Biurowiec A' });
  room214 = (await makeRoom({ name: '2.14', buildingId: building.id })).id;
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;
  laptop = await makeEquipment({ categoryId: mobile, name: 'Laptop Dell', serialNumber: 'SN-LAPTOP-1' });
  phone = await makeEquipment({ categoryId: mobile, name: 'Telefon' });
});

const code = (c: string) => ({ code: c });
const assign = (equipmentId: string, userId: string, offsite = false) =>
  assignEquipment(tech, {
    equipmentId, userId, roomId: offsite ? undefined : room214, offsite, conditionOut: 'sprawny',
  });
const events = (equipmentId: string) =>
  prisma.auditEvent.findMany({ where: { entityType: 'EQUIPMENT', entityId: equipmentId }, orderBy: { id: 'asc' } });

describe('getMyEquipment', () => {
  it('pokazuje tylko sprzęt zalogowanej osoby, także W naprawie', async () => {
    await assign(laptop.id, anna.id);
    await assign(phone.id, marek.id);
    const other = await makeEquipment({ name: 'Monitor' });
    await assign(other.id, anna.id);
    // Sprzęt w naprawie zostaje przy posiadaczu (§8.6).
    await prisma.equipment.update({ where: { id: other.id }, data: { status: 'IN_REPAIR', roomId: 'room_service' } });

    const mine = await getMyEquipment(actorOf(anna));
    expect(mine.map((m) => m.name).sort()).toEqual(['Laptop Dell', 'Monitor']);
    expect(mine.find((m) => m.name === 'Monitor')).toMatchObject({ status: 'IN_REPAIR', location: 'Serwis IT' });
    expect(mine.find((m) => m.name === 'Laptop Dell')).toMatchObject({
      id: laptop.id,
      inventoryNumber: laptop.inventoryNumber,
      status: 'ASSIGNED',
      location: 'Biurowiec A / 2.14',
      openTicket: null,
    });
  });

  it('sprzęt wydany do pracy zdalnej ma lokalizację „Poza siedzibą”', async () => {
    await assign(laptop.id, anna.id, true);
    const [item] = await getMyEquipment(actorOf(anna));
    expect(item.location).toBe('Poza siedzibą');
  });

  it('podaje otwarte zgłoszenie i oczekujące potwierdzenie', async () => {
    const assignment = await assign(laptop.id, anna.id);
    await prisma.ticket.create({
      data: { number: 'Z/2026/001', equipmentId: laptop.id, type: 'FAILURE', description: 'nie włącza się', reporterId: anna.id },
    });
    const [item] = await getMyEquipment(actorOf(anna));
    expect(item.pendingAssignmentId).toBe(assignment.id);
    expect(item.openTicket).toMatchObject({ number: 'Z/2026/001', type: 'FAILURE', stage: 'NEW' });

    await confirmReceipt(actorOf(anna), assignment.id);
    await prisma.ticket.updateMany({ data: { stage: 'CLOSED', result: 'UNFOUNDED', closedAt: new Date() } });
    const [after] = await getMyEquipment(actorOf(anna));
    expect(after.pendingAssignmentId).toBeNull();
    expect(after.openTicket).toBeNull();
  });

  it('po zwrocie sprzęt znika z listy', async () => {
    await assign(laptop.id, anna.id);
    await returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'sprawny' });
    expect(await getMyEquipment(actorOf(anna))).toEqual([]);
  });

  it('Technik też widzi własny sprzęt', async () => {
    await assign(laptop.id, tech.id);
    expect((await getMyEquipment(tech)).map((m) => m.id)).toEqual([laptop.id]);
  });

  it('AUDITOR → FORBIDDEN', async () => {
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(getMyEquipment(auditor)).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('nieaktywne konto → FORBIDDEN', async () => {
    await expect(getMyEquipment({ ...actorOf(anna), isActive: false })).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getMyEquipmentItem', () => {
  it('zwraca szczegóły własnego sprzętu z trwającym przypisaniem', async () => {
    const assignment = await assign(laptop.id, anna.id);
    const item = await getMyEquipmentItem(actorOf(anna), laptop.id);
    expect(item).toMatchObject({
      id: laptop.id,
      name: 'Laptop Dell',
      status: 'ASSIGNED',
      location: 'Biurowiec A / 2.14',
      assignment: {
        id: assignment.id, protocolNumber: assignment.protocolNumber, conditionOut: 'sprawny', confirmation: 'PENDING',
      },
      canReport: true,
    });
    // Numer seryjny i kod QR są dowodem posiadania przy potwierdzeniu zdalnym (§9.5):
    // posiadacz ma je odczytać ze sprzętu, nie z aplikacji.
    expect(item).not.toHaveProperty('serialNumber');
    expect(JSON.stringify(item)).not.toContain('SN-LAPTOP-1');
    expect(JSON.stringify(item)).not.toContain(laptop.qrCode);
  });

  it('cudzy sprzęt → NOT_FOUND (bez ujawniania, że istnieje)', async () => {
    await assign(laptop.id, anna.id);
    await expect(getMyEquipmentItem(actorOf(marek), laptop.id)).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(getMyEquipmentItem(actorOf(marek), 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('z otwartym zgłoszeniem nie można zgłosić drugiego', async () => {
    await assign(laptop.id, anna.id);
    await prisma.ticket.create({
      data: { number: 'Z/2026/001', equipmentId: laptop.id, type: 'LOSS', description: 'zgubiony', reporterId: anna.id },
    });
    const item = await getMyEquipmentItem(actorOf(anna), laptop.id);
    expect(item.canReport).toBe(false);
    expect(item.openTicket?.number).toBe('Z/2026/001');
  });

  it('AUDITOR → FORBIDDEN', async () => {
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(getMyEquipmentItem(auditor, laptop.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('confirmReceipt', () => {
  it('potwierdzenie zmienia PENDING → CONFIRMED i zapisuje historię', async () => {
    const assignment = await assign(laptop.id, anna.id);
    const result = await confirmReceipt(actorOf(anna), assignment.id);
    expect(result.confirmation).toBe('CONFIRMED');
    expect(result.confirmedAt).toBeInstanceOf(Date);

    const history = await events(laptop.id);
    expect(history.map((e) => e.type)).toEqual(['ASSIGN', 'RECEIPT_CONFIRMED']);
    expect(history[1]).toMatchObject({
      actorId: anna.id,
      before: { confirmation: 'PENDING' },
      after: { confirmation: 'CONFIRMED' },
      context: { assignmentId: assignment.id },
    });
  });

  it('status sprzętu nie zależy od potwierdzenia', async () => {
    const assignment = await assign(laptop.id, anna.id);
    const before = await prisma.equipment.findUniqueOrThrow({ where: { id: laptop.id } });
    expect(before.status).toBe('ASSIGNED');
    await confirmReceipt(actorOf(anna), assignment.id);
    const after = await prisma.equipment.findUniqueOrThrow({ where: { id: laptop.id } });
    expect(after).toMatchObject({ status: 'ASSIGNED', holderId: anna.id, roomId: room214 });
  });

  it('cudze przypisanie → FORBIDDEN; ponowne potwierdzenie → VALIDATION', async () => {
    const assignment = await assign(laptop.id, anna.id);
    await expect(confirmReceipt(actorOf(marek), assignment.id)).rejects.toMatchObject(code('FORBIDDEN'));
    // Technik, który wydał sprzęt, też nie potwierdza za odbiorcę.
    await expect(confirmReceipt(tech, assignment.id)).rejects.toMatchObject(code('FORBIDDEN'));

    await confirmReceipt(actorOf(anna), assignment.id);
    await expect(confirmReceipt(actorOf(anna), assignment.id)).rejects.toMatchObject(code('VALIDATION'));
    await expect(reportReceiptDiscrepancy(actorOf(anna), assignment.id, 'brak zasilacza'))
      .rejects.toMatchObject(code('VALIDATION'));
    expect((await events(laptop.id)).map((e) => e.type)).toEqual(['ASSIGN', 'RECEIPT_CONFIRMED']);
  });

  it('zakończone przypisanie → VALIDATION', async () => {
    const assignment = await assign(laptop.id, anna.id);
    await transferEquipment(tech, {
      equipmentId: laptop.id, userId: marek.id, roomId: room214, offsite: false, conditionOut: 'sprawny',
    });
    await expect(confirmReceipt(actorOf(anna), assignment.id)).rejects.toMatchObject(code('VALIDATION'));
  });

  it('nieistniejące przypisanie → NOT_FOUND', async () => {
    await expect(confirmReceipt(actorOf(anna), 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('dwa jednoczesne potwierdzenia: jedno przechodzi, jeden wpis historii', async () => {
    const assignment = await assign(laptop.id, anna.id);
    const results = await Promise.allSettled([
      confirmReceipt(actorOf(anna), assignment.id),
      confirmReceipt(actorOf(anna), assignment.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await events(laptop.id)).filter((e) => e.type === 'RECEIPT_CONFIRMED')).toHaveLength(1);
  });

  it('AUDITOR → FORBIDDEN', async () => {
    const assignment = await assign(laptop.id, anna.id);
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(confirmReceipt(auditor, assignment.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('reportReceiptDiscrepancy', () => {
  it('niezgodność wymaga opisu', async () => {
    const assignment = await assign(laptop.id, anna.id);
    await expect(reportReceiptDiscrepancy(actorOf(anna), assignment.id, '   '))
      .rejects.toMatchObject(code('VALIDATION'));
    await expect(reportReceiptDiscrepancy(actorOf(anna), assignment.id, 'x'.repeat(501)))
      .rejects.toMatchObject(code('VALIDATION'));
    const unchanged = await prisma.assignment.findUniqueOrThrow({ where: { id: assignment.id } });
    expect(unchanged.confirmation).toBe('PENDING');
  });

  it('zapisuje niezgodność z opisem i wpis historii; sprzęt bez zmian', async () => {
    const assignment = await assign(laptop.id, anna.id);
    const result = await reportReceiptDiscrepancy(actorOf(anna), assignment.id, '  brak zasilacza ');
    expect(result).toMatchObject({ confirmation: 'DISCREPANCY', confirmationNote: 'brak zasilacza' });

    const history = await events(laptop.id);
    expect(history.map((e) => e.type)).toEqual(['ASSIGN', 'RECEIPT_DISCREPANCY']);
    expect(history[1]).toMatchObject({
      actorId: anna.id,
      after: { confirmation: 'DISCREPANCY' },
      context: { assignmentId: assignment.id, reason: 'brak zasilacza' },
    });
    const equipment = await prisma.equipment.findUniqueOrThrow({ where: { id: laptop.id } });
    expect(equipment).toMatchObject({ status: 'ASSIGNED', holderId: anna.id });
  });

  it('cudze przypisanie → FORBIDDEN', async () => {
    const assignment = await assign(laptop.id, anna.id);
    await expect(reportReceiptDiscrepancy(actorOf(marek), assignment.id, 'nie moje'))
      .rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getMyTasks', () => {
  it('oczekujące potwierdzenie odbioru jest zadaniem, dopóki trwa i nie zostało rozstrzygnięte', async () => {
    const assignment = await assign(laptop.id, anna.id);
    expect(await getMyTasks(actorOf(anna))).toEqual([
      {
        kind: 'CONFIRM_RECEIPT',
        assignmentId: assignment.id,
        equipmentId: laptop.id,
        equipmentName: 'Laptop Dell',
        inventoryNumber: laptop.inventoryNumber,
        protocolNumber: assignment.protocolNumber,
      },
    ]);
    expect(await getMyTasks(actorOf(marek))).toEqual([]);

    await confirmReceipt(actorOf(anna), assignment.id);
    expect(await getMyTasks(actorOf(anna))).toEqual([]);
  });

  it('zakończone przypisanie nie zostawia zadania', async () => {
    await assign(laptop.id, anna.id);
    await returnEquipment(tech, { equipmentId: laptop.id, conditionIn: 'sprawny' });
    expect(await getMyTasks(actorOf(anna))).toEqual([]);
  });

  it('członkostwo w otwartej sesji i zgoda na potwierdzenie zdalne są zadaniami', async () => {
    const assignment = await assign(laptop.id, anna.id);
    await confirmReceipt(actorOf(anna), assignment.id);
    const admin = await makeUser({ role: 'ADMIN' });
    const open = await prisma.inventorySession.create({
      data: {
        name: 'Listopad 2026', scope: 'ROOMS', createdById: tech.id,
        members: { create: { userId: anna.id } },
        expected: {
          create: {
            equipmentId: laptop.id, expectedRoomId: room214, holderId: anna.id, optional: false,
            remoteGrantedById: admin.id,
          },
        },
      },
    });
    await prisma.inventorySession.create({
      data: {
        name: 'Zamknięta', scope: 'ROOMS', createdById: tech.id, status: 'CLOSED', closedAt: new Date(),
        members: { create: { userId: anna.id } },
        expected: {
          create: {
            equipmentId: laptop.id, expectedRoomId: room214, holderId: anna.id, optional: false,
            remoteGrantedById: admin.id,
          },
        },
      },
    });

    expect(await getMyTasks(actorOf(anna))).toEqual([
      { kind: 'REMOTE_CONFIRM', sessionId: open.id, equipmentId: laptop.id, equipmentName: 'Laptop Dell', inventoryNumber: laptop.inventoryNumber },
      { kind: 'SESSION_MEMBER', sessionId: open.id, name: 'Listopad 2026' },
    ]);

    // Po rozstrzygnięciu pozycji zadanie potwierdzenia zdalnego znika.
    await prisma.expectedItem.updateMany({ where: { sessionId: open.id }, data: { outcome: 'MATCH_REMOTE' } });
    expect((await getMyTasks(actorOf(anna))).map((t) => t.kind)).toEqual(['SESSION_MEMBER']);
  });

  it('osoba z zewnątrz widzi tylko swoje sesje', async () => {
    const auditor = await makeUser({ role: 'AUDITOR' });
    const session = await prisma.inventorySession.create({
      data: { name: 'Spis', scope: 'ROOMS', createdById: tech.id, members: { create: { userId: auditor.id } } },
    });
    expect(await getMyTasks(actorOf(auditor))).toEqual([
      { kind: 'SESSION_MEMBER', sessionId: session.id, name: 'Spis' },
    ]);
  });
});
