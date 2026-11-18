import type { Mobility, PrismaClient, Role } from '@prisma/client';
import { recordEvents } from '../server/audit/record';
import type { Actor } from '../server/auth/actor';
import { createBuilding, createCategory, createDepartment, createRoom } from '../server/services/dictionaries';
import { resolveDiscrepancy, getDiscrepancyReport } from '../server/services/discrepancies';
import {
  assignEquipment, disposeEquipment, installEquipment, retireEquipment,
} from '../server/services/equipment-ops';
import { commitImport } from '../server/services/import';
import { confirmReceipt, reportReceiptDiscrepancy } from '../server/services/my-equipment';
import { scanInSession } from '../server/services/scanning';
import { closeSession, createSession } from '../server/services/sessions';
import { acceptTicket, closeTicket, createTicket, startRepair } from '../server/services/tickets';

// Dane demonstracyjne małej firmy IT (plan, zadanie 23). Sprzęt powstaje przez
// import, a każda dalsza zmiana przez te same serwisy co w aplikacji, dzięki
// czemu historia, protokoły i stany są spójne z regułami systemu.
//
// Skrypt jest bezpieczny do ponownego uruchomienia: gdy dane demo już są,
// niczego nie zmienia. Rejestru zdarzeń nie da się wyczyścić (wyzwalacze),
// więc pełne odtworzenie danych oznacza nową, pustą bazę.

const DOMAIN = process.env.DEMO_EMAIL_DOMAIN ?? 'demo.example';
const email = (local: string) => `${local}@${DOMAIN}`;

