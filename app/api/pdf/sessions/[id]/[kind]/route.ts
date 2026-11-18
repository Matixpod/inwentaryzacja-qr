import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { errorResponse } from '@/server/http';
import { pdfHeaders } from '@/server/pdf/document';
import { renderDiscrepancyReport, renderStocktakeSheet } from '@/server/pdf/stocktake';
import { getDiscrepancyReport } from '@/server/services/discrepancies';
import { getStocktakeItems } from '@/server/services/reports';

// GET /api/pdf/sessions/<sesja>/sheet|discrepancies — arkusz spisu z natury
// albo raport różnic zamkniętej sesji. Dostęp: obsługa i zespół spisowy (serwis).
export async function GET(_request: Request, ctx: RouteContext<'/api/pdf/sessions/[id]/[kind]'>) {
  const { id, kind } = await ctx.params;
  try {
    if (kind !== 'sheet' && kind !== 'discrepancies') throw new DomainError('NOT_FOUND', 'Nie ma takiego dokumentu');
    const actor = await getActor();
    const report = await getDiscrepancyReport(actor, id);
    const pdf =
      kind === 'sheet'
        ? await renderStocktakeSheet(report, await getStocktakeItems(actor, id))
        : await renderDiscrepancyReport(report);
    return new Response(new Uint8Array(pdf), {
      headers: pdfHeaders(kind === 'sheet' ? 'arkusz-spisu.pdf' : 'raport-roznic.pdf'),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
