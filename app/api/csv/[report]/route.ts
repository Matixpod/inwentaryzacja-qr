import type { NextRequest } from 'next/server';
import { getActor } from '@/server/auth/actor';
import type { Actor } from '@/server/auth/actor';
import { csvHeaders, toCsv, type CsvColumn } from '@/server/csv';
import { DomainError } from '@/server/domain/errors';
import { errorResponse } from '@/server/http';
import {
  COLUMNS, equipmentByDepartment, equipmentByPerson, equipmentHistoryRows, sessionRows, type Row,
} from '@/server/services/reports';

type Export = { rows: Row[]; columns: CsvColumn[]; fileName: string };

/** Nazwa zestawienia z adresu → dane. Uprawnienia sprawdza każdy serwis osobno. */
async function load(actor: Actor, report: string, request: NextRequest): Promise<Export> {
  if (report === 'by-department') {
    return { rows: await equipmentByDepartment(actor), columns: COLUMNS.byDepartment, fileName: 'sprzet-wg-dzialu.csv' };
  }
  if (report === 'by-person') {
    const userId = request.nextUrl.searchParams.get('osoba') || undefined;
    return { rows: await equipmentByPerson(actor, userId), columns: COLUMNS.byPerson, fileName: 'sprzet-wg-osoby.csv' };
  }
  const match = /^(session|history)-([A-Za-z0-9_-]{1,64})$/.exec(report);
  if (match?.[1] === 'session') {
    return { rows: await sessionRows(actor, match[2]), columns: COLUMNS.session, fileName: 'spis-z-natury.csv' };
  }
  if (match?.[1] === 'history') {
    return { rows: await equipmentHistoryRows(actor, match[2]), columns: COLUMNS.history, fileName: 'historia-sprzetu.csv' };
  }
  throw new DomainError('NOT_FOUND', 'Nie ma takiego zestawienia');
}

// GET /api/csv/by-department | by-person?osoba= | session-<sesja> | history-<sprzęt>
export async function GET(request: NextRequest, ctx: RouteContext<'/api/csv/[report]'>) {
  const { report } = await ctx.params;
  try {
    const data = await load(await getActor(), report, request);
    return new Response(toCsv(data.rows, data.columns), { headers: csvHeaders(data.fileName) });
  } catch (e) {
    return errorResponse(e);
  }
}
