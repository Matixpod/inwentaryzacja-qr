import { Prisma, type EquipmentStatus, type Role } from '@prisma/client';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { ROLE_LABELS, STATUS_LABELS } from '@/server/domain/labels';
import { caseVariants } from '@/server/text-search';

// Wyszukiwarka globalna (projekt systemu, §12): sprzęt, osoby, pomieszczenia.
// Dopasowanie fragmentu (ILIKE) albo podobieństwa trigramowego (pg_trgm),
// dzięki czemu literówka w nazwie nie ukrywa wyniku. Tekst użytkownika trafia
// do zapytań wyłącznie jako parametr.

export type Hit = { id: string; label: string; sublabel: string; href: string };
export type SearchResult = { equipment: Hit[]; users: Hit[]; rooms: Hit[] };

const LIMIT = 10;
const MAX_WORDS = 6;
const MAX_LENGTH = 100;
/** Podobieństwo słowa do fragmentu tekstu, od którego uznajemy literówkę za trafienie. */
const SIMILARITY = 0.3;
/**
 * Podobieństwo stosujemy tylko do słów z samych liter, co najmniej czteroznakowych.
 * Krótkie słowa („7”, „hp”), numery i adresy e-mail dopasowujemy dosłownie:
 * inaczej „anna.kowalska@” znajdowałoby też Kowalczyka. Słowa z polskimi
 * literami też: w bazie z ustawieniem „C” rozszerzenie pg_trgm pomija litery
 * spoza ASCII („żółta” staje się „ta”), co dawałoby przypadkowe trafienia.
 */
const FUZZY_WORD = /^[a-z]{4,}$/i;

/** Znaki specjalne wzorca LIKE są dosłowne: „100%” szuka znaku procentu. */
const pattern = (word: string) => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Warunek dla jednego słowa: fragment którejś kolumny albo podobieństwo do kolumn z nazwą. */
function wordMatches(word: string, columns: Prisma.Sql[], fuzzyColumns: Prisma.Sql[]): Prisma.Sql {
  // Kilka zapisów słowa: wielkość polskich liter nie zależy wtedy od ustawień bazy.
  const like = columns.flatMap((column) =>
    caseVariants(word).map((variant) => Prisma.sql`${column} ILIKE ${pattern(variant)}`),
  );
  const fuzzy =
    FUZZY_WORD.test(word)
      ? fuzzyColumns.map((column) => Prisma.sql`word_similarity(${word}, ${column}) > ${SIMILARITY}`)
      : [];
  return Prisma.sql`(${Prisma.join([...like, ...fuzzy], ' OR ')})`;
}

/** Każde słowo zapytania musi pasować („dell 7” = „dell” i „7”). */
function allWords(words: string[], columns: Prisma.Sql[], fuzzyColumns: Prisma.Sql[]): Prisma.Sql {
  return Prisma.join(words.map((word) => wordMatches(word, columns, fuzzyColumns)), ' AND ');
}

export async function searchGlobal(actor: Actor, q: string): Promise<SearchResult> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const query = (typeof q === 'string' ? q : '').trim().slice(0, MAX_LENGTH);
  if (query.length < 2) return { equipment: [], users: [], rooms: [] };
  const words = query.split(/\s+/).slice(0, MAX_WORDS);

  const [equipment, users, rooms] = await Promise.all([
    prisma.$queryRaw<{ id: string; name: string; inventoryNumber: string; status: EquipmentStatus }[]>`
      SELECT e.id, e.name, e."inventoryNumber", e.status
      FROM "Equipment" e
      WHERE ${allWords(
        words,
        [Prisma.sql`e.name`, Prisma.sql`e."inventoryNumber"`, Prisma.sql`coalesce(e."serialNumber", '')`],
        [Prisma.sql`e.name`],
      )}
      ORDER BY (lower(e."inventoryNumber") = lower(${query})) DESC, word_similarity(${query}, e.name) DESC, e."inventoryNumber"
      LIMIT ${LIMIT}`,
    prisma.$queryRaw<{ id: string; firstName: string; lastName: string; role: Role; isActive: boolean; department: string | null }[]>`
      SELECT u.id, u."firstName", u."lastName", u.role, u."isActive", d.name AS department
      FROM "User" u LEFT JOIN "Department" d ON d.id = u."departmentId"
      WHERE ${allWords(
        words,
        [Prisma.sql`u."lastName"`, Prisma.sql`u."firstName"`, Prisma.sql`u.email`],
        [Prisma.sql`u."lastName"`, Prisma.sql`u."firstName"`],
      )}
      ORDER BY word_similarity(${query}, u."lastName" || ' ' || u."firstName") DESC, u."lastName", u."firstName"
      LIMIT ${LIMIT}`,
    prisma.$queryRaw<{ id: string; name: string; building: string | null }[]>`
      SELECT r.id, r.name, b.name AS building
      FROM "Room" r LEFT JOIN "Building" b ON b.id = r."buildingId"
      WHERE ${allWords(
        words,
        [Prisma.sql`r.name`, Prisma.sql`coalesce(b.name, '')`],
        [Prisma.sql`r.name`],
      )}
      ORDER BY word_similarity(${query}, r.name) DESC, r.name
      LIMIT ${LIMIT}`,
  ]);

  return {
    equipment: equipment.map((e) => ({
      id: e.id,
      label: e.name,
      sublabel: `${e.inventoryNumber} · ${STATUS_LABELS[e.status]}`,
      href: `/sprzet/${e.id}`,
    })),
    users: users.map((u) => ({
      id: u.id,
      label: `${u.firstName} ${u.lastName}`,
      sublabel: [ROLE_LABELS[u.role], u.department, u.isActive ? null : 'konto nieaktywne'].filter(Boolean).join(' · '),
      // Osoba nie ma własnej strony: prowadzimy do jej sprzętu.
      href: `/sprzet?osoba=${u.id}`,
    })),
    rooms: rooms.map((r) => ({
      id: r.id,
      label: r.name,
      sublabel: r.building ?? 'pomieszczenie systemowe',
      href: `/pomieszczenia/${r.id}`,
    })),
  };
}
