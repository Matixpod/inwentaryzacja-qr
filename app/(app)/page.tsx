import {
  AlertTriangle, Boxes, ClipboardCheck, ClipboardList, Inbox, PackageCheck, SearchX, Trash2, Wrench,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { KpiTile } from '@/components/dashboard/KpiTile';
import {
  Bars, Empty, EquipmentCards, Panel, TaskLinks, TicketCards,
} from '@/components/dashboard/Panels';
import { ReceiptTask } from '@/components/my-equipment/ReceiptTask';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime, formatMoney } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { getDashboard, type Dashboard, type GlobalStats } from '@/server/services/dashboard';
import type { MyTask } from '@/server/services/my-equipment';
import { confirmReceiptAction, reportDiscrepancyAction } from './moj-sprzet/actions';

export const metadata: Metadata = { title: 'Pulpit' };

const grid = 'grid grid-cols-2 gap-3 md:gap-5 lg:grid-cols-4';

function Heading() {
  return (
    <h1 className="mb-6 font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
      Pulpit
    </h1>
  );
}

function StatTiles({ stats }: { stats: GlobalStats }) {
  return (
    <>
      <KpiTile label="Sprzęt w ewidencji" value={stats.total} note="bez zlikwidowanego" href="/sprzet" icon={Boxes} />
      <KpiTile label="Wolny" value={stats.free} note="w magazynie" href="/sprzet?status=IN_STOCK" icon={PackageCheck} tone="ivory" />
    </>
  );
}

function DepartmentPanel({ stats }: { stats: GlobalStats }) {
  return (
    <Panel title="Sprzęt według działu" subtitle="Dział posiadacza; sprzęt wspólny i wolny jako „Bez działu”">
      <Bars
        rows={stats.byDepartment.map((d) => ({
          key: d.departmentId ?? 'none',
          label: d.department,
          value: d.count,
          text: String(d.count),
          href: d.departmentId ? `/sprzet?dzial=${d.departmentId}` : undefined,
        }))}
      />
    </Panel>
  );
}

/** Zadania czekające na zalogowaną osobę: potwierdzenia odbioru z formularzem, reszta jako odnośniki. */
function Tasks({ tasks }: { tasks: MyTask[] }) {
  if (tasks.length === 0) return null;
  return (
    <div className="mb-5 grid gap-3">
      <h2 className="text-base font-semibold">Do zrobienia</h2>
      {tasks.map((t) =>
        t.kind === 'CONFIRM_RECEIPT' ? (
          <ReceiptTask
            key={t.assignmentId}
            equipmentName={t.equipmentName}
            inventoryNumber={t.inventoryNumber}
            protocolNumber={t.protocolNumber}
            confirm={confirmReceiptAction.bind(null, t.assignmentId)}
            reportDiscrepancy={reportDiscrepancyAction.bind(null, t.assignmentId)}
          />
        ) : null,
      )}
      <TaskLinks tasks={tasks} />
    </div>
  );
}

