'use client';

import React, { useState } from 'react';
import { apiRequest, AuthUser } from '@/lib/api';
import { loginSchema } from '@/lib/schemas';
import { useAuth } from './QueryProvider';

export function LoginPanel() {
  const { setSession } = useAuth();
  const [email, setEmail] = useState('alice@fincore.sim');
  const [password, setPassword] = useState('');
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [simulatedMfaHint, setSimulatedMfaHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid login credentials');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        user?: AuthUser;
        accessToken?: string;
        mfaRequired?: boolean;
        mfaChallengeToken?: string;
        simulatedMfaCode?: string;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });

      if (res.data.mfaRequired && res.data.mfaChallengeToken) {
        setMfaChallengeToken(res.data.mfaChallengeToken);
        setSimulatedMfaHint(res.data.simulatedMfaCode ?? null);
        setMfaCode(res.data.simulatedMfaCode ?? '');
      } else if (res.data.user && res.data.accessToken) {
        setSession(res.data.user, res.data.accessToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(mfaCode.trim())) {
      setError('Enter a valid 6-digit MFA code');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ user: AuthUser; accessToken: string }>('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({
          mfaChallengeToken,
          code: mfaCode.trim(),
        }),
      });
      setSession(res.data.user, res.data.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto mt-12 max-w-md px-4">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">
          {mfaChallengeToken ? 'Simulated MFA Verification' : 'Sign in to FinCore'}
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Simulated digital wallet &amp; ledger evaluation portal. Use synthetic cohort credentials only.
        </p>

        {!mfaChallengeToken ? (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-slate-700">
                Email address
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-xs font-medium text-slate-700">
                Password
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setEmail('bob@fincore.sim')}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 hover:bg-slate-100"
              >
                bob@fincore.sim (Customer)
              </button>
              <button
                type="button"
                onClick={() => setEmail('alice@fincore.sim')}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 hover:bg-slate-100"
              >
                alice@fincore.sim (MFA)
              </button>
              <button
                type="button"
                onClick={() => setEmail('analyst@fincore.sim')}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 hover:bg-slate-100"
              >
                analyst@fincore.sim (Ops + MFA)
              </button>
            </div>

            {error && (
              <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} className="mt-5 space-y-4" noValidate>
            {simulatedMfaHint && (
              <p role="status" className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                Local Sandbox TOTP Code: <strong className="font-mono">{simulatedMfaHint}</strong>
              </p>
            )}
            <div>
              <label htmlFor="mfaCode" className="block text-xs font-medium text-slate-700">
                6-Digit TOTP Code
              </label>
              <input
                id="mfaCode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setMfaChallengeToken(null);
                  setSimulatedMfaHint(null);
                  setMfaCode('');
                  setError(null);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? 'Verifying MFA...' : 'Verify & Sign in'}
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
