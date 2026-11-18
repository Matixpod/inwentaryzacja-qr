'use client';

import type { ResolutionAction } from '@prisma/client';
import { useId, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Result } from '@/server/actions';
import { RESOLUTION_ACTION_LABELS as ACTION_LABELS } from '@/server/domain/labels';

type Target = { equipmentId: string } | { scanId: string };

type Props = {
  target: Target;
  label: string;
  allowed: ResolutionAction[];
  action: (values: { target: Target; action: string; note?: string }) => Promise<Result<null>>;
};

/** Akcje korygujące jednej pozycji raportu różnic; notatka otwiera pole tekstowe. */
export function DiscrepancyActions({ target, label, allowed, action }: Props) {
  const noteId = useId();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (allowed.length === 0) return null;

  const run = (chosen: ResolutionAction, text?: string) => {
    setError(null);
    startTransition(async () => {
      const result = await action({ target, action: chosen, note: text });
      if (result.ok) toast.success(`Zapisano: ${ACTION_LABELS[chosen].toLowerCase()}`);
      else setError(result.message);
    });
  };

  return (
    <div className="mt-3">
      {noting ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run('NOTE', note);
          }}
        >
          <div className="grid min-w-0 flex-1 gap-1">
            <label htmlFor={noteId} className="text-[13px] font-medium text-slate">Notatka do pozycji</label>
            <Input id={noteId} required maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button type="submit" size="sm" className="h-10" disabled={pending}>Zapisz notatkę</Button>
          <Button type="button" variant="outline" size="sm" className="h-10" disabled={pending} onClick={() => setNoting(false)}>
            Anuluj
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2" role="group" aria-label={`Akcje: ${label}`}>
          {allowed.map((a) => (
            <Button
              key={a}
              variant={a === allowed[0] && a !== 'NOTE' ? 'default' : 'outline'}
              size="sm"
              className="h-10"
              disabled={pending}
              onClick={() => (a === 'NOTE' ? setNoting(true) : run(a))}
            >
              {ACTION_LABELS[a]}
            </Button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="mt-2 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
