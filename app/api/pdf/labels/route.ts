import type { NextRequest } from 'next/server';
import { getActor } from '@/server/auth/actor';
import { errorResponse } from '@/server/http';
import { pdfHeaders } from '@/server/pdf/document';
import { renderLabelSheet } from '@/server/pdf/labels';
import { getLabels } from '@/server/services/documents';

/** Identyfikatory z adresu: parametr można powtarzać albo rozdzielać przecinkami. */
function ids(request: NextRequest, name: string): string[] {
  return request.nextUrl.searchParams
    .getAll(name)
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0 && value.length <= 64);
}

// GET /api/pdf/labels?equipment=id,id&rooms=id — arkusz naklejek A4 (Technik, Admin).
export async function GET(request: NextRequest) {
  try {
    const labels = await getLabels(await getActor(), {
      equipmentIds: ids(request, 'equipment'),
      roomIds: ids(request, 'rooms'),
    });
    const pdf = await renderLabelSheet(labels);
    return new Response(new Uint8Array(pdf), { headers: pdfHeaders('naklejki-qr.pdf') });
  } catch (e) {
    return errorResponse(e);
  }
}
