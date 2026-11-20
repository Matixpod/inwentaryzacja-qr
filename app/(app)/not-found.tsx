import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';

// Także odpowiedź na cudzy obiekt: nie zdradzamy, czy istnieje.
export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16">
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Nie ma takiej strony</h1>
      <p className="mt-3 text-[15px] text-steel">Adres jest błędny albo nie masz dostępu do tego obiektu.</p>
      <Link href="/" className={`${buttonVariants()} mt-6 w-fit`}>Przejdź do pulpitu</Link>
    </div>
  );
}
