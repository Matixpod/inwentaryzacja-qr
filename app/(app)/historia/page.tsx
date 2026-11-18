import type { AuditEventType } from '@prisma/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FilterPanel } from '@/components/layout/FilterPanel';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { AUDIT_EVENT_LABELS } from '@/server/domain/labels';
import { AUDIT_PAGE_SIZE, listAuditEvents } from '@/server/services/audit-log';
import { listUsers } from '@/server/services/users';

export const metadata: Metadata = { title: 'Historia' };

const TYPES = Object.keys(AUDIT_EVENT_LABELS) as AuditEventType[];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const selectClass =
  'h-10 w-full rounded-lg border border-input bg-card px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring';
const labelClass = 'grid gap-1 text-[13px] font-medium text-slate';

/** Początek albo koniec dnia w strefie polskiej (przesunięcie liczone dla tej daty: czas letni i zimowy). */
function dayBoundary(text: string, end: boolean): Date | undefined {
  if (!DATE.test(text)) return undefined;
  const utc = new Date(`${text}T${end ? '23:59:59.999' : '00:00:00.000'}Z`);
  const warsaw = new Date(utc.toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
  const asUtc = new Date(utc.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(utc.getTime() - (warsaw.getTime() - asUtc.getTime()));
}

export default async function AuditLogPage({ searchParams }: PageProps<'/historia'>) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const filters = {
    type: TYPES.find((t) => t === one(params.typ)),
    userId: one(params.osoba),
    equipmentId: one(params.sprzet),
    from: one(params.od),
    to: one(params.do),
    page: Math.max(1, Number.parseInt(one(params.strona), 10) || 1),
  };

  const actor = await getActor();
  let data;
  let people;
  try {
    // Lista osób do filtra też przechodzi przez serwis z własnym sprawdzeniem roli.
    people = await listUsers(actor, {});
    data = await listAuditEvents(actor, {
      types: filters.type ? [filters.type] : undefined,
      userId: filters.userId || undefined,
      equipmentId: filters.equipmentId || undefined,
      from: dayBoundary(filters.from, false),
      to: dayBoundary(filters.to, true),
      page: filters.page,
    });
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Pełny rejestr zdarzeń widzi tylko Admin." />;
    }
    throw e;
  }

  const pages = Math.max(1, Math.ceil(data.total / AUDIT_PAGE_SIZE));
  const active = [filters.type, filters.userId, filters.equipmentId, filters.from, filters.to].filter(Boolean).length;
  const pageHref = (page: number) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      const v = one(value);
      if (v && key !== 'strona') qs.set(key, v);
    }
    if (page > 1) qs.set('strona', String(page));
    const text = qs.toString();
    return text ? `/historia?${text}` : '/historia';
  };

  return (
    <>
      <PageHeader
        title="Historia"
        description={`Rejestr zdarzeń: ${data.total} wpisów. Wpisów nie można zmieniać ani usuwać.`}
      />
      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        <FilterPanel activeCount={active}>
          <form method="get" className="grid content-start gap-3 rounded-lg border border-mist bg-canvas p-4">
            {filters.equipmentId && <input type="hidden" name="sprzet" value={filters.equipmentId} />}
            <label className={labelClass}>
              Rodzaj zdarzenia
              <select name="typ" defaultValue={filters.type ?? ''} className={selectClass}>
                <option value="">wszystkie</option>
                {TYPES.map((t) => <option key={t} value={t}>{AUDIT_EVENT_LABELS[t]}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Osoba (wykonała albo dotyczy jej konta)
              <select name="osoba" defaultValue={filters.userId} className={selectClass}>
                <option value="">wszystkie</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.lastName} {p.firstName}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Od dnia
              <Input type="date" name="od" defaultValue={DATE.test(filters.from) ? filters.from : ''} className="md:h-10" />
            </label>
            <label className={labelClass}>
              Do dnia
              <Input type="date" name="do" defaultValue={DATE.test(filters.to) ? filters.to : ''} className="md:h-10" />
            </label>
            {filters.equipmentId && <p className="text-[13px] text-slate">Pokazuję wpisy jednego urządzenia.</p>}
            <div className="flex gap-2 pt-1">
              <Button type="submit">Filtruj</Button>
              <Link href="/historia" className={buttonVariants({ variant: 'outline' })}>Wyczyść</Link>
            </div>
          </form>
        </FilterPanel>

        <div>
          {data.items.length === 0 ? (
            <p className="rounded-lg border border-mist bg-canvas p-8 text-center text-[15px] text-steel">
              Żaden wpis nie pasuje do filtrów.
            </p>
          ) : (
            <ol className="rounded-lg border border-mist bg-canvas">
              {data.items.map((e) => (
                <li key={e.id} className="border-b border-mist px-4 py-3 last:border-b-0 md:px-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <p className="text-[15px] font-medium">{e.label}</p>
                    <p className="text-[13px] text-slate tabular-nums">{formatDateTime(e.at)} · {e.actor ?? 'system'}</p>
                  </div>
                  <p className="text-[15px] text-steel">
                    {e.href ? (
                      <Link href={e.href} className="underline decoration-ember underline-offset-4">{e.entityLabel}</Link>
                    ) : (
                      (e.entityLabel ?? 'obiekt usunięty lub bez nazwy')
                    )}
                  </p>
                  {e.change && <p className="text-[13px] text-slate">{e.change}</p>}
                </li>
              ))}
            </ol>
          )}

          {pages > 1 && (
            <nav aria-label="Strony" className="mt-4 flex items-center justify-between text-[15px]">
              {filters.page > 1 ? (
                <Link href={pageHref(filters.page - 1)} className={buttonVariants({ variant: 'outline' })}>‹ Nowsze</Link>
              ) : <span />}
              <span className="text-steel tabular-nums">Strona {filters.page} z {pages}</span>
              {filters.page < pages ? (
                <Link href={pageHref(filters.page + 1)} className={buttonVariants({ variant: 'outline' })}>Starsze ›</Link>
              ) : <span />}
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
