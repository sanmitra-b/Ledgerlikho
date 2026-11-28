import React, { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Link2,
  Loader2,
  TriangleAlert,
} from 'lucide-react';
import { triggerVerifiedFileDownload } from '../lib/pdfTools';
import { formatIndianRupeesFromPaise } from '../shared/currency';
import type {
  CompanyBooksSnapshot,
  EvidenceChainNode,
  InvestigationResult,
  SessionMutationKey,
  SessionMutationsState,
} from '../shared/types';
import { PdfCanvasPreview } from './PdfCanvasPreview';
import { VisualMatchPipeline } from './VisualMatchPipeline';

interface EvidenceInspectorProps {
  investigation: InvestigationResult;
  books: CompanyBooksSnapshot | null;
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  previewFile: File | null;
  documentPreviewUrl: string | null;
  sessionMutations: SessionMutationsState;
  togglingMutationKey: SessionMutationKey | null;
  onToggleMutation: (key: SessionMutationKey, nextValue: boolean) => void;
  hideDemoMutations?: boolean;
  isSavedTrialInvestigation?: boolean;
  matchingSampleId?: string | null;
  onRunSampleInDemo?: (sampleId: string) => void;
}

type MobileInspectorTab = 'chain' | 'rules' | 'document';

const MUTATION_CONTROLS_META: Record<
  SessionMutationKey,
  {
    title: string;
    activeStatus: string;
    baselineStatus: string;
    description: string;
  }
> = {
  verifiedBankChange6621Added: {
    title: 'What-If Ledger Switch · Verified Bank Callback',
    baselineStatus: 'Baseline: 0 verified bank-change records',
    activeStatus: 'Switch ON: Verified change REC-VBC-209 (•••• 6621) added',
    description:
      'See what happens when Asha logs an independently verified callback (+91-80-2839-4410) for Bharat Strapping & Tapes.',
  },
  grn312Removed: {
    title: 'What-If Ledger Switch · Warehouse Inspection GRN-312',
    baselineStatus: 'Baseline: QA rejection GRN-312 on file',
    activeStatus: 'Switch ON: GRN-312 removed (DC-312 & GSTR-2B remain)',
    description:
      'See what happens if GRN-312 is removed: LedgerLikho switches to Needs evidence — warehouse acceptance record missing instead of claiming rejection.',
  },
  grn409Added: {
    title: 'What-If Ledger Switch · Final Partial Receipt GRN-409',
    baselineStatus: 'Baseline: 80 cartons accepted (GRN-401 + GRN-405)',
    activeStatus: 'Switch ON: GRN-409 (+20 cartons on PO-7012) added',
    description:
      'See what happens when the remaining 20-carton warehouse receipt arrives on PO-7012 so all 40 billed cartons are covered.',
  },
  grn126Removed: {
    title: 'What-If Ledger Switch · Second Delivery Receipt GRN-126',
    baselineStatus: 'Baseline: GRN-126 on file in company books',
    activeStatus: 'Switch ON: GRN-126 removed from session',
    description:
      'See what happens when GRN-126 is removed: MP-043 flips to Needs evidence and any prior approval is safely marked Superseded.',
  },
};

