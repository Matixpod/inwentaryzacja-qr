'use client';

import {
  ClipboardList, History, LayoutGrid, type LucideIcon, Menu, Package, ScanLine, Search, Settings, Laptop, Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { NavItem } from '@/server/auth/navigation';

const ICONS: Record<string, LucideIcon> = {
  '/': LayoutGrid,
  '/moj-sprzet': Laptop,
  '/skanuj': ScanLine,
  '/sprzet': Package,
  '/zgloszenia': Wrench,
  '/inwentaryzacja': ClipboardList,
  '/szukaj': Search,
  '/historia': History,
  '/admin': Settings,
};

function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

const itemClass =
  'flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

/** Dolny pasek nawigacji na telefonie (DESIGN.md, sekcja 5). Od `lg` zastępuje go pasek górny. */
export function BottomNav({ bar, more }: { bar: NavItem[]; more: NavItem[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const moreActive = more.some((i) => isActive(pathname, i.href));

  return (
    <nav
      aria-label="Nawigacja główna"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-mist bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {open && (
        <ul id="bottom-nav-more" className="grid border-b border-mist px-2 py-2">
          {more.map((item) => {
            const Icon = ICONS[item.href] ?? LayoutGrid;
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={`flex h-12 items-center gap-3 rounded-lg px-3 text-base ${active ? 'bg-ash text-graphite' : 'text-steel'}`}
                >
                  <Icon aria-hidden className="size-5" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <ul className="mx-auto flex max-w-md items-center">
        {bar.map((item) => {
          const Icon = ICONS[item.href] ?? LayoutGrid;
          const active = isActive(pathname, item.href);
          const scan = item.href === '/skanuj';
          return (
            <li key={item.href} className="flex min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className={`${itemClass} ${active ? 'text-graphite' : 'text-slate'}`}
              >
                {scan ? (
                  // Skaner to główna czynność na telefonie: okrągły grafitowy przycisk.
                  <span className="-mt-5 flex size-12 items-center justify-center rounded-full bg-graphite text-canvas ring-4 ring-canvas">
                    <Icon aria-hidden className="size-6" />
                  </span>
                ) : (
                  <Icon aria-hidden className={`size-5 ${active ? 'text-ember' : ''}`} />
                )}
                <span className="max-w-full truncate px-1">{item.label}</span>
              </Link>
            </li>
          );
        })}
        {more.length > 0 && (
          <li className="flex min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={open}
              aria-controls="bottom-nav-more"
              onClick={() => setOpen((v) => !v)}
              className={`${itemClass} ${open || moreActive ? 'text-graphite' : 'text-slate'}`}
            >
              <Menu aria-hidden className={`size-5 ${moreActive && !open ? 'text-ember' : ''}`} />
              <span>Więcej</span>
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}
