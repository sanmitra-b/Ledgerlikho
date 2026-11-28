import crypto from 'crypto';
import type {
  BusinessApprovalDecisionRecord,
  BusinessCompanySummary,
  BusinessInvitationRecord,
  BusinessInvoiceProcessingStatus,
  BusinessInvoiceRecord,
  BusinessMemberRecord,
  BusinessUserProfile,
  CompanyRole,
  CsvImportCommitResult,
} from '../../src/shared/businessTypes.ts';
import type {
  BankSettlementRecord,
  CompanyBooksSnapshot,
  DeliverySlipRecord,
  EvidenceSnippet,
  ExtractedInvoiceData,
  GstPurchaseRegisterRecord,
  HumanDecisionAction,
  InvestigationResult,
  PaymentAllocationRecord,
  PriorInvoiceRecord,
  RecommendationStatus,
  VerifiedBankChangeRecord,
} from '../../src/shared/types.ts';
import { reconcileExtractedInvoice } from '../reconcileEngine.ts';
import type { VerifiedGoogleIdentity } from './auth.ts';
import type { ParsedCsvValidationBundle } from './csvImport.ts';
import type { BusinessDatabase, SqlExecutor } from './db.ts';
import type { PrivateObjectStore } from './objectStorage.ts';

export type InvoiceExtractorFn = (params: {
  fileBuffer: Buffer;
  mimeType: string;
}) => Promise<{
  extracted: ExtractedInvoiceData;
  modelUsed: string;
  geminiLatencyMs: number;
}>;

export class BusinessDomainError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'BusinessDomainError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'company'}-${suffix}`;
}

function parseJsonValue<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function decisionActionLabel(action: HumanDecisionAction): string {
  if (action === 'APPROVED_HOLD') return 'Approved hold';
  if (action === 'APPROVED_FOR_BATCH') return 'Approved for payment batch';
  return 'Overridden by reviewer';
}

export async function upsertGoogleUserAndResolveCompanies(
  db: BusinessDatabase,
  identity: VerifiedGoogleIdentity
): Promise<{ user: BusinessUserProfile; companies: BusinessCompanySummary[] }> {
  return db.transaction(async (tx) => {
    const email = identity.email.trim().toLowerCase();
    const existingBySub = await tx.query<{
      id: string;
      email: string;
      display_name: string;
    }>('SELECT id, email, display_name FROM business_users WHERE google_sub = $1 FOR UPDATE', [
      identity.googleSub,
    ]);

    let user: BusinessUserProfile;
    if (existingBySub.rows.length > 0) {
      const row = existingBySub.rows[0];
      await tx.query(
        'UPDATE business_users SET email = $1, display_name = $2, updated_at = NOW() WHERE id = $3',
        [email, identity.displayName, row.id]
      );
      user = { id: row.id, email, displayName: identity.displayName };
    } else {
      const existingByEmail = await tx.query<{ id: string }>(
        'SELECT id FROM business_users WHERE email = $1',
        [email]
      );
      if (existingByEmail.rows.length > 0) {
        const id = existingByEmail.rows[0].id;
        await tx.query(
          'UPDATE business_users SET google_sub = $1, display_name = $2, updated_at = NOW() WHERE id = $3',
          [identity.googleSub, identity.displayName, id]
        );
        user = { id, email, displayName: identity.displayName };
      } else {
        const id = makeId('USR');
        await tx.query(
          'INSERT INTO business_users (id, google_sub, email, display_name) VALUES ($1, $2, $3, $4)',
          [id, identity.googleSub, email, identity.displayName]
        );
        user = { id, email, displayName: identity.displayName };
      }
    }

    // Activate any pending invitations matching the verified Google email
    const pendingInvites = await tx.query<{
      id: string;
      company_id: string;
      role: 'ADMIN' | 'REVIEWER';
      invited_by_user_id: string | null;
    }>(
      'SELECT id, company_id, role, invited_by_user_id FROM company_invitations WHERE email = $1 AND accepted_at IS NULL',
      [email]
    );

    for (const invite of pendingInvites.rows) {
      await tx.query(
        `INSERT INTO company_memberships (id, company_id, user_id, role, invited_by_user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, user_id) DO NOTHING`,
        [makeId('MEM'), invite.company_id, user.id, invite.role, invite.invited_by_user_id]
      );
      await tx.query('UPDATE company_invitations SET accepted_at = NOW() WHERE id = $1', [
        invite.id,
      ]);
    }

    const memberships = await tx.query<{
      id: string;
      name: string;
      location: string;
      slug: string;
      role: CompanyRole;
      is_trial: boolean;
    }>(
      `SELECT c.id, c.name, c.location, c.slug, m.role, c.is_trial
       FROM company_memberships m
       INNER JOIN business_companies c ON c.id = m.company_id
       WHERE m.user_id = $1 AND c.is_trial = FALSE
       ORDER BY c.created_at ASC`,
      [user.id]
    );

    return {
      user,
      companies: memberships.rows.map((r) => ({
        id: r.id,
        name: r.name,
        location: r.location,
        slug: r.slug,
        role: r.role,
        isTrial: Boolean(r.is_trial),
      })),
    };
  });
}

export async function deleteBusinessAccount(db: BusinessDatabase, user: BusinessUserProfile) {
  await db.transaction(async (tx) => {
    const deleted = await tx.query('DELETE FROM business_users WHERE id = $1 RETURNING id', [user.id]);
    if (deleted.rows.length) {
      await tx.query('DELETE FROM company_invitations WHERE email = $1', [user.email]);
    }
  });
}

export function canUserBootstrapCompany(email: string, existingCompaniesCount: number): boolean {
  const configuredBootstrapEmail = process.env.LEDGERLY_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (configuredBootstrapEmail) {
    return email.trim().toLowerCase() === configuredBootstrapEmail;
  }
  return existingCompaniesCount === 0;
}

