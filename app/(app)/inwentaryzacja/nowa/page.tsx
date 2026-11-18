import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { SessionForm } from '@/components/session/SessionForm';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { getSessionFormOptions } from '@/server/services/sessions';
import { createSessionAction } from '../actions';

export const metadata: Metadata = { title: 'Nowa inwentaryzacja' };

// `?roomId=`: wejście z widoku pomieszczenia po zeskanowaniu jego kodu (§10.3).
export default async function NewSessionPage({ searchParams }: PageProps<'/inwentaryzacja/nowa'>) {
  const params = await searchParams;
  const roomId = Array.isArray(params.roomId) ? params.roomId[0] : params.roomId;
  let options;
  try {
    options = await getSessionFormOptions(await getActor());
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Sesję inwentaryzacyjną zakłada Technik lub Admin." />;
    }
    throw e;
  }
  return (
    <>
      <PageHeader title="Nowa inwentaryzacja" description="Wybierz zakres i zespół spisowy." />
      <SessionForm options={options} initialRoomId={roomId} action={createSessionAction} />
    </>
  );
}
