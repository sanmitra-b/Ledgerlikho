import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

interface InvoicePdfTemplate {
  fileName: string;
  supplierHeader: string;
  supplierAddress: string;
  supplierGstin: string;
  buyerName: string;
  buyerAddress: string;
  buyerGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  poReference: string;
  deliveryReference: string;
  itemDescription: string;
  hsnCode: string;
  quantityText: string;
  unitRateText: string;
  subtotalText: string;
  cgstText: string;
  sgstText: string;
  totalTaxText: string;
  invoiceTotalText: string;
  amountInWords: string;
  currency: string;
  beneficiaryBankName: string;
  beneficiaryAccountNo: string;
  beneficiaryIfsc: string;
  footerNote: string;
}

const SAMPLE_TEMPLATES: Record<string, InvoicePdfTemplate> = {
  'mp-041': {
    fileName: 'Invoice-MP-041.pdf',
    supplierHeader: 'MEERA PAPER CO.',
    supplierAddress: 'Plot 14, Mysuru Road Industrial Estate, Bengaluru - 560026, Karnataka',
    supplierGstin: '29AABCM4821K1Z5',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'MP-041',
    invoiceDate: '2026-11-24',
    poReference: 'PO-7001',
    deliveryReference: 'DC-118',
    itemDescription: 'Corrugated Kraft Shipping Cartons (3-Ply)',
    hsnCode: '48191010',
    quantityText: '100 Cartons',
    unitRateText: 'INR 200.00',
    subtotalText: 'INR 20,000.00',
    cgstText: 'INR 1,800.00 (9%)',
    sgstText: 'INR 1,800.00 (9%)',
    totalTaxText: 'INR 3,600.00',
    invoiceTotalText: 'INR 23,600.00',
    amountInWords: 'Indian Rupees Twenty-Three Thousand Six Hundred Only',
    currency: 'INR',
    beneficiaryBankName: 'Canara Bank',
    beneficiaryAccountNo: '04122010008841',
    beneficiaryIfsc: 'CNRB0001420',
    footerNote:
      'Submitted for Friday NEFT batch against Delivery Challan DC-118 and PO-7001.',
  },
  'bst-209': {
    fileName: 'Invoice-BST-209.pdf',
    supplierHeader: 'BHARAT STRAPPING & TAPES PVT. LTD.',
    supplierAddress: '42 Yeshwanthpur Industrial Suburb, Bengaluru - 560022, Karnataka',
    supplierGstin: '29AADCB6190L1Z1',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'BST-209',
    invoiceDate: '2026-11-24',
    poReference: 'PO-7004',
    deliveryReference: 'DC-209',
    itemDescription: 'Heavy-Duty PET Packaging Strap Rolls',
    hsnCode: '39206290',
    quantityText: '205 Rolls',
    unitRateText: 'INR 200.00',
    subtotalText: 'INR 41,000.00',
    cgstText: 'INR 3,690.00 (9%)',
    sgstText: 'INR 3,690.00 (9%)',
    totalTaxText: 'INR 7,380.00',
    invoiceTotalText: 'INR 48,380.00',
    amountInWords: 'Indian Rupees Forty-Eight Thousand Three Hundred Eighty Only',
    currency: 'INR',
    beneficiaryBankName: 'Axis Bank',
    beneficiaryAccountNo: '92402004916621',
    beneficiaryIfsc: 'UTIB0000194',
    footerNote:
      'Notice: Please remit settlement to our new Axis Bank current account ending 6621 listed above.',
  },
  'dic-312': {
    fileName: 'Invoice-DIC-312.pdf',
    supplierHeader: 'DECCAN INKS & COATINGS LLP',
    supplierAddress: '19 Jigani Industrial Area Phase II, Bengaluru - 560105, Karnataka',
    supplierGstin: '29AABCD9012F1Z4',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'DIC-312',
    invoiceDate: '2026-11-21',
    poReference: 'PO-7008',
    deliveryReference: 'DC-312',
    itemDescription: 'Water-Based Flexo Printing Ink (5kg Drums)',
    hsnCode: '32151990',
    quantityText: '150 Units',
    unitRateText: 'INR 200.00',
    subtotalText: 'INR 30,000.00',
    cgstText: 'INR 2,700.00 (9%)',
    sgstText: 'INR 2,700.00 (9%)',
    totalTaxText: 'INR 5,400.00',
    invoiceTotalText: 'INR 35,400.00',
    amountInWords: 'Indian Rupees Thirty-Five Thousand Four Hundred Only',
    currency: 'INR',
    beneficiaryBankName: 'State Bank of India',
    beneficiaryAccountNo: '30981140003310',
    beneficiaryIfsc: 'SBIN0004182',
    footerNote:
      'Billed per dispatch slip DC-312 against Purchase Order PO-7008.',
  },
  'nkp-108': {
    fileName: 'Invoice-NKP-108.pdf',
    supplierHeader: 'NANDI KRAFT & PARTITIONS PVT. LTD.',
    supplierAddress: 'Plot 7, Dabaspet Industrial Area, Nelamangala, Bengaluru Rural - 562111',
    supplierGstin: '29AAACN5531R1Z9',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'NKP-108',
    invoiceDate: '2026-11-25',
    poReference: 'PO-7012',
    deliveryReference: 'DC-401, DC-405',
    itemDescription: 'Die-Cut Corrugated Box Partitions',
    hsnCode: '48191090',
    quantityText: '40 Cartons',
    unitRateText: 'INR 200.00',
    subtotalText: 'INR 8,000.00',
    cgstText: 'INR 720.00 (9%)',
    sgstText: 'INR 720.00 (9%)',
    totalTaxText: 'INR 1,440.00',
    invoiceTotalText: 'INR 9,440.00',
    amountInWords: 'Indian Rupees Nine Thousand Four Hundred Forty Only',
    currency: 'INR',
    beneficiaryBankName: 'ICICI Bank',
    beneficiaryAccountNo: '02970500415504',
    beneficiaryIfsc: 'ICIC0000297',
    footerNote:
      'Progressive instalment invoice against Purchase Order PO-7012 shipments (DC-401, DC-405).',
  },
  'mp-043': {
    fileName: 'Invoice-MP-043.pdf',
    supplierHeader: 'MEERA PAPER CO.',
    supplierAddress: 'Plot 14, Mysuru Road Industrial Estate, Bengaluru - 560026, Karnataka',
    supplierGstin: '29AABCM4821K1Z5',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'MP-043',
    invoiceDate: '2026-11-25',
    poReference: 'PO-7001',
    deliveryReference: 'DC-126',
    itemDescription: 'Corrugated Kraft Shipping Cartons (3-Ply)',
    hsnCode: '48191010',
    quantityText: '100 Cartons',
    unitRateText: 'INR 200.00',
    subtotalText: 'INR 20,000.00',
    cgstText: 'INR 1,800.00 (9%)',
    sgstText: 'INR 1,800.00 (9%)',
    totalTaxText: 'INR 3,600.00',
    invoiceTotalText: 'INR 23,600.00',
    amountInWords: 'Indian Rupees Twenty-Three Thousand Six Hundred Only',
    currency: 'INR',
    beneficiaryBankName: 'Canara Bank',
    beneficiaryAccountNo: '04122010008841',
    beneficiaryIfsc: 'CNRB0001420',
    footerNote:
      'Second lot of 100 cartons delivered under Delivery Challan DC-126 against PO-7001.',
  },
  'mp-042': {
    fileName: 'Invoice-MP-042.pdf',
    supplierHeader: 'MEERA PAPER CO.',
    supplierAddress: 'Plot 14, Mysuru Road Industrial Estate, Bengaluru - 560026, Karnataka',
    supplierGstin: '29AABCM4821K1Z5',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'MP-042',
    invoiceDate: '2026-11-26',
    poReference: 'PO-7001',
    deliveryReference: 'DC-119',
    itemDescription: 'Corrugated Kraft Shipping Cartons (3-Ply)',
    hsnCode: '48191010',
    quantityText: '100 Cartons',
    unitRateText: 'INR 200.00',
    subtotalText: 'INR 20,000.00',
    cgstText: 'INR 1,800.00 (9%)',
    sgstText: 'INR 1,800.00 (9%)',
    totalTaxText: 'INR 3,600.00',
    invoiceTotalText: 'INR 23,600.00',
    amountInWords: 'Indian Rupees Twenty-Three Thousand Six Hundred Only',
    currency: 'INR',
    beneficiaryBankName: 'Canara Bank',
    beneficiaryAccountNo: '04122010008841',
    beneficiaryIfsc: 'CNRB0001420',
    footerNote: 'Billing against PO-7001 under Delivery Slip DC-119.',
  },
  'skp-882': {
    fileName: 'Invoice-SKP-882.pdf',
    supplierHeader: 'SRI KRISHNA ADHESIVES',
    supplierAddress: '88 Bommasandra Industrial Layout, Hosur Road, Bengaluru - 560099',
    supplierGstin: '29AAJCS7720P1Z8',
    buyerName: 'Kaveri Cartons & Packaging Pvt. Ltd.',
    buyerAddress: 'Shed B-03, Peenya Industrial Area, Bengaluru - 560058, Karnataka',
    buyerGstin: '29AADCK9104M1Z2',
    invoiceNumber: 'SKP-882',
    invoiceDate: '2026-11-25',
    poReference: 'PO-7099',
    deliveryReference: 'DC-402',
    itemDescription: 'Corrugation Starch Gum Powder (25kg Industrial Bags)',
    hsnCode: '35051090',
    quantityText: '50 Bags',
    unitRateText: 'INR 240.00',
    subtotalText: 'INR 12,000.00',
    cgstText: 'INR 1,080.00 (9%)',
    sgstText: 'INR 1,080.00 (9%)',
    totalTaxText: 'INR 2,160.00',
    invoiceTotalText: 'INR 14,160.00',
    amountInWords: 'Indian Rupees Fourteen Thousand One Hundred Sixty Only',
    currency: 'INR',
    beneficiaryBankName: 'Union Bank of India',
    beneficiaryAccountNo: '50200019482210',
    beneficiaryIfsc: 'UBIN0541920',
    footerNote: 'Payment due within 15 days of receipt via NEFT.',
  },
};

