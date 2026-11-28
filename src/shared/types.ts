export interface SupplierRecord {
  recordId: string;
  recordType: 'SUPPLIER';
  supplierName: string;
  legalName: string;
  gstin: string;
  city: string;
  paymentTerms: string;
  approvedBankName: string;
  approvedAccountLast4: string;
  approvedAccountMasked: string;
  approvedIfsc: string;
  verifiedContactName: string;
  verifiedContactPhone: string;
  verifiedContactEmail: string;
}

export interface VerifiedBankChangeRecord {
  recordId: string;
  recordType: 'VERIFIED_BANK_CHANGE';
  supplierId: string;
  supplierName: string;
  previousAccountLast4: string;
  newApprovedAccountLast4: string;
  newApprovedAccountMasked: string;
  newBankName: string;
  newIfsc: string;
  verifiedDate: string;
  verifiedBy: string;
  verificationMethod: string;
}

export interface PurchaseOrderRecord {
  recordId: string;
  recordType: 'PURCHASE_ORDER';
  poNumber: string;
  poDate: string;
  supplierId: string;
  supplierName: string;
  buyerName: string;
  itemDescription: string;
  unitLabel: string;
  orderedQuantityCartons: number;
  unitRatePaise: number;
  subtotalBeforeTaxPaise: number;
  gstRatePercent: number;
  status: 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'OPEN' | 'CLOSED';
}

export interface DeliverySlipRecord {
  recordId: string;
  recordType: 'DELIVERY_SLIP';
  deliverySlipNumber: string;
  deliveryDate: string;
  supplierId: string;
  supplierName: string;
  poReference: string;
  itemDescription: string;
  unitLabel: string;
  deliveredQuantityCartons: number;
  vehicleNumber: string;
}

export interface WarehouseReceiptRecord {
  recordId: string;
  recordType: 'WAREHOUSE_RECEIPT';
  grnNumber: string;
  receiptDate: string;
  poReference: string;
  deliverySlipReference: string;
  supplierId: string;
  supplierName: string;
  itemDescription: string;
  unitLabel: string;
  deliveredQuantityCartons: number;
  acceptedQuantityCartons: number;
  rejectedQuantityCartons: number;
  inspectionStatus: 'ACCEPTED' | 'REJECTED_ALL' | 'PARTIAL_ACCEPTANCE';
  inspectionNote?: string;
  inspectedBy: string;
  warehouseLocation: string;
}

export interface GstPurchaseRegisterRecord {
  recordId: string;
  recordType: 'GST_PURCHASE_REGISTER';
  invoiceNumber: string;
  invoiceDate: string;
  supplierId: string;
  supplierName: string;
  supplierGstin: string;
  filingPeriod: string;
  taxableValuePaise: number;
  gstPaise: number;
  totalPaise: number;
  registerStatus: 'REPORTED_IN_GSTR2B';
}

export interface ReceiptUnitAllocation {
  grnNumber: string;
  allocatedUnits: number;
}

export interface PriorInvoiceRecord {
  recordId: string;
  recordType: 'PRIOR_INVOICE';
  invoiceNumber: string;
  invoiceDate: string;
  postingDate: string;
  supplierId: string;
  supplierName: string;
  poReference: string;
  deliverySlipReference: string;
  allocatedGrnNumber: string;
  allocatedQuantityCartons: number;
  receiptAllocations: ReceiptUnitAllocation[];
  itemDescription: string;
  unitRatePaise: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  currency: 'INR';
  ledgerStatus: 'POSTED_AND_SETTLED' | 'POSTED_UNPAID';
}

export interface PaymentAllocationRecord {
  recordId: string;
  recordType: 'PAYMENT_ALLOCATION';
  allocationDate: string;
  invoiceRecordId: string;
  invoiceNumber: string;
  bankTransferRecordId: string;
  utrReference: string;
  supplierId: string;
  supplierName: string;
  allocatedPaise: number;
  allocationNote: string;
}

export interface BankSettlementRecord {
  recordId: string;
  recordType: 'BANK_SETTLEMENT';
  utrNumber: string;
  settlementDate: string;
  paymentRail: 'NEFT' | 'RTGS';
  beneficiarySupplierId: string;
  beneficiaryName: string;
  beneficiaryAccountMasked: string;
  settledPaise: number;
  currency: 'INR';
  settlementStatus: 'SETTLED';
  bankStatementNarration: string;
}

export interface CompanyBooksSnapshot {
  companyName: string;
  companyLocation: string;
  reviewerName: string;
  reviewerRole: string;
  nextPaymentBatchLabel: string;
  suppliers: SupplierRecord[];
  verifiedBankChanges: VerifiedBankChangeRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  deliverySlips: DeliverySlipRecord[];
  warehouseReceipts: WarehouseReceiptRecord[];
  gstPurchaseRegister: GstPurchaseRegisterRecord[];
  priorInvoices: PriorInvoiceRecord[];
  paymentAllocations: PaymentAllocationRecord[];
  bankSettlements: BankSettlementRecord[];
}

export interface EvidenceSnippet {
  field: string;
  verbatimText: string;
}

export interface ExtractedInvoiceData {
  supplier: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  poReference: string | null;
  deliveryReference: string | null;
  item: string | null;
  unitOfMeasure: string | null;
  quantity: number | null;
  unitPrice: number | null;
  subtotal: number | null;
  tax: number | null;
  invoiceTotal: number | null;
  currency: string | null;
  beneficiaryBankName: string | null;
  beneficiaryAccountNumber: string | null;
  beneficiaryIfsc: string | null;
  evidenceSnippets: EvidenceSnippet[];
}

