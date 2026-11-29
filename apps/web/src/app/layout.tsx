import type { Metadata } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';
import { QueryProvider } from '@/components/QueryProvider';

export const metadata: Metadata = {
  title: 'FinCore — Simulated Digital Wallet & Ledger',
  description: 'Simulated digital finance platform for educational assessment',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <QueryProvider>
          <Navbar />
          {children}
        </QueryProvider>
      </body>
    </html>
  );
}
