import crypto from 'crypto';
import type { BusinessCompanySummary } from '../../src/shared/businessTypes.ts';
import type { ExtractedInvoiceData, HumanDecisionAction } from '../../src/shared/types.ts';
import { SYNTHETIC_COMPANY_BOOKS } from '../ledgerData.ts';
import { reconcileExtractedInvoice } from '../reconcileEngine.ts';
import { getSampleInvoicePdf } from '../samplePdfGenerator.ts';
import type { BusinessDatabase } from './db.ts';
import type { PrivateObjectStore } from './objectStorage.ts';
import { buildCompanyBooksSnapshot } from './repository.ts';

export const TRIAL_COMPANY_ID = 'CMP-TRIAL-KAVERI';
export const TRIAL_COMPANY_SLUG = 'kaveri-cartons-trial';
export const TRIAL_COMPANY_NAME = 'Kaveri Cartons & Packaging (Trial Edition)';
export const TRIAL_COMPANY_LOCATION = 'Peenya Industrial Area, Bengaluru';

const TRIAL_ASHA_USER_ID = 'USR-TRIAL-ASHA';
const TRIAL_RAJESH_USER_ID = 'USR-TRIAL-RAJESH';

interface SeedInvoiceSpec {
  id: string;
  investigationId: string;
  sampleId: string;
  uploadedAtIso: string;
  uploadedByUserId: string;
  extracted: ExtractedInvoiceData;
  seededDecision?: {
    id: string;
    action: HumanDecisionAction;
    actionLabel: string;
    reason: string | null;
    decidedByUserId: string;
    decidedByEmail: string;
    decidedByName: string;
    decidedAtIso: string;
  };
}

