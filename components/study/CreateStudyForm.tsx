'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { createStudyAction } from '@/app/(app)/badanie/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Założenie danych badania dla jednej osoby (tylko Admin). */
export function CreateStudyForm() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await createStudyAction(code);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`Założono badanie ${code.trim().toUpperCase()}`);
      setCode('');
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-[13px] font-medium text-slate">
        Kod osoby (np. MP)
        <Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={4} className="w-32 uppercase" required />
      </label>
      <Button type="submit" disabled={pending}>{pending ? 'Zakładanie…' : 'Załóż badanie'}</Button>
    </form>
  );
}
