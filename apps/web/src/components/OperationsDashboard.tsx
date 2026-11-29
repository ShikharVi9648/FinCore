'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, DisputeDto, RiskAlertDto, TransactionDto } from '@/lib/api';
import { useAuth } from './QueryProvider';
import { StatusBadge } from './StatusBadge';

const OPS_ROLES = new Set(['SUPPORT_AGENT', 'OPERATIONS_ANALYST', 'FINANCE_ADMIN', 'PLATFORM_ADMIN']);

export function OperationsDashboard() {
  const { user, accessToken } = useAuth();
  const queryClient = useQueryClient();

  const isStaff = Boolean(user && OPS_ROLES.has(user.role));

  const disputesQuery = useQuery({
    queryKey: ['ops-disputes', user?.id],
    queryFn: () => apiRequest<DisputeDto[]>('/disputes', { token: accessToken }),
    enabled: Boolean(accessToken && isStaff),
  });

  const transactionsQuery = useQuery({
    queryKey: ['ops-transactions', user?.id],
    queryFn: () => apiRequest<TransactionDto[]>('/transfers?scope=all&limit=50', { token: accessToken }),
    enabled: Boolean(accessToken && isStaff),
  });

  const resolveDisputeMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest<DisputeDto>(`/disputes/${id}`, {
        method: 'PATCH',
        token: accessToken,
        body: JSON.stringify({ status, resolutionNotes: `Reviewed by ${user?.role}` }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ops-disputes'] });
    },
  });

  if (!user) {
    return (
      <main className="mx-auto max-w-4xl p-6">
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Sign in with an Operations, Support, or Finance Admin account to access the Operations Console.
        </p>
      </main>
    );
  }

  if (!isStaff) {
    return (
      <main className="mx-auto max-w-4xl p-6">
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
          <h1 className="text-lg font-bold">Access Denied (403)</h1>
          <p className="mt-1 text-sm">
            Your role ({user.role}) is not authorized to view operations reports, risk queues, or customer disputes.
          </p>
        </div>
      </main>
    );
  }

  const disputes = disputesQuery.data?.data ?? [];
  const transactions = transactionsQuery.data?.data ?? [];
  const settledVolume = transactions
    .filter((t) => t.status === 'SETTLED')
    .reduce((acc, t) => acc + Number(t.amount), 0);

  // Sample synthetic risk alerts surface (populated via FastAPI risk service in Assessment 06)
  const riskAlerts: RiskAlertDto[] = [];

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Operations &amp; Financial Reporting Console</h1>
          <p className="text-xs text-slate-500">
            Signed in as {user.fullName} • Role: {user.role}
          </p>
        </div>
      </div>

      {/* Financial Report KPIs */}
      <section aria-label="Financial summary report" className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Simulated Settled Volume</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">USD {settledVolume.toFixed(2)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Total Ledger Transactions</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{transactions.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Open Disputes</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW').length}
          </p>
        </div>
      </section>

      {/* Disputes Queue */}
      <section aria-labelledby="ops-disputes-heading" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 id="ops-disputes-heading" className="text-lg font-semibold text-slate-900">
          Dispute Resolution Queue
        </h2>
        <div className="mt-4 space-y-3">
          {disputes.length === 0 ? (
            <p className="text-sm text-slate-500">No disputes in queue.</p>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{d.reason}</p>
                  <p className="text-xs text-slate-500">Tx: {d.transaction?.referenceCode ?? d.transactionId}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={d.status} />
                  {(user.role === 'OPERATIONS_ANALYST' || user.role === 'FINANCE_ADMIN' || user.role === 'PLATFORM_ADMIN') && (
                    <button
                      type="button"
                      onClick={() => resolveDisputeMutation.mutate({ id: d.id, status: 'RESOLVED_REFUNDED' })}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                    >
                      Approve Refund
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Risk Decision Support */}
      <section aria-labelledby="risk-heading" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="risk-heading" className="text-lg font-semibold text-slate-900">
            Risk Flags &amp; Velocity Alerts
          </h2>
          <span className="rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            Decision support signal only — not proof of fraud
          </span>
        </div>
        {riskAlerts.length === 0 && (
          <p className="mt-3 text-sm text-slate-500">
            No active synthetic risk alerts flagged in this session.
          </p>
        )}
      </section>
    </main>
  );
}