export type RecommendationStatus =
  | 'HOLD_DUPLICATE_PAID'
  | 'HOLD_UNVERIFIED_BANK_CHANGE'
  | 'HOLD_WAREHOUSE_REJECTED'
  | 'HOLD_OVERBILLING'
  | 'HOLD_PRICE_MISMATCH'
  | 'NEEDS_EVIDENCE'
  | 'READY_FOR_PAYMENT_BATCH';

export interface DeterministicCheckResult {
  checkId: string;
  title: string;
  passed: boolean;
  severity: 'PASS' | 'ALERT' | 'MISSING';
  summary: string;
  detail: string;
}

export interface EvidenceChainNode {
  nodeId: string;
  stepNumber: number;
  shortLabel: string;
  recordId: string;
  recordTypeLabel: string;
  documentNumber: string;
  summaryLine: string;
  connectingFieldKey: string | null;
  connectingFieldLabel: string | null;
  connectingFieldValue: string | null;
  connectsToLabel: string | null;
  fields: Array<{
    key: string;
    label: string;
    value: string;
    isConnectingField?: boolean;
    isAlertField?: boolean;
  }>;
  verbatimSnippets?: EvidenceSnippet[];
}

export interface BankComparisonDetail {
  invoiceAccountMasked: string;
  invoiceBankName: string | null;
  invoiceIfsc: string | null;
  trustedAccountMasked: string;
  trustedBankName: string;
  trustedIfsc: string;
  verifiedChangeFound: boolean;
  verifiedChangeRecordId: string | null;
  supplierContactName: string;
  supplierContactPhone: string;
  supplierContactEmail: string;
  nextStepGuidance: string;
}

export interface WarehouseInspectionSummary {
  grnNumber: string;
  deliverySlipNumber: string;
  deliveredUnits: number;
  rejectedUnits: number;
  acceptedUnits: number;
  unitLabel: string;
  inspectionNote: string | null;
  gstRegisterRecordId: string | null;
  gstRegisterNote: string | null;
}

export interface CumulativeQuantityBreakdown {
  poNumber: string;
  unitLabel: string;
  orderedUnits: number;
  acceptedUnitsTotal: number;
  alreadyBilledUnits: number;
  availableUnits: number;
  billedNowUnits: number;
  unsupportedUnits: number;
  invoiceTotalPaise: number;
  supportedPaise: number;
  disputedPaise: number;
  formulaLine1: string;
  formulaLine2: string;
  receiptSources: Array<{ grnNumber: string; acceptedUnits: number }>;
  priorInvoiceSources: Array<{ invoiceNumber: string; allocatedUnits: number }>;
}

export interface PriorInvoiceComparisonNote {
  priorInvoiceNumber: string;
  priorGrnNumber: string;
  priorSettledUtr: string | null;
  currentInvoiceNumber: string;
  currentGrnNumber: string;
  explanation: string;
}

export interface SessionMutationsState {
  verifiedBankChange6621Added: boolean;
  grn312Removed: boolean;
  grn409Added: boolean;
  grn126Removed: boolean;
}

export type SessionMutationKey = keyof SessionMutationsState;

export interface InvestigationResult {
  caseKey: string;
  evidenceFingerprint: string;
  investigatedAt: string;
  sourceFileName: string;
  sourceMimeType: string;
  modelUsed: string;
  geminiLatencyMs: number;
  totalLatencyMs: number;
  status: RecommendationStatus;
  headline: string;
  outcomeLabel: string;
  oneSentenceReason: string;
  questionAnswered: string;
  proposedHoldPaise: number;
  disputedPaise: number | null;
  invoiceTotalPaise: number | null;
  plainEnglishExplanation: string;
  punctuationMatchNote: string | null;
  missingRecords: string[];
  bankComparison?: BankComparisonDetail;
  inspectionSummary?: WarehouseInspectionSummary;
  cumulativeBreakdown?: CumulativeQuantityBreakdown;
  priorDeliveryContext?: PriorInvoiceComparisonNote;
  supportsGrn126SessionToggle?: boolean;
  applicableSessionMutation?: SessionMutationKey;
  extracted: ExtractedInvoiceData;
  checks: DeterministicCheckResult[];
  evidenceChainSummary: string;
  evidenceChain: EvidenceChainNode[];
}

export interface SampleInvoiceDescriptor {
  sampleId: string;
  documentNumber: string;
  fileName: string;
  supplierName: string;
  amountPaise: number;
  group: 'FRIDAY_BATCH_QUEUE' | 'ADDITIONAL_EDGE_TESTS';
  pdfEndpoint: string;
}

export type HumanDecisionAction =
  | 'APPROVED_HOLD'
  | 'APPROVED_FOR_BATCH'
  | 'OVERRIDDEN';

export interface SavedCaseReview {
  reviewId: string;
  caseKey: string;
  evidenceFingerprint: string;
  sourceFileName: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceTotalPaise: number | null;
  proposedHoldPaise: number;
  disputedPaise: number | null;
  superseded?: boolean;
  supersededAt?: string;
  supersededReason?: string;
  systemRecommendation: {
    status: RecommendationStatus;
    outcomeLabel: string;
    headline: string;
    recordedAt: string;
  };
  humanDecision: {
    action: HumanDecisionAction;
    actionLabel: string;
    reason: string | null;
    decidedBy: string;
    decidedAt: string;
  };
  savedInvestigation?: InvestigationResult;
}
