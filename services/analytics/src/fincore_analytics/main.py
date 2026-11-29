"""FastAPI Risk Analytics & Financial Calculations Service."""

from __future__ import annotations

import os
from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from .calculations import (
    SettlementRecord,
    benchmark_decimal_vs_float,
    calculate_fee,
    reconcile_settlements,
    to_decimal,
)
from .risk_engine import (
    DECISION_SUPPORT_DISCLAIMER,
    HistoricalTx,
    build_operations_report,
    evaluate_transaction_risk,
)

app = FastAPI(
    title="FinCore Risk Analytics & Calculations Service",
    version="0.1.0",
    description="Simulated risk scoring (decision support only) and exact Decimal financial calculations.",
)


def verify_internal_api_key(x_internal_api_key: Optional[str] = Header(default=None)) -> None:
    expected = os.getenv("ANALYTICS_API_KEY", "dev-analytics-key")
    if x_internal_api_key != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-Internal-Api-Key",
        )


class HistoricalTxInput(BaseModel):
    transaction_id: str
    amount: str
    currency: str = Field(min_length=3, max_length=3, default="USD")
    created_at: datetime
    status: str = "SETTLED"
    is_new_beneficiary: bool = False


class RiskScoreRequest(BaseModel):
    user_id: str
    amount: str
    currency: str = Field(min_length=3, max_length=3, default="USD")
    timestamp: datetime
    is_new_beneficiary: bool = False
    recent_history: List[HistoricalTxInput] = Field(default_factory=list)


class FeeRequest(BaseModel):
    amount: str
    rate_bps: str = "50"


class SettlementItem(BaseModel):
    reference_id: str
    amount: str
    currency: str = "USD"


class ReconcileRequest(BaseModel):
    ledger_records: List[SettlementItem]
    provider_records: List[SettlementItem]
    tolerance: str = "0.00"


class OpsReportRequest(BaseModel):
    transactions: List[HistoricalTxInput]


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "fincore-analytics", "mode": "simulated"}


@app.get("/ready")
def ready() -> dict:
    return {"status": "ready", "service": "fincore-analytics"}


@app.post("/api/v1/risk/score", dependencies=[Depends(verify_internal_api_key)])
def score_risk(req: RiskScoreRequest) -> dict:
    try:
        amt = to_decimal(req.amount, "amount")
        history = [
            HistoricalTx(
                transaction_id=item.transaction_id,
                amount=to_decimal(item.amount, "history.amount"),
                currency=item.currency,
                created_at=item.created_at,
                status=item.status,
                is_new_beneficiary=item.is_new_beneficiary,
            )
            for item in req.recent_history
        ]
        result = evaluate_transaction_risk(
            amount=amt,
            currency=req.currency,
            timestamp=req.timestamp,
            recent_history=history,
            is_new_beneficiary=req.is_new_beneficiary,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "user_id": req.user_id,
        "score": str(result.score),
        "severity": result.severity,
        "flags": result.flags,
        "velocity_1h_count": result.velocity_1h_count,
        "velocity_24h_volume": str(result.velocity_24h_volume),
        "disclaimer": result.disclaimer,
    }


@app.post("/api/v1/reports/operations", dependencies=[Depends(verify_internal_api_key)])
def operations_report(req: OpsReportRequest) -> dict:
    try:
        txns = [
            HistoricalTx(
                transaction_id=t.transaction_id,
                amount=to_decimal(t.amount, "transaction.amount"),
                currency=t.currency,
                created_at=t.created_at,
                status=t.status,
                is_new_beneficiary=t.is_new_beneficiary,
            )
            for t in req.transactions
        ]
        return build_operations_report(txns)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/calculations/fee", dependencies=[Depends(verify_internal_api_key)])
def calc_fee(req: FeeRequest) -> dict:
    try:
        res = calculate_fee(req.amount, rate_bps=req.rate_bps)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "principal": str(res.principal),
        "fee": str(res.fee),
        "total_debit": str(res.total_debit),
        "effective_rate_pct": str(res.effective_rate_pct),
        "rounding_mode": res.rounding_mode,
    }


@app.post("/api/v1/calculations/reconcile", dependencies=[Depends(verify_internal_api_key)])
def calc_reconcile(req: ReconcileRequest) -> dict:
    try:
        ledger = [SettlementRecord(r.reference_id, to_decimal(r.amount), r.currency) for r in req.ledger_records]
        provider = [SettlementRecord(r.reference_id, to_decimal(r.amount), r.currency) for r in req.provider_records]
        report = reconcile_settlements(ledger, provider, tolerance=Decimal(req.tolerance))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "matched_count": report.matched_count,
        "mismatched_amounts": report.mismatched_amounts,
        "missing_in_provider": report.missing_in_provider,
        "missing_in_ledger": report.missing_in_ledger,
        "ledger_total": str(report.ledger_total),
        "provider_total": str(report.provider_total),
        "net_discrepancy": str(report.net_discrepancy),
        "disclaimer": DECISION_SUPPORT_DISCLAIMER,
    }


@app.get("/api/v1/calculations/benchmark")
def benchmark() -> dict:
    return benchmark_decimal_vs_float(10_000)
