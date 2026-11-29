# FinCore System Architecture, ER & Data-Flow Diagrams

## 1. Service Architecture

```mermaid
flowchart LR
    User["Customer / Ops Browser"] -->|HTTPS| Proxy["Nginx TLS Reverse Proxy"]
    Proxy --> Web["Next.js App Router (apps/web)"]
    Proxy --> API["Express Core API (services/api)"]
    API --> PG["PostgreSQL (System of Record)"]
    API --> Redis["Redis (Cache & BullMQ)"]
    Worker["BullMQ Worker"] --> Redis
    Worker --> PG
    API -->|Internal API Key| Analytics["FastAPI Risk & Decimal Math (services/analytics)"]
```

## 2. Database Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ ACCOUNTS : owns
    USERS ||--o{ WALLETS : owns
    USERS ||--o{ BENEFICIARIES : manages
    ACCOUNTS ||--o{ LEDGER_ENTRIES : records
    LEDGER_TRANSACTIONS ||--o{ LEDGER_ENTRIES : contains
    LEDGER_TRANSACTIONS ||--o| SETTLEMENTS : reconciles
    LEDGER_TRANSACTIONS ||--o{ DISPUTES : subject_of
    USERS ||--o{ AUDIT_LOGS : triggers
    ACCOUNTS ||--o{ HOLDS : reserves
```

## 3. Atomic Transfer & Consistency Flow

```mermaid
sequenceDiagram
    participant Client
    participant API as Express API
    participant DB as PostgreSQL
    Client->>API: POST /api/v1/transfers (Idempotency-Key)
    API->>DB: BEGIN TRANSACTION
    API->>DB: Check idempotency_records
    API->>DB: SELECT accounts ORDER BY id ASC FOR UPDATE
    API->>DB: Validate ACTIVE status & available_balance
    API->>DB: INSERT ledger_transaction + >=2 ledger_entries
    API->>DB: UPDATE account balances & version
    API->>DB: INSERT idempotency_record + audit_log
    DB-->>API: COMMIT (DEFERRABLE trigger checks SUM(DEBIT)=SUM(CREDIT))
    API-->>Client: 201 Created (X-Request-Id)
```
