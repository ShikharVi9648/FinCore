-- FinCore Assessment 03: Double-Entry Ledger Database Constraints & Immutability
-- Note: Prisma creates base tables via `prisma migrate diff` / `prisma db push` or SQL migration.
-- This migration establishes the full DDL + PostgreSQL integrity constraints, triggers, and indexes.

-- Enable pgcrypto/uuid-ossp if needed (gen_random_uuid() is built into PostgreSQL 13+)

CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'SUPPORT_AGENT', 'OPERATIONS_ANALYST', 'FINANCE_ADMIN', 'PLATFORM_ADMIN');
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'LOCKED');
CREATE TYPE "AccountType" AS ENUM ('CUSTOMER_CHECKING', 'CUSTOMER_SAVINGS', 'SYSTEM_TREASURY', 'SYSTEM_FEE', 'SYSTEM_CLEARING', 'MERCHANT_SETTLEMENT');
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'FROZEN', 'CLOSED');
CREATE TYPE "BeneficiaryStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'BLOCKED');
CREATE TYPE "TransactionType" AS ENUM ('TRANSFER', 'DEPOSIT', 'WITHDRAWAL', 'PAYMENT_INTENT', 'REFUND', 'REVERSAL', 'FEE', 'INTEREST', 'ADJUSTMENT');
CREATE TYPE "TransactionStatus" AS ENUM ('PENDING', 'AUTHORIZED', 'SETTLED', 'FAILED', 'REVERSED');
CREATE TYPE "EntryDirection" AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE "HoldStatus" AS ENUM ('ACTIVE', 'CAPTURED', 'RELEASED', 'EXPIRED');
CREATE TYPE "SettlementStatus" AS ENUM ('PENDING', 'MATCHED', 'MISMATCHED', 'FAILED');
CREATE TYPE "PaymentIntentStatus" AS ENUM ('REQUIRES_CONFIRMATION', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'REFUNDED');
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'RESOLVED_REFUNDED', 'RESOLVED_REJECTED', 'CLOSED');
CREATE TYPE "WebhookStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'DUPLICATE_IGNORED', 'FAILED');
CREATE TYPE "RiskSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "RiskAlertStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'DISMISSED', 'ESCALATED');
CREATE TYPE "FailedJobStatus" AS ENUM ('FAILED', 'RETRIED', 'RESOLVED');

CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_role_status_idx" ON "users"("role", "status");

CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "token_hash" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by_token_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");
CREATE INDEX "refresh_tokens_user_id_family_id_idx" ON "refresh_tokens"("user_id", "family_id");
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

CREATE TABLE "reauth_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "token_hash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reauth_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "reauth_sessions_token_hash_key" ON "reauth_sessions"("token_hash");
CREATE INDEX "reauth_sessions_user_id_expires_at_idx" ON "reauth_sessions"("user_id", "expires_at");

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
    "actor_role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT,
    "request_id" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at" DESC);
CREATE INDEX "audit_logs_resource_type_resource_id_idx" ON "audit_logs"("resource_type", "resource_id");
CREATE INDEX "audit_logs_request_id_idx" ON "audit_logs"("request_id");

CREATE TABLE "accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT,
    "account_number" TEXT NOT NULL,
    "account_type" "AccountType" NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "balance" DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    "available_balance" DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accounts_currency_iso_chk" CHECK ("currency" ~ '^[A-Z]{3}$'),
    CONSTRAINT "accounts_customer_non_negative_chk" CHECK (
        ("account_type" IN ('SYSTEM_TREASURY', 'SYSTEM_CLEARING')) OR ("balance" >= 0 AND "available_balance" >= 0)
    ),
    CONSTRAINT "accounts_available_le_balance_chk" CHECK ("available_balance" <= "balance")
);
CREATE UNIQUE INDEX "accounts_account_number_key" ON "accounts"("account_number");
CREATE INDEX "accounts_user_id_status_idx" ON "accounts"("user_id", "status");
CREATE INDEX "accounts_account_type_currency_idx" ON "accounts"("account_type", "currency");

CREATE TABLE "wallets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "account_id" UUID NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
    "label" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "daily_transfer_limit" DECIMAL(19, 4) NOT NULL DEFAULT 10000.0000,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "wallets_limit_positive_chk" CHECK ("daily_transfer_limit" > 0)
);
CREATE INDEX "wallets_user_id_status_idx" ON "wallets"("user_id", "status");