export async function createCompanyForUser(
  db: BusinessDatabase,
  user: BusinessUserProfile,
  params: { name: string; location?: string }
): Promise<BusinessCompanySummary> {
  const name = params.name.trim().slice(0, 120);
  const location = (params.location ?? '').trim().slice(0, 120);
  if (name.length < 2) {
    throw new BusinessDomainError('Company name must be at least 2 characters.', 400, 'INVALID_COMPANY');
  }

  return db.transaction(async (tx) => {
    const existing = await tx.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM company_memberships WHERE user_id = $1',
      [user.id]
    );
    const count = Number.parseInt(existing.rows[0]?.count ?? '0', 10);
    if (!canUserBootstrapCompany(user.email, count)) {
      throw new BusinessDomainError(
        'Only an invited teammate or configured bootstrap administrator can create a company workspace.',
        403,
        'BOOTSTRAP_NOT_ALLOWED'
      );
    }

    const companyId = makeId('CMP');
    const slug = makeSlug(name);
    await tx.query(
      'INSERT INTO business_companies (id, name, location, slug) VALUES ($1, $2, $3, $4)',
      [companyId, name, location, slug]
    );
    await tx.query(
      'INSERT INTO company_memberships (id, company_id, user_id, role, invited_by_user_id) VALUES ($1, $2, $3, $4, $5)',
      [makeId('MEM'), companyId, user.id, 'OWNER', user.id]
    );

    return {
      id: companyId,
      name,
      location,
      slug,
      role: 'OWNER',
    };
  });
}

export async function inviteTeammateToCompany(
  db: BusinessDatabase,
  company: BusinessCompanySummary,
  inviter: BusinessUserProfile,
  rawEmail: string,
  role: 'ADMIN' | 'REVIEWER'
): Promise<BusinessInvitationRecord> {
  if (company.role !== 'OWNER' && company.role !== 'ADMIN') {
    throw new BusinessDomainError(
      'Only company Owners or Admins can invite teammates.',
      403,
      'INSUFFICIENT_ROLE'
    );
  }

  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BusinessDomainError('Enter a valid teammate email address.', 400, 'INVALID_EMAIL');
  }

  return db.transaction(async (tx) => {
    const existingUser = await tx.query<{ id: string }>(
      'SELECT id FROM business_users WHERE email = $1',
      [email]
    );

    const inviteId = makeId('INV');
    const acceptedNow = existingUser.rows.length > 0;

    const upserted = await tx.query<{
      id: string;
      email: string;
      role: 'ADMIN' | 'REVIEWER';
      accepted_at: unknown;
      created_at: unknown;
    }>(
      `INSERT INTO company_invitations (id, company_id, email, role, invited_by_user_id, accepted_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (company_id, email)
       DO UPDATE SET role = EXCLUDED.role,
                     invited_by_user_id = EXCLUDED.invited_by_user_id,
                     accepted_at = COALESCE(company_invitations.accepted_at, EXCLUDED.accepted_at)
       RETURNING id, email, role, accepted_at, created_at`,
      [inviteId, company.id, email, role, inviter.id, acceptedNow ? new Date().toISOString() : null]
    );

    if (existingUser.rows.length > 0) {
      await tx.query(
        `INSERT INTO company_memberships (id, company_id, user_id, role, invited_by_user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, user_id) DO NOTHING`,
        [makeId('MEM'), company.id, existingUser.rows[0].id, role, inviter.id]
      );
    }

    const row = upserted.rows[0];
    return {
      id: row.id,
      email: row.email,
      role: row.role,
      acceptedAt: row.accepted_at ? toIsoString(row.accepted_at) : null,
      createdAt: toIsoString(row.created_at),
    };
  });
}

export async function listCompanyMembersAndInvitations(
  db: SqlExecutor,
  companyId: string
): Promise<{ members: BusinessMemberRecord[]; invitations: BusinessInvitationRecord[] }> {
  const membersRes = await db.query<{
    id: string;
    user_id: string;
    email: string;
    display_name: string;
    role: CompanyRole;
    created_at: unknown;
  }>(
    `SELECT m.id, m.user_id, u.email, u.display_name, m.role, m.created_at
     FROM company_memberships m
     INNER JOIN business_users u ON u.id = m.user_id
     WHERE m.company_id = $1
     ORDER BY m.created_at ASC`,
    [companyId]
  );

  const invitesRes = await db.query<{
    id: string;
    email: string;
    role: 'ADMIN' | 'REVIEWER';
    accepted_at: unknown;
    created_at: unknown;
  }>(
    `SELECT id, email, role, accepted_at, created_at
     FROM company_invitations
     WHERE company_id = $1
     ORDER BY created_at DESC`,
    [companyId]
  );

  return {
    members: membersRes.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      email: r.email,
      displayName: r.display_name,
      role: r.role,
      createdAt: toIsoString(r.created_at),
    })),
    invitations: invitesRes.rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role,
      acceptedAt: r.accepted_at ? toIsoString(r.accepted_at) : null,
      createdAt: toIsoString(r.created_at),
    })),
  };
}

/**
 * Builds a CompanyBooksSnapshot strictly from the company's own PostgreSQL records.
 * NEVER falls back to synthetic demo books.
 */
