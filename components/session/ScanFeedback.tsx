import type { ScanResult } from '@prisma/client';
import {
  AlertTriangle, Ban, Check, CircleHelp, type LucideIcon, MapPin, PackagePlus, RotateCw,
} from 'lucide-react';
import { SCAN_RESULT_LABELS } from '@/server/domain/labels';

// Kolory wyników skanu (projekt systemu §9.4, DESIGN.md sekcja 2). Pasek wyniku
// to jedyne miejsce, gdzie kolor stanu wypełnia dużą powierzchnię: skanujący
// ma rozpoznać wynik kątem oka, bez czytania.
export const SCAN_TONE: Record<ScanResult, { box: string; icon: LucideIcon; sound: 'ok' | 'warn' | 'error' | 'none' }> = {
  MATCH: { box: 'bg-ok-bg text-ok', icon: Check, sound: 'ok' },
  MATCH_REMOTE: { box: 'bg-ok-bg text-ok', icon: Check, sound: 'ok' },
  OTHER_ROOM: { box: 'bg-warn-bg text-warn', icon: MapPin, sound: 'warn' },
  SURPLUS: { box: 'bg-surplus-bg text-surplus', icon: PackagePlus, sound: 'warn' },
  UNKNOWN_CODE: { box: 'bg-danger-bg text-danger', icon: CircleHelp, sound: 'error' },
  ALREADY_SCANNED: { box: 'bg-ash text-steel', icon: RotateCw, sound: 'none' },
  SUSPICIOUS: { box: 'bg-warn-bg text-warn', icon: AlertTriangle, sound: 'error' },
  NOT_ALLOWED: { box: 'bg-danger-bg text-danger', icon: Ban, sound: 'error' },
};

export type FeedbackView =
  | { kind: 'idle'; title: string }
  | { kind: 'pending' }
  | { kind: 'error'; title: string; detail: string }
  | { kind: 'room'; name: string }
  | { kind: 'scan'; result: ScanResult; message: string; equipment?: { id: string; name: string; inventoryNumber: string } };

/** Pasek wyniku: stałe miejsce i wysokość co najmniej 72 px, żeby ekran nie skakał. */
export function ScanFeedback({ view }: { view: FeedbackView }) {
  let box = 'bg-canvas text-steel';
  let Icon: LucideIcon | null = null;
  let title = '';
  let detail: string | null = null;

  if (view.kind === 'idle') title = view.title;
  else if (view.kind === 'pending') title = 'Sprawdzanie…';
  else if (view.kind === 'error') {
    box = 'bg-danger-bg text-danger';
    Icon = AlertTriangle;
    title = view.title;
    detail = view.detail;
  } else if (view.kind === 'room') {
    box = 'bg-ash text-graphite';
    Icon = MapPin;
    title = `Bieżące pomieszczenie: ${view.name}`;
    detail = 'Skanuj sprzęt, który tu stoi.';
  } else {
    const tone = SCAN_TONE[view.result];
    box = tone.box;
    Icon = tone.icon;
    title = SCAN_RESULT_LABELS[view.result];
    // Dla wyniku „zgodny” komunikat powtarzałby tytuł: pokazujemy sam sprzęt.
    const text = view.message === 'Zgodny' ? null : view.message;
    const item = view.equipment ? `${view.equipment.name} · ${view.equipment.inventoryNumber}` : null;
    detail = [item, text].filter(Boolean).join(' — ') || null;
  }

  return (
    <div
      role="status"
      aria-label="Wynik skanu"
      aria-live="assertive"
      className={`flex min-h-[72px] items-center gap-3 rounded-lg border border-mist px-4 py-3 ${box}`}
    >
      {Icon && <Icon aria-hidden className="size-7 shrink-0" />}
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {detail && <p className="text-[15px]">{detail}</p>}
      </div>
    </div>
  );
}
