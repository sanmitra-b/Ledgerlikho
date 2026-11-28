import React, { useState } from 'react';
import { Download, FileSearch, Loader2 } from 'lucide-react';
import { downloadSamplePdfById } from '../lib/pdfTools';
import { formatIndianRupeesFromPaise } from '../shared/currency';
import type { SampleInvoiceDescriptor } from '../shared/types';

interface TestInvoicesViewProps {
  samples: SampleInvoiceDescriptor[];
  isInvestigating: boolean;
  onInvestigateSampleId: (sampleId: string) => void;
}

export const TestInvoicesView: React.FC<TestInvoicesViewProps> = ({
  samples,
  isInvestigating,
  onInvestigateSampleId,
}) => {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const fridayQueue = samples.filter((s) => s.group === 'FRIDAY_BATCH_QUEUE');
  const additionalTests = samples.filter((s) => s.group === 'ADDITIONAL_EDGE_TESTS');

  const handleDownload = async (sampleId: string) => {
    setDownloadingId(sampleId);
    try {
      await downloadSamplePdfById(sampleId);
    } finally {
      setDownloadingId(null);
    }
  };

  const renderSampleCollection = (items: SampleInvoiceDescriptor[]) => (
    <>
      {/* Mobile Stacked Cards (< md) */}
      <div className="md:hidden space-y-3">
        {items.map((sample) => (
          <article
            key={sample.sampleId}
            className="border border-slate-200/90 rounded-2xl bg-white p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono font-semibold text-sm text-[#4338CA]">
                  {sample.documentNumber}
                </div>
                <div className="font-medium text-sm text-[#111827]">{sample.supplierName}</div>
                <div className="text-xs font-mono text-slate-500 mt-0.5">{sample.fileName}</div>
              </div>
              <div className="text-right font-mono tabular-nums font-semibold text-base text-[#111827]">
                {formatIndianRupeesFromPaise(sample.amountPaise)}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isInvestigating}
                onClick={() => onInvestigateSampleId(sample.sampleId)}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileSearch className="w-3.5 h-3.5" />
                Investigate
              </button>
              <button
                type="button"
                disabled={downloadingId === sample.sampleId}
                onClick={() => void handleDownload(sample.sampleId)}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                {downloadingId === sample.sampleId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Download PDF
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="hidden md:block border border-slate-200/90 rounded-2xl bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-3 px-4">Supplier</th>
              <th className="py-3 px-4">Invoice ID</th>
              <th className="py-3 px-4">PDF File</th>
              <th className="py-3 px-4 text-right">Invoice Amount</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80">
            {items.map((sample) => (
              <tr key={sample.sampleId} className="hover:bg-slate-50/60">
                <td className="py-3.5 px-4 font-medium text-[#111827]">{sample.supplierName}</td>
                <td className="py-3.5 px-4 font-mono font-semibold text-[#111827]">
                  {sample.documentNumber}
                </td>
                <td className="py-3.5 px-4 font-mono text-xs text-slate-500">{sample.fileName}</td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#111827]">
                  {formatIndianRupeesFromPaise(sample.amountPaise)}
                </td>
                <td className="py-3.5 px-4 text-right">
                  <div className="inline-flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isInvestigating}
                      onClick={() => onInvestigateSampleId(sample.sampleId)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      Investigate
                    </button>
                    <button
                      type="button"
                      disabled={downloadingId === sample.sampleId}
                      onClick={() => void handleDownload(sample.sampleId)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {downloadingId === sample.sampleId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Download PDF
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-7 space-y-2">
        <div className="text-xs font-medium text-[#4338CA]">
          Generated Supplier Invoice PDFs · Neutral Filenames · Identical Upload Pipeline
        </div>
        <h2 className="text-2xl font-bold text-[#111827]">Test Invoice Kit</h2>
        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
          Every invoice below is generated as a real multi-field A4 PDF and processed through the exact same server-side Google’s Frontier Models extraction and reconciliation pipeline as a manual file upload. Labels intentionally show only supplier, invoice ID, and amount so outcomes are never spoiled prior to investigation.
        </p>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-[#111827]">
            01. Friday’s Payment Batch Candidates
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {fridayQueue.length} invoices
          </span>
        </div>
        {renderSampleCollection(fridayQueue)}
      </section>

      {additionalTests.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base sm:text-lg font-bold text-[#111827]">
              02. Additional Test Invoices
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {additionalTests.length} invoices
            </span>
          </div>
          {renderSampleCollection(additionalTests)}
        </section>
      )}
    </div>
  );
};
