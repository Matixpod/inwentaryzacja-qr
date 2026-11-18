import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { PageHeader } from '@/components/layout/PageHeader';
import { buttonVariants } from '@/components/ui/button';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { qrUrl } from '@/server/qr/codes';
import { getRoomContents } from '@/server/services/scan-resolve';

export const metadata: Metadata = { title: 'Pomieszczenie' };

export default async function RoomPage({ params }: PageProps<'/pomieszczenia/[id]'>) {
  const { id } = await params;
  let contents;
  try {
    contents = await getRoomContents(await getActor(), id);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Zawartość pomieszczeń widzi Technik i Admin." />;
    }
    throw e;
  }
  const { room, items } = contents;
  // „Poza siedzibą” to lokalizacja wirtualna: bez naklejki.
  const qrSvg =
    room.kind === 'OFFSITE'
      ? null
      : await QRCode.toString(qrUrl(room.qrCode), { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title={room.building ? `${room.building} / ${room.name}` : room.name}
          description={`Sprzęt w tym pomieszczeniu: ${items.length} szt.`}
        />
        {qrSvg && (
          <div className="text-center">
            <span
              role="img"
              aria-label={`Kod QR pomieszczenia ${room.name}`}
              className="block size-24 [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            <span className="block font-mono text-[13px] text-slate">{room.qrCode}</span>
            <a href={`/api/pdf/labels?rooms=${room.id}`} target="_blank" rel="noopener" className="text-[13px] underline underline-offset-4">
              Drukuj naklejkę
            </a>
          </div>
        )}
      </div>

      {room.kind !== 'OFFSITE' && items.length > 0 && (
        <Link href={`/inwentaryzacja/nowa?roomId=${room.id}`} className={`${buttonVariants({ variant: 'outline' })} mb-5`}>
          Rozpocznij inwentaryzację tego pomieszczenia
        </Link>
      )}

      {items.length === 0 ? (
        <p className="rounded-lg border border-mist bg-canvas p-8 text-center text-[15px] text-steel">
          W tym pomieszczeniu nie ma sprzętu.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {items.map((e) => (
            <li key={e.id}>
              <Link href={`/sprzet/${e.id}`} className="block rounded-lg border border-mist bg-canvas p-4 hover:border-graphite">
                <span className="flex items-start justify-between gap-3">
                  <span className="font-medium text-graphite">{e.name}</span>
                  <StatusBadge status={e.status} />
                </span>
                <span className="mt-1 block font-mono text-[13px] text-steel">{e.inventoryNumber}</span>
                {e.holder && <span className="mt-1 block text-[13px] text-slate">{e.holder}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
