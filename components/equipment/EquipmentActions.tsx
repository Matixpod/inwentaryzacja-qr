'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';
import type { EquipmentAction } from '@/server/domain/equipment-actions';

type Option = { id: string; label: string };
type RoomOption = Option & { kind: 'STANDARD' | 'WAREHOUSE' | 'SERVICE' | 'OFFSITE' };

/** Operacje wykonywane w oknie na karcie; zgłoszenia i druk mają własne ekrany. */
type DialogOp =
  | 'ASSIGN' | 'TRANSFER' | 'RETURN' | 'MOVE' | 'INSTALL' | 'UNINSTALL' | 'RETIRE' | 'UNRETIRE' | 'DISPOSE';

const OPS: Record<DialogOp, { button: string; title: string; description: string; submit: string; danger?: boolean }> = {
  ASSIGN: { button: 'Przypisz', title: 'Przypisanie sprzętu', description: 'Sprzęt otrzyma status „Wydany”, a osoba zadanie potwierdzenia odbioru.', submit: 'Przypisz' },
  TRANSFER: { button: 'Przekaż', title: 'Przekazanie innej osobie', description: 'Dotychczasowe przypisanie zostanie zakończone, powstanie nowy protokół.', submit: 'Przekaż' },
  RETURN: { button: 'Zwrot', title: 'Zwrot sprzętu', description: 'Sprzęt wróci do puli wolnego sprzętu, powstanie protokół zwrotu.', submit: 'Przyjmij zwrot' },
  MOVE: { button: 'Przenieś', title: 'Przeniesienie', description: 'Zmienia się tylko pomieszczenie. Status i posiadacz zostają.', submit: 'Przenieś' },
  INSTALL: { button: 'Zainstaluj', title: 'Instalacja sprzętu wspólnego', description: 'Sprzęt otrzyma status „W użyciu”, bez posiadacza.', submit: 'Zainstaluj' },
  UNINSTALL: { button: 'Zdemontuj', title: 'Demontaż', description: 'Sprzęt wróci do puli wolnego sprzętu.', submit: 'Zdemontuj' },
  RETIRE: { button: 'Do likwidacji', title: 'Oznaczyć do likwidacji?', description: 'Sprzęt zostanie wycofany i będzie czekał na decyzję administratora.', submit: 'Oznacz do likwidacji', danger: true },
  UNRETIRE: { button: 'Cofnij likwidację', title: 'Cofnąć decyzję o likwidacji?', description: 'Sprzęt wróci do Magazynu jako wolny.', submit: 'Cofnij decyzję' },
  DISPOSE: { button: 'Zlikwiduj', title: 'Zlikwidować sprzęt?', description: 'To stan końcowy: sprzęt zostanie w ewidencji z pełną historią, ale nie wróci do użytku.', submit: 'Zlikwiduj', danger: true },
};

const ORDER: DialogOp[] = ['ASSIGN', 'TRANSFER', 'RETURN', 'MOVE', 'INSTALL', 'UNINSTALL', 'UNRETIRE', 'RETIRE', 'DISPOSE'];

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10';

type Props = {
  actions: EquipmentAction[];
  currentRoomId: string;
  currentHolderId: string | null;
  mobile: boolean;
  people: Option[];
  rooms: RoomOption[];
  action: (values: Record<string, string>) => Promise<Result<{ protocolNumber: string | null }>>;
};

export function EquipmentActions(props: Props) {
  const [op, setOp] = useState<DialogOp | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));

  const available = ORDER.filter((o) => props.actions.includes(o));
  if (available.length === 0) return null;

  const open = (next: DialogOp) => {
    setError(null);
    setValues({
      userId: '',
      // Zwrot i demontaż: puste = Magazyn; przypisanie: puste = bez zmiany miejsca.
      roomId: '',
      offsite: 'false',
      condition: '',
    });
    setOp(next);
  };

  const submit = () => {
    if (!op) return;
    startTransition(async () => {
      const result = await props.action({ ...values, op });
      if (result.ok) {
        toast.success(
          result.data.protocolNumber ? `Zapisano. Protokół ${result.data.protocolNumber}` : 'Zapisano',
        );
        setOp(null);
      } else {
        setError(result.message);
      }
    });
  };

  const handover = op === 'ASSIGN' || op === 'TRANSFER';
  const offsite = values.offsite === 'true';
  // Pomieszczenia dopuszczalne dla danej operacji (serwer sprawdza to samo).
  const roomChoices = props.rooms.filter((r) => {
    if (op === 'INSTALL') return r.kind === 'STANDARD' || r.kind === 'SERVICE';
    if (op === 'MOVE') return r.id !== props.currentRoomId && (r.kind !== 'OFFSITE' || (props.mobile && props.currentHolderId));
    return r.kind !== 'OFFSITE';
  });
  const people = props.people.filter((p) => p.id !== props.currentHolderId);
  const meta = op ? OPS[op] : null;

  return (
    <>
      {/* `contents`: przyciski układa kontener karty, razem z odnośnikami zgłoszeń. */}
      <div className="contents">
        {available.map((o) => (
          <Button
            key={o}
            variant={o === available[0] && !OPS[o].danger ? 'default' : OPS[o].danger ? 'destructive' : 'outline'}
            onClick={() => open(o)}
          >
            {OPS[o].button}
          </Button>
        ))}
      </div>

      <Dialog open={op !== null} onOpenChange={(isOpen) => !isOpen && !pending && setOp(null)}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <DialogHeader>
              <DialogTitle>{meta?.title}</DialogTitle>
              <DialogDescription>{meta?.description}</DialogDescription>
            </DialogHeader>

            {handover && (
              <div className="grid gap-1.5">
                <Label htmlFor="op-user">Osoba</Label>
                <select id="op-user" required className={selectClass} value={values.userId ?? ''} onChange={(e) => set('userId', e.target.value)}>
                  <option value="" disabled>— wybierz —</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </div>
            )}

            {handover && props.mobile && (
              <label className="flex items-center gap-2 text-[15px]">
                <input type="checkbox" className="size-4 accent-[#202020]" checked={offsite} onChange={(e) => set('offsite', String(e.target.checked))} />
                Wydany do pracy poza siedzibą
              </label>
            )}

            {(op === 'MOVE' || op === 'INSTALL' || op === 'RETURN' || op === 'UNINSTALL' || (handover && !offsite)) && (
              <div className="grid gap-1.5">
                <Label htmlFor="op-room">Pomieszczenie</Label>
                <select
                  id="op-room"
                  className={selectClass}
                  required={op === 'MOVE' || op === 'INSTALL'}
                  value={values.roomId ?? ''}
                  onChange={(e) => set('roomId', e.target.value)}
                >
                  {op === 'MOVE' || op === 'INSTALL' ? (
                    <option value="" disabled>— wybierz —</option>
                  ) : handover ? (
                    <option value="">bez zmiany miejsca</option>
                  ) : (
                    <option value="">Magazyn</option>
                  )}
                  {roomChoices.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </div>
            )}

            {(handover || op === 'RETURN') && (
              <div className="grid gap-1.5">
                <Label htmlFor="op-condition">{op === 'RETURN' ? 'Stan przy zwrocie' : 'Stan przy wydaniu'}</Label>
                <Input id="op-condition" required maxLength={500} placeholder="np. sprawny, z zasilaczem"
                  value={values.condition ?? ''} onChange={(e) => set('condition', e.target.value)} />
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOp(null)} disabled={pending}>Anuluj</Button>
              <Button type="submit" variant={meta?.danger ? 'destructive' : 'default'} disabled={pending}>
                {pending ? 'Zapisywanie…' : meta?.submit}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
