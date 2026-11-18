'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { NavItem } from '@/server/auth/navigation';

function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

/** Pozycje nawigacji w pigułce; aktywna ma białe tło (DESIGN.md, sekcja 5). */
export function NavLinks({ items, dense = false }: { items: NavItem[]; dense?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Nawigacja główna" className="-mx-1 overflow-x-auto px-1">
      <ul className="flex w-max items-center gap-1 rounded-full bg-ash p-1">
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex h-9 items-center rounded-full ${dense ? 'px-3' : 'px-4'} font-heading text-[15px] tracking-[-0.02em] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active ? 'bg-canvas text-graphite' : 'text-steel hover:text-graphite'
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
