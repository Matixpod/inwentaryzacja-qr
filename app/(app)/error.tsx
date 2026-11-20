'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

// Nieoczekiwany błąd: szczegóły trafiają do logu serwera, użytkownik dostaje prosty komunikat.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16">
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Coś poszło nie tak</h1>
      <p className="mt-3 text-[15px] text-steel">
        Operacja się nie powiodła i nic nie zostało zapisane. Spróbuj ponownie; jeśli błąd wraca, zgłoś go administratorowi
        {error.digest ? ` (kod: ${error.digest})` : ''}.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button onClick={reset}>Spróbuj ponownie</Button>
        <Link href="/" className="flex h-10 items-center rounded-[20px] border border-graphite px-5 font-heading text-[15px] tracking-[-0.02em]">
          Przejdź do pulpitu
        </Link>
      </div>
    </div>
  );
}
