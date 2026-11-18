'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { Result } from '@/server/actions';

type Props = {
  people: { id: string; label: string }[];
  action: (userId: string) => Promise<Result<null>>;
};

/** Dołączenie pracownika do zespołu spisowego otwartej sesji. */
export function AddMember({ people, action }: Props) {
  const [userId, setUserId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (people.length === 0) return null;

  return (
    <form
      className="mt-4 grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await action(userId);
          if (result.ok) {
            toast.success('Dodano do zespołu spisowego');
            setUserId('');
          } else {
            setError(result.message);
          }
        });
      }}
    >
      <label htmlFor="add-member" className="text-sm font-medium">Dodaj osobę do zespołu</label>
      <div className="flex flex-wrap gap-2">
        <select
          id="add-member" required value={userId} onChange={(e) => setUserId(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10"
        >
          <option value="" disabled>— wybierz —</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <Button type="submit" variant="outline" className="h-11 md:h-10" disabled={pending || !userId}>Dodaj</Button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
    </form>
  );
}
