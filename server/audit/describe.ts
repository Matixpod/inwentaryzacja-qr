import type { AuditEvent, ConfirmationState, EquipmentStatus, PrismaClient, ScanResult, TicketStage } from '@prisma/client';
import type { Tx } from '@/server/db';
import {
  CONFIRMATION_LABELS, SCAN_RESULT_LABELS, STATUS_LABELS, TICKET_STAGE_LABELS,
} from '@/server/domain/labels';

// Opis zmiany zapisanej we wpisie rejestru zdarzeń, słowami zamiast surowego
// JSON: „W magazynie → Wydany; posiadacz: — → Anna Kowalska”. Wspólny dla
// karty sprzętu, przeglądu historii i eksportu CSV.

type Json = Record<string, unknown>;
const asObject = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const roomLabel = (r: { name: string; building: { name: string } | null }) =>
  r.building ? `${r.building.name} / ${r.name}` : r.name;

/** Opisy zmian dla wielu wpisów naraz: nazwy pokoi i osób pobierane są dwoma zapytaniami. */
export async function describeChanges(db: Tx | PrismaClient, events: AuditEvent[]): Promise<Map<string, string>> {
  const states = events.flatMap((e) => [asObject(e.before), asObject(e.after)]);
  const roomIds = [...new Set(states.flatMap((s) => (text(s.roomId) ? [s.roomId as string] : [])))];
  const userIds = [...new Set(states.flatMap((s) => [s.holderId, s.userId].flatMap((v) => (text(v) ? [v as string] : []))))];
  const [rooms, users] = await Promise.all([
    roomIds.length ? db.room.findMany({ where: { id: { in: roomIds } }, include: { building: true } }) : [],
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } } }) : [],
  ]);
  const roomName = new Map(rooms.map((r) => [r.id, roomLabel(r)]));
  const userName = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  const person = (id: unknown) => (text(id) ? (userName.get(id as string) ?? '?') : '—');

  const result = new Map<string, string>();
  for (const e of events) {
    const before = asObject(e.before);
    const after = asObject(e.after);
    const parts: string[] = [];

    // Stan sprzętu: status, pomieszczenie, posiadacz.
    if (text(before.status) && text(after.status) && before.status !== after.status) {
      parts.push(`${STATUS_LABELS[before.status as EquipmentStatus] ?? before.status} → ${STATUS_LABELS[after.status as EquipmentStatus] ?? after.status}`);
    }
    if (text(before.roomId) && text(after.roomId) && before.roomId !== after.roomId) {
      parts.push(`pomieszczenie: ${roomName.get(before.roomId as string) ?? '?'} → ${roomName.get(after.roomId as string) ?? '?'}`);
    }
    if ('holderId' in before && 'holderId' in after && before.holderId !== after.holderId) {
      parts.push(`posiadacz: ${person(before.holderId)} → ${person(after.holderId)}`);
    }
    // Zgłoszenie: etap; odbiór: potwierdzenie; skan: wynik; zespół: osoba.
    if (text(after.stage) && before.stage !== after.stage) {
      const from = text(before.stage) ? `${TICKET_STAGE_LABELS[before.stage as TicketStage]} → ` : '';
      parts.push(`etap: ${from}${TICKET_STAGE_LABELS[after.stage as TicketStage] ?? after.stage}`);
    }
    if (text(after.confirmation)) {
      parts.push(CONFIRMATION_LABELS[after.confirmation as ConfirmationState] ?? String(after.confirmation));
    }
    const scanResult = text(after.result) ?? (e.type === 'SCAN_UNDONE' ? text(before.result) : null);
    if (scanResult && (e.type === 'SESSION_SCAN' || e.type === 'SCAN_UNDONE')) {
      parts.push(`wynik: ${SCAN_RESULT_LABELS[scanResult as ScanResult] ?? scanResult}`);
    }
    if (e.type === 'SESSION_MEMBER_ADDED' && text(after.userId)) parts.push(`osoba: ${person(after.userId)}`);

    result.set(e.id.toString(), parts.join('; '));
  }
  return result;
}
