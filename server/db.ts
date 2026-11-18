import { Prisma, PrismaClient } from '@prisma/client';

// W trybie deweloperskim Next.js przeładowuje moduły; bez tego każda zmiana
// kodu otwierałaby nową pulę połączeń.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

/** Klient wewnątrz `prisma.$transaction(async (tx) => …)`. */
export type Tx = Prisma.TransactionClient;
