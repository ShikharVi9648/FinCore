"""Risk analytics engine for transaction velocity, unusual patterns, and operations reporting.

IMPORTANT: Risk scores and flags are decision-support signals for operations analysts.
They are NEVER proof of fraud and must not autonomously accuse or permanently punish users
without human investigation.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Dict, List, Literal, Sequence

from .calculations import quantize_money, to_decimal

DECISION_SUPPORT_DISCLAIMER = (
    "Decision support signal only; risk scores are not proof of fraud and require analyst review."
)

Severity = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


@dataclass(frozen=True)
class HistoricalTx:
    transaction_id: str
    amount: Decimal
    currency: str
    created_at: datetime
    status: str
    is_new_beneficiary: bool = False


@dataclass(frozen=True)
class RiskAssessmentResult:
    score: Decimal
    severity: Severity
    flags: List[str]
    velocity_1h_count: int
    velocity_24h_volume: Decimal
    disclaimer: str = DECISION_SUPPORT_DISCLAIMER


def evaluate_transaction_risk(
    amount: Decimal,
    currency: str,
    timestamp: datetime,
    recent_history: Sequence[HistoricalTx],
    is_new_beneficiary: bool = False,
) -> RiskAssessmentResult:
    """Score a simulated transaction based on velocity, amount spikes, and pattern heuristics."""
    amt = to_decimal(amount, "amount")
    if amt <= Decimal("0"):
        raise ValueError("Transaction amount must be positive")

    ts = timestamp if timestamp.tzinfo else timestamp.replace(tzinfo=timezone.utc)
    one_hour_ago = ts - timedelta(hours=1)
    day_ago = ts - timedelta(hours=24)

    txs_1h = [
        t for t in recent_history
        if (t.created_at if t.created_at.tzinfo else t.created_at.replace(tzinfo=timezone.utc)) >= one_hour_ago
    ]
    txs_24h = [
        t for t in recent_history
        if (t.created_at if t.created_at.tzinfo else t.created_at.replace(tzinfo=timezone.utc)) >= day_ago
    ]

    velocity_1h_count = len(txs_1h)
    velocity_24h_volume = sum((to_decimal(t.amount) for t in txs_24h), Decimal("0.00")) + amt

    score = Decimal("5.00")
    flags: List[str] = []

    # 1. Rapid transaction velocity in 1 hour
    if velocity_1h_count >= 5:
        score += Decimal("35.00")
        flags.append("HIGH_VELOCITY_1H")
    elif velocity_1h_count >= 3:
        score += Decimal("15.00")
        flags.append("ELEVATED_VELOCITY_1H")

    # 2. Historical amount spike (>3x baseline average with >=3 prior txns)
    if len(recent_history) >= 3:
        avg = sum((to_decimal(t.amount) for t in recent_history), Decimal("0.00")) / Decimal(len(recent_history))
        if avg > Decimal("0") and amt > avg * Decimal("3"):
            score += Decimal("25.00")
            flags.append("AMOUNT_SPIKE_VS_BASELINE")

    # 3. Large single transfer + new beneficiary
    if amt >= Decimal("3000.00"):
        score += Decimal("20.00")
        flags.append("LARGE_SINGLE_TRANSFER")
        if is_new_beneficiary:
            score += Decimal("20.00")
            flags.append("NEW_BENEFICIARY_HIGH_VALUE")

    # 4. Structuring pattern (repeated amounts between $9,000 and $9,999.99)
    near_threshold_count = sum(
        1 for t in txs_24h if Decimal("9000.00") <= to_decimal(t.amount) < Decimal("10000.00")
    )
    if Decimal("9000.00") <= amt < Decimal("10000.00") and near_threshold_count >= 1:
        score += Decimal("25.00")
        flags.append("POTENTIAL_STRUCTURING_PATTERN")

    # 5. Off-hours UTC window (01:00 - 04:59 UTC)
    if 1 <= ts.hour <= 4 and amt >= Decimal("1000.00"):
        score += Decimal("10.00")
        flags.append("OFF_HOURS_LARGE_TRANSFER")

    capped_score = min(Decimal("100.00"), quantize_money(score, places=2))

    if capped_score >= Decimal("75.00"):
        severity: Severity = "CRITICAL"
    elif capped_score >= Decimal("50.00"):
        severity = "HIGH"
    elif capped_score >= Decimal("25.00"):
        severity = "MEDIUM"
    else:
        severity = "LOW"

    return RiskAssessmentResult(
        score=capped_score,
        severity=severity,
        flags=flags,
        velocity_1h_count=velocity_1h_count,
        velocity_24h_volume=quantize_money(velocity_24h_volume, places=2),
        disclaimer=DECISION_SUPPORT_DISCLAIMER,
    )


def build_operations_report(transactions: Sequence[HistoricalTx]) -> Dict[str, object]:
    """Generate operations reporting summary over synthetic transactions."""
    total_count = len(transactions)
    by_status: Dict[str, int] = {}
    volume_by_currency: Dict[str, Decimal] = {}

    for t in transactions:
        by_status[t.status] = by_status.get(t.status, 0) + 1
        cur = t.currency.upper()
        volume_by_currency[cur] = volume_by_currency.get(cur, Decimal("0.00")) + to_decimal(t.amount)

    return {
        "totalTransactions": total_count,
        "countsByStatus": by_status,
        "volumeByCurrency": {k: str(quantize_money(v, places=2)) for k, v in volume_by_currency.items()},
        "disclaimer": DECISION_SUPPORT_DISCLAIMER,
    }
