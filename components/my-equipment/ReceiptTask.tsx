'use client';

import { useId, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';

type Props = {
  equipmentName: string;
  inventoryNumber: string;
  protocolNumber: string;
  confirm: () => Promise<Result<null>>;
  reportDiscrepancy: (note: string) => Promise<Result<null>>;
};

/** Zadanie „Potwierdź odbiór”: potwierdzenie albo opis niezgodności (§8.2 p. 3). */
export function ReceiptTask(props: Props) {
  const noteId = useId();
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (call: () => Promise<Result<null>>, done: string) => {
    setError(null);
    startTransition(async () => {
      const result = await call();
      if (result.ok) toast.success(done);
      else setError(result.message);
    });
  };

  return (
    <section
      aria-label={`Potwierdź odbiór: ${props.equipmentName}`}
      className="rounded-lg border border-mist bg-canvas p-4 md:p-5"
    >
      <p className="text-[13px] font-medium text-ember-text">Potwierdź odbiór</p>
      <h3 className="mt-1 text-base font-semibold">{props.equipmentName}</h3>
      <p className="text-[13px] text-slate">
        <span className="font-mono">{props.inventoryNumber}</span>
        {' · '}protokół <span className="font-mono">{props.protocolNumber}</span>
      </p>

      {reporting ? (
        <form
          className="mt-4 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => props.reportDiscrepancy(note), 'Zgłoszono niezgodność');
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={noteId}>Co się nie zgadza?</Label>
            <textarea
              id={noteId}
              required
              maxLength={500}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="np. brak zasilacza, pęknięta obudowa"
              className="w-full rounded-lg border border-input bg-card px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="h-11 md:h-10" disabled={pending}>
              {pending ? 'Zapisywanie…' : 'Wyślij zgłoszenie niezgodności'}
            </Button>
            <Button type="button" variant="outline" className="h-11 md:h-10" disabled={pending} onClick={() => setReporting(false)}>
              Anuluj
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            className="h-11 md:h-10"
            disabled={pending}
            onClick={() => run(props.confirm, 'Potwierdzono odbiór')}
          >
            {pending ? 'Zapisywanie…' : 'Potwierdzam odbiór'}
          </Button>
          <Button variant="outline" className="h-11 md:h-10" disabled={pending} onClick={() => setReporting(true)}>
            Zgłaszam niezgodność
          </Button>
        </div>
      )}

      {error && <p role="alert" className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
    </section>
  );
}
