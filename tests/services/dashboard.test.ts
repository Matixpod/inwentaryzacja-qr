import type { User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { getDashboard } from '@/server/services/dashboard';
import { assignEquipment, installEquipment } from '@/server/services/equipment-ops';
import { reportReceiptDiscrepancy } from '@/server/services/my-equipment';
import { scanInSession } from '@/server/services/scanning';
import { closeSession, createSession } from '@/server/services/sessions';
import { acceptTicket, createTicket, startRepair } from '@/server/services/tickets';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeCategory, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let admin: Actor;
let tech: Actor;
let anna: User; // Księgowość
let marek: User; // Programiści
let tomek: User; // bez działu, zespół spisowy
let room102: string;
let laptopId: string;
let projectorId: string;

beforeEach(async () => {
  await resetDb();
  setIdentityProvider(new FakeIdentityProvider());
  const accounting = await makeDepartment({ name: 'Księgowość' });
  const developers = await makeDepartment({ name: 'Programiści' });
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska', departmentId: accounting.id });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak', departmentId: developers.id });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik' });
  room102 = (await makeRoom({ name: '1.02' })).id;
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;

  const laptop = await makeEquipment({ categoryId: mobile, name: 'Laptop Anny', value: '5000.00' });
  const laptop2 = await makeEquipment({ categoryId: mobile, name: 'Laptop Marka', value: '4000.00' });
  const phone = await makeEquipment({ categoryId: mobile, name: 'Telefon Marka', value: '1500.50' });
  const projector = await makeEquipment({ name: 'Projektor', value: '3000.00' });
  await makeEquipment({ name: 'Monitor zapasowy', value: '1000.50' }); // IN_STOCK
  await makeEquipment({ name: 'Bez wartości' }); // IN_STOCK, value null
  await makeEquipment({ name: 'Zlikwidowany', status: 'DISPOSED', value: '999.00' });
  await makeEquipment({ name: 'Zagubiony', status: 'LOST', value: '100.00' });
  await makeEquipment({ name: 'Do likwidacji', status: 'TO_DISPOSE', value: '50.00' });
  laptopId = laptop.id;
  projectorId = projector.id;
  const hand = (equipmentId: string, userId: string) =>
    assignEquipment(tech, { equipmentId, userId, roomId: room102, offsite: false, conditionOut: 'ok' });
  await hand(laptop.id, anna.id);
  await hand(laptop2.id, marek.id);
  await hand(phone.id, marek.id);
  await installEquipment(tech, { equipmentId: projector.id, roomId: room102 });
});

describe('getDashboard: USER', () => {
  it('USER nie dostaje żadnych statystyk globalnych', async () => {
    const d = await getDashboard(actorOf(anna));
    expect(d).not.toHaveProperty('stats');
    expect(d).not.toHaveProperty('recentEvents');
    expect(d.role).toBe('USER');
  });

  it('własny sprzęt, zgłoszenia i zadania', async () => {
    const ticket = await createTicket(actorOf(anna), { equipmentId: laptopId, type: 'FAILURE', description: 'x' });
    const d = await getDashboard(actorOf(anna));
    if (d.role !== 'USER') throw new Error('rola');
    expect(d.items.map((i) => i.name)).toEqual(['Laptop Anny']);
    expect(d.tickets.map((t) => t.number)).toEqual([ticket.number]);
    expect(d.tasks).toMatchObject([{ kind: 'CONFIRM_RECEIPT', equipmentName: 'Laptop Anny' }]);
  });
});

describe('getDashboard: statystyki globalne', () => {
  it('free liczy tylko IN_STOCK — projektor W użyciu nie jest wolny', async () => {
    const d = await getDashboard(admin);
    if (d.role !== 'ADMIN') throw new Error('rola');
    // 9 egzemplarzy, bez zlikwidowanego.
    expect(d.stats.total).toBe(8);
    expect(d.stats.free).toBe(2);
    expect((await prisma.equipment.findUniqueOrThrow({ where: { id: projectorId } })).status).toBe('IN_USE');
  });

  it('sprzęt per dział: według działu posiadacza, reszta jako „Bez działu”', async () => {
    const d = await getDashboard(tech);
    if (d.role !== 'TECHNICIAN') throw new Error('rola');
    expect(d.stats.byDepartment.map((x) => [x.department, x.count])).toEqual([
      ['Bez działu', 5], ['Programiści', 2], ['Księgowość', 1],
    ]);
    expect(d.stats.byDepartment.find((x) => x.department === 'Programiści')?.departmentId).toEqual(expect.any(String));
    expect(d.stats.byDepartment.find((x) => x.department === 'Bez działu')?.departmentId).toBeNull();
  });
});

