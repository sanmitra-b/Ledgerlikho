import type {
  CsvImportKind,
  CsvImportPreviewResult,
  CsvValidationIssue,
} from '../../src/shared/businessTypes.ts';

export interface ParsedSupplierRow {
  supplierCode: string;
  supplierName: string;
  legalName: string;
  gstin: string;
  city: string;
  paymentTerms: string;
  approvedBankName: string;
  approvedAccountLast4: string;
  approvedIfsc: string;
  verifiedContactName: string;
  verifiedContactPhone: string;
  verifiedContactEmail: string;
}

export interface ParsedReceiptRow {
  grnNumber: string;
  receiptDate: string;
  poReference: string;
  deliverySlipReference: string;
  supplierCode: string;
  supplierName: string;
  itemDescription: string;
  unitLabel: string;
  deliveredQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  inspectionStatus: 'ACCEPTED' | 'REJECTED_ALL' | 'PARTIAL_ACCEPTANCE';
  inspectionNote: string | null;
  inspectedBy: string;
  warehouseLocation: string;
}

export interface ParsedPurchaseOrderRow {
  poNumber: string;
  poDate: string;
  supplierCode: string;
  supplierName: string;
  itemDescription: string;
  unitLabel: string;
  orderedQuantity: number;
  unitRatePaise: number;
  subtotalBeforeTaxPaise: number;
  gstRatePercent: number;
  status: 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'OPEN' | 'CLOSED';
}

export const CSV_TEMPLATES: Record<CsvImportKind, string> = {
  suppliers: [
    'supplier_code,supplier_name,legal_name,gstin,city,payment_terms,approved_bank_name,approved_account_last4,approved_ifsc,verified_contact_name,verified_contact_phone,verified_contact_email',
    'SUP-001,Sahyadri Packaging Pvt. Ltd.,Sahyadri Packaging Private Limited,29AAACS1234F1Z5,Bengaluru,Net 30,HDFC Bank,4419,HDFC0000241,Priya Menon,+91-80-2211-4400,accounts@sahyadripack.in',
  ].join('\n'),
  receipts: [
    'grn_number,receipt_date,po_reference,delivery_slip_reference,supplier_code,supplier_name,item_description,unit_label,delivered_qty,accepted_qty,rejected_qty,inspection_status,inspection_note,inspected_by,warehouse_location',
    'GRN-901,2026-11-24,PO-9001,DC-901,SUP-001,Sahyadri Packaging Pvt. Ltd.,5-Ply Corrugated Shipping Cartons,cartons,100,100,0,ACCEPTED,All cartons dry and intact,Suresh Nair,Peenya Dock 2',
  ].join('\n'),
  purchase_orders: [
    'po_number,po_date,supplier_code,supplier_name,item_description,unit_label,ordered_qty,unit_rate_rupees,gst_rate_percent,status',
    'PO-9001,2026-11-18,SUP-001,Sahyadri Packaging Pvt. Ltd.,5-Ply Corrugated Shipping Cartons,cartons,100,200.00,18,RECEIVED',
  ].join('\n'),
};

/**
 * RFC-4180 compliant CSV parser handling quoted fields, escaped quotes, and CRLF/LF newlines.
 */
