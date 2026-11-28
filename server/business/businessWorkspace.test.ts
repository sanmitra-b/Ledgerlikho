import assert from 'node:assert/strict';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { ExtractedInvoiceData } from '../../src/shared/types.ts';
import type {
  BusinessApprovalDecisionRecord,
  BusinessCompanySummary,
  BusinessInvoiceRecord,
  BusinessSessionInfo,
  BusinessWorkspaceConfig,
  BusinessWorkspaceOverview,
  CsvImportPreviewResult,
} from '../../src/shared/businessTypes.ts';
import { AuthVerificationError, type GoogleTokenVerifier } from './auth.ts';
import { createBusinessDatabase, runBusinessMigrations, type BusinessDatabase } from './db.ts';
import { createPrivateObjectStore, type PrivateObjectStore } from './objectStorage.ts';
import { createBusinessRouter } from './router.ts';
import type { InvoiceExtractorFn } from './repository.ts';
import { seedTrialCompany, TRIAL_COMPANY_ID, TRIAL_COMPANY_NAME } from './seedTrialCompany.ts';
import { hashTrialPassword, type TrialAuthOptions } from './trialAuth.ts';

const SAMPLE_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
  'utf8'
);

const TOKENS: Record<string, { googleSub: string; email: string; displayName: string }> = {
  'token-alice-company-a': {
    googleSub: 'sub-alice-001',
    email: 'alice@alpha-manufacturing.in',
    displayName: 'Alice Verma',
  },
  'token-bob-company-a': {
    googleSub: 'sub-bob-002',
    email: 'bob@alpha-manufacturing.in',
    displayName: 'Bob Iyer',
  },
  'token-carol-company-b': {
    googleSub: 'sub-carol-003',
    email: 'carol@beta-logistics.in',
    displayName: 'Carol Menon',
  },
  'token-stranger-no-company': {
    googleSub: 'sub-stranger-004',
    email: 'stranger@external.example',
    displayName: 'External Stranger',
  },
};

const testVerifyToken: GoogleTokenVerifier = async (token: string) => {
  const user = TOKENS[token];
  if (!user) {
    throw new AuthVerificationError('Invalid test token', 401);
  }
  return user;
};

const EXTRACTED_SAHYADRI_BILL: ExtractedInvoiceData = {
  supplier: 'Sahyadri Packaging Pvt. Ltd.',
  invoiceNumber: 'SP-2026-901',
  invoiceDate: '2026-11-25',
  poReference: 'PO-9001',
  deliveryReference: 'DC-901',
  item: '5-Ply Corrugated Shipping Cartons',
  unitOfMeasure: 'cartons',
  quantity: 100,
  unitPrice: 200,
  subtotal: 20000,
  tax: 3600,
  invoiceTotal: 23600,
  currency: 'INR',
  beneficiaryBankName: 'HDFC Bank',
  beneficiaryAccountNumber: '00421000094419',
  beneficiaryIfsc: 'HDFC0000241',
  evidenceSnippets: [
    { field: 'supplier', verbatimText: 'Sahyadri Packaging Pvt. Ltd.' },
    { field: 'invoiceNumber', verbatimText: 'Invoice No: SP-2026-901' },
    { field: 'poReference', verbatimText: 'PO Reference: PO-9001' },
    { field: 'deliveryReference', verbatimText: 'Delivery Challan: DC-901' },
    { field: 'invoiceTotal', verbatimText: 'Grand Total: INR 23,600.00' },
  ],
};

// Also test a synthetic demo supplier name to prove business workspace NEVER falls back to synthetic books
const EXTRACTED_DEMO_NAME_BILL: ExtractedInvoiceData = {
  supplier: 'Meera Paper Co.',
  invoiceNumber: 'MP-041',
  invoiceDate: '2026-11-24',
  poReference: 'PO-7001',
  deliveryReference: 'DC-118',
  item: 'Corrugated 5-Ply Master Cartons',
  unitOfMeasure: 'cartons',
  quantity: 100,
  unitPrice: 200,
  subtotal: 20000,
  tax: 3600,
  invoiceTotal: 23600,
  currency: 'INR',
  beneficiaryBankName: 'HDFC Bank',
  beneficiaryAccountNumber: '00112233448841',
  beneficiaryIfsc: 'HDFC0000182',
  evidenceSnippets: [{ field: 'supplier', verbatimText: 'Meera Paper Co.' }],
};

interface TestServerHandle {
  baseUrl: string;
  db: BusinessDatabase;
  objectStore: PrivateObjectStore;
  close: () => Promise<void>;
}

async function bootBusinessTestServer(params: {
  pgDir: string;
  objDir: string;
  extractInvoice: InvoiceExtractorFn;
  trialAuth?: TrialAuthOptions;
}): Promise<TestServerHandle> {
  const db = createBusinessDatabase({
    forceLocalPglite: true,
    pgliteDataDir: params.pgDir,
  });
  await runBusinessMigrations(db);
  const objectStore = createPrivateObjectStore({
    forceLocal: true,
    localDir: params.objDir,
  });

  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use(
    '/api/business',
    createBusinessRouter({
      db,
      objectStore,
      verifyToken: testVerifyToken,
      extractInvoice: params.extractInvoice,
      trialAuth: params.trialAuth,
    })
  );

  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    db,
    objectStore,
    async close() {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      await db.close();
    },
  };
}

