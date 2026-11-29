import { UserRole } from '@prisma/client';
import { ForbiddenError } from '../../lib/errors.js';

export type Permission =
  | 'WALLET_READ_OWN'
  | 'WALLET_WRITE_OWN'
  | 'TRANSFER_CREATE'
  | 'DISPUTE_CREATE'
  | 'DISPUTE_READ_ALL'
  | 'DISPUTE_RESOLVE'
  | 'RISK_READ'
  | 'RISK_UPDATE'
  | 'RECONCILE_RUN'
  | 'REFUND_EXECUTE'
  | 'REVERSAL_EXECUTE'
  | 'ACCOUNT_FREEZE'
  | 'AUDIT_READ'
  | 'OPS_REPORT_READ'
  | 'ADMIN_MANAGE_USERS';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  CUSTOMER: new Set([
    'WALLET_READ_OWN',
    'WALLET_WRITE_OWN',
    'TRANSFER_CREATE',
    'DISPUTE_CREATE',
  ]),
  SUPPORT_AGENT: new Set([
    'DISPUTE_READ_ALL',
    'RISK_READ',
    'OPS_REPORT_READ',
  ]),
  OPERATIONS_ANALYST: new Set([
    'DISPUTE_READ_ALL',
    'DISPUTE_RESOLVE',
    'RISK_READ',
    'RISK_UPDATE',
    'RECONCILE_RUN',
    'AUDIT_READ',
    'OPS_REPORT_READ',
  ]),
  FINANCE_ADMIN: new Set([
    'DISPUTE_READ_ALL',
    'DISPUTE_RESOLVE',
    'RECONCILE_RUN',
    'REFUND_EXECUTE',
    'REVERSAL_EXECUTE',
    'ACCOUNT_FREEZE',
    'AUDIT_READ',
    'OPS_REPORT_READ',
  ]),
  PLATFORM_ADMIN: new Set([
    'WALLET_READ_OWN',
    'WALLET_WRITE_OWN',
    'TRANSFER_CREATE',
    'DISPUTE_CREATE',
    'DISPUTE_READ_ALL',
    'DISPUTE_RESOLVE',
    'RISK_READ',
    'RISK_UPDATE',
    'RECONCILE_RUN',
    'REFUND_EXECUTE',
    'REVERSAL_EXECUTE',
    'ACCOUNT_FREEZE',
    'AUDIT_READ',
    'OPS_REPORT_READ',
    'ADMIN_MANAGE_USERS',
  ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function assertPermission(role: UserRole, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    throw new ForbiddenError(`Role ${role} lacks required permission ${permission}`);
  }
}

/**
 * Resource-level authorization:
 * Allows access if the actor owns the resource OR holds a specific staff override permission.
 */
export function assertResourceOwnershipOrPermission(
  actor: { id: string; role: UserRole },
  ownerUserId: string | null | undefined,
  overridePermission?: Permission,
): void {
  if (ownerUserId && actor.id === ownerUserId) {
    return;
  }
  if (overridePermission && hasPermission(actor.role, overridePermission)) {
    return;
  }
  throw new ForbiddenError('You do not have permission to access this resource');
}
