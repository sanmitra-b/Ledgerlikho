import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSearch,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { downloadSamplePdfById } from '../lib/pdfTools';
import { PLAIN_LANGUAGE_ROLE_SUMMARY } from '../lib/investigationSummary';
import { formatIndianRupeesFromPaise } from '../shared/currency';
import type {
  InvestigationResult,
  RecommendationStatus,
  SessionMutationKey,
  SessionMutationsState,
} from '../shared/types';
import { AshaIcon } from './AshaIcon';
import { PlainEnglishGlossary, QuickWalkthrough } from './QuickWalkthrough';

const HERO_DESK_ART_URL = '/src/assets/images/hero_ledger_desk_1795845426146.jpg';

export interface RubricScenarioSpec {
  number: number;
  sampleId: string;
  invoiceNumber: string;
  fileName: string;
  supplierName: string;
  amountPaise: number;
  baselineCategory: 'hold' | 'ready';
  rubricTitle: string;
  shortSummary: string;
  ledgerSetupSummary: string;
  mutationConfig?: {
    key: SessionMutationKey;
    whatIfPrompt: string;
    baselineStateLabel: string;
    mutatedStateLabel: string;
    whatItTests: string;
  };
}

export const JUDGE_RUBRIC_SCENARIOS: RubricScenarioSpec[] = [
  {
    number: 1,
    sampleId: 'mp-041',
    invoiceNumber: 'MP-041',
    fileName: 'Invoice-MP-041.pdf',
    supplierName: 'Meera Paper Co.',
    amountPaise: 2_360_000,
    baselineCategory: 'hold',
    rubricTitle: '1. An already-paid invoice comes back under a slightly different number',
    shortSummary:
      'Same 100-carton delivery slip DC-118 was already paid on MP/041 via bank transfer UTR-731.',
    ledgerSetupSummary:
      'Incoming MP-041 and prior posted MP/041 both cite delivery slip DC-118 (100 cartons accepted on GRN-118). MP/041 consumed all 100 cartons and was settled via standalone allocation REC-ALLOC-731 and bank transfer UTR-731.',
  },
  {
    number: 2,
    sampleId: 'bst-209',
    invoiceNumber: 'BST-209',
    fileName: 'Invoice-BST-209.pdf',
    supplierName: 'Bharat Strapping & Tapes',
    amountPaise: 4_838_000,
    baselineCategory: 'hold',
    rubricTitle: '2. A genuine invoice asks to pay an unverified supplier bank account',
    shortSummary:
      'Goods, PO, and GST all match cleanly, but the bill asks to pay •••• 6621 instead of trusted •••• 8842.',
    ledgerSetupSummary:
      'Supplier, PO-7004, warehouse receipt GRN-209 (205 rolls), unit price, and 18% GST all reconcile cleanly, but the invoice instructs payment to account •••• 6621 while the trusted supplier master approves •••• 8842.',
    mutationConfig: {
      key: 'verifiedBankChange6621Added',
      whatIfPrompt: 'What if Asha completed a verified phone callback approving account •••• 6621?',
      baselineStateLabel: 'Baseline: 0 verified bank-change records',
      mutatedStateLabel: 'Switch ON: Verified change REC-VBC-209 (•••• 6621) added',
      whatItTests:
        'Shows how an independently verified callback clears the hold while invoice text alone never can.',
    },
  },
  {
    number: 3,
    sampleId: 'dic-312',
    invoiceNumber: 'DIC-312',
    fileName: 'Invoice-DIC-312.pdf',
    supplierName: 'Deccan Inks & Coatings',
    amountPaise: 3_540_000,
    baselineCategory: 'hold',
    rubricTitle: '3. A supplier bills for goods that the warehouse rejected',
    shortSummary:
      'Delivery slip DC-312 and GSTR-2B match the bill, but warehouse QA GRN-312 rejected all 150 units.',
    ledgerSetupSummary:
      'Supplier slip DC-312 says 150 units delivered and GST purchase-register entry REC-GST-312 matches the invoice, but buyer QA inspection record GRN-312 explicitly records 150 rejected and 0 accepted.',
    mutationConfig: {
      key: 'grn312Removed',
      whatIfPrompt: 'What if warehouse inspection record GRN-312 had never been logged yet?',
      baselineStateLabel: 'Baseline: QA rejection GRN-312 on file',
      mutatedStateLabel: 'Switch ON: GRN-312 removed (DC-312 & GSTR-2B stay)',
      whatItTests:
        'Shows LedgerLikho carefully reporting Needs evidence — warehouse acceptance record missing instead of guessing rejection or fraud.',
    },
  },
  {
    number: 4,
    sampleId: 'nkp-108',
    invoiceNumber: 'NKP-108',
    fileName: 'Invoice-NKP-108.pdf',
    supplierName: 'Nandi Kraft & Partitions',
    amountPaise: 944_000,
    baselineCategory: 'hold',
    rubricTitle: '4. Partial shipments across multiple receipts create cumulative overbilling',
    shortSummary:
      '80 cartons accepted minus 60 already billed leaves 20 available—yet this invoice bills 40 (₹4,720 in dispute).',
    ledgerSetupSummary:
      'PO-7012 ordered 100 cartons. Linked receipts GRN-401 (50) and GRN-405 (30) total 80 accepted cartons, and prior invoice NKP-104 already billed 60—leaving 20 available against 40 billed now (₹4,720 in dispute).',
    mutationConfig: {
      key: 'grn409Added',
      whatIfPrompt: 'What if the final 20-carton warehouse receipt GRN-409 just arrived on PO-7012?',
      baselineStateLabel: 'Baseline: 80 cartons accepted (GRN-401 + GRN-405)',
      mutatedStateLabel: 'Switch ON: Valid receipt GRN-409 (+20 cartons) added',
      whatItTests:
        'Shows all 40 billed cartons becoming supportable immediately without double-counting prior allocations.',
    },
  },
  {
    number: 5,
    sampleId: 'mp-043',
    invoiceNumber: 'MP-043',
    fileName: 'Invoice-MP-043.pdf',
    supplierName: 'Meera Paper Co.',
    amountPaise: 2_360_000,
    baselineCategory: 'ready',
    rubricTitle: '5. Same supplier and same amount for a genuine second delivery',
    shortSummary:
      'Same ₹23,600 amount as MP/041, but clearly backed by a brand-new 100-carton shipment on GRN-126.',
    ledgerSetupSummary:
      'Shares supplier and ₹23,600 total with MP/041, but references distinct second shipment DC-126 accepted on GRN-126 (100 unbilled cartons on PO-7001) with matching beneficiary account •••• 8841.',
    mutationConfig: {
      key: 'grn126Removed',
      whatIfPrompt: 'What if second warehouse receipt GRN-126 is removed after Asha approves?',
      baselineStateLabel: 'Baseline: Second receipt GRN-126 on file',
      mutatedStateLabel: 'Switch ON: GRN-126 removed from session',
      whatItTests:
        'Flips MP-043 from Ready to Needs evidence and safely marks any prior saved approval as Superseded.',
    },
  },
];

