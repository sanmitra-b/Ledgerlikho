import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Building2,
  CheckCircle2,
  Download,
  FileSearch,
  FlaskConical,
  Info,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { AboutView } from './components/AboutView';
import { AshaIcon } from './components/AshaIcon';
import { BusinessWorkspaceView } from './components/BusinessWorkspaceView';
import { CompanyBooksView } from './components/CompanyBooksView';
import { DecisionPanel } from './components/DecisionPanel';
import { EvidenceInspector } from './components/EvidenceInspector';
import { JUDGE_RUBRIC_SCENARIOS, JudgeDemoView } from './components/JudgeDemoView';
import { LedgerLikhoIcon } from './components/LedgerLikhoIcon';
import { PlainEnglishGlossary } from './components/QuickWalkthrough';
import { ResultSummaryStrip } from './components/ResultSummaryStrip';
import { TestInvoicesView } from './components/TestInvoicesView';
import {
  arrayBufferToBase64,
  downloadSamplePdfById,
  fetchSamplePdfAsFile,
} from './lib/pdfTools';
import {
  clearDemoReviews,
  createReviewId,
  getOrCreateDemoSessionId,
  loadLastOpenCaseKey,
  loadSavedReviews,
  markSupersededReviewsForCase,
  saveLastOpenCaseKey,
  upsertSavedReview,
} from './lib/storage';
import {
  SAMPLE_ID_BY_INVOICE_NUMBER,
  getSystemRecommendationLabel,
} from './lib/investigationSummary';
import { formatIndianRupeesFromPaise } from './shared/currency';
import type {
  CompanyBooksSnapshot,
  HumanDecisionAction,
  InvestigationResult,
  RecommendationStatus,
  SampleInvoiceDescriptor,
  SavedCaseReview,
  SessionMutationKey,
  SessionMutationsState,
} from './shared/types';

type TopSection = 'demo' | 'business' | 'about';
type DemoSubTab = 'scenarios' | 'review' | 'books' | 'samples';
type NavTarget = 'demo' | 'scenarios' | 'review' | 'books' | 'samples' | 'business' | 'about';

const EMPTY_DROP_ART_URL = '/src/assets/images/empty_invoice_drop_1795845427993.jpg';

const DEFAULT_SESSION_MUTATIONS: SessionMutationsState = {
  verifiedBankChange6621Added: false,
  grn312Removed: false,
  grn409Added: false,
  grn126Removed: false,
};

const MUTATION_REASON_MESSAGES: Record<
  SessionMutationKey,
  { activated: string; deactivated: string; toastOn: string; toastOff: string }
> = {
  verifiedBankChange6621Added: {
    activated:
      'Session evidence changed: verified supplier bank-change record REC-VBC-209 (•••• 6621) added.',
    deactivated:
      'Session evidence changed: verified supplier bank-change record REC-VBC-209 removed.',
    toastOn: 'What-If ON: Verified bank callback REC-VBC-209 (•••• 6621) added',
    toastOff: 'What-If OFF: Restored baseline bank master',
  },
  grn312Removed: {
    activated: 'Session evidence changed: warehouse inspection record GRN-312 removed.',
    deactivated: 'Session evidence changed: warehouse inspection record GRN-312 restored.',
    toastOn: 'What-If ON: Warehouse inspection GRN-312 removed',
    toastOff: 'What-If OFF: Warehouse inspection GRN-312 restored',
  },
  grn409Added: {
    activated: 'Session evidence changed: additional partial receipt GRN-409 (+20 cartons) added.',
    deactivated: 'Session evidence changed: additional partial receipt GRN-409 removed.',
    toastOn: 'What-If ON: Final receipt GRN-409 (+20 cartons) added',
    toastOff: 'What-If OFF: Removed partial receipt GRN-409',
  },
  grn126Removed: {
    activated: 'Session evidence changed: warehouse receipt GRN-126 removed.',
    deactivated: 'Session evidence changed: warehouse receipt GRN-126 restored.',
    toastOn: 'What-If ON: Second receipt GRN-126 removed',
    toastOff: 'What-If OFF: Second receipt GRN-126 restored',
  },
};

function isHoldRecommendation(status: RecommendationStatus): boolean {
  return status !== 'READY_FOR_PAYMENT_BATCH' && status !== 'NEEDS_EVIDENCE';
}

function getNavStateFromPathname(pathname: string): {
  topSection: TopSection;
  demoSubTab: DemoSubTab;
} {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/business' || normalized.startsWith('/business/')) {
    return { topSection: 'business', demoSubTab: 'scenarios' };
  }
  if (normalized === '/about' || normalized.startsWith('/about/')) {
    return { topSection: 'about', demoSubTab: 'scenarios' };
  }
  if (normalized === '/review') {
    return { topSection: 'demo', demoSubTab: 'review' };
  }
  if (normalized === '/books') {
    return { topSection: 'demo', demoSubTab: 'books' };
  }
  if (normalized === '/samples') {
    return { topSection: 'demo', demoSubTab: 'samples' };
  }
  return { topSection: 'demo', demoSubTab: 'scenarios' };
}

function getPathnameForNav(topSection: TopSection, demoSubTab: DemoSubTab): string {
  if (topSection === 'business') return '/business';
  if (topSection === 'about') return '/about';
  if (demoSubTab === 'review') return '/review';
  if (demoSubTab === 'books') return '/books';
  if (demoSubTab === 'samples') return '/samples';
  return '/';
}

