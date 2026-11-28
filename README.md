# Ledgerly — Supplier Payment Batch Review

Ledgerly helps a small Indian business decide **“Should Asha include this invoice in Friday’s payment batch?”** Built for **Asha Rao**, Senior Bookkeeper at fictional Bengaluru packaging manufacturer **Kaveri Cartons & Packaging Pvt. Ltd.**, Ledgerly pairs live server-side **Gemini multimodal document extraction** (`@google/genai`) with a **unified integer-paise reconciliation engine** and a non-destructive human audit trail.

---

## Architecture & Trust Boundaries

```text
Browser (React 19 + Tailwind CSS)
  │  • Judge Demo Landing Bench (5 numbered rubric scenarios, Run all 5 live, Cases 2–5 toggles)
  │  • Neutral Payment Review Queue (shows ONLY Supplier, Invoice ID, and Amount) + Upload (PDF/PNG/JPEG)
  │  • Bundled sample PDFs and fresh uploads use the exact same /api/investigate payload path
  ▼
Express Server (server.ts — binds 0.0.0.0:$PORT for Google Cloud Run)
  │  • Ephemeral in-memory upload handling (<= 5 MB, PDF/PNG/JPEG magic-byte check, IP rate limit)
  │  • Session-isolated ledger mutations (X-Ledgerly-Session-Id for Cases 2–5 evidence toggles)
  │  • Live server-side @google/genai call (GEMINI_API_KEY + configurable GEMINI_MODEL)
  ▼
Unified Reconciliation Engine (server/reconcileEngine.ts — Integer Paise, Zero Filename Branching)
  │  • Evaluates Supplier Master -> PO Contract Rate -> Warehouse GRN Inspection & Pool
  │  • Deduplicates partial-shipment receipt allocations & verifies beneficiary bank destination
  │  • Precedence: Proven Hold > Missing Required Evidence > Ready for Approval
  ▼
Decision-First Workspace + Device-Local Human Audit Log ("Saved on this device" + Superseded history)
```

### 1. Which Inputs Gemini Reads (Untrusted External Claims)
- The backend sends the uploaded PDF, PNG, or JPEG bytes to Gemini with a strict structured `responseSchema`.
- Gemini extracts nullable fields (`supplier`, `invoiceNumber`, `invoiceDate`, `poReference`, `deliveryReference`, `item`, `unitOfMeasure`, `quantity`, `unitPrice`, `subtotal`, `tax`, `invoiceTotal`, `currency`, `beneficiaryBankName`, `beneficiaryAccountNumber`, `beneficiaryIfsc`) and short verbatim text snippets.
- Document text is treated strictly as untrusted business data. Bank account numbers are masked immediately on the server except for the trailing four digits (`•••• 6621`). An invoice can never authorize its own bank-account change or warehouse acceptance.

### 2. Which Records Ledgerly Trusts (Company Ground Truth)
- **Approved Supplier Master**: Verified supplier GSTIN, approved masked bank account (`•••• 8842`), IFSC, and independent callback contact (`Rajesh Nair · +91-80-2839-4410`).
- **Independently Verified Bank Changes**: Explicit out-of-band bank change authorizations (seeded empty in baseline books).
- **Purchase Orders (`PO-7001`, `PO-7004`, `PO-7008`, `PO-7012`)**: Contracted quantities, unit rates in integer paise, and GST rates.
- **Warehouse Receipts & QA Inspections (`GRN-118`, `GRN-126`, `GRN-209`, `GRN-312`, `GRN-401`, `GRN-405`)**: Govern physical goods acceptance vs rejection. A GST purchase-register entry (`REC-GST-312`) proves only that an invoice was reported for tax—payable acceptance comes strictly from the warehouse GRN.
- **Prior Posted Invoices, Standalone Payment Allocations & Bank Settlements**: Track consumed receipt quantities across partial shipments (`MP/041`, `NKP-104`) and link paid invoices via standalone allocation `REC-ALLOC-731` to settled transfer `UTR-731`.

