"""Exact fixed-point financial calculations using Python's Decimal module.

Never uses binary floating-point (`float`) for monetary amounts or rates.
Default rounding mode: ROUND_HALF_EVEN (banker's rounding) to 2 or 4 decimal places.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_EVEN, ROUND_HALF_UP
from typing import Dict, List, Literal, Optional, Sequence

MONEY_QUANT_2 = Decimal("0.01")
MONEY_QUANT_4 = Decimal("0.0001")


def to_decimal(value: str | int | Decimal, field_name: str = "amount") -> Decimal:
    """Strictly convert string/int/Decimal to finite Decimal, rejecting binary floats."""
    if isinstance(value, float):
        raise TypeError(f"{field_name} must not be a binary float; pass str or Decimal")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid decimal value for {field_name}: {value!r}") from exc
    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite (got {value!r})")
    return dec


def quantize_money(value: Decimal, places: int = 2, rounding: str = ROUND_HALF_EVEN) -> Decimal:
    quant = MONEY_QUANT_2 if places == 2 else MONEY_QUANT_4 if places == 4 else Decimal("1").scaleb(-places)
    return value.quantize(quant, rounding=rounding)


@dataclass(frozen=True)
class FeeResult:
    principal: Decimal
    fee: Decimal
    total_debit: Decimal
    effective_rate_pct: Decimal
    rounding_mode: str


def calculate_fee(
    amount: str | int | Decimal,
    rate_bps: str | int | Decimal = Decimal("50"),
    min_fee: str | int | Decimal = Decimal("0.25"),
    max_fee: str | int | Decimal = Decimal("25.00"),
    threshold_free_below: str | int | Decimal = Decimal("50.00"),
    rounding: str = ROUND_HALF_EVEN,
) -> FeeResult:
    """Calculate transfer fee in basis points with floor, ceiling, and free-tier threshold."""
    principal = to_decimal(amount, "amount")
    if principal <= Decimal("0"):
        raise ValueError("amount must be strictly positive")

    bps = to_decimal(rate_bps, "rate_bps")
    floor_fee = to_decimal(min_fee, "min_fee")
    cap_fee = to_decimal(max_fee, "max_fee")
    threshold = to_decimal(threshold_free_below, "threshold_free_below")

    if bps < Decimal("0") or floor_fee < Decimal("0") or cap_fee < floor_fee:
        raise ValueError("Invalid fee parameters")

    if principal < threshold:
        fee = Decimal("0.00")
    else:
        raw_fee = principal * (bps / Decimal("10000"))
        fee = quantize_money(raw_fee, places=2, rounding=rounding)
        if fee < floor_fee:
            fee = quantize_money(floor_fee, places=2, rounding=rounding)
        elif fee > cap_fee:
            fee = quantize_money(cap_fee, places=2, rounding=rounding)

    total_debit = quantize_money(principal + fee, places=2, rounding=rounding)
    effective_rate = quantize_money((fee / principal) * Decimal("100"), places=4, rounding=rounding)
    return FeeResult(
        principal=quantize_money(principal, places=2, rounding=rounding),
        fee=fee,
        total_debit=total_debit,
        effective_rate_pct=effective_rate,
        rounding_mode=rounding,
    )


@dataclass(frozen=True)
class InterestResult:
    principal: Decimal
    annual_rate_pct: Decimal
    days: int
    accrued_interest: Decimal
    ending_balance: Decimal


def calculate_simple_interest(
    principal: str | int | Decimal,
    annual_rate_pct: str | int | Decimal,
    days: int,
    day_count_basis: int = 365,
    rounding: str = ROUND_HALF_EVEN,
) -> InterestResult:
    """Calculate savings interest over N days using exact Decimal division."""
    p = to_decimal(principal, "principal")
    rate_pct = to_decimal(annual_rate_pct, "annual_rate_pct")
    if p < Decimal("0"):
        raise ValueError("principal cannot be negative")
    if rate_pct < Decimal("0"):
        raise ValueError("annual_rate_pct cannot be negative")
    if days < 0 or day_count_basis <= 0:
        raise ValueError("days must be >= 0 and day_count_basis > 0")

    raw_interest = p * (rate_pct / Decimal("100")) * Decimal(days) / Decimal(day_count_basis)
    interest = quantize_money(raw_interest, places=2, rounding=rounding)
    return InterestResult(
        principal=quantize_money(p, places=2, rounding=rounding),
        annual_rate_pct=rate_pct,
        days=days,
        accrued_interest=interest,
        ending_balance=quantize_money(p + interest, places=2, rounding=rounding),
    )


@dataclass(frozen=True)
class StatementLine:
    reference: str
    direction: Literal["DEBIT", "CREDIT"]
    amount: Decimal


@dataclass(frozen=True)
class StatementSummary:
    opening_balance: Decimal
    total_debits: Decimal
    total_credits: Decimal
    closing_balance: Decimal
    entry_count: int


def summarize_statement(
    opening_balance: str | int | Decimal,
    lines: Sequence[StatementLine],
) -> StatementSummary:
    """Compute exact account statement summary with debit/credit totals."""
    opening = quantize_money(to_decimal(opening_balance, "opening_balance"), places=4)
    debits = Decimal("0.0000")
    credits = Decimal("0.0000")

    for line in lines:
        amt = to_decimal(line.amount, f"line({line.reference}).amount")
        if amt <= Decimal("0"):
            raise ValueError(f"Statement entry {line.reference} amount must be positive")
        if line.direction == "DEBIT":
            debits += amt
        elif line.direction == "CREDIT":
            credits += amt
        else:
            raise ValueError(f"Unknown direction: {line.direction}")

    closing = opening + credits - debits
    return StatementSummary(
        opening_balance=opening,
        total_debits=quantize_money(debits, places=4),
        total_credits=quantize_money(credits, places=4),
        closing_balance=quantize_money(closing, places=4),
        entry_count=len(lines),
    )


@dataclass(frozen=True)
class SettlementRecord:
    reference_id: str
    amount: Decimal
    currency: str


@dataclass(frozen=True)
class ReconciliationReport:
    matched_count: int
    mismatched_amounts: List[Dict[str, str]]
    missing_in_provider: List[str]
    missing_in_ledger: List[str]
    ledger_total: Decimal
    provider_total: Decimal
    net_discrepancy: Decimal


def reconcile_settlements(
    ledger_records: Sequence[SettlementRecord],
    provider_records: Sequence[SettlementRecord],
    tolerance: str | int | Decimal = Decimal("0.00"),
) -> ReconciliationReport:
    """Reconcile internal ledger settlement records against payment provider records."""
    tol = to_decimal(tolerance, "tolerance")
    if tol < Decimal("0"):
        raise ValueError("tolerance must be non-negative")

    ledger_map = {r.reference_id: r for r in ledger_records}
    provider_map = {r.reference_id: r for r in provider_records}

    matched = 0
    mismatched: List[Dict[str, str]] = []
    missing_in_provider: List[str] = []
    missing_in_ledger: List[str] = []

    ledger_total = sum((to_decimal(r.amount) for r in ledger_records), Decimal("0.0000"))
    provider_total = sum((to_decimal(r.amount) for r in provider_records), Decimal("0.0000"))

    for ref, l_rec in ledger_map.items():
        p_rec: Optional[SettlementRecord] = provider_map.get(ref)
        if p_rec is None:
            missing_in_provider.append(ref)
            continue
        l_amt = to_decimal(l_rec.amount)
        p_amt = to_decimal(p_rec.amount)
        if l_rec.currency != p_rec.currency or abs(l_amt - p_amt) > tol:
            mismatched.append({
                "reference_id": ref,
                "ledger_amount": f"{l_amt} {l_rec.currency}",
                "provider_amount": f"{p_amt} {p_rec.currency}",
                "delta": str(l_amt - p_amt),
            })
        else:
            matched += 1

    for ref in provider_map:
        if ref not in ledger_map:
            missing_in_ledger.append(ref)

    return ReconciliationReport(
        matched_count=matched,
        mismatched_amounts=mismatched,
        missing_in_provider=sorted(missing_in_provider),
        missing_in_ledger=sorted(missing_in_ledger),
        ledger_total=quantize_money(ledger_total, places=4),
        provider_total=quantize_money(provider_total, places=4),
        net_discrepancy=quantize_money(ledger_total - provider_total, places=4),
    )


def benchmark_decimal_vs_float(iterations: int = 10_000) -> Dict[str, str]:
    """Correctness & speed benchmark demonstrating zero Decimal drift vs binary float drift."""
    import time

    t0 = time.perf_counter()
    dec_acc = Decimal("0.00")
    step = Decimal("0.01")
    for _ in range(iterations):
        dec_acc += step
    dec_elapsed_ms = (time.perf_counter() - t0) * 1000

    flt_acc = 0.0
    for _ in range(iterations):
        flt_acc += 0.01

    expected = Decimal(iterations) * Decimal("0.01")
    return {
        "iterations": str(iterations),
        "expected": str(expected),
        "decimal_result": str(dec_acc),
        "float_repr": repr(flt_acc),
        "decimal_exact": str(dec_acc == expected),
        "decimal_elapsed_ms": f"{dec_elapsed_ms:.3f}",
    }
