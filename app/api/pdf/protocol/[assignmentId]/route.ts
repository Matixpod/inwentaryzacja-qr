import type { NextRequest } from 'next/server';
import { getActor } from '@/server/auth/actor';
import { errorResponse } from '@/server/http';
import { pdfHeaders } from '@/server/pdf/document';
import { protocolFileName, renderProtocol } from '@/server/pdf/protocol';
import { getProtocolData } from '@/server/services/documents';

// GET /api/pdf/protocol/<przypisanie>?kind=OUT|IN — protokół przekazania albo zwrotu.
// Dostęp sprawdza serwis: Technik, Admin oraz osoba, której przypisanie dotyczy.
export async function GET(request: NextRequest, ctx: RouteContext<'/api/pdf/protocol/[assignmentId]'>) {
  const { assignmentId } = await ctx.params;
  const kind = request.nextUrl.searchParams.get('kind') === 'IN' ? 'IN' : 'OUT';
  try {
    const data = await getProtocolData(await getActor(), assignmentId, kind);
    const pdf = await renderProtocol(data);
    return new Response(new Uint8Array(pdf), { headers: pdfHeaders(protocolFileName(data.number)) });
  } catch (e) {
    return errorResponse(e);
  }
}
