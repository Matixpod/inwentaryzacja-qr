import type { Metadata } from 'next';
import { headers } from 'next/headers';
import QRCode from 'qrcode';
import { StudyRunner } from '@/components/open-study/StudyRunner';
import { DomainError } from '@/server/domain/errors';
import { PREFERENCE_OPTIONS, SUS_STATEMENTS } from '@/server/domain/open-study';
import { getRunView } from '@/server/services/open-study';

// Podejście uczestnika otwartego badania (ekran komputera). Identyfikator w adresie jest kluczem dostępu.

export const metadata: Metadata = { title: 'Badanie: spis sprzętu', robots: { index: false, follow: false } };

const svg = (text: string) => QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 4 });

export default async function StudyRunPage({ params }: PageProps<'/b/r/[id]'>) {
  const { id } = await params;
  let view;
  try {
    view = await getRunView(id);
  } catch (e) {
    if (!(e instanceof DomainError)) throw e;
    return (
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-16">
        <h1 className="font-heading text-[26px] tracking-[-0.02em]">Nie znaleziono badania</h1>
        <p className="mt-3 text-[15px] text-steel">Sprawdź adres z zaproszenia.</p>
      </main>
    );
  }

  // Adres skanera dla telefonu: ten sam host, pod którym uczestnik otworzył stronę.
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const base = host ? `${h.get('x-forwarded-proto') ?? 'https'}://${host}` : (process.env.APP_BASE_URL ?? '');
  // W kodach pozycji jest sam numer: skan w piaskownicy nie prowadzi do karty sprzętu.
  const numbers = [...view.practice, ...view.appStations.flat()].map((i) => i.number);
  const codes = await Promise.all([`${base}/b/t/${view.id}`, view.roomCode, ...numbers].map(svg));
  const qr: Record<string, string> = { phone: codes[0], room: codes[1] };
  numbers.forEach((number, i) => { qr[number] = codes[i + 2]; });

  return <StudyRunner initial={view} qr={qr} statements={SUS_STATEMENTS} preferences={PREFERENCE_OPTIONS} />;
}