CREATE TABLE "beneficiaries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "nickname" TEXT NOT NULL,
    "recipient_name" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "account_number" TEXT NOT NULL,
    "routing_code" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "BeneficiaryStatus" NOT NULL DEFAULT 'VERIFIED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "beneficiaries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "beneficiaries_user_id_account_number_routing_code_key" ON "beneficiaries"("user_id", "account_number", "routing_code");
CREATE INDEX "beneficiaries_user_id_status_idx" ON "beneficiaries"("user_id", "status");

CREATE TABLE "ledger_transactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reference_code" TEXT NOT NULL,
    "type" "TransactionType" NOT NULL,
    "status" "TransactionStatus" NOT NULL DEFAULT 'PENDING',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(19, 4) NOT NULL,
    "fee_amount" DECIMAL(19, 4) NOT NULL DEFAULT 0.0000,
    "description" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "initiated_by_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
    "parent_transaction_id" UUID REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),
    "reversed_at" TIMESTAMP(3),
    CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ledger_transactions_amount_positive_chk" CHECK ("amount" > 0),
    CONSTRAINT "ledger_transactions_fee_non_negative_chk" CHECK ("fee_amount" >= 0)
);
CREATE UNIQUE INDEX "ledger_transactions_reference_code_key" ON "ledger_transactions"("reference_code");
CREATE UNIQUE INDEX "ledger_transactions_idempotency_key_key" ON "ledger_transactions"("idempotency_key");
CREATE INDEX "ledger_transactions_status_created_at_idx" ON "ledger_transactions"("status", "created_at" DESC);
CREATE INDEX "ledger_transactions_initiated_by_user_id_created_at_idx" ON "ledger_transactions"("initiated_by_user_id", "created_at" DESC);
CREATE INDEX "ledger_transactions_parent_transaction_id_idx" ON "ledger_transactions"("parent_transaction_id");

CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transaction_id" UUID NOT NULL REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT,
    "account_id" UUID NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
    "direction" "EntryDirection" NOT NULL,
    "amount" DECIMAL(19, 4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "balance_after" DECIMAL(19, 4) NOT NULL,
    "entry_index" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ledger_entries_amount_positive_chk" CHECK ("amount" > 0),
    CONSTRAINT "ledger_entries_entry_index_non_negative_chk" CHECK ("entry_index" >= 0)
);
CREATE UNIQUE INDEX "ledger_entries_transaction_id_entry_index_key" ON "ledger_entries"("transaction_id", "entry_index");
CREATE INDEX "ledger_entries_account_id_created_at_idx" ON "ledger_entries"("account_id", "created_at" DESC);
CREATE INDEX "ledger_entries_transaction_id_idx" ON "ledger_entries"("transaction_id");

CREATE TABLE "holds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "account_id" UUID NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
    "transaction_id" UUID REFERENCES "ledger_transactions"("id") ON DELETE SET NULL,
    "amount" DECIMAL(19, 4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "reason" TEXT NOT NULL,
    "status" "HoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMP(3),
    CONSTRAINT "holds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "holds_amount_positive_chk" CHECK ("amount" > 0)
);
CREATE INDEX "holds_account_id_status_idx" ON "holds"("account_id", "status");

CREATE TABLE "settlements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transaction_id" UUID NOT NULL REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT,
    "provider" TEXT NOT NULL DEFAULT 'SANDBOX_PAY',
    "provider_settlement_id" TEXT,
    "expected_amount" DECIMAL(19, 4) NOT NULL,
    "settled_amount" DECIMAL(19, 4),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "SettlementStatus" NOT NULL DEFAULT 'PENDING',
    "failure_reason" TEXT,
    "reconciled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "settlements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "settlements_expected_positive_chk" CHECK ("expected_amount" > 0)
);
CREATE UNIQUE INDEX "settlements_transaction_id_key" ON "settlements"("transaction_id");
CREATE UNIQUE INDEX "settlements_provider_settlement_id_key" ON "settlements"("provider_settlement_id");
CREATE INDEX "settlements_status_created_at_idx" ON "settlements"("status", "created_at" DESC);

