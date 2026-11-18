import type { NextRequest } from 'next/server';
import { getActor } from '@/server/auth/actor';
import { NO_STORE, errorResponse } from '@/server/http';
import { getRoomChecklist, getSessionProgress } from '@/server/services/session-progress';

// Podgląd sesji dla ekranów odpytujących serwer co kilka sekund (§9.6).
// Uprawnienia sprawdza serwis; odpowiedzi nie wolno przechowywać w pamięci podręcznej.

export async function GET(request: NextRequest, ctx: RouteContext<'/api/sessions/[id]/progress'>) {
  const { id } = await ctx.params;
  const query = request.nextUrl.searchParams;
  const roomId = query.get('roomId');
  // `lista=1`: cała lista oczekiwana (sesja działu nie ma pokoi).
  const wholeList = query.get('lista') === '1';
  try {
    const actor = await getActor();
    const [progress, checklist] = await Promise.all([
      getSessionProgress(actor, id),
      roomId || wholeList ? getRoomChecklist(actor, id, roomId || null) : undefined,
    ]);
    return Response.json({ progress, checklist }, { headers: NO_STORE });
  } catch (e) {
    return errorResponse(e);
  }
}
