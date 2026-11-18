'use client';

import { useState } from 'react';

/**
 * Panel filtrów: na komputerze zawsze widoczna kolumna, na telefonie
 * zwinięty pod przyciskiem „Filtry”, żeby lista była od razu na ekranie.
 */
export function FilterPanel({ activeCount, children }: { activeCount: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-11 w-full items-center justify-between rounded-lg border border-mist bg-canvas px-4 text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      >
        <span>Filtry{activeCount > 0 ? ` (${activeCount})` : ''}</span>
        <span aria-hidden className="text-slate">{open ? '−' : '+'}</span>
      </button>
      <div className={`${open ? 'mt-3 block' : 'hidden'} lg:mt-0 lg:block`}>{children}</div>
    </div>
  );
}
