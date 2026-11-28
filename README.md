# LedgerLikho — Verify Every Supplier Invoice Before Money Leaves Your Bank

**LedgerLikho** helps small and mid-sized Indian businesses review supplier invoices before Friday’s payment batch goes out. It pairs **Gemini multimodal document extraction** (`@google/genai`) with **deterministic integer-paise ledger verification** so AI reads the paperwork while your company books remain the single source of truth.

---

## What LedgerLikho Catches

- **Duplicate payouts under tweaked invoice numbers** — Traces delivery slips, warehouse GRNs, and prior UTR settlements even when a supplier resubmits a bill with slightly different formatting.
- **Unverified supplier bank-account changes** — Masks account numbers to the last 4 digits (`•••• 6621`) and holds payout unless an independently verified callback record approves the new account.
- **Billing for warehouse-rejected stock** — Distinguishes supplier delivery slips and GSTR-2B filings from your own warehouse QA acceptance receipts (GRNs).
- **Cumulative partial-shipment overbilling** — Tracks accepted cartons across multiple partial GRNs minus previously billed quantities in exact integer paise (`₹1 = 100 paise`).
- **Missing paperwork (without guessing fraud)** — Flags `Needs evidence` and tells your team exactly which record is missing before money leaves the bank.

---

## How It Works

1. **Upload Any Supplier Bill** — Drop a PDF, scan, or phone photo. Gemini extracts vendor details, invoice numbers, PO/delivery references, quantities, GST, totals, and remit-to bank instructions into structured JSON with verbatim evidence snippets.
2. **Verify Against Your Books** — Deterministic server-side rules (`server/reconcileEngine.ts`) cross-check the extracted invoice against your approved Supplier Master, Purchase Orders, Warehouse GRNs, verified bank changes, and prior UTR settlements.
3. **Clear Recommendation With Strict Precedence** — Proven holds override missing unrelated paperwork; missing required proof blocks payout; an invoice is marked **Ready** only when every check passes.
4. **Human Approval & Audit Trail** — Reviewers record **Approve hold**, **Approve for payment batch**, or **Override recommendation** (with a mandatory reason). If underlying GRNs or bank records change later, earlier approvals are automatically marked **Superseded**.

---

## Two Ways to Use LedgerLikho

### 1. Interactive Case Study (Public Demo)
Explore **Kaveri Cartons & Packaging, Bengaluru** through Senior Bookkeeper **Asha Rao’s** Friday payment review across five realistic supplier invoices (plus live "what-if" book toggles):

| Invoice | Supplier | Amount | Baseline Outcome |
| :--- | :--- | ---: | :--- |
| `MP-041` | Meera Paper Co. | ₹23,600 | **Hold — already paid** (`GRN-118` already settled via `MP/041` → `UTR-731`) |
| `BST-209` | Bharat Strapping & Tapes | ₹48,380 | **Hold — unverified bank change** (invoice asks for `•••• 6621` vs approved `•••• 8842`) |
| `DIC-312` | Deccan Inks & Coatings | ₹35,400 | **Hold — warehouse rejected** (150 delivered on `DC-312`, 0 accepted on `GRN-312`) |
| `NKP-108` | Nandi Kraft & Partitions | ₹9,440 | **Hold — overbilled by ₹4,720** (20 cartons left available; 40 billed now) |
| `MP-043` | Meera Paper Co. | ₹23,600 | **Ready for approval** (genuine second delivery `GRN-126` on `PO-7001`) |

*(Additional edge cases in the **Test Invoices** tab: `MP-042` missing receipt and `SKP-882` unknown supplier.)*

### 2. Private Business Workspace
For finance teams reviewing real supplier bills:
- **Invite-only Google Sign-In** with strict per-company isolation and server-verified ID tokens.
- **Guided CSV Book Import** for Suppliers, Purchase Orders, Warehouse GRNs, and prior payments with pre-save validation.
- **Private Invoice Storage & Shared Audit Trail** backed by Cloud SQL for PostgreSQL and a private Google Cloud Storage bucket.
- **Optional Read-Only Trial Workspace** for safe stakeholder walkthroughs without exposing production company data.

---

## Google Cloud & AI Stack

| Stage | Google Product | Role in LedgerLikho |
| :--- | :--- | :--- |
| **Build** | Google AI Studio | Early prototype, prompt and schema design |
| **Read** | Gemini API (Gemini 4 Hydrogen) | Invoice PDF or image to structured JSON |
| **Sign in** | Google Identity Services | Invite-only company sign-in, verified on the server |
| **Store** | Cloud SQL for PostgreSQL, Cloud Storage | Company books, audit history, and private invoice files |
| **Protect** | Secret Manager, Cloud IAM | No keys in code; narrowly scoped service account |
| **Ship** | Cloud Build, Artifact Registry, Cloud Run | Container build and hosting in Mumbai (`asia-south1`) |

---

## Local Development

### Prerequisites
- **Node.js 22+** (or **Bun 1.4+**)
- A **Gemini API key** (`GEMINI_API_KEY`)

### Quick Start
```bash
# 1. Install dependencies (Docker/CI uses bun.lock; npm also works with --legacy-peer-deps)
bun install
# or: npm install --legacy-peer-deps

# 2. Configure local environment variables
cp .env.example .env
# Set GEMINI_API_KEY in .env (for local demo mode, no Cloud SQL setup is needed—embedded PGlite is used automatically)

# 3. Start the full-stack dev server on http://localhost:3000
npm run dev
```

### Useful Scripts
| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Express + Vite dev server on `http://localhost:3000` |
| `npm test` | Run reconciliation engine and business workspace automated tests |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`) |
| `npm run build` | Build the production client bundle into `dist/` |
| `npm run db:migrate` | Apply pending SQL migrations in `migrations/` |
| `npm run business:hash-trial-password` | Generate a salted `scrypt$` hash for the optional read-only trial login |
| `npm run business:seed-trial` | Idempotently seed the read-only trial company workspace |

---

## Production Deployment (Google Cloud Run)

LedgerLikho ships as a container via [Dockerfile](./Dockerfile) (`bun install --frozen-lockfile` → `npm run build` → `node server.ts` on `0.0.0.0:$PORT`) in **Mumbai (`asia-south1`)** with Cloud SQL for PostgreSQL, private Cloud Storage, and Secret Manager.

- Full step-by-step infrastructure, IAM, secret, and migration instructions are documented in [docs/CLOUD_RUN_SETUP.md](./docs/CLOUD_RUN_SETUP.md).
- After deploying, verify the live revision with `GET /api/health`.