CREATE TABLE "payment_intents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "wallet_id" UUID NOT NULL REFERENCES "wallets"("id") ON DELETE RESTRICT,
    "provider" TEXT NOT NULL DEFAULT 'SANDBOX_PAY',
    "provider_intent_id" TEXT NOT NULL,
    "amount" DECIMAL(19, 4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "PaymentIntentStatus" NOT NULL DEFAULT 'REQUIRES_CONFIRMATION',
    "idempotency_key" TEXT NOT NULL,
    "transaction_id" UUID REFERENCES "ledger_transactions"("id") ON DELETE SET NULL,
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_intents_amount_positive_chk" CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "payment_intents_provider_intent_id_key" ON "payment_intents"("provider_intent_id");
CREATE UNIQUE INDEX "payment_intents_idempotency_key_key" ON "payment_intents"("idempotency_key");
CREATE UNIQUE INDEX "payment_intents_transaction_id_key" ON "payment_intents"("transaction_id");
CREATE INDEX "payment_intents_user_id_status_idx" ON "payment_intents"("user_id", "status");

CREATE TABLE "disputes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transaction_id" UUID NOT NULL REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT,
    "raised_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "assigned_to_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolution_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    CONSTRAINT "disputes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "disputes_status_created_at_idx" ON "disputes"("status", "created_at" DESC);
CREATE INDEX "disputes_raised_by_user_id_idx" ON "disputes"("raised_by_user_id");

CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "provider" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "signature_valid" BOOLEAN NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookStatus" NOT NULL DEFAULT 'RECEIVED',
    "error_message" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "webhook_events_provider_event_id_key" ON "webhook_events"("provider_event_id");
CREATE INDEX "webhook_events_provider_status_idx" ON "webhook_events"("provider", "status");

CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "idempotency_key" TEXT NOT NULL,
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "endpoint" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_body" JSONB NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "idempotency_records_user_id_endpoint_idempotency_key_key" ON "idempotency_records"("user_id", "endpoint", "idempotency_key");
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

CREATE TABLE "risk_alerts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transaction_id" UUID REFERENCES "ledger_transactions"("id") ON DELETE SET NULL,
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "score" DECIMAL(5, 2) NOT NULL,
    "severity" "RiskSeverity" NOT NULL,
    "flags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "disclaimer" TEXT NOT NULL DEFAULT 'Decision support signal only; not proof of fraud.',
    "status" "RiskAlertStatus" NOT NULL DEFAULT 'OPEN',
    "reviewed_by_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "risk_alerts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "risk_alerts_score_range_chk" CHECK ("score" >= 0 AND "score" <= 100)
);
CREATE INDEX "risk_alerts_status_severity_idx" ON "risk_alerts"("status", "severity");
CREATE INDEX "risk_alerts_user_id_created_at_idx" ON "risk_alerts"("user_id", "created_at" DESC);

CREATE TABLE "failed_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "queue_name" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "job_name" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "error_message" TEXT NOT NULL,
    "attempts_made" INTEGER NOT NULL DEFAULT 1,
    "status" "FailedJobStatus" NOT NULL DEFAULT 'FAILED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    CONSTRAINT "failed_jobs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "failed_jobs_queue_name_status_idx" ON "failed_jobs"("queue_name", "status");

-- =============================================================================
-- IMMUTABILITY & DOUBLE-ENTRY INVARIANT TRIGGERS
-- =============================================================================

-- 1. Ledger entries are append-only: disallow UPDATE or DELETE
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is append-only; % operations are prohibited', TG_TABLE_NAME, TG_OP
        USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ledger_entries_immutable
    BEFORE UPDATE OR DELETE ON "ledger_entries"
    FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

-- 2. Enforce balanced double-entry ledger at COMMIT time via DEFERRABLE constraint trigger
CREATE OR REPLACE FUNCTION enforce_balanced_ledger_transaction()
RETURNS TRIGGER AS $$
DECLARE
    v_tx_id UUID;
    v_tx_status "TransactionStatus";
    v_debit_sum DECIMAL(19, 4);
    v_credit_sum DECIMAL(19, 4);
    v_entry_count INTEGER;
BEGIN
    v_tx_id := COALESCE(NEW.transaction_id, NEW.id);

    SELECT status INTO v_tx_status FROM "ledger_transactions" WHERE id = v_tx_id;
    IF v_tx_status IN ('SETTLED', 'REVERSED') THEN
        SELECT
            COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE 0 END), 0),
            COUNT(*)
        INTO v_debit_sum, v_credit_sum, v_entry_count
        FROM "ledger_entries"
        WHERE transaction_id = v_tx_id;

        IF v_entry_count < 2 THEN
            RAISE EXCEPTION 'Ledger transaction % must have at least 2 entries (found %)', v_tx_id, v_entry_count;
        END IF;

        IF v_debit_sum <> v_credit_sum THEN
            RAISE EXCEPTION 'Unbalanced ledger transaction %: debits (%) <> credits (%)', v_tx_id, v_debit_sum, v_credit_sum;
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_ledger_entries_balanced
    AFTER INSERT ON "ledger_entries"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION enforce_balanced_ledger_transaction();