type ScenarioFilter = 'all' | 'holds' | 'ready' | 'switches';

function isHoldStatus(status: RecommendationStatus): boolean {
  return status !== 'READY_FOR_PAYMENT_BATCH' && status !== 'NEEDS_EVIDENCE';
}

interface JudgeDemoViewProps {
  sessionMutations: SessionMutationsState;
  togglingMutationKey: SessionMutationKey | null;
  resultsBySampleId: Record<string, InvestigationResult>;
  isInvestigatingSingle: boolean;
  batchState: {
    running: boolean;
    currentSampleId: string | null;
    completedCount: number;
    totalCount: number;
    error: string | null;
  };
  onRunSingleInPaymentReview: (sampleId: string) => void;
  onOpenCachedInPaymentReview: (sampleId: string) => void;
  onRunAllFiveLive: () => void;
  onStopBatchRun: () => void;
  onToggleMutation: (key: SessionMutationKey, nextValue: boolean) => void;
  onTriggerUploadPicker: () => void;
  onResetSessionAndDemo: () => void;
  onNavigateTab: (tab: 'review' | 'books' | 'samples' | 'about') => void;
}

export const JudgeDemoView: React.FC<JudgeDemoViewProps> = ({
  sessionMutations,
  togglingMutationKey,
  resultsBySampleId,
  isInvestigatingSingle,
  batchState,
  onRunSingleInPaymentReview,
  onOpenCachedInPaymentReview,
  onRunAllFiveLive,
  onStopBatchRun,
  onToggleMutation,
  onTriggerUploadPicker,
  onResetSessionAndDemo,
  onNavigateTab,
}) => {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [expandedDetailsBySample, setExpandedDetailsBySample] = useState<Record<string, boolean>>(
    {}
  );
  const [scenarioFilter, setScenarioFilter] = useState<ScenarioFilter>('all');
  const [showWalkthrough, setShowWalkthrough] = useState<boolean>(false);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);

  const activeMutationCount = Object.values(sessionMutations).filter(Boolean).length;
  const completedScenarioCount = JUDGE_RUBRIC_SCENARIOS.filter((s) =>
    Boolean(resultsBySampleId[s.sampleId])
  ).length;
  const isBusy = isInvestigatingSingle || batchState.running;

  const filteredScenarios = JUDGE_RUBRIC_SCENARIOS.filter((scenario) => {
    if (scenarioFilter === 'all') return true;
    if (scenarioFilter === 'switches') return Boolean(scenario.mutationConfig);
    const live = resultsBySampleId[scenario.sampleId];
    if (scenarioFilter === 'holds') {
      return live ? isHoldStatus(live.status) : scenario.baselineCategory === 'hold';
    }
    if (scenarioFilter === 'ready') {
      return live ? live.status === 'READY_FOR_PAYMENT_BATCH' : scenario.baselineCategory === 'ready';
    }
    return true;
  });

  const handleDownload = async (sampleId: string) => {
    setDownloadingId(sampleId);
    try {
      await downloadSamplePdfById(sampleId);
    } finally {
      setDownloadingId(null);
    }
  };

  const toggleDetails = (sampleId: string) => {
    setExpandedDetailsBySample((prev) => ({
      ...prev,
      [sampleId]: !prev[sampleId],
    }));
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Welcoming 2-Column Editorial Hero Split */}
      <section className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Left Column: Asha Greeting + Plain-English Headline + Friendly Controls */}
          <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              {/* Asha Companion Identity Row (Clean Graphic Icon — Zero Pills) */}
              <div className="flex items-center gap-3">
                <AshaIcon size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#111827] truncate">
                    Asha Rao’s Friday Payment Bench
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    Kaveri Cartons & Packaging, Bengaluru · Live Gemini Extraction + Company Books Checks
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h1
                  style={{ textWrap: 'balance' }}
                  className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]"
                >
                  Which of these two ₹23,600 invoices should Asha pay on Friday?
                </h1>
                <p className="text-sm sm:text-base font-medium text-[#111827] leading-relaxed max-w-2xl">
                  {PLAIN_LANGUAGE_ROLE_SUMMARY}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                  Start with one ₹23,600 invoice below, run all five scenarios live, or upload your own PDF or photo to see the extracted invoice fields beside Kaveri’s company records.
                </p>
              </div>
            </div>

            {/* Primary & Helper Controls (>= 44px touch hitboxes) */}
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRunSingleInPaymentReview('mp-041')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isInvestigatingSingle ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileSearch className="w-4 h-4" />
                )}
                Review a ₹23,600 invoice
              </button>

              {batchState.running ? (
                <button
                  type="button"
                  onClick={onStopBatchRun}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#DC2626] rounded-xl hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-4 h-4" />
                  Stop batch ({batchState.completedCount}/{batchState.totalCount})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onRunAllFiveLive}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#111827] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-4 h-4 text-[#4338CA]" />
                  Run all 5 live
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={onTriggerUploadPicker}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#111827] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#4338CA]" />
                Upload custom invoice
              </button>

              <button
                type="button"
                onClick={() => setShowWalkthrough((prev) => !prev)}
                aria-expanded={showWalkthrough}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showWalkthrough
                    ? 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]'
                    : 'bg-[#F6F8FB] text-slate-700 border-slate-200 hover:border-[#4338CA]/50 hover:text-[#4338CA]'
                }`}
              >
                <BookOpenCheck className="w-4 h-4" />
                {showWalkthrough ? 'Hide quick guide' : 'How it works'}
              </button>

              {(activeMutationCount > 0 || completedScenarioCount > 0) && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onResetSessionAndDemo}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-600 hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset session
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Warm Editorial Desk Illustration */}
          <div className="lg:col-span-5 bg-[#F6F8FB] border-t lg:border-t-0 lg:border-l border-slate-200/80 min-h-[210px] sm:min-h-[250px] lg:min-h-0 flex items-center justify-center">
            {!heroImgFailed ? (
              <img
                src={HERO_DESK_ART_URL}
                alt="Warm editorial illustration of Asha’s sunlit Bengaluru bookkeeping desk connecting supplier invoices to verified ledger cards"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="p-8 text-center space-y-2">
                <div className="text-sm font-bold text-[#4338CA]">LedgerLikho Payment Review</div>
                <p className="text-xs text-slate-500 max-w-xs">
                  Every supplier bill verified calmly against warehouse receipts and trusted bank records.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Full-Width 3-Column Live Progress Strip Below Hero Split */}
        <div className="px-5 sm:px-8 py-4 bg-[#F6F8FB]/70 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <div className="space-y-0.5">
            <div className="text-xs text-slate-500">Scenarios Checked Live</div>
            <div className="text-base font-mono tabular-nums font-semibold text-[#111827]">
              {completedScenarioCount} / 5{' '}
              <span className="text-xs font-sans font-normal text-slate-500">
                {batchState.running && batchState.currentSampleId
                  ? `· Reading ${batchState.currentSampleId.toUpperCase()}…`
                  : completedScenarioCount === 5
                    ? '· All 5 evaluated'
                    : '· Ready when you are'}
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-slate-500">What-If Ledger Switches</div>
            <div
              className={`text-base font-mono tabular-nums font-semibold ${
                activeMutationCount > 0 ? 'text-[#B45309]' : 'text-[#111827]'
              }`}
            >
              {activeMutationCount} active{' '}
              <span className="text-xs font-sans font-normal text-slate-500">
                {activeMutationCount > 0 ? '· Testing live changes' : '· Standard company books'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap sm:justify-end items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => onNavigateTab('review')}
              className="min-h-[36px] inline-flex items-center font-semibold text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Asha’s neutral queue →
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('books')}
              className="min-h-[36px] inline-flex items-center font-medium text-slate-600 hover:text-[#111827] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse company books →
            </button>
          </div>
        </div>

        {/* Live Batch Progress Bar */}
        {batchState.running && (
          <div className="px-5 sm:px-8 py-3.5 bg-[#EEF2FF]/60 border-t border-[#C7D2FE] space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#4338CA]">
              <span className="inline-flex items-center gap-2 font-semibold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Reading {batchState.currentSampleId?.toUpperCase()} with Gemini & checking company books…
              </span>
              <span>
                {batchState.completedCount} of {batchState.totalCount} done
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white overflow-hidden">
              <div
                className="h-full bg-[#4338CA] transition-transform duration-200 origin-left"
                style={{
                  transform: `scaleX(${Math.max(
                    0.08,
                    batchState.completedCount / Math.max(1, batchState.totalCount)
                  )})`,
                }}
              />
            </div>
          </div>
        )}

        {batchState.error && (
          <div
            role="alert"
            className="mx-5 sm:mx-8 my-4 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B]"
          >
            <span className="font-semibold">Batch run paused: </span>
            {batchState.error}
          </div>
        )}
      </section>

      {/* On-Demand Interactive 3-Step Walkthrough */}
      {showWalkthrough && (
        <QuickWalkthrough
          onClose={() => setShowWalkthrough(false)}
          onTryFirstScenario={() => onRunSingleInPaymentReview('mp-041')}
        />
      )}

      {/* Interactive Scenario Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827]">
            Five Everyday Invoice Scenarios to Try
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Click any card to watch LedgerLikho read the real PDF and build its visual match pipeline.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#E8ECF4] rounded-xl overflow-x-auto shrink-0">
          {(
            [
              ['all', 'All 5'],
              ['holds', 'Payment Holds'],
              ['ready', 'Batch Ready'],
              ['switches', 'Has What-If Switch'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScenarioFilter(id)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scenarioFilter === id
                  ? 'bg-white text-[#4338CA]'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Five Numbered Evaluation Scenario Cards */}
      <section aria-label="Five evaluation scenarios" className="space-y-4">
        {filteredScenarios.map((scenario) => {
          const cachedResult = resultsBySampleId[scenario.sampleId];
          const isCurrentlyRunningInBatch =
            batchState.running && batchState.currentSampleId === scenario.sampleId;
          const mutationCfg = scenario.mutationConfig;
          const isMutated = mutationCfg ? sessionMutations[mutationCfg.key] : false;
          const isTogglingThis =
            mutationCfg !== undefined && togglingMutationKey === mutationCfg.key;
          const isExpanded = Boolean(expandedDetailsBySample[scenario.sampleId]);

          const showPartialDispute =
            Boolean(cachedResult) &&
            cachedResult.disputedPaise !== null &&
            cachedResult.disputedPaise > 0 &&
            cachedResult.invoiceTotalPaise !== null &&
            cachedResult.disputedPaise < cachedResult.invoiceTotalPaise;

          return (
            <article
              key={scenario.sampleId}
              className={`border rounded-2xl bg-white overflow-hidden transition-colors ${
                isCurrentlyRunningInBatch
                  ? 'border-[#4338CA] ring-2 ring-[#EEF2FF]'
                  : 'border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-1.5 max-w-3xl">
                    {/* Clean Unboxed Metadata */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-slate-500">
                      <span className="text-[#4338CA] font-semibold">
                        Scenario 0{scenario.number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#111827]">
                        {scenario.invoiceNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-slate-700">{scenario.supplierName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#111827]">
                        {formatIndianRupeesFromPaise(scenario.amountPaise)}
                      </span>
                    </div>

                    <h3 className="text-lg sm:text-xl font-bold text-[#111827] tracking-tight">
                      {scenario.rubricTitle}
                    </h3>

                    <p className="text-sm text-slate-600 leading-relaxed">
                      {scenario.shortSummary}
                    </p>

                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() => toggleDetails(scenario.sampleId)}
                        aria-expanded={isExpanded}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#4338CA] transition-colors cursor-pointer py-1"
                      >
                        {isExpanded ? (
                          <>
                            Hide background details
                            <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            See what’s in the company books ({scenario.fileName})
                            <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>

                      {isExpanded && (
                        <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed bg-[#F6F8FB] rounded-xl p-3.5 border border-slate-200/70">
                          {scenario.ledgerSetupSummary}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Primary Scenario Actions */}
                  <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                    {cachedResult ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onOpenCachedInPaymentReview(scenario.sampleId)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Open visual breakdown
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <div className="grid grid-cols-2 sm:flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onRunSingleInPaymentReview(scenario.sampleId)}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Re-run
                          </button>
                          <button
                            type="button"
                            disabled={downloadingId === scenario.sampleId}
                            onClick={() => void handleDownload(scenario.sampleId)}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {downloadingId === scenario.sampleId ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            PDF
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onRunSingleInPaymentReview(scenario.sampleId)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isCurrentlyRunningInBatch ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FileSearch className="w-3.5 h-3.5" />
                          )}
                          Investigate in Payment review
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={downloadingId === scenario.sampleId}
                          onClick={() => void handleDownload(scenario.sampleId)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {downloadingId === scenario.sampleId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          Download PDF
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Friendly "What-If" Ledger Switch for Scenarios 2–5 */}
                {mutationCfg && (
                  <div
                    className={`p-3.5 sm:px-4 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-colors ${
                      isMutated
                        ? 'bg-[#FFFBEB] border-[#FDE68A]'
                        : 'bg-[#F6F8FB] border-slate-200/80'
                    }`}
                  >
                    <div className="space-y-0.5 max-w-2xl">
                      <div className="text-xs font-semibold text-[#111827]">
                        {mutationCfg.whatIfPrompt}
                      </div>
                      <div className="text-xs text-slate-600">
                        <span
                          className={`font-mono ${
                            isMutated ? 'font-semibold text-[#92400E]' : 'text-slate-600'
                          }`}
                        >
                          {isMutated ? mutationCfg.mutatedStateLabel : mutationCfg.baselineStateLabel}
                        </span>{' '}
                        · {mutationCfg.whatItTests}
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isMutated}
                      disabled={isBusy || isTogglingThis}
                      onClick={() => onToggleMutation(mutationCfg.key, !isMutated)}
                      className={`min-h-[44px] inline-flex items-center justify-between sm:justify-center gap-2.5 px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                        isMutated
                          ? 'bg-[#B45309] text-white border-[#B45309] hover:bg-[#92400E]'
                          : 'bg-white text-[#111827] border-slate-300 hover:border-[#4338CA] hover:text-[#4338CA]'
                      }`}
                    >
                      <span>{isMutated ? 'What-If ON' : 'Try What-If'}</span>
                      {isTogglingThis ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition-colors ${
                            isMutated ? 'bg-amber-950/40 justify-end' : 'bg-slate-200 justify-start'
                          }`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white block" />
                        </span>
                      )}
                    </button>
                  </div>
                )}

                {/* Live Investigation Result Strip */}
                {cachedResult && (
                  <div
                    className={`p-4 rounded-xl border space-y-1.5 ${
                      isHoldStatus(cachedResult.status)
                        ? 'bg-[#FEF2F2] border-[#FECACA]'
                        : cachedResult.status === 'NEEDS_EVIDENCE'
                          ? 'bg-[#FFFBEB] border-[#FDE68A]'
                          : 'bg-[#ECFDF5] border-[#A7F3D0]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                      <div className="flex items-center gap-2 font-semibold">
                        {cachedResult.status === 'READY_FOR_PAYMENT_BATCH' ? (
                          <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                        ) : (
                          <TriangleAlert
                            className={`w-4 h-4 shrink-0 ${
                              isHoldStatus(cachedResult.status)
                                ? 'text-[#DC2626]'
                                : 'text-[#D97706]'
                            }`}
                          />
                        )}
                        <span
                          className={
                            isHoldStatus(cachedResult.status)
                              ? 'text-[#B91C1C]'
                              : cachedResult.status === 'NEEDS_EVIDENCE'
                                ? 'text-[#92400E]'
                                : 'text-[#065F46]'
                          }
                        >
                          {cachedResult.headline}
                        </span>
                      </div>
                      <span className="text-slate-600">
                        {cachedResult.proposedHoldPaise > 0
                          ? `Held: ${formatIndianRupeesFromPaise(cachedResult.proposedHoldPaise)}`
                          : 'Ready for batch'}
                        {showPartialDispute
                          ? ` · In Dispute: ${formatIndianRupeesFromPaise(cachedResult.disputedPaise)}`
                          : ''}
                        {cachedResult.geminiLatencyMs > 0
                          ? ` · ${cachedResult.geminiLatencyMs.toLocaleString('en-IN')} ms`
                          : ' · Updated live'}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                      {cachedResult.oneSentenceReason}
                    </p>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {/* Plain-English Finance Glossary Helper */}
      <PlainEnglishGlossary />

      {/* Secondary Links */}
      <section className="border border-slate-200/90 rounded-2xl bg-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
        <div>
          Want to test edge cases too? Try missing-receipt <span className="font-mono text-[#111827]">MP-042</span> or unknown supplier <span className="font-mono text-[#111827]">SKP-882</span> in Test invoices.
        </div>
        <div className="flex flex-wrap items-center gap-4 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('samples')}
            className="min-h-[36px] inline-flex items-center font-semibold text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Additional test PDFs →
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('about')}
            className="min-h-[36px] inline-flex items-center font-medium text-slate-700 hover:text-[#111827] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            About LedgerLikho →
          </button>
        </div>
      </section>
    </div>
  );
};
