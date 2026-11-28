import React, { useState } from 'react';
import { ArrowDown, Check, FolderOpen, RotateCcw, ShieldAlert } from 'lucide-react';
import { formatIndianRupeesFromPaise } from '../shared/currency';
import type {
  HumanDecisionAction,
  InvestigationResult,
  RecommendationStatus,
  SavedCaseReview,
} from '../shared/types';

interface DecisionPanelProps {
  activeInvestigation: InvestigationResult | null;
  savedReviews: SavedCaseReview[];
  onRecordDecision: (params: {
    action: HumanDecisionAction;
    actionLabel: string;
    reason: string | null;
  }) => void;
  onReopenCase: (review: SavedCaseReview) => void;
  onResetDemo: () => void;
  mode?: 'both' | 'action-only' | 'history-only';
  auditLogElementId?: string;
}

function isHoldStatus(status: RecommendationStatus): boolean {
  return status !== 'READY_FOR_PAYMENT_BATCH' && status !== 'NEEDS_EVIDENCE';
}

export const DecisionPanel: React.FC<DecisionPanelProps> = ({
  activeInvestigation,
  savedReviews,
  onRecordDecision,
  onReopenCase,
  onResetDemo,
  mode = 'both',
  auditLogElementId = 'decision-audit-log',
}) => {
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const showActionSection = mode === 'both' || mode === 'action-only';
  const showHistorySection = mode === 'both' || mode === 'history-only';

  const currentSavedDecision = activeInvestigation
    ? savedReviews.find(
        (item) =>
          item.caseKey === activeInvestigation.caseKey &&
          !item.superseded &&
          item.evidenceFingerprint === activeInvestigation.evidenceFingerprint
      )
    : undefined;

  const supersededForActiveCase = activeInvestigation
    ? savedReviews.filter(
        (item) => item.caseKey === activeInvestigation.caseKey && Boolean(item.superseded)
      )
    : [];

  const handlePrimaryApprove = () => {
    if (!activeInvestigation) return;
    setOverrideOpen(false);
    setOverrideError(null);

    if (activeInvestigation.status === 'READY_FOR_PAYMENT_BATCH') {
      onRecordDecision({
        action: 'APPROVED_FOR_BATCH',
        actionLabel: 'Approved for payment batch',
        reason: null,
      });
    } else {
      onRecordDecision({
        action: 'APPROVED_HOLD',
        actionLabel: 'Approved hold',
        reason: null,
      });
    }
  };

  const handleOverrideSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = overrideReason.trim();
    if (trimmed.length < 5) {
      setOverrideError(
        'Please enter a clear bookkeeping reason (at least 5 characters) to override the system recommendation.'
      );
      return;
    }
    setOverrideError(null);
    onRecordDecision({
      action: 'OVERRIDDEN',
      actionLabel: 'Overrode recommendation',
      reason: trimmed,
    });
    setOverrideOpen(false);
    setOverrideReason('');
  };

  const primaryButtonLabel =
    activeInvestigation?.status === 'READY_FOR_PAYMENT_BATCH'
      ? 'Approve for payment batch'
      : 'Approve hold';

  return (
    <div className="space-y-8">
      {/* Step 3: Active Case Human Action Bar */}
      {showActionSection && activeInvestigation && (
        <section
          aria-labelledby="bookkeeper-decision-heading"
          className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono font-semibold text-[#4338CA]">
                Step 03 · Human-in-the-Loop Batch Decision
              </div>
              <h3
                id="bookkeeper-decision-heading"
                className="text-base sm:text-lg font-bold text-[#111827]"
              >
                Record Asha’s bookkeeping decision
              </h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Records an internal payment-batch decision on this device only. LedgerLikho never initiates bank transfers or messages suppliers.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handlePrimaryApprove}
                className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                {primaryButtonLabel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOverrideOpen((prev) => !prev);
                  setOverrideError(null);
                }}
                className="min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#111827] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center justify-center"
              >
                Override recommendation
              </button>
            </div>
          </div>

          {/* Current Saved State Banner */}
          {currentSavedDecision && (
            <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
              <div className="space-y-0.5">
                <div className="font-semibold text-[#065F46]">
                  Recorded Decision: {currentSavedDecision.humanDecision.actionLabel}
                </div>
                <div className="text-xs text-[#047857]">
                  By {currentSavedDecision.humanDecision.decidedBy} ·{' '}
                  {new Date(currentSavedDecision.humanDecision.decidedAt).toLocaleString('en-IN')}
                  {currentSavedDecision.humanDecision.reason
                    ? ` · Reason: “${currentSavedDecision.humanDecision.reason}”`
                    : ''}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono font-semibold text-[#059669]">
                  Saved on this device
                </span>
                {mode === 'action-only' && savedReviews.length > 0 && (
                  <a
                    href={`#${auditLogElementId}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 whitespace-nowrap"
                  >
                    Audit log ({savedReviews.length})
                    <ArrowDown className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Notice if an earlier decision on this invoice was marked Superseded */}
          {!currentSavedDecision && supersededForActiveCase.length > 0 && (
            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs sm:text-sm text-[#92400E]">
              Earlier decision ({supersededForActiveCase[0].humanDecision.actionLabel}) was marked{' '}
              <span className="font-semibold">Superseded</span> when session ledger evidence changed and remains preserved in the audit log below. Record Asha’s updated decision above.
            </div>
          )}

          {/* Override Form Requiring Reason */}
          {overrideOpen && (
            <form
              onSubmit={handleOverrideSubmit}
              className="p-4 sm:p-5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-3.5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#92400E]">
                <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0" />
                <span>Override requires a written audit reason</span>
              </div>
              <div>
                <label
                  htmlFor="override-reason-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Why is Asha overriding “{activeInvestigation.outcomeLabel}”?
                </label>
                <textarea
                  id="override-reason-input"
                  rows={2}
                  value={overrideReason}
                  onChange={(e) => {
                    setOverrideReason(e.target.value);
                    if (overrideError) setOverrideError(null);
                  }}
                  placeholder="e.g., Verified physical receiving note or supplier credit memo attached to voucher packet."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4338CA]"
                />
                {overrideError && (
                  <p className="mt-1.5 text-xs font-medium text-[#DC2626]" role="alert">
                    {overrideError}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#B45309] rounded-xl hover:bg-[#92400E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Save override decision
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOverrideOpen(false);
                    setOverrideError(null);
                  }}
                  className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-[#111827] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Decision History — Responsive Mobile Cards + Desktop Table */}
      {showHistorySection && (
        <section
          id={auditLogElementId}
          aria-labelledby="decision-history-heading"
          className="space-y-3.5 scroll-mt-20"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id="decision-history-heading"
                  className="text-base sm:text-lg font-bold text-[#111827]"
                >
                  Review & Decision Audit Log
                </h3>
                <span className="text-xs text-slate-500">· Saved on this device</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600">
                System recommendations and Asha’s human decisions are stored separately. Superseded entries remain preserved when ledger evidence changes.
              </p>
            </div>

            {savedReviews.length > 0 && (
              <div className="flex items-center gap-2">
                {confirmReset ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-600">Clear saved decisions & reset session?</span>
                    <button
                      type="button"
                      onClick={() => {
                        onResetDemo();
                        setConfirmReset(false);
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 font-semibold text-white bg-[#DC2626] rounded-xl hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Confirm reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[40px] px-3 py-1.5 font-medium text-slate-600 hover:text-[#111827] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset demo decisions
                  </button>
                )}
              </div>
            )}
          </div>

          {savedReviews.length === 0 ? (
            <div className="border border-slate-200/90 rounded-2xl p-6 text-center bg-white">
              <p className="text-sm text-slate-600">
                No human bookkeeping decisions recorded on this device yet. Select an invoice above to inspect its evidence and record Asha’s approval or override.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Stacked Audit Cards (< md) */}
              <div className="md:hidden space-y-3">
                {savedReviews.map((item) => {
                  const isSuperseded = Boolean(item.superseded);
                  const isCurrent =
                    !isSuperseded &&
                    activeInvestigation?.caseKey === item.caseKey &&
                    activeInvestigation?.evidenceFingerprint === item.evidenceFingerprint;
                  const showPartialDispute =
                    item.disputedPaise !== null &&
                    item.disputedPaise > 0 &&
                    item.invoiceTotalPaise !== null &&
                    item.disputedPaise < item.invoiceTotalPaise;

                  return (
                    <article
                      key={item.reviewId}
                      className={`border rounded-2xl p-4 space-y-3 ${
                        isSuperseded
                          ? 'bg-[#F6F8FB] border-slate-200 text-slate-500'
                          : isCurrent
                            ? 'bg-white border-[#4338CA]'
                            : 'bg-white border-slate-200/90'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono font-semibold text-sm text-[#111827]">
                            {item.invoiceNumber}
                          </div>
                          <div className="text-xs text-slate-500">{item.supplierName}</div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-semibold text-sm text-[#111827]">
                            {formatIndianRupeesFromPaise(item.invoiceTotalPaise)}
                          </div>
                          {showPartialDispute && (
                            <div className="text-xs text-[#DC2626]">
                              In dispute: {formatIndianRupeesFromPaise(item.disputedPaise)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
                        <div>
                          <span className="text-slate-500">System: </span>
                          <span
                            className={`font-semibold ${
                              isSuperseded
                                ? 'text-slate-600'
                                : isHoldStatus(item.systemRecommendation.status)
                                  ? 'text-[#DC2626]'
                                  : item.systemRecommendation.status === 'NEEDS_EVIDENCE'
                                    ? 'text-[#D97706]'
                                    : 'text-[#059669]'
                            }`}
                          >
                            {item.systemRecommendation.outcomeLabel}
                          </span>
                        </div>

                        <div>
                          <span className="text-slate-500">Asha: </span>
                          <span
                            className={`font-semibold ${
                              isSuperseded ? 'line-through text-slate-500' : 'text-[#111827]'
                            }`}
                          >
                            {item.humanDecision.actionLabel}
                          </span>
                          {isSuperseded && (
                            <span className="font-mono font-semibold text-[#B45309]">
                              {' '}
                              · Superseded
                            </span>
                          )}
                        </div>

                        {item.humanDecision.reason && (
                          <div className="text-[#92400E]">
                            Reason: “{item.humanDecision.reason}”
                          </div>
                        )}
                        {isSuperseded && item.supersededReason && (
                          <div className="text-[#B45309]">{item.supersededReason}</div>
                        )}
                      </div>

                      {item.savedInvestigation && (
                        <button
                          type="button"
                          onClick={() => onReopenCase(item)}
                          className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-xl hover:bg-indigo-100 transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          {isCurrent
                            ? 'Currently viewing'
                            : isSuperseded
                              ? 'Inspect historical snapshot'
                              : 'Reopen case'}
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Desktop Aligned Audit Table (>= md) */}
              <div className="hidden md:block border border-slate-200/90 rounded-2xl bg-white overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Invoice & Supplier</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">System Recommendation</th>
                      <th className="py-3 px-4">Human Decision (Asha)</th>
                      <th className="py-3 px-4 text-right">Case</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80">
                    {savedReviews.map((item) => {
                      const isSuperseded = Boolean(item.superseded);
                      const isCurrent =
                        !isSuperseded &&
                        activeInvestigation?.caseKey === item.caseKey &&
                        activeInvestigation?.evidenceFingerprint === item.evidenceFingerprint;
                      const showPartialDispute =
                        item.disputedPaise !== null &&
                        item.disputedPaise > 0 &&
                        item.invoiceTotalPaise !== null &&
                        item.disputedPaise < item.invoiceTotalPaise;

                      return (
                        <tr
                          key={item.reviewId}
                          className={
                            isSuperseded
                              ? 'bg-slate-50/50 text-slate-500'
                              : isCurrent
                                ? 'bg-[#EEF2FF]/50'
                                : 'hover:bg-slate-50/60'
                          }
                        >
                          <td className="py-3.5 px-4 align-top">
                            <div
                              className={`font-mono font-semibold ${
                                isSuperseded ? 'text-slate-600' : 'text-[#111827]'
                              }`}
                            >
                              {item.invoiceNumber}
                            </div>
                            <div className="text-xs text-slate-500">{item.supplierName}</div>
                          </td>
                          <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                            <div className={isSuperseded ? 'text-slate-600' : 'text-[#111827]'}>
                              {formatIndianRupeesFromPaise(item.invoiceTotalPaise)}
                            </div>
                            {showPartialDispute && (
                              <div className="text-xs text-[#DC2626] mt-0.5">
                                In dispute: {formatIndianRupeesFromPaise(item.disputedPaise)}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <div
                              className={`font-semibold ${
                                isSuperseded
                                  ? 'text-slate-600'
                                  : isHoldStatus(item.systemRecommendation.status)
                                    ? 'text-[#DC2626]'
                                    : item.systemRecommendation.status === 'NEEDS_EVIDENCE'
                                      ? 'text-[#D97706]'
                                      : 'text-[#059669]'
                              }`}
                            >
                              {item.systemRecommendation.outcomeLabel}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {item.systemRecommendation.headline}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              <span
                                className={`font-medium ${
                                  isSuperseded ? 'line-through text-slate-500' : 'text-[#111827]'
                                }`}
                              >
                                {item.humanDecision.actionLabel}
                              </span>
                              {isSuperseded && (
                                <span className="text-xs font-mono font-semibold text-[#B45309]">
                                  · Superseded
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {item.humanDecision.decidedBy} ·{' '}
                              {new Date(item.humanDecision.decidedAt).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                            {item.humanDecision.reason && (
                              <div className="text-xs text-[#92400E] mt-1">
                                Override reason: “{item.humanDecision.reason}”
                              </div>
                            )}
                            {isSuperseded && item.supersededReason && (
                              <div className="text-xs text-[#B45309] mt-1">
                                {item.supersededReason}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top text-right">
                            {item.savedInvestigation && (
                              <button
                                type="button"
                                onClick={() => onReopenCase(item)}
                                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-xl hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                {isCurrent
                                  ? 'Viewing'
                                  : isSuperseded
                                    ? 'Inspect snapshot'
                                    : 'Reopen case'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};