export async function buildCompanyBooksSnapshot(
  db: SqlExecutor,
  company: BusinessCompanySummary,
  reviewerName = 'Authorized Reviewer'
): Promise<CompanyBooksSnapshot> {
  const [suppliersRes, posRes, receiptsRes, supportingRes] = await Promise.all([
    db.query<{
      supplier_code: string;
      supplier_name: string;
      legal_name: string;
      gstin: string;
      city: string;
      payment_terms: string;
      approved_bank_name: string;
      approved_account_last4: string;
      approved_ifsc: string;
      verified_contact_name: string;
      verified_contact_phone: string;
      verified_contact_email: string;
    }>(
      `SELECT supplier_code, supplier_name, legal_name, gstin, city, payment_terms,
              approved_bank_name, approved_account_last4, approved_ifsc,
              verified_contact_name, verified_contact_phone, verified_contact_email
       FROM business_suppliers
       WHERE company_id = $1
       ORDER BY supplier_name ASC`,
      [company.id]
    ),
    db.query<{
      po_number: string;
      po_date: string;
      supplier_code: string;
      supplier_name: string;
      item_description: string;
      unit_label: string;
      ordered_quantity: number;
      unit_rate_paise: string | number;
      subtotal_before_tax_paise: string | number;
      gst_rate_percent: number;
      status: 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'OPEN' | 'CLOSED';
    }>(
      `SELECT po_number, po_date, supplier_code, supplier_name, item_description, unit_label,
              ordered_quantity, unit_rate_paise, subtotal_before_tax_paise, gst_rate_percent, status
       FROM business_purchase_orders
       WHERE company_id = $1
       ORDER BY po_date DESC, po_number ASC`,
      [company.id]
    ),
    db.query<{
      grn_number: string;
      receipt_date: string;
      po_reference: string;
      delivery_slip_reference: string;
      supplier_code: string;
      supplier_name: string;
      item_description: string;
      unit_label: string;
      delivered_quantity: number;
      accepted_quantity: number;
      rejected_quantity: number;
      inspection_status: 'ACCEPTED' | 'REJECTED_ALL' | 'PARTIAL_ACCEPTANCE';
      inspection_note: string | null;
      inspected_by: string;
      warehouse_location: string;
    }>(
      `SELECT grn_number, receipt_date, po_reference, delivery_slip_reference,
              supplier_code, supplier_name, item_description, unit_label,
              delivered_quantity, accepted_quantity, rejected_quantity,
              inspection_status, inspection_note, inspected_by, warehouse_location
       FROM business_warehouse_receipts
       WHERE company_id = $1
       ORDER BY receipt_date DESC, grn_number ASC`,
      [company.id]
    ),
    db.query<{
      record_type: string;
      payload_json: unknown;
    }>(
      `SELECT record_type, payload_json
       FROM business_supporting_records
       WHERE company_id = $1
       ORDER BY created_at ASC, record_id ASC`,
      [company.id]
    ),
  ]);

  const supplierNameByCode = new Map<string, string>();
  const suppliers = suppliersRes.rows.map((s) => {
    supplierNameByCode.set(s.supplier_code, s.supplier_name);
    return {
      recordId: s.supplier_code,
      recordType: 'SUPPLIER' as const,
      supplierName: s.supplier_name,
      legalName: s.legal_name,
      gstin: s.gstin,
      city: s.city,
      paymentTerms: s.payment_terms,
      approvedBankName: s.approved_bank_name,
      approvedAccountLast4: s.approved_account_last4,
      approvedAccountMasked: `•••• ${s.approved_account_last4}`,
      approvedIfsc: s.approved_ifsc,
      verifiedContactName: s.verified_contact_name,
      verifiedContactPhone: s.verified_contact_phone,
      verifiedContactEmail: s.verified_contact_email,
    };
  });

  const purchaseOrders = posRes.rows.map((po) => ({
    recordId: `REC-${po.po_number}`,
    recordType: 'PURCHASE_ORDER' as const,
    poNumber: po.po_number,
    poDate: po.po_date,
    supplierId: po.supplier_code,
    supplierName: supplierNameByCode.get(po.supplier_code) ?? po.supplier_name,
    buyerName: company.name,
    itemDescription: po.item_description,
    unitLabel: po.unit_label,
    orderedQuantityCartons: Number(po.ordered_quantity),
    unitRatePaise: Number(po.unit_rate_paise),
    subtotalBeforeTaxPaise: Number(po.subtotal_before_tax_paise),
    gstRatePercent: Number(po.gst_rate_percent),
    status: po.status,
  }));

  const warehouseReceipts = receiptsRes.rows.map((r) => ({
    recordId: `REC-${r.grn_number}`,
    recordType: 'WAREHOUSE_RECEIPT' as const,
    grnNumber: r.grn_number,
    receiptDate: r.receipt_date,
    poReference: r.po_reference,
    deliverySlipReference: r.delivery_slip_reference,
    supplierId: r.supplier_code,
    supplierName: supplierNameByCode.get(r.supplier_code) ?? r.supplier_name,
    itemDescription: r.item_description,
    unitLabel: r.unit_label,
    deliveredQuantityCartons: Number(r.delivered_quantity),
    acceptedQuantityCartons: Number(r.accepted_quantity),
    rejectedQuantityCartons: Number(r.rejected_quantity),
    inspectionStatus: r.inspection_status,
    inspectionNote: r.inspection_note ?? undefined,
    inspectedBy: r.inspected_by,
    warehouseLocation: r.warehouse_location,
  }));

  const verifiedBankChanges: VerifiedBankChangeRecord[] = [];
  const deliverySlips: DeliverySlipRecord[] = [];
  const gstPurchaseRegister: GstPurchaseRegisterRecord[] = [];
  const priorInvoices: PriorInvoiceRecord[] = [];
  const paymentAllocations: PaymentAllocationRecord[] = [];
  const bankSettlements: BankSettlementRecord[] = [];

  for (const row of supportingRes.rows) {
    const payload = parseJsonValue<Record<string, unknown>>(row.payload_json);
    if (!payload) continue;
    switch (row.record_type) {
      case 'VERIFIED_BANK_CHANGE':
        verifiedBankChanges.push(payload as unknown as VerifiedBankChangeRecord);
        break;
      case 'DELIVERY_SLIP':
        deliverySlips.push(payload as unknown as DeliverySlipRecord);
        break;
      case 'GST_PURCHASE_REGISTER':
        gstPurchaseRegister.push(payload as unknown as GstPurchaseRegisterRecord);
        break;
      case 'PRIOR_INVOICE':
        priorInvoices.push(payload as unknown as PriorInvoiceRecord);
        break;
      case 'PAYMENT_ALLOCATION':
        paymentAllocations.push(payload as unknown as PaymentAllocationRecord);
        break;
      case 'BANK_SETTLEMENT':
        bankSettlements.push(payload as unknown as BankSettlementRecord);
        break;
      default:
        break;
    }
  }

  return {
    companyName: company.name,
    companyLocation: company.location || 'Private Workspace',
    reviewerName,
    reviewerRole: company.role === 'trial_viewer' ? 'Trial Viewer (Read-only)' : company.role,
    nextPaymentBatchLabel: company.isTrial ? 'Friday’s Payment Batch (#48)' : 'Active Payment Batch',
    suppliers,
    verifiedBankChanges,
    purchaseOrders,
    deliverySlips,
    warehouseReceipts,
    gstPurchaseRegister,
    priorInvoices,
    paymentAllocations,
    bankSettlements,
  };
}

