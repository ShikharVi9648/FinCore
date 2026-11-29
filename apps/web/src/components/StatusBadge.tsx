import React from 'react';

const STATUS_STYLES: Record<string, string> = {
  SETTLED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  VERIFIED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  RESOLVED_REFUNDED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  AUTHORIZED: 'bg-blue-50 text-blue-700 border-blue-200',
  OPEN: 'bg-amber-50 text-amber-800 border-amber-200',
  UNDER_REVIEW: 'bg-blue-50 text-blue-700 border-blue-200',
  REVERSED: 'bg-purple-50 text-purple-700 border-purple-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  FROZEN: 'bg-rose-50 text-rose-700 border-rose-200',
  HIGH: 'bg-rose-50 text-rose-700 border-rose-200',
  CRITICAL: 'bg-rose-100 text-rose-900 border-rose-300',
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${style}`}
    >
      {status}
    </span>
  );
}
