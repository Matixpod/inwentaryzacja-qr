import Link from 'next/link';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { TicketStageBadge } from '@/components/tickets/TicketStageBadge';
import { TICKET_TYPE_LABELS } from '@/server/domain/labels';
import type { MyEquipmentItem, MyTask } from '@/server/services/my-equipment';
import type { TicketRow } from '@/server/services/tickets';

export function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-mist bg-canvas">
      <header className="border-b border-mist px-4 py-3 md:px-5">
        <h2 className="text-base font-semibold">{title}</h2>
        {subtitle && <p className="text-xs text-slate">{subtitle}</p>}
      </header>
      <div className="p-4 md:p-5">{children}</div>
    </section>
  );
}

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[15px] text-steel">{children}</p>
);

/** Słupki poziome: liczba lub kwota według działu. Jedna seria, grafit; bez osi. */
export function Bars({ rows }: { rows: { key: string; label: string; value: number; text: string; href?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <Empty>Brak danych do pokazania.</Empty>;
  return (
    <ul className="grid gap-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex justify-between gap-3 text-[15px]">
            {r.href ? (
              <Link href={r.href} className="underline-offset-4 hover:underline">{r.label}</Link>
            ) : (
              <span>{r.label}</span>
            )}
            <span className="tabular-nums text-steel">{r.text}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ash" role="presentation">
            <div className="h-full rounded-full bg-graphite" style={{ width: `${Math.round((r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Zadania inne niż potwierdzenie odbioru (to ma własny formularz): odnośniki do właściwych ekranów. */
export function TaskLinks({ tasks }: { tasks: MyTask[] }) {
  const links = tasks.flatMap((t) => {
    if (t.kind === 'SESSION_MEMBER') {
      return [{ key: `s-${t.sessionId}`, href: `/inwentaryzacja/${t.sessionId}/skanuj`, title: 'Udział w inwentaryzacji', detail: t.name }];
    }
    if (t.kind === 'REMOTE_CONFIRM') {
      return [{
        key: `r-${t.sessionId}-${t.equipmentId}`,
        href: `/moj-sprzet/potwierdz/${t.sessionId}/${t.equipmentId}`,
        title: 'Potwierdź posiadanie',
        detail: `${t.equipmentName} · ${t.inventoryNumber}`,
      }];
    }
    return [];
  });
  if (links.length === 0) return null;
  return (
    <ul className="grid gap-3">
      {links.map((l) => (
        <li key={l.key}>
          <Link
            href={l.href}
            className="block rounded-lg border border-mist bg-canvas p-4 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring md:px-5"
          >
            <p className="text-[13px] font-medium text-ember-text">{l.title}</p>
            <p className="text-base font-semibold">{l.detail}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function EquipmentCards({ items }: { items: MyEquipmentItem[] }) {
  if (items.length === 0) return <Empty>Nie masz przypisanego sprzętu.</Empty>;
  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            href={`/moj-sprzet/${item.id}`}
            className="flex items-start justify-between gap-3 rounded-lg border border-mist p-3 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium">{item.name}</span>
              <span className="block text-[13px] text-slate">
                <span className="font-mono">{item.inventoryNumber}</span> · {item.location}
              </span>
            </span>
            <StatusBadge status={item.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function TicketCards({ tickets }: { tickets: TicketRow[] }) {
  if (tickets.length === 0) return <Empty>Nie masz żadnych zgłoszeń.</Empty>;
  return (
    <ul className="grid gap-3">
      {tickets.map((t) => (
        <li key={t.id}>
          <Link
            href={`/zgloszenia/${t.id}`}
            className="flex items-start justify-between gap-3 rounded-lg border border-mist p-3 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium">{t.equipmentName}</span>
              <span className="block text-[13px] text-slate">
                <span className="font-mono">{t.number}</span> · {TICKET_TYPE_LABELS[t.type]}
              </span>
            </span>
            <TicketStageBadge stage={t.stage} result={t.result} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