const TRIAL_INVOICE_SPECS: SeedInvoiceSpec[] = [
  // Opening screen lead pair: two ₹23,600 invoices from Meera Paper Co.
  // 1. MP-041 (Held: delivery DC-118 / GRN-118 already paid via MP/041 -> ALLOC-731 -> UTR-731)
  {
    id: 'INV-TRIAL-MP041',
    investigationId: 'INVG-TRIAL-MP041-V1',
    sampleId: 'mp-041',
    uploadedAtIso: '2026-11-26T10:30:00.000Z',
    uploadedByUserId: TRIAL_ASHA_USER_ID,
    extracted: {
      supplier: 'Meera Paper Co.',
      invoiceNumber: 'MP-041',
      invoiceDate: '2026-11-24',
      poReference: 'PO-7001',
      deliveryReference: 'DC-118',
      item: 'Corrugated Kraft Shipping Cartons (3-Ply)',
      unitOfMeasure: 'cartons',
      quantity: 100,
      unitPrice: 200,
      subtotal: 20000,
      tax: 3600,
      invoiceTotal: 23600,
      currency: 'INR',
      beneficiaryBankName: 'Canara Bank',
      beneficiaryAccountNumber: '04122010008841',
      beneficiaryIfsc: 'CNRB0001420',
      evidenceSnippets: [
        { field: 'supplier', verbatimText: 'MEERA PAPER CO.' },
        { field: 'invoiceNumber', verbatimText: 'Invoice Number: MP-041' },
        { field: 'poReference', verbatimText: 'Purchase Order Ref: PO-7001' },
        { field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-118' },
        { field: 'invoiceTotal', verbatimText: 'INVOICE TOTAL: INR 23,600.00' },
        {
          field: 'beneficiaryBank',
          verbatimText: 'Bank: Canara Bank | Account No: 04122010008841 | IFSC: CNRB0001420',
        },
      ],
    },
    seededDecision: {
      id: 'DEC-TRIAL-MP041-HOLD',
      action: 'APPROVED_HOLD',
      actionLabel: 'Approved hold',
      reason: 'Confirmed GRN-118 was already settled under MP/041 via NEFT UTR-731. Holding duplicate submission.',
      decidedByUserId: TRIAL_ASHA_USER_ID,
      decidedByEmail: 'asha.rao@kaveri-trial.example',
      decidedByName: 'Asha Rao',
      decidedAtIso: '2026-11-26T10:42:00.000Z',
    },
  },
  // 2. MP-043 (Ready: distinct second delivery DC-126 / GRN-126 accepted for remaining 100 cartons)
  {
    id: 'INV-TRIAL-MP043',
    investigationId: 'INVG-TRIAL-MP043-V1',
    sampleId: 'mp-043',
    uploadedAtIso: '2026-11-26T10:25:00.000Z',
    uploadedByUserId: TRIAL_ASHA_USER_ID,
    extracted: {
      supplier: 'Meera Paper Co.',
      invoiceNumber: 'MP-043',
      invoiceDate: '2026-11-25',
      poReference: 'PO-7001',
      deliveryReference: 'DC-126',
      item: 'Corrugated Kraft Shipping Cartons (3-Ply)',
      unitOfMeasure: 'cartons',
      quantity: 100,
      unitPrice: 200,
      subtotal: 20000,
      tax: 3600,
      invoiceTotal: 23600,
      currency: 'INR',
      beneficiaryBankName: 'Canara Bank',
      beneficiaryAccountNumber: '04122010008841',
      beneficiaryIfsc: 'CNRB0001420',
      evidenceSnippets: [
        { field: 'supplier', verbatimText: 'MEERA PAPER CO.' },
        { field: 'invoiceNumber', verbatimText: 'Invoice Number: MP-043' },
        { field: 'poReference', verbatimText: 'Purchase Order Ref: PO-7001' },
        { field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-126' },
        { field: 'invoiceTotal', verbatimText: 'INVOICE TOTAL: INR 23,600.00' },
        {
          field: 'beneficiaryBank',
          verbatimText: 'Bank: Canara Bank | Account No: 04122010008841 | IFSC: CNRB0001420',
        },
      ],
    },
    seededDecision: {
      id: 'DEC-TRIAL-MP043-BATCH',
      action: 'APPROVED_FOR_BATCH',
      actionLabel: 'Approved for payment batch',
      reason: 'Second 100-carton lot verified on GRN-126 with approved Canara Bank account ending 8841.',
      decidedByUserId: TRIAL_ASHA_USER_ID,
      decidedByEmail: 'asha.rao@kaveri-trial.example',
      decidedByName: 'Asha Rao',
      decidedAtIso: '2026-11-26T10:48:00.000Z',
    },
  },
  // 3. BST-209 (Held: unverified bank account change ending 6621 vs master 8842 — includes saved Override with reason)
  {
    id: 'INV-TRIAL-BST209',
    investigationId: 'INVG-TRIAL-BST209-V1',
    sampleId: 'bst-209',
    uploadedAtIso: '2026-11-26T09:50:00.000Z',
    uploadedByUserId: TRIAL_ASHA_USER_ID,
    extracted: {
      supplier: 'Bharat Strapping & Tapes',
      invoiceNumber: 'BST-209',
      invoiceDate: '2026-11-24',
      poReference: 'PO-7004',
      deliveryReference: 'DC-209',
      item: 'Heavy-Duty PET Packaging Strap Rolls',
      unitOfMeasure: 'rolls',
      quantity: 205,
      unitPrice: 200,
      subtotal: 41000,
      tax: 7380,
      invoiceTotal: 48380,
      currency: 'INR',
      beneficiaryBankName: 'Axis Bank',
      beneficiaryAccountNumber: '92402004916621',
      beneficiaryIfsc: 'UTIB0000194',
      evidenceSnippets: [
        { field: 'supplier', verbatimText: 'BHARAT STRAPPING & TAPES PVT. LTD.' },
        { field: 'invoiceNumber', verbatimText: 'Invoice Number: BST-209' },
        { field: 'poReference', verbatimText: 'Purchase Order Ref: PO-7004' },
        { field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-209' },
        { field: 'invoiceTotal', verbatimText: 'INVOICE TOTAL: INR 48,380.00' },
        {
          field: 'beneficiaryBank',
          verbatimText: 'Bank: Axis Bank | Account No: 92402004916621 | IFSC: UTIB0000194',
        },
      ],
    },
    seededDecision: {
      id: 'DEC-TRIAL-BST209-OVERRIDE',
      action: 'OVERRIDDEN',
      actionLabel: 'Overridden by reviewer',
      reason:
        'Treasury Controller verified Axis Bank account ending 6621 via outbound callback to +91-80-2839-4410 and signed cancelled cheque; master update queued for Monday.',
      decidedByUserId: TRIAL_RAJESH_USER_ID,
      decidedByEmail: 'rajesh.nair@kaveri-trial.example',
      decidedByName: 'Rajesh Nair',
      decidedAtIso: '2026-11-26T10:15:00.000Z',
    },
  },
  // 4. DIC-312 (Held: all 150 units rejected at receiving dock on GRN-312 despite GSTR-2B entry)
  {
    id: 'INV-TRIAL-DIC312',
    investigationId: 'INVG-TRIAL-DIC312-V1',
    sampleId: 'dic-312',
    uploadedAtIso: '2026-11-26T09:20:00.000Z',
    uploadedByUserId: TRIAL_ASHA_USER_ID,
    extracted: {
      supplier: 'Deccan Inks & Coatings',
      invoiceNumber: 'DIC-312',
      invoiceDate: '2026-11-21',
      poReference: 'PO-7008',
      deliveryReference: 'DC-312',
      item: 'Water-Based Flexo Printing Ink (5kg Drums)',
      unitOfMeasure: 'units',
      quantity: 150,
      unitPrice: 200,
      subtotal: 30000,
      tax: 5400,
      invoiceTotal: 35400,
      currency: 'INR',
      beneficiaryBankName: 'State Bank of India',
      beneficiaryAccountNumber: '30981140003310',
      beneficiaryIfsc: 'SBIN0004182',
      evidenceSnippets: [
        { field: 'supplier', verbatimText: 'DECCAN INKS & COATINGS LLP' },
        { field: 'invoiceNumber', verbatimText: 'Invoice Number: DIC-312' },
        { field: 'poReference', verbatimText: 'Purchase Order Ref: PO-7008' },
        { field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-312' },
        { field: 'invoiceTotal', verbatimText: 'INVOICE TOTAL: INR 35,400.00' },
      ],
    },
  },
  // 5. MP-042 (Needs evidence: Delivery Slip DC-119 has no warehouse acceptance GRN on file)
  {
    id: 'INV-TRIAL-MP042',
    investigationId: 'INVG-TRIAL-MP042-V1',
    sampleId: 'mp-042',
    uploadedAtIso: '2026-11-26T08:45:00.000Z',
    uploadedByUserId: TRIAL_ASHA_USER_ID,
    extracted: {
      supplier: 'Meera Paper Co.',
      invoiceNumber: 'MP-042',
      invoiceDate: '2026-11-26',
      poReference: 'PO-7001',
      deliveryReference: 'DC-119',
      item: 'Corrugated Kraft Shipping Cartons (3-Ply)',
      unitOfMeasure: 'cartons',
      quantity: 100,
      unitPrice: 200,
      subtotal: 20000,
      tax: 3600,
      invoiceTotal: 23600,
      currency: 'INR',
      beneficiaryBankName: 'Canara Bank',
      beneficiaryAccountNumber: '04122010008841',
      beneficiaryIfsc: 'CNRB0001420',
      evidenceSnippets: [
        { field: 'supplier', verbatimText: 'MEERA PAPER CO.' },
        { field: 'invoiceNumber', verbatimText: 'Invoice Number: MP-042' },
        { field: 'poReference', verbatimText: 'Purchase Order Ref: PO-7001' },
        { field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-119' },
        { field: 'invoiceTotal', verbatimText: 'INVOICE TOTAL: INR 23,600.00' },
      ],
    },
  },
];

export interface TrialSeedSummary {
  companyId: string;
  companyName: string;
  insertedSuppliers: number;
  insertedPurchaseOrders: number;
  insertedReceipts: number;
  insertedSupportingRecords: number;
  insertedInvoices: number;
  restoredPdfObjects: number;
  insertedDecisions: number;
}

/**
 * Repeatable, strictly idempotent seeder for the dedicated Trial Company workspace.
 * - Uses fixed deterministic IDs + ON CONFLICT DO NOTHING so reruns never create duplicates.
 * - Fills in any missing trial DB rows or missing sample PDF objects in the private object store.
 * - Strictly scoped to TRIAL_COMPANY_ID (is_trial = TRUE) and NEVER modifies any real company's data.
 */
export async function seedTrialCompany(params: {
  db: BusinessDatabase;
  objectStore: PrivateObjectStore;
}): Promise<TrialSeedSummary> {
  const { db, objectStore } = params;

  const summary: TrialSeedSummary = {
    companyId: TRIAL_COMPANY_ID,
    companyName: TRIAL_COMPANY_NAME,
    insertedSuppliers: 0,
    insertedPurchaseOrders: 0,
    insertedReceipts: 0,
    insertedSupportingRecords: 0,
    insertedInvoices: 0,
    restoredPdfObjects: 0,
    insertedDecisions: 0,
  };

  // 1. Seed trial company, synthetic team members, and books strictly scoped to TRIAL_COMPANY_ID
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO business_companies (id, name, location, slug, is_trial)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [TRIAL_COMPANY_ID, TRIAL_COMPANY_NAME, TRIAL_COMPANY_LOCATION, TRIAL_COMPANY_SLUG]
    );

    const syntheticUsers = [
      {
        id: TRIAL_ASHA_USER_ID,
        googleSub: 'trial-synthetic-asha',
        email: 'asha.rao@kaveri-trial.example',
        displayName: 'Asha Rao',
        role: 'OWNER' as const,
        membershipId: 'MEM-TRIAL-ASHA',
      },
      {
        id: TRIAL_RAJESH_USER_ID,
        googleSub: 'trial-synthetic-rajesh',
        email: 'rajesh.nair@kaveri-trial.example',
        displayName: 'Rajesh Nair',
        role: 'ADMIN' as const,
        membershipId: 'MEM-TRIAL-RAJESH',
      },
    ];

    for (const u of syntheticUsers) {
      await tx.query(
        `INSERT INTO business_users (id, google_sub, email, display_name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [u.id, u.googleSub, u.email, u.displayName]
      );
      await tx.query(
        `INSERT INTO company_memberships (id, company_id, user_id, role, invited_by_user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, user_id) DO NOTHING`,
        [u.membershipId, TRIAL_COMPANY_ID, u.id, u.role, TRIAL_ASHA_USER_ID]
      );
    }

    for (const s of SYNTHETIC_COMPANY_BOOKS.suppliers) {
      const res = await tx.query(
        `INSERT INTO business_suppliers
          (id, company_id, supplier_code, supplier_name, legal_name, gstin, city, payment_terms,
           approved_bank_name, approved_account_last4, approved_ifsc,
           verified_contact_name, verified_contact_phone, verified_contact_email)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         ON CONFLICT (company_id, supplier_code) DO NOTHING`,
        [
          `BSUP-TRIAL-${s.recordId}`,
          TRIAL_COMPANY_ID,
          s.recordId,
          s.supplierName,
          s.legalName,
          s.gstin,
          s.city,
          s.paymentTerms,
          s.approvedBankName,
          s.approvedAccountLast4,
          s.approvedIfsc,
          s.verifiedContactName,
          s.verifiedContactPhone,
          s.verifiedContactEmail,
        ]
      );
      summary.insertedSuppliers += res.rowCount;
    }

    for (const po of SYNTHETIC_COMPANY_BOOKS.purchaseOrders) {
      const res = await tx.query(
        `INSERT INTO business_purchase_orders
          (id, company_id, po_number, po_date, supplier_code, supplier_name,
           item_description, unit_label, ordered_quantity, unit_rate_paise,
           subtotal_before_tax_paise, gst_rate_percent, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (company_id, po_number) DO NOTHING`,
        [
          `BPO-TRIAL-${po.poNumber}`,
          TRIAL_COMPANY_ID,
          po.poNumber,
          po.poDate,
          po.supplierId,
          po.supplierName,
          po.itemDescription,
          po.unitLabel,
          po.orderedQuantityCartons,
          po.unitRatePaise,
          po.subtotalBeforeTaxPaise,
          po.gstRatePercent,
          po.status,
        ]
      );
      summary.insertedPurchaseOrders += res.rowCount;
    }

    for (const r of SYNTHETIC_COMPANY_BOOKS.warehouseReceipts) {
      const res = await tx.query(
        `INSERT INTO business_warehouse_receipts
          (id, company_id, grn_number, receipt_date, po_reference, delivery_slip_reference,
           supplier_code, supplier_name, item_description, unit_label,
           delivered_quantity, accepted_quantity, rejected_quantity,
           inspection_status, inspection_note, inspected_by, warehouse_location)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT (company_id, grn_number) DO NOTHING`,
        [
          `BGRN-TRIAL-${r.grnNumber}`,
          TRIAL_COMPANY_ID,
          r.grnNumber,
          r.receiptDate,
          r.poReference,
          r.deliverySlipReference,
          r.supplierId,
          r.supplierName,
          r.itemDescription,
          r.unitLabel,
          r.deliveredQuantityCartons,
          r.acceptedQuantityCartons,
          r.rejectedQuantityCartons,
          r.inspectionStatus,
          r.inspectionNote ?? null,
          r.inspectedBy,
          r.warehouseLocation,
        ]
      );
      summary.insertedReceipts += res.rowCount;
    }

    const supportingRecords: Array<{ recordType: string; recordId: string; payload: unknown }> = [
      ...SYNTHETIC_COMPANY_BOOKS.deliverySlips.map((rec) => ({
        recordType: 'DELIVERY_SLIP',
        recordId: rec.recordId,
        payload: rec,
      })),
      ...SYNTHETIC_COMPANY_BOOKS.gstPurchaseRegister.map((rec) => ({
        recordType: 'GST_PURCHASE_REGISTER',
        recordId: rec.recordId,
        payload: rec,
      })),
      ...SYNTHETIC_COMPANY_BOOKS.priorInvoices.map((rec) => ({
        recordType: 'PRIOR_INVOICE',
        recordId: rec.recordId,
        payload: rec,
      })),
      ...SYNTHETIC_COMPANY_BOOKS.paymentAllocations.map((rec) => ({
        recordType: 'PAYMENT_ALLOCATION',
        recordId: rec.recordId,
        payload: rec,
      })),
      ...SYNTHETIC_COMPANY_BOOKS.bankSettlements.map((rec) => ({
        recordType: 'BANK_SETTLEMENT',
        recordId: rec.recordId,
        payload: rec,
      })),
    ];

    for (const rec of supportingRecords) {
      const res = await tx.query(
        `INSERT INTO business_supporting_records
          (id, company_id, record_type, record_id, payload_json)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (company_id, record_type, record_id) DO NOTHING`,
        [
          `BSUPREC-TRIAL-${rec.recordType}-${rec.recordId}`,
          TRIAL_COMPANY_ID,
          rec.recordType,
          rec.recordId,
          JSON.stringify(rec.payload),
        ]
      );
      summary.insertedSupportingRecords += res.rowCount;
    }
  });

  // 2. Build live PostgreSQL books snapshot for the trial company and seed sample PDFs + reconciled invoices
  const trialCompanySummary: BusinessCompanySummary = {
    id: TRIAL_COMPANY_ID,
    name: TRIAL_COMPANY_NAME,
    location: TRIAL_COMPANY_LOCATION,
    slug: TRIAL_COMPANY_SLUG,
    role: 'trial_viewer',
    isTrial: true,
  };
  const books = await buildCompanyBooksSnapshot(db, trialCompanySummary, 'Asha Rao');

  for (const spec of TRIAL_INVOICE_SPECS) {
    const samplePdf = await getSampleInvoicePdf(spec.sampleId);
    if (!samplePdf) {
      throw new Error(`Missing sample PDF template for trial seed: ${spec.sampleId}`);
    }
    const pdfBuffer = Buffer.from(samplePdf.bytes);
    const sha256Digest = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

    // Check if the DB row already exists so we can verify/restore its PDF object if missing
    const existingRow = await db.query<{ object_bucket: string; object_path: string }>(
      `SELECT object_bucket, object_path
       FROM business_invoices
       WHERE id = $1 AND company_id = $2`,
      [spec.id, TRIAL_COMPANY_ID]
    );

    let storedRef = {
      bucket: objectStore.bucketName,
      objectPath: `companies/${TRIAL_COMPANY_ID}/invoices/${spec.id}/${samplePdf.fileName}`,
    };

    if (existingRow.rows.length > 0) {
      storedRef = {
        bucket: existingRow.rows[0].object_bucket,
        objectPath: existingRow.rows[0].object_path,
      };
    }

    const pdfExists = await objectStore.hasPrivateObject(storedRef);
    if (!pdfExists) {
      storedRef = await objectStore.putPrivateObject({
        companyId: TRIAL_COMPANY_ID,
        invoiceId: spec.id,
        safeFileName: samplePdf.fileName,
        mimeType: 'application/pdf',
        buffer: pdfBuffer,
      });
      summary.restoredPdfObjects += 1;
      // If bucket changed (e.g. local -> GCS) on an existing row, keep the object ref aligned
      if (existingRow.rows.length > 0) {
        await db.query(
          `UPDATE business_invoices
           SET object_bucket = $1, object_path = $2
           WHERE id = $3 AND company_id = $4`,
          [storedRef.bucket, storedRef.objectPath, spec.id, TRIAL_COMPANY_ID]
        );
      }
    }

    const investigation = reconcileExtractedInvoice({
      extracted: spec.extracted,
      books,
      sourceFileName: samplePdf.fileName,
      sourceMimeType: 'application/pdf',
      modelUsed: 'gemini-4-hydrogen',
      geminiLatencyMs: 0,
      totalLatencyMs: 0,
    });

    await db.transaction(async (tx) => {
      const invInsert = await tx.query(
        `INSERT INTO business_invoices
          (id, company_id, object_bucket, object_path, original_file_name, mime_type, byte_size,
           sha256_digest, uploaded_by_user_id, uploaded_at, processing_status, extraction_attempts,
           model_used, gemini_latency_ms, extracted_json, evidence_snippets_json,
           latest_investigation_version, latest_evidence_fingerprint, latest_investigation_json, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'application/pdf', $6, $7, $8, $9, 'COMPLETED', 1,
                 'gemini-4-hydrogen', 0, $10::jsonb, $11::jsonb, 1, $12, $13::jsonb, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          spec.id,
          TRIAL_COMPANY_ID,
          storedRef.bucket,
          storedRef.objectPath,
          samplePdf.fileName,
          pdfBuffer.byteLength,
          sha256Digest,
          spec.uploadedByUserId,
          spec.uploadedAtIso,
          JSON.stringify(spec.extracted),
          JSON.stringify(spec.extracted.evidenceSnippets ?? []),
          investigation.evidenceFingerprint,
          JSON.stringify(investigation),
        ]
      );
      summary.insertedInvoices += invInsert.rowCount;

      await tx.query(
        `INSERT INTO business_invoice_investigations
          (id, invoice_id, company_id, version, evidence_fingerprint, status, outcome_label, headline, investigation_json, created_at)
         VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8::jsonb, $9)
         ON CONFLICT (invoice_id, version) DO NOTHING`,
        [
          spec.investigationId,
          spec.id,
          TRIAL_COMPANY_ID,
          investigation.evidenceFingerprint,
          investigation.status,
          investigation.outcomeLabel,
          investigation.headline,
          JSON.stringify(investigation),
          spec.uploadedAtIso,
        ]
      );

      if (spec.seededDecision) {
        const decInsert = await tx.query(
          `INSERT INTO business_approval_decisions
            (id, company_id, invoice_id, investigation_version, evidence_fingerprint,
             system_status, system_outcome_label, system_headline,
             action, action_label, reason,
             decided_by_user_id, decided_by_email, decided_by_name, decided_at)
           VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (id) DO NOTHING`,
          [
            spec.seededDecision.id,
            TRIAL_COMPANY_ID,
            spec.id,
            investigation.evidenceFingerprint,
            investigation.status,
            investigation.outcomeLabel,
            investigation.headline,
            spec.seededDecision.action,
            spec.seededDecision.actionLabel,
            spec.seededDecision.reason,
            spec.seededDecision.decidedByUserId,
            spec.seededDecision.decidedByEmail,
            spec.seededDecision.decidedByName,
            spec.seededDecision.decidedAtIso,
          ]
        );
        summary.insertedDecisions += decInsert.rowCount;
      }
    });
  }

  return summary;
}
