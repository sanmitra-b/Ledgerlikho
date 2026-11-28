import 'dotenv/config';
import { createBusinessDatabase, type BusinessDatabase } from './db.ts';
import {
  createLocalPrivateStore,
  createPrivateObjectStore,
  type PrivateObjectStore,
} from './objectStorage.ts';
import { getTrialCompanySummary } from './repository.ts';
import {
  TRIAL_COMPANY_ID,
  TRIAL_COMPANY_NAME,
  TRIAL_COMPANY_SLUG,
} from './seedTrialCompany.ts';

interface CompanyRow {
  id: string;
  name: string;
  location: string;
  slug: string;
  is_trial: boolean;
  created_at: string;
}

interface MemberRow {
  user_id: string;
  email: string;
  display_name: string;
  role: string;
}

interface SupplierRow {
  supplier_code: string;
  supplier_name: string;
  approved_bank_name: string;
  approved_account_last4: string;
  approved_ifsc: string;
}

interface PurchaseOrderRow {
  po_number: string;
  po_date: string;
  supplier_code: string;
  supplier_name: string;
  ordered_quantity: number;
  unit_label: string;
  status: string;
}

interface ReceiptRow {
  grn_number: string;
  receipt_date: string;
  po_reference: string;
  delivery_slip_reference: string;
  supplier_code: string;
  delivered_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  inspection_status: string;
}

interface SupportingGroupRow {
  record_type: string;
  record_count: string | number;
  record_ids: string[];
}

interface InvoiceRow {
  id: string;
  original_file_name: string;
  object_bucket: string;
  object_path: string;
  processing_status: string;
  latest_investigation_version: number;
  invoice_number: string | null;
  supplier_name: string | null;
  invoice_total: string | null;
  investigation_status: string | null;
  outcome_label: string | null;
}

interface InvestigationCountRow {
  total_snapshots: string | number;
}

interface DecisionRow {
  id: string;
  invoice_id: string;
  investigation_version: number;
  action: string;
  action_label: string;
  decided_by_name: string;
  superseded: boolean;
  reason: string | null;
}

interface TrialSessionStatsRow {
  total_sessions: string | number;
  active_sessions: string | number;
  expired_or_revoked: string | number;
}

function parseFlags(argv: string[]) {
  return {
    forceLocal: argv.includes('--local'),
    strictCloudSql: argv.includes('--strict-cloud-sql'),
  };
}

async function openInspectableDatabase(flags: {
  forceLocal: boolean;
  strictCloudSql: boolean;
}): Promise<{ db: BusinessDatabase; fellBackToLocal: boolean }> {
  if (flags.forceLocal) {
    return {
      db: createBusinessDatabase({ forceLocalPglite: true }),
      fellBackToLocal: false,
    };
  }

  let db = createBusinessDatabase();
  try {
    await db.query('SELECT 1 AS ok');
    return { db, fellBackToLocal: false };
  } catch (err) {
    if (
      !flags.strictCloudSql &&
      process.env.NODE_ENV !== 'production' &&
      db.backend === 'cloud-sql-postgres'
    ) {
      const reason = err instanceof Error ? err.message : String(err);
      console.warn(
        `[inspect-trial] Cloud SQL PostgreSQL is unreachable from this environment (${reason}).\n` +
          `[inspect-trial] Falling back to local PGlite PostgreSQL (.ledgerly-data/pgdata). Pass --strict-cloud-sql to fail instead.`
      );
      void db.close().catch(() => {});
      db = createBusinessDatabase({ forceLocalPglite: true });
      await db.query('SELECT 1 AS ok');
      return { db, fellBackToLocal: true };
    }
    void db.close().catch(() => {});
    throw err;
  }
}

