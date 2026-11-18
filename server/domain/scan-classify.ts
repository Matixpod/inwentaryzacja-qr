import type { ScanResult, SessionScope } from '@prisma/client';

// Klasyfikacja skanu w sesji inwentaryzacyjnej (projekt systemu, §9.4).
// Moduł jest czysty: dostaje fakty odczytane z bazy i zwraca wynik.

export type ClassifyInput = {
  /** Sprzęt znaleziony po kodzie; `null`: kodu nie ma w systemie. */
  equipment: { id: string; holderId: string | null } | null;
  /** Pozycja listy oczekiwanej tej sesji; `null`: sprzętu nie ma na liście. */
  expected: { expectedRoomId: string } | null;
  scope: SessionScope;
  scannedRoomId: string | null;
  scannerId: string;
  /** Wcześniejszy zaliczony, niecofnięty skan tego sprzętu w tej sesji. */
  priorCounted: { roomId: string | null } | null;
};

/** Wyniki, które potwierdzają fizyczną obecność sprzętu („zaliczony skan”). */
const COUNTED: ReadonlyArray<ScanResult> = ['MATCH', 'MATCH_REMOTE', 'OTHER_ROOM', 'SURPLUS'];

export const COUNTED_RESULTS = COUNTED as ScanResult[];

export function isCounted(result: ScanResult): boolean {
  return COUNTED.includes(result);
}

/** Kolejność reguł ma znaczenie: zakaz potwierdzania własnego sprzętu wyprzedza resztę. */
export function classifyScan(i: ClassifyInput): ScanResult {
  if (!i.equipment) return 'UNKNOWN_CODE';
  if (i.equipment.holderId === i.scannerId) return 'NOT_ALLOWED';
  if (i.priorCounted) {
    // Ten sam kod w dwóch pokojach to sygnał zdublowanej naklejki; w sesji działu pokój nie ma znaczenia.
    const sameRoom = i.scope === 'DEPARTMENT' || i.priorCounted.roomId === i.scannedRoomId;
    return sameRoom ? 'ALREADY_SCANNED' : 'SUSPICIOUS';
  }
  if (!i.expected) return 'SURPLUS';
  if (i.scope === 'DEPARTMENT') return 'MATCH';
  return i.expected.expectedRoomId === i.scannedRoomId ? 'MATCH' : 'OTHER_ROOM';
}
