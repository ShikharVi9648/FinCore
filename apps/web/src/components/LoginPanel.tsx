'use client';

import React, { useState } from 'react';
import { apiRequest, AuthUser } from '@/lib/api';
import { loginSchema } from '@/lib/schemas';
import { useAuth } from './QueryProvider';

export function LoginPanel() {
  const { setSession } = useAuth();
  const [email, setEmail] = useState('alice@fincore.sim');
  const [password, setPassword] = useState('');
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
      const res = await apiRequest<{ user: AuthUser; accessToken: string; mfaRequired?: boolean }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify(parsed.data),
        },
      );
      if (res.data.mfaRequired) {
        setError('MFA verification required. Complete /auth/mfa/verify.');
      } else {
        setSession(res.data.user, res.data.accessToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto mt-12 max-w-md px-4">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Sign in to FinCore</h1>
        <p className="mt-1 text-xs text-slate-500">
          Simulated digital wallet &amp; ledger evaluation portal. Use synthetic cohort credentials only.
        </p>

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
      </section>
    </main>
  );
}
