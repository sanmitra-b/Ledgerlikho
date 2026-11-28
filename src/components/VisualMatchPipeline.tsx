import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Building2,
  CheckCircle2,
  CircleDashed,
  ClipboardList,
  HelpCircle,
  Info,
  Landmark,
  PackageCheck,
  ReceiptText,
  X,
  XCircle,
} from 'lucide-react';
import type { DeterministicCheckResult, EvidenceChainNode, InvestigationResult } from '../shared/types';

interface VisualMatchPipelineProps {
  investigation: InvestigationResult;
  selectedNodeId: string;
  onSelectCheckpoint: (nodeId: string) => void;
}

type CheckpointVisualStatus = 'PASSED' | 'STOPPED' | 'MISSING' | 'NOT_RUN';

interface AccountingTermTooltip {
  term: string;
  fullName: string;
  definition: string;
  whyItMatters: string;
}

interface PipelineCheckpoint {
  id: string;
  stepLabel: string;
  title: string;
  status: CheckpointVisualStatus;
  statusText: string;
  takeaway: string;
  targetNodeId: string;
  glossary: AccountingTermTooltip;
  Icon: React.ComponentType<{ className?: string }>;
}

function findMatchingNodeId(
  chain: EvidenceChainNode[],
  predicates: Array<(node: EvidenceChainNode) => boolean>
): string {
  for (const predicate of predicates) {
    const found = chain.find(predicate);
    if (found) return found.nodeId;
  }
  return chain[0]?.nodeId ?? 'NODE-INCOMING-DOC';
}

function mapRuleSeverity(rule?: DeterministicCheckResult): CheckpointVisualStatus {
  if (!rule) return 'NOT_RUN';
  if (rule.severity === 'PASS') return 'PASSED';
  if (rule.severity === 'ALERT') return 'STOPPED';
  return 'MISSING';
}

function shortPlainTakeaway(rule: DeterministicCheckResult | undefined, fallback: string): string {
  if (!rule) return fallback;
  const text = rule.summary.trim();
  return text.length > 74 ? `${text.slice(0, 71).trimEnd()}…` : text;
}

function getTooltipPositionClasses(index: number): string {
  const tabletPos =
    index % 2 === 0 ? 'sm:inset-x-auto sm:left-0 sm:w-72' : 'sm:inset-x-auto sm:right-0 sm:w-72';

  if (index === 0) {
    return `inset-x-0 ${tabletPos} lg:left-0 lg:right-auto lg:translate-x-0 lg:w-72`;
  }
  if (index === 4) {
    return `inset-x-0 ${tabletPos} lg:right-0 lg:left-auto lg:translate-x-0 lg:w-72`;
  }
  return `inset-x-0 ${tabletPos} lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:w-72`;
}

