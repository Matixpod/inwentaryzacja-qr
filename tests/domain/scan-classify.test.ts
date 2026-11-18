import { describe, expect, it } from 'vitest';
import { classifyScan, isCounted, type ClassifyInput } from '@/server/domain/scan-classify';

const base: ClassifyInput = {
  equipment: { id: 'e1', holderId: 'anna' },
  expected: { expectedRoomId: 'r214' },
  scope: 'ROOMS',
  scannedRoomId: 'r214',
  scannerId: 'tomek',
  priorCounted: null,
};
const classify = (over: Partial<ClassifyInput>) => classifyScan({ ...base, ...over });

describe('classifyScan (§9.4)', () => {
  it('brak sprzętu o tym kodzie → UNKNOWN_CODE', () => {
    expect(classify({ equipment: null, expected: null })).toBe('UNKNOWN_CODE');
  });

  it('posiadacz skanuje własny sprzęt → NOT_ALLOWED (przed ALREADY_SCANNED)', () => {
    expect(classify({ scannerId: 'anna' })).toBe('NOT_ALLOWED');
    expect(classify({ scannerId: 'anna', priorCounted: { roomId: 'r214' } })).toBe('NOT_ALLOWED');
    // Także wtedy, gdy sprzętu nie ma na liście.
    expect(classify({ scannerId: 'anna', expected: null })).toBe('NOT_ALLOWED');
  });

  it('ponowny skan w tym samym pokoju → ALREADY_SCANNED', () => {
    expect(classify({ priorCounted: { roomId: 'r214' } })).toBe('ALREADY_SCANNED');
  });

  it('ten sam kod w innym pokoju → SUSPICIOUS', () => {
    expect(classify({ priorCounted: { roomId: 'r215' } })).toBe('SUSPICIOUS');
    // Nadwyżka zeskanowana drugi raz gdzie indziej też jest podejrzana.
    expect(classify({ expected: null, priorCounted: { roomId: 'r215' } })).toBe('SUSPICIOUS');
  });

  it('DEPARTMENT: ponowny skan to zawsze ALREADY_SCANNED, pokój nie ma znaczenia', () => {
    expect(classify({ scope: 'DEPARTMENT', scannedRoomId: null, priorCounted: { roomId: 'r215' } })).toBe('ALREADY_SCANNED');
    expect(classify({ scope: 'DEPARTMENT', scannedRoomId: 'r214', priorCounted: { roomId: null } })).toBe('ALREADY_SCANNED');
  });

  it('sprzętu nie ma na liście oczekiwanej → SURPLUS', () => {
    expect(classify({ expected: null })).toBe('SURPLUS');
    expect(classify({ expected: null, scope: 'DEPARTMENT', scannedRoomId: null })).toBe('SURPLUS');
  });

  it('DEPARTMENT: zgodny niezależnie od pokoju', () => {
    expect(classify({ scope: 'DEPARTMENT', scannedRoomId: null, expected: { expectedRoomId: 'offsite' } })).toBe('MATCH');
    expect(classify({ scope: 'DEPARTMENT', scannedRoomId: 'r215' })).toBe('MATCH');
  });

  it('ROOMS: w swoim pokoju → MATCH, w innym → OTHER_ROOM', () => {
    expect(classify({})).toBe('MATCH');
    expect(classify({ scannedRoomId: 'r215' })).toBe('OTHER_ROOM');
  });

  it('sprzęt bez posiadacza skanuje każdy', () => {
    expect(classify({ equipment: { id: 'e1', holderId: null } })).toBe('MATCH');
  });
});

describe('isCounted', () => {
  it('zaliczone są tylko wyniki potwierdzające obecność sprzętu', () => {
    expect((['MATCH', 'MATCH_REMOTE', 'OTHER_ROOM', 'SURPLUS'] as const).every(isCounted)).toBe(true);
    expect((['UNKNOWN_CODE', 'ALREADY_SCANNED', 'SUSPICIOUS', 'NOT_ALLOWED'] as const).some(isCounted)).toBe(false);
  });
});
