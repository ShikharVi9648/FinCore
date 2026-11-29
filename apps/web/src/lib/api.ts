export type UserRole =
  | 'CUSTOMER'
  | 'SUPPORT_AGENT'
  | 'OPERATIONS_ANALYST'
  | 'FINANCE_ADMIN'
  | 'PLATFORM_ADMIN';

export type TransactionStatus = 'PENDING' | 'AUTHORIZED' | 'SETTLED' | 'FAILED' | 'REVERSED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  mfaEnabled: boolean;
}

export interface AccountDto {
  id: string;
  accountNumber: string;
  accountType: string;
  currency: string;
  status: 'ACTIVE' | 'FROZEN' | 'CLOSED';
  balance: string;
  availableBalance: string;
}

export interface BeneficiaryDto {
  id: string;
  nickname: string;
  recipientName: string;
  bankName: string;
  accountNumber: string;
  routingCode: string;
  currency: string;
  status: string;
}

export interface TransactionDto {
  id: string;
  referenceCode: string;
  type: string;
  status: TransactionStatus;
  currency: string;
  amount: string;
  feeAmount: string;
  description: string;
  createdAt: string;
}

export interface DisputeDto {
  id: string;
  transactionId: string;
  reason: string;
  status: string;
  resolutionNotes?: string | null;
  createdAt: string;
  transaction?: {
    referenceCode: string;
    amount: string;
    currency: string;
  };
}

export interface RiskAlertDto {
  id: string;
  userId: string;
  transactionId?: string | null;
  score: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  flags: string[];
  disclaimer: string;
  status: string;
  createdAt: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null; idempotencyKey?: string } = {},
): Promise<{ data: T; requestId?: string }> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = payload?.error;
    throw new ApiClientError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? `Request failed with status ${res.status}`,
      payload?.requestId,
    );
  }

  return { data: payload.data as T, requestId: payload.requestId };
}
