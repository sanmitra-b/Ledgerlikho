import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
  UserPlus,
  Users,
} from 'lucide-react';
import { arrayBufferToBase64 } from '../lib/pdfTools';
import {
  getReviewerDecisionSummary,
  getSampleIdForInvoiceNumber,
  getSystemRecommendationLabel,
} from '../lib/investigationSummary';
import { formatIndianRupeesFromPaise } from '../shared/currency';
import type {
  BusinessApprovalDecisionRecord,
  BusinessCompanySummary,
  BusinessInvoiceRecord,
  BusinessSessionInfo,
  BusinessWorkspaceConfig,
  BusinessWorkspaceOverview,
  CsvImportKind,
  CsvImportPreviewResult,
} from '../shared/businessTypes';
import type {
  HumanDecisionAction,
  RecommendationStatus,
  SessionMutationKey,
  SessionMutationsState,
} from '../shared/types';
import { CompanyBooksView } from './CompanyBooksView';
import { EvidenceInspector } from './EvidenceInspector';
import { ResultSummaryStrip } from './ResultSummaryStrip';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            element: HTMLElement,
            options: Record<string, string | number>
          ) => void;
          disableAutoSelect?: () => void;
        };
      };
    };
  }
}

const NOOP_MUTATIONS: SessionMutationsState = {
  verifiedBankChange6621Added: false,
  grn312Removed: false,
  grn409Added: false,
  grn126Removed: false,
};

const READ_ONLY_EXPLANATION = 'Available to company members.';

type BusinessSubTab = 'invoices' | 'import' | 'audit' | 'profile';
type InvoiceStatusFilter = 'ALL' | 'HELD' | 'READY' | 'NEEDS_EVIDENCE';

interface BusinessWorkspaceViewProps {
  onReturnToDemo: () => void;
  onRunSampleInDemo?: (sampleId: string) => void;
}

function getInvoiceFilterBucket(inv: BusinessInvoiceRecord): Exclude<InvoiceStatusFilter, 'ALL'> {
  const status: RecommendationStatus | undefined = inv.latestInvestigation?.status;
  if (status === 'READY_FOR_PAYMENT_BATCH') return 'READY';
  if (status === 'NEEDS_EVIDENCE' || inv.processingStatus !== 'COMPLETED') return 'NEEDS_EVIDENCE';
  return 'HELD';
}

function getStatusDisplay(inv: BusinessInvoiceRecord): {
  label: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
} {
  if (inv.processingStatus === 'EXTRACTION_FAILED') {
    return {
      label: 'Extraction failed',
      textColor: 'text-[#991B1B]',
      bgColor: 'bg-[#FEF2F2]',
      borderColor: 'border-[#FECACA]',
    };
  }
  const bucket = getInvoiceFilterBucket(inv);
  if (bucket === 'READY') {
    return {
      label: 'Ready',
      textColor: 'text-[#065F46]',
      bgColor: 'bg-[#ECFDF5]',
      borderColor: 'border-[#A7F3D0]',
    };
  }
  if (bucket === 'NEEDS_EVIDENCE') {
    return {
      label: 'Needs evidence',
      textColor: 'text-[#92400E]',
      bgColor: 'bg-[#FFFBEB]',
      borderColor: 'border-[#FDE68A]',
    };
  }
  return {
    label: 'Held',
    textColor: 'text-[#991B1B]',
    bgColor: 'bg-[#FEF2F2]',
    borderColor: 'border-[#FECACA]',
  };
}

export const BusinessWorkspaceView: React.FC<BusinessWorkspaceViewProps> = (props) => {
  const [deletedAccounts, setDeletedAccounts] = useState(0);
  return (
    <BusinessWorkspaceSession
      key={deletedAccounts}
      {...props}
      initialNotice={deletedAccounts ? 'Your LedgerLikho account was deleted.' : null}
      onAccountDeleted={() => setDeletedAccounts(count => count + 1)}
    />
  );
};

