import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Brak dostępu' };

export default function NoAccessPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16">
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Brak dostępu</h1>
      <p className="mt-3 text-[15px] text-steel">
        To konto nie ma dostępu do systemu albo zostało dezaktywowane. Jeśli logujesz się
        pierwszy raz, potwierdź adres e-mail (link w wiadomości od systemu logowania)
        i zaloguj się ponownie. W innym przypadku skontaktuj się z administratorem.
      </p>
      <a
        href="/auth/logout"
        className="mt-6 flex h-11 w-fit items-center rounded-[20px] bg-graphite px-5 font-heading text-[15px] tracking-[-0.02em] text-canvas"
      >
        Wyloguj
      </a>
    </main>
  );
}