export default function App() {
  const [initialNav] = useState(() =>
    typeof window !== 'undefined'
      ? getNavStateFromPathname(window.location.pathname)
      : { topSection: 'demo' as TopSection, demoSubTab: 'scenarios' as DemoSubTab }
  );
  const [topSection, setTopSection] = useState<TopSection>(initialNav.topSection);
  const [demoSubTab, setDemoSubTab] = useState<DemoSubTab>(initialNav.demoSubTab);
  const [sessionId] = useState<string>(() => getOrCreateDemoSessionId());
  const [books, setBooks] = useState<CompanyBooksSnapshot | null>(null);
  const [samples, setSamples] = useState<SampleInvoiceDescriptor[]>([]);
  const [sessionMutations, setSessionMutations] = useState<SessionMutationsState>(
    DEFAULT_SESSION_MUTATIONS
  );
  const [togglingMutationKey, setTogglingMutationKey] = useState<SessionMutationKey | null>(null);
  const [, setConfiguredModel] = useState<string>('gemini-4-hydrogen');

  const syncHistoryPath = (nextTop: TopSection, nextSub: DemoSubTab) => {
    if (typeof window === 'undefined') return;
    const nextPath = getPathnameForNav(nextTop, nextSub);
    const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (currentPath !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  };

  const navigateTo = (target: NavTarget) => {
    if (target === 'business' || target === 'about') {
      setTopSection(target);
      syncHistoryPath(target, demoSubTab);
      return;
    }
    const nextSub: DemoSubTab = target === 'demo' ? 'scenarios' : target;
    setTopSection('demo');
    setDemoSubTab(nextSub);
    syncHistoryPath('demo', nextSub);
  };

  useEffect(() => {
    const handlePopState = () => {
      const next = getNavStateFromPathname(window.location.pathname);
      setTopSection(next.topSection);
      setDemoSubTab(next.demoSubTab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [investigation, setInvestigation] = useState<InvestigationResult | null>(null);
  const [resultsBySampleId, setResultsBySampleId] = useState<Record<string, InvestigationResult>>(
    {}
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>('NODE-INCOMING-DOC');
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [documentPreviewUrl, setDocumentPreviewUrl] = useState<string | null>(null);
  const [downloadingSampleId, setDownloadingSampleId] = useState<string | null>(null);

  const [isInvestigating, setIsInvestigating] = useState<boolean>(false);
  const [investigationStage, setInvestigationStage] = useState<string>('');
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [emptyArtFailed, setEmptyArtFailed] = useState<boolean>(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    retryable: boolean;
  } | null>(null);
  const [lastSubmittedFile, setLastSubmittedFile] = useState<File | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [batchState, setBatchState] = useState<{
    running: boolean;
    currentSampleId: string | null;
    completedCount: number;
    totalCount: number;
    error: string | null;
  }>({
    running: false,
    currentSampleId: null,
    completedCount: 0,
    totalCount: JUDGE_RUBRIC_SCENARIOS.length,
    error: null,
  });
  const batchAbortRef = useRef<boolean>(false);

  const [savedReviews, setSavedReviews] = useState<SavedCaseReview[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const queueSectionRef = useRef<HTMLElement | null>(null);
  const verdictSectionRef = useRef<HTMLElement | null>(null);
  const decisionActionRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  };

  // Hydrate synthetic books, session state, health config, and device-local saved reviews on mount
  useEffect(() => {
    const stored = loadSavedReviews();
    setSavedReviews(stored);

    const lastCaseKey = loadLastOpenCaseKey();
    if (lastCaseKey) {
      const matched =
        stored.find((r) => r.caseKey === lastCaseKey && !r.superseded && r.savedInvestigation) ??
        stored.find((r) => r.caseKey === lastCaseKey && r.savedInvestigation);
      if (matched && matched.savedInvestigation) {
        setInvestigation(matched.savedInvestigation);
        setSelectedNodeId(
          matched.savedInvestigation.evidenceChain[0]?.nodeId ?? 'NODE-INCOMING-DOC'
        );
        const sampleKey = SAMPLE_ID_BY_INVOICE_NUMBER[matched.invoiceNumber.trim().toUpperCase()];
        if (sampleKey) {
          fetchSamplePdfAsFile(sampleKey)
            .then((f) => setPreviewFile(f))
            .catch(() => {});
        }
      }
    }

    fetch('/api/books', {
      headers: {
        'X-Ledgerly-Session-Id': sessionId,
      },
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed to load books'))))
      .then(
        (data: {
          books: CompanyBooksSnapshot;
          samples: SampleInvoiceDescriptor[];
          sessionState?: Partial<SessionMutationsState>;
        }) => {
          setBooks(data.books);
          setSamples(data.samples);
          if (data.sessionState) {
            setSessionMutations({
              ...DEFAULT_SESSION_MUTATIONS,
              ...data.sessionState,
            });
          }
        }
      )
      .catch(() => {});

    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configuredModel?: string } | null) => {
        if (data?.configuredModel) {
          setConfiguredModel(data.configuredModel);
        }
      })
      .catch(() => {});

    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [sessionId]);

  const scrollToVerdictSmoothly = () => {
    window.setTimeout(() => {
      verdictSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const updatePreviewBlob = (file: File) => {
    setPreviewFile(file);
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    const nextUrl = URL.createObjectURL(file);
    blobUrlRef.current = nextUrl;
    setDocumentPreviewUrl(nextUrl);
  };

  // Unified processing path used identically by sample PDFs and user file uploads
  const submitInvoiceFileForInvestigation = async (file: File, sampleIdHint?: string) => {
    navigateTo('review');
    setErrorState(null);

    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg'];
    if (file.type && !allowedTypes.includes(file.type)) {
      setInvestigation(null);
      setErrorState({
        message: 'Unsupported file format. Please upload a PDF, PNG, or JPEG invoice.',
        retryable: false,
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setInvestigation(null);
      setErrorState({
        message: 'File exceeds the 5 MB demo upload limit. Please choose a smaller PDF or image.',
        retryable: false,
      });
      return;
    }

    setLastSubmittedFile(file);
    updatePreviewBlob(file);
    setIsInvestigating(true);
    setInvestigation(null);
    setInvestigationStage(
      'Gemini is reading your invoice and LedgerLikho is checking warehouse receipts and bank details in exact paise…'
    );

    try {
      const arrayBuf = await file.arrayBuffer();
      const dataBase64 = arrayBufferToBase64(arrayBuf);

      const response = await fetch('/api/investigate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ledgerly-Session-Id': sessionId,
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/pdf',
          dataBase64,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        investigation?: InvestigationResult;
        sessionState?: Partial<SessionMutationsState>;
        error?: string;
        retryable?: boolean;
      };

      if (!response.ok || !payload.investigation) {
        setInvestigation(null);
        setErrorState({
          message:
            payload.error ||
            `Server returned HTTP ${response.status}. No recommendation was generated.`,
          retryable: payload.retryable ?? true,
        });
        return;
      }

      if (payload.sessionState) {
        setSessionMutations({
          ...DEFAULT_SESSION_MUTATIONS,
          ...payload.sessionState,
        });
      }

      const nextInv = payload.investigation;
      const updatedReviews = markSupersededReviewsForCase({
        caseKey: nextInv.caseKey,
        newEvidenceFingerprint: nextInv.evidenceFingerprint,
        reason: 'Superseded by a newer investigation under updated ledger evidence.',
      });
      setSavedReviews(updatedReviews);

      const inferredSampleId =
        sampleIdHint ??
        (nextInv.extracted.invoiceNumber
          ? SAMPLE_ID_BY_INVOICE_NUMBER[nextInv.extracted.invoiceNumber.trim().toUpperCase()]
          : undefined);
      if (inferredSampleId) {
        setResultsBySampleId((prev) => ({
          ...prev,
          [inferredSampleId]: nextInv,
        }));
      }

      setInvestigation(nextInv);
      setSelectedNodeId(nextInv.evidenceChain[0]?.nodeId ?? 'NODE-INCOMING-DOC');
      saveLastOpenCaseKey(nextInv.caseKey);
      scrollToVerdictSmoothly();
    } catch (err) {
      setInvestigation(null);
      setErrorState({
        message:
          err instanceof Error
            ? `Network error while contacting LedgerLikho backend: ${err.message}. No recommendation was generated.`
            : 'Could not reach LedgerLikho backend. No recommendation was generated.',
        retryable: true,
      });
    } finally {
      setIsInvestigating(false);
      setInvestigationStage('');
    }
  };

  // Fetches the bundled sample PDF (%PDF- verified) and sends it through the identical upload path
  const handleInvestigateSampleById = async (sampleId: string) => {
    navigateTo('review');
    setErrorState(null);
    setIsInvestigating(true);
    setInvestigation(null);
    setInvestigationStage(`Opening verified invoice PDF (${sampleId.toUpperCase()})…`);

    try {
      const sampleFile = await fetchSamplePdfAsFile(sampleId);
      await submitInvoiceFileForInvestigation(sampleFile, sampleId);
    } catch (err) {
      setIsInvestigating(false);
      setInvestigationStage('');
      setInvestigation(null);
      setErrorState({
        message:
          err instanceof Error
            ? `Could not load sample invoice PDF: ${err.message}`
            : 'Could not load sample invoice PDF.',
        retryable: true,
      });
    }
  };

  // Opens an already-evaluated scenario from Judge Demo directly inside Payment review
  const handleOpenCachedInPaymentReview = (sampleId: string) => {
    const cached = resultsBySampleId[sampleId];
    if (!cached) {
      void handleInvestigateSampleById(sampleId);
      return;
    }

    setErrorState(null);
    setInvestigation(cached);
    setSelectedNodeId(cached.evidenceChain[0]?.nodeId ?? 'NODE-INCOMING-DOC');
    saveLastOpenCaseKey(cached.caseKey);
    navigateTo('review');
    scrollToVerdictSmoothly();

    fetchSamplePdfAsFile(sampleId)
      .then((file) => {
        setLastSubmittedFile(file);
        updatePreviewBlob(file);
      })
      .catch(() => {});
  };

  // Sequential live runner for all 5 rubric scenarios on Judge Demo
  const handleRunAllFiveLive = async () => {
    if (batchState.running || isInvestigating) return;
    batchAbortRef.current = false;

    setBatchState({
      running: true,
      currentSampleId: JUDGE_RUBRIC_SCENARIOS[0]?.sampleId ?? null,
      completedCount: 0,
      totalCount: JUDGE_RUBRIC_SCENARIOS.length,
      error: null,
    });

    let completed = 0;
    for (const scenario of JUDGE_RUBRIC_SCENARIOS) {
      if (batchAbortRef.current) {
        break;
      }

      setBatchState((prev) => ({
        ...prev,
        currentSampleId: scenario.sampleId,
        completedCount: completed,
      }));

      try {
        const sampleFile = await fetchSamplePdfAsFile(scenario.sampleId);
        if (batchAbortRef.current) break;

        const arrayBuf = await sampleFile.arrayBuffer();
        const dataBase64 = arrayBufferToBase64(arrayBuf);

        const response = await fetch('/api/investigate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Ledgerly-Session-Id': sessionId,
          },
          body: JSON.stringify({
            fileName: sampleFile.name,
            mimeType: sampleFile.type || 'application/pdf',
            dataBase64,
          }),
        });

        const payload = (await response.json().catch(() => ({}))) as {
          investigation?: InvestigationResult;
          sessionState?: Partial<SessionMutationsState>;
          error?: string;
        };

        if (!response.ok || !payload.investigation) {
          setBatchState({
            running: false,
            currentSampleId: null,
            completedCount: completed,
            totalCount: JUDGE_RUBRIC_SCENARIOS.length,
            error:
              payload.error ||
              `Scenario ${scenario.number} (${scenario.invoiceNumber}) failed with HTTP ${response.status}.`,
          });
          return;
        }

        const nextInv = payload.investigation;
        if (payload.sessionState) {
          setSessionMutations({
            ...DEFAULT_SESSION_MUTATIONS,
            ...payload.sessionState,
          });
        }

        const updatedReviews = markSupersededReviewsForCase({
          caseKey: nextInv.caseKey,
          newEvidenceFingerprint: nextInv.evidenceFingerprint,
          reason: 'Superseded by a newer investigation under updated ledger evidence.',
        });
        setSavedReviews(updatedReviews);

        setResultsBySampleId((prev) => ({
          ...prev,
          [scenario.sampleId]: nextInv,
        }));

        setInvestigation((currentOpen) => {
          if (currentOpen && currentOpen.caseKey === nextInv.caseKey) {
            return nextInv;
          }
          return currentOpen;
        });

        completed += 1;
        setBatchState((prev) => ({
          ...prev,
          completedCount: completed,
        }));
      } catch (err) {
        setBatchState({
          running: false,
          currentSampleId: null,
          completedCount: completed,
          totalCount: JUDGE_RUBRIC_SCENARIOS.length,
          error:
            err instanceof Error
              ? `Network error on ${scenario.invoiceNumber}: ${err.message}`
              : `Network error while evaluating ${scenario.invoiceNumber}.`,
        });
        return;
      }
    }

    setBatchState((prev) => ({
      ...prev,
      running: false,
      currentSampleId: null,
    }));
    if (!batchAbortRef.current && completed === JUDGE_RUBRIC_SCENARIOS.length) {
      showToast('All 5 scenarios checked live via Gemini & company books');
    }
  };

  const handleStopBatchRun = () => {
    batchAbortRef.current = true;
    setBatchState((prev) => ({
      ...prev,
      running: false,
      currentSampleId: null,
    }));
  };

  // Unified session-scoped ledger mutations handler for Scenarios 2–5
  const handleToggleMutation = async (key: SessionMutationKey, nextValue: boolean) => {
    setTogglingMutationKey(key);
    setErrorState(null);

    try {
      const reconcileContexts = Object.entries(resultsBySampleId).map(([sampleKey, resItem]) => ({
        key: sampleKey,
        extracted: resItem.extracted,
        sourceFileName: resItem.sourceFileName,
        sourceMimeType: resItem.sourceMimeType,
        modelUsed: resItem.modelUsed,
        geminiLatencyMs: resItem.geminiLatencyMs,
      }));

      const res = await fetch('/api/session/mutations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ledgerly-Session-Id': sessionId,
        },
        body: JSON.stringify({
          mutations: { [key]: nextValue },
          ...(investigation
            ? {
                reconcileContext: {
                  extracted: investigation.extracted,
                  sourceFileName: investigation.sourceFileName,
                  sourceMimeType: investigation.sourceMimeType,
                  modelUsed: investigation.modelUsed,
                  geminiLatencyMs: investigation.geminiLatencyMs,
                },
              }
            : {}),
          reconcileContexts,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        sessionState?: Partial<SessionMutationsState>;
        books?: CompanyBooksSnapshot;
        investigation?: InvestigationResult | null;
        reconciledByKey?: Record<string, InvestigationResult>;
        error?: string;
      };

      if (!res.ok) {
        setErrorState({
          message: data.error || 'Could not update session evidence state.',
          retryable: false,
        });
        return;
      }

      if (data.sessionState) {
        setSessionMutations({
          ...DEFAULT_SESSION_MUTATIONS,
          ...data.sessionState,
        });
      }
      if (data.books) {
        setBooks(data.books);
      }

      const reasonText = nextValue
        ? MUTATION_REASON_MESSAGES[key].activated
        : MUTATION_REASON_MESSAGES[key].deactivated;

      let latestReviews = loadSavedReviews();
      if (data.reconciledByKey) {
        setResultsBySampleId((prev) => ({
          ...prev,
          ...data.reconciledByKey,
        }));
        for (const updatedInv of Object.values(data.reconciledByKey)) {
          latestReviews = markSupersededReviewsForCase({
            caseKey: updatedInv.caseKey,
            newEvidenceFingerprint: updatedInv.evidenceFingerprint,
            reason: reasonText,
          });
        }
      }

      if (data.investigation) {
        latestReviews = markSupersededReviewsForCase({
          caseKey: data.investigation.caseKey,
          newEvidenceFingerprint: data.investigation.evidenceFingerprint,
          reason: reasonText,
        });
        setInvestigation(data.investigation);
        setSelectedNodeId(data.investigation.evidenceChain[0]?.nodeId ?? 'NODE-INCOMING-DOC');
      }

      setSavedReviews(latestReviews);
      showToast(
        nextValue ? MUTATION_REASON_MESSAGES[key].toastOn : MUTATION_REASON_MESSAGES[key].toastOff
      );
    } catch (err) {
      setErrorState({
        message:
          err instanceof Error
            ? `Could not update session evidence: ${err.message}`
            : 'Could not update session evidence.',
        retryable: false,
      });
    } finally {
      setTogglingMutationKey(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected) return;
    void submitInvoiceFileForInvestigation(selected);
  };

  const handleDropZoneDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (isInvestigating || batchState.running) return;
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      void submitInvoiceFileForInvestigation(dropped);
    }
  };

  const handleRecordHumanDecision = (params: {
    action: HumanDecisionAction;
    actionLabel: string;
    reason: string | null;
  }) => {
    if (!investigation) return;

    const entry: SavedCaseReview = {
      reviewId: createReviewId(),
      caseKey: investigation.caseKey,
      evidenceFingerprint: investigation.evidenceFingerprint,
      sourceFileName: investigation.sourceFileName,
      supplierName: investigation.extracted.supplier ?? 'Unknown supplier',
      invoiceNumber: investigation.extracted.invoiceNumber ?? investigation.sourceFileName,
      invoiceTotalPaise: investigation.invoiceTotalPaise,
      proposedHoldPaise: investigation.proposedHoldPaise,
      disputedPaise: investigation.disputedPaise,
      systemRecommendation: {
        status: investigation.status,
        outcomeLabel: investigation.outcomeLabel,
        headline: investigation.headline,
        recordedAt: investigation.investigatedAt,
      },
      humanDecision: {
        action: params.action,
        actionLabel: params.actionLabel,
        reason: params.reason,
        decidedBy: books?.reviewerName ? `${books.reviewerName} (Bookkeeper)` : 'Asha (Bookkeeper)',
        decidedAt: new Date().toISOString(),
      },
      savedInvestigation: investigation,
    };

    const next = upsertSavedReview(entry);
    setSavedReviews(next);
    showToast(`${params.actionLabel} — saved on this device`);
  };

  const handleReopenSavedCase = (review: SavedCaseReview) => {
    if (!review.savedInvestigation) return;
    setErrorState(null);
    setInvestigation(review.savedInvestigation);
    setSelectedNodeId(
      review.savedInvestigation.evidenceChain[0]?.nodeId ?? 'NODE-INCOMING-DOC'
    );
    saveLastOpenCaseKey(review.caseKey);
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setDocumentPreviewUrl(null);
    setPreviewFile(null);

    const sampleKey = SAMPLE_ID_BY_INVOICE_NUMBER[review.invoiceNumber.trim().toUpperCase()];
    if (sampleKey) {
      fetchSamplePdfAsFile(sampleKey)
        .then((f) => setPreviewFile(f))
        .catch(() => {});
    }
    navigateTo('review');
    scrollToVerdictSmoothly();
  };

  const handleResetDemo = () => {
    batchAbortRef.current = true;
    clearDemoReviews();
    setSavedReviews([]);
    setResultsBySampleId({});
    setBatchState({
      running: false,
      currentSampleId: null,
      completedCount: 0,
      totalCount: JUDGE_RUBRIC_SCENARIOS.length,
      error: null,
    });
    setInvestigation(null);
    setErrorState(null);
    setPreviewFile(null);
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setDocumentPreviewUrl(null);

    fetch('/api/session/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ledgerly-Session-Id': sessionId,
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (data: {
          sessionState?: Partial<SessionMutationsState>;
          books?: CompanyBooksSnapshot;
        } | null) => {
          setSessionMutations({
            ...DEFAULT_SESSION_MUTATIONS,
            ...(data?.sessionState ?? {}),
          });
          if (data?.books) {
            setBooks(data.books);
          }
          showToast('Session books & saved demo decisions reset');
        }
      )
      .catch(() => {});
  };

  const fridayBatchSamples = samples.filter((s) => s.group === 'FRIDAY_BATCH_QUEUE');

  const currentDecisionForActive = investigation
    ? savedReviews.find(
        (r) =>
          r.caseKey === investigation.caseKey &&
          !r.superseded &&
          r.evidenceFingerprint === investigation.evidenceFingerprint
      )
    : undefined;

  const activeWorkflowStep: 1 | 2 | 3 = !investigation
    ? 1
    : currentDecisionForActive
      ? 3
      : 2;

  const showSeparateDisputedMetric =
    Boolean(investigation) &&
    investigation!.disputedPaise !== null &&
    investigation!.disputedPaise > 0 &&
    investigation!.invoiceTotalPaise !== null &&
    investigation!.disputedPaise < investigation!.invoiceTotalPaise;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FB] text-[#111827]">
      {/* Hidden file input shared by Top Bar, Mobile Bar, and Dropzone */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Upload supplier invoice PDF, PNG, or JPEG"
      />

      {/* Desktop Top Navigation Bar (>= md) — Clean 3-Zone Workspace Switcher */}
      <header className="hidden md:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-6 lg:px-8 py-3">
          {/* Zone 1: Single-element Brand Lockup */}
          <a
            href="#scenarios"
            onClick={(e) => {
              e.preventDefault();
              navigateTo('scenarios');
            }}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#4338CA] whitespace-nowrap shrink-0"
          >
            <LedgerLikhoIcon size="sm" />
            <span>LedgerLikho</span>
          </a>

          {/* Zone 2: Clean 2-Way Workspace Switcher (Demo | Business) + About */}
          <nav
            aria-label="Primary workspace navigation"
            className="flex items-center gap-6"
          >
            <div
              role="group"
              aria-label="Workspace mode"
              className="inline-flex items-center p-1 rounded-xl bg-[#F1F5F9] border border-slate-200/80"
            >
              <button
                type="button"
                aria-pressed={topSection === 'demo'}
                onClick={() => navigateTo('demo')}
                className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  topSection === 'demo'
                    ? 'bg-white text-[#4338CA] shadow-xs'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                Demo
              </button>
              <button
                type="button"
                aria-pressed={topSection === 'business'}
                onClick={() => navigateTo('business')}
                className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  topSection === 'business'
                    ? 'bg-white text-[#4338CA] shadow-xs'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                Business
              </button>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('about')}
              className={`py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                topSection === 'about'
                  ? 'text-[#4338CA] border-[#4338CA] font-semibold'
                  : 'text-slate-600 border-transparent hover:text-[#111827]'
              }`}
            >
              About
            </button>
          </nav>

          {/* Zone 3: Demo-Only Primary Action (Hidden in Business & About to prevent accidental demo uploads) */}
          <div className="min-w-[168px] flex justify-end shrink-0">
            {topSection === 'demo' && (
              <button
                type="button"
                disabled={isInvestigating || batchState.running}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Upload a demo invoice
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Desktop Contextual Demo Sub-Bar (>= md, visible strictly in Demo mode) */}
      {topSection === 'demo' && (
        <div className="hidden md:block bg-[#F8FAFC] border-b border-slate-200/90">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between gap-6">
            <nav
              aria-label="Demo sandbox sections"
              className="flex items-center gap-6 text-xs sm:text-sm font-medium text-slate-600"
            >
              {(
                [
                  ['scenarios', 'Scenarios'],
                  ['review', 'Payment review'],
                  ['books', 'Company books'],
                ] as const
              ).map(([subKey, label]) => (
                <button
                  key={subKey}
                  type="button"
                  onClick={() => setDemoSubTab(subKey)}
                  className={`py-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    demoSubTab === subKey
                      ? 'text-[#4338CA] border-[#4338CA] font-semibold'
                      : 'border-transparent hover:text-[#111827]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            <div className="text-xs text-slate-500 whitespace-nowrap truncate">
              Public sandbox · Kaveri Cartons & Packaging
            </div>
          </div>
        </div>
      )}

      {/* Mobile Compact Top Bar (< md — Non-sticky so sticky chrome stays well under 15%) */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigateTo('scenarios')}
          className="inline-flex items-center gap-2 text-base font-bold tracking-tight text-[#4338CA] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LedgerLikhoIcon size="sm" />
          <span>LedgerLikho</span>
        </button>

        <div
          role="group"
          aria-label="Workspace mode"
          className="inline-flex items-center p-1 rounded-xl bg-[#F1F5F9] border border-slate-200/80 shrink-0"
        >
          <button
            type="button"
            aria-pressed={topSection === 'demo'}
            onClick={() => navigateTo('demo')}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              topSection === 'demo'
                ? 'bg-white text-[#4338CA] shadow-xs'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            Demo
          </button>
          <button
            type="button"
            aria-pressed={topSection === 'business'}
            onClick={() => navigateTo('business')}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              topSection === 'business'
                ? 'bg-white text-[#4338CA] shadow-xs'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            Business
          </button>
        </div>
      </div>

      {/* Main Content Container (pb-24 on mobile clears the 60px fixed bottom bar) */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9 pb-24 md:pb-12">
        {topSection === 'demo' && demoSubTab === 'scenarios' && (
          <JudgeDemoView
            sessionMutations={sessionMutations}
            togglingMutationKey={togglingMutationKey}
            resultsBySampleId={resultsBySampleId}
            isInvestigatingSingle={isInvestigating}
            batchState={batchState}
            onRunSingleInPaymentReview={(sampleId) => void handleInvestigateSampleById(sampleId)}
            onOpenCachedInPaymentReview={handleOpenCachedInPaymentReview}
            onRunAllFiveLive={() => void handleRunAllFiveLive()}
            onStopBatchRun={handleStopBatchRun}
            onToggleMutation={(key, nextVal) => void handleToggleMutation(key, nextVal)}
            onTriggerUploadPicker={() => fileInputRef.current?.click()}
            onResetSessionAndDemo={handleResetDemo}
            onNavigateTab={(tab) => navigateTo(tab)}
          />
        )}

        {topSection === 'demo' && demoSubTab === 'books' && (
          <CompanyBooksView books={books} sessionMutations={sessionMutations} />
        )}

        {topSection === 'demo' && demoSubTab === 'samples' && (
          <TestInvoicesView
            samples={samples}
            isInvestigating={isInvestigating}
            onInvestigateSampleId={(id) => void handleInvestigateSampleById(id)}
          />
        )}

        {topSection === 'about' && (
          <AboutView onNavigateTab={(tab) => navigateTo(tab)} />
        )}

        {topSection === 'business' && (
          <BusinessWorkspaceView
            onReturnToDemo={() => navigateTo('scenarios')}
            onRunSampleInDemo={(sampleId) => void handleInvestigateSampleById(sampleId)}
          />
        )}

        {topSection === 'demo' && demoSubTab === 'review' && (
          <div className="space-y-6 sm:space-y-8">
            {/* Return Link + Guided 3-Step Workflow Stepper */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setDemoSubTab('scenarios')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#4338CA] hover:text-[#3730A3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Scenarios (5-case checklist)
                </button>
                {Object.values(sessionMutations).some(Boolean) && (
                  <div className="text-xs font-mono font-semibold text-[#B45309]">
                    What-If switches active ({Object.values(sessionMutations).filter(Boolean).length})
                  </div>
                )}
              </div>

              {/* Guided 3-Step Progress Bar */}
              <nav
                aria-label="Invoice review progress"
                className="grid grid-cols-3 gap-2 p-1.5 bg-white border border-slate-200/90 rounded-2xl"
              >
                <button
                  type="button"
                  onClick={() =>
                    queueSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className={`min-h-[44px] px-2.5 sm:px-4 py-2 rounded-xl text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    activeWorkflowStep === 1
                      ? 'bg-[#EEF2FF] text-[#4338CA]'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="truncate">
                    <div className="text-[11px] font-mono font-semibold">Step 01</div>
                    <div className="text-xs font-semibold truncate">Pick or Drop Bill</div>
                  </div>
                  {investigation && (
                    <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 hidden sm:block" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={!investigation && !isInvestigating}
                  onClick={() =>
                    verdictSectionRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    })
                  }
                  className={`min-h-[44px] px-2.5 sm:px-4 py-2 rounded-xl text-left transition-colors flex items-center justify-between gap-2 ${
                    activeWorkflowStep === 2
                      ? 'bg-[#EEF2FF] text-[#4338CA] cursor-pointer'
                      : investigation
                        ? 'hover:bg-slate-50 text-slate-700 cursor-pointer'
                        : 'text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <div className="truncate">
                    <div className="text-[11px] font-mono font-semibold">Step 02</div>
                    <div className="text-xs font-semibold truncate">See Visual Match</div>
                  </div>
                  {investigation && (
                    <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 hidden sm:block" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={!investigation}
                  onClick={() =>
                    decisionActionRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    })
                  }
                  className={`min-h-[44px] px-2.5 sm:px-4 py-2 rounded-xl text-left transition-colors flex items-center justify-between gap-2 ${
                    activeWorkflowStep === 3
                      ? 'bg-[#ECFDF5] text-[#065F46] cursor-pointer'
                      : investigation
                        ? 'hover:bg-slate-50 text-slate-700 cursor-pointer'
                        : 'text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <div className="truncate">
                    <div className="text-[11px] font-mono font-semibold">Step 03</div>
                    <div className="text-xs font-semibold truncate">Save Asha’s Call</div>
                  </div>
                  {currentDecisionForActive && (
                    <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 hidden sm:block" />
                  )}
                </button>
              </nav>
            </div>

            {/* Step 01: Asha’s Friendly Workspace Header + Neutral Queue + Dropzone */}
            <section
              ref={queueSectionRef}
              className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-8 space-y-6 scroll-mt-20"
            >
              <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
                <div className="space-y-3 max-w-2xl">
                  <div className="flex items-center gap-3">
                    <AshaIcon size="sm" />
                    <div className="text-xs text-slate-600">
                      <span className="font-semibold text-[#111827]">Hi Asha</span> · Kaveri Cartons & Packaging, Bengaluru · Friday Payment Batch
                    </div>
                  </div>

                  <h1
                    style={{ textWrap: 'balance' }}
                    className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]"
                  >
                    Should Asha include this invoice in Friday’s payment batch?
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                    Gemini reads the invoice. LedgerLikho checks it against the company&apos;s books. Asha makes the decision. Choose any incoming invoice from Friday&apos;s queue below or drop your own PDF or photo.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={isInvestigating}
                    onClick={() => void handleInvestigateSampleById('mp-041')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isInvestigating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileSearch className="w-4 h-4" />
                    )}
                    Investigate sample invoice
                  </button>
                </div>
              </div>

              {/* Interactive Drag-and-Drop Upload Zone */}
              <div
                role="button"
                tabIndex={0}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDropZoneDrop}
                onClick={() => {
                  if (!isInvestigating && !batchState.running) {
                    fileInputRef.current?.click();
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isInvestigating) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`border-2 border-dashed rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-colors cursor-pointer ${
                  isDragOver
                    ? 'border-[#4338CA] bg-[#EEF2FF]'
                    : 'border-slate-300/90 bg-[#F6F8FB] hover:border-[#4338CA]/70 hover:bg-[#EEF2FF]/40'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    <Upload className="w-4 h-4 text-[#4338CA]" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#111827]">
                      Drop an invoice file here or tap to browse
                    </div>
                    <div className="text-xs text-slate-500">
                      Works with any PDF, PNG, or JPEG up to 5 MB · Processed safely in temporary memory
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#4338CA] whitespace-nowrap shrink-0">
                  Browse files →
                </span>
              </div>

              {/* Neutral Friday Batch Queue — Mobile Cards (< md) + Desktop Table (>= md) */}
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    Friday’s Incoming Payment Queue (Neutral Queue — Zero Spoilers)
                  </span>
                  <span className="font-mono tabular-nums">{fridayBatchSamples.length} queued</span>
                </div>

                {/* Mobile Stacked Queue Cards */}
                <div className="md:hidden space-y-2.5">
                  {fridayBatchSamples.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center bg-[#F6F8FB] rounded-xl">
                      Loading Friday’s incoming invoice queue…
                    </div>
                  ) : (
                    fridayBatchSamples.map((item) => {
                      const isActiveRow =
                        investigation?.extracted.invoiceNumber?.trim().toUpperCase() ===
                        item.documentNumber.toUpperCase();
                      return (
                        <div
                          key={item.sampleId}
                          className={`border rounded-xl p-4 space-y-3 transition-colors ${
                            isActiveRow
                              ? 'border-[#4338CA] bg-[#EEF2FF]/40'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-mono font-semibold text-sm text-[#4338CA]">
                                {item.documentNumber}
                              </div>
                              <div className="font-medium text-sm text-[#111827]">
                                {item.supplierName}
                              </div>
                            </div>
                            <div className="font-mono tabular-nums font-semibold text-base text-[#111827]">
                              {formatIndianRupeesFromPaise(item.amountPaise)}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              disabled={isInvestigating}
                              onClick={() => void handleInvestigateSampleById(item.sampleId)}
                              className={`col-span-2 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                isActiveRow
                                  ? 'bg-[#4338CA] text-white'
                                  : 'bg-[#EEF2FF] text-[#4338CA] hover:bg-indigo-100'
                              }`}
                            >
                              <FileSearch className="w-3.5 h-3.5" />
                              Investigate
                            </button>
                            <button
                              type="button"
                              disabled={downloadingSampleId === item.sampleId}
                              onClick={() => {
                                setDownloadingSampleId(item.sampleId);
                                downloadSamplePdfById(item.sampleId)
                                  .catch(() => {})
                                  .finally(() => setDownloadingSampleId(null));
                              }}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {downloadingSampleId === item.sampleId ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              PDF
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Compact Queue Table */}
                <div className="hidden md:block bg-white border border-slate-200/90 rounded-2xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Supplier</th>
                        <th className="py-3 px-4">Invoice ID</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {fridayBatchSamples.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 px-4 text-xs text-slate-500 text-center">
                            Loading Friday’s incoming invoice queue…
                          </td>
                        </tr>
                      ) : (
                        fridayBatchSamples.map((item) => {
                          const isActiveRow =
                            investigation?.extracted.invoiceNumber?.trim().toUpperCase() ===
                            item.documentNumber.toUpperCase();
                          return (
                            <tr
                              key={item.sampleId}
                              className={
                                isActiveRow ? 'bg-[#EEF2FF]/60' : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="py-3 px-4 font-medium text-[#111827]">
                                {item.supplierName}
                              </td>
                              <td className="py-3 px-4 font-mono font-semibold text-[#111827]">
                                {item.documentNumber}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#111827]">
                                {formatIndianRupeesFromPaise(item.amountPaise)}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    disabled={isInvestigating}
                                    onClick={() => void handleInvestigateSampleById(item.sampleId)}
                                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                                      isActiveRow
                                        ? 'bg-[#4338CA] text-white'
                                        : 'bg-[#EEF2FF] text-[#4338CA] hover:bg-indigo-100'
                                    }`}
                                  >
                                    <FileSearch className="w-3.5 h-3.5" />
                                    Investigate
                                  </button>
                                  <button
                                    type="button"
                                    disabled={downloadingSampleId === item.sampleId}
                                    onClick={() => {
                                      setDownloadingSampleId(item.sampleId);
                                      downloadSamplePdfById(item.sampleId)
                                        .catch(() => {})
                                        .finally(() => setDownloadingSampleId(null));
                                    }}
                                    className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                                    title={`Download ${item.fileName}`}
                                  >
                                    {downloadingSampleId === item.sampleId ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5" />
                                    )}
                                    PDF
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* Friendly Illustrated Empty State When No Invoice Is Open Yet */}
            {!investigation && !isInvestigating && !errorState && (
              <section className="border border-slate-200/90 rounded-2xl bg-white p-6 sm:p-8 flex flex-col md:flex-row items-center gap-6">
                <div className="w-full md:w-64 shrink-0 rounded-xl overflow-hidden bg-[#F6F8FB] border border-slate-200/70 flex items-center justify-center min-h-[160px]">
                  {!emptyArtFailed ? (
                    <img
                      src={EMPTY_DROP_ART_URL}
                      alt="Editorial illustration of an invoice sliding into a verification folder"
                      referrerPolicy="no-referrer"
                      onError={() => setEmptyArtFailed(true)}
                      className="w-full h-44 object-cover"
                    />
                  ) : (
                    <FileSearch className="w-10 h-10 text-[#4338CA]" />
                  )}
                </div>

                <div className="space-y-3 text-center md:text-left">
                  <div className="text-xs font-semibold text-[#4338CA]">
                    Ready when you are
                  </div>
                  <h2 className="text-xl font-bold text-[#111827]">
                    Select an invoice above to watch LedgerLikho work
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
                    Not sure where to start? Click{' '}
                    <span className="font-semibold text-[#111827]">Try sample MP-041</span> to see how LedgerLikho catches a duplicate bill through warehouse receipts and bank settlements—or upload any invoice PDF or photo of your own.
                  </p>
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleInvestigateSampleById('mp-041')}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      Try sample MP-041
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#111827] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#4338CA]" />
                      Upload your own file
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Stepped Live Investigation Progress Card */}
            {isInvestigating && (
              <section
                aria-live="polite"
                className="border border-[#C7D2FE] rounded-2xl bg-white p-6 sm:p-8 space-y-5"
              >
                <div className="flex items-center gap-3 text-[#4338CA] font-bold text-base sm:text-lg">
                  <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  <span>Checking your invoice against company books…</span>
                </div>
                <p className="text-sm text-slate-600">{investigationStage}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                  <div className="p-3.5 rounded-xl bg-[#EEF2FF] text-[#4338CA] font-semibold">
                    1. Checking file & uploading bytes
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#EEF2FF]/70 text-[#4338CA] animate-pulse">
                    2. Reading fields with Gemini
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F6F8FB] text-slate-500">
                    3. Building visual match pipeline
                  </div>
                </div>
              </section>
            )}

            {/* Visible Retryable Error State — Produces Zero Recommendation */}
            {errorState && !isInvestigating && (
              <section
                role="alert"
                className="border border-[#FECACA] rounded-2xl bg-[#FEF2F2] p-6 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-[#991B1B]">
                      Investigation paused — no recommendation was generated
                    </h2>
                    <p className="text-sm text-[#B91C1C] leading-relaxed">{errorState.message}</p>
                    <p className="text-xs text-[#991B1B]">
                      LedgerLikho never fills in a guessed or sample verdict if document reading couldn’t finish.
                    </p>
                  </div>
                </div>
                {errorState.retryable && lastSubmittedFile && (
                  <div>
                    <button
                      type="button"
                      onClick={() => void submitInvoiceFileForInvestigation(lastSubmittedFile)}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] rounded-xl hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Try again
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Step 02 & Step 03: Active Verdict + Immediate Decision Bar + Visual Match Pipeline */}
            {investigation && !isInvestigating && (
              <div className="space-y-6 sm:space-y-8">
                {/* Step 02: Decision-First Verdict Banner */}
                <section
                  ref={verdictSectionRef}
                  aria-labelledby="verdict-headline"
                  className={`border rounded-2xl p-5 sm:p-8 space-y-4 scroll-mt-20 ${
                    isHoldRecommendation(investigation.status)
                      ? 'bg-[#FEF2F2] border-[#FECACA]'
                      : investigation.status === 'NEEDS_EVIDENCE'
                        ? 'bg-[#FFFBEB] border-[#FDE68A]'
                        : 'bg-[#ECFDF5] border-[#A7F3D0]'
                  }`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-3 text-xs font-mono">
                    <span
                      className={`font-semibold ${
                        isHoldRecommendation(investigation.status)
                          ? 'text-[#B91C1C]'
                          : investigation.status === 'NEEDS_EVIDENCE'
                            ? 'text-[#92400E]'
                            : 'text-[#065F46]'
                      }`}
                    >
                      Step 02 · System Recommendation:{' '}
                      {getSystemRecommendationLabel(
                        investigation.status,
                        investigation.outcomeLabel
                      )}
                    </span>
                    <span className="text-slate-700 tabular-nums">
                      Invoice Total: {formatIndianRupeesFromPaise(investigation.invoiceTotalPaise)}
                      {investigation.proposedHoldPaise > 0
                        ? ` · Held: ${formatIndianRupeesFromPaise(investigation.proposedHoldPaise)}`
                        : ''}
                      {showSeparateDisputedMetric
                        ? ` · In Dispute: ${formatIndianRupeesFromPaise(investigation.disputedPaise)}`
                        : ''}
                      {' · '}
                      {investigation.extracted.invoiceNumber ?? investigation.sourceFileName}
                    </span>
                  </div>

                  <h2
                    id="verdict-headline"
                    style={{ textWrap: 'balance' }}
                    className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]"
                  >
                    {investigation.headline}
                  </h2>

                  <p className="text-sm sm:text-base font-medium text-[#111827] leading-relaxed max-w-4xl">
                    {investigation.oneSentenceReason}
                  </p>

                  <p className="text-sm text-slate-700 leading-relaxed max-w-4xl">
                    {investigation.plainEnglishExplanation}
                  </p>

                  <ResultSummaryStrip
                    investigation={investigation}
                    reviewerDecisionSummary={
                      currentDecisionForActive
                        ? `${currentDecisionForActive.humanDecision.actionLabel} (${currentDecisionForActive.humanDecision.decidedBy})`
                        : 'Awaiting Asha’s decision below'
                    }
                    reviewerDecisionNote={currentDecisionForActive?.humanDecision.reason ?? null}
                  />

                  {showSeparateDisputedMetric && (
                    <div className="pt-3 border-t border-red-200/80 flex flex-wrap items-baseline gap-6 text-xs sm:text-sm font-mono tabular-nums">
                      <div>
                        <span className="text-slate-600">Full Invoice Held from Batch: </span>
                        <span className="font-semibold text-[#111827]">
                          {formatIndianRupeesFromPaise(investigation.proposedHoldPaise)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-600">Unsupported Amount in Dispute: </span>
                        <span className="font-semibold text-[#DC2626]">
                          {formatIndianRupeesFromPaise(investigation.disputedPaise)}
                        </span>
                      </div>
                    </div>
                  )}

                  {investigation.punctuationMatchNote && (
                    <div className="pt-3 border-t border-slate-200/80 text-xs sm:text-sm text-slate-700 leading-relaxed">
                      <span className="font-semibold text-[#111827]">
                        Document number similarity clue:{' '}
                      </span>
                      {investigation.punctuationMatchNote}
                    </div>
                  )}

                  {investigation.missingRecords.length > 0 && (
                    <div className="pt-3 border-t border-amber-200/80 space-y-1.5">
                      <div className="text-xs font-semibold text-[#92400E]">
                        What’s missing before we can clear this invoice:
                      </div>
                      <ul className="list-disc pl-5 text-xs sm:text-sm text-[#92400E] space-y-1">
                        {investigation.missingRecords.map((missing, i) => (
                          <li key={i}>{missing}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                {/* Step 03 Co-located Immediate Decision Bar */}
                <div ref={decisionActionRef}>
                  <DecisionPanel
                    mode="action-only"
                    activeInvestigation={investigation}
                    savedReviews={savedReviews}
                    onRecordDecision={handleRecordHumanDecision}
                    onReopenCase={handleReopenSavedCase}
                    onResetDemo={handleResetDemo}
                  />
                </div>

                {/* Visual Match Pipeline & Progressive Evidence Inspector */}
                <EvidenceInspector
                  investigation={investigation}
                  books={books}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={setSelectedNodeId}
                  previewFile={previewFile}
                  documentPreviewUrl={documentPreviewUrl}
                  sessionMutations={sessionMutations}
                  togglingMutationKey={togglingMutationKey}
                  onToggleMutation={(key, nextVal) => void handleToggleMutation(key, nextVal)}
                />
              </div>
            )}

            {/* Plain-English Accounting Glossary Helper */}
            <PlainEnglishGlossary />

            {/* Device-Local Review & Decision Audit History */}
            <DecisionPanel
              mode="history-only"
              activeInvestigation={isInvestigating ? null : investigation}
              savedReviews={savedReviews}
              onRecordDecision={handleRecordHumanDecision}
              onReopenCase={handleReopenSavedCase}
              onResetDemo={handleResetDemo}
            />
          </div>
        )}
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="border-t border-slate-200 bg-white mt-auto pb-20 md:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="inline-flex items-center gap-2">
            <LedgerLikhoIcon size="sm" className="w-5 h-5" />
            <span>LedgerLikho · Public Demo (Kaveri Cartons & Packaging) + Private Business Workspace</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigateTo('samples')}
              className="text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Test demo PDFs
            </button>
            <span>No bank transfers or external messages are sent</span>
          </div>
        </div>
      </footer>

      {/* Mobile Thumb-Zone Bottom Tab Bar (< md — 60px height)
          Demo-only sub-tabs (Scenarios, Review, Books) appear strictly in Demo mode.
          Leaving Business for the sandbox requires an explicit tap on Demo in the top switcher. */}
      <nav
        aria-label="Mobile bottom navigation"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 grid h-[60px] ${
          topSection === 'demo' ? 'grid-cols-4' : 'grid-cols-2'
        }`}
      >
        {topSection === 'demo' ? (
          (
            [
              { key: 'scenarios', label: 'Scenarios', Icon: FlaskConical },
              { key: 'review', label: 'Review', Icon: FileSearch },
              { key: 'books', label: 'Books', Icon: BookOpen },
              { key: 'about', label: 'About', Icon: Info },
            ] as const
          ).map(({ key, label, Icon }) => {
            const isActive =
              key === 'about'
                ? false
                : demoSubTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigateTo(key)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  isActive ? 'text-[#4338CA] font-semibold' : 'text-slate-500 hover:text-[#111827]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] tracking-tight whitespace-nowrap">{label}</span>
              </button>
            );
          })
        ) : (
          (
            [
              { key: 'business', label: 'Business', Icon: Building2 },
              { key: 'about', label: 'About', Icon: Info },
            ] as const
          ).map(({ key, label, Icon }) => {
            const isActive = topSection === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigateTo(key)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  isActive ? 'text-[#4338CA] font-semibold' : 'text-slate-500 hover:text-[#111827]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] tracking-tight whitespace-nowrap">{label}</span>
              </button>
            );
          })
        )}
      </nav>

      {/* Non-Intrusive Floating Action Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40 max-w-sm bg-[#111827] text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-xs font-medium transition-opacity duration-150"
        >
          <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
