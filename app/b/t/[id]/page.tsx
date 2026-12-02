import type { Metadata } from 'next';
import { PhoneScanner } from '@/components/open-study/PhoneScanner';
import { DomainError } from '@/server/domain/errors';
import { getRunView } from '@/server/services/open-study';

// Skaner telefonu w otwartym badaniu: otwierany kodem QR z ekranu komputera, bez logowania.

export const metadata: Metadata = { title: 'Skaner badania', robots: { index: false, follow: false } };

export default async function StudyPhonePage({ params }: PageProps<'/b/t/[id]'>) {
  const { id } = await params;
  let known = true;
  try {
    await getRunView(id);
  } catch (e) {
    if (!(e instanceof DomainError)) throw e;
    known = false;
  }
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-5">
      <h1 className="mb-4 font-heading text-[22px] tracking-[-0.02em]">Skaner badania</h1>
      {known ? (
        <PhoneScanner runId={id} />
      ) : (
        <p className="text-[15px] text-steel">Nie znaleziono badania. Zeskanuj ponownie kod z ekranu komputera.</p>
      )}
    </main>
  );
}
