import type {
  CompanyBooksSnapshot,
  EvidenceSnippet,
  ExtractedInvoiceData,
  HumanDecisionAction,
  InvestigationResult,
  RecommendationStatus,
} from './types';

export type CompanyRole = 'OWNER' | 'ADMIN' | 'REVIEWER';
export type BusinessActorRole = CompanyRole | 'trial_viewer';
export type BusinessAuthMode = 'google' | 'trial';

export type BusinessInvoiceProcessingStatus =
  | 'UPLOADED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'EXTRACTION_FAILED';

export interface BusinessUserProfile {
  id: string;
  email: string;
  displayName: string;
}

export interface BusinessCompanySummary {
  id: string;
  name: string;
  location: string;
  slug: string;
  role: BusinessActorRole;
  isTrial?: boolean;
}

export interface BusinessWorkspaceConfig {
  googleClientId: string | null;
  trialSignInAvailable: boolean;
  trialConfigIssue?: 'missing' | 'invalid_hash_format' | null;
  storageBackend: 'gcs' | 'local-private';
  databaseBackend: 'cloud-sql-postgres' | 'local-pglite-postgres';
  gcsBucketConfigured: boolean;
  cloudSqlConfigured: boolean;
}

export interface BusinessSessionInfo {
  user: BusinessUserProfile;
  companies: BusinessCompanySummary[];
  activeCompany: BusinessCompanySummary | null;
  canBootstrapCompany: boolean;
  authMode: BusinessAuthMode;
  role: BusinessActorRole | null;
  isReadOnly: boolean;
  sessionExpiresAt?: string | null;
  devPreviewSessionToken?: string;
}

export interface BusinessMemberRecord {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: CompanyRole;
  createdAt: string;
}

export interface BusinessInvitationRecord {
  id: string;
  email: string;
  role: 'ADMIN' | 'REVIEWER';
  acceptedAt: string | null;
  createdAt: string;
}

export interface BusinessApprovalDecisionRecord {
  id: string;
  companyId: string;
  invoiceId: string;
  investigationVersion: number;
  evidenceFingerprint: string;
  systemStatus: RecommendationStatus;
  systemOutcomeLabel: string;
  systemHeadline: string;
  action: HumanDecisionAction;
  actionLabel: string;
  reason: string | null;
  decidedByUserId: string | null;
  decidedByEmail: string;
  decidedByName: string;
  decidedAt: string;
  superseded: boolean;
  supersededAt: string | null;
  supersededReason: string | null;
  invoiceFileName?: string;
  invoiceNumber?: string | null;
  supplierName?: string | null;
}

export interface BusinessInvoiceRecord {
  id: string;
  companyId: string;
  objectBucket: string;
  objectPath: string;
  originalFileName: string;
  mimeType: string;
  byteSize: number;
  sha256Digest: string;
  uploadedByUserId: string | null;
  uploadedByName?: string;
  uploadedByEmail?: string;
  uploadedAt: string;
  processingStatus: BusinessInvoiceProcessingStatus;
  extractionAttempts: number;
  lastError: string | null;
  modelUsed: string | null;
  geminiLatencyMs: number | null;
  extracted: ExtractedInvoiceData | null;
  evidenceSnippets: EvidenceSnippet[];
  latestInvestigationVersion: number;
  latestEvidenceFingerprint: string | null;
  latestInvestigation: InvestigationResult | null;
  decisions: BusinessApprovalDecisionRecord[];
  updatedAt: string;
}

export type CsvImportKind = 'suppliers' | 'receipts' | 'purchase_orders';

export interface CsvValidationIssue {
  rowNumber: number;
  field: string;
  message: string;
}

export interface CsvImportPreviewResult {
  kind: CsvImportKind;
  totalRows: number;
  validRowsCount: number;
  errorCount: number;
  errors: CsvValidationIssue[];
  previewRows: Array<Record<string, string | number | null>>;
}

export interface CsvImportCommitResult {
  kind: CsvImportKind;
  importedCount: number;
  reconciledInvoicesCount: number;
  books: CompanyBooksSnapshot;
}

export interface BusinessWorkspaceOverview {
  company: BusinessCompanySummary;
  books: CompanyBooksSnapshot;
  invoices: BusinessInvoiceRecord[];
  auditHistory: BusinessApprovalDecisionRecord[];
  members: BusinessMemberRecord[];
  invitations: BusinessInvitationRecord[];
}
