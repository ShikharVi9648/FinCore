from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from fincore_analytics.main import app

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Api-Key": "dev-analytics-key"}


def test_health_and_internal_auth_boundary():
    assert client.get("/health").status_code == 200
    # Missing internal API key must return 401
    unauth = client.post(
        "/api/v1/risk/score",
        json={
            "user_id": "u-1",
            "amount": "100.00",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert unauth.status_code == 401


def test_low_risk_normal_transfer():
    now = datetime(2026, 11, 29, 14, 0, tzinfo=timezone.utc)
    res = client.post(
        "/api/v1/risk/score",
        headers=AUTH_HEADERS,
        json={
            "user_id": "alice",
            "amount": "75.00",
            "currency": "USD",
            "timestamp": now.isoformat(),
            "recent_history": [],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["severity"] == "LOW"
    assert "not proof of fraud" in body["disclaimer"].lower()


def test_high_velocity_and_new_beneficiary_spike():
    now = datetime(2026, 11, 29, 3, 0, tzinfo=timezone.utc)
    history = [
        {
            "transaction_id": f"tx-{i}",
            "amount": "100.00",
            "currency": "USD",
            "created_at": (now - timedelta(minutes=10 * (i + 1))).isoformat(),
            "status": "SETTLED",
        }
        for i in range(5)
    ]

    res = client.post(
        "/api/v1/risk/score",
        headers=AUTH_HEADERS,
        json={
            "user_id": "alice",
            "amount": "4500.00",
            "currency": "USD",
            "timestamp": now.isoformat(),
            "is_new_beneficiary": True,
            "recent_history": history,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["severity"] == "CRITICAL"
    assert "HIGH_VELOCITY_1H" in body["flags"]
    assert "AMOUNT_SPIKE_VS_BASELINE" in body["flags"]
    assert "NEW_BENEFICIARY_HIGH_VALUE" in body["flags"]
    assert "not proof of fraud" in body["disclaimer"].lower()


def test_operations_reporting_and_invalid_input():
    now = datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc)
    report = client.post(
        "/api/v1/reports/operations",
        headers=AUTH_HEADERS,
        json={
            "transactions": [
                {"transaction_id": "t1", "amount": "100.00", "currency": "USD", "created_at": now.isoformat(), "status": "SETTLED"},
                {"transaction_id": "t2", "amount": "250.50", "currency": "USD", "created_at": now.isoformat(), "status": "REVERSED"},
            ]
        },
    )
    assert report.status_code == 200
    assert report.json()["totalTransactions"] == 2
    assert report.json()["volumeByCurrency"]["USD"] == "350.50"

    invalid = client.post(
        "/api/v1/risk/score",
        headers=AUTH_HEADERS,
        json={
            "user_id": "alice",
            "amount": "-50.00",
            "currency": "USD",
            "timestamp": now.isoformat(),
        },
    )
    assert invalid.status_code == 400
