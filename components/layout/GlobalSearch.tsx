import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * Jedno pole wyszukiwania dla sprzętu, osób i pomieszczeń (§12). Zwykły
 * formularz GET: wynik ma własny adres, który da się odświeżyć i udostępnić.
 */
export function GlobalSearch({ query = '', autoFocus = false }: { query?: string; autoFocus?: boolean }) {
  return (
    <form action="/szukaj" method="get" role="search" className="flex max-w-xl gap-2">
      <label htmlFor="global-search" className="sr-only">Szukaj sprzętu, osoby lub pomieszczenia</label>
      <Input
        id="global-search"
        name="q"
        type="search"
        defaultValue={query}
        autoFocus={autoFocus}
        maxLength={100}
        placeholder="nazwa, numer inwentarzowy lub seryjny, nazwisko, pomieszczenie"
        className="h-11 md:h-10"
      />
      <Button type="submit" className="h-11 md:h-10">
        <Search aria-hidden className="size-4" />
        Szukaj
      </Button>
    </form>
  );
}
