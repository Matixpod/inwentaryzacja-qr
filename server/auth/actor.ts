import type { Role } from '@prisma/client';

/** Zalogowana osoba w postaci używanej przez serwisy. Rola i aktywność pochodzą z lokalnej bazy. */
export type Actor = {
  id: string;
  role: Role;
  isActive: boolean;
  departmentId: string | null;
};