function mapDecisionRow(row: Record<string, unknown>): BusinessApprovalDecisionRecord {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    invoiceId: String(row.invoice_id),
    investigationVersion: Number(row.investigation_version),
    evidenceFingerprint: String(row.evidence_fingerprint),
    systemStatus: String(row.system_status) as RecommendationStatus,
    systemOutcomeLabel: String(row.system_outcome_label),
    systemHeadline: String(row.system_headline),
    action: String(row.action) as HumanDecisionAction,
    actionLabel: String(row.action_label),
    reason: row.reason ? String(row.reason) : null,
    decidedByUserId: row.decided_by_user_id == null ? null : String(row.decided_by_user_id),
    decidedByEmail: String(row.decided_by_email),
    decidedByName: String(row.decided_by_name),
    decidedAt: toIsoString(row.decided_at),
    superseded: Boolean(row.superseded),
    supersededAt: row.superseded_at ? toIsoString(row.superseded_at) : null,
    supersededReason: row.superseded_reason ? String(row.superseded_reason) : null,
    ...(row.original_file_name ? { invoiceFileName: String(row.original_file_name) } : {}),
    ...(row.invoice_number !== undefined
      ? { invoiceNumber: row.invoice_number ? String(row.invoice_number) : null }
      : {}),
    ...(row.supplier_name !== undefined
      ? { supplierName: row.supplier_name ? String(row.supplier_name) : null }
      : {}),
  };
}