/** Deterministyczny generator: dane demo są przy każdym uruchomieniu takie same. */
function createRandom(seedValue: number) {
  let state = seedValue;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEPARTMENTS = ['Programiści', 'Administracja', 'Księgowość', 'Wsparcie IT'];

const CATEGORIES: { name: string; mobility: Mobility; count: number; models: string[]; value: [number, number]; serial: boolean }[] = [
  { name: 'Laptopy', mobility: 'MOBILE', count: 80, models: ['Dell Latitude 7440', 'Dell Latitude 5450', 'Lenovo ThinkPad T14', 'HP EliteBook 840', 'Apple MacBook Pro 14'], value: [3800, 9500], serial: true },
  { name: 'Telefony', mobility: 'MOBILE', count: 40, models: ['Samsung Galaxy A55', 'Apple iPhone 15', 'Google Pixel 8a'], value: [1500, 4500], serial: true },
  { name: 'Projektory', mobility: 'MOBILE', count: 8, models: ['Epson EB-W51', 'BenQ MW560'], value: [1800, 3200], serial: true },
  { name: 'Monitory', mobility: 'STATIONARY', count: 90, models: ['Dell U2723QE', 'LG 27UP850', 'Samsung S27A600', 'iiyama ProLite XUB2792'], value: [700, 2600], serial: false },
  { name: 'Komputery PC', mobility: 'STATIONARY', count: 40, models: ['Dell OptiPlex 7010', 'HP ProDesk 400', 'Lenovo ThinkCentre M70q'], value: [2500, 5200], serial: true },
  { name: 'Drukarki', mobility: 'STATIONARY', count: 12, models: ['HP LaserJet Pro M404', 'Brother HL-L2350', 'Canon i-SENSYS MF453'], value: [600, 2400], serial: true },
  { name: 'Sprzęt sieciowy', mobility: 'STATIONARY', count: 30, models: ['Ubiquiti UniFi Switch 24', 'MikroTik hEX S', 'Ubiquiti UniFi AP U6', 'Cisco CBS250-24T'], value: [300, 3900], serial: true },
];
const PREFIX: Record<string, string> = {
  Laptopy: 'LAP', Telefony: 'TEL', Projektory: 'PRJ', Monitory: 'MON', 'Komputery PC': 'PC', Drukarki: 'DRK', 'Sprzęt sieciowy': 'NET',
};

const ROOMS: Record<string, string[]> = {
  'Biurowiec A': ['1.01 Recepcja', '1.02 Sala konferencyjna', '1.03', '1.04', '2.14', '2.15', '2.16', '2.17 Serwerownia'],
  'Biurowiec B': ['0.01 Sala szkoleniowa', '0.02', '1.10', '1.11', '1.12', '1.13 Sala konferencyjna'],
};

const FIRST = ['Anna', 'Marek', 'Katarzyna', 'Piotr', 'Agnieszka', 'Tomasz', 'Magdalena', 'Paweł', 'Joanna', 'Michał', 'Ewa', 'Krzysztof', 'Monika', 'Łukasz', 'Zofia', 'Jakub', 'Natalia', 'Adam', 'Barbara'];
const LAST = ['Kowalska', 'Nowak', 'Wiśniewska', 'Wójcik', 'Kamińska', 'Lewandowski', 'Zielińska', 'Szymański', 'Woźniak', 'Dąbrowski', 'Kozłowska', 'Jankowski', 'Mazur', 'Krawczyk', 'Piotrowska', 'Grabowski', 'Pawłowska', 'Michalski', 'Żak'];

/** „Żółć Łukasz” → „zolc.lukasz”: adres bez polskich znaków. */
const ascii = (text: string) =>
  text.toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');

type DemoUser = { id: string; role: Role; departmentId: string | null };
const actorOf = (u: DemoUser): Actor => ({ id: u.id, role: u.role, isActive: true, departmentId: u.departmentId });

export async function seed(prisma: PrismaClient): Promise<void> {
  if (await prisma.user.findUnique({ where: { email: email('admin') }, select: { id: true } })) {
    console.log('Dane demonstracyjne już istnieją: nic do zrobienia.');
    return;
  }
  const random = createRandom(20261118);
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];

  // --- Administrator demo: wykonawca wszystkich operacji ------------------------------------
  const adminUser = await prisma.user.create({
    data: { email: email('admin'), firstName: 'Adam', lastName: 'Administrator', role: 'ADMIN' },
  });
  const admin = actorOf(adminUser);

  // --- Słowniki -----------------------------------------------------------------------------
  const departments = new Map<string, string>();
  for (const name of DEPARTMENTS) departments.set(name, (await createDepartment(admin, { name })).id);
  const rooms = new Map<string, string>();
  for (const [building, names] of Object.entries(ROOMS)) {
    const b = await createBuilding(admin, { name: building });
    for (const name of names) rooms.set(`${building} / ${name}`, (await createRoom(admin, { name, buildingId: b.id })).id);
  }
  for (const c of CATEGORIES) await createCategory(admin, { name: c.name, mobility: c.mobility });
  const office = [...rooms.entries()].filter(([name]) => !/Sala|Serwerownia|Recepcja/.test(name)).map(([, id]) => id);
  const meetingRooms = [...rooms.entries()].filter(([name]) => /Sala/.test(name)).map(([, id]) => id);
  const serverRoom = rooms.get('Biurowiec A / 2.17 Serwerownia') as string;
  const room214 = rooms.get('Biurowiec A / 2.14') as string;
  const room215 = rooms.get('Biurowiec A / 2.15') as string;

  // --- Osoby: 2 Techników, 37 Użytkowników, 1 nieaktywna osoba z zewnątrz ---------------------
  const people: { email: string; firstName: string; lastName: string; role: Role; departmentId: string | null; isActive: boolean; company?: string }[] = [
    { email: email('technik'), firstName: 'Tomasz', lastName: 'Technik', role: 'TECHNICIAN', departmentId: departments.get('Wsparcie IT') as string, isActive: true },
    { email: email('technik2'), firstName: 'Teresa', lastName: 'Serwisowa', role: 'TECHNICIAN', departmentId: departments.get('Wsparcie IT') as string, isActive: true },
    { email: email('uzytkownik'), firstName: 'Urszula', lastName: 'Użytkownik', role: 'USER', departmentId: departments.get('Księgowość') as string, isActive: true },
    { email: email('audytor'), firstName: 'Aleksander', lastName: 'Audytor', role: 'AUDITOR', departmentId: null, isActive: false, company: 'Spis i Audyt sp. z o.o.' },
  ];
  for (let i = 0; i < 36; i += 1) {
    const firstName = FIRST[i % FIRST.length];
    const lastName = LAST[(i * 7 + 3) % LAST.length];
    people.push({
      email: email(`${ascii(firstName)}.${ascii(lastName)}${i >= FIRST.length ? i : ''}`),
      firstName, lastName, role: 'USER',
      departmentId: departments.get(DEPARTMENTS[i % 3]) as string, // Wsparcie IT to technicy
      isActive: true,
    });
  }
  await prisma.user.createMany({ data: people });
  const users = await prisma.user.findMany({ where: { email: { in: people.map((p) => p.email) } }, orderBy: { email: 'asc' } });
  await recordEvents(prisma, users.map((u) => ({
    actorId: admin.id, type: 'USER_INVITED' as const, entityType: 'USER' as const, entityId: u.id,
    after: { email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role, departmentId: u.departmentId },
  })));
  const tech = actorOf(users.find((u) => u.email === email('technik')) as DemoUser);
  const employees = users.filter((u) => u.role === 'USER');
  const demoUser = employees.find((u) => u.email === email('uzytkownik')) as (typeof employees)[number];

  // --- Sprzęt: 300 sztuk jednym importem ------------------------------------------------------
  const lines = ['numer_inwentarzowy;numer_seryjny;nazwa;kategoria;data_zakupu;wartosc;budynek;pomieszczenie'];
  for (const c of CATEGORIES) {
    for (let i = 1; i <= c.count; i += 1) {
      const number = `${PREFIX[c.name]}/${2023 + (i % 4)}/${String(i).padStart(4, '0')}`;
      const serial = c.serial ? `SN-${PREFIX[c.name]}-${String(100000 + Math.floor(random() * 899999))}` : '';
      const value = (c.value[0] + Math.floor(random() * (c.value[1] - c.value[0]))).toFixed(2).replace('.', ',');
      const date = `${String(1 + Math.floor(random() * 28)).padStart(2, '0')}.${String(1 + Math.floor(random() * 12)).padStart(2, '0')}.${2023 + (i % 4)}`;
      lines.push(`${number};${serial};${pick(c.models)};${c.name};${date};${value};;`);
    }
  }
  await commitImport(admin, Buffer.from(lines.join('\r\n'), 'utf8'), 'dane-demo.csv');
  const byCategory = async (name: string) =>
    prisma.equipment.findMany({ where: { category: { name } }, orderBy: { inventoryNumber: 'asc' }, select: { id: true } });
  const [laptops, phones, projectors, monitors, computers, printers, network] = await Promise.all(
    ['Laptopy', 'Telefony', 'Projektory', 'Monitory', 'Komputery PC', 'Drukarki', 'Sprzęt sieciowy'].map(byCategory),
  );

  // --- Wydania: każdy pracownik ma laptop, część także telefon, monitor i komputer ------------
  const assignments: { id: string; userId: string }[] = [];
  const hand = async (equipmentId: string, user: DemoUser, roomId: string | undefined, offsite = false) => {
    const a = await assignEquipment(tech, { equipmentId, userId: user.id, roomId, offsite, conditionOut: 'sprawny, komplet' });
    assignments.push({ id: a.id, userId: user.id });
  };
  const homeRoom = new Map(employees.map((u, i) => [u.id, office[i % office.length]]));
  for (const [i, user] of employees.entries()) {
    // Pięć laptopów wydanych do pracy poza siedzibą.
    await hand(laptops[i].id, user, i < 5 ? undefined : homeRoom.get(user.id), i < 5);
    if (i < 30) await hand(phones[i].id, user, homeRoom.get(user.id));
    if (i < 35) await hand(monitors[i].id, user, homeRoom.get(user.id));
    if (i >= 5 && i < 33) await hand(computers[i].id, user, homeRoom.get(user.id));
  }
  // Drugi laptop u programistów (sprzęt testowy).
  for (let i = 0; i < 12; i += 1) await hand(laptops[40 + i].id, employees[(i * 3) % employees.length], homeRoom.get(employees[(i * 3) % employees.length].id));

  // --- Sprzęt wspólny: w użyciu, bez posiadacza ----------------------------------------------
  for (const [i, p] of projectors.slice(0, 6).entries()) await installEquipment(tech, { equipmentId: p.id, roomId: meetingRooms[i % meetingRooms.length] });
  for (const [i, p] of printers.slice(0, 10).entries()) await installEquipment(tech, { equipmentId: p.id, roomId: office[i % office.length] });
  for (const n of network.slice(0, 25)) await installEquipment(tech, { equipmentId: n.id, roomId: serverRoom });
  for (const [i, m] of monitors.slice(40, 52).entries()) await installEquipment(tech, { equipmentId: m.id, roomId: meetingRooms[i % meetingRooms.length] });

  // --- Potwierdzenia odbioru: większość potwierdzona, dwie niezgodności, reszta czeka ---------
  for (const [i, a] of assignments.entries()) {
    const user = actorOf(users.find((u) => u.id === a.userId) as DemoUser);
    if (i === 7 || i === 23) await reportReceiptDiscrepancy(user, a.id, i === 7 ? 'brak zasilacza w zestawie' : 'pęknięta obudowa');
    else if (i % 6 !== 0) await confirmReceipt(user, a.id);
  }

  // --- Likwidacja: trzy sztuki wycofane, dwie z nich zlikwidowane -----------------------------
  for (const m of monitors.slice(85, 88)) await retireEquipment(tech, m.id);
  for (const m of monitors.slice(85, 87)) await disposeEquipment(admin, m.id);

  // --- Zamknięta sesja inwentaryzacyjna pokoju 2.14 z różnicami -------------------------------
  // Dwie drukarki dla scenariusza „w innym pomieszczeniu” i jedna rzecz, której nikt nie znajdzie.
  await installEquipment(tech, { equipmentId: printers[10].id, roomId: room214 });
  await installEquipment(tech, { equipmentId: printers[11].id, roomId: room215 });
  const team = employees.filter((u) => homeRoom.get(u.id) !== room214).slice(0, 2);
  const session = await createSession(tech, {
    name: 'Pokoje 2.14 i 2.15, przegląd kwartalny', scope: 'ROOMS', roomIds: [room214, room215], memberIds: team.map((u) => u.id),
  });
  const expected = await prisma.expectedItem.findMany({
    where: { sessionId: session.id }, include: { equipment: { select: { id: true, qrCode: true, holderId: true } } },
    orderBy: { equipment: { inventoryNumber: 'asc' } },
  });
  const scanner = (holderId: string | null) => actorOf(team.find((u) => u.id !== holderId) as DemoUser);
  let skipped = 0;
  for (const item of expected) {
    const e = item.equipment;
    // Jedna pozycja obowiązkowa pominięta (brak), drukarka z 2.15 znaleziona w 2.14, jedna wpisana ręcznie.
    if (!item.optional && skipped === 0 && e.id !== printers[10].id && e.id !== printers[11].id) {
      skipped += 1;
      continue;
    }
    const roomId = e.id === printers[11].id ? room214 : item.expectedRoomId;
    await scanInSession(scanner(e.holderId), session.id, { rawText: e.qrCode, roomId, manual: false });
  }
  // Nadwyżka: projektor z sali konferencyjnej zostawiony w 2.14; do tego kod spoza systemu.
  const stray = await prisma.equipment.findUniqueOrThrow({ where: { id: projectors[0].id }, select: { qrCode: true } });
  await scanInSession(actorOf(team[0]), session.id, { rawText: stray.qrCode, roomId: room214, manual: false });
  await scanInSession(actorOf(team[0]), session.id, { rawText: 'WIFI:S:Biuro-Goscie;T:WPA;;', roomId: room214, manual: false });
  await closeSession(tech, session.id);
  const report = await getDiscrepancyReport(tech, session.id);
  const moved = report.lines.find((l) => l.kind === 'OTHER_ROOM');
  if (moved) await resolveDiscrepancy(tech, { sessionId: session.id, target: moved.target, action: 'UPDATE_LOCATION' });

  // --- Zgłoszenia w różnych etapach ---------------------------------------------------------
  const own = async (user: DemoUser, n: number) =>
    (await prisma.equipment.findMany({ where: { holderId: user.id, status: 'ASSIGNED' }, orderBy: { inventoryNumber: 'asc' } }))[n];
  const reporterA = employees[10];
  const reporterB = employees[11];
  const reporterC = employees[12];
  const reporterD = employees[13];
  // 1. nowe (czeka na przyjęcie)
  await createTicket(actorOf(demoUser), { equipmentId: (await own(demoUser, 0)).id, type: 'FAILURE', description: 'Laptop wyłącza się po kilku minutach pracy na baterii.' });
  // 2. przyjęte
  const accepted = await createTicket(actorOf(reporterA), { equipmentId: (await own(reporterA, 0)).id, type: 'FAILURE', description: 'Nie działa klawisz Enter.' });
  await acceptTicket(tech, accepted.id);
  // 3. w realizacji: sprzęt w naprawie
  const repair = await createTicket(actorOf(reporterB), { equipmentId: (await own(reporterB, 0)).id, type: 'FAILURE', description: 'Pęknięta matryca po upadku.' });
  await acceptTicket(tech, repair.id);
  await startRepair(tech, repair.id);
  // 4. zamknięte: naprawiony
  const done = await createTicket(actorOf(reporterC), { equipmentId: (await own(reporterC, 1)).id, type: 'FAILURE', description: 'Telefon nie ładuje się z oryginalnej ładowarki.' });
  await acceptTicket(tech, done.id);
  await startRepair(tech, done.id);
  await closeTicket(tech, done.id, 'REPAIRED');
  // 5. zaginięcie przyjęte: sprzęt zagubiony
  const lost = await createTicket(actorOf(reporterD), { equipmentId: (await own(reporterD, 1)).id, type: 'LOSS', description: 'Telefon zostawiony w taksówce, firma przewozowa go nie znalazła.' });
  await acceptTicket(tech, lost.id);

  console.log('Dane demonstracyjne gotowe: 300 sztuk sprzętu, 41 osób, 5 zgłoszeń, 1 sesja inwentaryzacyjna.');
}

// Uruchomienie z wiersza poleceń: `npm run db:seed`.
if (process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/seed.ts')) {
  void (async () => {
    // Dane demo zakładają m.in. profil Admina: zawsze wymagają świadomej zgody, na każdej bazie.
    // Profile nie mają kont Auth0; łączy je dopiero scripts/create-demo-auth0-users.ts.
    if (process.env.SEED_DEMO !== '1') {
      console.error('Odmowa: ustaw SEED_DEMO=1, żeby założyć dane demonstracyjne na tej bazie.');
      process.exit(1);
    }
    const { prisma } = await import('../server/db');
    const { setIdentityProvider } = await import('../server/auth/identity');
    // Dane demo nie zakładają ani nie blokują kont w Auth0.
    setIdentityProvider({
      inviteUser: async () => { throw new Error('Seed nie wysyła zaproszeń'); },
      setRole: async () => {},
      block: async () => {},
      unblock: async () => {},
    });
    try {
      await seed(prisma);
    } finally {
      await prisma.$disconnect();
    }
  })();
}
