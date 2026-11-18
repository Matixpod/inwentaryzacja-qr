import type { EquipmentStatus } from '@prisma/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { FilterPanel } from '@/components/layout/FilterPanel';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { STATUS_LABELS } from '@/server/domain/labels';
import { ALL_STATUSES } from '@/server/domain/status-machine';
import { PAGE_SIZE, getEquipmentFormOptions, listEquipment } from '@/server/services/equipment';

export const metadata: Metadata = { title: 'Sprzęt' };

const selectClass =
  'h-10 w-full rounded-lg border border-input bg-card px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring';
const labelClass = 'grid gap-1 text-[13px] font-medium text-slate';

export default async function EquipmentListPage({ searchParams }: PageProps<'/sprzet'>) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const filters = {
    q: one(params.q),
    categoryId: one(params.kategoria),
    roomId: one(params.pomieszczenie),
    departmentId: one(params.dzial),
    holderId: one(params.osoba),
    status: one(params.status),
    page: Math.max(1, Number.parseInt(one(params.strona), 10) || 1),
  };
  const status = ALL_STATUSES.find((s) => s === filters.status) as EquipmentStatus | undefined;

  const actor = await getActor();
  let data;
  try {
    data = await Promise.all([
      listEquipment(actor, {
        q: filters.q || undefined,
        categoryId: filters.categoryId || undefined,
        roomId: filters.roomId || undefined,
        departmentId: filters.departmentId || undefined,
        holderId: filters.holderId || undefined,
        status: status ? [status] : undefined,
        page: filters.page,
      }),
      getEquipmentFormOptions(actor),
    ]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Lista sprzętu jest dostępna dla Technika i Admina." />;
    }
    throw e;
  }
  const [{ items, total }, options] = data;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilters = [filters.q, filters.categoryId, filters.roomId, filters.departmentId, filters.holderId, status]
    .filter(Boolean).length;

  const pageHref = (page: number) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      const v = one(value);
      if (v && key !== 'strona') qs.set(key, v);
    }
    if (page > 1) qs.set('strona', String(page));
    const text = qs.toString();
    return text ? `/sprzet?${text}` : '/sprzet';
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Sprzęt" description={`${total} szt. Sprzęt zlikwidowany jest ukryty, dopóki nie wybierzesz tego statusu.`} />
        {actor.role === 'ADMIN' && (
          <Link href="/sprzet/nowy" className={`${buttonVariants()} mb-4 md:mb-0`}>Dodaj sprzęt</Link>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        {/* Filtry w adresie strony: wynik da się odświeżyć, cofnąć i udostępnić. */}
        <FilterPanel activeCount={activeFilters}>
        <form method="get" className="grid content-start gap-3 rounded-lg border border-mist bg-canvas p-4">
          <label className={labelClass}>
            Szukaj
            <Input name="q" defaultValue={filters.q} placeholder="nazwa, nr inwentarzowy, nr seryjny" className="md:h-10" />
          </label>
          <label className={labelClass}>
            Status
            <select name="status" defaultValue={status ?? ''} className={selectClass}>
              <option value="">wszystkie poza zlikwidowanym</option>
              {ALL_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Kategoria
            <select name="kategoria" defaultValue={filters.categoryId} className={selectClass}>
              <option value="">wszystkie</option>
              {options.categories.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Pomieszczenie
            <select name="pomieszczenie" defaultValue={filters.roomId} className={selectClass}>
              <option value="">wszystkie</option>
              {options.rooms.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Dział
            <select name="dzial" defaultValue={filters.departmentId} className={selectClass}>
              <option value="">wszystkie</option>
              {options.departments.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Posiadacz
            <select name="osoba" defaultValue={filters.holderId} className={selectClass}>
              <option value="">wszyscy</option>
              {options.people.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <div className="flex gap-2 pt-1">
            <Button type="submit">Filtruj</Button>
            <Link href="/sprzet" className={buttonVariants({ variant: 'outline' })}>Wyczyść</Link>
          </div>
        </form>
        </FilterPanel>

        <div>
          {items.length === 0 ? (
            <p className="rounded-lg border border-mist bg-canvas p-8 text-center text-[15px] text-steel">
              {total === 0 && activeFilters === 0
                ? 'W ewidencji nie ma jeszcze sprzętu.'
                : 'Żaden sprzęt nie pasuje do filtrów.'}
            </p>
          ) : (
            // Zwykły formularz GET: zaznaczone pozycje trafiają do adresu arkusza naklejek, bez JavaScriptu.
            <form action="/api/pdf/labels" method="get" target="_blank">
              <div className="mb-3 hidden items-center justify-between gap-3 md:flex">
                <p className="text-[13px] text-slate">
                  Zaznacz sprzęt, aby wydrukować naklejki (24 na arkusz A4). Zestawienia CSV:{' '}
                  <a href="/api/csv/by-department" download className="underline underline-offset-4">według działu</a>,{' '}
                  <a href="/api/csv/by-person" download className="underline underline-offset-4">według osoby</a>.
                </p>
                <Button type="submit" variant="outline">Drukuj naklejki</Button>
              </div>
              {/* Telefon: lista kart. */}
              <ul className="grid gap-3 md:hidden">
                {items.map((e) => (
                  <li key={e.id}>
                    <Link href={`/sprzet/${e.id}`} className="block rounded-lg border border-mist bg-canvas p-4">
                      <span className="flex items-start justify-between gap-3">
                        <span className="font-medium text-graphite">{e.name}</span>
                        <StatusBadge status={e.status} />
                      </span>
                      <span className="mt-1 block font-mono text-[13px] text-steel">{e.inventoryNumber}</span>
                      <span className="mt-1 block text-[13px] text-slate">
                        {e.building ? `${e.building} / ${e.room}` : e.room}
                        {e.holder ? ` · ${e.holder}` : ''}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>

              {/* Komputer: tabela. */}
              <div className="hidden overflow-x-auto rounded-lg border border-mist bg-canvas md:block">
                <table className="w-full text-[15px]">
                  <thead>
                    <tr className="bg-ash text-left text-[13px] text-slate">
                      <th scope="col" className="w-10 px-4 py-2.5"><span className="sr-only">Zaznacz</span></th>
                      {['Nr inwentarzowy', 'Nazwa', 'Kategoria', 'Status', 'Pomieszczenie', 'Posiadacz'].map((c) => (
                        <th key={c} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((e) => (
                      <tr key={e.id} className="border-t border-mist hover:bg-fog">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox" name="equipment" value={e.id}
                            aria-label={`Zaznacz ${e.inventoryNumber}`} className="size-4 accent-[#202020]"
                          />
                        </td>
                        <td className="px-4 py-3 font-mono text-[14px] whitespace-nowrap">
                          <Link href={`/sprzet/${e.id}`} className="underline decoration-ember underline-offset-4">
                            {e.inventoryNumber}
                          </Link>
                        </td>
                        <td className="px-4 py-3 font-medium text-graphite">{e.name}</td>
                        <td className="px-4 py-3 text-steel">{e.category}</td>
                        <td className="px-4 py-3"><StatusBadge status={e.status} /></td>
                        <td className="px-4 py-3 text-steel">{e.building ? `${e.building} / ${e.room}` : e.room}</td>
                        <td className="px-4 py-3 text-steel">
                          {e.holder ?? '—'}
                          {e.department && <span className="block text-[13px] text-slate">{e.department}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </form>
          )}

          {pages > 1 && (
            <nav aria-label="Strony" className="mt-4 flex items-center justify-between text-[15px]">
              {filters.page > 1 ? (
                <Link href={pageHref(filters.page - 1)} className={buttonVariants({ variant: 'outline' })}>‹ Poprzednia</Link>
              ) : <span />}
              <span className="text-steel tabular-nums">Strona {filters.page} z {pages}</span>
              {filters.page < pages ? (
                <Link href={pageHref(filters.page + 1)} className={buttonVariants({ variant: 'outline' })}>Następna ›</Link>
              ) : <span />}
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
