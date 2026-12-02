'use client';

import { useState } from 'react';
import type { Phase } from '@/server/services/open-study';

const STEPS: Record<Phase, { title: string; steps: string[] }> = {
  connect: {
    title: 'Połącz telefon',
    steps: [
      'Otwórz aparat w telefonie i zeskanuj duży kod z ekranu.',
      'Telefon otworzy skaner. Zezwól na użycie kamery.',
      'Zeskanuj skanerem trzy kody próbne.',
      'Kod się nie łapie? Przybliż lub oddal telefon albo kliknij Powiększ kody.',
    ],
  },
  'manual-intro': { title: 'Spis ręczny', steps: ['To punkt odniesienia: spis bez systemu.', 'Przeczytaj, czym jest brak i nadwyżka.', 'Kliknij Start. Czas liczy się od kliknięcia.'] },
  manual: {
    title: 'Spis ręczny',
    steps: [
      'Po lewej są stanowiska ze sprzętem, po prawej arkusz.',
      'Znajdź numer każdej pozycji na arkuszu i zaznacz go.',
      'Numeru nie ma na arkuszu? Wpisz go w polu pod arkuszem.',
      'Po ostatnim stanowisku wpisz numery, które zostały niezaznaczone.',
      'Kliknij Zakończ spis ręczny.',
    ],
  },
  'app-intro': { title: 'Spis aplikacją', steps: ['To system, który oceniamy.', 'Zobacz, jakie wyniki skanu pokaże telefon. Po każdym z nich skanujesz dalej.', 'Weź telefon i kliknij Start. Czas liczy się od kliknięcia.'] },
  app: {
    title: 'Spis aplikacją',
    steps: [
      'Zeskanuj telefonem kod pomieszczenia (pierwszy na stronie).',
      'Zeskanuj kod każdej pozycji na każdym stanowisku.',
      'Nadwyżka albo Już zeskanowany to nie błąd: skanuj dalej.',
      'Kod się nie łapie? Przybliż lub oddal telefon albo kliknij Powiększ kody.',
      'Nadal nic? Wpisz w telefonie numer spod kodu.',
      'Po ostatnim stanowisku kliknij Zakończ spis aplikacją.',
    ],
  },
  survey: { title: 'Ankieta', steps: ['Część 1: porównaj obie metody.', 'Część 2: oceń tylko aplikację w telefonie, nie arkusz.', 'Część 3: uwagi, jeśli masz.', 'Kliknij Prześlij wynik.'] },
  done: { title: 'Koniec', steps: ['Wynik jest zapisany.', 'Zobacz swoje miejsce w rankingu.', 'Możesz zamknąć stronę.'] },
};

/**
 * Instrukcja bieżącego etapu: osobna kolumna z lewej strony, przyklejona przy przewijaniu
 * i zwijana jednym kliknięciem. Nie jest warstwą nad treścią, żeby nie zasłaniała przycisków.
 */
export function InstructionPanel({ phase }: { phase: Phase }) {
  const [open, setOpen] = useState(true);
  const { title, steps } = STEPS[phase];
  return (
    <aside className={`mb-4 shrink-0 rounded-lg border border-graphite bg-canvas lg:sticky lg:top-4 lg:mb-0 lg:self-start ${open ? 'lg:w-64' : 'lg:w-48'}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[15px] font-semibold"
      >
        <span>{open ? `Instrukcja: ${title}` : 'Instrukcja'}</span>
        <span aria-hidden className="text-steel">{open ? 'Zwiń' : 'Rozwiń'}</span>
      </button>
      {open && (
        <ol className="list-decimal space-y-1.5 border-t border-mist py-3 pr-4 pl-9 text-[14px] text-steel">
          {steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      )}
    </aside>
  );
}
