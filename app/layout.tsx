import type { Metadata, Viewport } from 'next';
import { Inter, Inter_Tight } from 'next/font/google';
import { Toaster } from '@/components/ui/sonner';
import './globals.css';

const inter = Inter({ variable: '--font-inter', subsets: ['latin', 'latin-ext'] });
const interTight = Inter_Tight({
  variable: '--font-inter-tight',
  subsets: ['latin', 'latin-ext'],
  weight: '400',
});

export const metadata: Metadata = {
  title: { default: 'Ewidencja sprzętu', template: '%s · Ewidencja sprzętu' },
  description: 'System ewidencji sprzętu i inwentaryzacji z kodami QR',
};

export const viewport: Viewport = { themeColor: '#f5f5f5' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="pl" className={`${inter.variable} ${interTight.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
