-- Ledgerly Private Business Workspace Schema (PostgreSQL 15+ / Cloud SQL for PostgreSQL)
-- Run in order via `npm run db:migrate` or `psql`.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_memberships (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES business_users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'REVIEWER')),
  invited_by_user_id TEXT REFERENCES business_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_company_memberships_user
  ON company_memberships(user_id);

CREATE TABLE IF NOT EXISTS company_invitations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'REVIEWER')),
  invited_by_user_id TEXT REFERENCES business_users(id),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, email)
);

CREATE INDEX IF NOT EXISTS idx_company_invitations_email
  ON company_invitations(email);

-- Company-scoped imported books (never falls back to synthetic demo books)
CREATE TABLE IF NOT EXISTS business_suppliers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  supplier_code TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  gstin TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT 'Net 30',
  approved_bank_name TEXT NOT NULL,
  approved_account_last4 TEXT NOT NULL,
  approved_ifsc TEXT NOT NULL,
  verified_contact_name TEXT NOT NULL DEFAULT '',
  verified_contact_phone TEXT NOT NULL DEFAULT '',
  verified_contact_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, supplier_code)
);

CREATE INDEX IF NOT EXISTS idx_business_suppliers_company
  ON business_suppliers(company_id);

CREATE TABLE IF NOT EXISTS business_purchase_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  po_number TEXT NOT NULL,
  po_date TEXT NOT NULL,
  supplier_code TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  item_description TEXT NOT NULL,
  unit_label TEXT NOT NULL DEFAULT 'units',
  ordered_quantity INTEGER NOT NULL CHECK (ordered_quantity > 0),
  unit_rate_paise BIGINT NOT NULL CHECK (unit_rate_paise >= 0),
  subtotal_before_tax_paise BIGINT NOT NULL CHECK (subtotal_before_tax_paise >= 0),
  gst_rate_percent INTEGER NOT NULL DEFAULT 18 CHECK (gst_rate_percent >= 0 AND gst_rate_percent <= 100),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('PARTIALLY_RECEIVED', 'RECEIVED', 'OPEN', 'CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, po_number)
);

CREATE INDEX IF NOT EXISTS idx_business_pos_company
  ON business_purchase_orders(company_id);

CREATE TABLE IF NOT EXISTS business_warehouse_receipts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  grn_number TEXT NOT NULL,
  receipt_date TEXT NOT NULL,
  po_reference TEXT NOT NULL,
  delivery_slip_reference TEXT NOT NULL,
  supplier_code TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  item_description TEXT NOT NULL,
  unit_label TEXT NOT NULL DEFAULT 'units',
  delivered_quantity INTEGER NOT NULL CHECK (delivered_quantity >= 0),
  accepted_quantity INTEGER NOT NULL CHECK (accepted_quantity >= 0),
  rejected_quantity INTEGER NOT NULL CHECK (rejected_quantity >= 0),
  inspection_status TEXT NOT NULL CHECK (inspection_status IN ('ACCEPTED', 'REJECTED_ALL', 'PARTIAL_ACCEPTANCE')),
  inspection_note TEXT,
  inspected_by TEXT NOT NULL DEFAULT '',
  warehouse_location TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, grn_number)
);

CREATE INDEX IF NOT EXISTS idx_business_receipts_company
  ON business_warehouse_receipts(company_id);

-- Private uploaded invoices backed by private Google Cloud Storage object references
CREATE TABLE IF NOT EXISTS business_invoices (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  object_bucket TEXT NOT NULL,
  object_path TEXT NOT NULL UNIQUE,
  original_file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  sha256_digest TEXT NOT NULL,
  uploaded_by_user_id TEXT NOT NULL REFERENCES business_users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processing_status TEXT NOT NULL CHECK (processing_status IN ('UPLOADED', 'PROCESSING', 'COMPLETED', 'EXTRACTION_FAILED')),
  extraction_attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  model_used TEXT,
  gemini_latency_ms INTEGER,
  extracted_json JSONB,
  evidence_snippets_json JSONB,
  latest_investigation_version INTEGER NOT NULL DEFAULT 0,
  latest_evidence_fingerprint TEXT,
  latest_investigation_json JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_invoices_company_uploaded
  ON business_invoices(company_id, uploaded_at DESC);

-- Versioned investigation snapshots (enforces stale-approval protection)
CREATE TABLE IF NOT EXISTS business_invoice_investigations (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES business_invoices(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  evidence_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL,
  outcome_label TEXT NOT NULL,
  headline TEXT NOT NULL,
  investigation_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invoice_id, version)
);

CREATE INDEX IF NOT EXISTS idx_business_investigations_company_invoice
  ON business_invoice_investigations(company_id, invoice_id, version DESC);

-- Shared backend approval & override audit history
CREATE TABLE IF NOT EXISTS business_approval_decisions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES business_companies(id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES business_invoices(id) ON DELETE CASCADE,
  investigation_version INTEGER NOT NULL,
  evidence_fingerprint TEXT NOT NULL,
  system_status TEXT NOT NULL,
  system_outcome_label TEXT NOT NULL,
  system_headline TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('APPROVED_HOLD', 'APPROVED_FOR_BATCH', 'OVERRIDDEN')),
  action_label TEXT NOT NULL,
  reason TEXT,
  decided_by_user_id TEXT NOT NULL REFERENCES business_users(id),
  decided_by_email TEXT NOT NULL,
  decided_by_name TEXT NOT NULL,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  superseded BOOLEAN NOT NULL DEFAULT FALSE,
  superseded_at TIMESTAMPTZ,
  superseded_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_business_decisions_company_time
  ON business_approval_decisions(company_id, decided_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_decisions_invoice
  ON business_approval_decisions(invoice_id, decided_at DESC);
