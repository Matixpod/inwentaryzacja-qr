'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';

type Props = {
  equipmentId: string;
  type: 'FAILURE' | 'LOSS';
  backHref: string;
  action: (values: Record<string, string>) => Promise<Result<{ id: string }>>;
};

export function TicketForm({ equipmentId, type, backHref, action }: Props) {
  const router = useRouter();
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await action({ equipmentId, type, description });
          if (result.ok) {
            toast.success('Zgłoszenie wysłane');
            router.push(`/zgloszenia/${result.data.id}`);
          } else {
            setError(result.message);
          }
        });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="ticket-description">
          {type === 'FAILURE' ? 'Co się dzieje ze sprzętem?' : 'Kiedy i gdzie sprzęt był ostatnio widziany?'}
        </Label>
        <textarea
          id="ticket-description"
          required
          maxLength={2000}
          rows={5}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-lg border border-input bg-card px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 md:h-10" disabled={pending}>
          {pending ? 'Wysyłanie…' : 'Wyślij zgłoszenie'}
        </Button>
        <Button type="button" variant="outline" className="h-11 md:h-10" disabled={pending} onClick={() => router.push(backHref)}>
          Anuluj
        </Button>
      </div>
    </form>
  );
}
