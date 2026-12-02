'use client';

import { buttonVariants } from '@/components/ui/button';

/** Otwiera arkusz na ekranie w osobnym, wąskim oknie, które można ustawić obok strony ze stanowiskami. */
export function OpenSheetLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="arkusz-badania"
      className={buttonVariants({ size: 'sm', variant: 'ghost' })}
      onClick={(event) => {
        const opened = window.open(href, 'arkusz-badania', 'popup,width=620,height=900');
        // Gdy przeglądarka zablokuje okno, zadziała zwykły odnośnik w nowej karcie.
        if (opened) event.preventDefault();
      }}
    >
      Arkusz na ekranie
    </a>
  );
}
