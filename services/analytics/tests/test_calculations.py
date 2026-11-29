from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP
import pytest

from fincore_analytics.calculations import (
    SettlementRecord,
    StatementLine,
    benchmark_decimal_vs_float,
    calculate_fee,
    calculate_simple_interest,
    reconcile_settlements,
    summarize_statement,
    to_decimal,
)


def test_fee_calculation_main_success_and_boundaries():
    # Below $50 free threshold -> $0.00
    free_res = calculate_fee("49.99")
    assert free_res.fee == Decimal("0.00")
    assert free_res.total_debit == Decimal("49.99")

    # Exactly $50.00 -> 0.50% = $0.25 (hits min floor)
    min_res = calculate_fee("50.00")
    assert min_res.fee == Decimal("0.25")
    assert min_res.total_debit == Decimal("50.25")

    # $1000.00 -> 0.50% = $5.00
    mid_res = calculate_fee("1000.00")
    assert mid_res.fee == Decimal("5.00")
    assert mid_res.total_debit == Decimal("1005.00")

    # $10000.00 -> 0.50% = $50.00 -> capped at $25.00
    cap_res = calculate_fee("10000.00")
    assert cap_res.fee == Decimal("25.00")
    assert cap_res.total_debit == Decimal("10025.00")


def test_rounding_rules_half_even_vs_half_up():
    # $101.00 * 0.005 = 0.505 -> half-even rounds to 0.50, half-up rounds to 0.51
    even_res = calculate_fee("101.00", rounding=ROUND_HALF_EVEN)
    up_res = calculate_fee("101.00", rounding=ROUND_HALF_UP)
    assert even_res.fee == Decimal("0.50")
    assert up_res.fee == Decimal("0.51")


def test_interest_and_statement_summary():
    interest = calculate_simple_interest("10000.00", "4.50", days=30, day_count_basis=365)
    # 10000 * 0.045 * 30 / 365 = 36.986301... -> 36.99
    assert interest.accrued_interest == Decimal("36.99")
    assert interest.ending_balance == Decimal("10036.99")

    summary = summarize_statement(
        "100.0000",
        [
            StatementLine("TX-1", "CREDIT", Decimal("50.2500")),
            StatementLine("TX-2", "DEBIT", Decimal("20.1250")),
        ],
    )
    assert summary.total_credits == Decimal("50.2500")
    assert summary.total_debits == Decimal("20.1250")
    assert summary.closing_balance == Decimal("130.1250")


def test_reconciliation_detects_mismatches_and_missing_events():
    ledger = [
        SettlementRecord("STL-1", Decimal("100.0000"), "USD"),
        SettlementRecord("STL-2", Decimal("250.0000"), "USD"),
        SettlementRecord("STL-3", Decimal("75.0000"), "USD"),
    ]
    provider = [
        SettlementRecord("STL-1", Decimal("100.0000"), "USD"),
        SettlementRecord("STL-2", Decimal("245.0000"), "USD"),
        SettlementRecord("STL-4", Decimal("40.0000"), "USD"),
    ]
    report = reconcile_settlements(ledger, provider)
    assert report.matched_count == 1
    assert len(report.mismatched_amounts) == 1
    assert report.mismatched_amounts[0]["reference_id"] == "STL-2"
    assert report.missing_in_provider == ["STL-3"]
    assert report.missing_in_ledger == ["STL-4"]
    assert report.net_discrepancy == Decimal("40.0000")


def test_invalid_inputs_and_float_rejection():
    with pytest.raises(TypeError, match="binary float"):
        to_decimal(0.1)  # type: ignore[arg-type]

    with pytest.raises(ValueError):
        calculate_fee("0.00")

    with pytest.raises(ValueError):
        calculate_fee("-10.00")

    with pytest.raises(ValueError):
        calculate_simple_interest("100.00", "-1.0", days=10)


def test_decimal_vs_float_correctness_benchmark():
    bench = benchmark_decimal_vs_float(10_000)
    assert bench["decimal_exact"] == "True"
    assert bench["decimal_result"] == "100.00"
    assert bench["float_repr"] != "100.0"
