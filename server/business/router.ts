import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import type {
  BusinessActorRole,
  BusinessAuthMode,
  BusinessCompanySummary,
  BusinessSessionInfo,
  BusinessUserProfile,
  BusinessWorkspaceConfig,
  CsvImportKind,
} from '../../src/shared/businessTypes.ts';
import type { HumanDecisionAction } from '../../src/shared/types.ts';
import { extractInvoiceWithGemini } from '../geminiExtractor.ts';
import {
  AuthVerificationError,
  createGoogleIdTokenVerifier,
  getConfiguredGoogleClientId,
  type GoogleTokenVerifier,
} from './auth.ts';
import { CSV_TEMPLATES, validateAndPreviewCsv } from './csvImport.ts';
import { isCloudSqlConfigured, type BusinessDatabase } from './db.ts';
import { isGcsBucketConfigured, type PrivateObjectStore } from './objectStorage.ts';
import {
  buildCompanyBooksSnapshot,
  BusinessDomainError,
  canUserBootstrapCompany,
  commitCompanyCsvImport,
  createCompanyForUser,
  createTrialSession,
  deleteBusinessAccount,
  deleteCompanyInvoice,
  findActiveTrialSessionByTokenHash,
  getCompanyInvoiceById,
  getTrialCompanySummary,
  inviteTeammateToCompany,
  listCompanyAuditHistory,
  listCompanyInvoices,
  listCompanyMembersAndInvitations,
  recordBusinessApprovalDecision,
  retryBusinessInvoiceExtraction,
  revokeTrialSessionByTokenHash,
  updateSupplierBankDetails,
  uploadAndInvestigateBusinessInvoice,
  upsertGoogleUserAndResolveCompanies,
  type InvoiceExtractorFn,
} from './repository.ts';
import {
  buildClearTrialSessionCookie,
  buildTrialSessionCookie,
  createTrialLoginRateLimiter,
  generateTrialSessionToken,
  getConfiguredTrialCredentials,
  getTrialConfigIssue,
  hashTrialSessionToken,
  isSecureCookieContext,
  isTrialSignInConfigured,
  parseCookieHeader,
  TRIAL_DEV_PREVIEW_HEADER,
  TRIAL_SESSION_COOKIE_NAME,
  TRIAL_SESSION_TTL_SECONDS,
  verifyTrialPassword,
  verifyTrialUsername,
  type TrialAuthOptions,
} from './trialAuth.ts';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

