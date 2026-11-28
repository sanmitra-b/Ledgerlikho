import type { BusinessApprovalDecisionRecord } from '../shared/businessTypes';
import type {
  EvidenceSnippet,
  InvestigationResult,
  RecommendationStatus,
} from '../shared/types';

export const PLAIN_LANGUAGE_ROLE_SUMMARY =
  "Gemini reads the invoice. LedgerLikho checks it against the company's books. Asha makes the decision.";

export const SAMPLE_ID_BY_INVOICE_NUMBER: Record<string, string> = {
  'MP-041': 'mp-041',
  'BST-209': 'bst-209',
  'DIC-312': 'dic-312',
  'NKP-108': 'nkp-108',
  'MP-043': 'mp-043',
  'MP-042': 'mp-042',
  'SKP-882': 'skp-882',
};

export function getSampleIdForInvoiceNumber(
  invoiceNumber: string | null | undefined
): string | null {
  if (!invoiceNumber) return null;
  return SAMPLE_ID_BY_INVOICE_NUMBER[invoiceNumber.trim().toUpperCase()] ?? null;
}

export function getSystemRecommendationLabel(
  status: RecommendationStatus,
  fallbackOutcomeLabel?: string
): string {
  switch (status) {
    case 'READY_FOR_PAYMENT_BATCH':
      return 'Ready for payment batch';
    case 'HOLD_UNVERIFIED_BANK_CHANGE':
      return 'Hold — bank change unverified';
    case 'HOLD_DUPLICATE_PAID':
      return 'Hold — delivery already paid';
    case 'HOLD_WAREHOUSE_REJECTED':
      return 'Hold — warehouse rejected goods';
    case 'HOLD_OVERBILLING':
      return 'Hold — cumulative overbilling';
    case 'HOLD_PRICE_MISMATCH':
      return 'Hold — price mismatch';
    case 'NEEDS_EVIDENCE':
      return fallbackOutcomeLabel || 'Needs evidence';
    default:
      return fallbackOutcomeLabel || 'Needs review';
  }
}

export function getReviewerDecisionSummary(
  decision: Pick<BusinessApprovalDecisionRecord, 'action' | 'decidedByName'>
): string {
  switch (decision.action) {
    case 'APPROVED_FOR_BATCH':
      return `Approved by ${decision.decidedByName}`;
    case 'APPROVED_HOLD':
      return `Hold approved by ${decision.decidedByName}`;
    case 'OVERRIDDEN':
      return `Overridden by ${decision.decidedByName}`;
    default:
      return `Recorded by ${decision.decidedByName}`;
  }
}

const SNIPPET_FIELD_LABELS: Record<string, string> = {
  deliveryReference: 'Delivery reference on PDF',
  beneficiaryBank: 'Bank details on PDF',
  invoiceTotal: 'Invoice total on PDF',
  poReference: 'Purchase order on PDF',
  invoiceNumber: 'Invoice number on PDF',
  supplier: 'Supplier on PDF',
};

export function getPromotedInvoiceExcerpt(
  investigation: InvestigationResult
): { field: string; fieldLabel: string; verbatimText: string } | null {
  const incomingNodeSnippets =
    investigation.evidenceChain.find((n) => n.nodeId === 'NODE-INCOMING-DOC')
      ?.verbatimSnippets ?? [];
  const snippets: EvidenceSnippet[] =
    investigation.extracted.evidenceSnippets &&
    investigation.extracted.evidenceSnippets.length > 0
      ? investigation.extracted.evidenceSnippets
      : incomingNodeSnippets;

  if (snippets.length === 0) return null;

  const preferredOrder =
    investigation.status === 'HOLD_UNVERIFIED_BANK_CHANGE'
      ? ['beneficiaryBank', 'deliveryReference', 'invoiceTotal', 'invoiceNumber']
      : investigation.status === 'HOLD_PRICE_MISMATCH'
        ? ['invoiceTotal', 'poReference', 'deliveryReference', 'invoiceNumber']
        : ['deliveryReference', 'poReference', 'invoiceTotal', 'invoiceNumber', 'supplier'];

  for (const fieldName of preferredOrder) {
    const match = snippets.find(
      (s) => s.field.toLowerCase() === fieldName.toLowerCase() && s.verbatimText.trim().length > 0
    );
    if (match) {
      return {
        field: match.field,
        fieldLabel: SNIPPET_FIELD_LABELS[match.field] ?? `Excerpt (${match.field})`,
        verbatimText: match.verbatimText.trim(),
      };
    }
  }

  const first = snippets.find((s) => s.verbatimText.trim().length > 0);
  if (!first) return null;
  return {
    field: first.field,
    fieldLabel: SNIPPET_FIELD_LABELS[first.field] ?? `Excerpt (${first.field})`,
    verbatimText: first.verbatimText.trim(),
  };
}

export function getDecisiveCompanyEvidenceSummary(investigation: InvestigationResult): string {
  const companyNodes = investigation.evidenceChain.filter(
    (n) => n.nodeId !== 'NODE-INCOMING-DOC'
  );
  if (companyNodes.length > 0) {
    return companyNodes.map((n) => n.shortLabel).join(' → ');
  }
  if (investigation.missingRecords.length > 0) {
    return investigation.missingRecords[0];
  }
  return investigation.evidenceChainSummary;
}