async function checkObjectPresence(
  objectStore: PrivateObjectStore,
  ref: { bucket: string; objectPath: string }
): Promise<'present' | 'missing' | 'unreachable'> {
  try {
    const exists = await objectStore.hasPrivateObject(ref);
    return exists ? 'present' : 'missing';
  } catch {
    return 'unreachable';
  }
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const { db, fellBackToLocal } = await openInspectableDatabase(flags);
  const objectStore: PrivateObjectStore = fellBackToLocal
    ? createLocalPrivateStore()
    : createPrivateObjectStore();

  try {
    console.log('=== LedgerLikho Trial Company PostgreSQL Inspection ===');
    console.log(`Database backend : ${db.backend}`);
    console.log(`Object store     : ${objectStore.backend}`);
    console.log(`Expected trial ID: ${TRIAL_COMPANY_ID}`);
    console.log(`Expected slug    : ${TRIAL_COMPANY_SLUG}`);
    console.log(`Expected name    : ${TRIAL_COMPANY_NAME}`);
    console.log('');

    // 1. Check schema presence first
    const tablesRes = await db.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN (
           'business_companies',
           'business_suppliers',
           'business_purchase_orders',
           'business_warehouse_receipts',
           'business_supporting_records',
           'business_invoices',
           'business_invoice_investigations',
           'business_approval_decisions',
           'business_trial_sessions'
         )
       ORDER BY table_name`
    );
    const presentTables = tablesRes.rows.map((r) => r.table_name);
    console.log(`Business tables found (${presentTables.length}/9): ${presentTables.join(', ') || 'NONE'}`);
    if (!presentTables.includes('business_companies')) {
      console.error(
        'FAIL: business_companies table does not exist yet. Run `npm run db:migrate` then `npm run business:seed-trial`.'
      );
      process.exitCode = 1;
      return;
    }

    // 2. Compare what getTrialCompanySummary() resolves vs direct lookup by ID/name
    const appResolvedTrial = await getTrialCompanySummary(db);
    const matchingCompaniesRes = await db.query<CompanyRow>(
      `SELECT id, name, location, slug, is_trial, created_at::text AS created_at
       FROM business_companies
       WHERE is_trial = TRUE
          OR id = $1
          OR name ILIKE '%Kaveri Cartons%'
       ORDER BY is_trial DESC, created_at ASC`,
      [TRIAL_COMPANY_ID]
    );

    console.log('');
    console.log('--- 1. Trial Company Resolution Check ---');
    if (matchingCompaniesRes.rows.length === 0) {
      console.error(
        `FAIL: No trial company or "Kaveri Cartons & Packaging" row exists in business_companies.\n` +
          `Run \`npm run business:seed-trial\` against this database to populate it.`
      );
      process.exitCode = 1;
      return;
    }

    for (const row of matchingCompaniesRes.rows) {
      const idMatches = row.id === TRIAL_COMPANY_ID;
      const slugMatches = row.slug === TRIAL_COMPANY_SLUG;
      const flagMatches = Boolean(row.is_trial);
      console.log(
        `  Row: id=${row.id} (${idMatches ? 'MATCH' : `MISMATCH vs ${TRIAL_COMPANY_ID}`}) | ` +
          `slug=${row.slug} (${slugMatches ? 'MATCH' : `MISMATCH vs ${TRIAL_COMPANY_SLUG}`}) | ` +
          `is_trial=${row.is_trial} (${flagMatches ? 'OK' : 'FALSE!'}) | ` +
          `name="${row.name}" | location="${row.location}"`
      );
    }

    if (!appResolvedTrial) {
      console.error(
        'FAIL: getTrialCompanySummary(db) returned NULL (no row with is_trial = TRUE). Trial login will return 503 TRIAL_NOT_SEEDED.'
      );
      process.exitCode = 1;
      return;
    }

    const companyId = appResolvedTrial.id;
    console.log(
      `  App getTrialCompanySummary() resolved: id=${appResolvedTrial.id}, name="${appResolvedTrial.name}", role=${appResolvedTrial.role}`
    );

    // 3. Query all company-scoped tables for this trial company
    const [
      membersRes,
      suppliersRes,
      posRes,
      receiptsRes,
      supportingRes,
      invoicesRes,
      invSnapshotsRes,
      decisionsRes,
      sessionsRes,
    ] = await Promise.all([
      db.query<MemberRow>(
        `SELECT m.user_id, u.email, u.display_name, m.role
         FROM company_memberships m
         JOIN business_users u ON u.id = m.user_id
         WHERE m.company_id = $1
         ORDER BY m.role ASC, u.email ASC`,
        [companyId]
      ),
      db.query<SupplierRow>(
        `SELECT supplier_code, supplier_name, approved_bank_name, approved_account_last4, approved_ifsc
         FROM business_suppliers
         WHERE company_id = $1
         ORDER BY supplier_code ASC`,
        [companyId]
      ),
      db.query<PurchaseOrderRow>(
        `SELECT po_number, po_date, supplier_code, supplier_name, ordered_quantity, unit_label, status
         FROM business_purchase_orders
         WHERE company_id = $1
         ORDER BY po_number ASC`,
        [companyId]
      ),
      db.query<ReceiptRow>(
        `SELECT grn_number, receipt_date, po_reference, delivery_slip_reference, supplier_code,
                delivered_quantity, accepted_quantity, rejected_quantity, inspection_status
         FROM business_warehouse_receipts
         WHERE company_id = $1
         ORDER BY grn_number ASC`,
        [companyId]
      ),
      db.query<SupportingGroupRow>(
        `SELECT record_type,
                COUNT(*) AS record_count,
                ARRAY_AGG(record_id ORDER BY record_id) AS record_ids
         FROM business_supporting_records
         WHERE company_id = $1
         GROUP BY record_type
         ORDER BY record_type ASC`,
        [companyId]
      ),
      db.query<InvoiceRow>(
        `SELECT id,
                original_file_name,
                object_bucket,
                object_path,
                processing_status,
                latest_investigation_version,
                extracted_json->>'invoiceNumber' AS invoice_number,
                extracted_json->>'supplier' AS supplier_name,
                extracted_json->>'invoiceTotal' AS invoice_total,
                latest_investigation_json->>'status' AS investigation_status,
                latest_investigation_json->>'outcomeLabel' AS outcome_label
         FROM business_invoices
         WHERE company_id = $1
         ORDER BY uploaded_at DESC, id ASC`,
        [companyId]
      ),
      db.query<InvestigationCountRow>(
        `SELECT COUNT(*) AS total_snapshots
         FROM business_invoice_investigations
         WHERE company_id = $1`,
        [companyId]
      ),
      db.query<DecisionRow>(
        `SELECT id, invoice_id, investigation_version, action, action_label,
                decided_by_name, superseded, reason
         FROM business_approval_decisions
         WHERE company_id = $1
         ORDER BY decided_at DESC, id ASC`,
        [companyId]
      ),
      db.query<TrialSessionStatsRow>(
        `SELECT COUNT(*) AS total_sessions,
                COUNT(*) FILTER (WHERE revoked_at IS NULL AND expires_at > NOW()) AS active_sessions,
                COUNT(*) FILTER (WHERE revoked_at IS NOT NULL OR expires_at <= NOW()) AS expired_or_revoked
         FROM business_trial_sessions
         WHERE company_id = $1`,
        [companyId]
      ),
    ]);

    console.log('');
    console.log(`--- 2. Synthetic Team Members (${membersRes.rows.length}) ---`);
    for (const m of membersRes.rows) {
      console.log(`  - ${m.display_name} <${m.email}> [${m.role}] (user_id=${m.user_id})`);
    }

    console.log('');
    console.log(`--- 3. Suppliers (${suppliersRes.rows.length}) ---`);
    for (const s of suppliersRes.rows) {
      console.log(
        `  - ${s.supplier_code}: ${s.supplier_name} | ${s.approved_bank_name} •••• ${s.approved_account_last4} (${s.approved_ifsc})`
      );
    }

    console.log('');
    console.log(`--- 4. Purchase Orders (${posRes.rows.length}) ---`);
    for (const po of posRes.rows) {
      console.log(
        `  - ${po.po_number} (${po.po_date}): ${po.supplier_name} [${po.supplier_code}] · ${po.ordered_quantity} ${po.unit_label} · ${po.status}`
      );
    }

    console.log('');
    console.log(`--- 5. Warehouse Receipts / GRNs (${receiptsRes.rows.length}) ---`);
    for (const r of receiptsRes.rows) {
      console.log(
        `  - ${r.grn_number} (${r.receipt_date}): PO=${r.po_reference} DC=${r.delivery_slip_reference} ` +
          `[${r.supplier_code}] · delivered=${r.delivered_quantity}, accepted=${r.accepted_quantity}, rejected=${r.rejected_quantity} · ${r.inspection_status}`
      );
    }

    console.log('');
    const totalSupporting = supportingRes.rows.reduce(
      (sum, row) => sum + Number(row.record_count),
      0
    );
    console.log(`--- 6. Supporting Ledger Records (${totalSupporting}) ---`);
    for (const g of supportingRes.rows) {
      const ids = Array.isArray(g.record_ids) ? g.record_ids.join(', ') : String(g.record_ids);
      console.log(`  - ${g.record_type} (${g.record_count}): ${ids}`);
    }

    console.log('');
    console.log(
      `--- 7. Seeded Invoices (${invoicesRes.rows.length}) & Investigation Snapshots (${invSnapshotsRes.rows[0]?.total_snapshots ?? 0}) ---`
    );
    let missingPdfs = 0;
    for (const inv of invoicesRes.rows) {
      const pdfStatus = await checkObjectPresence(objectStore, {
        bucket: inv.object_bucket,
        objectPath: inv.object_path,
      });
      if (pdfStatus === 'missing') missingPdfs += 1;
      console.log(
        `  - ${inv.id} | ${inv.invoice_number ?? 'N/A'} | ${inv.supplier_name ?? 'N/A'} | ₹${inv.invoice_total ?? 'N/A'} | ` +
          `${inv.processing_status} v${inv.latest_investigation_version} -> ${inv.investigation_status ?? 'NONE'} (${inv.outcome_label ?? 'N/A'}) | ` +
          `file=${inv.original_file_name} [pdf=${pdfStatus}]`
      );
    }

    console.log('');
    console.log(`--- 8. Saved Approval & Override Decisions (${decisionsRes.rows.length}) ---`);
    for (const d of decisionsRes.rows) {
      console.log(
        `  - ${d.id} on ${d.invoice_id} (v${d.investigation_version}): ${d.action} ("${d.action_label}") ` +
          `by ${d.decided_by_name} | superseded=${d.superseded}` +
          (d.reason ? ` | reason="${d.reason}"` : '')
      );
    }

    const sessionStats = sessionsRes.rows[0];
    console.log('');
    console.log(
      `--- 9. Trial Sessions (non-secret counts only) ---\n` +
        `  total=${sessionStats?.total_sessions ?? 0} | active=${sessionStats?.active_sessions ?? 0} | expired_or_revoked=${sessionStats?.expired_or_revoked ?? 0}`
    );

    const idExactMatch = companyId === TRIAL_COMPANY_ID;
    const populatedOk =
      idExactMatch &&
      suppliersRes.rows.length > 0 &&
      posRes.rows.length > 0 &&
      receiptsRes.rows.length > 0 &&
      totalSupporting > 0 &&
      invoicesRes.rows.length > 0 &&
      decisionsRes.rows.length > 0 &&
      missingPdfs === 0;

    console.log('');
    if (populatedOk) {
      console.log(
        `PASS: Trial company "${appResolvedTrial.name}" (${companyId}) matches expected ID and has all tables & sample PDFs populated.`
      );
    } else {
      console.warn(
        `CHECK: Trial company (${companyId}) has incomplete data or mismatch ` +
          `(idMatch=${idExactMatch}, suppliers=${suppliersRes.rows.length}, pos=${posRes.rows.length}, ` +
          `receipts=${receiptsRes.rows.length}, supporting=${totalSupporting}, invoices=${invoicesRes.rows.length}, ` +
          `decisions=${decisionsRes.rows.length}, missingPdfs=${missingPdfs}).`
      );
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Trial company inspection failed:', err);
  process.exit(1);
});
