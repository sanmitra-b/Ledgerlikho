import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createBusinessDatabase,
  isCloudSqlConfigured,
  runBusinessMigrations,
  type BusinessDatabase,
} from './server/business/db.ts';
import {
  createLocalPrivateStore,
  createPrivateObjectStore,
  type PrivateObjectStore,
} from './server/business/objectStorage.ts';
import { createBusinessRouter } from './server/business/router.ts';
import { seedTrialCompany } from './server/business/seedTrialCompany.ts';
import { extractInvoiceWithGemini, GeminiServiceError } from './server/geminiExtractor.ts';
import { SAMPLE_INVOICE_DESCRIPTORS, SYNTHETIC_COMPANY_BOOKS } from './server/ledgerData.ts';
import { reconcileExtractedInvoice } from './server/reconcileEngine.ts';
import { getSampleInvoicePdf } from './server/samplePdfGenerator.ts';
import type {
  CompanyBooksSnapshot,
  ExtractedInvoiceData,
  InvestigationResult,
  SessionMutationsState,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB limit for public demo
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

// Sliding-window rate limiter per IP for /api/investigate (sized for repeated "Run all 5 live" runs)
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const requestTimestampsByIp = new Map<string, number[]>();

// Bounded session-scoped evidence state (isolates Cases 2–5 ledger mutations per visitor session)
interface DemoSessionState {
  mutations: SessionMutationsState;
  updatedAt: number;
}

const DEFAULT_MUTATIONS: SessionMutationsState = {
  verifiedBankChange6621Added: false,
  grn312Removed: false,
  grn409Added: false,
  grn126Removed: false,
};

const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_ACTIVE_SESSIONS = 500;
const demoSessions = new Map<string, DemoSessionState>();

function sanitizeSessionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return cleaned.length >= 8 ? cleaned : null;
}

function getSessionIdFromRequest(req: Request): string | null {
  const fromHeader = sanitizeSessionId(req.headers['x-ledgerly-session-id']);
  if (fromHeader) return fromHeader;
  if (req.body && typeof req.body === 'object') {
    return sanitizeSessionId((req.body as Record<string, unknown>).sessionId);
  }
  return null;
}

function pruneDemoSessions(): void {
  const now = Date.now();
  for (const [key, state] of demoSessions.entries()) {
    if (now - state.updatedAt > SESSION_TTL_MS) {
      demoSessions.delete(key);
    }
  }
  while (demoSessions.size > MAX_ACTIVE_SESSIONS) {
    const oldestKey = demoSessions.keys().next().value;
    if (!oldestKey) break;
    demoSessions.delete(oldestKey);
  }
}

function getSessionMutations(sessionId: string | null): SessionMutationsState {
  if (!sessionId) return { ...DEFAULT_MUTATIONS };
  const existing = demoSessions.get(sessionId);
  if (!existing) return { ...DEFAULT_MUTATIONS };
  if (Date.now() - existing.updatedAt > SESSION_TTL_MS) {
    demoSessions.delete(sessionId);
    return { ...DEFAULT_MUTATIONS };
  }
  existing.updatedAt = Date.now();
  return { ...existing.mutations };
}

function updateSessionMutations(
  sessionId: string,
  patch: Partial<SessionMutationsState>
): SessionMutationsState {
  pruneDemoSessions();
  const prev = getSessionMutations(sessionId);
  const next: SessionMutationsState = {
    verifiedBankChange6621Added:
      typeof patch.verifiedBankChange6621Added === 'boolean'
        ? patch.verifiedBankChange6621Added
        : prev.verifiedBankChange6621Added,
    grn312Removed:
      typeof patch.grn312Removed === 'boolean' ? patch.grn312Removed : prev.grn312Removed,
    grn409Added:
      typeof patch.grn409Added === 'boolean' ? patch.grn409Added : prev.grn409Added,
    grn126Removed:
      typeof patch.grn126Removed === 'boolean' ? patch.grn126Removed : prev.grn126Removed,
  };
  demoSessions.set(sessionId, {
    mutations: next,
    updatedAt: Date.now(),
  });
  return next;
}