export const VisualMatchPipeline: React.FC<VisualMatchPipelineProps> = ({
  investigation,
  selectedNodeId,
  onSelectCheckpoint,
}) => {
  const [hoveredTooltipId, setHoveredTooltipId] = useState<string | null>(null);
  const [pinnedTooltipId, setPinnedTooltipId] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const shouldReduceMotion = useReducedMotion();
  const animationKey = `${investigation.caseKey}-${investigation.evidenceFingerprint}`;

  const activeTooltipId = pinnedTooltipId ?? hoveredTooltipId;

  useEffect(() => {
    setPinnedTooltipId(null);
    setHoveredTooltipId(null);
  }, [investigation.caseKey]);

  useEffect(() => {
    if (!pinnedTooltipId && !hoveredTooltipId) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinnedTooltipId(null);
        setHoveredTooltipId(null);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (sectionRef.current && !sectionRef.current.contains(event.target as Node)) {
        setPinnedTooltipId(null);
        setHoveredTooltipId(null);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [pinnedTooltipId, hoveredTooltipId]);

  const byId = new Map<string, DeterministicCheckResult>();
  for (const chk of investigation.checks) {
    byId.set(chk.checkId, chk);
  }

  const chain = investigation.evidenceChain;

  const supplierRule = byId.get('CHK-SUPPLIER') ?? byId.get('CHK-DOC-CORE');
  const poRule = byId.get('CHK-PO-ARITHMETIC');
  const grnRule = byId.get('CHK-WAREHOUSE-RECEIPT');
  const allocRule = byId.get('CHK-ALLOCATION-MATH');
  const bankRule = byId.get('CHK-BENEFICIARY-BANK');

  const supplierNodeId = findMatchingNodeId(chain, [
    (n) => n.recordId.startsWith('SUP-') || n.recordTypeLabel.toLowerCase().includes('supplier'),
    (n) => n.nodeId === 'NODE-INCOMING-DOC',
  ]);

  const poNodeId = findMatchingNodeId(chain, [
    (n) => n.documentNumber.toUpperCase().startsWith('PO-') || n.recordId.includes('PO-'),
    (n) => n.nodeId === 'NODE-INCOMING-DOC',
  ]);

  const grnNodeId = findMatchingNodeId(chain, [
    (n) => n.documentNumber.toUpperCase().startsWith('GRN-') || n.recordId.includes('GRN-'),
    (n) => n.documentNumber.toUpperCase().startsWith('DC-') || n.recordId.includes('DC-'),
  ]);

  const allocNodeId = findMatchingNodeId(chain, [
    (n) =>
      n.recordId.includes('ALLOC') ||
      n.documentNumber.toUpperCase().startsWith('UTR-') ||
      n.recordTypeLabel.toLowerCase().includes('prior') ||
      n.recordTypeLabel.toLowerCase().includes('payment'),
    (n) => n.documentNumber.toUpperCase().startsWith('GRN-'),
  ]);

  const bankNodeId = findMatchingNodeId(chain, [
    (n) =>
      n.recordId.includes('VBC') ||
      n.recordTypeLabel.toLowerCase().includes('bank') ||
      n.recordId.startsWith('SUP-'),
    (n) => n.nodeId === 'NODE-INCOMING-DOC',
  ]);

  const checkpoints: PipelineCheckpoint[] = [
    {
      id: 'supplier',
      stepLabel: '01',
      title: 'Supplier Master',
      status: mapRuleSeverity(supplierRule),
      statusText:
        mapRuleSeverity(supplierRule) === 'PASSED'
          ? 'Verified'
          : mapRuleSeverity(supplierRule) === 'STOPPED'
            ? 'Stopped'
            : mapRuleSeverity(supplierRule) === 'MISSING'
              ? 'Needs info'
              : 'Skipped',
      takeaway: shortPlainTakeaway(supplierRule, 'Supplier details not verified yet'),
      targetNodeId: supplierNodeId,
      glossary: {
        term: 'GSTIN',
        fullName: 'Goods & Services Tax ID & Supplier Master',
        definition:
          'A 15-character Indian tax ID registered to each approved vendor in your company Supplier Master directory.',
        whyItMatters:
          'Confirms the invoice belongs to a real, vetted supplier before LedgerLikho checks prices or releases payment.',
      },
      Icon: Building2,
    },
    {
      id: 'po',
      stepLabel: '02',
      title: 'PO & Pricing',
      status: mapRuleSeverity(poRule),
      statusText:
        mapRuleSeverity(poRule) === 'PASSED'
          ? 'Matched'
          : mapRuleSeverity(poRule) === 'STOPPED'
            ? 'Price mismatch'
            : mapRuleSeverity(poRule) === 'MISSING'
              ? 'Needs PO'
              : 'Not checked',
      takeaway: shortPlainTakeaway(poRule, 'Waiting on supplier and PO link'),
      targetNodeId: poNodeId,
      glossary: {
        term: 'PO',
        fullName: 'Purchase Order & Integer Paise Math',
        definition:
          'Your approved internal order locking item descriptions, quantities, unit rate, and 18% GST calculated in exact whole-number paise (₹1 = 100 paise).',
        whyItMatters:
          'Catches unauthorized unit-price hikes or invoice arithmetic errors with zero floating-point rounding drift.',
      },
      Icon: ClipboardList,
    },
    {
      id: 'warehouse',
      stepLabel: '03',
      title: 'Warehouse (GRN)',
      status: mapRuleSeverity(grnRule),
      statusText:
        mapRuleSeverity(grnRule) === 'PASSED'
          ? 'Accepted'
          : mapRuleSeverity(grnRule) === 'STOPPED'
            ? 'Rejected'
            : mapRuleSeverity(grnRule) === 'MISSING'
              ? 'Missing GRN'
              : 'Not checked',
      takeaway: shortPlainTakeaway(grnRule, 'Waiting on receiving inspection'),
      targetNodeId: grnNodeId,
      glossary: {
        term: 'GRN',
        fullName: 'Goods Receipt Note',
        definition:
          'Your warehouse receiving slip proving how many cartons physically arrived and passed quality inspection—separate from GSTR-2B tax filings.',
        whyItMatters:
          'Only accepted GRN units are payable, protecting you from paying for damaged, rejected, or undelivered goods.',
      },
      Icon: PackageCheck,
    },
    {
      id: 'allocations',
      stepLabel: '04',
      title: 'Prior Billing',
      status: mapRuleSeverity(allocRule),
      statusText:
        mapRuleSeverity(allocRule) === 'PASSED'
          ? 'Unbilled'
          : mapRuleSeverity(allocRule) === 'STOPPED'
            ? 'Already billed'
            : mapRuleSeverity(allocRule) === 'MISSING'
              ? 'Needs check'
              : 'Not checked',
      takeaway: shortPlainTakeaway(allocRule, 'Depends on accepted warehouse receipt'),
      targetNodeId: allocNodeId,
      glossary: {
        term: 'UTR',
        fullName: 'Unique Transaction Reference & Allocations',
        definition:
          'The official Indian NEFT/RTGS bank transfer ID proving funds already settled, linked back to prior invoices and GRN unit allocations.',
        whyItMatters:
          'Stops duplicate payments and cumulative overbilling even when an invoice arrives with slightly altered punctuation.',
      },
      Icon: ReceiptText,
    },
    {
      id: 'bank',
      stepLabel: '05',
      title: 'Bank Account',
      status: mapRuleSeverity(bankRule),
      statusText:
        mapRuleSeverity(bankRule) === 'PASSED'
          ? 'Trusted'
          : mapRuleSeverity(bankRule) === 'STOPPED'
            ? 'Unverified'
            : mapRuleSeverity(bankRule) === 'MISSING'
              ? 'Needs bank info'
              : 'Not checked',
      takeaway: shortPlainTakeaway(bankRule, 'Checked against supplier bank master'),
      targetNodeId: bankNodeId,
      glossary: {
        term: 'IFSC',
        fullName: 'Indian Financial System Code',
        definition:
          'An 11-character bank branch routing code paired with the supplier’s masked beneficiary account number on file.',
        whyItMatters:
          'Blocks invoice-tampering fraud by pausing any new account or IFSC until Asha logs an independent phone callback.',
      },
      Icon: Landmark,
    },
  ];

  const passedCount = checkpoints.filter((c) => c.status === 'PASSED').length;
  const stoppedCount = checkpoints.filter((c) => c.status === 'STOPPED').length;
  const missingCount = checkpoints.filter((c) => c.status === 'MISSING').length;

  return (
    <section
      ref={sectionRef}
      aria-labelledby="visual-match-pipeline-heading"
      className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
        <div>
          <h3
            id="visual-match-pipeline-heading"
            className="text-base sm:text-lg font-bold text-[#111827]"
          >
            Visual Match Pipeline
          </h3>
          <p className="text-xs sm:text-sm text-slate-600">
            Tap any checkpoint to inspect its ledger record, or hover and tap terms like{' '}
            <span className="font-mono font-semibold text-[#4338CA]">GRN</span> and{' '}
            <span className="font-mono font-semibold text-[#4338CA]">UTR</span> for plain-English guides.
          </p>
        </div>

        <div className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
          <span className="font-semibold text-[#059669]">{passedCount} passed</span>
          {stoppedCount > 0 && (
            <>
              {' · '}
              <span className="font-semibold text-[#DC2626]">{stoppedCount} stopped</span>
            </>
          )}
          {missingCount > 0 && (
            <>
              {' · '}
              <span className="font-semibold text-[#D97706]">{missingCount} missing</span>
            </>
          )}
        </div>
      </div>

      {/* Interactive 5-Checkpoint Horizontal Track on Desktop / Stacked Touch Cards on Mobile */}
      <div
        key={animationKey}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        {checkpoints.map((cp, index) => {
          const isSelected = selectedNodeId === cp.targetNodeId && cp.status !== 'NOT_RUN';
          const isTooltipOpen = activeTooltipId === cp.id;
          const tooltipId = `pipeline-tooltip-${cp.id}`;

          const cardTone =
            cp.status === 'STOPPED'
              ? isSelected
                ? 'bg-[#FEF2F2] border-[#DC2626] ring-2 ring-red-100'
                : 'bg-[#FEF2F2]/70 border-[#FECACA] hover:border-[#DC2626]'
              : cp.status === 'MISSING'
                ? isSelected
                  ? 'bg-[#FFFBEB] border-[#D97706] ring-2 ring-amber-100'
                  : 'bg-[#FFFBEB]/70 border-[#FDE68A] hover:border-[#D97706]'
                : cp.status === 'PASSED'
                  ? isSelected
                    ? 'bg-[#EEF2FF] border-[#4338CA] ring-2 ring-indigo-100'
                    : 'bg-[#F6F8FB] border-slate-200 hover:border-[#4338CA]/70 hover:bg-white'
                  : 'bg-[#F6F8FB]/60 border-slate-200/70 opacity-80';

          const statusColor =
            cp.status === 'STOPPED'
              ? 'text-[#DC2626]'
              : cp.status === 'MISSING'
                ? 'text-[#B45309]'
                : cp.status === 'PASSED'
                  ? 'text-[#059669]'
                  : 'text-slate-500';

          return (
            <motion.div
              key={cp.id}
              initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: shouldReduceMotion ? 0 : 0.28,
                delay: shouldReduceMotion ? 0 : index * 0.06,
                ease: [0.16, 1, 0.3, 1],
              }}
              className={`relative rounded-xl border transition-colors flex flex-col justify-between min-h-[126px] ${cardTone} ${
                isTooltipOpen ? 'z-30' : 'z-0'
              }`}
            >
              {/* Primary checkpoint inspection button */}
              <button
                type="button"
                onClick={() => onSelectCheckpoint(cp.targetNodeId)}
                className="text-left p-3.5 pb-2.5 flex-1 flex flex-col justify-start gap-1.5 cursor-pointer rounded-t-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#4338CA]"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-500">
                    <cp.Icon className="w-3.5 h-3.5 text-[#4338CA] shrink-0" />
                    <span>{cp.stepLabel}</span>
                  </span>
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold ${statusColor}`}>
                    {cp.status === 'PASSED' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    {cp.status === 'STOPPED' && <XCircle className="w-3.5 h-3.5 shrink-0" />}
                    {cp.status === 'MISSING' && <HelpCircle className="w-3.5 h-3.5 shrink-0" />}
                    {cp.status === 'NOT_RUN' && <CircleDashed className="w-3.5 h-3.5 shrink-0" />}
                    <span className="whitespace-nowrap">{cp.statusText}</span>
                  </span>
                </div>

                <div className="text-sm font-bold text-[#111827]">{cp.title}</div>
                <p className="text-xs text-slate-600 leading-relaxed">{cp.takeaway}</p>
              </button>

              {/* Footer strip: Inspect shortcut + Interactive Royal Indigo Terminology Tooltip */}
              <div className="relative px-3.5 pb-2.5 pt-2 border-t border-slate-900/[0.06] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectCheckpoint(cp.targetNodeId)}
                  className="min-h-[36px] text-[11px] font-semibold text-[#4338CA] hover:text-[#3730A3] whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:underline"
                >
                  Inspect record →
                </button>

                <div
                  onMouseEnter={() => setHoveredTooltipId(cp.id)}
                  onMouseLeave={() =>
                    setHoveredTooltipId((current) => (current === cp.id ? null : current))
                  }
                >
                  <button
                    type="button"
                    aria-expanded={isTooltipOpen}
                    aria-controls={tooltipId}
                    aria-label={`Explain ${cp.glossary.term}: ${cp.glossary.fullName}`}
                    onClick={() =>
                      setPinnedTooltipId((current) => (current === cp.id ? null : cp.id))
                    }
                    onFocus={() => setHoveredTooltipId(cp.id)}
                    onBlur={(event) => {
                      if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node)) {
                        setHoveredTooltipId((current) => (current === cp.id ? null : current));
                      }
                    }}
                    className={`min-h-[36px] px-2 py-1 inline-flex items-center gap-1 rounded-md text-[11px] font-mono font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] ${
                      isTooltipOpen
                        ? 'bg-[#4338CA] text-white'
                        : 'text-[#4338CA] hover:bg-[#EEF2FF] hover:text-[#3730A3] underline decoration-[#818CF8] decoration-dotted underline-offset-4'
                    }`}
                  >
                    <Info className="w-3.5 h-3.5 shrink-0" />
                    <span>{cp.glossary.term}</span>
                  </button>

                  {isTooltipOpen && (
                    <div
                      className={`absolute bottom-full pb-2 z-40 ${getTooltipPositionClasses(index)}`}
                    >
                      <div
                        id={tooltipId}
                        role="tooltip"
                        className="rounded-xl bg-[#1E1B4B] text-white border border-[#4338CA]/70 shadow-xl p-3.5 text-left transition-opacity duration-150"
                      >
                        <div className="flex items-start justify-between gap-2 pb-2 border-b border-indigo-400/25">
                          <div className="min-w-0">
                            <div className="text-[11px] font-mono font-semibold text-[#C7D2FE]">
                              {cp.glossary.term}
                            </div>
                            <div className="text-xs font-bold text-white leading-snug">
                              {cp.glossary.fullName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setPinnedTooltipId(null);
                              setHoveredTooltipId(null);
                            }}
                            aria-label={`Close ${cp.glossary.term} explanation`}
                            className="min-h-[28px] min-w-[28px] -mr-1 -mt-1 inline-flex items-center justify-center rounded-md text-indigo-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <p className="mt-2 text-xs text-indigo-100 leading-relaxed">
                          {cp.glossary.definition}
                        </p>

                        <div className="mt-2.5 pt-2 border-t border-indigo-400/20 text-[11px] text-[#C7D2FE] leading-relaxed">
                          <span className="font-semibold text-white">Why LedgerLikho checks it: </span>
                          {cp.glossary.whyItMatters}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
};

