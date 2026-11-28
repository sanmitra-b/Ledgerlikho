import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Play,
  X,
} from 'lucide-react';

const WAREHOUSE_ART_URL = '/src/assets/images/warehouse_to_ledger_1795845429648.jpg';

interface QuickWalkthroughProps {
  onClose: () => void;
  onTryFirstScenario: () => void;
}

const WALKTHROUGH_STEPS = [
  {
    number: 1,
    tabLabel: '1. Read any invoice',
    title: "Google's Frontier Models read the PDF or photo like an assistant—never blindly trust it",
    body: 'Whether you click a sample invoice or drop your own PDF, PNG, or JPEG, LedgerLikho extracts supplier details, line quantities, totals, and bank instructions on the server. Anything printed on an invoice is treated strictly as an external claim until your own books agree.',
    tip: 'Bank account numbers are masked down to the last 4 digits automatically, and unreadable fields become null instead of guesses.',
  },
  {
    number: 2,
    tabLabel: '2. Visual match pipeline',
    title: 'Five clear checkpoints compare the invoice against real company books',
    body: 'LedgerLikho verifies Supplier Master → Purchase Order → Warehouse Receipt (GRN) → Prior Billing → Bank Destination in exact integer paise. Instead of hunting through spreadsheets, you immediately see which checkpoint passed and which one paused payment.',
    tip: 'Click any checkpoint in the pipeline to jump straight to the exact company record and its highlighted linking number.',
  },
  {
    number: 3,
    tabLabel: '3. Try What-If switches & decide',
    title: 'Test live ledger changes and keep a safe human audit trail',
    body: 'Flip any "What-If" ledger switch on Scenarios 2–5—like adding a verified bank callback or removing a warehouse receipt—to watch the verdict recalculate instantly. When Asha approves or overrides, her decision is saved separately and automatically marked Superseded if evidence changes later.',
    tip: 'LedgerLikho never sends bank transfers or messages suppliers on its own—Asha always has the final word.',
  },
];