interface BusinessAuthRequest extends Request {
  authMode?: BusinessAuthMode;
  actorRole?: BusinessActorRole | null;
  isReadOnly?: boolean;
  sessionExpiresAt?: string | null;
  authUser?: BusinessUserProfile;
  authCompanies?: BusinessCompanySummary[];
  trialCompany?: BusinessCompanySummary;
  activeCompany?: BusinessCompanySummary;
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

function isCsvImportKind(raw: unknown): raw is CsvImportKind {
  return raw === 'suppliers' || raw === 'receipts' || raw === 'purchase_orders';
}

function hasValidSameOriginOrHeader(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.trim().length > 0) {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = (
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '') ||
      (typeof req.headers.host === 'string' ? req.headers.host.trim() : '')
    ).toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

function extractTrialSessionToken(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const fromCookie = cookies[TRIAL_SESSION_COOKIE_NAME];
  if (fromCookie && fromCookie.trim().length > 0) {
    return fromCookie.trim();
  }
  // In production, trial sessions are strictly HttpOnly cookie only.
  // In local dev / AI Studio preview iframes where browsers may block cross-site cookies,
  // allow the in-memory-only fallback header backed by the exact same hashed DB session.
  if (process.env.NODE_ENV !== 'production') {
    const fromHeader = req.headers[TRIAL_DEV_PREVIEW_HEADER];
    if (typeof fromHeader === 'string' && fromHeader.trim().length > 0) {
      return fromHeader.trim();
    }
  }
  return null;
}

const businessUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export interface BusinessRouterDeps {
  db: BusinessDatabase;
  objectStore: PrivateObjectStore;
  verifyToken?: GoogleTokenVerifier;
  extractInvoice?: InvoiceExtractorFn;
  trialAuth?: TrialAuthOptions;
}

export function createBusinessRouter(deps: BusinessRouterDeps): express.Router {
  const router = express.Router();
  const verifyToken = deps.verifyToken ?? createGoogleIdTokenVerifier();
  const extractInvoice = deps.extractInvoice ?? extractInvoiceWithGemini;
  const trialRateLimiter = createTrialLoginRateLimiter({
    maxFailures: deps.trialAuth?.rateLimitMaxFailures,
    windowMs: deps.trialAuth?.rateLimitWindowMs,
  });

  const handleRouteError = async (
    res: Response,
    err: unknown,
    companyId?: string,
    invoiceId?: string
  ) => {
    if (err instanceof AuthVerificationError) {
      res.status(err.statusCode).json({ error: err.message, code: 'AUTH_ERROR' });
      return;
    }
    if (err instanceof BusinessDomainError) {
      let latestInvoice = undefined;
      if (err.code === 'STALE_INVESTIGATION' && companyId && invoiceId) {
        latestInvoice = (await getCompanyInvoiceById(deps.db, companyId, invoiceId)) ?? undefined;
      }
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        ...(err.details ? err.details : {}),
        ...(latestInvoice ? { latestInvoice } : {}),
      });
      return;
    }
    console.error('Business route error:', err);
    res.status(500).json({ error: 'An unexpected error occurred in the business workspace.' });
  };

  // Public non-secret configuration endpoint for Business Sign-In UI (never leaks credentials)
  router.get('/config', (_req: Request, res: Response) => {
    const trialConfigIssue = getTrialConfigIssue(deps.trialAuth);
    const payload: BusinessWorkspaceConfig = {
      googleClientId: getConfiguredGoogleClientId(),
      trialSignInAvailable: isTrialSignInConfigured(deps.trialAuth),
      trialConfigIssue,
      storageBackend: deps.objectStore.backend,
      databaseBackend: deps.db.backend,
      gcsBucketConfigured: isGcsBucketConfigured(),
      cloudSqlConfigured: isCloudSqlConfigured(),
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  });

  // Trial Company Sign-In: strictly validates server-only credentials, rate-limits failures,
  // stays strictly read-only on company data (never auto-seeds during login), and issues an
  // expiring 2-hour HttpOnly cookie backed by a hashed token in PostgreSQL.
  router.post('/trial/login', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const configured = getConfiguredTrialCredentials(deps.trialAuth);
    if (!configured) {
      const issue = getTrialConfigIssue(deps.trialAuth);
      res.status(503).json({
        error:
          issue === 'invalid_hash_format'
            ? 'TRIAL_PASSWORD_HASH must be a salted scrypt hash (starting with scrypt$...), not a plaintext password. Generate it with `npm run business:hash-trial-password`.'
            : 'Trial company sign-in is not configured on this server. Set TRIAL_USERNAME and TRIAL_PASSWORD_HASH.',
        code: 'TRIAL_NOT_CONFIGURED',
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateState = trialRateLimiter.check(clientIp);
    if (!rateState.allowed) {
      res.setHeader('Retry-After', String(rateState.retryAfterSeconds));
      res.status(429).json({
        error: `Too many failed trial sign-in attempts. Please try again in ${Math.ceil(rateState.retryAfterSeconds / 60)} minute(s).`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: rateState.retryAfterSeconds,
      });
      return;
    }

    const providedUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const providedPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    const usernameMatches =
      providedUsername.trim().length > 0 &&
      verifyTrialUsername(providedUsername, configured.username);
    const passwordMatches =
      providedPassword.length > 0 &&
      verifyTrialPassword(providedPassword, configured.passwordHash);

    if (!usernameMatches || !passwordMatches) {
      trialRateLimiter.recordFailure(clientIp);
      res.status(401).json({
        error: 'Invalid trial username or password.',
        code: 'INVALID_TRIAL_CREDENTIALS',
      });
      return;
    }

    try {
      // Strictly read-only: login never seeds or modifies company records.
      const trialCompany = await getTrialCompanySummary(deps.db);
      if (!trialCompany) {
        res.status(503).json({
          error:
            'The trial company workspace is not seeded yet. Run `npm run business:seed-trial` on the server.',
          code: 'TRIAL_NOT_SEEDED',
        });
        return;
      }

      trialRateLimiter.clear(clientIp);

      const ttlSeconds = deps.trialAuth?.sessionTtlSeconds ?? TRIAL_SESSION_TTL_SECONDS;
      const rawToken = generateTrialSessionToken();
      const tokenHash = hashTrialSessionToken(rawToken);
      const created = await createTrialSession(deps.db, {
        tokenHash,
        username: configured.username,
        companyId: trialCompany.id,
        ttlSeconds,
      });

      const secure = isSecureCookieContext(req);
      res.setHeader('Set-Cookie', buildTrialSessionCookie(rawToken, ttlSeconds, secure));

      const sessionPayload: BusinessSessionInfo = {
        user: {
          id: 'TRIAL-VIEWER',
          email: configured.username,
          displayName: 'Trial Visitor',
        },
        companies: [trialCompany],
        activeCompany: trialCompany,
        canBootstrapCompany: false,
        authMode: 'trial',
        role: 'trial_viewer',
        isReadOnly: true,
        sessionExpiresAt: created.expiresAt,
        ...(process.env.NODE_ENV !== 'production' ? { devPreviewSessionToken: rawToken } : {}),
      };
      res.status(200).json(sessionPayload);
    } catch (err) {
      await handleRouteError(res, err);
    }
  });

  // Trial Company Sign-Out: revokes the session token in PostgreSQL and clears the HttpOnly cookie
  router.post('/trial/logout', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!hasValidSameOriginOrHeader(req)) {
      res.status(403).json({ error: 'Cross-origin sign-out blocked.', code: 'CSRF_BLOCKED' });
      return;
    }

    const rawToken = extractTrialSessionToken(req);
    try {
      if (rawToken) {
        await revokeTrialSessionByTokenHash(deps.db, hashTrialSessionToken(rawToken));
      }
      const secure = isSecureCookieContext(req);
      res.setHeader('Set-Cookie', buildClearTrialSessionCookie(secure));
      res.status(200).json({ signedOut: true });
    } catch (err) {
      await handleRouteError(res, err);
    }
  });

  // Strict server-side authentication for EVERY business workspace route:
  // Accepts either a verified Google ID token (Bearer) OR a server-validated, non-expired
  // read-only trial session cookie. X-Ledgerly-Session-Id is intentionally ignored here.
  const requireBusinessAuth = async (
    req: BusinessAuthRequest,
    res: Response,
    next: NextFunction
  ) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.slice('Bearer '.length).trim();
      try {
        const identity = await verifyToken(idToken);
        const { user, companies } = await upsertGoogleUserAndResolveCompanies(deps.db, identity);
        req.authMode = 'google';
        req.isReadOnly = false;
        req.sessionExpiresAt = null;
        req.authUser = user;
        req.authCompanies = companies;
        req.actorRole = companies[0]?.role ?? null;
        next();
      } catch (err) {
        await handleRouteError(res, err);
      }
      return;
    }

    const trialCookieToken = extractTrialSessionToken(req);
    if (trialCookieToken) {
      try {
        const session = await findActiveTrialSessionByTokenHash(
          deps.db,
          hashTrialSessionToken(trialCookieToken)
        );
        if (!session) {
          const secure = isSecureCookieContext(req);
          res.setHeader('Set-Cookie', buildClearTrialSessionCookie(secure));
          res.status(401).json({
            error: 'Your trial company session has expired or been signed out. Please sign in again.',
            code: 'TRIAL_SESSION_EXPIRED',
          });
          return;
        }

        req.authMode = 'trial';
        req.actorRole = 'trial_viewer';
        req.isReadOnly = true;
        req.sessionExpiresAt = session.expiresAt;
        req.authUser = {
          id: 'TRIAL-VIEWER',
          email: session.username,
          displayName: 'Trial Visitor',
        };
        req.authCompanies = [session.company];
        req.trialCompany = session.company;
        next();
        return;
      } catch (err) {
        await handleRouteError(res, err);
        return;
      }
    }

    res.status(401).json({
      error: 'Sign in with Google or open the read-only trial company to access the Business workspace.',
      code: 'AUTH_REQUIRED',
    });
  };

  // Verify company membership on the server for every company-scoped business route.
  // For trial_viewer sessions, company scope is derived strictly on the server and cannot be overridden.
  const requireCompanyMembership = (
    req: BusinessAuthRequest,
    res: Response,
    next: NextFunction
  ) => {
    const requestedCompanyId =
      (typeof req.headers['x-ledgerly-company-id'] === 'string'
        ? req.headers['x-ledgerly-company-id'].trim()
        : '') ||
      (typeof req.query.companyId === 'string' ? req.query.companyId.trim() : '');

    if (req.authMode === 'trial') {
      if (!req.trialCompany) {
        res.status(403).json({
          error: 'Trial company session is not scoped to a valid trial company.',
          code: 'FORBIDDEN_COMPANY',
        });
        return;
      }
      if (requestedCompanyId && requestedCompanyId !== req.trialCompany.id) {
        res.status(403).json({
          error: 'Trial sessions are scoped exclusively to the read-only trial company.',
          code: 'FORBIDDEN_COMPANY',
        });
        return;
      }
      req.activeCompany = req.trialCompany;
      req.actorRole = 'trial_viewer';
      next();
      return;
    }

    const companies = req.authCompanies ?? [];
    if (companies.length === 0) {
      res.status(403).json({
        error: 'You are not currently a member of any company workspace. Ask a company admin for an invite.',
        code: 'NO_COMPANY_MEMBERSHIP',
      });
      return;
    }

    if (requestedCompanyId) {
      const matched = companies.find((c) => c.id === requestedCompanyId);
      if (!matched) {
        res.status(403).json({
          error: 'Access denied: you are not a member of the requested company workspace.',
          code: 'FORBIDDEN_COMPANY',
        });
        return;
      }
      req.activeCompany = matched;
      req.actorRole = matched.role;
      next();
      return;
    }

    req.activeCompany = companies[0];
    req.actorRole = companies[0].role;
    next();
  };

  // Enforces end-to-end read-only isolation for trial_viewer sessions before any file I/O,
  // DB mutation, or billable Gemini call can execute.
  const requireWritableCompanyMember = (
    req: BusinessAuthRequest,
    res: Response,
    next: NextFunction
  ) => {
    if (
      req.authMode !== 'google' ||
      req.isReadOnly ||
      req.actorRole === 'trial_viewer' ||
      req.activeCompany?.role === 'trial_viewer' ||
      req.activeCompany?.isTrial
    ) {
      res.status(403).json({
        error: 'Available to company members.',
        code: 'READ_ONLY_TRIAL',
      });
      return;
    }
    next();
  };

  router.get('/me', requireBusinessAuth, (req: BusinessAuthRequest, res: Response) => {
    const user = req.authUser!;
    const companies = req.authCompanies ?? [];
    const requestedCompanyId =
      typeof req.headers['x-ledgerly-company-id'] === 'string'
        ? req.headers['x-ledgerly-company-id'].trim()
        : '';

    const activeCompany =
      req.authMode === 'trial'
        ? (req.trialCompany ?? null)
        : ((requestedCompanyId ? companies.find((c) => c.id === requestedCompanyId) : null) ??
          companies[0] ??
          null);

    const payload: BusinessSessionInfo = {
      user,
      companies,
      activeCompany,
      canBootstrapCompany:
        req.authMode === 'google' ? canUserBootstrapCompany(user.email, companies.length) : false,
      authMode: req.authMode ?? 'google',
      role: req.authMode === 'trial' ? 'trial_viewer' : (activeCompany?.role ?? null),
      isReadOnly: Boolean(req.isReadOnly || req.authMode === 'trial'),
      sessionExpiresAt: req.sessionExpiresAt ?? null,
    };

    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  });

  router.delete('/me', requireBusinessAuth, requireWritableCompanyMember, async (req: BusinessAuthRequest, res: Response) => {
    const user = req.authUser!;
    if (req.body?.confirmAccountId !== user.id) {
      res.status(409).json({ error: 'Your account has changed. Sign in again before deleting it.' });
      return;
    }
    try {
      await deleteBusinessAccount(deps.db, user);
      res.json({ deleted: true });
    } catch (err) {
      await handleRouteError(res, err);
    }
  });

  router.post(
    '/companies',
    requireBusinessAuth,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const name = typeof req.body?.name === 'string' ? req.body.name : '';
        const location = typeof req.body?.location === 'string' ? req.body.location : '';
        const company = await createCompanyForUser(deps.db, req.authUser!, { name, location });
        res.status(201).json({ company });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.get(
    '/workspace',
    requireBusinessAuth,
    requireCompanyMembership,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const company = req.activeCompany!;
        const user = req.authUser!;
        const [books, invoices, auditHistory, team] = await Promise.all([
          buildCompanyBooksSnapshot(deps.db, company, user.displayName),
          listCompanyInvoices(deps.db, company.id),
          listCompanyAuditHistory(deps.db, company.id),
          listCompanyMembersAndInvitations(deps.db, company.id),
        ]);

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          company,
          books,
          invoices,
          auditHistory,
          members: team.members,
          invitations: team.invitations,
        });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/invitations',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const email = typeof req.body?.email === 'string' ? req.body.email : '';
        const rawRole = typeof req.body?.role === 'string' ? req.body.role.toUpperCase() : 'REVIEWER';
        const role: 'ADMIN' | 'REVIEWER' = rawRole === 'ADMIN' ? 'ADMIN' : 'REVIEWER';
        const invitation = await inviteTeammateToCompany(
          deps.db,
          req.activeCompany!,
          req.authUser!,
          email,
          role
        );
        res.status(201).json({ invitation });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.get(
    '/imports/templates/:kind',
    requireBusinessAuth,
    requireCompanyMembership,
    (req: BusinessAuthRequest, res: Response) => {
      const kind = req.params.kind;
      if (!isCsvImportKind(kind)) {
        res.status(400).json({ error: 'Unknown CSV template type.' });
        return;
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="ledgerlikho-${kind}-template.csv"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(CSV_TEMPLATES[kind]);
    }
  );

  router.post(
    '/imports/preview',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    (req: BusinessAuthRequest, res: Response) => {
      const kind = req.body?.kind;
      const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
      if (!isCsvImportKind(kind)) {
        res.status(400).json({ error: 'Specify import kind: suppliers, receipts, or purchase_orders.' });
        return;
      }
      if (!csvText.trim()) {
        res.status(400).json({ error: 'CSV content is empty.' });
        return;
      }
      if (csvText.length > 2 * 1024 * 1024) {
        res.status(413).json({ error: 'CSV payload exceeds 2 MB limit.' });
        return;
      }
      const parsed = validateAndPreviewCsv(kind, csvText);
      res.json({ preview: parsed.preview });
    }
  );

  router.post(
    '/imports/commit',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const kind = req.body?.kind;
        const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
        if (!isCsvImportKind(kind)) {
          res.status(400).json({ error: 'Specify import kind: suppliers, receipts, or purchase_orders.' });
          return;
        }
        if (!csvText.trim()) {
          res.status(400).json({ error: 'CSV content is empty.' });
          return;
        }
        const parsed = validateAndPreviewCsv(kind, csvText);
        const result = await commitCompanyCsvImport({
          db: deps.db,
          company: req.activeCompany!,
          user: req.authUser!,
          parsed,
        });
        res.json(result);
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.patch(
    '/suppliers/:supplierCode/bank',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const supplierCode = String(req.params.supplierCode || '').trim();
        const approvedBankName =
          typeof req.body?.approvedBankName === 'string' ? req.body.approvedBankName : '';
        const approvedAccountLast4 =
          typeof req.body?.approvedAccountLast4 === 'string' ? req.body.approvedAccountLast4 : '';
        const approvedIfsc =
          typeof req.body?.approvedIfsc === 'string' ? req.body.approvedIfsc : '';

        const supplier = await updateSupplierBankDetails({
          db: deps.db,
          company: req.activeCompany!,
          supplierCode,
          approvedBankName,
          approvedAccountLast4,
          approvedIfsc,
        });
        res.json({ supplier });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.get(
    '/invoices',
    requireBusinessAuth,
    requireCompanyMembership,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const invoices = await listCompanyInvoices(deps.db, req.activeCompany!.id);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ invoices });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/invoices',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    (req: BusinessAuthRequest, res: Response, next: NextFunction) => {
      const contentType = (req.headers['content-type'] || '').toLowerCase();
      if (contentType.includes('application/json')) {
        next();
        return;
      }
      businessUpload.single('invoice')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'Invoice file exceeds the 5 MB limit.' });
            return;
          }
          res.status(400).json({ error: `Upload error: ${err.message}` });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Could not parse uploaded invoice file.' });
          return;
        }
        next();
      });
    },
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        let rawBuffer: Buffer | null = null;
        let originalName = 'invoice.pdf';

        if (req.file && req.file.buffer) {
          rawBuffer = req.file.buffer;
          originalName = req.file.originalname || originalName;
        } else if (req.body && typeof req.body.dataBase64 === 'string') {
          rawBuffer = Buffer.from(req.body.dataBase64, 'base64');
          if (typeof req.body.fileName === 'string' && req.body.fileName.trim()) {
            originalName = req.body.fileName.trim();
          }
        }

        if (!rawBuffer || rawBuffer.length === 0) {
          res.status(400).json({ error: 'No invoice file received. Upload a PDF, PNG, or JPEG.' });
          return;
        }
        if (rawBuffer.length > MAX_UPLOAD_BYTES) {
          res.status(413).json({ error: 'Invoice file exceeds the 5 MB limit.' });
          return;
        }

        const detectedMime = detectMimeFromMagicBytes(rawBuffer);
        if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
          res.status(415).json({
            error: 'Unsupported file format. Supply a valid PDF, PNG, or JPEG invoice.',
          });
          return;
        }

        const safeFileName = path
          .basename(originalName)
          .replace(/[^\w.\-() ]/g, '_')
          .slice(0, 120);

        const invoice = await uploadAndInvestigateBusinessInvoice({
          db: deps.db,
          objectStore: deps.objectStore,
          company: req.activeCompany!,
          user: req.authUser!,
          fileBuffer: rawBuffer,
          mimeType: detectedMime,
          safeFileName,
          extractInvoice,
        });

        res.status(201).json({ invoice });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.get(
    '/invoices/:invoiceId',
    requireBusinessAuth,
    requireCompanyMembership,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const invoice = await getCompanyInvoiceById(
          deps.db,
          req.activeCompany!.id,
          String(req.params.invoiceId || '')
        );
        if (!invoice) {
          res.status(404).json({ error: 'Invoice not found in your company workspace.' });
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json({ invoice });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.delete(
    '/invoices/:invoiceId',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const result = await deleteCompanyInvoice({
          db: deps.db,
          objectStore: deps.objectStore,
          company: req.activeCompany!,
          invoiceId: String(req.params.invoiceId || ''),
        });
        res.status(200).json(result);
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  // Authenticated private file proxy — enforces company ownership & private cache headers
  router.get(
    '/invoices/:invoiceId/file',
    requireBusinessAuth,
    requireCompanyMembership,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const invoice = await getCompanyInvoiceById(
          deps.db,
          req.activeCompany!.id,
          String(req.params.invoiceId || '')
        );
        if (!invoice) {
          res.status(404).json({ error: 'Invoice file not found in your company workspace.' });
          return;
        }

        const bytes = await deps.objectStore.getPrivateObject({
          bucket: invoice.objectBucket,
          objectPath: invoice.objectPath,
        });

        const forceDownload = req.query.download === '1';
        res.status(200);
        res.setHeader('Content-Type', invoice.mimeType);
        res.setHeader('Content-Length', String(bytes.byteLength));
        res.setHeader(
          'Content-Disposition',
          `${forceDownload ? 'attachment' : 'inline'}; filename="${invoice.originalFileName.replace(/"/g, '')}"`
        );
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(bytes);
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/invoices/:invoiceId/retry',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const invoice = await retryBusinessInvoiceExtraction({
          db: deps.db,
          objectStore: deps.objectStore,
          company: req.activeCompany!,
          user: req.authUser!,
          invoiceId: String(req.params.invoiceId || ''),
          extractInvoice,
        });
        res.json({ invoice });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  router.post(
    '/invoices/:invoiceId/decisions',
    requireBusinessAuth,
    requireCompanyMembership,
    requireWritableCompanyMember,
    async (req: BusinessAuthRequest, res: Response) => {
      const invoiceId = String(req.params.invoiceId || '');
      try {
        const action = req.body?.action as HumanDecisionAction;
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : null;
        const expectedInvestigationVersion = Number(req.body?.expectedInvestigationVersion);
        const expectedEvidenceFingerprint =
          typeof req.body?.expectedEvidenceFingerprint === 'string'
            ? req.body.expectedEvidenceFingerprint.trim()
            : '';

        if (!Number.isInteger(expectedInvestigationVersion) || expectedInvestigationVersion < 1) {
          res.status(400).json({
            error: 'expectedInvestigationVersion must be a positive integer.',
            code: 'INVALID_VERSION',
          });
          return;
        }
        if (!expectedEvidenceFingerprint) {
          res.status(400).json({
            error: 'expectedEvidenceFingerprint is required.',
            code: 'INVALID_FINGERPRINT',
          });
          return;
        }

        const result = await recordBusinessApprovalDecision({
          db: deps.db,
          company: req.activeCompany!,
          reviewer: req.authUser!,
          invoiceId,
          action,
          reason,
          expectedInvestigationVersion,
          expectedEvidenceFingerprint,
        });

        res.status(201).json(result);
      } catch (err) {
        await handleRouteError(res, err, req.activeCompany?.id, invoiceId);
      }
    }
  );

  router.get(
    '/audit-history',
    requireBusinessAuth,
    requireCompanyMembership,
    async (req: BusinessAuthRequest, res: Response) => {
      try {
        const auditHistory = await listCompanyAuditHistory(deps.db, req.activeCompany!.id);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ auditHistory });
      } catch (err) {
        await handleRouteError(res, err);
      }
    }
  );

  return router;
}