export function parseCsvMatrix(rawCsv: string): string[][] {
  const input = rawCsv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function parseNonNegativeInt(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.trim().replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [rupeesPart, paisePart = ''] = cleaned.split('.');
  const rupees = Number.parseInt(rupeesPart, 10);
  const paise = Number.parseInt(paisePart.padEnd(2, '0'), 10);
  const total = rupees * 100 + paise;
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

export interface ParsedCsvValidationBundle {
  preview: CsvImportPreviewResult;
  suppliers: ParsedSupplierRow[];
  receipts: ParsedReceiptRow[];
  purchaseOrders: ParsedPurchaseOrderRow[];
}

export function validateAndPreviewCsv(kind: CsvImportKind, rawCsv: string): ParsedCsvValidationBundle {
  const matrix = parseCsvMatrix(rawCsv);
  if (matrix.length < 2) {
    return {
      preview: {
        kind,
        totalRows: 0,
        validRowsCount: 0,
        errorCount: 1,
        errors: [
          {
            rowNumber: 1,
            field: 'file',
            message: 'CSV must include a header row and at least one data row.',
          },
        ],
        previewRows: [],
      },
      suppliers: [],
      receipts: [],
      purchaseOrders: [],
    };
  }

  const headers = matrix[0].map(normalizeHeader);
  const dataRows = matrix.slice(1);
  if (dataRows.length > 500) {
    return {
      preview: {
        kind,
        totalRows: dataRows.length,
        validRowsCount: 0,
        errorCount: 1,
        errors: [
          {
            rowNumber: 1,
            field: 'file',
            message: 'Maximum 500 rows per CSV import batch.',
          },
        ],
        previewRows: [],
      },
      suppliers: [],
      receipts: [],
      purchaseOrders: [],
    };
  }

  const getCell = (row: string[], ...aliases: string[]): string => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx !== -1) return (row[idx] ?? '').trim();
    }
    return '';
  };

  const errors: CsvValidationIssue[] = [];
  const previewRows: Array<Record<string, string | number | null>> = [];
  const suppliers: ParsedSupplierRow[] = [];
  const receipts: ParsedReceiptRow[] = [];
  const purchaseOrders: ParsedPurchaseOrderRow[] = [];

  if (kind === 'suppliers') {
    const seenCodes = new Set<string>();
    dataRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const supplierCode = getCell(row, 'supplier_code', 'record_id', 'code').toUpperCase();
      const supplierName = getCell(row, 'supplier_name', 'name');
      const legalName = getCell(row, 'legal_name') || supplierName;
      const gstin = getCell(row, 'gstin').toUpperCase();
      const city = getCell(row, 'city');
      const paymentTerms = getCell(row, 'payment_terms') || 'Net 30';
      const approvedBankName = getCell(row, 'approved_bank_name', 'bank_name');
      const rawAccount = getCell(row, 'approved_account_last4', 'account_last4', 'account_number');
      const digitsOnly = rawAccount.replace(/\D/g, '');
      const approvedAccountLast4 = digitsOnly.length >= 4 ? digitsOnly.slice(-4) : '';
      const approvedIfsc = getCell(row, 'approved_ifsc', 'ifsc').toUpperCase();
      const verifiedContactName = getCell(row, 'verified_contact_name', 'contact_name');
      const verifiedContactPhone = getCell(row, 'verified_contact_phone', 'contact_phone');
      const verifiedContactEmail = getCell(row, 'verified_contact_email', 'contact_email');

      const rowErrors: CsvValidationIssue[] = [];
      if (!supplierCode) {
        rowErrors.push({ rowNumber, field: 'supplier_code', message: 'Supplier code is required.' });
      } else if (seenCodes.has(supplierCode)) {
        rowErrors.push({
          rowNumber,
          field: 'supplier_code',
          message: `Duplicate supplier_code "${supplierCode}" in CSV.`,
        });
      }
      if (!supplierName) {
        rowErrors.push({ rowNumber, field: 'supplier_name', message: 'Supplier name is required.' });
      }
      if (!/^[0-9A-Z]{15}$/.test(gstin)) {
        rowErrors.push({
          rowNumber,
          field: 'gstin',
          message: 'GSTIN must be 15 alphanumeric characters.',
        });
      }
      if (!approvedBankName) {
        rowErrors.push({
          rowNumber,
          field: 'approved_bank_name',
          message: 'Approved bank name is required.',
        });
      }
      if (!/^\d{4}$/.test(approvedAccountLast4)) {
        rowErrors.push({
          rowNumber,
          field: 'approved_account_last4',
          message: 'Approved bank account last 4 digits are required.',
        });
      }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(approvedIfsc)) {
        rowErrors.push({
          rowNumber,
          field: 'approved_ifsc',
          message: 'IFSC must match standard 11-character format (e.g., HDFC0000241).',
        });
      }

      if (rowErrors.length > 0) {
        errors.push(...rowErrors);
      } else {
        seenCodes.add(supplierCode);
        suppliers.push({
          supplierCode,
          supplierName,
          legalName,
          gstin,
          city,
          paymentTerms,
          approvedBankName,
          approvedAccountLast4,
          approvedIfsc,
          verifiedContactName,
          verifiedContactPhone,
          verifiedContactEmail,
        });
      }

      previewRows.push({
        rowNumber,
        supplierCode: supplierCode || '—',
        supplierName: supplierName || '—',
        gstin: gstin || '—',
        approvedAccount: approvedAccountLast4 ? `•••• ${approvedAccountLast4}` : '—',
        approvedIfsc: approvedIfsc || '—',
        status: rowErrors.length === 0 ? 'Valid' : `${rowErrors.length} error(s)`,
      });
    });
  } else if (kind === 'receipts') {
    const seenGrns = new Set<string>();
    dataRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const grnNumber = getCell(row, 'grn_number', 'grn').toUpperCase();
      const receiptDate = getCell(row, 'receipt_date', 'date');
      const poReference = getCell(row, 'po_reference', 'po_number').toUpperCase();
      const deliverySlipReference = getCell(
        row,
        'delivery_slip_reference',
        'delivery_slip',
        'dc_number'
      ).toUpperCase();
      const supplierCode = getCell(row, 'supplier_code').toUpperCase();
      const supplierName = getCell(row, 'supplier_name');
      const itemDescription = getCell(row, 'item_description', 'item');
      const unitLabel = getCell(row, 'unit_label', 'unit') || 'units';
      const deliveredQty = parseNonNegativeInt(
        getCell(row, 'delivered_qty', 'delivered_quantity', 'delivered')
      );
      const acceptedQty = parseNonNegativeInt(
        getCell(row, 'accepted_qty', 'accepted_quantity', 'accepted')
      );
      const rejectedQty = parseNonNegativeInt(
        getCell(row, 'rejected_qty', 'rejected_quantity', 'rejected') || '0'
      );
      const rawStatus = getCell(row, 'inspection_status', 'status').toUpperCase();
      const inspectionNote = getCell(row, 'inspection_note', 'note') || null;
      const inspectedBy = getCell(row, 'inspected_by') || 'Warehouse Receiving';
      const warehouseLocation = getCell(row, 'warehouse_location', 'location') || 'Main Warehouse';

      const rowErrors: CsvValidationIssue[] = [];
      if (!grnNumber) {
        rowErrors.push({ rowNumber, field: 'grn_number', message: 'GRN number is required.' });
      } else if (seenGrns.has(grnNumber)) {
        rowErrors.push({
          rowNumber,
          field: 'grn_number',
          message: `Duplicate grn_number "${grnNumber}" in CSV.`,
        });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(receiptDate)) {
        rowErrors.push({
          rowNumber,
          field: 'receipt_date',
          message: 'Receipt date must be YYYY-MM-DD.',
        });
      }
      if (!poReference) {
        rowErrors.push({ rowNumber, field: 'po_reference', message: 'PO reference is required.' });
      }
      if (!deliverySlipReference) {
        rowErrors.push({
          rowNumber,
          field: 'delivery_slip_reference',
          message: 'Delivery slip reference is required.',
        });
      }
      if (!supplierCode) {
        rowErrors.push({ rowNumber, field: 'supplier_code', message: 'Supplier code is required.' });
      }
      if (!itemDescription) {
        rowErrors.push({
          rowNumber,
          field: 'item_description',
          message: 'Item description is required.',
        });
      }
      if (deliveredQty === null) {
        rowErrors.push({
          rowNumber,
          field: 'delivered_qty',
          message: 'Delivered quantity must be a whole number >= 0.',
        });
      }
      if (acceptedQty === null) {
        rowErrors.push({
          rowNumber,
          field: 'accepted_qty',
          message: 'Accepted quantity must be a whole number >= 0.',
        });
      }
      if (rejectedQty === null) {
        rowErrors.push({
          rowNumber,
          field: 'rejected_qty',
          message: 'Rejected quantity must be a whole number >= 0.',
        });
      }
      if (
        deliveredQty !== null &&
        acceptedQty !== null &&
        rejectedQty !== null &&
        acceptedQty + rejectedQty > deliveredQty
      ) {
        rowErrors.push({
          rowNumber,
          field: 'accepted_qty',
          message: `Accepted (${acceptedQty}) + Rejected (${rejectedQty}) cannot exceed Delivered (${deliveredQty}).`,
        });
      }

      const derivedStatus: 'ACCEPTED' | 'REJECTED_ALL' | 'PARTIAL_ACCEPTANCE' | null =
        rawStatus === 'ACCEPTED' ||
        rawStatus === 'REJECTED_ALL' ||
        rawStatus === 'PARTIAL_ACCEPTANCE'
          ? rawStatus
          : acceptedQty !== null && rejectedQty !== null
            ? acceptedQty === 0 && rejectedQty > 0
              ? 'REJECTED_ALL'
              : rejectedQty > 0
                ? 'PARTIAL_ACCEPTANCE'
                : 'ACCEPTED'
            : null;

      if (!derivedStatus) {
        rowErrors.push({
          rowNumber,
          field: 'inspection_status',
          message: 'Inspection status must be ACCEPTED, REJECTED_ALL, or PARTIAL_ACCEPTANCE.',
        });
      }

      if (rowErrors.length > 0) {
        errors.push(...rowErrors);
      } else {
        seenGrns.add(grnNumber);
        receipts.push({
          grnNumber,
          receiptDate,
          poReference,
          deliverySlipReference,
          supplierCode,
          supplierName: supplierName || supplierCode,
          itemDescription,
          unitLabel,
          deliveredQuantity: deliveredQty!,
          acceptedQuantity: acceptedQty!,
          rejectedQuantity: rejectedQty!,
          inspectionStatus: derivedStatus!,
          inspectionNote,
          inspectedBy,
          warehouseLocation,
        });
      }

      previewRows.push({
        rowNumber,
        grnNumber: grnNumber || '—',
        poReference: poReference || '—',
        deliverySlip: deliverySlipReference || '—',
        supplierCode: supplierCode || '—',
        accepted: acceptedQty ?? '—',
        rejected: rejectedQty ?? '—',
        status: rowErrors.length === 0 ? 'Valid' : `${rowErrors.length} error(s)`,
      });
    });
  } else {
    const seenPos = new Set<string>();
    dataRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const poNumber = getCell(row, 'po_number', 'po').toUpperCase();
      const poDate = getCell(row, 'po_date', 'date');
      const supplierCode = getCell(row, 'supplier_code').toUpperCase();
      const supplierName = getCell(row, 'supplier_name');
      const itemDescription = getCell(row, 'item_description', 'item');
      const unitLabel = getCell(row, 'unit_label', 'unit') || 'units';
      const orderedQty = parseNonNegativeInt(getCell(row, 'ordered_qty', 'ordered_quantity'));
      const unitRatePaise = parseRupeesToPaise(getCell(row, 'unit_rate_rupees', 'unit_rate'));
      const gstRate = parseNonNegativeInt(getCell(row, 'gst_rate_percent', 'gst_rate') || '18');
      const rawStatus = (getCell(row, 'status') || 'OPEN').toUpperCase();

      const rowErrors: CsvValidationIssue[] = [];
      if (!poNumber) {
        rowErrors.push({ rowNumber, field: 'po_number', message: 'PO number is required.' });
      } else if (seenPos.has(poNumber)) {
        rowErrors.push({
          rowNumber,
          field: 'po_number',
          message: `Duplicate po_number "${poNumber}" in CSV.`,
        });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(poDate)) {
        rowErrors.push({ rowNumber, field: 'po_date', message: 'PO date must be YYYY-MM-DD.' });
      }
      if (!supplierCode) {
        rowErrors.push({ rowNumber, field: 'supplier_code', message: 'Supplier code is required.' });
      }
      if (!itemDescription) {
        rowErrors.push({
          rowNumber,
          field: 'item_description',
          message: 'Item description is required.',
        });
      }
      if (orderedQty === null || orderedQty <= 0) {
        rowErrors.push({
          rowNumber,
          field: 'ordered_qty',
          message: 'Ordered quantity must be a whole number > 0.',
        });
      }
      if (unitRatePaise === null) {
        rowErrors.push({
          rowNumber,
          field: 'unit_rate_rupees',
          message: 'Unit rate must be a valid non-negative rupee amount (e.g., 200.00).',
        });
      }
      if (gstRate === null || gstRate > 100) {
        rowErrors.push({
          rowNumber,
          field: 'gst_rate_percent',
          message: 'GST rate percent must be an integer between 0 and 100.',
        });
      }
      const validStatus =
        rawStatus === 'OPEN' ||
        rawStatus === 'PARTIALLY_RECEIVED' ||
        rawStatus === 'RECEIVED' ||
        rawStatus === 'CLOSED'
          ? rawStatus
          : null;
      if (!validStatus) {
        rowErrors.push({
          rowNumber,
          field: 'status',
          message: 'Status must be OPEN, PARTIALLY_RECEIVED, RECEIVED, or CLOSED.',
        });
      }

      if (rowErrors.length > 0) {
        errors.push(...rowErrors);
      } else {
        seenPos.add(poNumber);
        purchaseOrders.push({
          poNumber,
          poDate,
          supplierCode,
          supplierName: supplierName || supplierCode,
          itemDescription,
          unitLabel,
          orderedQuantity: orderedQty!,
          unitRatePaise: unitRatePaise!,
          subtotalBeforeTaxPaise: orderedQty! * unitRatePaise!,
          gstRatePercent: gstRate!,
          status: validStatus!,
        });
      }

      previewRows.push({
        rowNumber,
        poNumber: poNumber || '—',
        supplierCode: supplierCode || '—',
        orderedQty: orderedQty ?? '—',
        unitRate: unitRatePaise !== null ? `₹${(unitRatePaise / 100).toFixed(2)}` : '—',
        gstRate: gstRate !== null ? `${gstRate}%` : '—',
        status: rowErrors.length === 0 ? 'Valid' : `${rowErrors.length} error(s)`,
      });
    });
  }

  return {
    preview: {
      kind,
      totalRows: dataRows.length,
      validRowsCount:
        kind === 'suppliers'
          ? suppliers.length
          : kind === 'receipts'
            ? receipts.length
            : purchaseOrders.length,
      errorCount: errors.length,
      errors,
      previewRows: previewRows.slice(0, 50),
    },
    suppliers,
    receipts,
    purchaseOrders,
  };
}
