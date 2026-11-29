import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryProvider, useAuth } from '@/components/QueryProvider';
import { Navbar } from '@/components/Navbar';
import { CustomerDashboard } from '@/components/CustomerDashboard';
import { LoginPanel } from '@/components/LoginPanel';
import { OperationsDashboard } from '@/components/OperationsDashboard';
import { UserRole } from '@/lib/api';

function AuthTestHarness({
  role,
  children,
}: {
  role: UserRole;
  children: React.ReactNode;
}) {
  const { user, setSession } = useAuth();
  React.useEffect(() => {
    setSession(
      {
        id: '11111111-1111-1111-1111-111111111111',
        email: 'test@fincore.sim',
        fullName: 'Test User',
        role,
        mfaEnabled: false,
      },
      'mock-jwt-token',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  if (!user) return null;
  return <>{children}</>;
}

describe('Assessment 01: Customer & Operations Dashboards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays simulated environment banner, loads balances & transactions, and submits valid transfer (main success path)', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/accounts')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: '44444444-4444-4444-4444-444444444444',
                accountNumber: 'FC-1000-0001',
                accountType: 'CUSTOMER_CHECKING',
                currency: 'USD',
                status: 'ACTIVE',
                balance: '2500.0000',
                availableBalance: '2500.0000',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/transfers') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            data: {
              id: 'tx-new',
              referenceCode: 'TXN-SIM001',
              type: 'TRANSFER',
              status: 'SETTLED',
              currency: 'USD',
              amount: '50.00',
              feeAmount: '0.25',
              description: 'Rent split',
              createdAt: new Date().toISOString(),
            },
          }),
          { status: 201 },
        );
      }
      if (url.includes('/transfers')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'tx-1',
                referenceCode: 'SEED-001',
                type: 'DEPOSIT',
                status: 'SETTLED',
                currency: 'USD',
                amount: '2500.00',
                feeAmount: '0.00',
                description: 'Opening simulated deposit',
                createdAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <QueryProvider>
        <Navbar />
        <AuthTestHarness role="CUSTOMER">
          <CustomerDashboard />
        </AuthTestHarness>
      </QueryProvider>,
    );

    expect(screen.getByRole('banner', { name: /simulation notice/i })).toHaveTextContent(/SIMULATED FINTECH ENVIRONMENT/i);
    await waitFor(() => expect(screen.getAllByText(/FC-1000-0001/).length).toBeGreaterThan(0));
    expect(screen.getAllByText(/SEED-001/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText(/Recipient Account Number/i), { target: { value: 'FC-1000-0002' } });
    fireEvent.change(screen.getByLabelText(/Amount \(Simulated USD\)/i), { target: { value: '50.00' } });
    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Rent split' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Simulated Transfer/i }));

    await waitFor(() => expect(screen.getByText(/TXN-SIM001 settled/i)).toBeInTheDocument());
  });

  it('shows accessible validation error on invalid transfer input', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/accounts')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '44444444-4444-4444-4444-444444444444',
                  accountNumber: 'FC-1000-0001',
                  accountType: 'CUSTOMER_CHECKING',
                  currency: 'USD',
                  status: 'ACTIVE',
                  balance: '2500.0000',
                  availableBalance: '2500.0000',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }),
    );

    render(
      <QueryProvider>
        <AuthTestHarness role="CUSTOMER">
          <CustomerDashboard />
        </AuthTestHarness>
      </QueryProvider>,
    );

    await waitFor(() => expect(screen.getAllByText(/FC-1000-0001/).length).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText(/Recipient Account Number/i), { target: { value: 'FC-1000-0002' } });
    fireEvent.change(screen.getByLabelText(/Amount \(Simulated USD\)/i), { target: { value: '-20' } });
    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Bad' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Simulated Transfer/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/valid positive amount/i),
    );
  });

  it('blocks CUSTOMER role from Operations Console and renders Ops view for OPERATIONS_ANALYST (authorization boundary)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })));

    const { unmount } = render(
      <QueryProvider>
        <AuthTestHarness role="CUSTOMER">
          <OperationsDashboard />
        </AuthTestHarness>
      </QueryProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Access Denied \(403\)/i);
    unmount();

    render(
      <QueryProvider>
        <AuthTestHarness role="OPERATIONS_ANALYST">
          <OperationsDashboard />
        </AuthTestHarness>
      </QueryProvider>,
    );
    await waitFor(() =>
      expect(screen.getByText(/Operations & Financial Reporting Console/i)).toBeInTheDocument(),
    );
    expect(screen.getByText(/Decision support signal only/i)).toBeInTheDocument();
  });

  it('renders error alert when accounts API fails (failure path)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/accounts')) {
          return new Response(
            JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Backend offline' } }),
            { status: 503 },
          );
        }
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }),
    );

    render(
      <QueryProvider>
        <AuthTestHarness role="CUSTOMER">
          <CustomerDashboard />
        </AuthTestHarness>
      </QueryProvider>,
    );

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Failed to load accounts: Backend offline/i),
    );
  });

  it('completes 2-step MFA challenge via /auth/mfa/verify in LoginPanel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/login')) {
          return new Response(
            JSON.stringify({
              data: {
                mfaRequired: true,
                mfaChallengeToken: 'mfa-challenge-123',
                simulatedMfaCode: '654321',
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/auth/mfa/verify')) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  id: '11111111-1111-1111-1111-111111111111',
                  email: 'alice@fincore.sim',
                  fullName: 'Alice Mercer',
                  role: 'CUSTOMER',
                  mfaEnabled: true,
                },
                accessToken: 'jwt-after-mfa',
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }),
    );

    render(
      <QueryProvider>
        <Navbar />
        <LoginPanel />
      </QueryProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'FinCore!Sim2026' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));

    await waitFor(() => expect(screen.getByText(/Simulated MFA Verification/i)).toBeInTheDocument());
    expect(screen.getByText(/654321/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign in/i }));
    await waitFor(() => expect(screen.getByText(/Alice Mercer \(CUSTOMER\)/i)).toBeInTheDocument());
  });
});
