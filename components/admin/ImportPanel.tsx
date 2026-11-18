'use client';

import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import type { Result } from '@/server/actions';

type Preview = {
  validCount: number;
  sample: { line: number; inventoryNumber: string; name: string }[];
  errors: { line: number; messages: string[] }[];
};

type Props = {
  preview: (formData: FormData) => Promise<Result<Preview>>;
  commit: (formData: FormData) => Promise<Result<{ importNumber: number; count: number }>>;
};

/** Import w trzech krokach: wybór pliku → podgląd z błędami → zapis wszystkiego albo niczego. */
export function ImportPanel({ preview, commit }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [data, setData] = useState<Preview | null>(null);
  const [done, setDone] = useState<{ importNumber: number; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const form = (): FormData | null => {
    const file = input.current?.files?.[0];
    if (!file) return null;
    const formData = new FormData();
    formData.set('file', file);
    return formData;
  };

  const check = () => {
    const formData = form();
    setData(null);
    setDone(null);
    setError(null);
    if (!formData) return;
    startTransition(async () => {
      const result = await preview(formData);
      if (result.ok) setData(result.data);
      else setError(result.message);
    });
  };

  const save = () => {
    const formData = form();
    if (!formData) return;
    setError(null);
    startTransition(async () => {
      const result = await commit(formData);
      if (result.ok) {
        setDone(result.data);
        setData(null);
        setFileName(null);
        if (input.current) input.current.value = '';
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <div className="grid max-w-3xl gap-5">
      <section className="grid gap-3 rounded-lg border border-mist bg-canvas p-4 md:p-5">
        <p className="text-[15px] text-steel">
          Plik musi mieć kolumny z szablonu. Kategorie i pomieszczenia muszą już istnieć w słownikach:
          import ich nie tworzy. Każda sztuka trafia do ewidencji jako „W magazynie” i dostaje kod QR.
        </p>
        <a href="/szablon-importu.csv" download className="w-fit text-[15px] underline underline-offset-4">
          Pobierz szablon (CSV)
        </a>
        <div className="grid gap-1.5">
          <label htmlFor="import-file" className="text-sm font-medium">Plik z listą sprzętu (.csv albo .xlsx, do 2000 wierszy)</label>
          <input
            ref={input}
            id="import-file"
            type="file"
            accept=".csv,.xlsx"
            disabled={pending}
            onChange={(e) => {
              setFileName(e.target.files?.[0]?.name ?? null);
              check();
            }}
            className="block w-full rounded-lg border border-input bg-card text-[15px] file:mr-3 file:h-10 file:border-0 file:bg-ash file:px-4 file:text-[15px]"
          />
        </div>
        {pending && <p role="status" className="text-[15px] text-steel">Sprawdzanie pliku…</p>}
        {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      </section>

      {done && (
        <section role="status" className="rounded-lg bg-ok-bg p-4 text-ok md:p-5">
          <p className="font-semibold">Import nr {done.importNumber} zakończony: dodano {done.count} szt.</p>
          <Link href="/sprzet?status=IN_STOCK" className={`${buttonVariants({ variant: 'outline' })} mt-3`}>
            Przejdź do listy sprzętu
          </Link>
        </section>
      )}

      {data && (
        <section className="rounded-lg border border-mist bg-canvas">
          <header className="border-b border-mist px-4 py-3 md:px-5">
            <h2 className="text-base font-semibold">Podgląd: {fileName}</h2>
            <p className="text-[13px] text-slate">
              Poprawne wiersze: {data.validCount} · wiersze z błędami: {data.errors.length}
            </p>
          </header>

          {data.errors.length > 0 ? (
            <div className="p-4 md:p-5">
              <p className="mb-3 rounded-lg bg-danger-bg px-3 py-2 text-[15px] text-danger">
                Popraw błędy w pliku i wgraj go ponownie. Import zapisuje wszystko albo nic.
              </p>
              <ul className="grid gap-2">
                {data.errors.map((e) => (
                  <li key={e.line} className="text-[15px]">
                    <span className="font-medium tabular-nums">Linia {e.line}:</span>{' '}
                    {e.messages.join('; ')}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="p-4 md:p-5">
              <ul className="mb-4 grid gap-1 text-[15px]">
                {data.sample.map((row) => (
                  <li key={row.line}>
                    <span className="font-mono text-[14px]">{row.inventoryNumber}</span> · {row.name}
                  </li>
                ))}
                {data.validCount > data.sample.length && (
                  <li className="text-slate">…i {data.validCount - data.sample.length} kolejnych</li>
                )}
              </ul>
              <Button onClick={save} disabled={pending}>
                {pending ? 'Importowanie…' : `Importuj ${data.validCount} szt.`}
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