const BusinessWorkspaceSession: React.FC<BusinessWorkspaceViewProps & {
  initialNotice: string | null;
  onAccountDeleted: () => void;
}> = ({
  onReturnToDemo,
  onRunSampleInDemo,
  initialNotice,
  onAccountDeleted,
}) => {
  // Google ID token is kept strictly in React memory — NEVER written to localStorage/sessionStorage.
  // Trial sessions rely on a server-issued HttpOnly cookie (with an optional in-memory-only dev preview fallback).
  const [idToken, setIdToken] = useState<string | null>(null);
  const [trialPreviewToken, setTrialPreviewToken] = useState<string | null>(null);
  const [config, setConfig] = useState<BusinessWorkspaceConfig | null>(null);
  const [sessionInfo, setSessionInfo] = useState<BusinessSessionInfo | null>(null);
  const [checkingExistingSession, setCheckingExistingSession] = useState<boolean>(true);
  const [activeCompanyId, setActiveCompanyId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<BusinessWorkspaceOverview | null>(null);
  const [subTab, setSubTab] = useState<BusinessSubTab>('invoices');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Trial login form state (never persisted, never logged, cleared on submit/sign-out)
  const [showTrialForm, setShowTrialForm] = useState<boolean>(false);
  const [trialUsername, setTrialUsername] = useState<string>('');
  const [trialPassword, setTrialPassword] = useState<string>('');
  const [signingInTrial, setSigningInTrial] = useState<boolean>(false);
  const [trialLoginError, setTrialLoginError] = useState<string | null>(null);

  // Invoice search & status filtering
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<InvoiceStatusFilter>('ALL');

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('NODE-INCOMING-DOC');
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [documentPreviewUrl, setDocumentPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);

  const [loadingWorkspace, setLoadingWorkspace] = useState<boolean>(false);
  const [uploadingInvoice, setUploadingInvoice] = useState<boolean>(false);
  const [retryingInvoiceId, setRetryingInvoiceId] = useState<string | null>(null);
  const [deletingInvoiceId, setDeletingInvoiceId] = useState<string | null>(null);
  const [recordingDecision, setRecordingDecision] = useState<boolean>(false);
  const [decisionNote, setDecisionNote] = useState<string>('');
  const [showOverrideForm, setShowOverrideForm] = useState<boolean>(false);
  const [staleConflictMessage, setStaleConflictMessage] = useState<string | null>(null);

  // Member-only supplier bank details editor state
  const [editingBankSupplierCode, setEditingBankSupplierCode] = useState<string | null>(null);
  const [editBankName, setEditBankName] = useState<string>('');
  const [editBankLast4, setEditBankLast4] = useState<string>('');
  const [editBankIfsc, setEditBankIfsc] = useState<string>('');
  const [savingBankDetails, setSavingBankDetails] = useState<boolean>(false);

  const [bootstrapName, setBootstrapName] = useState<string>('');
  const [bootstrapLocation, setBootstrapLocation] = useState<string>('');
  const [creatingCompany, setCreatingCompany] = useState<boolean>(false);

  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [inviteRole, setInviteRole] = useState<'REVIEWER' | 'ADMIN'>('REVIEWER');
  const [invitingMember, setInvitingMember] = useState<boolean>(false);

  const [csvKind, setCsvKind] = useState<CsvImportKind>('suppliers');
  const [csvText, setCsvText] = useState<string>('');
  const [csvPreview, setCsvPreview] = useState<CsvImportPreviewResult | null>(null);
  const [previewingCsv, setPreviewingCsv] = useState<boolean>(false);
  const [committingCsv, setCommittingCsv] = useState<boolean>(false);

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(initialNotice);

  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const verdictSectionRef = useRef<HTMLElement | null>(null);
  const verdictHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pendingRevealVerdictRef = useRef<boolean>(false);

  const isAuthenticated = Boolean(sessionInfo);
  const isTrialReadOnly = Boolean(
    sessionInfo?.isReadOnly ||
      sessionInfo?.authMode === 'trial' ||
      sessionInfo?.role === 'trial_viewer' ||
      workspace?.company.role === 'trial_viewer'
  );
  const canManageAdminActions = Boolean(
    !isTrialReadOnly && (workspace?.company.role === 'OWNER' || workspace?.company.role === 'ADMIN')
  );

  const clearPreviewUrl = useCallback(() => {
    setDocumentPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      clearPreviewUrl();
    };
  }, [clearPreviewUrl]);

  // Helper strictly for /api/business/* — NEVER sends X-Ledgerly-Session-Id.
  // Always includes credentials for HttpOnly trial cookies and X-Requested-With for CSRF protection.
  const businessFetch = useCallback(
    async (
      route: string,
      options: {
        method?: string;
        body?: unknown;
        tokenOverride?: string | null;
        trialTokenOverride?: string | null;
        companyIdOverride?: string | null;
      } = {}
    ) => {
      const token = options.tokenOverride !== undefined ? options.tokenOverride : idToken;
      const previewToken =
        options.trialTokenOverride !== undefined ? options.trialTokenOverride : trialPreviewToken;
      const compId =
        options.companyIdOverride !== undefined ? options.companyIdOverride : activeCompanyId;
      const headers: Record<string, string> = {
        'X-Requested-With': 'LedgerLikho',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      } else if (previewToken) {
        headers['X-Ledgerly-Trial-Session'] = previewToken;
      }
      if (compId) {
        headers['X-Ledgerly-Company-Id'] = compId;
      }
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      return fetch(route, {
        method: options.method ?? 'GET',
        credentials: 'include',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    },
    [idToken, trialPreviewToken, activeCompanyId]
  );

  const loadWorkspaceForSession = useCallback(
    async (
      meJson: BusinessSessionInfo,
      options: {
        tokenOverride?: string | null;
        trialTokenOverride?: string | null;
        preferredCompanyId?: string | null;
      } = {}
    ) => {
      const resolvedCompanyId =
        meJson.authMode === 'trial'
          ? (meJson.activeCompany?.id ?? null)
          : options.preferredCompanyId &&
              meJson.companies.some((c) => c.id === options.preferredCompanyId)
            ? options.preferredCompanyId
            : (meJson.activeCompany?.id ?? null);

      const resolvedTrialToken =
        options.trialTokenOverride !== undefined
          ? options.trialTokenOverride
          : (meJson.devPreviewSessionToken ?? trialPreviewToken);

      if (!resolvedCompanyId) {
        setSessionInfo(meJson);
        setActiveCompanyId(null);
        setWorkspace(null);
        return;
      }

      const wsRes = await businessFetch('/api/business/workspace', {
        tokenOverride: options.tokenOverride,
        trialTokenOverride: resolvedTrialToken,
        companyIdOverride: resolvedCompanyId,
      });
      const wsJson = (await wsRes.json()) as BusinessWorkspaceOverview & { error?: string };
      if (!wsRes.ok) {
        throw new Error(wsJson.error || 'Could not load company workspace.');
      }

      if (resolvedTrialToken) {
        setTrialPreviewToken(resolvedTrialToken);
      }
      setSessionInfo(meJson);
      setActiveCompanyId(resolvedCompanyId);
      setWorkspace(wsJson);
      setSelectedInvoiceId((prev) => {
        if (prev && wsJson.invoices.some((i) => i.id === prev)) return prev;
        return wsJson.invoices[0]?.id ?? null;
      });
    },
    [businessFetch, trialPreviewToken]
  );

  const loadSessionAndWorkspace = useCallback(
    async (token: string | null, preferredCompanyId?: string | null) => {
      setLoadingWorkspace(true);
      setBannerError(null);
      try {
        const meRes = await businessFetch('/api/business/me', {
          tokenOverride: token,
          companyIdOverride: preferredCompanyId ?? null,
        });
        const meJson = (await meRes.json()) as BusinessSessionInfo & {
          error?: string;
          code?: string;
        };
        if (meRes.status === 401) {
          setSessionInfo(null);
          setWorkspace(null);
          setActiveCompanyId(null);
          setIdToken(null);
          setTrialPreviewToken(null);
          if (meJson.code === 'TRIAL_SESSION_EXPIRED') {
            setBannerError(meJson.error || 'Your trial session has expired. Please sign in again.');
          }
          return;
        }
        if (!meRes.ok) {
          throw new Error(meJson.error || 'Could not verify business workspace sign-in.');
        }

        await loadWorkspaceForSession(meJson, {
          tokenOverride: token,
          preferredCompanyId,
        });
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to load business workspace.');
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [businessFetch, loadWorkspaceForSession]
  );

  const loadWorkspaceForSessionRef = useRef(loadWorkspaceForSession);
  loadWorkspaceForSessionRef.current = loadWorkspaceForSession;

  // Load non-secret business workspace config AND restore any active HttpOnly trial session on mount
  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      try {
        const cfgRes = await fetch('/api/business/config', { credentials: 'include' });
        if (!cfgRes.ok) {
          throw new Error(`HTTP ${cfgRes.status}`);
        }
        const data = (await cfgRes.json()) as BusinessWorkspaceConfig;
        if (!active) return;
        const envClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
        setConfig({
          ...data,
          googleClientId: data.googleClientId || envClientId || null,
        });
      } catch {
        if (active) {
          setBannerError('Could not load private business workspace configuration.');
        }
      }

      // Check for an existing server-validated HttpOnly trial session cookie silently
      try {
        const meRes = await fetch('/api/business/me', {
          credentials: 'include',
          headers: { 'X-Requested-With': 'LedgerLikho' },
        });
        if (active && meRes.ok) {
          const meJson = (await meRes.json()) as BusinessSessionInfo;
          await loadWorkspaceForSessionRef.current(meJson, { tokenOverride: null });
        }
      } catch {
        // Stay on sign-in gate quietly when unauthenticated
      } finally {
        if (active) {
          setCheckingExistingSession(false);
        }
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Dynamically load Google Identity Services button when signed out & client ID is configured
  useEffect(() => {
    if (isAuthenticated || checkingExistingSession || !config?.googleClientId || !googleBtnRef.current) {
      return;
    }

    const renderGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current || !config.googleClientId) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: (response) => {
          if (response.credential) {
            setBannerSuccess(null);
            setIdToken(response.credential);
            void loadSessionAndWorkspace(response.credential);
          } else {
            setBannerError('Google sign-in did not return an ID token.');
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'signin_with',
        width: 280,
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      existingScript.addEventListener('load', renderGoogleButton);
      return () => existingScript.removeEventListener('load', renderGoogleButton);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);
    return () => {
      script.onload = null;
    };
  }, [isAuthenticated, checkingExistingSession, config?.googleClientId, loadSessionAndWorkspace]);

  const filteredInvoices = useMemo(() => {
    const all = workspace?.invoices ?? [];
    const q = searchQuery.trim().toLowerCase();
    return all.filter((inv) => {
      if (statusFilter !== 'ALL' && getInvoiceFilterBucket(inv) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        inv.originalFileName,
        inv.extracted?.invoiceNumber ?? '',
        inv.extracted?.supplier ?? '',
        inv.extracted?.poReference ?? '',
        inv.extracted?.deliveryReference ?? '',
        inv.latestInvestigation?.outcomeLabel ?? '',
        inv.latestInvestigation?.headline ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [workspace?.invoices, searchQuery, statusFilter]);

  const statusCounts = useMemo(() => {
    const all = workspace?.invoices ?? [];
    let held = 0;
    let ready = 0;
    let needsEvidence = 0;
    for (const inv of all) {
      const b = getInvoiceFilterBucket(inv);
      if (b === 'READY') ready += 1;
      else if (b === 'NEEDS_EVIDENCE') needsEvidence += 1;
      else held += 1;
    }
    return { all: all.length, held, ready, needsEvidence };
  }, [workspace?.invoices]);

  // Opening pair highlight: the two ₹23,600 Meera Paper Co. invoices (MP-041 Held vs MP-043 Ready)
  const meeraComparisonPair = useMemo(() => {
    const all = workspace?.invoices ?? [];
    const heldInvoice = all.find(
      (i) =>
        i.extracted?.invoiceNumber?.toUpperCase() === 'MP-041' &&
        getInvoiceFilterBucket(i) === 'HELD'
    );
    const readyInvoice = all.find(
      (i) =>
        i.extracted?.invoiceNumber?.toUpperCase() === 'MP-043' &&
        getInvoiceFilterBucket(i) === 'READY'
    );
    if (!heldInvoice || !readyInvoice) return null;
    return { heldInvoice, readyInvoice };
  }, [workspace?.invoices]);

  const selectedInvoice: BusinessInvoiceRecord | null =
    workspace?.invoices.find((inv) => inv.id === selectedInvoiceId) ?? null;

  const revealSelectedVerdict = useCallback(() => {
    window.requestAnimationFrame(() => {
      verdictSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      verdictHeadingRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const handleSelectInvoice = useCallback(
    (invoiceId: string, options?: { clearFilters?: boolean }) => {
      if (options?.clearFilters) {
        setStatusFilter('ALL');
        setSearchQuery('');
      }
      pendingRevealVerdictRef.current = true;
      if (invoiceId === selectedInvoiceId) {
        pendingRevealVerdictRef.current = false;
        revealSelectedVerdict();
      } else {
        setSelectedInvoiceId(invoiceId);
      }
    },
    [selectedInvoiceId, revealSelectedVerdict]
  );

  useEffect(() => {
    if (!pendingRevealVerdictRef.current || !selectedInvoiceId) return;
    pendingRevealVerdictRef.current = false;
    revealSelectedVerdict();
  }, [selectedInvoiceId, revealSelectedVerdict]);

  // Fetch private original PDF/image via authenticated backend proxy whenever selected invoice changes
  useEffect(() => {
    if (!isAuthenticated || !activeCompanyId || !selectedInvoice) {
      setPreviewFile(null);
      clearPreviewUrl();
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    setSelectedNodeId('NODE-INCOMING-DOC');
    setStaleConflictMessage(null);
    setShowOverrideForm(false);
    setDecisionNote('');

    businessFetch(`/api/business/invoices/${encodeURIComponent(selectedInvoice.id)}/file`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Could not load original invoice preview.');
        }
        const blob = await res.blob();
        if (cancelled) return;
        const file = new File([blob], selectedInvoice.originalFileName, {
          type: selectedInvoice.mimeType,
        });
        setPreviewFile(file);
        clearPreviewUrl();
        if (
          selectedInvoice.mimeType === 'image/png' ||
          selectedInvoice.mimeType === 'image/jpeg'
        ) {
          setDocumentPreviewUrl(URL.createObjectURL(file));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewFile(null);
          clearPreviewUrl();
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, activeCompanyId, selectedInvoice?.id, businessFetch, clearPreviewUrl]);

  const handleTrialLoginSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTrialLoginError(null);
    setBannerError(null);
    setSigningInTrial(true);
    try {
      const res = await fetch('/api/business/trial/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'LedgerLikho',
        },
        body: JSON.stringify({
          username: trialUsername.trim(),
          password: trialPassword,
        }),
      });
      const json = (await res.json()) as BusinessSessionInfo & { error?: string };
      if (!res.ok) {
        setTrialLoginError(json.error || 'Could not sign in to the trial company.');
        return;
      }

      const previewToken = json.devPreviewSessionToken ?? null;
      setIdToken(null);
      setTrialPreviewToken(previewToken);
      setLoadingWorkspace(true);
      await loadWorkspaceForSession(json, {
        tokenOverride: null,
        trialTokenOverride: previewToken,
      });
      setTrialPassword('');
      setTrialUsername('');
      setShowTrialForm(false);
    } catch (err) {
      setTrialPreviewToken(null);
      setTrialLoginError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not load the trial company workspace. Please try signing in again.'
      );
    } finally {
      setSigningInTrial(false);
      setLoadingWorkspace(false);
    }
  };

  const handleSignOut = async () => {
    const wasTrial = sessionInfo?.authMode === 'trial';
    const activePreviewToken = trialPreviewToken;
    window.google?.accounts?.id?.disableAutoSelect?.();
    if (wasTrial) {
      try {
        await fetch('/api/business/trial/logout', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-Requested-With': 'LedgerLikho',
            ...(activePreviewToken ? { 'X-Ledgerly-Trial-Session': activePreviewToken } : {}),
          },
        });
      } catch {
        // Clear local state regardless of network hiccup
      }
    }
    setIdToken(null);
    setTrialPreviewToken(null);
    setSessionInfo(null);
    setActiveCompanyId(null);
    setWorkspace(null);
    setSelectedInvoiceId(null);
    setPreviewFile(null);
    clearPreviewUrl();
    setBannerError(null);
    setBannerSuccess(null);
    setTrialLoginError(null);
    setSearchQuery('');
    setStatusFilter('ALL');
  };

  const handleDeleteAccount = async () => {
    if (!sessionInfo || isTrialReadOnly || deletingAccount) return;
    if (!window.confirm(`Permanently delete the LedgerLikho account for ${sessionInfo.user.email} and leave all its workspaces?`)) return;
    setDeletingAccount(true);
    setBannerError(null);
    try {
      const response = await businessFetch('/api/business/me', {
        method: 'DELETE',
        body: { confirmAccountId: sessionInfo.user.id },
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Could not delete your account.');
      }
      window.google?.accounts?.id?.disableAutoSelect?.();
      // Discard credentials, open documents, form drafts and pending workspace requests together.
      onAccountDeleted();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not delete your account.');
      setDeletingAccount(false);
    }
  };

  const handleCreateCompany = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!idToken || isTrialReadOnly || !bootstrapName.trim()) return;
    setCreatingCompany(true);
    setBannerError(null);
    try {
      const res = await businessFetch('/api/business/companies', {
        method: 'POST',
        body: { name: bootstrapName.trim(), location: bootstrapLocation.trim() },
      });
      const json = (await res.json()) as { company?: BusinessCompanySummary; error?: string };
      if (!res.ok || !json.company) {
        throw new Error(json.error || 'Could not create company workspace.');
      }
      setBootstrapName('');
      setBootstrapLocation('');
      setBannerSuccess(`Created private workspace for ${json.company.name}.`);
      await loadSessionAndWorkspace(idToken, json.company.id);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to create company workspace.');
    } finally {
      setCreatingCompany(false);
    }
  };

  const handleInvoiceUpload = async (file: File) => {
    if (!idToken || isTrialReadOnly || !activeCompanyId) return;
    setUploadingInvoice(true);
    setBannerError(null);
    setBannerSuccess(null);
    setStaleConflictMessage(null);
    try {
      const buffer = await file.arrayBuffer();
      const dataBase64 = arrayBufferToBase64(buffer);
      const res = await businessFetch('/api/business/invoices', {
        method: 'POST',
        body: {
          fileName: file.name,
          dataBase64,
        },
      });
      const json = (await res.json()) as { invoice?: BusinessInvoiceRecord; error?: string };
      if (!res.ok || !json.invoice) {
        throw new Error(json.error || 'Invoice upload failed.');
      }

      await loadSessionAndWorkspace(idToken, activeCompanyId);
      setSelectedInvoiceId(json.invoice.id);
      if (json.invoice.processingStatus === 'EXTRACTION_FAILED') {
        setBannerError(
          `Invoice saved privately, but extraction failed: ${json.invoice.lastError || 'Retry available below.'}`
        );
      } else {
        setBannerSuccess(`Saved original file and completed investigation for ${json.invoice.originalFileName}.`);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not upload invoice.');
    } finally {
      setUploadingInvoice(false);
    }
  };

  const handleRetryExtraction = async (invoiceId: string) => {
    if (!idToken || isTrialReadOnly || !activeCompanyId) return;
    setRetryingInvoiceId(invoiceId);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await businessFetch(`/api/business/invoices/${encodeURIComponent(invoiceId)}/retry`, {
        method: 'POST',
      });
      const json = (await res.json()) as { invoice?: BusinessInvoiceRecord; error?: string };
      if (!res.ok || !json.invoice) {
        throw new Error(json.error || 'Retry failed.');
      }
      await loadSessionAndWorkspace(idToken, activeCompanyId);
      setSelectedInvoiceId(json.invoice.id);
      if (json.invoice.processingStatus === 'COMPLETED') {
        setBannerSuccess('Extraction succeeded on the existing invoice without creating a duplicate.');
      } else {
        setBannerError(json.invoice.lastError || 'Retry did not complete extraction.');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not retry extraction.');
    } finally {
      setRetryingInvoiceId(null);
    }
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    if (!idToken || isTrialReadOnly || !activeCompanyId) return;
    setDeletingInvoiceId(invoiceId);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await businessFetch(`/api/business/invoices/${encodeURIComponent(invoiceId)}`, {
        method: 'DELETE',
      });
      const json = (await res.json()) as { deletedInvoiceId?: string; error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Could not delete invoice.');
      }
      setBannerSuccess('Invoice removed from company workspace.');
      await loadSessionAndWorkspace(idToken, activeCompanyId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not delete invoice.');
    } finally {
      setDeletingInvoiceId(null);
    }
  };

  const handleRecordDecision = async (action: HumanDecisionAction) => {
    if (
      !idToken ||
      isTrialReadOnly ||
      !activeCompanyId ||
      !selectedInvoice ||
      !selectedInvoice.latestEvidenceFingerprint
    ) {
      return;
    }
    setRecordingDecision(true);
    setBannerError(null);
    setBannerSuccess(null);
    setStaleConflictMessage(null);

    try {
      const res = await businessFetch(
        `/api/business/invoices/${encodeURIComponent(selectedInvoice.id)}/decisions`,
        {
          method: 'POST',
          body: {
            action,
            reason: decisionNote.trim() || null,
            expectedInvestigationVersion: selectedInvoice.latestInvestigationVersion,
            expectedEvidenceFingerprint: selectedInvoice.latestEvidenceFingerprint,
          },
        }
      );

      const json = (await res.json()) as {
        decision?: BusinessApprovalDecisionRecord;
        invoice?: BusinessInvoiceRecord;
        latestInvoice?: BusinessInvoiceRecord;
        code?: string;
        error?: string;
      };

      if (res.status === 409 && json.code === 'STALE_INVESTIGATION') {
        setStaleConflictMessage(
          json.error ||
            'Evidence changed while this invoice was open. Review the refreshed result before approving.'
        );
        await loadSessionAndWorkspace(idToken, activeCompanyId);
        return;
      }

      if (!res.ok || !json.decision) {
        throw new Error(json.error || 'Could not save decision.');
      }

      setDecisionNote('');
      setShowOverrideForm(false);
      setBannerSuccess(
        `Decision recorded on v${json.decision.investigationVersion} by ${json.decision.decidedByName}.`
      );
      await loadSessionAndWorkspace(idToken, activeCompanyId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not record approval decision.');
    } finally {
      setRecordingDecision(false);
    }
  };

  const handleSaveSupplierBankDetails = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!idToken || isTrialReadOnly || !activeCompanyId || !editingBankSupplierCode) return;
    setSavingBankDetails(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await businessFetch(
        `/api/business/suppliers/${encodeURIComponent(editingBankSupplierCode)}/bank`,
        {
          method: 'PATCH',
          body: {
            approvedBankName: editBankName.trim(),
            approvedAccountLast4: editBankLast4.trim(),
            approvedIfsc: editBankIfsc.trim().toUpperCase(),
          },
        }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Could not update supplier bank details.');
      }
      setEditingBankSupplierCode(null);
      setBannerSuccess('Updated verified supplier bank details.');
      await loadSessionAndWorkspace(idToken, activeCompanyId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update supplier bank details.');
    } finally {
      setSavingBankDetails(false);
    }
  };

  const handlePreviewCsv = async () => {
    if (!idToken || isTrialReadOnly || !activeCompanyId || !csvText.trim()) return;
    setPreviewingCsv(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await businessFetch('/api/business/imports/preview', {
        method: 'POST',
        body: { kind: csvKind, csvText },
      });
      const json = (await res.json()) as { preview?: CsvImportPreviewResult; error?: string };
      if (!res.ok || !json.preview) {
        throw new Error(json.error || 'Could not validate CSV.');
      }
      setCsvPreview(json.preview);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'CSV preview failed.');
    } finally {
      setPreviewingCsv(false);
    }
  };

  const handleCommitCsv = async () => {
    if (!idToken || isTrialReadOnly || !activeCompanyId || !csvText.trim()) return;
    setCommittingCsv(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await businessFetch('/api/business/imports/commit', {
        method: 'POST',
        body: { kind: csvKind, csvText },
      });
      const json = (await res.json()) as {
        importedCount?: number;
        reconciledInvoicesCount?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Could not save CSV import.');
      }
      setCsvText('');
      setCsvPreview(null);
      setBannerSuccess(
        `Imported ${json.importedCount ?? 0} ${csvKind.replace('_', ' ')} row(s)` +
          ((json.reconciledInvoicesCount ?? 0) > 0
            ? ` and updated ${json.reconciledInvoicesCount} invoice investigation(s).`
            : '.')
      );
      await loadSessionAndWorkspace(idToken, activeCompanyId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'CSV save failed.');
    } finally {
      setCommittingCsv(false);
    }
  };

  const handleDownloadCsvTemplate = async (kind: CsvImportKind) => {
    if (!isAuthenticated || !activeCompanyId) return;
    const res = await businessFetch(`/api/business/imports/templates/${kind}`);
    if (!res.ok) return;
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledgerlikho-${kind}-template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleInviteTeammate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!idToken || isTrialReadOnly || !activeCompanyId || !inviteEmail.trim()) return;
    setInvitingMember(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await businessFetch('/api/business/invitations', {
        method: 'POST',
        body: { email: inviteEmail.trim(), role: inviteRole },
      });
      const json = (await res.json()) as { invitation?: { email: string }; error?: string };
      if (!res.ok || !json.invitation) {
        throw new Error(json.error || 'Could not invite teammate.');
      }
      setInviteEmail('');
      setBannerSuccess(`Invited ${json.invitation.email} to ${workspace?.company.name}.`);
      await loadSessionAndWorkspace(idToken, activeCompanyId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to invite teammate.');
    } finally {
      setInvitingMember(false);
    }
  };

  // --- Initial Session Check Spinner ---
  if (checkingExistingSession) {
    return (
      <div className="border border-slate-200/90 rounded-2xl bg-white p-10 flex items-center justify-center gap-3 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
        <span>Checking Business workspace session…</span>
      </div>
    );
  }

  // --- Signed-Out Gate: Two Clear Choices (Google Sign-In + Explore a Trial Company) ---
  if (!isAuthenticated) {
    return (
      <div className="space-y-6">
        {bannerSuccess && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{bannerSuccess}</p>}
        <section className="border border-slate-200/90 rounded-2xl bg-white p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#4338CA] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-2 max-w-2xl">
              <div className="text-xs font-semibold text-[#4338CA]">
                Business Workspace · Company Members & Read-Only Trial
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
                Open your company’s accounts-payable workspace
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Sign in with your invited Google account to manage live company invoices, or explore a
                pre-seeded read-only trial company using your trial username and password.
              </p>
            </div>
          </div>

          {bannerError && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{bannerError}</span>
            </div>
          )}

          {/* Two Choices Side by Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Choice 1: Sign in with Google */}
            <div className="p-5 sm:p-6 rounded-2xl bg-[#F6F8FB] border border-slate-200/90 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#111827]">
                  <ShieldCheck className="w-4 h-4 text-[#4338CA]" />
                  <span>Sign in with Google</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  For invited finance team members and company admins. Upload private invoices, import
                  company books, approve or override holds, and manage teammates.
                </p>
              </div>

              {config?.googleClientId ? (
                <div className="space-y-2.5">
                  <div ref={googleBtnRef} className="min-h-[44px]" />
                  <p className="text-xs text-slate-500">
                    Your Google ID token stays in browser memory only and is verified on the server for
                    every request.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-2 text-xs text-[#92400E]">
                  <div className="font-semibold flex items-center gap-1.5">
                    <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>Google Sign-In is not configured yet</span>
                  </div>
                  <p className="leading-relaxed">
                    Configure{' '}
                    <code className="font-mono bg-white/80 px-1 py-0.5 rounded">GOOGLE_OAUTH_CLIENT_ID</code>{' '}
                    and{' '}
                    <code className="font-mono bg-white/80 px-1 py-0.5 rounded">VITE_GOOGLE_CLIENT_ID</code>{' '}
                    when enabling real team sign-in. You can still explore the trial company beside this card.
                  </p>
                </div>
              )}
            </div>

            {/* Choice 2: Explore a trial company */}
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-300/90 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#111827]">
                  <KeyRound className="w-4 h-4 text-[#4338CA]" />
                  <span>Explore a trial company</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Walk through a full read-only client company workspace (Kaveri Cartons & Packaging ·
                  Trial Edition) with seeded invoices, original PDFs, clickable evidence chains, and
                  saved approvals.
                </p>
              </div>

              {!showTrialForm ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowTrialForm(true);
                      setTrialLoginError(null);
                    }}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] transition-colors cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    Explore a trial company
                  </button>
                  <p className="text-xs text-slate-500">
                    Read-only access · 2-hour expiring session · Changes disabled end to end.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleTrialLoginSubmit} className="space-y-3.5">
                  {config && !config.trialSignInAvailable && (
                    <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
                      {config.trialConfigIssue === 'invalid_hash_format' ? (
                        <>
                          <code className="font-mono bg-white/80 px-1 py-0.5 rounded">TRIAL_PASSWORD_HASH</code>{' '}
                          is set, but it must be a salted{' '}
                          <code className="font-mono bg-white/80 px-1 py-0.5 rounded">scrypt$...</code>{' '}
                          hash rather than a plaintext password. Generate it with{' '}
                          <code className="font-mono bg-white/80 px-1 py-0.5 rounded">
                            npm run business:hash-trial-password
                          </code>{' '}
                          and update your server secret.
                        </>
                      ) : (
                        <>
                          Trial credentials are not configured on this server yet. Set{' '}
                          <code className="font-mono bg-white/80 px-1 py-0.5 rounded">TRIAL_USERNAME</code>{' '}
                          and{' '}
                          <code className="font-mono bg-white/80 px-1 py-0.5 rounded">TRIAL_PASSWORD_HASH</code>{' '}
                          on the backend to enable login.
                        </>
                      )}
                    </div>
                  )}

                  {trialLoginError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{trialLoginError}</span>
                    </div>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Trial username</span>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={trialUsername}
                      onChange={(e) => setTrialUsername(e.target.value)}
                      placeholder="Enter trial username"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#111827]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Trial password</span>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={trialPassword}
                      onChange={(e) => setTrialPassword(e.target.value)}
                      placeholder="Enter trial password"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#111827]"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={signingInTrial || !trialUsername.trim() || !trialPassword}
                      className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 cursor-pointer"
                    >
                      {signingInTrial && <Loader2 className="w-4 h-4 animate-spin" />}
                      Sign in to trial company
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowTrialForm(false);
                        setTrialLoginError(null);
                        setTrialPassword('');
                      }}
                      className="min-h-[42px] px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-[#111827] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-200/80 text-xs text-slate-600">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 flex-1">
              <div className="space-y-1">
                <div className="font-semibold text-[#111827]">1. Zero Synthetic Fallback</div>
                <p className="leading-relaxed">
                  Real company workspaces reconcile strictly against their own PostgreSQL books.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-[#111827]">2. Private Original PDFs</div>
                <p className="leading-relaxed">
                  Every invoice file is served through authenticated, company-scoped backend checks.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-[#111827]">3. Server-Enforced Read-Only Trial</div>
                <p className="leading-relaxed">
                  Trial sessions expire automatically after 2 hours and cannot modify records or trigger AI billing.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onReturnToDemo}
              className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-xl hover:bg-indigo-100 cursor-pointer whitespace-nowrap"
            >
              Return to Public Demo
            </button>
          </div>
        </section>
      </div>
    );
  }

  const profilePanel = sessionInfo && !isTrialReadOnly && (
    <section aria-label="My Profile" className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">My Profile</h2>
        <p className="mt-2 font-semibold">{sessionInfo.user.displayName}</p>
        <p className="text-sm text-slate-600">{sessionInfo.user.email}</p>
      </div>
      <div className="space-y-3 border-t border-slate-200 pt-4">
        <p className="text-sm text-slate-700">Deleting your account removes your profile and access to every company. Signing in again with this email creates a fresh profile.</p>
        <p className="text-sm text-slate-600">Company invoices, books and audit history stay in their workspaces. If you are the last owner or admin, invite another admin first so someone can manage access.</p>
        <button type="button" disabled={deletingAccount} onClick={() => void handleDeleteAccount()}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-red-300 px-4 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
          <Trash2 className="w-4 h-4" />{deletingAccount ? 'Deleting account…' : 'Delete account'}
        </button>
      </div>
    </section>
  );

  return (
    <div className="space-y-6">
      <input
        ref={invoiceInputRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
        className="hidden"
        disabled={isTrialReadOnly}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && !isTrialReadOnly) void handleInvoiceUpload(f);
        }}
      />
      <input
        ref={csvFileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        disabled={isTrialReadOnly}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || isTrialReadOnly) return;
          void f.text().then((text) => {
            setCsvText(text);
            setCsvPreview(null);
          });
        }}
      />

      {/* Top Authenticated Company Bar */}
      <section className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#4338CA] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-base font-bold text-[#111827] truncate">
                {workspace?.company.name ?? 'Private Business Workspace'}
              </div>
              {isTrialReadOnly && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] border border-[#C7D2FE] rounded-md whitespace-nowrap">
                  <Eye className="w-3.5 h-3.5" />
                  Trial company · Read-only
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600">
              {isTrialReadOnly ? (
                <>
                  Viewing seeded client workspace as{' '}
                  <span className="font-semibold text-[#111827]">{sessionInfo?.user.email}</span>
                  {sessionInfo?.sessionExpiresAt
                    ? ` · Session expires at ${new Date(sessionInfo.sessionExpiresAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </>
              ) : (
                <>
                  Signed in as{' '}
                  <span className="font-semibold text-[#111827]">{sessionInfo?.user.displayName}</span> (
                  {sessionInfo?.user.email}){workspace ? ` · Role: ${workspace.company.role}` : ''}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isTrialReadOnly && sessionInfo && sessionInfo.companies.length > 1 && (
            <select
              aria-label="Select company workspace"
              value={activeCompanyId ?? ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setActiveCompanyId(nextId);
                void loadSessionAndWorkspace(idToken, nextId);
              }}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-xl text-[#111827]"
            >
              {sessionInfo.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.role})
                </option>
              ))}
            </select>
          )}

          {workspace && (
            <div className="flex flex-col items-start sm:items-end gap-0.5">
              <button
                type="button"
                disabled={isTrialReadOnly || uploadingInvoice}
                title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                onClick={() => invoiceInputRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {uploadingInvoice ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Upload business invoice
              </button>
              {isTrialReadOnly && (
                <span className="text-[11px] text-slate-500">{READ_ONLY_EXPLANATION}</span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </section>

      {bannerError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B] flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerSuccess && (
        <div
          role="status"
          className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs sm:text-sm text-[#065F46] flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{bannerSuccess}</span>
        </div>
      )}

      {/* Company Bootstrap / Awaiting Invite (Google users without a company yet) */}
      {!loadingWorkspace && !workspace && sessionInfo && !isTrialReadOnly && (
        <section className="border border-slate-200/90 rounded-2xl bg-white p-6 sm:p-8 max-w-2xl space-y-4">
          {sessionInfo.canBootstrapCompany ? (
            <form onSubmit={handleCreateCompany} className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-[#111827]">Create your company workspace</h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  Start an isolated workspace backed by PostgreSQL and private object storage. You can
                  invite teammates immediately after creation.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Company legal name</span>
                  <input
                    type="text"
                    required
                    value={bootstrapName}
                    onChange={(e) => setBootstrapName(e.target.value)}
                    placeholder="e.g., Sahyadri Industrial Works Pvt. Ltd."
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#111827]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">City / Location</span>
                  <input
                    type="text"
                    value={bootstrapLocation}
                    onChange={(e) => setBootstrapLocation(e.target.value)}
                    placeholder="e.g., Bengaluru"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-[#111827]"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={creatingCompany}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 cursor-pointer"
              >
                {creatingCompany && <Loader2 className="w-4 h-4 animate-spin" />}
                Create workspace
              </button>
            </form>
          ) : (
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-[#111827]">Waiting for a company invitation</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your Google account (<span className="font-mono">{sessionInfo.user.email}</span>) is
                verified, but you haven’t been added to a company workspace yet. Ask your company
                administrator to invite this email address.
              </p>
            </div>
          )}
        </section>
      )}

      {/* Loading state while fetching authenticated workspace */}
      {!loadingWorkspace && !workspace && profilePanel}
      {loadingWorkspace && !workspace && (
        <section className="border border-slate-200/90 rounded-2xl bg-white p-8 flex items-center justify-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
          <span>Loading company invoices, books, and evidence…</span>
        </section>
      )}

      {/* Fallback recovery if a trial session is authenticated but workspace failed to load */}
      {!loadingWorkspace && !workspace && sessionInfo && isTrialReadOnly && (
        <section className="border border-slate-200/90 rounded-2xl bg-white p-6 sm:p-8 max-w-2xl space-y-4">
          <h2 className="text-lg font-bold text-[#111827]">
            Could not load Kaveri Cartons & Packaging (Trial Edition)
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your trial sign-in succeeded, but the company workspace data did not finish loading. Click
            reload below or sign out and sign in again.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadSessionAndWorkspace(null, activeCompanyId)}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload trial workspace
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </section>
      )}

      {/* Active Company Workspace */}
      {workspace && (
        <div className="space-y-6">
          {/* Segmented Sub-Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E8ECF4] rounded-xl">
              {(
                [
                  { id: 'invoices', label: `Invoices (${workspace.invoices.length})`, Icon: FileText },
                  {
                    id: 'import',
                    label: `Books & CSV (${workspace.books.suppliers.length} suppliers · ${workspace.books.warehouseReceipts.length} GRNs)`,
                    Icon: FileSpreadsheet,
                  },
                  { id: 'audit', label: `Team & Audit (${workspace.auditHistory.length})`, Icon: History },
                  ...(!isTrialReadOnly ? [{ id: 'profile', label: 'My Profile', Icon: UserRound } as const] : []),
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    subTab === id
                      ? 'bg-white text-[#4338CA]'
                      : 'text-slate-600 hover:text-[#111827]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={loadingWorkspace}
              onClick={() => void loadSessionAndWorkspace(idToken, activeCompanyId)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              Refresh workspace
            </button>
          </div>

          {/* SUB-TAB 1: Invoices Queue, Search & Filter, Original PDF & Clickable Evidence */}
          {subTab === 'profile' && profilePanel}
          {subTab === 'invoices' && (
            <div className="space-y-6">
              {/* Opening Spotlight: Same-Supplier ₹23,600 Comparison Pair (Held vs Ready) */}
              {meeraComparisonPair && (
                <section
                  aria-label="Opening comparison of two ₹23,600 invoices"
                  className="border border-slate-200/90 rounded-2xl bg-white p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#4338CA]">
                        Same supplier · Same ₹23,600.00 amount · Two different payment verdicts
                      </div>
                      <h2 className="text-base font-bold text-[#111827]">
                        Compare Meera Paper Co.’s two ₹23,600 invoices against PO-7001
                      </h2>
                    </div>
                    <span className="text-xs text-slate-500">
                      Select either bill to open its original PDF and click through every supporting record
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {[
                      {
                        inv: meeraComparisonPair.heldInvoice,
                        tag: 'Held · Delivery already paid',
                        tagClass: 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]',
                        summary:
                          'Billed against DC-118 / GRN-118, which was already settled on prior invoice MP/041 via UTR-731.',
                      },
                      {
                        inv: meeraComparisonPair.readyInvoice,
                        tag: 'Ready · Distinct second delivery accepted',
                        tagClass: 'text-[#065F46] bg-[#ECFDF5] border-[#A7F3D0]',
                        summary:
                          'Billed against separate delivery DC-126 / GRN-126 for the second 100 cartons on PO-7001.',
                      },
                    ].map(({ inv, tag, tagClass, summary }) => {
                      const active = inv.id === selectedInvoiceId;
                      const activeDecision = inv.decisions.find((d) => !d.superseded);
                      return (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => handleSelectInvoice(inv.id, { clearFilters: true })}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                            active
                              ? 'border-[#4338CA] bg-[#EEF2FF]/50'
                              : 'border-slate-200 bg-[#F6F8FB] hover:border-slate-300'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#111827] font-mono">
                              {inv.extracted?.invoiceNumber} · ₹23,600.00
                            </span>
                            <span
                              className={`px-2 py-0.5 text-[11px] font-semibold border rounded-md ${tagClass}`}
                            >
                              {tag}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">{summary}</p>
                          {activeDecision && (
                            <div className="text-[11px] font-medium text-slate-700">
                              Latest decision: {getReviewerDecisionSummary(activeDecision)}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Company Invoices Table + Search & Status Filter */}
              <section className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#111827]">Company Invoices</h2>
                    <p className="text-xs text-slate-500">
                      Originals stored privately · Reconciled strictly against {workspace.company.name}’s
                      records
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-0.5">
                    <button
                      type="button"
                      disabled={isTrialReadOnly || uploadingInvoice}
                      title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                      onClick={() => invoiceInputRef.current?.click()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-lg hover:bg-indigo-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload PDF / Image
                    </button>
                    {isTrialReadOnly && (
                      <span className="text-[11px] text-slate-500">{READ_ONLY_EXPLANATION}</span>
                    )}
                  </div>
                </div>

                {/* Search & Status Filter Toolbar */}
                {workspace.invoices.length > 0 && (
                  <div className="px-5 py-3 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <label className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by invoice #, supplier, PO, or delivery slip…"
                        aria-label="Search company invoices"
                        className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs bg-[#F6F8FB] border border-slate-300 rounded-xl text-[#111827] placeholder:text-slate-400"
                      />
                    </label>

                    <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F4F9] rounded-xl">
                      {(
                        [
                          { id: 'ALL', label: `All (${statusCounts.all})` },
                          { id: 'HELD', label: `Held (${statusCounts.held})` },
                          { id: 'READY', label: `Ready (${statusCounts.ready})` },
                          { id: 'NEEDS_EVIDENCE', label: `Needs evidence (${statusCounts.needsEvidence})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setStatusFilter(f.id)}
                          className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                            statusFilter === f.id
                              ? 'bg-white text-[#4338CA]'
                              : 'text-slate-600 hover:text-[#111827]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {workspace.invoices.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    <div className="text-sm font-semibold text-[#111827]">
                      No business invoices uploaded yet
                    </div>
                    <p className="text-xs text-slate-600 max-w-md mx-auto">
                      Import your Suppliers and Warehouse Receipts (GRNs) via CSV or upload your first
                      invoice PDF/image. Missing company records will be clearly reported rather than
                      using demo data.
                    </p>
                  </div>
                ) : filteredInvoices.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <div className="text-sm font-semibold text-[#111827]">
                      No invoices match the current filter
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('ALL');
                      }}
                      className="text-xs font-semibold text-[#4338CA] underline underline-offset-4 cursor-pointer"
                    >
                      Clear search and filters
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {filteredInvoices.map((inv) => {
                      const isSelected = inv.id === selectedInvoiceId;
                      const activeDecision = inv.decisions.find((d) => !d.superseded);
                      const statusMeta = getStatusDisplay(inv);
                      const systemRecommendationLabel =
                        inv.processingStatus === 'COMPLETED' && inv.latestInvestigation
                          ? getSystemRecommendationLabel(
                              inv.latestInvestigation.status,
                              inv.latestInvestigation.outcomeLabel
                            )
                          : inv.processingStatus === 'EXTRACTION_FAILED'
                            ? `Extraction failed (attempt ${inv.extractionAttempts})`
                            : inv.processingStatus;
                      return (
                        <div
                          key={inv.id}
                          className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isSelected ? 'bg-[#EEF2FF]/60' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectInvoice(inv.id)}
                            className="text-left flex-1 min-w-0 space-y-1.5 cursor-pointer"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-[#111827] truncate">
                                {inv.originalFileName}
                              </span>
                              <span
                                className={`px-2 py-0.5 text-[11px] font-semibold border rounded-md ${statusMeta.textColor} ${statusMeta.bgColor} ${statusMeta.borderColor}`}
                              >
                                System: {systemRecommendationLabel}
                              </span>
                              {activeDecision ? (
                                <span className="px-2 py-0.5 text-[11px] font-semibold border rounded-md text-[#1E3A8A] bg-[#EEF2FF] border-[#C7D2FE]">
                                  Decision: {getReviewerDecisionSummary(activeDecision)}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 text-[11px] font-medium border rounded-md text-slate-600 bg-slate-50 border-slate-200">
                                  Decision: Pending review
                                </span>
                              )}
                              {inv.processingStatus === 'COMPLETED' && (
                                <span className="text-xs font-mono text-slate-500">
                                  v{inv.latestInvestigationVersion}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {inv.extracted?.supplier || 'Supplier pending'} ·{' '}
                              {inv.extracted?.invoiceNumber || 'Invoice # pending'} ·{' '}
                              {inv.latestInvestigation?.invoiceTotalPaise != null
                                ? formatIndianRupeesFromPaise(inv.latestInvestigation.invoiceTotalPaise)
                                : 'Total pending'}
                              {' · Uploaded by '}
                              {inv.uploadedByName || inv.uploadedByEmail || (inv.uploadedByUserId ? 'Teammate' : 'Deleted account')}
                            </div>
                            {activeDecision?.reason && (
                              <div className="text-xs text-slate-600 line-clamp-1">
                                Reviewer note: {activeDecision.reason}
                              </div>
                            )}
                          </button>

                          <div className="flex items-center gap-2 shrink-0">
                            {inv.processingStatus === 'EXTRACTION_FAILED' && (
                              <button
                                type="button"
                                disabled={isTrialReadOnly || retryingInvoiceId === inv.id}
                                title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                                onClick={() => void handleRetryExtraction(inv.id)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#D97706] rounded-lg hover:bg-amber-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                              >
                                {retryingInvoiceId === inv.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-3.5 h-3.5" />
                                )}
                                Retry extraction
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSelectInvoice(inv.id)}
                              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                                isSelected
                                  ? 'bg-[#4338CA] text-white border-[#4338CA]'
                                  : 'bg-white text-[#4338CA] border-slate-300 hover:border-[#4338CA]'
                              }`}
                            >
                              {isSelected ? 'Inspecting' : 'Open'}
                            </button>
                            {(canManageAdminActions || isTrialReadOnly) && (
                              <button
                                type="button"
                                disabled={isTrialReadOnly || deletingInvoiceId === inv.id}
                                title={isTrialReadOnly ? READ_ONLY_EXPLANATION : 'Delete invoice'}
                                aria-label={`Delete ${inv.originalFileName}`}
                                onClick={() => void handleDeleteInvoice(inv.id)}
                                className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#991B1B] bg-white border border-slate-300 rounded-lg hover:bg-[#FEF2F2] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                              >
                                {deletingInvoiceId === inv.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Selected Invoice Detail: Retry Card OR Full EvidenceInspector + Backend Approval */}
              {selectedInvoice && (
                <div className="space-y-6">
                  {selectedInvoice.processingStatus === 'EXTRACTION_FAILED' ? (
                    <section
                      ref={verdictSectionRef}
                      className="border border-[#FECACA] rounded-2xl bg-[#FEF2F2] p-6 space-y-3 scroll-mt-20"
                    >
                      <div className="flex items-start justify-between gap-4 flex-wrap">
                        <div className="space-y-1">
                          <h3
                            ref={verdictHeadingRef}
                            tabIndex={-1}
                            className="text-base font-bold text-[#991B1B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] rounded-md"
                          >
                            Extraction failed for {selectedInvoice.originalFileName}
                          </h3>
                          <p className="text-xs sm:text-sm text-[#7F1D1D]">
                            {selectedInvoice.lastError || 'The document could not be extracted.'} The
                            original file is safely retained—retrying reuses this exact upload without
                            creating a second bill.
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <button
                            type="button"
                            disabled={isTrialReadOnly || retryingInvoiceId === selectedInvoice.id}
                            title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                            onClick={() => void handleRetryExtraction(selectedInvoice.id)}
                            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] rounded-xl hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          >
                            {retryingInvoiceId === selectedInvoice.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <RefreshCw className="w-4 h-4" />
                            )}
                            Retry extraction (attempt #{selectedInvoice.extractionAttempts + 1})
                          </button>
                          {isTrialReadOnly && (
                            <span className="text-[11px] text-[#7F1D1D]">{READ_ONLY_EXPLANATION}</span>
                          )}
                        </div>
                      </div>
                    </section>
                  ) : selectedInvoice.latestInvestigation ? (
                    <>
                      {/* Stale Approval Banner */}
                      {staleConflictMessage && (
                        <div
                          role="alert"
                          className="p-4 rounded-2xl bg-[#FFFBEB] border border-[#F59E0B] text-xs sm:text-sm text-[#92400E] flex items-start gap-2.5"
                        >
                          <TriangleAlert className="w-5 h-5 shrink-0 mt-0.5 text-[#D97706]" />
                          <div>
                            <div className="font-bold">Updated evidence requires a fresh review</div>
                            <p className="mt-0.5">{staleConflictMessage}</p>
                          </div>
                        </div>
                      )}

                      {/* Verdict & Backend Approval Card */}
                      {(() => {
                        const invResult = selectedInvoice.latestInvestigation;
                        const activeDecision =
                          selectedInvoice.decisions.find((d) => !d.superseded) ?? null;
                        const systemRecommendationLabel = getSystemRecommendationLabel(
                          invResult.status,
                          invResult.outcomeLabel
                        );
                        const reviewerDecisionSummary = activeDecision
                          ? getReviewerDecisionSummary(activeDecision)
                          : 'No reviewer decision recorded yet';
                        const isSavedTrialInvestigation =
                          isTrialReadOnly &&
                          invResult.geminiLatencyMs === 0 &&
                          invResult.totalLatencyMs === 0;
                        const matchingSampleId = getSampleIdForInvoiceNumber(
                          selectedInvoice.extracted?.invoiceNumber ??
                            invResult.extracted.invoiceNumber
                        );
                        const statusMeta = getStatusDisplay(selectedInvoice);

                        return (
                          <>
                            <section
                              ref={verdictSectionRef}
                              className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-4 scroll-mt-20"
                            >
                              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                                    <span>Investigation v{selectedInvoice.latestInvestigationVersion}</span>
                                    {isSavedTrialInvestigation && (
                                      <span className="px-2 py-0.5 font-sans text-[11px] font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
                                        Saved trial investigation
                                      </span>
                                    )}
                                    {loadingPreview && <span>· Loading private PDF preview…</span>}
                                  </div>
                                  <h3
                                    ref={verdictHeadingRef}
                                    tabIndex={-1}
                                    className="text-xl font-bold text-[#111827] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] rounded-md"
                                  >
                                    {invResult.headline}
                                  </h3>
                                  <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                                    {invResult.plainEnglishExplanation}
                                  </p>
                                </div>

                                <div className="flex flex-col items-start lg:items-end gap-1.5 shrink-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {matchingSampleId && onRunSampleInDemo && (
                                      <button
                                        type="button"
                                        onClick={() => onRunSampleInDemo(matchingSampleId)}
                                        className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] border border-[#C7D2FE] rounded-xl hover:bg-indigo-100 cursor-pointer whitespace-nowrap"
                                      >
                                        Run this invoice live in Demo →
                                      </button>
                                    )}

                                    {invResult.status === 'READY_FOR_PAYMENT_BATCH' ? (
                                      <button
                                        type="button"
                                        disabled={isTrialReadOnly || recordingDecision}
                                        title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                                        onClick={() => void handleRecordDecision('APPROVED_FOR_BATCH')}
                                        className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#059669] rounded-xl hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                      >
                                        <ShieldCheck className="w-4 h-4" />
                                        Approve for payment batch
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={isTrialReadOnly || recordingDecision}
                                        title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                                        onClick={() => void handleRecordDecision('APPROVED_HOLD')}
                                        className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                      >
                                        <ShieldCheck className="w-4 h-4" />
                                        Approve hold recommendation
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      disabled={isTrialReadOnly}
                                      title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                                      onClick={() => setShowOverrideForm((v) => !v)}
                                      className="min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                    >
                                      {showOverrideForm ? 'Cancel override' : 'Override with reason'}
                                    </button>

                                    {isTrialReadOnly && (
                                      <button
                                        type="button"
                                        disabled
                                        title={READ_ONLY_EXPLANATION}
                                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-300 rounded-xl opacity-45 cursor-not-allowed whitespace-nowrap"
                                      >
                                        <RefreshCw className="w-3.5 h-3.5" />
                                        Retry extraction
                                      </button>
                                    )}

                                    {(canManageAdminActions || isTrialReadOnly) && (
                                      <button
                                        type="button"
                                        disabled={
                                          isTrialReadOnly || deletingInvoiceId === selectedInvoice.id
                                        }
                                        title={
                                          isTrialReadOnly ? READ_ONLY_EXPLANATION : 'Delete invoice'
                                        }
                                        onClick={() => void handleDeleteInvoice(selectedInvoice.id)}
                                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#991B1B] bg-white border border-slate-300 rounded-xl hover:bg-[#FEF2F2] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Delete
                                      </button>
                                    )}
                                  </div>
                                  {isTrialReadOnly && (
                                    <span className="text-[11px] text-slate-500">
                                      {READ_ONLY_EXPLANATION}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Separated System Recommendation vs Latest Reviewer Decision */}
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                                <div className="p-3.5 rounded-xl bg-[#F6F8FB] border border-slate-200/90 space-y-1">
                                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    System recommendation
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`px-2 py-0.5 text-xs font-semibold border rounded-md ${statusMeta.textColor} ${statusMeta.bgColor} ${statusMeta.borderColor}`}
                                    >
                                      {systemRecommendationLabel}
                                    </span>
                                    <span className="text-xs font-mono text-slate-500">
                                      v{selectedInvoice.latestInvestigationVersion}
                                    </span>
                                  </div>
                                </div>

                                <div className="p-3.5 rounded-xl bg-[#F6F8FB] border border-slate-200/90 space-y-1">
                                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Latest reviewer decision
                                  </div>
                                  <div className="text-sm font-semibold text-[#111827]">
                                    {reviewerDecisionSummary}
                                  </div>
                                  {activeDecision?.reason && (
                                    <p className="text-xs text-slate-700 leading-relaxed">
                                      <span className="font-semibold text-[#111827]">Note: </span>
                                      {activeDecision.reason}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Plain-Language Role Split + Promoted Verbatim Excerpt */}
                              <ResultSummaryStrip
                                investigation={invResult}
                                reviewerDecisionSummary={reviewerDecisionSummary}
                                reviewerDecisionNote={activeDecision?.reason ?? null}
                              />

                              {/* Saved Decision History on this Invoice */}
                              {selectedInvoice.decisions.length > 0 && (
                                <div className="p-4 rounded-xl bg-[#F6F8FB] border border-slate-200 space-y-2">
                                  <div className="text-xs font-bold text-[#111827]">
                                    Recorded Decision History ({selectedInvoice.decisions.length})
                                  </div>
                                  <div className="space-y-2.5">
                                    {selectedInvoice.decisions.map((d) => (
                                      <div key={d.id} className="text-xs text-slate-700 space-y-0.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="font-semibold text-[#111827]">
                                            {getReviewerDecisionSummary(d)} ({d.decidedByEmail})
                                          </span>
                                          <span className="font-mono text-slate-500">
                                            v{d.investigationVersion} ·{' '}
                                            {new Date(d.decidedAt).toLocaleString()}
                                          </span>
                                        </div>
                                        <div className="text-slate-600">
                                          System recommendation:{' '}
                                          <span className="font-medium text-[#111827]">
                                            {getSystemRecommendationLabel(
                                              d.systemStatus,
                                              d.systemOutcomeLabel
                                            )}
                                          </span>
                                        </div>
                                        {d.reason && (
                                          <div className="text-slate-700">Reason: {d.reason}</div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {invResult.missingRecords.length > 0 && (
                                <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-1">
                                  <div className="font-semibold">
                                    Missing company evidence (no synthetic books used as fallback):
                                  </div>
                                  <ul className="list-disc pl-4 space-y-0.5">
                                    {invResult.missingRecords.map((item, idx) => (
                                      <li key={idx}>{item}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {!isTrialReadOnly && showOverrideForm && (
                                <div className="p-4 rounded-xl bg-[#F6F8FB] border border-slate-200 space-y-3">
                                  <label className="block space-y-1">
                                    <span className="text-xs font-semibold text-slate-700">
                                      Audit reason (required for override; recorded under{' '}
                                      {sessionInfo?.user.email})
                                    </span>
                                    <textarea
                                      rows={2}
                                      value={decisionNote}
                                      onChange={(e) => setDecisionNote(e.target.value)}
                                      placeholder="Explain why you are overriding the recommendation…"
                                      className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-xl text-[#111827]"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    disabled={recordingDecision || !decisionNote.trim()}
                                    onClick={() => void handleRecordDecision('OVERRIDDEN')}
                                    className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#111827] rounded-xl hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                                  >
                                    Save override to shared audit history
                                  </button>
                                </div>
                              )}
                            </section>

                            {/* Reuse EvidenceInspector + private PDF preview with Demo What-If controls hidden */}
                            <EvidenceInspector
                              investigation={invResult}
                              books={workspace.books}
                              selectedNodeId={selectedNodeId}
                              onSelectNode={setSelectedNodeId}
                              previewFile={previewFile}
                              documentPreviewUrl={documentPreviewUrl}
                              sessionMutations={NOOP_MUTATIONS}
                              togglingMutationKey={null}
                              onToggleMutation={(_key: SessionMutationKey, _next: boolean) => {}}
                              hideDemoMutations
                              isSavedTrialInvestigation={isSavedTrialInvestigation}
                              matchingSampleId={matchingSampleId}
                              onRunSampleInDemo={onRunSampleInDemo}
                            />
                          </>
                        );
                      })()}
                    </>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 2: Company Books Viewer, Verified Bank Details & CSV Importer */}
          {subTab === 'import' && (
            <div className="space-y-6">
              {/* Supplier Verified Bank Details Panel (Change bank details disabled for trial viewers) */}
              <section className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#111827] flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-[#4338CA]" />
                      Verified Supplier Bank Accounts ({workspace.books.suppliers.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Every incoming invoice’s remit-to account is matched against these approved
                      master bank records.
                    </p>
                  </div>
                  {isTrialReadOnly && (
                    <span className="text-xs text-slate-500">{READ_ONLY_EXPLANATION}</span>
                  )}
                </div>

                {workspace.books.suppliers.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No suppliers imported yet. Upload a Suppliers Master CSV below to add verified bank
                    accounts.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {workspace.books.suppliers.map((sup) => {
                      const isEditing = editingBankSupplierCode === sup.recordId;
                      return (
                        <div key={sup.recordId} className="px-5 py-3.5 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-0.5 text-xs">
                              <div className="font-semibold text-[#111827] text-sm">
                                {sup.supplierName}{' '}
                                <span className="font-mono text-xs text-slate-500">
                                  ({sup.recordId})
                                </span>
                              </div>
                              <div className="text-slate-600 font-mono">
                                {sup.approvedBankName} · {sup.approvedAccountMasked} · IFSC{' '}
                                {sup.approvedIfsc} · GSTIN {sup.gstin}
                              </div>
                              <div className="text-slate-500">
                                Verified callback contact: {sup.verifiedContactName} ·{' '}
                                {sup.verifiedContactPhone}
                              </div>
                            </div>

                            <div className="flex flex-col items-start sm:items-end gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={isTrialReadOnly || !canManageAdminActions}
                                title={
                                  isTrialReadOnly
                                    ? READ_ONLY_EXPLANATION
                                    : !canManageAdminActions
                                      ? 'Only company Owners or Admins can change verified bank details.'
                                      : undefined
                                }
                                onClick={() => {
                                  setEditingBankSupplierCode(sup.recordId);
                                  setEditBankName(sup.approvedBankName);
                                  setEditBankLast4(sup.approvedAccountLast4);
                                  setEditBankIfsc(sup.approvedIfsc);
                                }}
                                className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-lg hover:bg-indigo-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                              >
                                Change bank details
                              </button>
                              {isTrialReadOnly && (
                                <span className="text-[11px] text-slate-500">
                                  {READ_ONLY_EXPLANATION}
                                </span>
                              )}
                            </div>
                          </div>

                          {!isTrialReadOnly && isEditing && (
                            <form
                              onSubmit={handleSaveSupplierBankDetails}
                              className="p-4 rounded-xl bg-[#F6F8FB] border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                            >
                              <label className="block space-y-1">
                                <span className="text-xs font-semibold text-slate-700">Bank name</span>
                                <input
                                  type="text"
                                  required
                                  value={editBankName}
                                  onChange={(e) => setEditBankName(e.target.value)}
                                  className="w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-[#111827]"
                                />
                              </label>
                              <label className="block space-y-1">
                                <span className="text-xs font-semibold text-slate-700">
                                  Account last 4
                                </span>
                                <input
                                  type="text"
                                  required
                                  maxLength={4}
                                  value={editBankLast4}
                                  onChange={(e) => setEditBankLast4(e.target.value)}
                                  className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-[#111827]"
                                />
                              </label>
                              <label className="block space-y-1">
                                <span className="text-xs font-semibold text-slate-700">IFSC</span>
                                <input
                                  type="text"
                                  required
                                  maxLength={11}
                                  value={editBankIfsc}
                                  onChange={(e) => setEditBankIfsc(e.target.value)}
                                  className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-[#111827]"
                                />
                              </label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={savingBankDetails}
                                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-[#4338CA] rounded-lg hover:bg-[#3730A3] disabled:opacity-50 cursor-pointer"
                                >
                                  {savingBankDetails ? 'Saving…' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingBankSupplierCode(null)}
                                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* CSV Importer */}
              <section className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[#111827]">
                      Import Company Books via CSV
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600">
                      Preview parsed rows and fix any validation errors before saving. Existing
                      invoices automatically re-check against newly imported records.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDownloadCsvTemplate(csvKind)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-xl hover:bg-indigo-100 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download {csvKind.replace('_', ' ')} CSV template
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ['suppliers', 'Suppliers Master CSV'],
                      ['receipts', 'Warehouse Receipts (GRN) CSV'],
                      ['purchase_orders', 'Purchase Orders CSV'],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setCsvKind(kind);
                        setCsvPreview(null);
                      }}
                      className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer ${
                        csvKind === kind
                          ? 'bg-[#4338CA] text-white border-[#4338CA]'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-[#4338CA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Paste CSV rows or load a .csv file
                    </span>
                    <button
                      type="button"
                      disabled={isTrialReadOnly}
                      title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                      onClick={() => csvFileInputRef.current?.click()}
                      className="text-xs font-semibold text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Choose .csv file
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    disabled={isTrialReadOnly}
                    value={csvText}
                    onChange={(e) => {
                      setCsvText(e.target.value);
                      setCsvPreview(null);
                    }}
                    placeholder={
                      isTrialReadOnly
                        ? READ_ONLY_EXPLANATION
                        : 'Paste CSV headers and rows here...'
                    }
                    className="w-full p-3 font-mono text-xs bg-[#F6F8FB] border border-slate-300 rounded-xl text-[#111827] disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isTrialReadOnly || previewingCsv || !csvText.trim()}
                    title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                    onClick={() => void handlePreviewCsv()}
                    className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-xl hover:bg-indigo-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {previewingCsv && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Preview & Validate CSV
                  </button>

                  {isTrialReadOnly ? (
                    <>
                      <button
                        type="button"
                        disabled
                        title={READ_ONLY_EXPLANATION}
                        className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl opacity-45 cursor-not-allowed"
                      >
                        Import CSV
                      </button>
                      <span className="text-xs text-slate-500">{READ_ONLY_EXPLANATION}</span>
                    </>
                  ) : (
                    csvPreview && (
                      <button
                        type="button"
                        disabled={
                          committingCsv ||
                          csvPreview.errorCount > 0 ||
                          csvPreview.validRowsCount === 0
                        }
                        onClick={() => void handleCommitCsv()}
                        className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-40 cursor-pointer"
                      >
                        {committingCsv && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Save {csvPreview.validRowsCount} validated row(s)
                      </button>
                    )
                  )}
                </div>

                {csvPreview && !isTrialReadOnly && (
                  <div className="space-y-4 pt-2 border-t border-slate-200">
                    <div className="text-xs font-mono tabular-nums text-slate-600">
                      Rows parsed: {csvPreview.totalRows} · Valid: {csvPreview.validRowsCount} ·
                      Errors:{' '}
                      <span
                        className={
                          csvPreview.errorCount > 0
                            ? 'text-[#DC2626] font-semibold'
                            : 'text-[#059669] font-semibold'
                        }
                      >
                        {csvPreview.errorCount}
                      </span>
                    </div>

                    {csvPreview.errors.length > 0 && (
                      <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] space-y-1.5 text-xs text-[#991B1B]">
                        <div className="font-semibold">Fix these validation errors before saving:</div>
                        <ul className="list-disc pl-4 space-y-0.5 font-mono">
                          {csvPreview.errors.slice(0, 20).map((err, idx) => (
                            <li key={idx}>
                              Row {err.rowNumber} ({err.field}): {err.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {csvPreview.previewRows.length > 0 && (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[#F1F4F9] text-slate-600 font-mono">
                            <tr>
                              {Object.keys(csvPreview.previewRows[0]).map((col) => (
                                <th key={col} className="px-3 py-2 font-semibold whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 font-mono">
                            {csvPreview.previewRows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {Object.values(row).map((val, cIdx) => (
                                  <td key={cIdx} className="px-3 py-2 whitespace-nowrap text-slate-800">
                                    {String(val ?? '—')}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Full Read-Only Inspection of Company Books in PostgreSQL */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-[#111827]">
                  <BookOpen className="w-4 h-4 text-[#4338CA]" />
                  <span>Full Company Books ({workspace.company.name})</span>
                </div>
                <CompanyBooksView books={workspace.books} />
              </div>
            </div>
          )}

          {/* SUB-TAB 3: Team Membership & Shared Audit History */}
          {subTab === 'audit' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-7 border border-slate-200/90 rounded-2xl bg-white overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200">
                  <h2 className="text-sm font-bold text-[#111827]">
                    Shared Company Approval Audit History
                  </h2>
                  <p className="text-xs text-slate-500">
                    Every decision is tied to the reviewer and exact investigation version.
                  </p>
                </div>
                {workspace.auditHistory.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No decisions have been recorded yet in this workspace.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {workspace.auditHistory.map((d) => (
                      <div key={d.id} className="p-4 space-y-1 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#111827]">
                            {getReviewerDecisionSummary(d)} · {d.invoiceFileName || d.invoiceId}
                          </span>
                          <span className="font-mono text-slate-500">
                            v{d.investigationVersion} · {new Date(d.decidedAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          Reviewer:{' '}
                          <span className="font-medium text-[#111827]">{d.decidedByName}</span> (
                          {d.decidedByEmail}) · System recommendation:{' '}
                          <span className="font-medium text-[#111827]">
                            {getSystemRecommendationLabel(d.systemStatus, d.systemOutcomeLabel)}
                          </span>
                        </div>
                        {d.reason && <div className="text-slate-700">Reason: {d.reason}</div>}
                        {d.superseded && (
                          <div className="text-[#B45309] font-medium">
                            Superseded: {d.supersededReason || 'Newer evidence or decision recorded'}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="lg:col-span-5 border border-slate-200/90 rounded-2xl bg-white p-5 space-y-5">
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-[#111827] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#4338CA]" />
                    Authorized Company Members
                  </h3>
                  <div className="divide-y divide-slate-100 text-xs">
                    {workspace.members.map((m) => (
                      <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#111827] truncate">{m.displayName}</div>
                          <div className="text-slate-500 truncate">{m.email}</div>
                        </div>
                        <span className="font-mono text-[#4338CA] shrink-0">{m.role}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {(canManageAdminActions || isTrialReadOnly) && (
                  <form
                    onSubmit={handleInviteTeammate}
                    className="pt-4 border-t border-slate-200 space-y-3"
                  >
                    <div className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                      <UserPlus className="w-4 h-4 text-[#4338CA]" />
                      Invite a teammate (Google Sign-In)
                    </div>
                    <input
                      type="email"
                      required
                      disabled={isTrialReadOnly}
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder={isTrialReadOnly ? READ_ONLY_EXPLANATION : 'teammate@company.com'}
                      className="w-full min-h-[40px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl text-[#111827] disabled:opacity-55 disabled:cursor-not-allowed"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        disabled={isTrialReadOnly}
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as 'REVIEWER' | 'ADMIN')}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl text-[#111827] disabled:opacity-55 disabled:cursor-not-allowed"
                      >
                        <option value="REVIEWER">Reviewer</option>
                        <option value="ADMIN">Admin</option>
                      </select>
                      <button
                        type="submit"
                        disabled={isTrialReadOnly || invitingMember}
                        title={isTrialReadOnly ? READ_ONLY_EXPLANATION : undefined}
                        className="min-h-[40px] flex-1 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {invitingMember ? 'Inviting…' : 'Send invite'}
                      </button>
                    </div>
                    {isTrialReadOnly && (
                      <div className="text-[11px] text-slate-500">{READ_ONLY_EXPLANATION}</div>
                    )}
                  </form>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
