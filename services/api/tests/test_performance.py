"""FR-04 Input performa manual, validasi, impor CSV, dan metrik turunan."""

from __future__ import annotations

from pathlib import Path

from api_helpers import add_performance, create_campaign, db_scalar, insert_campaign_row

ROOT = Path(__file__).resolve().parents[3]
DEMO_CSV = ROOT / "data" / "examples" / "performance_upload_demo.csv"


def test_manual_input_computes_derived_metrics(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    response = add_performance(
        client,
        accounts.staff,
        campaign["id"],
        "2026-02-01",
        cost=1_250_000,
        impressions=100_000,
        clicks=2_500,
        conversions=50,
    )
    assert response.status_code == 201
    body = response.json()
    record = body["record"]
    assert body["overwritten"] is False
    assert record["ctr"] == 0.025
    assert record["cpc"] == 500.0
    assert record["cpa"] == 25_000.0
    assert record["cvr"] == 0.02
    assert record["campaign_name"] == campaign["name"]
    assert record["input_by_name"] == "Staff Pengujian"


def test_zero_division_metrics_are_zero(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    response = add_performance(client, accounts.staff, campaign["id"], "2026-02-02", cost=0, impressions=0, clicks=0, conversions=0)
    assert response.status_code == 201
    record = response.json()["record"]
    assert record["ctr"] == 0.0 and record["cpc"] == 0.0 and record["cpa"] == 0.0 and record["cvr"] == 0.0


def test_manual_input_validation(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    invalid_payloads = [
        {"cost": -1, "impressions": 100, "clicks": 10, "conversions": 1},
        {"cost": 1000, "impressions": -5, "clicks": 0, "conversions": 0},
        {"cost": 1000, "impressions": 100, "clicks": 101, "conversions": 1},
        {"cost": 1000, "impressions": 100, "clicks": 10, "conversions": -3},
        {"cost": "bukan-angka", "impressions": 100, "clicks": 10, "conversions": 1},
    ]
    for values in invalid_payloads:
        response = add_performance(client, accounts.staff, campaign["id"], "2026-02-03", **values)
        assert response.status_code == 422, values
        assert response.json()["detail"]["code"] == "validation_error"
        assert "Data yang dikirim tidak valid" in response.json()["detail"]["message"]

    missing_campaign = add_performance(client, accounts.staff, "tidak-ada", "2026-02-03", cost=1, impressions=1, clicks=0, conversions=0)
    assert missing_campaign.status_code == 404 and missing_campaign.json()["detail"]["code"] == "campaign_not_found"

    forbidden = add_performance(client, accounts.admin, campaign["id"], "2026-02-03", cost=1, impressions=1, clicks=0, conversions=0)
    assert forbidden.status_code == 403 and forbidden.json()["detail"]["code"] == "forbidden"


def test_duplicate_record_requires_confirmation_then_overwrites(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    first = add_performance(client, accounts.staff, campaign["id"], "2026-02-04", cost=1_000_000, impressions=10_000, clicks=200, conversions=10)
    assert first.status_code == 201
    duplicate = add_performance(client, accounts.staff, campaign["id"], "2026-02-04", cost=2_000_000, impressions=20_000, clicks=400, conversions=20)
    assert duplicate.status_code == 409
    detail = duplicate.json()["detail"]
    assert detail["code"] == "duplicate_record"
    assert "2026-02-04" in detail["message"]
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records WHERE campaign_id = ?", (campaign["id"],)) == 1

    overwrite = add_performance(
        client,
        accounts.staff,
        campaign["id"],
        "2026-02-04",
        cost=2_000_000,
        impressions=20_000,
        clicks=400,
        conversions=20,
        overwrite=True,
    )
    assert overwrite.status_code == 201
    body = overwrite.json()
    assert body["overwritten"] is True
    assert "ditimpa" in body["message"]
    assert body["record"]["cost"] == 2_000_000
    assert body["record"]["impressions"] == 20_000
    assert body["record"]["id"] == first.json()["record"]["id"]
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records WHERE campaign_id = ?", (campaign["id"],)) == 1


def test_csv_preview_marks_valid_and_invalid_rows(client, accounts, db_path):
    row = insert_campaign_row(db_path, accounts.admin_id, id="534a0ff1-6f6c-53e0-b34b-5605a3ee515b", name="Kampanye CSV Demo")
    response = client.post(
        "/api/performance/import/preview",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        data={"overwrite": "false"},
        headers=accounts.staff,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["summary"] == {
        "total_rows": 6,
        "valid_rows": 4,
        "invalid_rows": 2,
        "will_overwrite": 0,
        "overwrite_enabled": False,
    }
    assert len(body["rows"]) == 6
    valid = [r for r in body["rows"] if r["valid"]]
    invalid = [r for r in body["rows"] if not r["valid"]]
    assert [r["date"] for r in valid] == ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]
    assert [r["row_number"] for r in invalid] == [6, 7]
    assert invalid[0]["campaign_id"] == row["id"]
    assert any("melebihi impresi" in msg.lower() for msg in invalid[0]["errors"])
    assert any("tidak boleh negatif" in msg.lower() for msg in invalid[1]["errors"])
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records") == 0

    admin_forbidden = client.post(
        "/api/performance/import/preview",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        headers=accounts.admin,
    )
    assert admin_forbidden.status_code == 403


def test_csv_commit_saves_valid_rows_and_skips_invalid(client, accounts, db_path):
    insert_campaign_row(db_path, accounts.admin_id, id="534a0ff1-6f6c-53e0-b34b-5605a3ee515b", name="Kampanye CSV Demo")
    response = client.post(
        "/api/performance/import/commit",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        data={"overwrite": "false"},
        headers=accounts.staff,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["summary"]["saved"] == 4
    assert body["summary"]["inserted"] == 4
    assert body["summary"]["overwritten"] == 0
    assert body["summary"]["skipped_invalid"] == 2
    assert len(body["invalid_rows"]) == 2
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records") == 4

    # Unggah ulang tanpa opsi timpa -> semua baris valid menjadi tidak valid (duplikat).
    preview_again = client.post(
        "/api/performance/import/preview",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        data={"overwrite": "false"},
        headers=accounts.staff,
    ).json()
    assert preview_again["summary"]["valid_rows"] == 0
    assert preview_again["summary"]["invalid_rows"] == 6
    assert all(any("sudah ada" in msg.lower() for msg in r["errors"]) for r in preview_again["rows"][:4])

    commit_again = client.post(
        "/api/performance/import/commit",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        data={"overwrite": "false"},
        headers=accounts.staff,
    )
    assert commit_again.status_code == 422
    assert commit_again.json()["detail"]["code"] == "no_valid_rows"
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records") == 4

    # Dengan konfirmasi timpa -> 4 baris valid ditimpa.
    preview_overwrite = client.post(
        "/api/performance/import/preview",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        data={"overwrite": "true"},
        headers=accounts.staff,
    ).json()
    assert preview_overwrite["summary"]["valid_rows"] == 4
    assert preview_overwrite["summary"]["invalid_rows"] == 2
    assert preview_overwrite["summary"]["will_overwrite"] == 4
    assert all(r["will_overwrite"] for r in preview_overwrite["rows"][:4])

    commit_overwrite = client.post(
        "/api/performance/import/commit",
        files={"file": ("demo.csv", DEMO_CSV.read_bytes(), "text/csv")},
        data={"overwrite": "true"},
        headers=accounts.staff,
    )
    assert commit_overwrite.status_code == 200
    assert commit_overwrite.json()["summary"]["overwritten"] == 4
    assert commit_overwrite.json()["summary"]["inserted"] == 0
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records") == 4


def test_csv_duplicates_within_file_and_header_errors(client, accounts, db_path):
    campaign = insert_campaign_row(db_path, accounts.admin_id, name="Kampanye Duplikat Internal")
    content = (
        "campaign_id,date,cost,impressions,clicks,conversions\n"
        f"{campaign['id']},2026-03-01,1000000,10000,200,10\n"
        f"{campaign['id']},2026-03-01,1100000,11000,220,11\n"
        f"tidak-ada,2026-03-01,1000,100,10,1\n"
        f"{campaign['id']},2026-13-01,1000,100,10,1\n"
        f"{campaign['id']},2026-03-02,1000,100,10.5,1\n"
    ).encode("utf-8")
    preview = client.post(
        "/api/performance/import/preview",
        files={"file": ("dup.csv", content, "text/csv")},
        headers=accounts.staff,
    )
    assert preview.status_code == 200
    rows = preview.json()["rows"]
    assert preview.json()["summary"]["valid_rows"] == 1
    assert any("duplikat" in msg.lower() for msg in rows[1]["errors"])
    assert any("tidak ditemukan" in msg.lower() for msg in rows[2]["errors"])
    assert any("tidak valid" in msg.lower() for msg in rows[3]["errors"])
    assert any("bilangan bulat" in msg.lower() for msg in rows[4]["errors"])

    bad_header = client.post(
        "/api/performance/import/preview",
        files={"file": ("header.csv", b"campaign_id,date,cost\nx,2026-01-01,100\n", "text/csv")},
        headers=accounts.staff,
    )
    assert bad_header.status_code == 422
    assert bad_header.json()["detail"]["code"] == "invalid_csv_header"
    assert "csv.impressions" in bad_header.json()["detail"]["fields"]

    empty = client.post(
        "/api/performance/import/preview",
        files={"file": ("kosong.csv", b"", "text/csv")},
        headers=accounts.staff,
    )
    assert empty.status_code == 422 and empty.json()["detail"]["code"] == "empty_csv"


def test_import_overwrite_invalidates_old_detection(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    from api_helpers import add_series

    add_series(client, accounts.staff, campaign["id"], days=16, anomalies={14: {"cost": 34_000_000, "conversions": 2}})
    run = client.post("/api/analysis/run", json={"campaign_ids": [campaign["id"]]}, headers=accounts.staff)
    assert run.status_code == 200
    before = db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],))
    assert before == 16

    # Timpa satu baris melalui CSV -> hasil deteksi baris tersebut harus dihapus.
    content = (
        "campaign_id,date,cost,impressions,clicks,conversions\n"
        f"{campaign['id']},2026-01-15,5200000,40000,900,30\n"
    ).encode("utf-8")
    commit = client.post(
        "/api/performance/import/commit",
        files={"file": ("timpa.csv", content, "text/csv")},
        data={"overwrite": "true"},
        headers=accounts.staff,
    )
    assert commit.status_code == 200
    assert commit.json()["summary"]["overwritten"] == 1
    after = db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],))
    assert after == before - 1


def test_sample_csv_download_contains_valid_and_invalid_examples(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    response = client.get("/api/performance/sample-csv", params={"campaign_id": campaign["id"]}, headers=accounts.staff)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "attachment" in response.headers["content-disposition"]
    assert response.text.startswith("\ufeff")
    lines = [line for line in response.text.lstrip("\ufeff").splitlines() if line.strip()]
    assert lines[0] == "campaign_id,date,cost,impressions,clicks,conversions"
    assert len(lines) == 7

    preview = client.post(
        "/api/performance/import/preview",
        files={"file": ("contoh.csv", response.content, "text/csv")},
        headers=accounts.staff,
    ).json()
    assert preview["summary"]["valid_rows"] == 4
    assert preview["summary"]["invalid_rows"] == 2

    unknown = client.get("/api/performance/sample-csv", params={"campaign_id": "tidak-ada"}, headers=accounts.staff)
    assert unknown.status_code == 404
