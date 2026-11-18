'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import type { Result } from '@/server/actions';

type Props = {
  sessionId: string;
  /** Pozycje obowiązkowe jeszcze niezeskanowane: po zamknięciu staną się brakami. */
  missing: number;
  action: () => Promise<Result<{ blockFailed: number }>>;
};

export function CloseSession({ sessionId, missing, action }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success('Sesja zamknięta');
      if (result.data.blockFailed > 0) {
        toast.warning(
          'Konta osób z zewnątrz straciły dostęp w aplikacji, ale usługa logowania nie potwierdziła blokady. Admin może ją ponowić w Administracji.',
        );
      }
      router.push(`/inwentaryzacja/${sessionId}/raport`);
    });
  };

  return (
    <>
      <Button variant="outline" className="h-11 md:h-10" onClick={() => setOpen(true)}>Zamknij sesję</Button>
      <Dialog open={open} onOpenChange={(isOpen) => !pending && setOpen(isOpen)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zamknąć sesję inwentaryzacyjną?</DialogTitle>
            <DialogDescription>
              {missing > 0
                ? `Niezeskanowane pozycje obowiązkowe (${missing}) zostaną zapisane jako braki. `
                : 'Wszystkie pozycje obowiązkowe są zeskanowane. '}
              Skanów nie będzie można już dodawać ani cofać, a blokada ruchów sprzętu zniknie.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>Anuluj</Button>
            <Button disabled={pending} onClick={submit}>{pending ? 'Zamykanie…' : 'Zamknij sesję'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
