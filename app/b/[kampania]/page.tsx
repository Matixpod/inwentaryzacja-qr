import type { Metadata } from 'next';
import { StartForm } from '@/components/open-study/StartForm';
import { AGE_OPTIONS, EXPERIENCE_OPTIONS } from '@/server/domain/open-study';
import { isCampaignOpen } from '@/server/services/open-study';

// Strona startowa otwartego badania porównawczego. Bez logowania: wejście po kodzie kampanii.

export const metadata: Metadata = { title: 'Badanie: spis sprzętu', robots: { index: false, follow: false } };

export default async function StudyStartPage({ params }: PageProps<'/b/[kampania]'>) {
  const { kampania } = await params;
  const open = await isCampaignOpen(kampania);

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 md:py-16">
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
        Badanie: spis sprzętu ręcznie i aplikacją
      </h1>
      {!open ? (
        <p className="mt-4 text-[15px] text-steel">Ten odnośnik jest nieaktywny. Poproś o aktualny adres osobę, która Cię zaprosiła.</p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 text-[15px] text-steel">
            <p>
              Badanie jest częścią projektu dyplomowego i zajmuje około 15 minut. Zbudowaliśmy aplikację do spisu sprzętu
              przez skanowanie kodów QR telefonem i chcemy sprawdzić, czy jest wygodniejsza i szybsza niż spis ręczny
              na liście. Oceniamy aplikację, nie Ciebie.
            </p>
            <ul className="list-disc pl-5">
              <li>Potrzebujesz komputera (ta strona) i telefonu z aparatem.</li>
              <li>
                Wykonasz ten sam krótki spis sprzętu dwa razy. Spis ręczny na arkuszu pokazuje, jak robi się to bez systemu.
                Spis telefonem to nasza aplikacja.
              </li>
              <li>Na końcu porównasz obie metody i ocenisz aplikację.</li>
              <li>Mierzymy czas i poprawność spisu. Pracuj w normalnym tempie.</li>
              <li>Na końcu zobaczysz swój wynik i miejsce w anonimowym rankingu. Najpierw liczy się poprawność, potem czas.</li>
              <li>
                W wynikach nie zapisujemy imienia, nazwiska, adresu e-mail ani adresu IP. Zapisujemy odpowiedzi, czasy
                i typ przeglądarki telefonu. Możesz przerwać w każdej chwili, zamykając stronę.
              </li>
            </ul>
          </div>
          <div className="mt-8 rounded-lg border border-mist bg-canvas p-4 md:p-6">
            <StartForm campaign={kampania} ages={AGE_OPTIONS} experiences={EXPERIENCE_OPTIONS} />
          </div>
        </>
      )}
    </main>
  );
}