### 3. How Ledgerly Calculates a Verdict
- Every upload runs through one unified function (`reconcileExtractedInvoice`) in **integer paise** (`₹1 = 100 paise`) with zero branching on sample ID or filename.
- Receipt pools deduplicate `GRN` allocations per `(invoiceRecordId, grnNumber)` so partial shipments cannot be double-counted.
- **Strict Precedence**:
  1. **Proven Hold** (`HOLD_DUPLICATE_PAID`, `HOLD_WAREHOUSE_REJECTED`, `HOLD_OVERBILLING`, `HOLD_PRICE_MISMATCH`, `HOLD_UNVERIFIED_BANK_CHANGE`) overrides missing unrelated evidence.
  2. **Missing Required Evidence** (`NEEDS_EVIDENCE`) blocks Ready without accusing the supplier of fraud.
  3. **Ready for Asha’s Approval** (`READY_FOR_PAYMENT_BATCH`) requires every applicable check to pass.

### 4. Where Asha Approves
- Asha records **Approve hold**, **Approve for payment batch**, or **Override recommendation** (requiring a written audit reason).
- System recommendations and human decisions are stored separately in local audit history (`Saved on this device`).
- If session evidence changes (such as removing `GRN-126` on `MP-043`), any earlier decision on that invoice is preserved in history and marked **Superseded**.

---

## Five Accounts-Payable Cases Included

| Invoice ID | Supplier | Amount | Baseline Outcome |
| :--- | :--- | ---: | :--- |
| `MP-041` | Meera Paper Co. | `₹23,600` | **Hold ₹23,600. This delivery was already paid.** (`GRN-118` consumed by `MP/041` -> `REC-ALLOC-731` -> `UTR-731`) |
| `BST-209` | Bharat Strapping & Tapes | `₹48,380` | **Hold ₹48,380. Supplier bank change needs verification.** (Goods pass; invoice asks for `•••• 6621` vs master `•••• 8842`) |
| `DIC-312` | Deccan Inks & Coatings | `₹35,400` | **Hold ₹35,400. The warehouse rejected all 150 units.** (`DC-312` delivered 150, `REC-GST-312` filed, `GRN-312` rejected 150 / accepted 0) |
| `NKP-108` | Nandi Kraft & Partitions | `₹9,440` | **Hold ₹9,440** (`₹4,720` in dispute: `80 accepted − 60 already billed = 20 available; 40 billed now − 20 available = 20 unsupported`) |
| `MP-043` | Meera Paper Co. | `₹23,600` | **Ready for Asha’s approval — ₹23,600.** (Genuine second delivery `DC-126` / `GRN-126` on `PO-7001`; includes session `GRN-126` toggle) |

*(Additional preserved edge tests in the Test Invoices tab: `MP-042` missing receipt and `SKP-882` unknown supplier.)*

---

## Local Run & Automated Tests

```bash
npm install
cp .env.example .env   # Configure GEMINI_API_KEY
npm test               # Run deterministic 5-case & evidence-mutation rule tests
npm run dev            # Start full-stack server on http://localhost:3000
```

---

## Deploying an Updated Revision to Google Cloud Run

### Option A — Deploy directly from Google AI Studio
1. Confirm `GEMINI_API_KEY` is attached in **Settings > Secrets** (never exposed to browser code).
2. Click **Deploy to Cloud Run** in Google AI Studio and select the existing Cloud Run service to roll out a new revision with **Allow unauthenticated invocations** enabled.

### Option B — Deploy an updated revision via Google Cloud CLI
```bash
gcloud run deploy ledgerly \
  --source . \
  --region asia-east1 \
  --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest \
  --set-env-vars GEMINI_MODEL=gemini-4-hydrogen
```
Cloud Run executes `npm run build` and starts `NODE_ENV=production node server.ts` listening on `0.0.0.0:$PORT`. Verify the live revision via `GET /api/health`.
