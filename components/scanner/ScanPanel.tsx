'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useState, useTransition } from 'react';
import type { Result } from '@/server/actions';
import { ManualCodeInput } from './ManualCodeInput';
import { QrScanner } from './QrScanner';

type ScanTarget =
  | { kind: 'go'; href: string }
  | { kind: 'foreign'; name: string; inventoryNumber: string }
  | { kind: 'unknown'; sessionHref?: string };

type Feedback = { tone: 'danger' | 'neutral'; title: string; detail: string; href?: string };

/** Skaner poza sesją: rozpoznany obiekt otwiera swój widok, reszta daje komunikat. */
export function ScanPanel({ resolve }: { resolve: (text: string) => Promise<Result<ScanTarget>> }) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pending, startTransition] = useTransition();

  const handle = useCallback(
    (text: string) => {
      startTransition(async () => {
        const result = await resolve(text);
        if (!result.ok) {
          setFeedback({ tone: 'danger', title: 'Nie udało się sprawdzić kodu', detail: result.message });
        } else if (result.data.kind === 'go') {
          setFeedback(null);
          router.push(result.data.href);
        } else if (result.data.kind === 'foreign') {
          setFeedback({
            tone: 'neutral',
            title: 'Ten sprzęt nie jest przypisany do Ciebie',
            detail: `${result.data.name} · ${result.data.inventoryNumber}`,
          });
        } else if (result.data.sessionHref) {
          setFeedback({
            tone: 'neutral',
            title: 'Tego kodu nie otworzysz poza inwentaryzacją',
            detail: 'Jesteś w zespole spisowym: skanuj na ekranie sesji.',
            href: result.data.sessionHref,
          });
        } else {
          setFeedback({
            tone: 'danger',
            title: 'Nieznany kod',
            detail: 'Tego kodu nie ma w systemie. Sprawdź naklejkę albo wpisz numer inwentarzowy.',
          });
        }
      });
    },
    [resolve, router],
  );

  return (
    <div className="mx-auto grid max-w-md gap-4">
      <QrScanner onCode={handle} paused={pending} />

      {/* Pasek wyniku: stałe miejsce i wysokość, żeby ekran nie skakał (DESIGN.md). */}
      <div
        role="status"
        aria-live="polite"
        className={`flex min-h-[72px] flex-col justify-center rounded-lg px-4 py-3 ${
          feedback?.tone === 'danger' ? 'bg-danger-bg text-danger' : feedback ? 'bg-ash text-graphite' : 'bg-canvas text-steel'
        } border border-mist`}
      >
        <p className="font-semibold">{pending ? 'Sprawdzanie…' : (feedback?.title ?? 'Zeskanuj kod albo wpisz numer')}</p>
        {!pending && feedback && <p className="text-[15px]">{feedback.detail}</p>}
        {!pending && feedback?.href && (
          <a href={feedback.href} className="mt-1 w-fit text-[15px] font-medium underline underline-offset-4">
            Przejdź do skanowania w sesji
          </a>
        )}
      </div>

      <ManualCodeInput onSubmit={handle} disabled={pending} />
    </div>
  );
}
