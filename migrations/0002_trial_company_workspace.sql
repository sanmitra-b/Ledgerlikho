-- Trial Company Read-Only Workspace Support
-- Adds a dedicated single-trial-company flag, server-validated expiring trial sessions,
-- and company-scoped supporting ledger records so seeded trial evidence chains are
-- backed by PostgreSQL without ever falling back to synthetic books for real companies.

ALTER TABLE business_companies
  ADD COLUMN IF NOT EXISTS is_trial BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_business_companies_single_trial
  ON business_companies (is_trial)
  WHERE is_trial = TRUE;

CREATE TABLE IF NOT EXISTS business_trial_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role = 'trial_viewer'),
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_business_trial_sessions_expires_at
  ON business_trial_sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_business_trial_sessions_company_id
  ON business_trial_sessions (company_id);

CREATE TABLE IF NOT EXISTS business_supporting_records (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  record_type TEXT NOT NULL CHECK (
    record_type IN (
      'VERIFIED_BANK_CHANGE',
      'DELIVERY_SLIP',
      'GST_PURCHASE_REGISTER',
      'PRIOR_INVOICE',
      'PAYMENT_ALLOCATION',
      'BANK_SETTLEMENT'
    )
  ),
  record_id TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, record_type, record_id)
);

CREATE INDEX IF NOT EXISTS idx_business_supporting_records_company_id
  ON business_supporting_records (company_id, record_type);
