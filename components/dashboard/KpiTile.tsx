import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';

type Props = {
  label: string;
  value: number | string;
  /** Krótki kontekst pod liczbą, np. „w tym 12 wolnych”. */
  note?: string;
  href: string;
  icon: LucideIcon;
  /** Kolor tła ikony: akcent tylko tam, gdzie liczba wymaga reakcji. */
  tone?: 'ember' | 'ivory' | 'ash';
};

const TONE = {
  ember: 'bg-ember-tint text-ember-text',
  ivory: 'bg-ivory text-brass',
  ash: 'bg-ash text-steel',
};

/** Kafelek KPI (DESIGN.md, sekcja 5): cały jest odnośnikiem do przefiltrowanej listy. */
export function KpiTile({ label, value, note, href, icon: Icon, tone = 'ash' }: Props) {
  return (
    <Link
      href={href}
      className="block rounded-lg border border-mist bg-canvas p-4 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-steel">{label}</p>
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${TONE[tone]}`}>
          <Icon aria-hidden className="size-[18px]" />
        </span>
      </div>
      <p className="font-heading text-[32px] leading-9 tracking-[-0.02em] tabular-nums">{value}</p>
      {note && <p className="mt-0.5 text-xs text-slate">{note}</p>}
    </Link>
  );
}
