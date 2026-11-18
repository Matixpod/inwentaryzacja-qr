import { redirect } from 'next/navigation';
import { BottomNav } from '@/components/layout/BottomNav';
import { NavLinks } from '@/components/layout/NavLinks';
import { getActor, type Actor } from '@/server/auth/actor';
import { mobileNavigationFor, navigationFor } from '@/server/auth/navigation';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { ROLE_LABELS } from '@/server/domain/labels';

/** Aktor bieżącego żądania albo przekierowanie: logowanie lub strona braku dostępu. */
async function requireActor(): Promise<Actor> {
  try {
    return await getActor();
  } catch (e) {
    if (e instanceof DomainError && e.code === 'UNAUTHENTICATED') redirect('/auth/login');
    if (e instanceof DomainError && e.code === 'FORBIDDEN') redirect('/brak-dostepu');
    throw e;
  }
}

export default async function AppLayout({ children }: LayoutProps<'/'>) {
  const actor = await requireActor();
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { firstName: true, lastName: true },
  });

  const items = navigationFor(actor.role);
  // Pełna nawigacja Admina nie mieści się obok podpisu: zostaje sam przycisk wylogowania.
  const dense = items.length > 7;

  return (
    <>
      <header className="border-b border-mist bg-canvas">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 md:px-6 lg:px-8">
          <span className="font-heading text-xl tracking-[-0.02em] text-graphite">
            Ewidencja sprzętu
          </span>
          <div className="hidden min-w-0 lg:block lg:flex-1">
            <NavLinks items={items} dense={dense} />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-4 text-sm">
            <span className={`text-right leading-tight ${dense ? 'lg:sr-only' : ''}`}>
              <span className="block font-medium text-graphite">
                {user.firstName} {user.lastName}
              </span>
              <span className="block text-xs text-slate">{ROLE_LABELS[actor.role]}</span>
            </span>
            {/* Trasy /auth/* obsługuje proxy, dlatego zwykły odnośnik, nie <Link>. */}
            <a
              href="/auth/logout"
              title={`${user.firstName} ${user.lastName} (${ROLE_LABELS[actor.role]})`}
              className="flex h-10 items-center rounded-[20px] border border-graphite px-5 font-heading text-[15px] tracking-[-0.02em] text-graphite hover:bg-ash"
            >
              Wyloguj
            </a>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-6 pb-28 md:px-6 lg:px-8 lg:py-8">
        {children}
      </main>
      <BottomNav {...mobileNavigationFor(actor.role)} />
    </>
  );
}
