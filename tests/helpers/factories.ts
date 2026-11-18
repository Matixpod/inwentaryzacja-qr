import type {
  Building,
  Category,
  Department,
  Equipment,
  Prisma,
  Room,
  User,
} from '@prisma/client';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
let seq = 0;

/** Kolejny numer, unikalny w obrębie procesu testów. */
function next(): number {
  seq += 1;
  return seq;
}

/** Deterministyczny, poprawny kod QR (7 znaków alfabetu) dla danych testowych. */
function testCode(n: number): string {
  let code = '';
  for (let i = 0; i < 7; i += 1) {
    code = ALPHABET[n % ALPHABET.length] + code;
    n = Math.floor(n / ALPHABET.length);
  }
  return code;
}

export async function makeDepartment(over: Partial<Prisma.DepartmentUncheckedCreateInput> = {}): Promise<Department> {
  return prisma.department.create({ data: { name: `Dział ${next()}`, ...over } });
}

export async function makeBuilding(over: Partial<Prisma.BuildingUncheckedCreateInput> = {}): Promise<Building> {
  return prisma.building.create({ data: { name: `Budynek ${next()}`, ...over } });
}

export async function makeRoom(over: Partial<Prisma.RoomUncheckedCreateInput> = {}): Promise<Room> {
  const n = next();
  const buildingId = over.buildingId === undefined ? (await makeBuilding()).id : over.buildingId;
  return prisma.room.create({
    data: { name: `Pokój ${n}`, qrCode: testCode(n), ...over, buildingId },
  });
}

export async function makeCategory(over: Partial<Prisma.CategoryUncheckedCreateInput> = {}): Promise<Category> {
  return prisma.category.create({
    data: { name: `Kategoria ${next()}`, mobility: 'STATIONARY', ...over },
  });
}

export async function makeUser(over: Partial<Prisma.UserUncheckedCreateInput> = {}): Promise<User> {
  const n = next();
  return prisma.user.create({
    data: {
      auth0Id: `auth0|test-${n}`,
      email: `osoba${n}@firma.test`,
      firstName: 'Osoba',
      lastName: `Testowa${n}`,
      role: 'USER',
      ...over,
    },
  });
}

/** Sprzęt IN_STOCK w Magazynie, chyba że `over` mówi inaczej. */
export async function makeEquipment(over: Partial<Prisma.EquipmentUncheckedCreateInput> = {}): Promise<Equipment> {
  const n = next();
  const categoryId = over.categoryId ?? (await makeCategory()).id;
  return prisma.equipment.create({
    data: {
      inventoryNumber: `IT/TEST/${String(n).padStart(4, '0')}`,
      name: `Sprzęt ${n}`,
      roomId: 'room_warehouse',
      qrCode: testCode(n),
      ...over,
      categoryId,
    },
  });
}

export function actorOf(user: User): Actor {
  return {
    id: user.id,
    role: user.role,
    isActive: user.isActive,
    departmentId: user.departmentId,
  };
}
