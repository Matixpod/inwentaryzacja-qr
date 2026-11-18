import type { Metadata } from 'next';
import { getActor } from '@/server/auth/actor';
import { ROLE_LABELS } from '@/server/domain/labels';

export const metadata: Metadata = { title: 'Pulpit' };

// Zawartość pulpitu zależna od roli powstaje w zadaniu 17 planu.
export default async function DashboardPage() {
  const actor = await getActor();
  return (
    <>
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
        Pulpit
      </h1>
      <section className="mt-6 rounded-lg border border-mist bg-canvas p-4 md:p-5">
        <h2 className="text-base font-semibold">Zalogowano</h2>
        <p className="mt-1 text-[15px] text-steel">
          Twoja rola w systemie: {ROLE_LABELS[actor.role]}.
        </p>
      </section>
    </>
  );
}
