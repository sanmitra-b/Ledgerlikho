# LedgerLikho Private Business Workspace — Cloud Run, Cloud SQL & Private GCS Setup

This guide describes the cloud resources, database migrations, environment variables, and Cloud Run service identity permissions required to run the Private Business Workspace in production alongside the public demo.

> **Important:** No billable cloud resources are created automatically by the application. Review and confirm provisioning before running `gcloud` commands.

---

## 1. Resources Requiring Provisioning

| Resource | Purpose | Billable? |
| :--- | :--- | :--- |
| **Cloud SQL for PostgreSQL** (PostgreSQL 15/16) | Stores `business_users`, `business_companies`, `company_memberships`, `company_invitations`, imported suppliers/POs/GRNs, invoice metadata + GCS object references, versioned investigations, and shared approval audit history. | Yes |
| **Private Google Cloud Storage Bucket** | Stores uploaded supplier PDF/PNG/JPEG originals under `companies/{companyId}/invoices/{invoiceId}/...` with Uniform Bucket-Level Access and Public Access Prevention enforced. | Yes |
| **Google OAuth 2.0 Web Client ID** | Verifies Google Sign-In ID tokens for invited company members (`GOOGLE_OAUTH_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID`). | Free |
| **Cloud Run Service + Dedicated Service Account** | Hosts `server.ts` with zero static JSON credentials via Application Default Credentials (ADC). | Yes (usage-based) |
| **Secret Manager Secrets** | Stores `GEMINI_API_KEY` and `SQL_PASSWORD` securely for Cloud Run injection. | Minimal |

---

## 2. Dedicated Cloud Run Service Identity (Least-Privilege IAM)

Create a dedicated service account (do not use the default Compute Engine service account):

```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="asia-south1"
export SA_NAME="ledgerlikho-api-sa"
export SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
export BUCKET_NAME="ledgerlikho-private-invoices-${PROJECT_ID}"
export SQL_INSTANCE="ledgerlikho-pg"

# 1. Create dedicated service account
gcloud iam service-accounts create "${SA_NAME}" \
  --project="${PROJECT_ID}" \
  --display-name="LedgerLikho Cloud Run Runtime"

# 2. Grant Cloud SQL Client (connects through Cloud Run Unix socket / Auth Proxy)
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/cloudsql.client"

# 3. Create private GCS bucket with Uniform Bucket-Level Access + Public Access Prevention
gcloud storage buckets create "gs://${BUCKET_NAME}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --uniform-bucket-level-access \
  --public-access-prevention

# 4. Grant bucket-scoped object read/write ONLY on the private invoice bucket
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectUser"

# 5. Grant Secret Manager access only to required runtime secrets
gcloud secrets add-iam-policy-binding GEMINI_API_KEY \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor"

gcloud secrets add-iam-policy-binding SQL_PASSWORD \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor"
```

---

## 3. Running Database Migrations & Seeding the Read-Only Trial Company

SQL migrations live in `/migrations/`:
- `migrations/0001_business_workspace.sql`
- `migrations/0002_trial_company_workspace.sql`
- `migrations/0003_account_deletion.sql` (apply before deploying the My Profile tab)

Apply migrations against Cloud SQL for PostgreSQL using the admin credentials (e.g. via Cloud SQL Auth Proxy or a Cloud Run Job), then seed the read-only trial company (`Kaveri Cartons & Packaging (Trial Edition)`):

```bash
# 1. Apply migrations (reads SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER/SQL_USER, SQL_ADMIN_PASSWORD/SQL_PASSWORD)
npm run db:migrate

# 2. Generate a salted scrypt hash for TRIAL_PASSWORD_HASH (interactive hidden prompt)
npm run business:hash-trial-password

# 3. Seed or repair the read-only trial company & sample PDFs (safe to rerun anytime)
npm run business:seed-trial
```

---

## 4. Required Environment Variables

See `.env.example` for the complete list:

- `GEMINI_API_KEY` — Server-side API key for Google's Frontier Models (`@google/genai`).
- `GEMINI_MODEL` — Model alias (defaults to `gemini-4-hydrogen`).
- `GOOGLE_OAUTH_CLIENT_ID` — Google OAuth 2.0 Web Client ID used by `google-auth-library` on the server to verify `Authorization: Bearer <id_token>`.
- `VITE_GOOGLE_CLIENT_ID` — Same Google OAuth 2.0 Web Client ID exposed to the browser GIS sign-in button (public client ID, not a secret).
- `SQL_HOST` — Cloud SQL Unix socket path (`/cloudsql/PROJECT:REGION:INSTANCE`) or PostgreSQL host.
- `SQL_PORT` — Optional TCP port (default `5432`, ignored for Unix sockets).
- `SQL_DB_NAME` — PostgreSQL database name.
- `SQL_USER` / `SQL_PASSWORD` — Least-privilege runtime app database credentials.
- `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` — Admin credentials used only when applying migrations.
- `GCS_BUCKET_NAME` — Private Google Cloud Storage bucket name (must never be public).
- `LEDGERLY_BOOTSTRAP_ADMIN_EMAIL` — Optional initial owner email allowed to bootstrap the first company workspace.
- `TRIAL_USERNAME` — Optional server-only username for the read-only trial company sign-in (`Explore a trial company`). Never expose with a `VITE_` prefix.
- `TRIAL_PASSWORD_HASH` — Optional server-only `scrypt` password hash generated via `npm run business:hash-trial-password`. Store in Secret Manager in production.

---

## 5. Cloud Run Deployment Example

```bash
gcloud run deploy ledgerlikho \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --service-account="${SA_EMAIL}" \
  --add-cloudsql-instances="${PROJECT_ID}:${REGION}:${SQL_INSTANCE}" \
  --set-env-vars="NODE_ENV=production,SQL_HOST=/cloudsql/${PROJECT_ID}:${REGION}:${SQL_INSTANCE},SQL_DB_NAME=ledgerlikho,SQL_USER=ledgerlikho_app,GCS_BUCKET_NAME=${BUCKET_NAME},GOOGLE_OAUTH_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com,VITE_GOOGLE_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com" \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest,SQL_PASSWORD=SQL_PASSWORD:latest"
```
