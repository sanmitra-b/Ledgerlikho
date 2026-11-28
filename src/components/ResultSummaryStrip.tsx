import React from 'react';
import type { EvidenceSnippet, InvestigationResult } from '../shared/types';

export interface ResultSummaryStripProps {
  investigation: InvestigationResult;
  reviewerDecisionSummary: string;
  reviewerDecisionNote?: string | null;
}

export function selectPromotedVerbatimSnippet(
  investigation: InvestigationResult
): EvidenceSnippet | null {
  const fromIncomingNode = investigation.evidenceChain.find(
    (node) => node.nodeId === 'NODE-INCOMING-DOC'
  )?.verbatimSnippets;
  const snippets =
    (fromIncomingNode && fromIncomingNode.length > 0
      ? fromIncomingNode
      : investigation.extracted.evidenceSnippets) ?? [];

  if (snippets.length === 0) return null;

  const preferredFields =
    investigation.status === 'HOLD_UNVERIFIED_BANK_CHANGE'
      ? ['beneficiaryBank', 'beneficiaryAccountNumber', 'deliveryReference', 'invoiceTotal', 'invoiceNumber']
      : ['deliveryReference', 'invoiceTotal', 'poReference', 'invoiceNumber', 'beneficiaryBank'];

  for (const field of preferredFields) {
    const match = snippets.find(
      (s) => s.field.toLowerCase() === field.toLowerCase() && s.verbatimText.trim().length > 0
    );
    if (match) return match;
  }

  return snippets.find((s) => s.verbatimText.trim().length > 0) ?? null;
}

export const ResultSummaryStrip: React.FC<ResultSummaryStripProps> = ({
  investigation,
  reviewerDecisionSummary,
  reviewerDecisionNote,
}) => {
  const promotedSnippet = selectPromotedVerbatimSnippet(investigation);
  const deliveryRef = investigation.extracted.deliveryReference;

  return (
    <div className="pt-3.5 border-t border-slate-200/80 space-y-3">
      <div className="text-xs font-semibold text-slate-700">
        Gemini reads the invoice. LedgerLikho checks it against the company&apos;s books. Asha makes the decision.
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        {/* 1. Gemini: What came from the PDF */}
        <div className="p-3 rounded-xl bg-white/85 border border-slate-200/90 space-y-1">
          <div className="font-semibold text-[#4338CA]">1. Read from the PDF (Gemini)</div>
          {deliveryRef && (
            <div className="text-slate-700">
              Extracted delivery ref:{' '}
              <span className="font-mono font-semibold text-[#111827]">{deliveryRef}</span>
            </div>
          )}
          {promotedSnippet ? (
            <div className="font-mono text-[#111827] leading-relaxed">
              Verbatim excerpt ({promotedSnippet.field}):{' '}
              <span className="font-semibold">“{promotedSnippet.verbatimText}”</span>
            </div>
          ) : (
            <div className="text-slate-600">
              Invoice #{investigation.extracted.invoiceNumber ?? 'unreadable'} from{' '}
              {investigation.extracted.supplier ?? 'unidentified supplier'}
            </div>
          )}
        </div>

        {/* 2. LedgerLikho: Independent company books evidence */}
        <div className="p-3 rounded-xl bg-white/85 border border-slate-200/90 space-y-1">
          <div className="font-semibold text-[#111827]">
            2. Checked against company books (LedgerLikho)
          </div>
          <div className="font-mono text-[#111827] leading-relaxed break-words">
            {investigation.evidenceChainSummary}
          </div>
        </div>

        {/* 3. Asha / Reviewer: Human decision */}
        <div className="p-3 rounded-xl bg-white/85 border border-slate-200/90 space-y-1">
          <div className="font-semibold text-[#111827]">3. Human decision</div>
          <div className="font-semibold text-slate-800">{reviewerDecisionSummary}</div>
          {reviewerDecisionNote && (
            <div className="text-slate-600 leading-relaxed">{reviewerDecisionNote}</div>
          )}
        </div>
      </div>
    </div>
  );
};