export const EvidenceInspector: React.FC<EvidenceInspectorProps> = ({
  investigation,
  books,
  selectedNodeId,
  onSelectNode,
  previewFile,
  documentPreviewUrl,
  sessionMutations,
  togglingMutationKey,
  onToggleMutation,
  hideDemoMutations = false,
  isSavedTrialInvestigation = false,
  matchingSampleId = null,
  onRunSampleInDemo,
}) => {
  const [mobileTab, setMobileTab] = useState<MobileInspectorTab>('chain');
  const [showVerbatimQuotes, setShowVerbatimQuotes] = useState<boolean>(false);
  const recordDetailRef = useRef<HTMLElement | null>(null);
  const shouldReduceMotion = useReducedMotion();
  const chainAnimationKey = `${investigation.caseKey}-${investigation.evidenceFingerprint}`;

  const poRecord = books?.purchaseOrders.find(
    (po) =>
      investigation.extracted.poReference &&
      po.poNumber.toUpperCase() === investigation.extracted.poReference.trim().toUpperCase()
  );

  const poSyntheticNode: EvidenceChainNode | null = poRecord
    ? {
        nodeId: `SYNTH-PO-${poRecord.recordId}`,
        stepNumber: 0,
        shortLabel: poRecord.poNumber,
        recordId: poRecord.recordId,
        recordTypeLabel: 'Supporting Purchase Order (Company Books)',
        documentNumber: poRecord.poNumber,
        summaryLine: `${poRecord.orderedQuantityCartons} ${poRecord.unitLabel} ordered from ${poRecord.supplierName} at ${formatIndianRupeesFromPaise(poRecord.unitRatePaise)} before tax`,
        connectingFieldKey: 'poNumber',
        connectingFieldLabel: 'Referenced By Delivery & Receipt',
        connectingFieldValue: poRecord.poNumber,
        connectsToLabel: investigation.extracted.deliveryReference ?? null,
        fields: [
          { key: 'recordId', label: 'Record ID', value: poRecord.recordId },
          {
            key: 'poNumber',
            label: 'Purchase Order Number',
            value: poRecord.poNumber,
            isConnectingField: true,
          },
          { key: 'poDate', label: 'Order Date', value: poRecord.poDate },
          { key: 'supplierName', label: 'Supplier', value: poRecord.supplierName },
          { key: 'itemDescription', label: 'Ordered Item', value: poRecord.itemDescription },
          {
            key: 'orderedQuantityCartons',
            label: 'Ordered Quantity',
            value: `${poRecord.orderedQuantityCartons} ${poRecord.unitLabel}`,
          },
          {
            key: 'unitRatePaise',
            label: 'Unit Rate (Before Tax)',
            value: `${formatIndianRupeesFromPaise(poRecord.unitRatePaise)} (${poRecord.unitRatePaise.toLocaleString('en-IN')} paise)`,
          },
          {
            key: 'subtotalBeforeTaxPaise',
            label: 'Order Subtotal (Before Tax)',
            value: `${formatIndianRupeesFromPaise(poRecord.subtotalBeforeTaxPaise)} (${poRecord.subtotalBeforeTaxPaise.toLocaleString('en-IN')} paise)`,
          },
          { key: 'status', label: 'Order Status', value: poRecord.status },
        ],
      }
    : null;

  const activeNode: EvidenceChainNode =
    (poSyntheticNode && selectedNodeId === poSyntheticNode.nodeId
      ? poSyntheticNode
      : investigation.evidenceChain.find((n) => n.nodeId === selectedNodeId)) ??
    investigation.evidenceChain[0];

  const isImagePreview =
    investigation.sourceMimeType === 'image/png' ||
    investigation.sourceMimeType === 'image/jpeg';

  const hasDocumentPreview = Boolean(previewFile || (isImagePreview && documentPreviewUrl));

  const showBankComparisonPanel =
    Boolean(investigation.bankComparison) &&
    (investigation.status === 'HOLD_UNVERIFIED_BANK_CHANGE' ||
      investigation.bankComparison!.verifiedChangeFound);

  const activeMutationKey: SessionMutationKey | undefined =
    investigation.applicableSessionMutation ??
    (investigation.supportsGrn126SessionToggle ? 'grn126Removed' : undefined);

  const mutationMeta = activeMutationKey ? MUTATION_CONTROLS_META[activeMutationKey] : null;
  const isMutationActive = activeMutationKey ? sessionMutations[activeMutationKey] : false;
  const isTogglingActive =
    activeMutationKey !== undefined && togglingMutationKey === activeMutationKey;

  const handleSelectFromPipeline = (targetNodeId: string) => {
    onSelectNode(targetNodeId);
    setMobileTab('chain');
    window.setTimeout(() => {
      recordDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Interactive 5-Checkpoint Visual Verification Pipeline */}
      <VisualMatchPipeline
        investigation={investigation}
        selectedNodeId={activeNode.nodeId}
        onSelectCheckpoint={handleSelectFromPipeline}
      />

      {/* Case 2: Side-by-Side Masked Bank Destination Comparison */}
      {showBankComparisonPanel && investigation.bankComparison && (
        <section
          aria-label="Beneficiary bank verification"
          className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden"
        >
          <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111827]">
              Bank Account Comparison (Masked for Safety)
            </h3>
            <span className="text-xs font-mono text-slate-500">
              Goods checks passed · Bank destination check
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 text-sm">
            <div className="p-5 space-y-2">
              <div className="text-xs text-slate-500">
                Printed on Incoming Invoice (Untrusted Claim)
              </div>
              <div
                className={`text-lg font-mono tabular-nums font-semibold ${
                  investigation.bankComparison.verifiedChangeFound
                    ? 'text-[#059669]'
                    : 'text-[#DC2626]'
                }`}
              >
                {investigation.bankComparison.invoiceAccountMasked}
              </div>
              <div className="text-xs font-mono text-slate-700">
                {investigation.bankComparison.invoiceBankName || 'Bank not stated'}
                {investigation.bankComparison.invoiceIfsc
                  ? ` · IFSC ${investigation.bankComparison.invoiceIfsc}`
                  : ''}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed pt-1">
                An incoming invoice can never approve its own bank-account change.
              </p>
            </div>

            <div className="p-5 space-y-2">
              <div className="text-xs text-slate-500">
                Trusted Supplier Master / Verified Callback Log
              </div>
              <div className="text-lg font-mono tabular-nums font-semibold text-[#111827]">
                {investigation.bankComparison.trustedAccountMasked}
              </div>
              <div className="text-xs font-mono text-slate-700">
                {investigation.bankComparison.trustedBankName} · IFSC{' '}
                {investigation.bankComparison.trustedIfsc}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed pt-1">
                {investigation.bankComparison.verifiedChangeFound
                  ? `Backed by verified callback record ${investigation.bankComparison.verifiedChangeRecordId}.`
                  : 'No independently verified account-change record exists yet.'}
              </p>
            </div>
          </div>
          <div className="px-5 py-3.5 bg-[#FFFBEB] border-t border-slate-200 text-xs sm:text-sm text-[#92400E] leading-relaxed">
            <span className="font-semibold">Suggested next step: </span>
            {investigation.bankComparison.nextStepGuidance}
          </div>
        </section>
      )}

      {/* Case 3: Warehouse Delivered vs Rejected vs Accepted + Tax Register Distinction */}
      {investigation.inspectionSummary && (
        <section
          aria-label="Warehouse inspection quantities"
          className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden"
        >
          <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111827]">
              Warehouse Receiving & QA Inspection (
              <span className="font-mono">{investigation.inspectionSummary.grnNumber}</span>)
            </h3>
            <span className="text-xs font-mono text-slate-500">
              Against Delivery Slip {investigation.inspectionSummary.deliverySlipNumber}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-5 space-y-1">
              <div className="text-xs text-slate-500">Supplier Slip Delivered</div>
              <div className="text-xl font-mono tabular-nums font-semibold text-[#111827]">
                {investigation.inspectionSummary.deliveredUnits}{' '}
                {investigation.inspectionSummary.unitLabel}
              </div>
            </div>
            <div className="p-5 space-y-1">
              <div className="text-xs text-slate-500">Warehouse QA Rejected</div>
              <div className="text-xl font-mono tabular-nums font-semibold text-[#DC2626]">
                {investigation.inspectionSummary.rejectedUnits}{' '}
                {investigation.inspectionSummary.unitLabel}
              </div>
            </div>
            <div className="p-5 space-y-1">
              <div className="text-xs text-slate-500">Warehouse Accepted (Payable)</div>
              <div className="text-xl font-mono tabular-nums font-semibold text-[#111827]">
                {investigation.inspectionSummary.acceptedUnits}{' '}
                {investigation.inspectionSummary.unitLabel}
              </div>
            </div>
          </div>
          {(investigation.inspectionSummary.gstRegisterNote ||
            investigation.inspectionSummary.inspectionNote) && (
            <div className="px-5 py-3.5 bg-[#F6F8FB] border-t border-slate-200 space-y-1.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
              {investigation.inspectionSummary.inspectionNote && (
                <div>
                  <span className="font-semibold text-[#111827]">Warehouse QA report: </span>
                  {investigation.inspectionSummary.inspectionNote}
                </div>
              )}
              {investigation.inspectionSummary.gstRegisterNote && (
                <div>
                  <span className="font-semibold text-[#111827]">
                    Why GST filing does not prove acceptance:{' '}
                  </span>
                  {investigation.inspectionSummary.gstRegisterNote}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Case 4: Partial Shipments Cumulative Receipt Math & Disputed Portion */}
      {investigation.cumulativeBreakdown &&
        (investigation.cumulativeBreakdown.unsupportedUnits > 0 ||
          investigation.cumulativeBreakdown.receiptSources.length > 1) && (
          <section
            aria-label="Cumulative partial shipment reconciliation"
            className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#111827]">
                Partial Shipment & Prior Billing Math (
                <span className="font-mono">{investigation.cumulativeBreakdown.poNumber}</span>)
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Ordered: {investigation.cumulativeBreakdown.orderedUnits}{' '}
                {investigation.cumulativeBreakdown.unitLabel}
              </span>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
                <div className="space-y-1">
                  <div className="text-slate-500">Accepted Warehouse Receipts on PO Line</div>
                  <div className="font-mono tabular-nums text-[#111827] font-medium">
                    {investigation.cumulativeBreakdown.receiptSources
                      .map((r) => `${r.grnNumber} (${r.acceptedUnits})`)
                      .join(' + ')}{' '}
                    = {investigation.cumulativeBreakdown.acceptedUnitsTotal}{' '}
                    {investigation.cumulativeBreakdown.unitLabel} accepted
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-slate-500">Prior Posted Invoices Consuming Receipts</div>
                  <div className="font-mono tabular-nums text-[#111827] font-medium">
                    {investigation.cumulativeBreakdown.priorInvoiceSources.length > 0
                      ? `${investigation.cumulativeBreakdown.priorInvoiceSources
                          .map((p) => `${p.invoiceNumber} (${p.allocatedUnits})`)
                          .join(' + ')} = ${investigation.cumulativeBreakdown.alreadyBilledUnits} already billed`
                      : '0 already billed'}
                  </div>
                </div>
              </div>

              <div className="py-3 px-4 bg-[#F6F8FB] border border-slate-200 rounded-xl font-mono tabular-nums text-xs sm:text-sm text-[#111827] space-y-1">
                <div>1. {investigation.cumulativeBreakdown.formulaLine1}</div>
                <div
                  className={
                    investigation.cumulativeBreakdown.unsupportedUnits > 0
                      ? 'font-semibold text-[#DC2626]'
                      : 'font-semibold text-[#059669]'
                  }
                >
                  2. {investigation.cumulativeBreakdown.formulaLine2}
                </div>
              </div>

              {investigation.cumulativeBreakdown.unsupportedUnits > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">Full Invoice Held</div>
                    <div className="font-mono tabular-nums font-semibold text-[#111827]">
                      {formatIndianRupeesFromPaise(
                        investigation.cumulativeBreakdown.invoiceTotalPaise
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">
                      Receipt-Supported Portion ({investigation.cumulativeBreakdown.availableUnits}{' '}
                      {investigation.cumulativeBreakdown.unitLabel})
                    </div>
                    <div className="font-mono tabular-nums font-medium text-slate-800">
                      {formatIndianRupeesFromPaise(
                        investigation.cumulativeBreakdown.supportedPaise
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">
                      Amount in Dispute ({investigation.cumulativeBreakdown.unsupportedUnits}{' '}
                      unsupported {investigation.cumulativeBreakdown.unitLabel} incl. GST)
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-[#DC2626]">
                      {formatIndianRupeesFromPaise(investigation.cumulativeBreakdown.disputedPaise)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

      {/* Case 5 Prior vs Second Delivery Comparison */}
      {investigation.priorDeliveryContext && (
        <section
          aria-label="Second delivery comparison"
          className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden"
        >
          <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111827]">
              Why This Same-Amount Bill Is Not a Duplicate
            </h3>
            <span className="text-xs font-mono text-slate-500">
              PO-7001 · 200 cartons ordered across 2 deliveries
            </span>
          </div>
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <div className="text-xs text-slate-500">First Delivery (Already Paid)</div>
              <div className="font-mono font-semibold text-[#111827]">
                Prior Invoice {investigation.priorDeliveryContext.priorInvoiceNumber} ·{' '}
                {investigation.priorDeliveryContext.priorGrnNumber}
              </div>
              <div className="text-xs text-slate-600">
                Consumed first 100 cartons on{' '}
                {investigation.priorDeliveryContext.priorGrnNumber}
                {investigation.priorDeliveryContext.priorSettledUtr
                  ? ` · Settled via ${investigation.priorDeliveryContext.priorSettledUtr}`
                  : ''}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs text-slate-500">Second Delivery (This Invoice)</div>
              <div className="font-mono font-semibold text-[#059669]">
                Incoming {investigation.priorDeliveryContext.currentInvoiceNumber} ·{' '}
                {investigation.priorDeliveryContext.currentGrnNumber}
              </div>
              <div className="text-xs text-slate-600">
                Separate warehouse receipt {investigation.priorDeliveryContext.currentGrnNumber}{' '}
                for the second 100 cartons · 0 prior invoice allocations
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Unified Tactile What-If Ledger Switch (Scenarios 2, 3, 4, and 5 — Demo only) */}
      {!hideDemoMutations && activeMutationKey && mutationMeta && (
        <section
          aria-label="What-If ledger evidence switch"
          className={`border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 transition-colors ${
            isMutationActive
              ? 'bg-[#FFFBEB] border-[#FDE68A]'
              : 'bg-white border-slate-200/90'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <div className="text-xs font-semibold text-[#111827]">
              {mutationMeta.title} ·{' '}
              <span className="font-mono text-[#4338CA]">
                {isMutationActive ? mutationMeta.activeStatus : mutationMeta.baselineStatus}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{mutationMeta.description}</p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isMutationActive}
            disabled={isTogglingActive}
            onClick={() => onToggleMutation(activeMutationKey, !isMutationActive)}
            className={`min-h-[44px] inline-flex items-center justify-between sm:justify-center gap-2.5 px-4 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              isMutationActive
                ? 'bg-[#B45309] text-white border-[#B45309] hover:bg-[#92400E]'
                : 'bg-[#F6F8FB] text-[#111827] border-slate-300 hover:border-[#4338CA] hover:text-[#4338CA]'
            }`}
          >
            <span>{isMutationActive ? 'What-If ON' : 'Try What-If'}</span>
            {isTogglingActive ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span
                aria-hidden="true"
                className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition-colors ${
                  isMutationActive ? 'bg-amber-950/40 justify-end' : 'bg-slate-300 justify-start'
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-full bg-white block" />
              </span>
            )}
          </button>
        </section>
      )}

      {/* Mobile / Tablet Segmented View Bar (< lg) */}
      <div className="lg:hidden flex items-center gap-1 p-1 bg-[#E8ECF4] rounded-xl">
        <button
          type="button"
          onClick={() => setMobileTab('chain')}
          className={`flex-1 min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            mobileTab === 'chain'
              ? 'bg-white text-[#4338CA]'
              : 'text-slate-600 hover:text-[#111827]'
          }`}
        >
          Records ({investigation.evidenceChain.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('rules')}
          className={`flex-1 min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            mobileTab === 'rules'
              ? 'bg-white text-[#4338CA]'
              : 'text-slate-600 hover:text-[#111827]'
          }`}
        >
          Checks ({investigation.checks.length})
        </button>
        {hasDocumentPreview && (
          <button
            type="button"
            onClick={() => setMobileTab('document')}
            className={`flex-1 min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              mobileTab === 'document'
                ? 'bg-white text-[#4338CA]'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            Invoice PDF
          </button>
        )}
      </div>

      {/* Clickable Evidence Trail */}
      <section
        aria-labelledby="evidence-chain-heading"
        className={`space-y-4 ${mobileTab !== 'chain' ? 'hidden lg:block' : 'block'}`}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 id="evidence-chain-heading" className="text-base sm:text-lg font-bold text-[#111827]">
              Explore the Supporting Records
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Tap any card below to inspect the original document or ledger entry and its linking field.
            </p>
          </div>
          {poSyntheticNode &&
            !investigation.evidenceChain.some(
              (n) => n.documentNumber === poSyntheticNode.documentNumber
            ) && (
              <button
                type="button"
                onClick={() => onSelectNode(poSyntheticNode.nodeId)}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeNode.nodeId === poSyntheticNode.nodeId
                    ? 'bg-[#4338CA] text-white border-[#4338CA]'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-[#4338CA] hover:text-[#4338CA]'
                }`}
              >
                Inspect {poSyntheticNode.documentNumber} ({poRecord?.orderedQuantityCartons}{' '}
                {poRecord?.unitLabel} ordered)
              </button>
            )}
        </div>

        <div className="px-4 py-3 bg-white border border-slate-200/90 rounded-xl font-mono text-xs sm:text-sm text-slate-800 overflow-x-auto">
          {investigation.evidenceChainSummary}
        </div>

        <div
          key={chainAnimationKey}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          {investigation.evidenceChain.map((node, index) => {
            const isSelected = activeNode.nodeId === node.nodeId;
            const isNextExists = index < investigation.evidenceChain.length - 1;
            return (
              <motion.button
                key={node.nodeId}
                type="button"
                initial={shouldReduceMotion ? false : { opacity: 0, x: -10, y: 10 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={{
                  duration: shouldReduceMotion ? 0 : 0.3,
                  delay: shouldReduceMotion ? 0 : index * 0.075,
                  ease: [0.16, 1, 0.3, 1],
                }}
                onClick={() => onSelectNode(node.nodeId)}
                className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer flex flex-col justify-between gap-2 min-h-[96px] ${
                  isSelected
                    ? 'bg-[#4338CA] text-white border-[#4338CA]'
                    : 'bg-white text-[#111827] border-slate-200/90 hover:border-[#4338CA]/60 hover:bg-[#EEF2FF]/30'
                }`}
              >
                <div className="space-y-1">
                  <div
                    className={`flex items-center justify-between text-xs font-mono tabular-nums ${
                      isSelected ? 'text-indigo-200' : 'text-slate-500'
                    }`}
                  >
                    <span>
                      Step 0{node.stepNumber} · {node.recordId}
                    </span>
                    {isNextExists && <ArrowRight className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                  <div className="font-semibold text-sm font-mono">{node.shortLabel}</div>
                  <div
                    className={`text-xs leading-relaxed ${
                      isSelected ? 'text-indigo-100' : 'text-slate-600'
                    }`}
                  >
                    {node.recordTypeLabel}
                  </div>
                </div>

                {node.connectingFieldValue && (
                  <div
                    className={`pt-2 mt-1 border-t text-xs font-mono truncate ${
                      isSelected
                        ? 'border-indigo-400/40 text-amber-200'
                        : 'border-slate-100 text-[#4338CA]'
                    }`}
                  >
                    Links via: {node.connectingFieldValue}
                  </div>
                )}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Split Inspector: Selected Record Original Values + Document / Automated Checks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          ref={recordDetailRef}
          aria-label="Selected record inspector"
          className={`lg:col-span-7 border border-slate-200/90 rounded-2xl bg-white overflow-hidden scroll-mt-24 ${
            mobileTab !== 'chain' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="px-5 py-4 bg-[#F1F4F9] border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="text-xs font-mono text-slate-500">
                {activeNode.recordId} · {activeNode.recordTypeLabel}
              </div>
              <h4 className="text-lg font-semibold text-[#111827] font-mono mt-0.5">
                {activeNode.documentNumber}
              </h4>
            </div>
            {activeNode.connectsToLabel && activeNode.connectingFieldValue && (
              <div className="text-xs font-mono font-semibold text-[#4338CA]">
                Connects via {activeNode.connectingFieldKey}: {activeNode.connectingFieldValue} →{' '}
                {activeNode.connectsToLabel}
              </div>
            )}
          </div>

          <div className="divide-y divide-slate-200/80">
            {activeNode.fields.map((field) => {
              const highlightConnect = Boolean(field.isConnectingField);
              return (
                <div
                  key={field.key}
                  className={`px-5 py-3 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 sm:gap-4 text-sm ${
                    highlightConnect ? 'bg-[#EEF2FF]/70' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2 text-slate-600 shrink-0">
                    {highlightConnect && (
                      <Link2
                        className="w-3.5 h-3.5 text-[#4338CA] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className={highlightConnect ? 'font-semibold text-[#3730A3]' : ''}>
                      {field.label}
                    </span>
                    {highlightConnect && (
                      <span className="text-xs font-mono text-[#4338CA]">· Linking key</span>
                    )}
                  </div>
                  <div
                    className={`font-mono tabular-nums text-left sm:text-right break-words ${
                      highlightConnect && field.isAlertField
                        ? 'font-semibold text-[#DC2626]'
                        : highlightConnect
                          ? 'font-semibold text-[#3730A3]'
                          : field.isAlertField
                            ? 'font-semibold text-[#DC2626]'
                            : 'text-[#111827]'
                    }`}
                  >
                    {field.value}
                  </div>
                </div>
              );
            })}
          </div>

          {activeNode.verbatimSnippets && activeNode.verbatimSnippets.length > 0 && (
            <div className="px-5 py-3.5 bg-[#F6F8FB] border-t border-slate-200 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowVerbatimQuotes((prev) => !prev)}
                aria-expanded={showVerbatimQuotes}
                className="w-full min-h-[36px] flex items-center justify-between text-xs font-semibold text-slate-700 hover:text-[#4338CA] transition-colors cursor-pointer"
              >
                <span>
                  Exact Words Read by Gemini ({activeNode.verbatimSnippets.length} document quotes)
                </span>
                {showVerbatimQuotes ? (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                )}
              </button>

              {showVerbatimQuotes && (
                <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                  {activeNode.verbatimSnippets.map((snippet, idx) => (
                    <div
                      key={`${snippet.field}-${idx}`}
                      className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 text-xs font-mono"
                    >
                      <span className="text-slate-500 shrink-0 min-w-36">{snippet.field}:</span>
                      <span className="text-[#111827]">“{snippet.verbatimText}”</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        <div
          className={`lg:col-span-5 space-y-6 ${
            mobileTab === 'chain' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Automated Bookkeeping Checks */}
          <section
            className={`border border-slate-200/90 rounded-2xl bg-white overflow-hidden ${
              mobileTab === 'document' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="px-5 py-3.5 bg-[#F1F4F9] border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-[#111827]">
                  Automated Bookkeeping Checks
                </h4>
                <div className="text-[11px] text-slate-500">Calculated in exact integer paise</div>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {investigation.checks.length} rules run
              </span>
            </div>
            <div className="divide-y divide-slate-200/80">
              {investigation.checks.map((chk) => (
                <div key={chk.checkId} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#111827]">
                      {chk.severity === 'PASS' ? (
                        <CheckCircle2
                          className="w-4 h-4 text-[#059669] shrink-0"
                          aria-label="Passed check"
                        />
                      ) : (
                        <TriangleAlert
                          className={`w-4 h-4 shrink-0 ${
                            chk.severity === 'ALERT' ? 'text-[#DC2626]' : 'text-[#D97706]'
                          }`}
                          aria-label="Flagged check"
                        />
                      )}
                      <span>{chk.title}</span>
                    </div>
                    <span
                      className={`text-xs font-mono shrink-0 ${
                        chk.severity === 'PASS'
                          ? 'text-[#059669]'
                          : chk.severity === 'ALERT'
                            ? 'text-[#DC2626] font-semibold'
                            : 'text-[#D97706] font-semibold'
                      }`}
                    >
                      {chk.severity === 'PASS'
                        ? 'Passed'
                        : chk.severity === 'ALERT'
                          ? 'Hold Trigger'
                          : 'Needs Info'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed pl-6">{chk.summary}</p>
                  <p className="text-xs text-slate-500 leading-relaxed pl-6">{chk.detail}</p>
                </div>
              ))}
            </div>
            <div className="px-5 py-2.5 bg-[#F6F8FB] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-500">
              {isSavedTrialInvestigation ? (
                <>
                  <span className="font-sans font-medium text-slate-700">
                    Saved trial investigation
                  </span>
                  {matchingSampleId && onRunSampleInDemo && (
                    <button
                      type="button"
                      onClick={() => onRunSampleInDemo(matchingSampleId)}
                      className="font-sans font-semibold text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 cursor-pointer"
                    >
                      Run this invoice live in Demo →
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span>Model: {investigation.modelUsed}</span>
                  <span>
                    Model Read: {investigation.geminiLatencyMs.toLocaleString('en-IN')} ms · Total:{' '}
                    {investigation.totalLatencyMs.toLocaleString('en-IN')} ms
                  </span>
                </>
              )}
            </div>
          </section>

          {/* Source Document Preview */}
          {hasDocumentPreview && (
            <section
              className={`border border-slate-200/90 rounded-2xl bg-white overflow-hidden ${
                mobileTab === 'rules' ? 'hidden lg:block' : 'block'
              }`}
            >
              <div className="px-4 py-3 bg-[#F1F4F9] border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700 truncate">
                  <FileText className="w-4 h-4 text-[#4338CA] shrink-0" />
                  <span className="truncate">{investigation.sourceFileName}</span>
                </div>
                {previewFile && (
                  <button
                    type="button"
                    onClick={() => void triggerVerifiedFileDownload(previewFile)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#4338CA] hover:text-[#3730A3] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download copy
                  </button>
                )}
              </div>
              {isImagePreview && documentPreviewUrl ? (
                <div className="p-3 bg-[#F1F4F9]">
                  <img
                    src={documentPreviewUrl}
                    alt={`Uploaded invoice ${investigation.sourceFileName}`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-80 object-contain rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              ) : previewFile ? (
                <PdfCanvasPreview file={previewFile} />
              ) : null}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