export const QuickWalkthrough: React.FC<QuickWalkthroughProps> = ({
  onClose,
  onTryFirstScenario,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  const step = WALKTHROUGH_STEPS[stepIndex];

  return (
    <section
      aria-label="How LedgerLikho works walkthrough"
      className="border border-[#C7D2FE] rounded-2xl bg-white overflow-hidden"
    >
      <div className="px-5 py-3.5 bg-[#EEF2FF]/70 border-b border-[#C7D2FE]/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#3730A3]">
          <BookOpenCheck className="w-4 h-4 shrink-0" />
          <span>How LedgerLikho works in 30 seconds</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close walkthrough"
          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-[#111827] hover:bg-white/80 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Interactive 3-Step Tabs & Friendly Explanation */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-1.5 p-1 bg-[#F1F4F9] rounded-xl overflow-x-auto">
              {WALKTHROUGH_STEPS.map((item, idx) => (
                <button
                  key={item.number}
                  type="button"
                  onClick={() => setStepIndex(idx)}
                  className={`min-h-[40px] flex-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    idx === stepIndex
                      ? 'bg-white text-[#4338CA]'
                      : 'text-slate-600 hover:text-[#111827]'
                  }`}
                >
                  {item.tabLabel}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="text-lg font-bold text-[#111827]">{step.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{step.body}</p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F6F8FB] border border-slate-200/80 text-xs text-slate-700 leading-relaxed flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
              <span>{step.tip}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Back
              </button>
              {stepIndex < WALKTHROUGH_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(WALKTHROUGH_STEPS.length - 1, i + 1))}
                  className="min-h-[40px] inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] rounded-xl hover:bg-indigo-100 cursor-pointer"
                >
                  Next step
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onTryFirstScenario();
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Try Scenario 1 now
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <span className="text-xs font-mono tabular-nums text-slate-500">
              Step {stepIndex + 1} of {WALKTHROUGH_STEPS.length}
            </span>
          </div>
        </div>

        {/* Right: Editorial Warehouse-to-Ledger Illustration */}
        <div className="lg:col-span-5 rounded-xl overflow-hidden border border-slate-200/80 bg-[#F6F8FB] flex items-center justify-center min-h-[180px]">
          {!imgFailed ? (
            <img
              src={WAREHOUSE_ART_URL}
              alt="Editorial illustration connecting corrugated warehouse shipments to a verified digital ledger checklist"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="p-6 text-center space-y-1">
              <div className="text-sm font-semibold text-[#4338CA]">Warehouse → Verified Ledger</div>
              <div className="text-xs text-slate-500">
                Every rupee checked against physical receipts and supplier master records
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

interface GlossaryItem {
  term: string;
  fullName: string;
  explanation: string;
}

const FINANCE_GLOSSARY: GlossaryItem[] = [
  {
    term: 'GRN',
    fullName: 'Goods Receipt Note',
    explanation:
      'Your own warehouse receiving slip proving how many cartons physically arrived and passed quality inspection. Only accepted GRN units are payable.',
  },
  {
    term: 'UTR',
    fullName: 'Unique Transaction Reference',
    explanation:
      'The official Indian bank transfer ID (NEFT/RTGS) confirming money actually settled to a supplier bank account.',
  },
  {
    term: 'GSTR-2B',
    fullName: 'GST Purchase Register',
    explanation:
      'An auto-drafted Indian tax filing showing invoices a supplier reported to the tax portal. It proves the supplier filed a bill—not that your warehouse accepted the goods.',
  },
  {
    term: 'IFSC',
    fullName: 'Indian Financial System Code',
    explanation:
      'An 11-character code identifying a specific Indian bank branch for NEFT/RTGS payments. Always verified against the supplier master.',
  },
  {
    term: 'Paise',
    fullName: 'Integer Paise Math (₹1 = 100 paise)',
    explanation:
      'LedgerLikho calculates all subtotals, 18% GST, and disputed balances in whole-number paise so floating-point rounding errors can never creep into bookkeeping.',
  },
];

export const PlainEnglishGlossary: React.FC = () => {
  const [selectedTerm, setSelectedTerm] = useState<string | null>(null);

  const activeItem = FINANCE_GLOSSARY.find((item) => item.term === selectedTerm);

  return (
    <section
      aria-label="Plain-English bookkeeping glossary"
      className="border border-slate-200/90 rounded-2xl bg-white p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
          <HelpCircle className="w-4 h-4 text-[#4338CA] shrink-0" />
          <span>New to Indian AP terms? Tap any term for a plain-English explanation:</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {FINANCE_GLOSSARY.map((item) => {
            const isOpen = selectedTerm === item.term;
            return (
              <button
                key={item.term}
                type="button"
                onClick={() => setSelectedTerm(isOpen ? null : item.term)}
                aria-expanded={isOpen}
                className={`min-h-[36px] px-3 py-1 text-xs font-mono font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isOpen
                    ? 'bg-[#4338CA] text-white border-[#4338CA]'
                    : 'bg-[#F6F8FB] text-slate-700 border-slate-200 hover:border-[#4338CA] hover:text-[#4338CA]'
                }`}
              >
                {item.term}
              </button>
            );
          })}
        </div>
      </div>

      {activeItem && (
        <div className="p-3.5 rounded-xl bg-[#EEF2FF]/60 border border-[#C7D2FE]/80 text-xs sm:text-sm text-slate-700 leading-relaxed flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <span className="font-bold text-[#3730A3]">
              {activeItem.term} ({activeItem.fullName}):{' '}
            </span>
            {activeItem.explanation}
          </div>
          <button
            type="button"
            onClick={() => setSelectedTerm(null)}
            className="text-xs font-semibold text-[#4338CA] hover:text-[#3730A3] underline underline-offset-4 whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
          >
            Hide
          </button>
        </div>
      )}
    </section>
  );
};
