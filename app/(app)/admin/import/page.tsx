import type { Metadata } from 'next';
import { ImportPanel } from '@/components/admin/ImportPanel';
import { PageHeader } from '@/components/layout/PageHeader';
import { commitImportAction, previewImportAction } from './actions';

export const metadata: Metadata = { title: 'Import sprzętu' };

// Dostęp ogranicza układ administracji (wygoda) i serwis importu (zabezpieczenie).
export default function ImportPage() {
  return (
    <>
      <PageHeader title="Import sprzętu" description="Dodaj wiele sztuk sprzętu naraz z pliku CSV albo Excela." />
      <ImportPanel preview={previewImportAction} commit={commitImportAction} />
    </>
  );
}
