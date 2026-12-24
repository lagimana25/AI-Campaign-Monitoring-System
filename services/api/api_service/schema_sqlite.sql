-- Skema runtime lokal (SQLite). Padanan PostgreSQL/Supabase ada di supabase/migrations.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'marketing_staff')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE,
    client_name TEXT NOT NULL COLLATE NOCASE,
    channel TEXT NOT NULL CHECK (channel IN ('Google Ads', 'Meta Ads', 'YouTube Ads', 'TikTok Ads', 'Lainnya')),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    total_budget REAL NOT NULL CHECK (total_budget > 0),
    status TEXT NOT NULL CHECK (status IN ('active', 'finished')),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CONSTRAINT uq_campaign_name_per_client UNIQUE (name, client_name),
    CONSTRAINT chk_campaign_dates CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS performance_records (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    record_date TEXT NOT NULL,
    cost REAL NOT NULL CHECK (cost >= 0),
    impressions INTEGER NOT NULL CHECK (impressions >= 0),
    clicks INTEGER NOT NULL CHECK (clicks >= 0),
    conversions INTEGER NOT NULL CHECK (conversions >= 0),
    input_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CONSTRAINT uq_campaign_date UNIQUE (campaign_id, record_date),
    CONSTRAINT chk_clicks_le_impressions CHECK (clicks <= impressions)
);

CREATE TABLE IF NOT EXISTS detection_results (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    record_id TEXT NOT NULL UNIQUE REFERENCES performance_records(id) ON DELETE CASCADE,
    is_anomaly INTEGER NOT NULL CHECK (is_anomaly IN (0, 1)),
    anomaly_score REAL NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
    reason TEXT NOT NULL,
    recommendation TEXT NOT NULL,
    follow_up_status TEXT NOT NULL DEFAULT 'new' CHECK (follow_up_status IN ('new', 'reviewing', 'done')),
    follow_up_note TEXT,
    analyzed_by TEXT NOT NULL REFERENCES users(id),
    analyzed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaigns_channel ON campaigns(channel);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
CREATE INDEX IF NOT EXISTS idx_perf_campaign_date ON performance_records(campaign_id, record_date);
CREATE INDEX IF NOT EXISTS idx_perf_date ON performance_records(record_date);
CREATE INDEX IF NOT EXISTS idx_detection_campaign ON detection_results(campaign_id);
CREATE INDEX IF NOT EXISTS idx_detection_anomaly ON detection_results(is_anomaly, severity, follow_up_status);
