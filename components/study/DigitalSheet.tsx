'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

type Row = { inventoryNumber: string; name: string };

const fieldClass = 'w-full rounded-lg border border-input bg-card p-3 font-mono text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Arkusz spisu ręcznego na ekranie, dla osób bez drukarki: zaznaczanie pozycji i dwa pola
 * do pisania, jak na kartce. Celowo bez wyszukiwania i podpowiedzi. Stan żyje tylko w tym oknie.
 */
export function DigitalSheet({ title, rows }: { title: string; rows: Row[] }) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState('');
  const [missing, setMissing] = useState('');
  const [copied, setCopied] = useState(false);

  function toggle(number: string) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
    setCopied(false);
  }

  const report = [
    `Arkusz: ${title}`,
    `zaznaczone: ${checked.size} z ${rows.length}`,
    `niezaznaczone na liście: ${rows.filter((r) => !checked.has(r.inventoryNumber)).map((r) => r.inventoryNumber).join(', ') || 'brak'}`,
    'dopisane spoza listy:',
    extra.trim() || '(nic)',
    'wypisane braki:',
    missing.trim() || '(nic)',
  ].join('\n');

  return (
    <div className="grid gap-6">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr>
            {['Lp.', 'Nr inwentarzowy', 'Nazwa', 'Jest'].map((h) => (
              <th key={h} className="border border-graphite px-2 py-1 text-left">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.inventoryNumber} className={checked.has(row.inventoryNumber) ? 'bg-ash' : undefined}>
              <td className="border border-graphite px-2 py-1 tabular-nums">{i + 1}</td>
              <td className="border border-graphite px-2 py-1 font-mono">{row.inventoryNumber}</td>
              <td className="border border-graphite px-2 py-1">{row.name}</td>
              <td className="w-14 border border-graphite text-center">
                <input
                  type="checkbox"
                  aria-label={`Jest: ${row.inventoryNumber}`}
                  className="size-5 align-middle"
                  checked={checked.has(row.inventoryNumber)}
                  onChange={() => toggle(row.inventoryNumber)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <label className="grid gap-1 text-[15px] font-medium">
        Sprzęt, którego nie ma na liście (wpisz numery)
        <textarea rows={4} value={extra} onChange={(e) => { setExtra(e.target.value); setCopied(false); }} className={fieldClass} />
      </label>
      <label className="grid gap-1 text-[15px] font-medium">
        Wynik spisu: brakuje (wpisz numery)
        <textarea rows={3} value={missing} onChange={(e) => { setMissing(e.target.value); setCopied(false); }} className={fieldClass} />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          onClick={async () => {
            await navigator.clipboard?.writeText(report);
            setCopied(true);
          }}
        >
          Kopiuj arkusz
        </Button>
        {copied && <span role="status" className="text-[15px] text-steel">Skopiowano. Wklej do wiadomości dla prowadzącego.</span>}
      </div>
    </div>
  );
}
