import assert from 'node:assert/strict';
import { SAMPLE_INVOICE_DESCRIPTORS, SYNTHETIC_COMPANY_BOOKS } from './ledgerData.ts';
import { reconcileExtractedInvoice } from './reconcileEngine.ts';
import { getSampleInvoicePdf } from './samplePdfGenerator.ts';
import type { CompanyBooksSnapshot, ExtractedInvoiceData } from '../src/shared/types.ts';

function cloneBooks(): CompanyBooksSnapshot {
  return JSON.parse(JSON.stringify(SYNTHETIC_COMPANY_BOOKS)) as CompanyBooksSnapshot;
}

function runReconcile(extracted: ExtractedInvoiceData, books = SYNTHETIC_COMPANY_BOOKS) {
  return reconcileExtractedInvoice({
    extracted,
    books,
    sourceFileName: 'test-upload.pdf',
    sourceMimeType: 'application/pdf',
    modelUsed: 'unit-test-fixture',
    geminiLatencyMs: 0,
    totalLatencyMs: 0,
  });
}

async function runAllTests() {
  let passed = 0;

  // 1. Case 1 — Same Delivery Already Paid (MP-041)
  {
    const res = runReconcile({
      supplier: 'Meera Paper Co.',
      invoiceNumber: 'MP-041',
      invoiceDate: '2026-11-24',
      poReference: 'PO-7001',
      deliveryReference: 'DC-118',
      item: 'Corrugated Kraft Shipping Cartons (3-Ply)',
      unitOfMeasure: 'Cartons',
      quantity: 100,
      unitPrice: 200,
      subtotal: 20_000,
      tax: 3_600,
      invoiceTotal: 23_600,
      currency: 'INR',
      beneficiaryBankName: 'Canara Bank',
      beneficiaryAccountNumber: '04202010098841',
      beneficiaryIfsc: 'CNRB0001420',
      evidenceSnippets: [
        { field: 'invoiceNumber', verbatimText: 'Invoice No: MP-041' },
        { field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-118' },
      ],
    });

    assert.equal(res.status, 'HOLD_DUPLICATE_PAID');
    assert.equal(res.headline, 'Hold ₹23,600. This delivery was already paid.');
    assert.equal(res.proposedHoldPaise, 2_360_000);
    assert.ok(res.punctuationMatchNote?.includes('MP/041'));
    assert.ok(res.evidenceChainSummary.includes('GRN-118'));
    assert.ok(res.evidenceChainSummary.includes('MP/041'));
    assert.ok(res.evidenceChainSummary.includes('ALLOC-731'));
    assert.ok(res.evidenceChainSummary.includes('UTR-731'));
    passed++;
    console.log('✓ Case 1 (MP-041): Duplicate paid delivery held with full GRN-118 -> MP/041 -> ALLOC-731 -> UTR-731 chain');
  }

  // 2. Case 2 — Genuine Invoice, Unverified Bank Change (BST-209) + Verified Change Mutation
  {
    const bstExtracted: ExtractedInvoiceData = {
      supplier: 'Bharat Strapping & Tapes',
      invoiceNumber: 'BST-209',
      invoiceDate: '2026-11-23',
      poReference: 'PO-7004',
      deliveryReference: 'DC-209',
      item: 'Heavy-Duty PET Packaging Strap Rolls',
      unitOfMeasure: 'Rolls',
      quantity: 205,
      unitPrice: 200,
      subtotal: 41_000,
      tax: 7_380,
      invoiceTotal: 48_380,
      currency: 'INR',
      beneficiaryBankName: 'Axis Bank',
      beneficiaryAccountNumber: '91802004556621',
      beneficiaryIfsc: 'UTIB0000194',
      evidenceSnippets: [
        { field: 'beneficiaryAccountNumber', verbatimText: 'Account No: 91802004556621' },
      ],
    };

    const baseRes = runReconcile(bstExtracted);
    assert.equal(baseRes.status, 'HOLD_UNVERIFIED_BANK_CHANGE');
    assert.equal(baseRes.headline, 'Hold ₹48,380. Supplier bank change needs verification.');
    assert.equal(baseRes.proposedHoldPaise, 4_838_000);
    assert.equal(baseRes.bankComparison?.invoiceAccountMasked, '•••• 6621');
    assert.equal(baseRes.bankComparison?.trustedAccountMasked, '•••• 8842');
    // Verify full raw account number is masked everywhere in client payload
    const serialized = JSON.stringify(baseRes);
    assert.equal(serialized.includes('91802004556621'), false, 'Full bank account number must be masked');
    passed++;
    console.log('✓ Case 2 Baseline (BST-209): Unverified bank change held (•••• 6621 vs •••• 8842) with full masking');

    // Mutation: add independently verified bank-change record for 6621
    const booksWithVerifiedChange = cloneBooks();
    booksWithVerifiedChange.verifiedBankChanges.push({
      recordId: 'REC-VBC-209',
      recordType: 'VERIFIED_BANK_CHANGE',
      supplierId: 'SUP-BHARAT-02',
      supplierName: 'Bharat Strapping & Tapes',
      previousAccountLast4: '8842',
      newApprovedAccountLast4: '6621',
      newApprovedAccountMasked: '•••• 6621',
      newBankName: 'Axis Bank',
      newIfsc: 'UTIB0000194',
      verifiedDate: '2026-11-24',
      verifiedBy: 'Asha Rao & Rajesh Nair',
      verificationMethod: 'Outbound callback to supplier master phone +91-80-2839-4410 + cancelled cheque',
    });

    const clearedRes = runReconcile(bstExtracted, booksWithVerifiedChange);
    assert.equal(clearedRes.status, 'READY_FOR_PAYMENT_BATCH');
    assert.equal(clearedRes.headline, 'Ready for Asha’s approval — ₹48,380.');
    assert.equal(clearedRes.proposedHoldPaise, 0);
    passed++;
    console.log('✓ Case 2 Mutation (BST-209 + verified change): Hold cleared -> Ready for Asha’s approval — ₹48,380.');
  }

  // 3. Case 3 — Supplier Billed for Goods Warehouse Rejected (DIC-312) + Missing Warehouse Record Mutation
  {
    const dicExtracted: ExtractedInvoiceData = {
      supplier: 'Deccan Inks & Coatings',
      invoiceNumber: 'DIC-312',
      invoiceDate: '2026-11-21',
      poReference: 'PO-7008',
      deliveryReference: 'DC-312',
      item: 'Water-Based Flexo Printing Ink (5kg Drums)',
      unitOfMeasure: 'Units',
      quantity: 150,
      unitPrice: 200,
      subtotal: 30_000,
      tax: 5_400,
      invoiceTotal: 35_400,
      currency: 'INR',
      beneficiaryBankName: 'State Bank of India',
      beneficiaryAccountNumber: '309918223310',
      beneficiaryIfsc: 'SBIN0004182',
      evidenceSnippets: [{ field: 'invoiceNumber', verbatimText: 'Invoice No: DIC-312' }],
    };

    const baseRes = runReconcile(dicExtracted);
    assert.equal(baseRes.status, 'HOLD_WAREHOUSE_REJECTED');
    assert.equal(baseRes.headline, 'Hold ₹35,400. The warehouse rejected all 150 units.');
    assert.equal(baseRes.inspectionSummary?.deliveredUnits, 150);
    assert.equal(baseRes.inspectionSummary?.rejectedUnits, 150);
    assert.equal(baseRes.inspectionSummary?.acceptedUnits, 0);
    assert.equal(baseRes.inspectionSummary?.gstRegisterRecordId, 'REC-GST-312');
    passed++;
    console.log('✓ Case 3 Baseline (DIC-312): Held ₹35,400 with 150 delivered / 150 rejected / 0 accepted & GST distinction');

    // Mutation: remove warehouse inspection record GRN-312 while keeping DC-312 and REC-GST-312
    const booksWithoutGrn312 = cloneBooks();
    booksWithoutGrn312.warehouseReceipts = booksWithoutGrn312.warehouseReceipts.filter(
      (r) => r.grnNumber !== 'GRN-312'
    );
    const missingGrnRes = runReconcile(dicExtracted, booksWithoutGrn312);
    assert.equal(missingGrnRes.status, 'NEEDS_EVIDENCE');
    assert.equal(
      missingGrnRes.outcomeLabel,
      'Needs evidence — warehouse acceptance record missing'
    );
    assert.equal(
      missingGrnRes.headline.includes('rejected'),
      false,
      'Missing warehouse record must not claim goods were rejected'
    );
    assert.equal(
      /fraudulent|scam|fake supplier/i.test(missingGrnRes.plainEnglishExplanation),
      false,
      'Missing record must not accuse supplier of fraud'
    );
    passed++;
    console.log('✓ Case 3 Mutation (DIC-312 without GRN-312): Becomes Needs evidence — warehouse acceptance record missing');
  }

  // 4. Case 4 — Partial Shipments Create Cumulative Overbilling (NKP-108) + Valid Receipt & Deduplication Mutations
  {
    const nkpExtracted: ExtractedInvoiceData = {
      supplier: 'Nandi Kraft & Partitions',
      invoiceNumber: 'NKP-108',
      invoiceDate: '2026-11-24',
      poReference: 'PO-7012',
      deliveryReference: 'DC-401, DC-405',
      item: 'Die-Cut Corrugated Box Partitions',
      unitOfMeasure: 'Cartons',
      quantity: 40,
      unitPrice: 200,
      subtotal: 8_000,
      tax: 1_440,
      invoiceTotal: 9_440,
      currency: 'INR',
      beneficiaryBankName: 'ICICI Bank',
      beneficiaryAccountNumber: '029705005504',
      beneficiaryIfsc: 'ICIC0000297',
      evidenceSnippets: [{ field: 'invoiceNumber', verbatimText: 'Invoice No: NKP-108' }],
    };

    const baseRes = runReconcile(nkpExtracted);
    assert.equal(baseRes.status, 'HOLD_OVERBILLING');
    assert.equal(baseRes.proposedHoldPaise, 944_000); // ₹9,440 full invoice held
    assert.equal(baseRes.disputedPaise, 472_000); // ₹4,720 disputed portion
    assert.equal(
      baseRes.cumulativeBreakdown?.formulaLine1,
      '80 accepted − 60 already billed = 20 available'
    );
    assert.equal(
      baseRes.cumulativeBreakdown?.formulaLine2,
      '40 billed now − 20 available = 20 unsupported'
    );
    passed++;
    console.log('✓ Case 4 Baseline (NKP-108): Held ₹9,440 with ₹4,720 in dispute (80 accepted − 60 billed = 20 available vs 40 billed)');

    // Mutation A: adding a receipt for a DIFFERENT item on PO-7012 must NOT make the 40 partitions supportable
    const booksWrongItem = cloneBooks();
    booksWrongItem.warehouseReceipts.push({
      recordId: 'REC-GRN-409-WRONG',
      recordType: 'WAREHOUSE_RECEIPT',
      grnNumber: 'GRN-409',
      receiptDate: '2026-11-24',
      poReference: 'PO-7012',
      deliverySlipReference: 'DC-409',
      supplierId: 'SUP-NANDI-04',
      supplierName: 'Nandi Kraft & Partitions',
      itemDescription: 'Stretch Film Pallet Wrap Rolls',
      unitLabel: 'rolls',
      deliveredQuantityCartons: 20,
      acceptedQuantityCartons: 20,
      rejectedQuantityCartons: 0,
      inspectionStatus: 'ACCEPTED',
      inspectedBy: 'Ramesh Gowda',
      warehouseLocation: 'Peenya Shed B',
    });
    const wrongItemRes = runReconcile(nkpExtracted, booksWrongItem);
    assert.equal(wrongItemRes.status, 'HOLD_OVERBILLING');
    passed++;
    console.log('✓ Case 4 Item Guard: Receipt with mismatched item does not support billed partitions');

    // Mutation B: Duplicate receipt & allocation guard (prevent double-counting GRN-401)
    const booksDuplicatedGrn = cloneBooks();
    booksDuplicatedGrn.warehouseReceipts.push({ ...booksDuplicatedGrn.warehouseReceipts[4] }); // duplicate GRN-401
    booksDuplicatedGrn.priorInvoices[1].receiptAllocations.push({
      grnNumber: 'GRN-401',
      allocatedUnits: 50,
    });
    const dedupRes = runReconcile(nkpExtracted, booksDuplicatedGrn);
    assert.equal(dedupRes.cumulativeBreakdown?.acceptedUnitsTotal, 80);
    assert.equal(dedupRes.cumulativeBreakdown?.alreadyBilledUnits, 60);
    assert.equal(dedupRes.status, 'HOLD_OVERBILLING');
    passed++;
    console.log('✓ Case 4 Deduplication Guard: Receipt quantities and prior allocations are never double-counted');

    // Mutation C: adding a valid receipt GRN-409 for the remaining 20 cartons (matching supplier, PO, and item) makes all 40 supportable
    const booksWithGrn409 = cloneBooks();
    booksWithGrn409.warehouseReceipts.push({
      recordId: 'REC-GRN-409',
      recordType: 'WAREHOUSE_RECEIPT',
      grnNumber: 'GRN-409',
      receiptDate: '2026-11-24',
      poReference: 'PO-7012',
      deliverySlipReference: 'DC-409',
      supplierId: 'SUP-NANDI-04',
      supplierName: 'Nandi Kraft & Partitions',
      itemDescription: 'Die-Cut Corrugated Box Partitions',
      unitLabel: 'cartons',
      deliveredQuantityCartons: 20,
      acceptedQuantityCartons: 20,
      rejectedQuantityCartons: 0,
      inspectionStatus: 'ACCEPTED',
      inspectedBy: 'Ramesh Gowda',
      warehouseLocation: 'Peenya Shed B',
    });
    const supportedRes = runReconcile(nkpExtracted, booksWithGrn409);
    assert.equal(supportedRes.status, 'READY_FOR_PAYMENT_BATCH');
    assert.equal(supportedRes.headline, 'Ready for Asha’s approval — ₹9,440.');
    passed++;
    console.log('✓ Case 4 Mutation (NKP-108 + valid GRN-409): All 40 cartons supported -> Ready for Asha’s approval — ₹9,440.');
  }

  // 5. Case 5 — Same Supplier & Amount, Genuine Second Delivery (MP-043) + Session GRN-126 Toggle
  {
    const mp043Extracted: ExtractedInvoiceData = {
      supplier: 'Meera Paper Co.',
      invoiceNumber: 'MP-043',
      invoiceDate: '2026-11-25',
      poReference: 'PO-7001',
      deliveryReference: 'DC-126',
      item: 'Corrugated Kraft Shipping Cartons (3-Ply)',
      unitOfMeasure: 'Cartons',
      quantity: 100,
      unitPrice: 200,
      subtotal: 20_000,
      tax: 3_600,
      invoiceTotal: 23_600,
      currency: 'INR',
      beneficiaryBankName: 'Canara Bank',
      beneficiaryAccountNumber: '•••• 8841',
      beneficiaryIfsc: 'CNRB0001420',
      evidenceSnippets: [{ field: 'deliveryReference', verbatimText: 'Delivery Slip Ref: DC-126' }],
    };

    const baseRes = runReconcile(mp043Extracted);
    assert.equal(baseRes.status, 'READY_FOR_PAYMENT_BATCH');
    assert.equal(baseRes.headline, 'Ready for Asha’s approval — ₹23,600.');
    assert.equal(baseRes.priorDeliveryContext?.priorInvoiceNumber, 'MP/041');
    assert.equal(baseRes.priorDeliveryContext?.priorGrnNumber, 'GRN-118');
    assert.equal(baseRes.priorDeliveryContext?.currentGrnNumber, 'GRN-126');
    assert.equal(baseRes.supportsGrn126SessionToggle, true);
    passed++;
    console.log('✓ Case 5 Baseline (MP-043): Genuine second delivery on GRN-126 -> Ready for Asha’s approval — ₹23,600.');

    // Mutation: remove GRN-126 -> Needs evidence with distinct evidenceFingerprint
    const booksWithoutGrn126 = cloneBooks();
    booksWithoutGrn126.warehouseReceipts = booksWithoutGrn126.warehouseReceipts.filter(
      (r) => r.grnNumber !== 'GRN-126'
    );
    const removedRes = runReconcile(mp043Extracted, booksWithoutGrn126);
    assert.equal(removedRes.status, 'NEEDS_EVIDENCE');
    assert.equal(
      removedRes.outcomeLabel,
      'Needs evidence — warehouse acceptance record missing'
    );
    assert.notEqual(removedRes.evidenceFingerprint, baseRes.evidenceFingerprint);

    // Restore GRN-126 -> Ready restored with original fingerprint
    const restoredRes = runReconcile(mp043Extracted);
    assert.equal(restoredRes.status, 'READY_FOR_PAYMENT_BATCH');
    assert.equal(restoredRes.evidenceFingerprint, baseRes.evidenceFingerprint);
    passed++;
    console.log('✓ Case 5 Mutation (MP-043 remove/restore GRN-126): Flips to Needs evidence and restores Ready cleanly');
  }

  // 6. Precedence Rule Check: Proven Hold Overrides Missing Unrelated Evidence
  {
    const holdPlusMissingRes = runReconcile({
      supplier: 'Bharat Strapping & Tapes',
      invoiceNumber: 'BST-210',
      invoiceDate: '2026-11-25',
      poReference: 'PO-7004',
      deliveryReference: 'DC-MISSING-999', // Missing warehouse receipt
      item: 'Heavy-Duty PET Packaging Strap Rolls',
      unitOfMeasure: 'Rolls',
      quantity: 205,
      unitPrice: 200,
      subtotal: 41_000,
      tax: 7_380,
      invoiceTotal: 48_380,
      currency: 'INR',
      beneficiaryBankName: 'Axis Bank',
      beneficiaryAccountNumber: '91802004556621', // Proven unverified bank change!
      beneficiaryIfsc: 'UTIB0000194',
      evidenceSnippets: [],
    });

    assert.equal(
      holdPlusMissingRes.status,
      'HOLD_UNVERIFIED_BANK_CHANGE',
      'A proven hold reason must take precedence over missing unrelated evidence'
    );
    passed++;
    console.log('✓ Precedence Rule: Proven hold reason takes precedence over missing unrelated evidence');
  }

  // 7. Verify Neutral Sample Descriptors & Binary %PDF- Generation Across All 7 Invoices
  {
    assert.equal(SAMPLE_INVOICE_DESCRIPTORS.length, 7);
    for (const desc of SAMPLE_INVOICE_DESCRIPTORS) {
      assert.equal(
        /duplicate|fraud|reject|overbill|unverified|genuine/i.test(desc.fileName),
        false,
        `Sample filename ${desc.fileName} must remain neutral`
      );
      const pdf = await getSampleInvoicePdf(desc.sampleId);
      assert.ok(pdf, `PDF missing for ${desc.sampleId}`);
      const magic = Buffer.from(pdf!.bytes.subarray(0, 5)).toString('ascii');
      assert.equal(magic, '%PDF-');
    }
    passed++;
    console.log('✓ Sample PDF Kit: All 7 A4 PDFs generated with valid %PDF- headers and neutral filenames');
  }

  console.log(`\nALL ${passed} RECONCILIATION & MUTATION TEST SUITES PASSED.`);
}

runAllTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