describe('getDashboard: ADMIN', () => {
  it('zagubione, do likwidacji, wartość per dział i ostatnie zdarzenia', async () => {
    const d = await getDashboard(admin);
    if (d.role !== 'ADMIN') throw new Error('rola');
    expect(d).toMatchObject({ lost: 1, toDispose: 1 });
    expect(d.valueByDepartment).toEqual([
      { department: 'Programiści', value: '5500.50' },
      { department: 'Księgowość', value: '5000.00' },
      // 3000 + 1000,50 + 100 + 50; zlikwidowany pominięty.
      { department: 'Bez działu', value: '4150.50' },
    ]);
    expect(d.recentEvents).toHaveLength(4);
    expect(d.recentEvents[0]).toMatchObject({ type: 'INSTALL', label: 'Instalacja' });
    expect(d).not.toHaveProperty('ticketsByStage');
  });

  it('krok zgłoszenia jest w ostatnich zdarzeniach raz, nie dwa razy', async () => {
    // Zgłoszenie zapisuje wpis w historii zgłoszenia i w historii sprzętu: na pulpicie wystarczy jeden.
    await createTicket(actorOf(anna), { equipmentId: laptopId, type: 'FAILURE', description: 'x' });
    const d = await getDashboard(admin);
    if (d.role !== 'ADMIN') throw new Error('rola');
    expect(d.recentEvents.filter((e) => e.type === 'TICKET_CREATED')).toHaveLength(1);
  });

  it('najwyżej 10 ostatnich zdarzeń', async () => {
    for (let i = 0; i < 12; i += 1) await makeDepartment();
    await prisma.auditEvent.createMany({
      data: Array.from({ length: 12 }, (_, i) => ({ type: 'ADMIN_CHANGE' as const, entityType: 'DEPARTMENT' as const, entityId: `d${i}` })),
    });
    const d = await getDashboard(admin);
    if (d.role !== 'ADMIN') throw new Error('rola');
    expect(d.recentEvents).toHaveLength(10);
  });
});

describe('getDashboard: TECHNICIAN', () => {
  it('Technik widzi niepotwierdzone przypisania i niezgodności', async () => {
    const assignment = await prisma.assignment.findFirstOrThrow({ where: { userId: anna.id } });
    await reportReceiptDiscrepancy(actorOf(anna), assignment.id, 'brak zasilacza');
    const d = await getDashboard(tech);
    if (d.role !== 'TECHNICIAN') throw new Error('rola');
    expect(d.unconfirmedAssignments).toBe(2); // dwa przypisania Marka
    expect(d.discrepancies).toBe(1);
  });

  it('zgłoszenia według etapu i sprzęt w naprawie', async () => {
    const a = await createTicket(actorOf(anna), { equipmentId: laptopId, type: 'FAILURE', description: 'x' });
    await createTicket(tech, { equipmentId: projectorId, type: 'LOSS', description: 'x' });
    await acceptTicket(tech, a.id);
    await startRepair(tech, a.id);
    const d = await getDashboard(tech);
    if (d.role !== 'TECHNICIAN') throw new Error('rola');
    expect(d.ticketsByStage).toEqual({ NEW: 1, ACCEPTED: 0, IN_PROGRESS: 1, CLOSED: 0 });
    expect(d.inRepair).toBe(1);
    expect(d).not.toHaveProperty('valueByDepartment');
  });

  it('otwarte sesje z postępem i braki z ostatnich sesji', async () => {
    const chair = await makeEquipment({ name: 'Fotel' });
    await installEquipment(tech, { equipmentId: chair.id, roomId: room102 });
    const session = await createSession(tech, { name: 'Sala 1.02', scope: 'ROOMS', roomIds: [room102], memberIds: [tomek.id] });
    const projector = await prisma.equipment.findUniqueOrThrow({ where: { id: projectorId } });
    await scanInSession(actorOf(tomek), session.id, { rawText: projector.qrCode, roomId: room102, manual: false });

    const open = await getDashboard(tech);
    if (open.role !== 'TECHNICIAN') throw new Error('rola');
    // Obowiązkowe: projektor i fotel; trzy urządzenia mobilne z posiadaczem są nieobowiązkowe.
    expect(open.openSessions).toEqual([{ id: session.id, name: 'Sala 1.02', counted: 1, mandatory: 2 }]);
    expect(open.recentMissing).toBe(0);

    await closeSession(tech, session.id);
    const closed = await getDashboard(tech);
    if (closed.role !== 'TECHNICIAN') throw new Error('rola');
    expect(closed.openSessions).toEqual([]);
    expect(closed.recentMissing).toBe(1); // fotel

    // Sesja zamknięta dawno temu nie liczy się do „ostatnich”.
    await prisma.inventorySession.update({ where: { id: session.id }, data: { closedAt: new Date('2020-01-01') } });
    const old = await getDashboard(tech);
    if (old.role !== 'TECHNICIAN') throw new Error('rola');
    expect(old.recentMissing).toBe(0);
  });

  it('własne zadania obsługi są na pulpicie', async () => {
    await assignEquipment(admin, {
      equipmentId: (await makeEquipment({ name: 'Laptop Technika' })).id, userId: tech.id, roomId: room102, offsite: false, conditionOut: 'ok',
    });
    const d = await getDashboard(tech);
    if (d.role !== 'TECHNICIAN') throw new Error('rola');
    expect(d.tasks).toMatchObject([{ kind: 'CONFIRM_RECEIPT', equipmentName: 'Laptop Technika' }]);
  });
});

describe('getDashboard: AUDITOR', () => {
  it('AUDITOR widzi tylko swoje sesje', async () => {
    const auditor = await makeUser({ role: 'AUDITOR' });
    const other = await makeUser({ role: 'AUDITOR' });
    const roomB = (await makeRoom({ name: 'B' })).id;
    await installEquipment(tech, { equipmentId: (await makeEquipment()).id, roomId: roomB });
    const mine = await createSession(tech, { name: 'Moja', scope: 'ROOMS', roomIds: [room102], memberIds: [auditor.id] });
    await createSession(tech, { name: 'Cudza', scope: 'ROOMS', roomIds: [roomB], memberIds: [other.id] });

    const d = await getDashboard(actorOf(auditor));
    expect(d).toEqual({ role: 'AUDITOR', sessions: [{ id: mine.id, name: 'Moja', status: 'OPEN' }] });
  });

  it('nieaktywne konto → FORBIDDEN', async () => {
    await expect(getDashboard({ ...actorOf(anna), isActive: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
