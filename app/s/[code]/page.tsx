import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { buttonVariants } from '@/components/ui/button';
import { getActor, type Actor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { normalizeCode } from '@/server/qr/codes';
import { resolveCode } from '@/server/services/scan-resolve';

export const metadata: Metadata = { title: 'Kod QR', robots: { index: false } };

// Adres zapisany w naklejkach: /s/<kod>. Zwykły aparat telefonu otwiera tę stronę,
// a ona prowadzi do właściwego widoku zależnie od roli (§10.3).
export default async function QrCodePage({ params }: PageProps<'/s/[code]'>) {
  const { code: raw } = await params;
  const code = normalizeCode(decodeURIComponent(raw));

  let actor: Actor;
  try {
    actor = await getActor();
  } catch (e) {
    if (e instanceof DomainError && e.code === 'UNAUTHENTICATED') {
      // Po zalogowaniu wracamy do zeskanowanego obiektu. Do adresu trafia tylko
      // poprawny kod, więc parametr returnTo nie przeniesie nikogo w obce miejsce.
      redirect(code ? `/auth/login?returnTo=${encodeURIComponent(`/s/${code}`)}` : '/auth/login');
    }
    if (e instanceof DomainError && e.code === 'FORBIDDEN') redirect('/brak-dostepu');
    throw e;
  }

  const result = code ? await resolveCode(actor, code) : ({ kind: 'unknown' } as const);
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  if (result.kind === 'equipment') redirect(staff ? `/sprzet/${result.id}` : `/moj-sprzet/${result.id}`);
  if (result.kind === 'room') redirect(`/pomieszczenia/${result.id}`);

  const message =
    result.kind === 'foreign'
      ? { title: 'Ten sprzęt nie jest przypisany do Ciebie', detail: `${result.name} · ${result.inventoryNumber}` }
      : actor.role === 'AUDITOR'
        ? { title: 'Skanowanie działa tylko w sesji', detail: 'Otwórz swoją sesję inwentaryzacyjną i skanuj z jej poziomu.' }
        : { title: 'Nieznany kod', detail: 'Tego kodu nie ma w systemie albo nie masz dostępu do tego obiektu.' };

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16">
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">{message.title}</h1>
      <p className="mt-3 text-[15px] text-steel">{message.detail}</p>
      <Link href="/" className={`${buttonVariants()} mt-6 w-fit`}>Przejdź do pulpitu</Link>
    </main>
  );
}
