import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';

const SECTIONS = [
  { href: '/admin/budynki', label: 'Budynki' },
  { href: '/admin/pomieszczenia', label: 'Pomieszczenia' },
  { href: '/admin/dzialy', label: 'Działy' },
  { href: '/admin/kategorie', label: 'Kategorie' },
  { href: '/admin/uzytkownicy', label: 'Użytkownicy' },
  { href: '/admin/import', label: 'Import sprzętu' },
];

export default async function AdminLayout({ children }: LayoutProps<'/admin'>) {
  const actor = await getActor();
  // Wygoda interfejsu: właściwą ochroną jest requireRole w każdym serwisie.
  if (actor.role !== 'ADMIN') {
    return (
      <PageHeader
        title="Brak uprawnień"
        description="Ta część systemu jest dostępna tylko dla administratora."
      />
    );
  }
  return (
    <>
      <nav aria-label="Administracja" className="mb-6 flex flex-wrap gap-x-5 gap-y-2 border-b border-mist pb-3 text-[15px]">
        {SECTIONS.map((s) => (
          <Link key={s.href} href={s.href} className="text-steel underline-offset-4 hover:text-graphite hover:underline hover:decoration-ember">
            {s.label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