function getEffectiveBooksForSession(sessionId: string | null): CompanyBooksSnapshot {
  const m = getSessionMutations(sessionId);
  if (
    !m.verifiedBankChange6621Added &&
    !m.grn312Removed &&
    !m.grn409Added &&
    !m.grn126Removed
  ) {
    return SYNTHETIC_COMPANY_BOOKS;
  }

  let verifiedBankChanges = [...SYNTHETIC_COMPANY_BOOKS.verifiedBankChanges];
  let deliverySlips = [...SYNTHETIC_COMPANY_BOOKS.deliverySlips];
  let warehouseReceipts = [...SYNTHETIC_COMPANY_BOOKS.warehouseReceipts];

  // Case 2 Mutation: Add independently verified supplier bank-change record authorizing •••• 6621
  if (m.verifiedBankChange6621Added) {
    verifiedBankChanges = [
      ...verifiedBankChanges,
      {
        recordId: 'REC-VBC-209',
        recordType: 'VERIFIED_BANK_CHANGE',
        supplierId: 'SUP-BHARAT-02',
        supplierName: 'Bharat Strapping & Tapes',
        previousAccountLast4: '8842',
        newApprovedAccountLast4: '6621',
        newApprovedAccountMasked: '•••• 6621',
        newBankName: 'Axis Bank',
        newIfsc: 'UTIB0000194',
        verifiedDate: '2026-11-24',
        verifiedBy: 'Asha Rao & Rajesh Nair (Finance Controller)',
        verificationMethod:
          'Verified via outbound phone callback to supplier master number +91-80-2839-4410 and signed cancelled cheque',
      },
    ];
  }

  // Case 3 Mutation: Remove warehouse inspection record GRN-312 (while DC-312 & GSTR-2B REC-GST-312 remain)
  if (m.grn312Removed) {
    warehouseReceipts = warehouseReceipts.filter((r) => r.grnNumber !== 'GRN-312');
  }

  // Case 4 Mutation: Add valid receipt GRN-409 for remaining 20 cartons on PO-7012 (matching supplier, PO, and item)
  if (m.grn409Added) {
    deliverySlips = [
      ...deliverySlips,
      {
        recordId: 'REC-DC-409',
        recordType: 'DELIVERY_SLIP',
        deliverySlipNumber: 'DC-409',
        deliveryDate: '2026-11-23',
        supplierId: 'SUP-NANDI-04',
        supplierName: 'Nandi Kraft & Partitions',
        poReference: 'PO-7012',
        itemDescription: 'Die-Cut Corrugated Box Partitions',
        unitLabel: 'cartons',
        deliveredQuantityCartons: 20,
        vehicleNumber: 'KA-52-N-1094',
      },
    ];
    warehouseReceipts = [
      ...warehouseReceipts,
      {
        recordId: 'REC-GRN-409',
        recordType: 'WAREHOUSE_RECEIPT',
        grnNumber: 'GRN-409',
        receiptDate: '2026-11-23',
        poReference: 'PO-7012',
        deliverySlipReference: 'DC-409',
        supplierId: 'SUP-NANDI-04',
        supplierName: 'Nandi Kraft & Partitions',
        itemDescription: 'Die-Cut Corrugated Box Partitions',
        unitLabel: 'cartons',
        deliveredQuantityCartons: 20,
        acceptedQuantityCartons: 20,
        rejectedQuantityCartons: 0,
        inspectionStatus: 'ACCEPTED',
        inspectedBy: 'Ramesh Gowda (Stores In-Charge)',
        warehouseLocation: 'Peenya Shed B — Bay 05',
      },
    ];
  }

  // Case 5 Mutation: Remove warehouse receipt GRN-126
  if (m.grn126Removed) {
    warehouseReceipts = warehouseReceipts.filter((r) => r.grnNumber !== 'GRN-126');
  }

  return {
    ...SYNTHETIC_COMPANY_BOOKS,
    verifiedBankChanges,
    deliverySlips,
    warehouseReceipts,
  };
}

interface ReconcileContextInput {
  key?: string;
  extracted?: ExtractedInvoiceData;
  sourceFileName?: string;
  sourceMimeType?: string;
  modelUsed?: string;
  geminiLatencyMs?: number;
}

function runReconcileFromContext(
  ctx: ReconcileContextInput,
  effectiveBooks: CompanyBooksSnapshot
): InvestigationResult | null {
  if (!ctx || !ctx.extracted || typeof ctx.extracted !== 'object') {
    return null;
  }
  const started = Date.now();
  return reconcileExtractedInvoice({
    extracted: ctx.extracted,
    books: effectiveBooks,
    sourceFileName:
      typeof ctx.sourceFileName === 'string' && ctx.sourceFileName.trim()
        ? ctx.sourceFileName.trim().slice(0, 120)
        : 'Invoice.pdf',
    sourceMimeType:
      typeof ctx.sourceMimeType === 'string' ? ctx.sourceMimeType : 'application/pdf',
    modelUsed: typeof ctx.modelUsed === 'string' ? ctx.modelUsed : 'gemini-4-hydrogen',
    geminiLatencyMs: typeof ctx.geminiLatencyMs === 'number' ? ctx.geminiLatencyMs : 0,
    totalLatencyMs: Date.now() - started,
  });
}

