'use client';

import type { TicketResult } from '@prisma/client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import type { Result } from '@/server/actions';
import type { TicketStep } from '@/server/domain/ticket-flow';

const STEPS: Record<TicketStep, { button: string; done: string }> = {
  ACCEPT: { button: 'Przyjmij zgłoszenie', done: 'Zgłoszenie przyjęte' },
  START_REPAIR: { button: 'Odbierz do naprawy', done: 'Sprzęt odebrany do naprawy' },
  START_SEARCH: { button: 'Rozpocznij poszukiwania', done: 'Poszukiwania rozpoczęte' },
};

/** Wynik zamknięcia i jego skutek dla sprzętu, pokazywany przed potwierdzeniem. */
const RESULTS: Record<TicketResult, { button: string; effect: string; danger?: boolean }> = {
  RESOLVED_ON_SITE: { button: 'Rozwiązane na miejscu', effect: 'Sprzęt zostaje bez zmian.' },
  REPAIRED: { button: 'Naprawiony', effect: 'Sprzęt wróci do stanu sprzed naprawy: ten sam status, posiadacz i pomieszczenie.' },
  UNREPAIRABLE: { button: 'Nienaprawialny', effect: 'Sprzęt otrzyma status „Do likwidacji”, a przypisanie zostanie zakończone.', danger: true },
  FOUND: { button: 'Odnaleziony', effect: 'Sprzęt wróci do stanu sprzed zaginięcia.' },
  LOSS_CONFIRMED: { button: 'Utrata potwierdzona', effect: 'Sprzęt zostanie „Zagubiony”, a przypisanie zostanie zakończone. Admin może go później zlikwidować.', danger: true },
  UNFOUNDED: { button: 'Niezasadne', effect: 'Fałszywy alarm: jeśli zgłoszenie zmieniło sprzęt, zmiana zostanie cofnięta.' },
};

type Props = {
  steps: TicketStep[];
  results: TicketResult[];
  action: (values: Record<string, string>) => Promise<Result<null>>;
};

export function TicketActions({ steps, results, action }: Props) {
  const [closing, setClosing] = useState<TicketResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (steps.length === 0 && results.length === 0) return null;

  const run = (values: Record<string, string>, done: string) => {
    setError(null);
    startTransition(async () => {
      const result = await action(values);
      if (result.ok) {
        toast.success(done);
        setClosing(null);
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {steps.map((step) => (
          <Button key={step} className="h-11 md:h-10" disabled={pending} onClick={() => run({ step }, STEPS[step].done)}>
            {STEPS[step].button}
          </Button>
        ))}
        {results.map((result) => (
          <Button
            key={result}
            variant={RESULTS[result].danger ? 'destructive' : 'outline'}
            className="h-11 md:h-10"
            disabled={pending}
            onClick={() => {
              setError(null);
              setClosing(result);
            }}
          >
            {RESULTS[result].button}
          </Button>
        ))}
      </div>
      {error && !closing && (
        <p role="alert" className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>
      )}

      <Dialog open={closing !== null} onOpenChange={(isOpen) => !isOpen && !pending && setClosing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zamknąć zgłoszenie: {closing ? RESULTS[closing].button.toLowerCase() : ''}?</DialogTitle>
            <DialogDescription>{closing ? RESULTS[closing].effect : ''}</DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setClosing(null)}>Anuluj</Button>
            <Button
              variant={closing && RESULTS[closing].danger ? 'destructive' : 'default'}
              disabled={pending}
              onClick={() => closing && run({ step: 'CLOSE', result: closing }, 'Zgłoszenie zamknięte')}
            >
              {pending ? 'Zapisywanie…' : 'Zamknij zgłoszenie'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