async function apiJson<T>(
  baseUrl: string,
  route: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    companyId?: string;
    extraHeaders?: Record<string, string>;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: T; headers: Headers }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'LedgerLikho',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.companyId ? { 'X-Ledgerly-Company-Id': options.companyId } : {}),
    ...(options.extraHeaders ?? {}),
  };

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json()) as T;
  return { status: res.status, data, headers: res.headers };
}

function extractCookiePair(setCookieHeader: string | null): string {
  assert(setCookieHeader, 'Expected Set-Cookie header');
  const firstSegment = setCookieHeader.split(';')[0]?.trim() ?? '';
  assert(firstSegment.includes('='), 'Expected valid cookie key=value segment');
  return firstSegment;
}

async function runTests() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerly-biz-test-'));
  const pgDir = path.join(tempRoot, 'pgdata');
  const objDir = path.join(tempRoot, 'objects');

  let failNextExtraction = false;
  let nextExtractedPayload = EXTRACTED_SAHYADRI_BILL;
  let extractionCallCount = 0;

  const controllableExtractor: InvoiceExtractorFn = async () => {
    extractionCallCount += 1;
    if (failNextExtraction) {
      failNextExtraction = false;
      throw new Error('Simulated transient upstream model timeout');
    }
    return {
      extracted: nextExtractedPayload,
      modelUsed: 'gemini-4-hydrogen',
      geminiLatencyMs: 42,
    };
  };

  const trialUsername = 'kaveri-trial-demo';
  const trialPassword = 'Trial-Only-Pass#2026';
  const trialAuthConfig: TrialAuthOptions = {
    username: trialUsername,
    passwordHash: hashTrialPassword(trialPassword),
    sessionTtlSeconds: 7200,
    rateLimitMaxFailures: 3,
    rateLimitWindowMs: 60_000,
  };

  let srv = await bootBusinessTestServer({
    pgDir,
    objDir,
    extractInvoice: controllableExtractor,
    trialAuth: trialAuthConfig,
  });

  try {
    // 1. Demo session header X-Ledgerly-Session-Id MUST NEVER grant access to /api/business/*
    {
      const res = await apiJson<{ code: string }>(srv.baseUrl, '/api/business/workspace', {
        extraHeaders: { 'X-Ledgerly-Session-Id': 'demo-session-123456789' },
      });
      assert.equal(res.status, 401, 'Demo session header must never authorize business endpoints');
      console.log('✓ Security 1: X-Ledgerly-Session-Id rejected on /api/business/* (401)');
    }

    // 2. Bootstrap Company A (Alice) and Company B (Carol); invite Bob to Company A
    const compARes = await apiJson<{ company: BusinessCompanySummary }>(
      srv.baseUrl,
      '/api/business/companies',
      {
        method: 'POST',
        token: 'token-alice-company-a',
        body: { name: 'Alpha Manufacturing Pvt. Ltd.', location: 'Bengaluru' },
      }
    );
    assert.equal(compARes.status, 201);
    const companyA = compARes.data.company;

    const compBRes = await apiJson<{ company: BusinessCompanySummary }>(
      srv.baseUrl,
      '/api/business/companies',
      {
        method: 'POST',
        token: 'token-carol-company-b',
        body: { name: 'Beta Logistics LLP', location: 'Pune' },
      }
    );
    assert.equal(compBRes.status, 201);
    const companyB = compBRes.data.company;

    const inviteBobRes = await apiJson<{ invitation: { email: string } }>(
      srv.baseUrl,
      '/api/business/invitations',
      {
        method: 'POST',
        token: 'token-alice-company-a',
        companyId: companyA.id,
        body: { email: 'bob@alpha-manufacturing.in', role: 'REVIEWER' },
      }
    );
    assert.equal(inviteBobRes.status, 201);
    assert.equal(inviteBobRes.data.invitation.email, 'bob@alpha-manufacturing.in');

    // Stranger with valid Google sign-in but no membership gets 403
    {
      const strangerWs = await apiJson<{ code: string }>(srv.baseUrl, '/api/business/workspace', {
        token: 'token-stranger-no-company',
      });
      assert.equal(strangerWs.status, 403);
      assert.equal(strangerWs.data.code, 'NO_COMPANY_MEMBERSHIP');
      console.log('✓ Security 2: Uninvited Google user denied company workspace (403)');
    }

    // 3. No synthetic company books fallback: uploading "Meera Paper Co." to Company A must report NEEDS_EVIDENCE
    {
      nextExtractedPayload = EXTRACTED_DEMO_NAME_BILL;
      const uploadRes = await apiJson<{ invoice: BusinessInvoiceRecord }>(
        srv.baseUrl,
        '/api/business/invoices',
        {
          method: 'POST',
          token: 'token-alice-company-a',
          companyId: companyA.id,
          body: {
            fileName: 'DemoNamedBill.pdf',
            dataBase64: SAMPLE_PDF_BYTES.toString('base64'),
          },
        }
      );
      assert.equal(uploadRes.status, 201);
      assert.equal(uploadRes.data.invoice.processingStatus, 'COMPLETED');
      assert.equal(uploadRes.data.invoice.latestInvestigation?.status, 'NEEDS_EVIDENCE');
      assert(
        (uploadRes.data.invoice.latestInvestigation?.missingRecords.length ?? 0) > 0,
        'Must explicitly show missing company records rather than falling back to synthetic demo books'
      );
      console.log('✓ Guard 3: Business workspace never falls back to synthetic demo books (reports missing records)');
    }

    // 4. Extraction failure retention & duplicate-free retry on the same invoice ID
    let sahyadriInvoice: BusinessInvoiceRecord;
    {
      nextExtractedPayload = EXTRACTED_SAHYADRI_BILL;
      failNextExtraction = true;
      const failedUpload = await apiJson<{ invoice: BusinessInvoiceRecord }>(
        srv.baseUrl,
        '/api/business/invoices',
        {
          method: 'POST',
          token: 'token-alice-company-a',
          companyId: companyA.id,
          body: {
            fileName: 'Sahyadri-SP-901.pdf',
            dataBase64: SAMPLE_PDF_BYTES.toString('base64'),
          },
        }
      );
      assert.equal(failedUpload.status, 201);
      assert.equal(failedUpload.data.invoice.processingStatus, 'EXTRACTION_FAILED');
      assert.equal(failedUpload.data.invoice.extractionAttempts, 1);
      assert(failedUpload.data.invoice.lastError?.includes('timeout'));

      const failedId = failedUpload.data.invoice.id;
      const failedObjectPath = failedUpload.data.invoice.objectPath;

      // Retry reuses the exact same invoice record & stored object
      const retryRes = await apiJson<{ invoice: BusinessInvoiceRecord }>(
        srv.baseUrl,
        `/api/business/invoices/${failedId}/retry`,
        {
          method: 'POST',
          token: 'token-alice-company-a',
          companyId: companyA.id,
        }
      );
      assert.equal(retryRes.status, 200);
      assert.equal(retryRes.data.invoice.id, failedId);
      assert.equal(retryRes.data.invoice.objectPath, failedObjectPath);
      assert.equal(retryRes.data.invoice.processingStatus, 'COMPLETED');
      assert.equal(retryRes.data.invoice.extractionAttempts, 2);
      assert.equal(retryRes.data.invoice.latestInvestigationVersion, 1);
      assert.equal(retryRes.data.invoice.latestInvestigation?.status, 'NEEDS_EVIDENCE');

      // Duplicate retry on an already-completed invoice is rejected (409) and never creates a second bill
      const duplicateRetry = await apiJson<{ code: string }>(
        srv.baseUrl,
        `/api/business/invoices/${failedId}/retry`,
        {
          method: 'POST',
          token: 'token-alice-company-a',
          companyId: companyA.id,
        }
      );
      assert.equal(duplicateRetry.status, 409);
      assert.equal(duplicateRetry.data.code, 'ALREADY_COMPLETED');

      const listRes = await apiJson<{ invoices: BusinessInvoiceRecord[] }>(
        srv.baseUrl,
        '/api/business/invoices',
        { token: 'token-alice-company-a', companyId: companyA.id }
      );
      const matchingByName = listRes.data.invoices.filter(
        (i) => i.originalFileName === 'Sahyadri-SP-901.pdf'
      );
      assert.equal(matchingByName.length, 1, 'Retry must never create a second bill');
      sahyadriInvoice = retryRes.data.invoice;
      console.log('✓ Reliability 4: Failed extraction retained, retried cleanly on same invoice, duplicate retry blocked (409)');
    }

    // 5. Cross-company isolation & unauthorized private file access checks
    {
      // Unauthenticated file fetch -> 401
      const unauthFile = await fetch(
        `${srv.baseUrl}/api/business/invoices/${sahyadriInvoice.id}/file`
      );
      assert.equal(unauthFile.status, 401);

      // Company B (Carol) trying to view Company A's invoice metadata -> 404
      const crossMeta = await apiJson<{ error: string }>(
        srv.baseUrl,
        `/api/business/invoices/${sahyadriInvoice.id}`,
        { token: 'token-carol-company-b', companyId: companyB.id }
      );
      assert.equal(crossMeta.status, 404);

      // Company B (Carol) trying to spoof X-Ledgerly-Company-Id to Company A -> 403
      const spoofedCompany = await apiJson<{ code: string }>(
        srv.baseUrl,
        `/api/business/invoices/${sahyadriInvoice.id}`,
        { token: 'token-carol-company-b', companyId: companyA.id }
      );
      assert.equal(spoofedCompany.status, 403);
      assert.equal(spoofedCompany.data.code, 'FORBIDDEN_COMPANY');

      // Company B (Carol) trying to fetch Company A's private PDF -> 404
      const crossFile = await fetch(
        `${srv.baseUrl}/api/business/invoices/${sahyadriInvoice.id}/file`,
        {
          headers: {
            Authorization: 'Bearer token-carol-company-b',
            'X-Ledgerly-Company-Id': companyB.id,
          },
        }
      );
      assert.equal(crossFile.status, 404);

      // Stranger trying to fetch private PDF -> 403
      const strangerFile = await fetch(
        `${srv.baseUrl}/api/business/invoices/${sahyadriInvoice.id}/file`,
        { headers: { Authorization: 'Bearer token-stranger-no-company' } }
      );
      assert.equal(strangerFile.status, 403);
      console.log('✓ Security 5: Cross-company isolation and private PDF access control enforced (401/403/404)');
    }

    // 6. CSV preview validation errors + valid Suppliers, POs, and GRN Receipts import + stale approval guard
    {
      const staleVersion = sahyadriInvoice.latestInvestigationVersion;
      const staleFingerprint = sahyadriInvoice.latestEvidenceFingerprint!;

      // Invalid supplier CSV returns validation errors and blocks commit
      const badCsv = [
        'supplier_code,supplier_name,gstin,approved_bank_name,approved_account_last4,approved_ifsc',
        'SUP-001,Sahyadri Packaging Pvt. Ltd.,BADGSTIN,HDFC Bank,4419,BADIFSC',
      ].join('\n');
      const badPreview = await apiJson<{ preview: CsvImportPreviewResult }>(
        srv.baseUrl,
        '/api/business/imports/preview',
        {
          method: 'POST',
          token: 'token-alice-company-a',
          companyId: companyA.id,
          body: { kind: 'suppliers', csvText: badCsv },
        }
      );
      assert.equal(badPreview.status, 200);
      assert(badPreview.data.preview.errorCount >= 2);

      const badCommit = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/imports/commit',
        {
          method: 'POST',
          token: 'token-alice-company-a',
          companyId: companyA.id,
          body: { kind: 'suppliers', csvText: badCsv },
        }
      );
      assert.equal(badCommit.status, 400);
      assert.equal(badCommit.data.code, 'CSV_VALIDATION_FAILED');

      // Import valid Suppliers, PO, and Warehouse Receipt (GRN) CSVs for Company A
      const suppliersCsv = [
        'supplier_code,supplier_name,legal_name,gstin,city,payment_terms,approved_bank_name,approved_account_last4,approved_ifsc,verified_contact_name,verified_contact_phone,verified_contact_email',
        'SUP-001,Sahyadri Packaging Pvt. Ltd.,Sahyadri Packaging Private Limited,29AAACS1234F1Z5,Bengaluru,Net 30,HDFC Bank,4419,HDFC0000241,Priya Menon,+91-80-2211-4400,accounts@sahyadripack.in',
      ].join('\n');
      const poCsv = [
        'po_number,po_date,supplier_code,supplier_name,item_description,unit_label,ordered_qty,unit_rate_rupees,gst_rate_percent,status',
        'PO-9001,2026-11-18,SUP-001,Sahyadri Packaging Pvt. Ltd.,5-Ply Corrugated Shipping Cartons,cartons,100,200.00,18,RECEIVED',
      ].join('\n');
      const grnCsv = [
        'grn_number,receipt_date,po_reference,delivery_slip_reference,supplier_code,supplier_name,item_description,unit_label,delivered_qty,accepted_qty,rejected_qty,inspection_status,inspection_note,inspected_by,warehouse_location',
        'GRN-901,2026-11-24,PO-9001,DC-901,SUP-001,Sahyadri Packaging Pvt. Ltd.,5-Ply Corrugated Shipping Cartons,cartons,100,100,0,ACCEPTED,All cartons verified,Suresh Nair,Peenya Dock 2',
      ].join('\n');

      for (const [kind, csvText] of [
        ['suppliers', suppliersCsv],
        ['purchase_orders', poCsv],
        ['receipts', grnCsv],
      ] as const) {
        const res = await apiJson<{ importedCount: number }>(
          srv.baseUrl,
          '/api/business/imports/commit',
          {
            method: 'POST',
            token: 'token-alice-company-a',
            companyId: companyA.id,
            body: { kind, csvText },
          }
        );
        assert.equal(res.status, 200);
        assert.equal(res.data.importedCount, 1);
      }

      // Alice still submits approval using her STALE pre-import version/fingerprint -> MUST FAIL with 409 STALE_INVESTIGATION
      const staleApproval = await apiJson<{
        code: string;
        latestInvoice?: BusinessInvoiceRecord;
      }>(srv.baseUrl, `/api/business/invoices/${sahyadriInvoice.id}/decisions`, {
        method: 'POST',
        token: 'token-alice-company-a',
        companyId: companyA.id,
        body: {
          action: 'APPROVED_HOLD',
          reason: 'Holding due to missing records',
          expectedInvestigationVersion: staleVersion,
          expectedEvidenceFingerprint: staleFingerprint,
        },
      });
      assert.equal(staleApproval.status, 409);
      assert.equal(staleApproval.data.code, 'STALE_INVESTIGATION');
      assert(staleApproval.data.latestInvoice);
      assert(
        staleApproval.data.latestInvoice.latestInvestigationVersion > staleVersion,
        'CSV import must bump investigation version when evidence changes'
      );
      assert.equal(
        staleApproval.data.latestInvoice.latestInvestigation?.status,
        'READY_FOR_PAYMENT_BATCH',
        'After importing real supplier, PO, and GRN CSVs, invoice reconciles cleanly to READY_FOR_PAYMENT_BATCH'
      );

      // Now Alice reviews the fresh version and approves for batch
      const freshInvoice = staleApproval.data.latestInvoice;
      const freshApproval = await apiJson<{
        decision: BusinessApprovalDecisionRecord;
        invoice: BusinessInvoiceRecord;
      }>(srv.baseUrl, `/api/business/invoices/${freshInvoice.id}/decisions`, {
        method: 'POST',
        token: 'token-alice-company-a',
        companyId: companyA.id,
        body: {
          action: 'APPROVED_FOR_BATCH',
          reason: 'Verified supplier, PO-9001, and GRN-901 match',
          expectedInvestigationVersion: freshInvoice.latestInvestigationVersion,
          expectedEvidenceFingerprint: freshInvoice.latestEvidenceFingerprint,
        },
      });
      assert.equal(freshApproval.status, 201);
      assert.equal(freshApproval.data.decision.decidedByEmail, 'alice@alpha-manufacturing.in');
      assert.equal(freshApproval.data.decision.decidedByName, 'Alice Verma');
      assert.equal(
        freshApproval.data.decision.investigationVersion,
        freshInvoice.latestInvestigationVersion
      );
      sahyadriInvoice = freshApproval.data.invoice;
      console.log('✓ Integrity 6: CSV validation/import, stale-approval rejection (409), and versioned backend approval verified');
    }

    // 7. Full service restart durability + second authorized teammate (Bob) reopens PDF and shared decision
    await srv.close();
    srv = await bootBusinessTestServer({
      pgDir,
      objDir,
      extractInvoice: controllableExtractor,
      trialAuth: trialAuthConfig,
    });

    {
      // Bob signs in for the first time -> pending invite automatically activates Company A membership
      const bobMe = await apiJson<{ companies: BusinessCompanySummary[] }>(
        srv.baseUrl,
        '/api/business/me',
        { token: 'token-bob-company-a' }
      );
      assert.equal(bobMe.status, 200);
      assert.equal(bobMe.data.companies.length, 1);
      assert.equal(bobMe.data.companies[0].id, companyA.id);

      // Bob fetches the invoice & sees Alice's persisted backend decision after service restart
      const bobInvoice = await apiJson<{ invoice: BusinessInvoiceRecord }>(
        srv.baseUrl,
        `/api/business/invoices/${sahyadriInvoice.id}`,
        { token: 'token-bob-company-a', companyId: companyA.id }
      );
      assert.equal(bobInvoice.status, 200);
      assert.equal(bobInvoice.data.invoice.decisions.length, 1);
      assert.equal(bobInvoice.data.invoice.decisions[0].decidedByEmail, 'alice@alpha-manufacturing.in');
      assert.equal(bobInvoice.data.invoice.decisions[0].action, 'APPROVED_FOR_BATCH');

      // Bob downloads the exact original PDF bytes from private storage after restart
      const bobFileRes = await fetch(
        `${srv.baseUrl}/api/business/invoices/${sahyadriInvoice.id}/file`,
        {
          headers: {
            Authorization: 'Bearer token-bob-company-a',
            'X-Ledgerly-Company-Id': companyA.id,
          },
        }
      );
      assert.equal(bobFileRes.status, 200);
      assert.equal(bobFileRes.headers.get('cache-control'), 'private, no-store');
      const downloadedBytes = Buffer.from(await bobFileRes.arrayBuffer());
      assert(
        downloadedBytes.equals(SAMPLE_PDF_BYTES),
        'Original PDF bytes retrieved by second teammate after restart must match upload byte-for-byte'
      );

      // Bob checks shared company audit history
      const bobAudit = await apiJson<{ auditHistory: BusinessApprovalDecisionRecord[] }>(
        srv.baseUrl,
        '/api/business/audit-history',
        { token: 'token-bob-company-a', companyId: companyA.id }
      );
      assert.equal(bobAudit.status, 200);
      assert.equal(bobAudit.data.auditHistory.length, 1);
      assert.equal(bobAudit.data.auditHistory[0].decidedByName, 'Alice Verma');

      assert(extractionCallCount >= 3);
      console.log('✓ Durability 7: Second authorized teammate reopened original PDF & shared approval after full service restart');
    }

    // 8. Trial login stays strictly read-only when unseeded, validates credentials, and rate-limits failures
    {
      const cfg = await apiJson<BusinessWorkspaceConfig>(srv.baseUrl, '/api/business/config');
      assert.equal(cfg.status, 200);
      assert.equal(cfg.data.trialSignInAvailable, true);

      // Before seeding, valid trial login MUST fail with 503 TRIAL_NOT_SEEDED (never auto-seeds on login!)
      const unseededLogin = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/trial/login',
        {
          method: 'POST',
          body: { username: trialUsername, password: trialPassword },
        }
      );
      assert.equal(unseededLogin.status, 503);
      assert.equal(unseededLogin.data.code, 'TRIAL_NOT_SEEDED');

      // Invalid credentials rejected (401) and rate-limited after 3 failures (429 + Retry-After)
      for (let i = 0; i < 3; i += 1) {
        const bad = await apiJson<{ code: string }>(srv.baseUrl, '/api/business/trial/login', {
          method: 'POST',
          body: { username: trialUsername, password: `wrong-password-${i}` },
        });
        assert.equal(bad.status, 401);
        assert.equal(bad.data.code, 'INVALID_TRIAL_CREDENTIALS');
      }

      const rateLimited = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/trial/login',
        {
          method: 'POST',
          body: { username: trialUsername, password: trialPassword },
        }
      );
      assert.equal(rateLimited.status, 429);
      assert.equal(rateLimited.data.code, 'RATE_LIMITED');
      assert(Number(rateLimited.headers.get('retry-after')) >= 1);
      console.log('✓ Trial Auth 8: Unseeded read-only login check (503), invalid credential rejection (401), and rate-limiting (429) verified');
    }

    // Reset in-memory rate limiter via server restart & seed trial company idempotently
    await srv.close();
    srv = await bootBusinessTestServer({
      pgDir,
      objDir,
      extractInvoice: controllableExtractor,
      trialAuth: trialAuthConfig,
    });

    // 9. Idempotent repeatable seeding fills missing records & PDFs without duplicates or touching real companies
    {
      const firstSeed = await seedTrialCompany({ db: srv.db, objectStore: srv.objectStore });
      assert.equal(firstSeed.companyId, TRIAL_COMPANY_ID);
      assert.equal(firstSeed.companyName, TRIAL_COMPANY_NAME);
      assert.equal(firstSeed.insertedInvoices, 5);
      assert.equal(firstSeed.restoredPdfObjects, 5);
      assert(firstSeed.insertedDecisions >= 2);

      // Rerun immediately -> 0 duplicates added
      const secondSeed = await seedTrialCompany({ db: srv.db, objectStore: srv.objectStore });
      assert.equal(secondSeed.insertedInvoices, 0);
      assert.equal(secondSeed.restoredPdfObjects, 0);
      assert.equal(secondSeed.insertedSuppliers, 0);
      assert.equal(secondSeed.insertedDecisions, 0);

      // Delete one trial PDF object on disk, rerun seeder -> restores ONLY the missing PDF without duplicating rows
      await srv.objectStore.deletePrivateObject({
        bucket: srv.objectStore.bucketName,
        objectPath: `companies/${TRIAL_COMPANY_ID}/invoices/INV-TRIAL-MP041/Invoice-MP-041.pdf`,
      });
      const thirdSeed = await seedTrialCompany({ db: srv.db, objectStore: srv.objectStore });
      assert.equal(thirdSeed.insertedInvoices, 0);
      assert.equal(thirdSeed.restoredPdfObjects, 1);

      // Verify real Company A's data was untouched by seeding
      const aliceInvoices = await apiJson<{ invoices: BusinessInvoiceRecord[] }>(
        srv.baseUrl,
        '/api/business/invoices',
        { token: 'token-alice-company-a', companyId: companyA.id }
      );
      assert.equal(aliceInvoices.status, 200);
      assert(aliceInvoices.data.invoices.some((i) => i.id === sahyadriInvoice.id));
      console.log('✓ Trial Seed 9: Repeatable idempotent seeder verified (0 duplicates, restores missing PDF, real company untouched)');
    }

    // 10. Valid trial login, viewing seeded PDF, opening ₹23,600 pair, clickable evidence, and saved decisions
    let trialCookie = '';
    {
      const loginRes = await apiJson<BusinessSessionInfo>(
        srv.baseUrl,
        '/api/business/trial/login',
        {
          method: 'POST',
          body: { username: trialUsername, password: trialPassword },
        }
      );
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.data.authMode, 'trial');
      assert.equal(loginRes.data.role, 'trial_viewer');
      assert.equal(loginRes.data.isReadOnly, true);
      assert.equal(loginRes.data.canBootstrapCompany, false);
      assert.equal(loginRes.data.activeCompany?.id, TRIAL_COMPANY_ID);
      assert.equal(loginRes.data.activeCompany?.name, TRIAL_COMPANY_NAME);

      const rawSetCookie = loginRes.headers.get('set-cookie');
      assert(rawSetCookie && rawSetCookie.includes('HttpOnly'), 'Trial cookie must be HttpOnly');
      trialCookie = extractCookiePair(rawSetCookie);

      // Inspect workspace: opening pair (MP-041 Held + MP-043 Ready), Needs evidence (MP-042), clickable evidence, saved approval & override
      const wsRes = await apiJson<BusinessWorkspaceOverview>(
        srv.baseUrl,
        '/api/business/workspace',
        { cookie: trialCookie }
      );
      assert.equal(wsRes.status, 200);
      assert.equal(wsRes.data.company.id, TRIAL_COMPANY_ID);
      assert.equal(wsRes.data.invoices.length, 5);

      // Opening two invoices are the ₹23,600 Meera Paper Co. pair (MP-041 Held, MP-043 Ready)
      assert.equal(wsRes.data.invoices[0].extracted?.invoiceNumber, 'MP-041');
      assert.equal(wsRes.data.invoices[0].latestInvestigation?.status, 'HOLD_DUPLICATE_PAID');
      assert.equal(wsRes.data.invoices[0].latestInvestigation?.invoiceTotalPaise, 2_360_000);
      assert(
        (wsRes.data.invoices[0].latestInvestigation?.evidenceChain.length ?? 0) >= 4,
        'MP-041 must expose full clickable evidence chain (PO/DC/GRN/Prior Invoice/Allocation/UTR)'
      );

      assert.equal(wsRes.data.invoices[1].extracted?.invoiceNumber, 'MP-043');
      assert.equal(wsRes.data.invoices[1].latestInvestigation?.status, 'READY_FOR_PAYMENT_BATCH');
      assert.equal(wsRes.data.invoices[1].latestInvestigation?.invoiceTotalPaise, 2_360_000);

      // Includes Held, Ready, and Needs evidence states + saved approval & override with reason
      assert(wsRes.data.invoices.some((i) => i.latestInvestigation?.status === 'NEEDS_EVIDENCE'));
      assert(wsRes.data.books.priorInvoices.length >= 1, 'Trial books must include prior invoices');
      assert(wsRes.data.books.paymentAllocations.length >= 1, 'Trial books must include payment allocations');
      assert(wsRes.data.books.bankSettlements.length >= 1, 'Trial books must include bank settlements');
      assert(wsRes.data.auditHistory.some((d) => d.action === 'APPROVED_HOLD' || d.action === 'APPROVED_FOR_BATCH'));
      const savedOverride = wsRes.data.auditHistory.find((d) => d.action === 'OVERRIDDEN');
      assert(savedOverride && (savedOverride.reason?.length ?? 0) > 10, 'Trial must include a saved override with reason');

      // View seeded PDF bytes via authenticated private proxy
      const pdfRes = await fetch(`${srv.baseUrl}/api/business/invoices/INV-TRIAL-MP041/file`, {
        headers: { Cookie: trialCookie },
      });
      assert.equal(pdfRes.status, 200);
      assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
      assert.equal(pdfRes.headers.get('cache-control'), 'private, no-store');
      const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
      assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
      console.log('✓ Trial Explore 10: Valid trial login, seeded PDF stream, ₹23,600 Held/Ready pair, clickable evidence & saved override verified');
    }

    // 11. End-to-end read-only enforcement: direct approval, delete, upload, retry, import, bank edit, invite & company creation all denied (403)
    {
      const extractionCallsBefore = extractionCallCount;
      const beforeWs = await apiJson<BusinessWorkspaceOverview>(
        srv.baseUrl,
        '/api/business/workspace',
        { cookie: trialCookie }
      );
      const mp043Before = beforeWs.data.invoices.find((i) => i.id === 'INV-TRIAL-MP043')!;
      const decisionsBeforeCount = beforeWs.data.auditHistory.length;
      const invoicesBeforeCount = beforeWs.data.invoices.length;

      // Direct approval attempt -> 403 READ_ONLY_TRIAL
      const approveAttempt = await apiJson<{ code: string; error: string }>(
        srv.baseUrl,
        '/api/business/invoices/INV-TRIAL-MP043/decisions',
        {
          method: 'POST',
          cookie: trialCookie,
          body: {
            action: 'APPROVED_FOR_BATCH',
            reason: 'Unauthorized trial approval attempt',
            expectedInvestigationVersion: mp043Before.latestInvestigationVersion,
            expectedEvidenceFingerprint: mp043Before.latestEvidenceFingerprint,
          },
        }
      );
      assert.equal(approveAttempt.status, 403);
      assert.equal(approveAttempt.data.code, 'READ_ONLY_TRIAL');
      assert.equal(approveAttempt.data.error, 'Available to company members.');

      // Direct DELETE attempt -> 403 READ_ONLY_TRIAL
      const deleteAttempt = await apiJson<{ code: string; error: string }>(
        srv.baseUrl,
        '/api/business/invoices/INV-TRIAL-MP041',
        {
          method: 'DELETE',
          cookie: trialCookie,
        }
      );
      assert.equal(deleteAttempt.status, 403);
      assert.equal(deleteAttempt.data.code, 'READ_ONLY_TRIAL');

      // Direct invoice upload -> 403 READ_ONLY_TRIAL & ZERO Gemini extraction calls
      const uploadAttempt = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/invoices',
        {
          method: 'POST',
          cookie: trialCookie,
          body: {
            fileName: 'TrialBlockedUpload.pdf',
            dataBase64: SAMPLE_PDF_BYTES.toString('base64'),
          },
        }
      );
      assert.equal(uploadAttempt.status, 403);
      assert.equal(uploadAttempt.data.code, 'READ_ONLY_TRIAL');
      assert.equal(extractionCallCount, extractionCallsBefore, 'Trial viewer must NEVER trigger billable Gemini calls');

      // Direct retry, company create, invite, CSV commit, bank update -> all 403 READ_ONLY_TRIAL
      const retryAttempt = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/invoices/INV-TRIAL-MP041/retry',
        { method: 'POST', cookie: trialCookie }
      );
      assert.equal(retryAttempt.status, 403);
      assert.equal(retryAttempt.data.code, 'READ_ONLY_TRIAL');

      const createCompanyAttempt = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/companies',
        { method: 'POST', cookie: trialCookie, body: { name: 'Injected Company' } }
      );
      assert.equal(createCompanyAttempt.status, 403);
      assert.equal(createCompanyAttempt.data.code, 'READ_ONLY_TRIAL');

      const inviteAttempt = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/invitations',
        { method: 'POST', cookie: trialCookie, body: { email: 'hacker@example.com', role: 'ADMIN' } }
      );
      assert.equal(inviteAttempt.status, 403);
      assert.equal(inviteAttempt.data.code, 'READ_ONLY_TRIAL');

      const bankEditAttempt = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/suppliers/SUP-MEERA-01/bank',
        {
          method: 'PATCH',
          cookie: trialCookie,
          body: { approvedBankName: 'Fake Bank', approvedAccountLast4: '9999', approvedIfsc: 'HDFC0000123' },
        }
      );
      assert.equal(bankEditAttempt.status, 403);
      assert.equal(bankEditAttempt.data.code, 'READ_ONLY_TRIAL');

      // Verify records remained completely unchanged in PostgreSQL
      const afterWs = await apiJson<BusinessWorkspaceOverview>(
        srv.baseUrl,
        '/api/business/workspace',
        { cookie: trialCookie }
      );
      assert.equal(afterWs.data.auditHistory.length, decisionsBeforeCount);
      assert.equal(afterWs.data.invoices.length, invoicesBeforeCount);
      assert(afterWs.data.invoices.some((i) => i.id === 'INV-TRIAL-MP041'));
      console.log('✓ Trial Read-Only 11: Direct approval, delete, upload, retry, company create, invite & bank edit denied (403); DB and Gemini untouched');
    }

    // 12. Cross-company isolation: trial viewer cannot open real Company A's invoice/PDF by ID or switch company via header/query
    {
      const realInvById = await apiJson<{ error: string }>(
        srv.baseUrl,
        `/api/business/invoices/${sahyadriInvoice.id}`,
        { cookie: trialCookie }
      );
      assert.equal(realInvById.status, 404);

      const realPdfById = await fetch(
        `${srv.baseUrl}/api/business/invoices/${sahyadriInvoice.id}/file`,
        { headers: { Cookie: trialCookie } }
      );
      assert.equal(realPdfById.status, 404);

      const spoofHeader = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/workspace',
        { cookie: trialCookie, companyId: companyA.id }
      );
      assert.equal(spoofHeader.status, 403);
      assert.equal(spoofHeader.data.code, 'FORBIDDEN_COMPANY');

      const spoofQuery = await apiJson<{ code: string }>(
        srv.baseUrl,
        `/api/business/workspace?companyId=${encodeURIComponent(companyA.id)}`,
        { cookie: trialCookie }
      );
      assert.equal(spoofQuery.status, 403);
      assert.equal(spoofQuery.data.code, 'FORBIDDEN_COMPANY');
      console.log('✓ Trial Isolation 12: Trial viewer blocked from real company invoices/PDFs by ID (404) and company switching (403)');
    }

    // 13. Trial session expiry & explicit sign-out invalidation + real Google Owner member mutation still works
    {
      const trialDeletion = await apiJson<{ code: string }>(srv.baseUrl, '/api/business/me', {
        method: 'DELETE', cookie: trialCookie, body: { confirmAccountId: 'TRIAL-VIEWER' },
      });
      assert.equal(trialDeletion.status, 403);
      assert.equal(trialDeletion.data.code, 'READ_ONLY_TRIAL');

      // Sign out immediately revokes session
      const logoutRes = await apiJson<{ signedOut: boolean }>(
        srv.baseUrl,
        '/api/business/trial/logout',
        { method: 'POST', cookie: trialCookie }
      );
      assert.equal(logoutRes.status, 200);
      assert.equal(logoutRes.data.signedOut, true);

      const afterLogout = await apiJson<{ code: string }>(srv.baseUrl, '/api/business/me', {
        cookie: trialCookie,
      });
      assert.equal(afterLogout.status, 401);
      assert.equal(afterLogout.data.code, 'TRIAL_SESSION_EXPIRED');

      // Login again, then force-expire the session row in PostgreSQL and verify 401 expiry rejection
      const reloginRes = await apiJson<BusinessSessionInfo>(
        srv.baseUrl,
        '/api/business/trial/login',
        {
          method: 'POST',
          body: { username: trialUsername, password: trialPassword },
        }
      );
      assert.equal(reloginRes.status, 200);
      const expiringCookie = extractCookiePair(reloginRes.headers.get('set-cookie'));

      await srv.db.query(
        `UPDATE business_trial_sessions
         SET expires_at = NOW() - INTERVAL '1 minute'
         WHERE revoked_at IS NULL`
      );
      const afterExpiry = await apiJson<{ code: string }>(
        srv.baseUrl,
        '/api/business/workspace',
        { cookie: expiringCookie }
      );
      assert.equal(afterExpiry.status, 401);
      assert.equal(afterExpiry.data.code, 'TRIAL_SESSION_EXPIRED');

      // Real Google OWNER member (Alice) can still update supplier bank details and delete an invoice
      const bankUpdateOk = await apiJson<{ supplier: { approvedAccountLast4: string } }>(
        srv.baseUrl,
        '/api/business/suppliers/SUP-001/bank',
        {
          method: 'PATCH',
          token: 'token-alice-company-a',
          companyId: companyA.id,
          body: {
            approvedBankName: 'HDFC Bank',
            approvedAccountLast4: '4420',
            approvedIfsc: 'HDFC0000241',
          },
        }
      );
      assert.equal(bankUpdateOk.status, 200);
      assert.equal(bankUpdateOk.data.supplier.approvedAccountLast4, '4420');

      const deleteOk = await apiJson<{ deletedInvoiceId: string }>(
        srv.baseUrl,
        `/api/business/invoices/${sahyadriInvoice.id}`,
        {
          method: 'DELETE',
          token: 'token-alice-company-a',
          companyId: companyA.id,
        }
      );
      assert.equal(deleteOk.status, 200);
      assert.equal(deleteOk.data.deletedInvoiceId, sahyadriInvoice.id);
      console.log('✓ Trial Lifecycle & Google Continuity 13: Trial sign-out, session expiry (401), and real Google member bank-edit/delete workflow verified');
    }

    // 14. Account deletion leaves shared records accessible and reusing an email starts onboarding.
    const mePath = '/api/business/me';
    const alice = { token: 'token-alice-company-a' };
    const bob = { token: 'token-bob-company-a' };
    const previous = await apiJson<BusinessSessionInfo>(srv.baseUrl, mePath, alice);
    const confirmation = { method: 'DELETE', body: { confirmAccountId: previous.data.user.id } };
    const wrongUser = await apiJson(srv.baseUrl, mePath, { ...bob, ...confirmation });
    assert.equal(wrongUser.status, 409);
    const before = await apiJson<BusinessWorkspaceOverview>(srv.baseUrl, '/api/business/workspace', bob);
    assert.equal(before.status, 200);
    const deleted = await apiJson(srv.baseUrl, mePath, { ...alice, ...confirmation });
    assert.equal(deleted.status, 200);
    const after = await apiJson<BusinessWorkspaceOverview>(srv.baseUrl, '/api/business/workspace', bob);
    assert.equal(after.status, 200);
    assert.deepEqual(after.data.invoices.map(i => i.id), before.data.invoices.map(i => i.id));
    assert.equal(after.data.auditHistory.length, before.data.auditHistory.length);
    const fresh = await apiJson<BusinessSessionInfo>(srv.baseUrl, mePath, alice);
    assert.equal(fresh.status, 200);
    assert.notEqual(fresh.data.user.id, previous.data.user.id);
    assert.deepEqual(fresh.data.companies, []);
    assert.equal(fresh.data.activeCompany, null);
    assert.equal((await apiJson(srv.baseUrl, mePath, { ...alice, ...confirmation })).status, 409);
    console.log('ALL 14 PRIVATE BUSINESS & READ-ONLY TRIAL WORKSPACE SUITES PASSED.');
  } finally {
    await srv.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Business workspace test suite failed:', err);
  process.exit(1);
});
