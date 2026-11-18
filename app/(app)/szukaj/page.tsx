import type { Metadata } from 'next';
import Link from 'next/link';
import { GlobalSearch } from '@/components/layout/GlobalSearch';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { searchGlobal, type Hit } from '@/server/services/search';

export const metadata: Metadata = { title: 'Szukaj' };

function Group({ title, hits }: { title: string; hits: Hit[] }) {
  if (hits.length === 0) return null;
  return (
    <section aria-label={title} className="rounded-lg border border-mist bg-canvas">
      <h2 className="border-b border-mist px-4 py-3 text-base font-semibold md:px-5">{title} ({hits.length})</h2>
      <ul>
        {hits.map((hit) => (
          <li key={hit.id} className="border-b border-mist last:border-b-0">
            <Link href={hit.href} className="block px-4 py-3 outline-none hover:bg-fog focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:px-5">
              <span className="block text-[15px] font-medium">{hit.label}</span>
              <span className="block text-[13px] text-slate">{hit.sublabel}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function SearchPage({ searchParams }: PageProps<'/szukaj'>) {
  const params = await searchParams;
  const q = (Array.isArray(params.q) ? params.q[0] : params.q) ?? '';
  let result;
  try {
    result = await searchGlobal(await getActor(), q);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Wyszukiwarka jest dostępna dla Technika i Admina." />;
    }
    throw e;
  }
  const total = result.equipment.length + result.users.length + result.rooms.length;
  const asked = q.trim().length >= 2;

  return (
    <>
      <PageHeader title="Szukaj" description="Sprzęt, osoby i pomieszczenia w jednym miejscu. Drobna literówka nie przeszkadza." />
      <GlobalSearch query={q} autoFocus={!asked} />
      <div className="mt-5 grid max-w-3xl gap-3 md:gap-5">
        {asked && total === 0 && (
          <p role="status" className="rounded-lg border border-mist bg-canvas p-4 text-[15px] text-steel md:p-5">
            Nic nie znaleziono dla „{q.trim()}”. Sprawdź pisownię albo wpisz fragment numeru inwentarzowego.
          </p>
        )}
        {!asked && q.trim().length > 0 && (
          <p role="status" className="text-[15px] text-steel">Wpisz co najmniej dwa znaki.</p>
        )}
        <Group title="Sprzęt" hits={result.equipment} />
        <Group title="Osoby" hits={result.users} />
        <Group title="Pomieszczenia" hits={result.rooms} />
      </div>
    </>
  );
}