function AdminDashboard({ d }: { d: Extract<Dashboard, { role: 'ADMIN' }> }) {
  return (
    <>
      <Tasks tasks={d.tasks} />
      <div className={grid}>
        <StatTiles stats={d.stats} />
        <KpiTile label="Zagubiony" value={d.lost} href="/sprzet?status=LOST" icon={SearchX} tone={d.lost > 0 ? 'ember' : 'ash'} />
        <KpiTile label="Do likwidacji" value={d.toDispose} note="czeka na decyzję" href="/sprzet?status=TO_DISPOSE" icon={Trash2} tone={d.toDispose > 0 ? 'ember' : 'ash'} />
      </div>
      <div className="mt-3 grid gap-3 md:mt-5 md:gap-5 lg:grid-cols-2">
        <DepartmentPanel stats={d.stats} />
        <Panel title="Wartość sprzętu według działu" subtitle="Suma wartości z ewidencji, bez sprzętu zlikwidowanego">
          <Bars
            rows={d.valueByDepartment.map((v) => ({
              key: v.department, label: v.department, value: Number(v.value), text: formatMoney(v.value),
            }))}
          />
        </Panel>
      </div>
      <div className="mt-3 md:mt-5">
        <Panel title="Ostatnie zdarzenia" subtitle="Rejestr zdarzeń: najnowsze na górze">
          {d.recentEvents.length === 0 ? <Empty>Rejestr jest pusty.</Empty> : (
            <ol className="grid gap-3">
              {d.recentEvents.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
                  <span className="font-medium">{e.label}</span>
                  <span className="text-[13px] text-slate tabular-nums">{formatDateTime(e.at)} · {e.actor ?? 'system'}</span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </>
  );
}

function TechnicianDashboard({ d }: { d: Extract<Dashboard, { role: 'TECHNICIAN' }> }) {
  const t = d.ticketsByStage;
  return (
    <>
      <Tasks tasks={d.tasks} />
      <div className={grid}>
        <StatTiles stats={d.stats} />
        <KpiTile
          label="Nowe zgłoszenia" value={t.NEW} note={`przyjęte: ${t.ACCEPTED} · w realizacji: ${t.IN_PROGRESS}`}
          href="/zgloszenia?etap=nowe" icon={Inbox} tone={t.NEW > 0 ? 'ember' : 'ash'}
        />
        <KpiTile label="W naprawie" value={d.inRepair} href="/sprzet?status=IN_REPAIR" icon={Wrench} />
        <KpiTile
          label="Niepotwierdzone odbiory" value={d.unconfirmedAssignments} note="przypisania bez potwierdzenia"
          href="/sprzet?status=ASSIGNED" icon={ClipboardCheck}
        />
        <KpiTile
          label="Niezgodności przy odbiorze" value={d.discrepancies} href="/sprzet?status=ASSIGNED"
          icon={AlertTriangle} tone={d.discrepancies > 0 ? 'ember' : 'ash'}
        />
        <KpiTile
          label="Braki z ostatnich sesji" value={d.recentMissing} note="sesje zamknięte w ostatnich 30 dniach"
          href="/inwentaryzacja" icon={SearchX} tone={d.recentMissing > 0 ? 'ember' : 'ash'}
        />
        <KpiTile label="Otwarte sesje" value={d.openSessions.length} href="/inwentaryzacja" icon={ClipboardList} />
      </div>
      <div className="mt-3 grid gap-3 md:mt-5 md:gap-5 lg:grid-cols-2">
        <Panel title="Otwarte inwentaryzacje" subtitle="Zeskanowane pozycje obowiązkowe">
          {d.openSessions.length === 0 ? <Empty>Żadna sesja nie jest otwarta.</Empty> : (
            <Bars
              rows={d.openSessions.map((s) => ({
                key: s.id, label: s.name, value: s.mandatory === 0 ? 0 : s.counted / s.mandatory,
                text: `${s.counted} / ${s.mandatory}`, href: `/inwentaryzacja/${s.id}`,
              }))}
            />
          )}
        </Panel>
        <DepartmentPanel stats={d.stats} />
      </div>
    </>
  );
}

function UserDashboard({ d }: { d: Extract<Dashboard, { role: 'USER' }> }) {
  return (
    <>
      <Tasks tasks={d.tasks} />
      <div className="grid gap-3 md:gap-5 lg:grid-cols-2">
        <Panel title="Mój sprzęt"><EquipmentCards items={d.items} /></Panel>
        <Panel title="Moje zgłoszenia" subtitle="Nowe założysz z karty swojego sprzętu">
          <TicketCards tickets={d.tickets.slice(0, 5)} />
        </Panel>
      </div>
    </>
  );
}

function AuditorDashboard({ d }: { d: Extract<Dashboard, { role: 'AUDITOR' }> }) {
  return (
    <Panel title="Moje sesje">
      {d.sessions.length === 0 ? <Empty>Nie należysz do żadnej sesji inwentaryzacyjnej.</Empty> : (
        <ul className="grid gap-3">
          {d.sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[15px] font-medium">
                {s.name}
                <span className="block text-[13px] font-normal text-slate">{s.status === 'OPEN' ? 'Otwarta' : 'Zamknięta'}</span>
              </span>
              {s.status === 'OPEN' ? (
                <Link href={`/inwentaryzacja/${s.id}/skanuj`} className={`${buttonVariants()} h-11 md:h-10`}>Skanuj</Link>
              ) : (
                <Link href={`/inwentaryzacja/${s.id}/raport`} className={`${buttonVariants({ variant: 'outline' })} h-11 md:h-10`}>
                  Raport
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default async function DashboardPage() {
  const d = await getDashboard(await getActor());
  return (
    <>
      <Heading />
      {d.role === 'ADMIN' && <AdminDashboard d={d} />}
      {d.role === 'TECHNICIAN' && <TechnicianDashboard d={d} />}
      {d.role === 'USER' && <UserDashboard d={d} />}
      {d.role === 'AUDITOR' && <AuditorDashboard d={d} />}
    </>
  );
}
