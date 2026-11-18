import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { ScanPanel } from '@/components/scanner/ScanPanel';
import { resolveScanAction } from './actions';

export const metadata: Metadata = { title: 'Skanuj' };

export default function ScanPage() {
  return (
    <>
      <PageHeader title="Skanuj" description="Zeskanuj naklejkę na sprzęcie lub w pomieszczeniu." />
      <ScanPanel resolve={resolveScanAction} />
    </>
  );
}
