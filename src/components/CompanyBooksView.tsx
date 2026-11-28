import React, { useState } from 'react';
import { formatIndianRupeesFromPaise } from '../shared/currency';
import type { CompanyBooksSnapshot, SessionMutationsState } from '../shared/types';

interface CompanyBooksViewProps {
  books: CompanyBooksSnapshot | null;
  sessionMutations?: SessionMutationsState;
}

type BooksFilterCategory = 'all' | 'suppliers' | 'orders_receipts' | 'invoices_tax' | 'settlements';

export const CompanyBooksView: React.FC<CompanyBooksViewProps> = ({
  books,
  sessionMutations,
}) => {
  const [category, setCategory] = useState<BooksFilterCategory>('all');

  if (!books) {
    return (
      <div className="py-12 text-center text-sm text-slate-600">
        Loading synthetic company books…
      </div>
    );
  }

  const activeNotes: string[] = [];
  if (sessionMutations?.verifiedBankChange6621Added) {
    activeNotes.push('Verified bank-change REC-VBC-209 (•••• 6621) added');
  }
  if (sessionMutations?.grn312Removed) {
    activeNotes.push('Warehouse inspection GRN-312 removed');
  }
  if (sessionMutations?.grn409Added) {
    activeNotes.push('Warehouse receipt GRN-409 (+20 cartons) added');
  }
  if (sessionMutations?.grn126Removed) {
    activeNotes.push('Warehouse receipt GRN-126 removed');
  }

  const showSuppliers = category === 'all' || category === 'suppliers';
  const showOrdersReceipts = category === 'all' || category === 'orders_receipts';
  const showInvoicesTax = category === 'all' || category === 'invoices_tax';
  const showSettlements = category === 'all' || category === 'settlements';

  const filterButtons: { id: BooksFilterCategory; label: string }[] = [
    { id: 'all', label: 'All Ledger Books' },
    { id: 'suppliers', label: 'Suppliers & Banks' },
    { id: 'orders_receipts', label: 'POs & Receipts' },
    { id: 'invoices_tax', label: 'Invoices & GST' },
    { id: 'settlements', label: 'Settlements' },
  ];

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-7 space-y-4">
        <div className="space-y-2">
          <div className="text-xs font-medium text-[#4338CA]">
            Synthetic Ledger Dataset · {books.companyName} · {books.companyLocation}
          </div>
          <h2 className="text-2xl font-bold text-[#111827]">
            Trusted Company Books (Server-Side Ground Truth)
          </h2>
          <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
            LedgerLikho evaluates every extracted invoice strictly against these recorded company books using integer paise arithmetic. Bank account numbers are masked except for the last four digits, and missing records are never fabricated.
          </p>
        </div>

        {activeNotes.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] font-mono">
            Active session overrides: {activeNotes.join(' · ')}
          </div>
        )}

        {/* Interactive Segmented Category Filter */}
        <div className="flex items-center gap-1.5 p-1 bg-[#F1F4F9] rounded-xl overflow-x-auto">
          {filterButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setCategory(btn.id)}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === btn.id
                  ? 'bg-white text-[#4338CA]'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* 01. Approved Supplier Master */}
      {showSuppliers && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              01. Approved Supplier Master & Trusted Payment Destinations
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {books.suppliers.length} suppliers · {books.verifiedBankChanges.length} verified bank changes
            </span>
          </div>

          {/* Mobile Stacked Cards (< md) */}
          <div className="md:hidden space-y-3">
            {books.suppliers.map((sup) => (
              <div
                key={sup.recordId}
                className="border border-slate-200/90 rounded-2xl bg-white p-4 space-y-2.5 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#111827]">{sup.supplierName}</div>
                    <div className="text-xs font-mono text-slate-500">
                      {sup.recordId} · {sup.gstin}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-semibold text-[#4338CA]">{sup.approvedAccountMasked}</div>
                    <div className="text-xs text-slate-500">{sup.approvedBankName}</div>
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-0.5">
                  <div>
                    <span className="font-medium text-[#111827]">IFSC: </span>
                    <span className="font-mono">{sup.approvedIfsc}</span>
                  </div>
                  <div>
                    <span className="font-medium text-[#111827]">Callback: </span>
                    {sup.verifiedContactName} ·{' '}
                    <span className="font-mono tabular-nums">{sup.verifiedContactPhone}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block border border-slate-200/90 rounded-2xl bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Record ID</th>
                  <th className="py-3 px-4">Supplier & GSTIN</th>
                  <th className="py-3 px-4">Approved Bank (Masked)</th>
                  <th className="py-3 px-4">Independent Callback Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {books.suppliers.map((sup) => (
                  <tr key={sup.recordId} className="hover:bg-slate-50/60">
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600">{sup.recordId}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#111827]">{sup.supplierName}</div>
                      <div className="text-xs font-mono text-slate-500">{sup.gstin}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">
                      <div className="font-semibold text-[#111827]">
                        {sup.approvedAccountMasked}
                      </div>
                      <div className="text-xs text-slate-500">
                        {sup.approvedBankName} · {sup.approvedIfsc}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">
                      <div className="font-medium text-[#111827]">{sup.verifiedContactName}</div>
                      <div className="font-mono tabular-nums text-slate-600">
                        {sup.verifiedContactPhone} · {sup.verifiedContactEmail}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {books.verifiedBankChanges.length > 0 && (
            <div className="border border-[#A7F3D0] rounded-2xl bg-[#ECFDF5] p-4 space-y-2">
              <div className="text-xs font-semibold text-[#065F46]">
                Independently Verified Bank-Change Records ({books.verifiedBankChanges.length})
              </div>
              {books.verifiedBankChanges.map((chg) => (
                <div
                  key={chg.recordId}
                  className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 text-xs font-mono text-slate-800"
                >
                  <span>
                    {chg.recordId} · {chg.supplierName}: •••• {chg.previousAccountLast4} →{' '}
                    <span className="font-semibold text-[#059669]">
                      {chg.newApprovedAccountMasked}
                    </span>{' '}
                    ({chg.newBankName}, IFSC {chg.newIfsc})
                  </span>
                  <span className="text-slate-600">{chg.verificationMethod}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 02. Purchase Orders & 03. Warehouse Receipts */}
      {showOrdersReceipts && (
        <>
          <section className="space-y-3">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              02. Buyer Purchase Orders
            </h3>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {books.purchaseOrders.map((po) => (
                <div
                  key={po.recordId}
                  className="border border-slate-200/90 rounded-2xl bg-white p-4 space-y-2 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-semibold text-[#4338CA]">{po.poNumber}</div>
                      <div className="font-medium text-[#111827]">{po.supplierName}</div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-semibold text-[#111827]">
                        {po.orderedQuantityCartons} {po.unitLabel}
                      </div>
                      <div className="text-xs text-slate-500">
                        @ {formatIndianRupeesFromPaise(po.unitRatePaise)} + {po.gstRatePercent}% GST
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 pt-1.5 border-t border-slate-100">
                    {po.itemDescription} · <span className="font-mono">{po.recordId}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block border border-slate-200/90 rounded-2xl bg-white overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">PO Number</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4">Ordered Item</th>
                    <th className="py-3 px-4 text-right">Ordered Qty</th>
                    <th className="py-3 px-4 text-right">Unit Rate (Ex-Tax)</th>
                    <th className="py-3 px-4 text-right">GST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {books.purchaseOrders.map((po) => (
                    <tr key={po.recordId} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#111827]">
                        {po.poNumber}
                        <div className="text-xs font-normal text-slate-500">{po.recordId}</div>
                      </td>
                      <td className="py-3.5 px-4 text-[#111827]">{po.supplierName}</td>
                      <td className="py-3.5 px-4 text-slate-700">{po.itemDescription}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#111827]">
                        {po.orderedQuantityCartons} {po.unitLabel}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#111827]">
                        {formatIndianRupeesFromPaise(po.unitRatePaise)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {po.gstRatePercent}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base sm:text-lg font-bold text-[#111827]">
                03. Buyer Warehouse Receipts & Receiving QA Inspections (GRNs)
              </h3>
              <span className="text-xs text-slate-500">
                Governs payable goods acceptance ({books.deliverySlips.length} delivery slips on file)
              </span>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {books.warehouseReceipts.map((grn) => {
                const isRejected =
                  grn.acceptedQuantityCartons === 0 && grn.rejectedQuantityCartons > 0;
                return (
                  <div
                    key={grn.recordId}
                    className="border border-slate-200/90 rounded-2xl bg-white p-4 space-y-2.5 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-semibold text-[#111827]">
                          {grn.grnNumber}
                        </div>
                        <div className="text-xs text-slate-600">{grn.supplierName}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {grn.deliverySlipReference} · {grn.poReference}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-mono font-semibold ${
                          isRejected ? 'text-[#DC2626]' : 'text-[#059669]'
                        }`}
                      >
                        {grn.inspectionStatus}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
                      <div>
                        <div className="text-slate-500 font-sans">Delivered</div>
                        <div className="font-semibold text-[#111827]">
                          {grn.deliveredQuantityCartons}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 font-sans">Rejected</div>
                        <div
                          className={`font-semibold ${
                            isRejected ? 'text-[#DC2626]' : 'text-slate-600'
                          }`}
                        >
                          {grn.rejectedQuantityCartons}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 font-sans">Accepted</div>
                        <div
                          className={`font-semibold ${
                            isRejected ? 'text-[#DC2626]' : 'text-[#059669]'
                          }`}
                        >
                          {grn.acceptedQuantityCartons}
                        </div>
                      </div>
                    </div>

                    {grn.inspectionNote && (
                      <div className="text-xs text-slate-600">{grn.inspectionNote}</div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block border border-slate-200/90 rounded-2xl bg-white overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">GRN / Inspection</th>
                    <th className="py-3 px-4">Supplier & References</th>
                    <th className="py-3 px-4 text-right">Delivered</th>
                    <th className="py-3 px-4 text-right">Rejected</th>
                    <th className="py-3 px-4 text-right">Accepted</th>
                    <th className="py-3 px-4">Inspection Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {books.warehouseReceipts.map((grn) => {
                    const isRejected =
                      grn.acceptedQuantityCartons === 0 && grn.rejectedQuantityCartons > 0;
                    return (
                      <tr key={grn.recordId} className="hover:bg-slate-50/60">
                        <td className="py-3.5 px-4 font-mono font-semibold text-[#111827]">
                          {grn.grnNumber}
                          <div className="text-xs font-normal text-slate-500">{grn.receiptDate}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-[#111827]">{grn.supplierName}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {grn.deliverySlipReference} · {grn.poReference}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {grn.deliveredQuantityCartons} {grn.unitLabel}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono tabular-nums ${
                            isRejected ? 'font-semibold text-[#DC2626]' : 'text-slate-500'
                          }`}
                        >
                          {grn.rejectedQuantityCartons} {grn.unitLabel}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono tabular-nums font-semibold ${
                            isRejected ? 'text-[#DC2626]' : 'text-[#059669]'
                          }`}
                        >
                          {grn.acceptedQuantityCartons} {grn.unitLabel}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-700 max-w-xs">
                          <div className="font-mono font-medium text-[#111827]">
                            {grn.inspectionStatus}
                          </div>
                          {grn.inspectionNote ? (
                            <div className="text-slate-600 mt-0.5">{grn.inspectionNote}</div>
                          ) : (
                            <div className="text-slate-500 mt-0.5">{grn.inspectedBy}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* 04. Prior Posted Invoices & 05. GST Purchase Register */}
      {showInvoicesTax && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="space-y-3">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              04. Prior Posted Supplier Invoices & Receipt Allocations
            </h3>
            <div className="border border-slate-200/90 rounded-2xl bg-white divide-y divide-slate-200/80">
              {books.priorInvoices.map((inv) => (
                <div key={inv.recordId} className="p-4 sm:p-5 space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono font-semibold text-[#111827]">
                      {inv.invoiceNumber} · {inv.supplierName}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#111827]">
                      {formatIndianRupeesFromPaise(inv.totalPaise)}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-600">
                    PO: {inv.poReference} · Consumed: {inv.allocatedQuantityCartons} units on{' '}
                    {inv.allocatedGrnNumber}
                  </div>
                  <div className="text-xs text-slate-500">
                    {inv.recordId} · Posted {inv.postingDate} · Status: {inv.ledgerStatus}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              05. Synthetic GST Purchase Register (GSTR-2B)
            </h3>
            <div className="border border-slate-200/90 rounded-2xl bg-white divide-y divide-slate-200/80">
              {books.gstPurchaseRegister.map((gst) => (
                <div key={gst.recordId} className="p-4 sm:p-5 space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono font-semibold text-[#111827]">
                      {gst.invoiceNumber} · {gst.supplierName}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#111827]">
                      {formatIndianRupeesFromPaise(gst.totalPaise)}
                    </span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-600">
                    Taxable: {formatIndianRupeesFromPaise(gst.taxableValuePaise)} · GST:{' '}
                    {formatIndianRupeesFromPaise(gst.gstPaise)} · {gst.filingPeriod}
                  </div>
                  <div className="text-xs text-slate-500">
                    {gst.recordId} · Proves supplier tax reporting only; physical acceptance comes from warehouse GRNs.
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 06. Standalone Payment Allocations & 07. Bank Settlements */}
      {showSettlements && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="space-y-3">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              06. Invoice-to-Transfer Payment Allocations
            </h3>
            <div className="border border-slate-200/90 rounded-2xl bg-white divide-y divide-slate-200/80">
              {books.paymentAllocations.map((alloc) => (
                <div key={alloc.recordId} className="p-4 sm:p-5 space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono font-semibold text-[#111827]">
                      {alloc.recordId} ({alloc.invoiceNumber} → {alloc.utrReference})
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#111827]">
                      {formatIndianRupeesFromPaise(alloc.allocatedPaise)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 leading-relaxed">
                    {alloc.allocationNote}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              07. Verified Bank Settlement Records
            </h3>
            <div className="border border-slate-200/90 rounded-2xl bg-white divide-y divide-slate-200/80">
              {books.bankSettlements.map((bank) => (
                <div key={bank.recordId} className="p-4 sm:p-5 space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono font-semibold text-[#111827]">
                      {bank.utrNumber} · {bank.beneficiaryName}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#059669]">
                      {formatIndianRupeesFromPaise(bank.settledPaise)} · {bank.settlementStatus}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-600">
                    {bank.settlementDate} · {bank.beneficiaryAccountMasked} ·{' '}
                    {bank.bankStatementNarration}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