const pdfCache = new Map<string, { bytes: Uint8Array; fileName: string }>();

export async function getSampleInvoicePdf(
  sampleId: string
): Promise<{ bytes: Uint8Array; fileName: string } | null> {
  const normalizedId = sampleId.toLowerCase();
  const template = SAMPLE_TEMPLATES[normalizedId];
  if (!template) {
    return null;
  }

  const cached = pdfCache.get(normalizedId);
  if (cached) {
    return cached;
  }

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.06, 0.09, 0.16);
  const muted = rgb(0.32, 0.37, 0.45);
  const border = rgb(0.82, 0.85, 0.9);
  const surface = rgb(0.97, 0.98, 0.99);

  let y = 785;

  // Header
  page.drawText('TAX INVOICE', {
    x: 48,
    y,
    size: 10,
    font: fontBold,
    color: muted,
  });
  page.drawText(`ORIGINAL FOR RECIPIENT  |  CURRENCY: ${template.currency}`, {
    x: 340,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });

  y -= 24;
  page.drawText(template.supplierHeader, {
    x: 48,
    y,
    size: 17,
    font: fontBold,
    color: ink,
  });

  y -= 16;
  page.drawText(template.supplierAddress, {
    x: 48,
    y,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });

  y -= 14;
  page.drawText(`Supplier GSTIN: ${template.supplierGstin}`, {
    x: 48,
    y,
    size: 9.5,
    font: fontBold,
    color: ink,
  });

  y -= 16;
  page.drawLine({
    start: { x: 48, y },
    end: { x: 547, y },
    thickness: 1,
    color: border,
  });

  // Metadata Box
  y -= 22;
  const metaTop = y + 10;
  page.drawRectangle({
    x: 48,
    y: metaTop - 92,
    width: 499,
    height: 92,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });

  // Left: Bill To
  page.drawText('BILL TO (BUYER):', {
    x: 60,
    y: metaTop - 18,
    size: 8.5,
    font: fontBold,
    color: muted,
  });
  page.drawText(template.buyerName, {
    x: 60,
    y: metaTop - 34,
    size: 10.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(template.buyerAddress, {
    x: 60,
    y: metaTop - 49,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`Buyer GSTIN: ${template.buyerGstin}`, {
    x: 60,
    y: metaTop - 64,
    size: 8.5,
    font: fontRegular,
    color: ink,
  });

  // Right: Document References
  const rightX = 335;
  page.drawText(`Invoice Number: ${template.invoiceNumber}`, {
    x: rightX,
    y: metaTop - 20,
    size: 10,
    font: fontBold,
    color: ink,
  });
  page.drawText(`Invoice Date: ${template.invoiceDate}`, {
    x: rightX,
    y: metaTop - 37,
    size: 9.5,
    font: fontRegular,
    color: ink,
  });
  page.drawText(`Purchase Order Ref: ${template.poReference}`, {
    x: rightX,
    y: metaTop - 54,
    size: 9.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(`Delivery Slip Ref: ${template.deliveryReference}`, {
    x: rightX,
    y: metaTop - 71,
    size: 9.5,
    font: fontBold,
    color: ink,
  });

  // Line Item Table Header
  y = metaTop - 118;
  page.drawRectangle({
    x: 48,
    y: y - 8,
    width: 499,
    height: 24,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });

  page.drawText('ITEM DESCRIPTION', { x: 58, y, size: 8.5, font: fontBold, color: muted });
  page.drawText('HSN', { x: 280, y, size: 8.5, font: fontBold, color: muted });
  page.drawText('QUANTITY', { x: 338, y, size: 8.5, font: fontBold, color: muted });
  page.drawText('UNIT RATE', { x: 412, y, size: 8.5, font: fontBold, color: muted });
  page.drawText('AMOUNT', { x: 482, y, size: 8.5, font: fontBold, color: muted });

  // Line Item Row
  y -= 32;
  page.drawRectangle({
    x: 48,
    y: y - 14,
    width: 499,
    height: 38,
    borderColor: border,
    borderWidth: 1,
  });

  page.drawText(template.itemDescription, {
    x: 58,
    y: y + 2,
    size: 9.2,
    font: fontRegular,
    color: ink,
  });
  page.drawText(template.hsnCode, {
    x: 280,
    y: y + 2,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  page.drawText(template.quantityText, {
    x: 338,
    y: y + 2,
    size: 9.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(template.unitRateText, {
    x: 412,
    y: y + 2,
    size: 9.5,
    font: fontRegular,
    color: ink,
  });
  page.drawText(template.subtotalText, {
    x: 475,
    y: y + 2,
    size: 9.5,
    font: fontBold,
    color: ink,
  });

  // Totals Breakdown
  y -= 42;
  const totalsLabelX = 335;
  const totalsValueX = 455;

  page.drawText('Taxable Subtotal (Before Tax):', {
    x: totalsLabelX,
    y,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText(template.subtotalText, {
    x: totalsValueX,
    y,
    size: 9.5,
    font: fontBold,
    color: ink,
  });

  y -= 18;
  page.drawText('CGST:', {
    x: totalsLabelX,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  page.drawText(template.cgstText, {
    x: totalsValueX,
    y,
    size: 9,
    font: fontRegular,
    color: ink,
  });

  y -= 16;
  page.drawText('SGST:', {
    x: totalsLabelX,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  page.drawText(template.sgstText, {
    x: totalsValueX,
    y,
    size: 9,
    font: fontRegular,
    color: ink,
  });

  y -= 18;
  page.drawText('Total GST / Tax:', {
    x: totalsLabelX,
    y,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText(template.totalTaxText, {
    x: totalsValueX,
    y,
    size: 9.5,
    font: fontBold,
    color: ink,
  });

  y -= 26;
  page.drawRectangle({
    x: 325,
    y: y - 8,
    width: 222,
    height: 28,
    color: surface,
    borderColor: ink,
    borderWidth: 1,
  });
  page.drawText('INVOICE TOTAL:', {
    x: totalsLabelX,
    y: y + 2,
    size: 10.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(template.invoiceTotalText, {
    x: totalsValueX - 5,
    y: y + 2,
    size: 11,
    font: fontBold,
    color: ink,
  });

  // Remit-To Beneficiary Bank Details Box
  y -= 56;
  page.drawRectangle({
    x: 48,
    y: y - 38,
    width: 499,
    height: 54,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawText('REMIT PAYMENT TO (SUPPLIER BANK INSTRUCTIONS):', {
    x: 58,
    y: y,
    size: 8.5,
    font: fontBold,
    color: muted,
  });
  page.drawText(
    `Bank: ${template.beneficiaryBankName}   |   Account No: ${template.beneficiaryAccountNo}   |   IFSC: ${template.beneficiaryIfsc}`,
    {
      x: 58,
      y: y - 16,
      size: 9.5,
      font: fontBold,
      color: ink,
    }
  );
  page.drawText(`Beneficiary Name: ${template.supplierHeader}`, {
    x: 58,
    y: y - 30,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });

  // Amount in Words & Supplier Note
  y -= 60;
  page.drawText(`Amount in Words: ${template.amountInWords}`, {
    x: 48,
    y,
    size: 9.5,
    font: fontBold,
    color: ink,
  });

  y -= 20;
  page.drawText(`Remarks: ${template.footerNote}`, {
    x: 48,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });

  y -= 36;
  page.drawLine({
    start: { x: 48, y },
    end: { x: 547, y },
    thickness: 0.75,
    color: border,
  });
  page.drawText(`For ${template.supplierHeader} — Authorised Signatory`, {
    x: 48,
    y: y - 16,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });

  pdfDoc.setTitle(`${template.supplierHeader} - Invoice ${template.invoiceNumber}`);
  pdfDoc.setAuthor(template.supplierHeader);
  pdfDoc.setSubject(`Tax Invoice ${template.invoiceNumber}`);
  pdfDoc.setCreator('LedgerLikho Accounts Payable Demo');
  pdfDoc.setProducer('LedgerLikho PDF Generator');

  const bytes = await pdfDoc.save({ useObjectStreams: false });
  const result = { bytes, fileName: template.fileName };
  pdfCache.set(normalizedId, result);
  return result;
}
