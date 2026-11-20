import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { ScanPanel } from '@/components/scanner/ScanPanel';
import { resolveScanAction } from './actions';

export const metadata: Metadata = { title: 'Skanuj' };

export default async function ScanPage() {
  // Osoba z zewnątrz skanuje tylko w sesji: jej sesje z przyciskiem „Skanuj” są na pulpicie.
  if ((await getActor()).role === 'AUDITOR') redirect('/');
  return (
    <>
      <PageHeader title="Skanuj" description="Zeskanuj naklejkę na sprzęcie lub w pomieszczeniu." />
      <ScanPanel resolve={resolveScanAction} />
    </>
  );
}
