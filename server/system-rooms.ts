import type { RoomKind } from '@prisma/client';

// Pomieszczenia systemowe wstawiane przez migrację `init`. Nie da się ich usunąć
// ani zmienić im rodzaju. Stałe identyfikatory i kody QR pozwalają odtworzyć je
// po wyczyszczeniu bazy (testy, dane demonstracyjne).
export const SYSTEM_ROOMS: ReadonlyArray<{
  id: string;
  name: string;
  kind: Exclude<RoomKind, 'STANDARD'>;
  qrCode: string;
}> = [
  { id: 'room_warehouse', name: 'Magazyn', kind: 'WAREHOUSE', qrCode: 'MAGAZYN' },
  { id: 'room_service', name: 'Serwis IT', kind: 'SERVICE', qrCode: 'SERW2CE' },
  { id: 'room_offsite', name: 'Poza siedzibą', kind: 'OFFSITE', qrCode: 'PZASEDZ' },
];