function checkInvestigateRateLimit(ipKey: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const recent = (requestTimestampsByIp.get(ipKey) ?? []).filter((t) => t > windowStart);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    requestTimestampsByIp.set(ipKey, recent);
    return false;
  }
  recent.push(now);
  requestTimestampsByIp.set(ipKey, recent);
  return true;
}

function detectMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio iframe & Cloud Run public URL
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Allow up to 8 MB JSON payload so 5 MB binary PDFs/images encoded as base64 pass cleanly
  app.use(express.json({ limit: '8mb' }));

  // Private Business Workspace (Cloud SQL for PostgreSQL + private GCS; lazy local PGlite when unprovisioned)
  let activeDb: BusinessDatabase = createBusinessDatabase();
  const businessDb: BusinessDatabase = {
    get backend() {
      return activeDb.backend;
    },
    query: (text, params) => activeDb.query(text, params),
    exec: (sqlText) => activeDb.exec(sqlText),
    transaction: (fn) => activeDb.transaction(fn),
    close: () => activeDb.close(),
  };

  let activeObjectStore: PrivateObjectStore = createPrivateObjectStore();
  const privateObjectStore: PrivateObjectStore = {
    get backend() {
      return activeObjectStore.backend;
    },
    get bucketName() {
      return activeObjectStore.bucketName;
    },
    putPrivateObject: (params) => activeObjectStore.putPrivateObject(params),
    getPrivateObject: (ref) => activeObjectStore.getPrivateObject(ref),
    hasPrivateObject: (ref) => activeObjectStore.hasPrivateObject(ref),
    deletePrivateObject: (ref) => activeObjectStore.deletePrivateObject(ref),
  };

  let localBootstrapPromise: Promise<unknown> | null = null;
  app.use('/api/business', async (req: Request, res: Response, next: NextFunction) => {
    // /config only reads non-secret runtime flags and must never be blocked by DB/GCS bootstrap
    if (req.method === 'GET' && req.path === '/config') {
      next();
      return;
    }
    const isDev = process.env.NODE_ENV !== 'production';
    if (!isCloudSqlConfigured() || isDev) {
      try {
        if (!localBootstrapPromise) {
          localBootstrapPromise = (async () => {
            try {
              await runBusinessMigrations(businessDb);
            } catch (dbErr) {
              // In local preview (e.g., AI Studio sandbox without Cloud SQL Auth Proxy socket),
              // fall back to local PGlite while keeping production strictly on Cloud SQL.
              if (isDev && activeDb.backend === 'cloud-sql-postgres') {
                console.warn(
                  'Cloud SQL PostgreSQL unreachable in local development preview; falling back to local PGlite PostgreSQL for dev preview.'
                );
                const failedDb = activeDb;
                activeDb = createBusinessDatabase({ forceLocalPglite: true });
                void failedDb.close().catch(() => {});
                await runBusinessMigrations(businessDb);
              } else {
                throw dbErr;
              }
            }

            if (isDev) {
              try {
                await seedTrialCompany({
                  db: businessDb,
                  objectStore: privateObjectStore,
                });
              } catch (seedErr) {
                // In local preview (e.g., AI Studio sandbox without GCP ADC), fall back to local private object store
                if (activeObjectStore.backend === 'gcs') {
                  console.warn(
                    'GCS bucket unreachable in local development preview; falling back to local private object store for dev preview.'
                  );
                  activeObjectStore = createLocalPrivateStore();
                  await seedTrialCompany({
                    db: businessDb,
                    objectStore: privateObjectStore,
                  });
                } else {
                  throw seedErr;
                }
              }
            }
          })().catch((err) => {
            localBootstrapPromise = null;
            throw err;
          });
        }
        await localBootstrapPromise;
      } catch (err) {
        console.error('Local business database initialization error:', err);
        res.status(503).json({ error: 'Business workspace database is unavailable.' });
        return;
      }
    }
    next();
  });
  app.use(
    '/api/business',
    createBusinessRouter({
      db: businessDb,
      objectStore: privateObjectStore,
    })
  );

  // Health & public runtime check
  app.get('/api/health', (_req: Request, res: Response) => {
    const hasApiKey = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim().length > 0 &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({
      status: 'ok',
      service: 'ledgerly',
      configuredModel: (process.env.GEMINI_MODEL || '').trim() || 'gemini-4-hydrogen',
      geminiKeyConfigured: hasApiKey,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      publicAccess: true,
    });
  });

  // Synthetic company books & sample descriptors (session-aware for Cases 2–5 toggles)
  app.get('/api/books', (req: Request, res: Response) => {
    const sessionId = getSessionIdFromRequest(req);
    const sessionState = getSessionMutations(sessionId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      books: getEffectiveBooksForSession(sessionId),
      samples: SAMPLE_INVOICE_DESCRIPTORS,
      sessionState,
    });
  });

  // Unified session-scoped ledger mutations endpoint for Cases 2–5
  app.post('/api/session/mutations', (req: Request, res: Response) => {
    const sessionId = getSessionIdFromRequest(req);
    if (!sessionId) {
      res.status(400).json({ error: 'Missing valid X-Ledgerly-Session-Id header.' });
      return;
    }

    const rawPatch =
      req.body && typeof req.body.mutations === 'object' && req.body.mutations !== null
        ? (req.body.mutations as Partial<SessionMutationsState>)
        : {};
    const sessionState = updateSessionMutations(sessionId, rawPatch);
    const effectiveBooks = getEffectiveBooksForSession(sessionId);

    const singleInvestigation = req.body?.reconcileContext
      ? runReconcileFromContext(req.body.reconcileContext as ReconcileContextInput, effectiveBooks)
      : null;

    const batchResults: Record<string, InvestigationResult> = {};
    if (Array.isArray(req.body?.reconcileContexts)) {
      for (const item of req.body.reconcileContexts as ReconcileContextInput[]) {
        if (item && typeof item.key === 'string') {
          const r = runReconcileFromContext(item, effectiveBooks);
          if (r) {
            batchResults[item.key] = r;
          }
        }
      }
    }

    res.json({
      sessionState,
      books: effectiveBooks,
      investigation: singleInvestigation,
      reconciledByKey: batchResults,
    });
  });

  // Backward-compatible Case 5 GRN-126 session endpoint
  app.post('/api/session/grn126', (req: Request, res: Response) => {
    const sessionId = getSessionIdFromRequest(req);
    if (!sessionId) {
      res.status(400).json({ error: 'Missing valid X-Ledgerly-Session-Id header.' });
      return;
    }

    const grn126Removed = Boolean(req.body?.grn126Removed);
    const sessionState = updateSessionMutations(sessionId, { grn126Removed });
    const effectiveBooks = getEffectiveBooksForSession(sessionId);
    const investigation = req.body?.reconcileContext
      ? runReconcileFromContext(req.body.reconcileContext as ReconcileContextInput, effectiveBooks)
      : null;

    res.json({
      grn126Removed: sessionState.grn126Removed,
      sessionState,
      books: effectiveBooks,
      ...(investigation ? { investigation } : {}),
    });
  });

  // Reset all session-scoped evidence mutations back to baseline books
  app.post('/api/session/reset', (req: Request, res: Response) => {
    const sessionId = getSessionIdFromRequest(req);
    if (sessionId) {
      demoSessions.delete(sessionId);
    }
    res.json({
      grn126Removed: false,
      sessionState: { ...DEFAULT_MUTATIONS },
      books: SYNTHETIC_COMPANY_BOOKS,
    });
  });

  // Pure-ASCII JSON base64 sample PDF endpoint
  app.get('/api/samples/:sampleId/json', async (req: Request, res: Response) => {
    try {
      const sampleId = String(req.params.sampleId || '').replace(/[^a-zA-Z0-9-]/g, '');
      const pdf = await getSampleInvoicePdf(sampleId);
      if (!pdf) {
        res.status(404).json({ error: `Unknown sample invoice "${sampleId}".` });
        return;
      }

      const buf = Buffer.from(pdf.bytes);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        sampleId,
        fileName: pdf.fileName,
        mimeType: 'application/pdf',
        byteLength: buf.byteLength,
        base64: buf.toString('base64'),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate sample PDF';
      res.status(500).json({ error: msg });
    }
  });

  // Direct binary PDF endpoint
  app.get('/api/samples/:sampleId/pdf', async (req: Request, res: Response) => {
    try {
      const sampleId = String(req.params.sampleId || '').replace(/[^a-zA-Z0-9-]/g, '');
      const pdf = await getSampleInvoicePdf(sampleId);
      if (!pdf) {
        res.status(404).json({ error: `Unknown sample invoice "${sampleId}".` });
        return;
      }

      const buf = Buffer.from(pdf.bytes);
      const forceDownload = req.query.download === '1';
      res.status(200);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(buf.byteLength));
      res.setHeader(
        'Content-Disposition',
        `${forceDownload ? 'attachment' : 'inline'}; filename="${pdf.fileName}"`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.end(buf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate sample PDF';
      res.status(500).json({ error: msg });
    }
  });

  // Unified invoice investigation endpoint (accepts both JSON base64 and multipart/form-data identically)
  app.post(
    '/api/investigate',
    (req: Request, res: Response, next: NextFunction) => {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkInvestigateRateLimit(clientIp)) {
        res.status(429).json({
          error:
            'Too many invoice investigations from this connection. Please wait up to 60 seconds and try again.',
          retryable: true,
        });
        return;
      }

      const contentType = (req.headers['content-type'] || '').toLowerCase();
      if (contentType.includes('application/json')) {
        next();
        return;
      }

      upload.single('invoice')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
              error: 'Invoice file exceeds the 5 MB demo limit. Upload a PDF, PNG, or JPEG under 5 MB.',
              retryable: false,
            });
            return;
          }
          res.status(400).json({
            error: `Upload error: ${err.message}`,
            retryable: false,
          });
          return;
        }
        if (err) {
          res.status(400).json({
            error: 'Could not parse uploaded invoice file.',
            retryable: false,
          });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      const requestStartedAt = Date.now();
      const sessionId = getSessionIdFromRequest(req);

      let rawBuffer: Buffer | null = null;
      let originalName = 'uploaded-invoice';

      if (req.file && req.file.buffer) {
        rawBuffer = req.file.buffer;
        originalName = req.file.originalname || originalName;
      } else if (req.body && typeof req.body.dataBase64 === 'string') {
        try {
          rawBuffer = Buffer.from(req.body.dataBase64, 'base64');
          if (typeof req.body.fileName === 'string' && req.body.fileName.trim()) {
            originalName = req.body.fileName.trim();
          }
        } catch {
          res.status(400).json({
            error: 'Malformed base64 document payload.',
            retryable: false,
          });
          return;
        }
      }

      if (!rawBuffer || rawBuffer.length === 0) {
        res.status(400).json({
          error: 'No invoice file received. Please select a PDF, PNG, or JPEG invoice.',
          retryable: false,
        });
        return;
      }

      if (rawBuffer.length > MAX_UPLOAD_BYTES) {
        res.status(413).json({
          error: 'Invoice file exceeds the 5 MB demo limit. Upload a PDF, PNG, or JPEG under 5 MB.',
          retryable: false,
        });
        return;
      }

      const detectedMime = detectMimeFromMagicBytes(rawBuffer);

      if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
        res.status(415).json({
          error:
            'Unsupported file format. Please supply a valid PDF, PNG, or JPEG invoice document.',
          retryable: false,
        });
        return;
      }

      const safeFileName = path
        .basename(originalName)
        .replace(/[^\w.\-() ]/g, '_')
        .slice(0, 120);

      try {
        const { extracted, modelUsed, geminiLatencyMs } = await extractInvoiceWithGemini({
          fileBuffer: rawBuffer,
          mimeType: detectedMime,
        });

        const totalLatencyMs = Date.now() - requestStartedAt;
        const effectiveBooks = getEffectiveBooksForSession(sessionId);
        const result = reconcileExtractedInvoice({
          extracted,
          books: effectiveBooks,
          sourceFileName: safeFileName,
          sourceMimeType: detectedMime,
          modelUsed,
          geminiLatencyMs,
          totalLatencyMs,
        });

        res.json({
          investigation: result,
          sessionState: getSessionMutations(sessionId),
        });
      } catch (err) {
        if (err instanceof GeminiServiceError) {
          res.status(err.statusCode).json({
            error: err.message,
            retryable: err.retryable,
          });
          return;
        }
        res.status(502).json({
          error:
            'Ledgerly could not complete document analysis right now. Please retry the investigation.',
          retryable: true,
        });
      }
    }
  );

  // Serve frontend: Vite middleware in development, compiled dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    } else {
      app.get('*', (_req: Request, res: Response) => {
        res.status(503).send('Frontend build not found. Run npm run build before starting in production.');
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Ledgerly server listening on http://0.0.0.0:${port} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
