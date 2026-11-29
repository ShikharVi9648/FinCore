'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldCheck, Wallet } from 'lucide-react';
import { useAuth } from './QueryProvider';

export function Navbar() {
  const { user, setSession } = useAuth();

  return (
    <header className="border-b border-slate-200 bg-white">
      <div
        role="banner"
        aria-label="Simulation notice"
        className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-center text-xs font-medium text-amber-900"
      >
        SIMULATED FINTECH ENVIRONMENT — All balances, transfers, and payment events use synthetic data only. No real funds.
      </div>
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6"
      >
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
            <Wallet className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <span>FinCore</span>
          </Link>
          <div className="flex items-center gap-4 text-sm font-medium">
            <Link href="/" className="text-slate-700 hover:text-blue-600 focus:outline-none focus:underline">
              Customer Wallet
            </Link>
            <Link
              href="/ops"
              className="flex items-center gap-1 text-slate-700 hover:text-blue-600 focus:outline-none focus:underline"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Operations Console</span>
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-3 text-sm">
          {user ? (
            <>
              <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                {user.fullName} ({user.role})
              </span>
              <button
                type="button"
                onClick={() => setSession(null, null)}
                className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Sign out
              </button>
            </>
          ) : (
            <span className="text-xs text-slate-500">Not signed in</span>
          )}
        </div>
      </nav>
    </header>
  );
}
