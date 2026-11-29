'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AccountDto,
  apiRequest,
  BeneficiaryDto,
  DisputeDto,
  TransactionDto,
  TransactionStatus,
} from '@/lib/api';
import { beneficiaryFormSchema, disputeFormSchema, transferFormSchema } from '@/lib/schemas';
import { useAuth } from './QueryProvider';
import { StatusBadge } from './StatusBadge';

export function CustomerDashboard() {
  const { accessToken, user } = useAuth();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [transferForm, setTransferForm] = useState({
    fromAccountId: '',
    toAccountNumber: '',
    amount: '',
    currency: 'USD' as 'USD' | 'EUR' | 'GBP',
    description: '',
  });
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSuccess, setTransferSuccess] = useState<string | null>(null);

  const [beneficiaryForm, setBeneficiaryForm] = useState({
    nickname: '',
    recipientName: '',
    bankName: 'FinCore Simulated Bank',
    accountNumber: '',
    routingCode: 'FINCORE-INTERNAL',
    currency: 'USD' as 'USD' | 'EUR' | 'GBP',
  });
  const [beneficiaryError, setBeneficiaryError] = useState<string | null>(null);

  const [disputeForm, setDisputeForm] = useState({ transactionId: '', reason: '' });
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['accounts', user?.id],
    queryFn: () => apiRequest<AccountDto[]>('/accounts', { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const transactionsQuery = useQuery({
    queryKey: ['transfers', user?.id, statusFilter],
    queryFn: () => {
      const qs = statusFilter !== 'ALL' ? `?status=${statusFilter}` : '';
      return apiRequest<TransactionDto[]>(`/transfers${qs}`, { token: accessToken });
    },
    enabled: Boolean(accessToken),
  });

  const beneficiariesQuery = useQuery({
    queryKey: ['beneficiaries', user?.id],
    queryFn: () => apiRequest<BeneficiaryDto[]>('/beneficiaries', { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const disputesQuery = useQuery({
    queryKey: ['disputes', user?.id],
    queryFn: () => apiRequest<DisputeDto[]>('/disputes', { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const transferMutation = useMutation({
    mutationFn: (payload: typeof transferForm) =>
      apiRequest<TransactionDto>('/transfers', {
        method: 'POST',
        token: accessToken,
        idempotencyKey: `ui-tx-${crypto.randomUUID()}`,
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setTransferError(null);
      setTransferSuccess(`Transfer ${res.data.referenceCode} settled (${res.data.amount} ${res.data.currency}).`);
      setTransferForm((prev) => ({ ...prev, toAccountNumber: '', amount: '', description: '' }));
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['transfers'] });
    },
    onError: (err: Error) => {
      setTransferSuccess(null);
      setTransferError(err.message);
    },
  });

  const beneficiaryMutation = useMutation({
    mutationFn: (payload: typeof beneficiaryForm) =>
      apiRequest<BeneficiaryDto>('/beneficiaries', {
        method: 'POST',
        token: accessToken,
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setBeneficiaryError(null);
      setBeneficiaryForm((prev) => ({ ...prev, nickname: '', recipientName: '', accountNumber: '' }));
      void queryClient.invalidateQueries({ queryKey: ['beneficiaries'] });
    },
    onError: (err: Error) => setBeneficiaryError(err.message),
  });

  const disputeMutation = useMutation({
    mutationFn: (payload: typeof disputeForm) =>
      apiRequest<DisputeDto>('/disputes', {
        method: 'POST',
        token: accessToken,
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setDisputeError(null);
      setDisputeForm({ transactionId: '', reason: '' });
      void queryClient.invalidateQueries({ queryKey: ['disputes'] });
    },
    onError: (err: Error) => setDisputeError(err.message),
  });

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTransferError(null);
    setTransferSuccess(null);
    const parsed = transferFormSchema.safeParse({
      ...transferForm,
      fromAccountId: transferForm.fromAccountId || accountsQuery.data?.data?.[0]?.id || '',
    });
    if (!parsed.success) {
      setTransferError(parsed.error.issues[0]?.message ?? 'Invalid transfer input');
      return;
    }
    transferMutation.mutate(parsed.data);
  };

  const handleBeneficiarySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setBeneficiaryError(null);
    const parsed = beneficiaryFormSchema.safeParse(beneficiaryForm);
    if (!parsed.success) {
      setBeneficiaryError(parsed.error.issues[0]?.message ?? 'Invalid beneficiary details');
      return;
    }
    beneficiaryMutation.mutate(parsed.data);
  };

  const handleDisputeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDisputeError(null);
    const parsed = disputeFormSchema.safeParse(disputeForm);
    if (!parsed.success) {
      setDisputeError(parsed.error.issues[0]?.message ?? 'Invalid dispute input');
      return;
    }
    disputeMutation.mutate(parsed.data);
  };

  const accounts = accountsQuery.data?.data ?? [];
  const transactions = transactionsQuery.data?.data ?? [];
  const beneficiaries = beneficiariesQuery.data?.data ?? [];
  const disputes = disputesQuery.data?.data ?? [];

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Simulated Balances Grid */}
      <section aria-labelledby="balances-heading">
        <div className="mb-3 flex items-center justify-between">
          <h1 id="balances-heading" className="text-xl font-bold text-slate-900">
            Accounts &amp; Simulated Balances
          </h1>
          <span className="rounded bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
            Simulated Funds Only
          </span>
        </div>

        {accountsQuery.isLoading ? (
          <p role="status" className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading accounts...
          </p>
        ) : accountsQuery.isError ? (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            Failed to load accounts: {(accountsQuery.error as Error).message}
          </p>
        ) : accounts.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No accounts found for this user.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.map((acc) => (
              <article key={acc.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {acc.accountType.replace('_', ' ')}
                  </span>
                  <StatusBadge status={acc.status} />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {acc.currency} {Number(acc.balance).toFixed(2)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Simulated Available: {acc.currency} {Number(acc.availableBalance).toFixed(2)}
                </p>
                <p className="mt-3 font-mono text-xs text-slate-600">{acc.accountNumber}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Transfer Form & Beneficiaries */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="transfer-heading" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 id="transfer-heading" className="text-lg font-semibold text-slate-900">
            Send Simulated Transfer
          </h2>
          <form onSubmit={handleTransferSubmit} className="mt-4 space-y-3" noValidate>
            <div>
              <label htmlFor="fromAccountId" className="block text-xs font-medium text-slate-700">
                Source Account
              </label>
              <select
                id="fromAccountId"
                value={transferForm.fromAccountId || accounts[0]?.id || ''}
                onChange={(e) => setTransferForm({ ...transferForm, fromAccountId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.accountNumber} ({a.currency} {Number(a.availableBalance).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="toAccountNumber" className="block text-xs font-medium text-slate-700">
                Recipient Account Number
              </label>
              <input
                id="toAccountNumber"
                type="text"
                placeholder="FC-1000-0002"
                value={transferForm.toAccountNumber}
                onChange={(e) => setTransferForm({ ...transferForm, toAccountNumber: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="transferAmount" className="block text-xs font-medium text-slate-700">
                  Amount (Simulated USD)
                </label>
                <input
                  id="transferAmount"
                  type="text"
                  placeholder="25.00"
                  value={transferForm.amount}
                  onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="transferMemo" className="block text-xs font-medium text-slate-700">
                  Description
                </label>
                <input
                  id="transferMemo"
                  type="text"
                  placeholder="Rent split"
                  value={transferForm.description}
                  onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            {transferError && (
              <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {transferError}
              </p>
            )}
            {transferSuccess && (
              <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                {transferSuccess}
              </p>
            )}
            <button
              type="submit"
              disabled={transferMutation.isPending}
              className="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {transferMutation.isPending ? 'Processing Transfer...' : 'Submit Simulated Transfer'}
            </button>
          </form>
        </section>

        <section aria-labelledby="beneficiaries-heading" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 id="beneficiaries-heading" className="text-lg font-semibold text-slate-900">
            Saved Beneficiaries
          </h2>
          <form onSubmit={handleBeneficiarySubmit} className="mt-4 grid grid-cols-2 gap-2" noValidate>
            <input
              aria-label="Beneficiary nickname"
              placeholder="Nickname"
              value={beneficiaryForm.nickname}
              onChange={(e) => setBeneficiaryForm({ ...beneficiaryForm, nickname: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              aria-label="Recipient name"
              placeholder="Recipient Name"
              value={beneficiaryForm.recipientName}
              onChange={(e) => setBeneficiaryForm({ ...beneficiaryForm, recipientName: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              aria-label="Beneficiary account number"
              placeholder="Account Number"
              value={beneficiaryForm.accountNumber}
              onChange={(e) => setBeneficiaryForm({ ...beneficiaryForm, accountNumber: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={beneficiaryMutation.isPending}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Add Beneficiary
            </button>
          </form>
          {beneficiaryError && (
            <p role="alert" className="mt-2 text-xs text-rose-700">
              {beneficiaryError}
            </p>
          )}
          <ul className="mt-4 divide-y divide-slate-100">
            {beneficiaries.length === 0 ? (
              <li className="py-3 text-xs text-slate-500">No beneficiaries added yet.</li>
            ) : (
              beneficiaries.map((b) => (
                <li key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-slate-800">{b.nickname}</p>
                    <p className="text-xs text-slate-500">
                      {b.recipientName} • {b.accountNumber}
                    </p>
                  </div>
                  <StatusBadge status={b.status} />
                </li>
              ))
            )}
          </ul>
        </section>
      </div>

      {/* Transaction History */}
      <section aria-labelledby="history-heading" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="history-heading" className="text-lg font-semibold text-slate-900">
            Transaction History
          </h2>
          <div className="flex items-center gap-2">
            <label htmlFor="statusFilter" className="text-xs font-medium text-slate-600">
              State:
            </label>
            <select
              id="statusFilter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
            >
              <option value="ALL">All States</option>
              {(['SETTLED', 'PENDING', 'AUTHORIZED', 'FAILED', 'REVERSED'] as TransactionStatus[]).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-4">Reference</th>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4">Description</th>
                <th className="py-2 pr-4">Amount</th>
                <th className="py-2 pr-4">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                    No transactions match the selected filter.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">{tx.referenceCode}</td>
                    <td className="py-2.5 pr-4 text-xs text-slate-600">{tx.type}</td>
                    <td className="py-2.5 pr-4 text-slate-800">{tx.description}</td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">
                      {tx.currency} {Number(tx.amount).toFixed(2)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusBadge status={tx.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Disputes */}
      <section aria-labelledby="disputes-heading" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 id="disputes-heading" className="text-lg font-semibold text-slate-900">
          Transaction Disputes
        </h2>
        <form onSubmit={handleDisputeSubmit} className="mt-3 grid gap-3 sm:grid-cols-3" noValidate>
          <select
            aria-label="Transaction to dispute"
            value={disputeForm.transactionId}
            onChange={(e) => setDisputeForm({ ...disputeForm, transactionId: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select transaction...</option>
            {transactions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.referenceCode} ({t.currency} {Number(t.amount).toFixed(2)})
              </option>
            ))}
          </select>
          <input
            aria-label="Dispute reason"
            placeholder="Reason for dispute"
            value={disputeForm.reason}
            onChange={(e) => setDisputeForm({ ...disputeForm, reason: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={disputeMutation.isPending}
            className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
          >
            Raise Dispute
          </button>
        </form>
        {disputeError && (
          <p role="alert" className="mt-2 text-xs text-rose-700">
            {disputeError}
          </p>
        )}
        <div className="mt-4 space-y-2">
          {disputes.map((d) => (
            <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm">
              <div>
                <p className="font-medium text-slate-800">{d.reason}</p>
                <p className="text-xs text-slate-500">{d.transaction?.referenceCode ?? d.transactionId}</p>
              </div>
              <StatusBadge status={d.status} />
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