function mapInvoiceRow(
  row: Record<string, unknown>,
  decisions: BusinessApprovalDecisionRecord[]
): BusinessInvoiceRecord {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    objectBucket: String(row.object_bucket),
    objectPath: String(row.object_path),
    originalFileName: String(row.original_file_name),
    mimeType: String(row.mime_type),
    byteSize: Number(row.byte_size),
    sha256Digest: String(row.sha256_digest),
    uploadedByUserId: row.uploaded_by_user_id == null ? null : String(row.uploaded_by_user_id),
    uploadedByName: row.uploaded_by_name ? String(row.uploaded_by_name) : undefined,
    uploadedByEmail: row.uploaded_by_email ? String(row.uploaded_by_email) : undefined,
    uploadedAt: toIsoString(row.uploaded_at),
    processingStatus: String(row.processing_status) as BusinessInvoiceProcessingStatus,
    extractionAttempts: Number(row.extraction_attempts),
    lastError: row.last_error ? String(row.last_error) : null,
    modelUsed: row.model_used ? String(row.model_used) : null,
    geminiLatencyMs: row.gemini_latency_ms !== null && row.gemini_latency_ms !== undefined
      ? Number(row.gemini_latency_ms)
      : null,
    extracted: parseJsonValue<ExtractedInvoiceData>(row.extracted_json),
    evidenceSnippets: parseJsonValue<EvidenceSnippet[]>(row.evidence_snippets_json) ?? [],
    latestInvestigationVersion: Number(row.latest_investigation_version ?? 0),
    latestEvidenceFingerprint: row.latest_evidence_fingerprint
      ? String(row.latest_evidence_fingerprint)
      : null,
    latestInvestigation: parseJsonValue<InvestigationResult>(row.latest_investigation_json),
    decisions,
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function listCompanyAuditHistory(
  db: SqlExecutor,
  companyId: string
): Promise<BusinessApprovalDecisionRecord[]> {
  const res = await db.query(
    `SELECT d.*, i.original_file_name,
            i.extracted_json->>'invoiceNumber' AS invoice_number,
            i.extracted_json->>'supplier' AS supplier_name
     FROM business_approval_decisions d
     INNER JOIN business_invoices i ON i.id = d.invoice_id
     WHERE d.company_id = $1
     ORDER BY d.decided_at DESC`,
    [companyId]
  );
  return res.rows.map(mapDecisionRow);
}

export async function listCompanyInvoices(
  db: SqlExecutor,
  companyId: string
): Promise<BusinessInvoiceRecord[]> {
  const invoicesRes = await db.query(
    `SELECT i.*, u.display_name AS uploaded_by_name, u.email AS uploaded_by_email
     FROM business_invoices i
     LEFT JOIN business_users u ON u.id = i.uploaded_by_user_id
     WHERE i.company_id = $1
     ORDER BY i.uploaded_at DESC`,
    [companyId]
  );

  const decisionsRes = await db.query(
    `SELECT * FROM business_approval_decisions
     WHERE company_id = $1
     ORDER BY decided_at DESC`,
    [companyId]
  );

  const decisionsByInvoice = new Map<string, BusinessApprovalDecisionRecord[]>();
  for (const row of decisionsRes.rows) {
    const mapped = mapDecisionRow(row);
    const list = decisionsByInvoice.get(mapped.invoiceId) ?? [];
    list.push(mapped);
    decisionsByInvoice.set(mapped.invoiceId, list);
  }

  return invoicesRes.rows.map((row) =>
    mapInvoiceRow(row, decisionsByInvoice.get(String(row.id)) ?? [])
  );
}

export async function getCompanyInvoiceById(
  db: SqlExecutor,
  companyId: string,
  invoiceId: string
): Promise<BusinessInvoiceRecord | null> {
  const invoiceRes = await db.query(
    `SELECT i.*, u.display_name AS uploaded_by_name, u.email AS uploaded_by_email
     FROM business_invoices i
     LEFT JOIN business_users u ON u.id = i.uploaded_by_user_id
     WHERE i.id = $1 AND i.company_id = $2`,
    [invoiceId, companyId]
  );

  if (invoiceRes.rows.length === 0) return null;

  const decisionsRes = await db.query(
    `SELECT * FROM business_approval_decisions
     WHERE invoice_id = $1 AND company_id = $2
     ORDER BY decided_at DESC`,
    [invoiceId, companyId]
  );

  return mapInvoiceRow(
    invoiceRes.rows[0],
    decisionsRes.rows.map(mapDecisionRow)
  );
}

async function runExtractionAndPersistForInvoice(params: {
  db: BusinessDatabase;
  company: BusinessCompanySummary;
  user: BusinessUserProfile;
  invoiceId: string;
  fileBuffer: Buffer;
  mimeType: string;
  safeFileName: string;
  extractInvoice: InvoiceExtractorFn;
}): Promise<BusinessInvoiceRecord> {
  const { db, company, user, invoiceId, fileBuffer, mimeType, safeFileName, extractInvoice } = params;
  const startedAt = Date.now();

  try {
    const { extracted, modelUsed, geminiLatencyMs } = await extractInvoice({
      fileBuffer,
      mimeType,
    });

    await db.transaction(async (tx) => {
      const books = await buildCompanyBooksSnapshot(tx, company, user.displayName);
      const investigation = reconcileExtractedInvoice({
        extracted,
        books,
        sourceFileName: safeFileName,
        sourceMimeType: mimeType,
        modelUsed,
        geminiLatencyMs,
        totalLatencyMs: Date.now() - startedAt,
      });

      const currentRow = await tx.query<{ latest_investigation_version: number }>(
        'SELECT latest_investigation_version FROM business_invoices WHERE id = $1 AND company_id = $2',
        [invoiceId, company.id]
      );
      const nextVersion = Number(currentRow.rows[0]?.latest_investigation_version ?? 0) + 1;

      await tx.query(
        `INSERT INTO business_invoice_investigations
          (id, invoice_id, company_id, version, evidence_fingerprint, status, outcome_label, headline, investigation_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
        [
          makeId('INVG'),
          invoiceId,
          company.id,
          nextVersion,
          investigation.evidenceFingerprint,
          investigation.status,
          investigation.outcomeLabel,
          investigation.headline,
          JSON.stringify(investigation),
        ]
      );

      await tx.query(
        `UPDATE business_invoices
         SET processing_status = 'COMPLETED',
             last_error = NULL,
             model_used = $1,
             gemini_latency_ms = $2,
             extracted_json = $3::jsonb,
             evidence_snippets_json = $4::jsonb,
             latest_investigation_version = $5,
             latest_evidence_fingerprint = $6,
             latest_investigation_json = $7::jsonb,
             updated_at = NOW()
         WHERE id = $8 AND company_id = $9`,
        [
          modelUsed,
          geminiLatencyMs,
          JSON.stringify(extracted),
          JSON.stringify(extracted.evidenceSnippets ?? []),
          nextVersion,
          investigation.evidenceFingerprint,
          JSON.stringify(investigation),
          invoiceId,
          company.id,
        ]
      );
    });
  } catch (err) {
    const message =
      err instanceof Error && err.message.trim()
        ? err.message.trim().slice(0, 320)
        : 'Extraction failed. Retry to re-run analysis on the saved invoice.';
    await db.query(
      `UPDATE business_invoices
       SET processing_status = 'EXTRACTION_FAILED',
           last_error = $1,
           updated_at = NOW()
       WHERE id = $2 AND company_id = $3`,
      [message, invoiceId, company.id]
    );
  }

  const saved = await getCompanyInvoiceById(db, company.id, invoiceId);
  if (!saved) {
    throw new BusinessDomainError('Invoice record could not be loaded after save.', 500, 'PERSISTENCE_ERROR');
  }
  return saved;
}

export async function uploadAndInvestigateBusinessInvoice(params: {
  db: BusinessDatabase;
  objectStore: PrivateObjectStore;
  company: BusinessCompanySummary;
  user: BusinessUserProfile;
  fileBuffer: Buffer;
  mimeType: string;
  safeFileName: string;
  extractInvoice: InvoiceExtractorFn;
}): Promise<BusinessInvoiceRecord> {
  const { db, objectStore, company, user, fileBuffer, mimeType, safeFileName, extractInvoice } = params;
  const invoiceId = makeId('BINV');
  const sha256Digest = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  // 1. Save original bytes to private object storage FIRST
  const storedRef = await objectStore.putPrivateObject({
    companyId: company.id,
    invoiceId,
    safeFileName,
    mimeType,
    buffer: fileBuffer,
  });

  // 2. Save invoice metadata and object reference in PostgreSQL BEFORE extraction completes
  await db.query(
    `INSERT INTO business_invoices
      (id, company_id, object_bucket, object_path, original_file_name, mime_type, byte_size,
       sha256_digest, uploaded_by_user_id, processing_status, extraction_attempts)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PROCESSING', 1)`,
    [
      invoiceId,
      company.id,
      storedRef.bucket,
      storedRef.objectPath,
      safeFileName,
      mimeType,
      fileBuffer.byteLength,
      sha256Digest,
      user.id,
    ]
  );

  // 3. Run existing server-side extractor & deterministic reconciliation on real company books
  return runExtractionAndPersistForInvoice({
    db,
    company,
    user,
    invoiceId,
    fileBuffer,
    mimeType,
    safeFileName,
    extractInvoice,
  });
}

export async function retryBusinessInvoiceExtraction(params: {
  db: BusinessDatabase;
  objectStore: PrivateObjectStore;
  company: BusinessCompanySummary;
  user: BusinessUserProfile;
  invoiceId: string;
  extractInvoice: InvoiceExtractorFn;
}): Promise<BusinessInvoiceRecord> {
  const { db, objectStore, company, user, invoiceId, extractInvoice } = params;

  // Atomically claim the existing invoice for retry so concurrent/duplicate retries never create a second bill
  const claimed = await db.transaction(async (tx) => {
    const existing = await tx.query<{
      id: string;
      object_bucket: string;
      object_path: string;
      original_file_name: string;
      mime_type: string;
      processing_status: BusinessInvoiceProcessingStatus;
    }>(
      `SELECT id, object_bucket, object_path, original_file_name, mime_type, processing_status
       FROM business_invoices
       WHERE id = $1 AND company_id = $2`,
      [invoiceId, company.id]
    );

    if (existing.rows.length === 0) {
      throw new BusinessDomainError('Invoice not found in your company workspace.', 404, 'INVOICE_NOT_FOUND');
    }

    const row = existing.rows[0];
    if (row.processing_status === 'PROCESSING') {
      throw new BusinessDomainError(
        'Extraction is already running for this invoice.',
        409,
        'EXTRACTION_IN_PROGRESS'
      );
    }
    if (row.processing_status === 'COMPLETED') {
      throw new BusinessDomainError(
        'This invoice has already completed extraction. No retry is required.',
        409,
        'ALREADY_COMPLETED'
      );
    }

    const updated = await tx.query<{
      id: string;
      object_bucket: string;
      object_path: string;
      original_file_name: string;
      mime_type: string;
    }>(
      `UPDATE business_invoices
       SET processing_status = 'PROCESSING',
           extraction_attempts = extraction_attempts + 1,
           last_error = NULL,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2 AND processing_status IN ('EXTRACTION_FAILED', 'UPLOADED')
       RETURNING id, object_bucket, object_path, original_file_name, mime_type`,
      [invoiceId, company.id]
    );

    if (updated.rows.length === 0) {
      throw new BusinessDomainError(
        'Retry could not be started because invoice state changed.',
        409,
        'RETRY_CONFLICT'
      );
    }

    return updated.rows[0];
  });

  const fileBuffer = await objectStore.getPrivateObject({
    bucket: claimed.object_bucket,
    objectPath: claimed.object_path,
  });

  return runExtractionAndPersistForInvoice({
    db,
    company,
    user,
    invoiceId: claimed.id,
    fileBuffer,
    mimeType: claimed.mime_type,
    safeFileName: claimed.original_file_name,
    extractInvoice,
  });
}

export async function commitCompanyCsvImport(params: {
  db: BusinessDatabase;
  company: BusinessCompanySummary;
  user: BusinessUserProfile;
  parsed: ParsedCsvValidationBundle;
}): Promise<CsvImportCommitResult> {
  const { db, company, user, parsed } = params;
  if (parsed.preview.errorCount > 0) {
    throw new BusinessDomainError(
      'Fix CSV validation errors before saving imported records.',
      400,
      'CSV_VALIDATION_FAILED',
      { errors: parsed.preview.errors }
    );
  }
  if (parsed.preview.validRowsCount === 0) {
    throw new BusinessDomainError('CSV contains no valid rows to import.', 400, 'CSV_EMPTY');
  }

  return db.transaction(async (tx) => {
    let importedCount = 0;

    if (parsed.preview.kind === 'suppliers') {
      for (const s of parsed.suppliers) {
        await tx.query(
          `INSERT INTO business_suppliers
            (id, company_id, supplier_code, supplier_name, legal_name, gstin, city, payment_terms,
             approved_bank_name, approved_account_last4, approved_ifsc,
             verified_contact_name, verified_contact_phone, verified_contact_email)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (company_id, supplier_code)
           DO UPDATE SET
             supplier_name = EXCLUDED.supplier_name,
             legal_name = EXCLUDED.legal_name,
             gstin = EXCLUDED.gstin,
             city = EXCLUDED.city,
             payment_terms = EXCLUDED.payment_terms,
             approved_bank_name = EXCLUDED.approved_bank_name,
             approved_account_last4 = EXCLUDED.approved_account_last4,
             approved_ifsc = EXCLUDED.approved_ifsc,
             verified_contact_name = EXCLUDED.verified_contact_name,
             verified_contact_phone = EXCLUDED.verified_contact_phone,
             verified_contact_email = EXCLUDED.verified_contact_email,
             updated_at = NOW()`,
          [
            makeId('BSUP'),
            company.id,
            s.supplierCode,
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
        importedCount += 1;
      }
    } else if (parsed.preview.kind === 'receipts') {
      for (const r of parsed.receipts) {
        await tx.query(
          `INSERT INTO business_warehouse_receipts
            (id, company_id, grn_number, receipt_date, po_reference, delivery_slip_reference,
             supplier_code, supplier_name, item_description, unit_label,
             delivered_quantity, accepted_quantity, rejected_quantity,
             inspection_status, inspection_note, inspected_by, warehouse_location)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
           ON CONFLICT (company_id, grn_number)
           DO UPDATE SET
             receipt_date = EXCLUDED.receipt_date,
             po_reference = EXCLUDED.po_reference,
             delivery_slip_reference = EXCLUDED.delivery_slip_reference,
             supplier_code = EXCLUDED.supplier_code,
             supplier_name = EXCLUDED.supplier_name,
             item_description = EXCLUDED.item_description,
             unit_label = EXCLUDED.unit_label,
             delivered_quantity = EXCLUDED.delivered_quantity,
             accepted_quantity = EXCLUDED.accepted_quantity,
             rejected_quantity = EXCLUDED.rejected_quantity,
             inspection_status = EXCLUDED.inspection_status,
             inspection_note = EXCLUDED.inspection_note,
             inspected_by = EXCLUDED.inspected_by,
             warehouse_location = EXCLUDED.warehouse_location,
             updated_at = NOW()`,
          [
            makeId('BGRN'),
            company.id,
            r.grnNumber,
            r.receiptDate,
            r.poReference,
            r.deliverySlipReference,
            r.supplierCode,
            r.supplierName,
            r.itemDescription,
            r.unitLabel,
            r.deliveredQuantity,
            r.acceptedQuantity,
            r.rejectedQuantity,
            r.inspectionStatus,
            r.inspectionNote,
            r.inspectedBy,
            r.warehouseLocation,
          ]
        );
        importedCount += 1;
      }
    } else {
      for (const po of parsed.purchaseOrders) {
        await tx.query(
          `INSERT INTO business_purchase_orders
            (id, company_id, po_number, po_date, supplier_code, supplier_name,
             item_description, unit_label, ordered_quantity, unit_rate_paise,
             subtotal_before_tax_paise, gst_rate_percent, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (company_id, po_number)
           DO UPDATE SET
             po_date = EXCLUDED.po_date,
             supplier_code = EXCLUDED.supplier_code,
             supplier_name = EXCLUDED.supplier_name,
             item_description = EXCLUDED.item_description,
             unit_label = EXCLUDED.unit_label,
             ordered_quantity = EXCLUDED.ordered_quantity,
             unit_rate_paise = EXCLUDED.unit_rate_paise,
             subtotal_before_tax_paise = EXCLUDED.subtotal_before_tax_paise,
             gst_rate_percent = EXCLUDED.gst_rate_percent,
             status = EXCLUDED.status,
             updated_at = NOW()`,
          [
            makeId('BPO'),
            company.id,
            po.poNumber,
            po.poDate,
            po.supplierCode,
            po.supplierName,
            po.itemDescription,
            po.unitLabel,
            po.orderedQuantity,
            po.unitRatePaise,
            po.subtotalBeforeTaxPaise,
            po.gstRatePercent,
            po.status,
          ]
        );
        importedCount += 1;
      }
    }

    // Re-reconcile all completed company invoices against updated company books so stale approvals are caught
    const books = await buildCompanyBooksSnapshot(tx, company, user.displayName);
    const completedInvoices = await tx.query<{
      id: string;
      original_file_name: string;
      mime_type: string;
      model_used: string | null;
      gemini_latency_ms: number | null;
      extracted_json: unknown;
      latest_investigation_version: number;
      latest_evidence_fingerprint: string | null;
    }>(
      `SELECT id, original_file_name, mime_type, model_used, gemini_latency_ms,
              extracted_json, latest_investigation_version, latest_evidence_fingerprint
       FROM business_invoices
       WHERE company_id = $1 AND processing_status = 'COMPLETED' AND extracted_json IS NOT NULL`,
      [company.id]
    );

    let reconciledInvoicesCount = 0;
    for (const inv of completedInvoices.rows) {
      const extracted = parseJsonValue<ExtractedInvoiceData>(inv.extracted_json);
      if (!extracted) continue;
      const started = Date.now();
      const updatedInvestigation = reconcileExtractedInvoice({
        extracted,
        books,
        sourceFileName: inv.original_file_name,
        sourceMimeType: inv.mime_type,
        modelUsed: inv.model_used || 'gemini-4-hydrogen',
        geminiLatencyMs: Number(inv.gemini_latency_ms ?? 0),
        totalLatencyMs: Date.now() - started,
      });

      if (updatedInvestigation.evidenceFingerprint !== inv.latest_evidence_fingerprint) {
        const nextVersion = Number(inv.latest_investigation_version) + 1;
        await tx.query(
          `INSERT INTO business_invoice_investigations
            (id, invoice_id, company_id, version, evidence_fingerprint, status, outcome_label, headline, investigation_json)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
          [
            makeId('INVG'),
            inv.id,
            company.id,
            nextVersion,
            updatedInvestigation.evidenceFingerprint,
            updatedInvestigation.status,
            updatedInvestigation.outcomeLabel,
            updatedInvestigation.headline,
            JSON.stringify(updatedInvestigation),
          ]
        );

        await tx.query(
          `UPDATE business_invoices
           SET latest_investigation_version = $1,
               latest_evidence_fingerprint = $2,
               latest_investigation_json = $3::jsonb,
               updated_at = NOW()
           WHERE id = $4 AND company_id = $5`,
          [
            nextVersion,
            updatedInvestigation.evidenceFingerprint,
            JSON.stringify(updatedInvestigation),
            inv.id,
            company.id,
          ]
        );

        await tx.query(
          `UPDATE business_approval_decisions
           SET superseded = TRUE,
               superseded_at = NOW(),
               superseded_reason = $1
           WHERE invoice_id = $2 AND company_id = $3 AND superseded = FALSE`,
          [
            `Company ${parsed.preview.kind} CSV imported by ${user.displayName}; evidence changed to investigation v${nextVersion}.`,
            inv.id,
            company.id,
          ]
        );
        reconciledInvoicesCount += 1;
      }
    }

    return {
      kind: parsed.preview.kind,
      importedCount,
      reconciledInvoicesCount,
      books,
    };
  });
}

export async function recordBusinessApprovalDecision(params: {
  db: BusinessDatabase;
  company: BusinessCompanySummary;
  reviewer: BusinessUserProfile;
  invoiceId: string;
  action: HumanDecisionAction;
  reason: string | null;
  expectedInvestigationVersion: number;
  expectedEvidenceFingerprint: string;
}): Promise<{ decision: BusinessApprovalDecisionRecord; invoice: BusinessInvoiceRecord }> {
  const {
    db,
    company,
    reviewer,
    invoiceId,
    action,
    reason,
    expectedInvestigationVersion,
    expectedEvidenceFingerprint,
  } = params;

  if (!['APPROVED_HOLD', 'APPROVED_FOR_BATCH', 'OVERRIDDEN'].includes(action)) {
    throw new BusinessDomainError('Invalid decision action.', 400, 'INVALID_ACTION');
  }
  const cleanReason = reason && reason.trim().length > 0 ? reason.trim().slice(0, 500) : null;
  if (action === 'OVERRIDDEN' && !cleanReason) {
    throw new BusinessDomainError(
      'Please enter a brief audit reason when overriding the system recommendation.',
      400,
      'OVERRIDE_REASON_REQUIRED'
    );
  }

  let savedDecisionId = '';

  await db.transaction(async (tx) => {
    const invRes = await tx.query<{
      id: string;
      processing_status: BusinessInvoiceProcessingStatus;
      latest_investigation_version: number;
      latest_evidence_fingerprint: string | null;
      latest_investigation_json: unknown;
    }>(
      `SELECT id, processing_status, latest_investigation_version,
              latest_evidence_fingerprint, latest_investigation_json
       FROM business_invoices
       WHERE id = $1 AND company_id = $2`,
      [invoiceId, company.id]
    );

    if (invRes.rows.length === 0) {
      throw new BusinessDomainError('Invoice not found in your company workspace.', 404, 'INVOICE_NOT_FOUND');
    }

    const row = invRes.rows[0];
    const currentInvestigation = parseJsonValue<InvestigationResult>(row.latest_investigation_json);
    if (
      row.processing_status !== 'COMPLETED' ||
      !currentInvestigation ||
      !row.latest_evidence_fingerprint ||
      Number(row.latest_investigation_version) < 1
    ) {
      throw new BusinessDomainError(
        'Invoice investigation must complete before recording an approval decision.',
        409,
        'INVESTIGATION_NOT_READY'
      );
    }

    // Stale approval protection: verify both version number and evidence fingerprint match what the reviewer reviewed
    if (
      Number(row.latest_investigation_version) !== expectedInvestigationVersion ||
      row.latest_evidence_fingerprint !== expectedEvidenceFingerprint
    ) {
      throw new BusinessDomainError(
        `Evidence changed while this invoice was open (now v${row.latest_investigation_version}). Review the updated investigation result before recording your decision.`,
        409,
        'STALE_INVESTIGATION',
        {
          currentInvestigationVersion: Number(row.latest_investigation_version),
          currentEvidenceFingerprint: row.latest_evidence_fingerprint,
        }
      );
    }

    await tx.query(
      `UPDATE business_approval_decisions
       SET superseded = TRUE,
           superseded_at = NOW(),
           superseded_reason = $1
       WHERE invoice_id = $2 AND company_id = $3 AND superseded = FALSE`,
      [
        `Replaced by newer decision recorded by ${reviewer.displayName} (${reviewer.email}).`,
        invoiceId,
        company.id,
      ]
    );

    savedDecisionId = makeId('DEC');
    await tx.query(
      `INSERT INTO business_approval_decisions
        (id, company_id, invoice_id, investigation_version, evidence_fingerprint,
         system_status, system_outcome_label, system_headline,
         action, action_label, reason,
         decided_by_user_id, decided_by_email, decided_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        savedDecisionId,
        company.id,
        invoiceId,
        Number(row.latest_investigation_version),
        row.latest_evidence_fingerprint,
        currentInvestigation.status,
        currentInvestigation.outcomeLabel,
        currentInvestigation.headline,
        action,
        decisionActionLabel(action),
        cleanReason,
        reviewer.id,
        reviewer.email,
        reviewer.displayName,
      ]
    );
  });

  const updatedInvoice = await getCompanyInvoiceById(db, company.id, invoiceId);
  if (!updatedInvoice) {
    throw new BusinessDomainError('Updated invoice could not be loaded.', 500, 'PERSISTENCE_ERROR');
  }
  const savedDecision = updatedInvoice.decisions.find((d) => d.id === savedDecisionId);
  if (!savedDecision) {
    throw new BusinessDomainError('Saved decision could not be loaded.', 500, 'PERSISTENCE_ERROR');
  }

  return { decision: savedDecision, invoice: updatedInvoice };
}

export async function getTrialCompanySummary(
  db: SqlExecutor
): Promise<BusinessCompanySummary | null> {
  const res = await db.query<{
    id: string;
    name: string;
    location: string;
    slug: string;
  }>(
    `SELECT id, name, location, slug
     FROM business_companies
     WHERE is_trial = TRUE
     LIMIT 1`
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    slug: row.slug,
    role: 'trial_viewer',
    isTrial: true,
  };
}

export async function createTrialSession(
  db: BusinessDatabase,
  params: {
    tokenHash: string;
    username: string;
    companyId: string;
    ttlSeconds: number;
  }
): Promise<{ id: string; expiresAt: string }> {
  const sessionId = makeId('TSESS');
  const expiresAt = new Date(Date.now() + params.ttlSeconds * 1000).toISOString();
  await db.query(
    `INSERT INTO business_trial_sessions
      (id, token_hash, username, role, company_id, expires_at)
     VALUES ($1, $2, $3, 'trial_viewer', $4, $5)`,
    [sessionId, params.tokenHash, params.username, params.companyId, expiresAt]
  );
  return { id: sessionId, expiresAt };
}

export async function findActiveTrialSessionByTokenHash(
  db: SqlExecutor,
  tokenHash: string
): Promise<{
  sessionId: string;
  username: string;
  role: 'trial_viewer';
  expiresAt: string;
  company: BusinessCompanySummary;
} | null> {
  const res = await db.query<{
    session_id: string;
    username: string;
    role: 'trial_viewer';
    expires_at: unknown;
    company_id: string;
    company_name: string;
    company_location: string;
    company_slug: string;
  }>(
    `SELECT s.id AS session_id, s.username, s.role, s.expires_at,
            c.id AS company_id, c.name AS company_name, c.location AS company_location, c.slug AS company_slug
     FROM business_trial_sessions s
     INNER JOIN business_companies c ON c.id = s.company_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()
       AND c.is_trial = TRUE
     LIMIT 1`,
    [tokenHash]
  );

  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    sessionId: row.session_id,
    username: row.username,
    role: 'trial_viewer',
    expiresAt: toIsoString(row.expires_at),
    company: {
      id: row.company_id,
      name: row.company_name,
      location: row.company_location,
      slug: row.company_slug,
      role: 'trial_viewer',
      isTrial: true,
    },
  };
}

export async function revokeTrialSessionByTokenHash(
  db: SqlExecutor,
  tokenHash: string
): Promise<void> {
  await db.query(
    `UPDATE business_trial_sessions
     SET revoked_at = NOW()
     WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash]
  );
}

export async function deleteCompanyInvoice(params: {
  db: BusinessDatabase;
  objectStore: PrivateObjectStore;
  company: BusinessCompanySummary;
  invoiceId: string;
}): Promise<{ deletedInvoiceId: string }> {
  const { db, objectStore, company, invoiceId } = params;
  if (company.role !== 'OWNER' && company.role !== 'ADMIN') {
    throw new BusinessDomainError(
      'Only company Owners or Admins can delete invoices.',
      403,
      'INSUFFICIENT_ROLE'
    );
  }

  const deleted = await db.transaction(async (tx) => {
    const existing = await tx.query<{
      id: string;
      object_bucket: string;
      object_path: string;
    }>(
      `SELECT id, object_bucket, object_path
       FROM business_invoices
       WHERE id = $1 AND company_id = $2`,
      [invoiceId, company.id]
    );

    if (existing.rows.length === 0) {
      throw new BusinessDomainError(
        'Invoice not found in your company workspace.',
        404,
        'INVOICE_NOT_FOUND'
      );
    }

    await tx.query('DELETE FROM business_invoices WHERE id = $1 AND company_id = $2', [
      invoiceId,
      company.id,
    ]);
    return existing.rows[0];
  });

  await objectStore.deletePrivateObject({
    bucket: deleted.object_bucket,
    objectPath: deleted.object_path,
  });

  return { deletedInvoiceId: deleted.id };
}

export async function updateSupplierBankDetails(params: {
  db: BusinessDatabase;
  company: BusinessCompanySummary;
  supplierCode: string;
  approvedBankName: string;
  approvedAccountLast4: string;
  approvedIfsc: string;
}): Promise<{
  supplierCode: string;
  approvedBankName: string;
  approvedAccountLast4: string;
  approvedIfsc: string;
}> {
  const { db, company, supplierCode } = params;
  if (company.role !== 'OWNER' && company.role !== 'ADMIN') {
    throw new BusinessDomainError(
      'Only company Owners or Admins can update verified supplier bank details.',
      403,
      'INSUFFICIENT_ROLE'
    );
  }

  const bankName = params.approvedBankName.trim().slice(0, 120);
  const last4 = params.approvedAccountLast4.trim();
  const ifsc = params.approvedIfsc.trim().toUpperCase();

  if (bankName.length < 2) {
    throw new BusinessDomainError('Bank name must be at least 2 characters.', 400, 'INVALID_BANK');
  }
  if (!/^\d{4}$/.test(last4)) {
    throw new BusinessDomainError('Account last 4 digits must be exactly 4 numeric digits.', 400, 'INVALID_BANK');
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    throw new BusinessDomainError('Enter a valid 11-character IFSC code.', 400, 'INVALID_BANK');
  }

  const res = await db.query<{ supplier_code: string }>(
    `UPDATE business_suppliers
     SET approved_bank_name = $1,
         approved_account_last4 = $2,
         approved_ifsc = $3,
         updated_at = NOW()
     WHERE company_id = $4 AND supplier_code = $5
     RETURNING supplier_code`,
    [bankName, last4, ifsc, company.id, supplierCode]
  );

  if (res.rows.length === 0) {
    throw new BusinessDomainError('Supplier not found in your company workspace.', 404, 'SUPPLIER_NOT_FOUND');
  }

  return {
    supplierCode: res.rows[0].supplier_code,
    approvedBankName: bankName,
    approvedAccountLast4: last4,
    approvedIfsc: ifsc,
  };
}
