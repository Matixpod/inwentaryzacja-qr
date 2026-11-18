import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { listDictionaries } from '@/server/services/dictionaries';

export const metadata: Metadata = { title: 'Administracja' };

export default async function AdminPage() {
  const d = await listDictionaries(await getActor());
  const tiles = [
    { href: '/admin/budynki', label: 'Budynki', count: d.buildings.length },
    { href: '/admin/pomieszczenia', label: 'Pomieszczenia', count: d.rooms.length },
    { href: '/admin/dzialy', label: 'Działy', count: d.departments.length },
    { href: '/admin/kategorie', label: 'Kategorie sprzętu', count: d.categories.length },
  ];
  return (
    <>
      <PageHeader title="Administracja" description="Słowniki, na których opiera się ewidencja sprzętu." />
      <div className="grid grid-cols-2 gap-3 md:gap-5 lg:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="rounded-lg border border-mist bg-canvas p-4 outline-none hover:border-graphite focus-visible:ring-2 focus-visible:ring-ring">
            <span className="block text-[13px] font-medium text-steel">{t.label}</span>
            <span className="mt-2 block text-[28px] leading-8 font-semibold tabular-nums">{t.count}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
