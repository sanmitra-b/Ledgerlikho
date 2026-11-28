import React, { useState } from 'react';
import {
  ArrowRight,
  BookCheck,
  Building2,
  CheckCircle2,
  FileUp,
  Gauge,
  Info,
  Lock,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { PLAIN_LANGUAGE_ROLE_SUMMARY } from '../lib/investigationSummary';
import { LedgerLikhoIcon } from './LedgerLikhoIcon';

const WAREHOUSE_ART_URL = '/src/assets/images/warehouse_to_ledger_1795845429648.jpg';

interface AboutViewProps {
  onNavigateTab?: (tab: 'demo' | 'review' | 'books' | 'business' | 'samples') => void;
}

const CLIENT_WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Upload Any Supplier Bill',
    description:
      'Drop a PDF, scan, or phone photo. LedgerLikho reads vendor details, invoice numbers, quantities, GST, and remit-to bank instructions automatically.',
    Icon: FileUp,
  },
  {
    step: '02',
    title: 'Verify Against Your Books',
    description:
      'Every number is cross-checked against your Supplier Master, Purchase Orders, Warehouse Receipts (GRNs), and prior UTR bank settlements in exact paise.',
    Icon: BookCheck,
  },
  {
    step: '03',
    title: 'Spot Risks Before Payout',
    description:
      'Immediately flags duplicate bills, unverified bank changes, warehouse rejections, and partial-delivery overbilling with exact rupee amounts in dispute.',
    Icon: ShieldAlert,
  },
  {
    step: '04',
    title: 'Keep Humans in Charge',
    description:
      'Your bookkeeper approves, holds, or overrides with a clear audit trail. LedgerLikho never sends bank transfers or messages suppliers on its own.',
    Icon: UserCheck,
  },
];

const RISKS_CAUGHT = [
  {
    title: 'Duplicate payments under renamed bill numbers',
    detail:
      'Traces delivery slips, GRNs, and prior UTR settlements even when a supplier resubmits an invoice with slightly different punctuation.',
  },
  {
    title: 'Unverified supplier bank-account changes',
    detail:
      'Masks account numbers to the last 4 digits and holds payment unless an independently verified callback record approves the new account.',
  },
  {
    title: 'Billing for warehouse-rejected stock',
    detail:
      'Distinguishes supplier delivery slips and GSTR-2B tax filings from your own warehouse QA acceptance records (GRNs).',
  },
  {
    title: 'Cumulative partial-shipment overbilling',
    detail:
      'Tracks accepted cartons across multiple partial GRNs minus prior billed quantities so you never pay twice for the same shipment.',
  },
  {
    title: 'Honest handling of missing paperwork',
    detail:
      'When a warehouse receipt or supplier record is simply missing, LedgerLikho tells you exactly which record is needed instead of guessing fraud.',
  },
];

const TEAM_ONBOARDING_STEPS = [
  {
    label: 'Invite-only Google Sign-In',
    detail:
      'Each company workspace is strictly isolated—only invited teammates can view your bills, books, or approval history.',
  },
  {
    label: 'Guided CSV Book Import',
    detail:
      'Upload your own Suppliers, Purchase Orders, and Warehouse Receipts via CSV with instant validation previews before saving.',
  },
  {
    label: 'Private Invoice Storage & Shared Approvals',
    detail:
      'Original PDFs and images stay private to your company, and teammates can reopen bills and verify who approved each payout.',
  },
];

const GOOGLE_PRODUCTS_USED = [
  {
    stage: 'Build',
    product: 'Google AI Studio',
    role: 'Early prototype, prompt and schema work',
  },
  {
    stage: 'Read',
    product: 'Gemini API (Gemini 4 Hydrogen)',
    role: 'Invoice PDF or image to structured JSON',
  },
  {
    stage: 'Sign in',
    product: 'Google Identity Services',
    role: 'Invite-only company sign-in, token verified on the server',
  },
  {
    stage: 'Store',
    product: 'Cloud SQL for PostgreSQL, Cloud Storage',
    role: 'Books and audit history; original invoice files',
  },
  {
    stage: 'Protect',
    product: 'Secret Manager, Cloud IAM',
    role: 'No keys in code; narrowly scoped service account',
  },
  {
    stage: 'Ship',
    product: 'Cloud Build, Artifact Registry, Cloud Run',
    role: 'Container build and hosting in Mumbai (asia-south1)',
  },
];

const MODEL_BENCHMARK_ROWS = [
  {
    invoice: 'MP-041',
    source: 'Bundled',
    scenario: 'Duplicate paid delivery (₹23,600)',
    verdict: 'Hold — delivery already paid',
    hydrogenMs: '7.2 s',
    neonMs: '7.3 s',
  },
  {
    invoice: 'MP-043',
    source: 'Bundled',
    scenario: 'Genuine 2nd delivery on PO-7001 (₹23,600)',
    verdict: 'Ready for payment batch',
    hydrogenMs: '5.4 s',
    neonMs: '21.4 s',
  },
  {
    invoice: 'BST-209',
    source: 'Bundled',
    scenario: 'Unverified bank account change (₹48,380)',
    verdict: 'Hold — bank change unverified',
    hydrogenMs: '4.6 s',
    neonMs: '10.5 s',
  },
  {
    invoice: 'MP-2026-043X',
    source: 'Unseen',
    scenario: 'Custom 2-column tax invoice layout (₹23,600)',
    verdict: 'Ready for payment batch',
    hydrogenMs: '5.1 s',
    neonMs: '11.9 s',
  },
  {
    invoice: 'MP-099',
    source: 'Unseen',
    scenario: 'Custom layout with missing delivery ref (₹23,600)',
    verdict: 'Needs evidence',
    hydrogenMs: '4.9 s',
    neonMs: '8.5 s',
  },
];

const BENCHMARK_PLAIN_TERMS = [
  {
    term: 'Bundled invoices',
    meaning:
      'The built-in sample PDFs that come with the app (MP-041, MP-043, BST-209).',
  },
  {
    term: 'Unseen invoices',
    meaning:
      'Brand-new custom PDFs we created with completely different layouts that the app had never seen before (including one missing a delivery reference to test if the app flags missing evidence).',
  },
  {
    term: 'Median speed',
    meaning:
      'The middle wait time across all 5 invoices, so one unusually slow or fast run does not distort the typical experience.',
  },
  {
    term: 'Field & verdict accuracy',
    meaning:
      'Whether Gemini extracted the exact invoice number, rupee total, and delivery reference—and whether LedgerLikho produced the right payment decision.',
  },
];

export const AboutView: React.FC<AboutViewProps> = ({ onNavigateTab }) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Editorial About Header */}
      <div className="border border-slate-200/90 rounded-2xl bg-white overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-center space-y-2.5">
            <div className="flex items-center gap-2.5">
              <LedgerLikhoIcon size="md" />
              <div className="text-xs font-medium text-[#4338CA]">
                About LedgerLikho · Powered by Google’s Frontier Models
              </div>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
              Verify Every Supplier Invoice Before Money Leaves Your Bank.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              LedgerLikho reads incoming supplier invoices with AI and verifies them against your POs, warehouse GRNs, past payments, and trusted bank records in exact rupee—catching duplicate payouts, bank swaps, and overbilling before Friday’s payment batch goes out.
            </p>
            <div className="pt-1">
              <div className="rounded-xl border border-[#C7D2FE]/80 bg-[#EEF2FF]/60 px-3.5 py-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                <span className="font-semibold text-[#111827]">Stop Costly Payout Leaks:</span>{' '}
                Automatically catches duplicate deliveries under tweaked invoice numbers, unverified bank-account changes, warehouse-rejected stock, and partial-shipment overbilling.
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#F6F8FB] border-t lg:border-t-0 lg:border-l border-slate-200/80 min-h-[190px] flex items-center justify-center">
            {!imgFailed ? (
              <img
                src={WAREHOUSE_ART_URL}
                alt="Illustration showing warehouse carton deliveries verified against digital ledger checks"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="p-6 text-center text-xs text-slate-500">
                Warehouse Receipts → Deterministic Paise Checks → Human Approval
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Client-Friendly Workflow & Value Guide */}
      <section
        aria-labelledby="client-workflow-heading"
        className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-7 space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-mono font-semibold text-[#4338CA]">
              Built for Finance Teams & Bookkeepers
            </div>
            <h3
              id="client-workflow-heading"
              className="text-lg sm:text-xl font-bold text-[#111827] tracking-tight"
            >
              How LedgerLikho works
            </h3>
          </div>
          {onNavigateTab && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigateTab('demo')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] rounded-xl hover:bg-[#3730A3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Try demo
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('business')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] border border-[#C7D2FE] rounded-xl hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                Open Business workspace
              </button>
            </div>
          )}
        </div>

        {/* 4-Step Client Workflow */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {CLIENT_WORKFLOW_STEPS.map(({ step, title, description, Icon }) => (
            <div
              key={step}
              className="rounded-xl bg-[#F6F8FB] border border-slate-200/80 p-4 space-y-2.5 flex flex-col"
            >
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] text-[#4338CA] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-xs font-mono font-semibold text-slate-400">
                  Step {step}
                </span>
              </div>
              <h4 className="text-sm font-bold text-[#111827]">{title}</h4>
              <p className="text-xs text-slate-600 leading-relaxed">{description}</p>
            </div>
          ))}
        </div>

        {/* Two-Column Client Safeguards & Onboarding Guide */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-slate-200/80">
          <div className="lg:col-span-7 space-y-3">
            <h4 className="text-sm font-bold text-[#111827]">
              Five Everyday Billing Risks Caught Before Money Leaves Your Account
            </h4>
            <ul className="space-y-2.5">
              {RISKS_CAUGHT.map((item) => (
                <li key={item.title} className="flex items-start gap-2.5 text-xs sm:text-sm">
                  <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-[#111827]">{item.title}: </span>
                    <span className="text-slate-600">{item.detail}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 rounded-xl bg-[#EEF2FF]/60 border border-[#C7D2FE]/90 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#3730A3]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Using LedgerLikho With Your Own Company</span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              The public demo lets anyone test real-world scenarios safely. When your finance team is ready to verify your own supplier bills, switch to the{' '}
              <span className="font-semibold text-[#111827]">Business</span> workspace:
            </p>
            <div className="space-y-2.5">
              {TEAM_ONBOARDING_STEPS.map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg bg-white/90 border border-[#C7D2FE]/70 p-3 space-y-0.5"
                >
                  <div className="text-xs font-bold text-[#111827]">{item.label}</div>
                  <div className="text-xs text-slate-600 leading-relaxed">{item.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Google Cloud & AI Products Used */}
      <section
        aria-labelledby="google-stack-heading"
        className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-7 space-y-5"
      >
        <div className="space-y-1">
          <div className="text-xs font-mono font-semibold text-[#4338CA]">
            Google Cloud &amp; Gemini Stack
          </div>
          <h3
            id="google-stack-heading"
            className="text-lg sm:text-xl font-bold text-[#111827] tracking-tight"
          >
            Google products powering LedgerLikho
          </h3>
        </div>

        <div className="space-y-2.5">
          {GOOGLE_PRODUCTS_USED.map((item) => (
            <div
              key={item.stage}
              className="grid grid-cols-1 sm:grid-cols-12 items-baseline gap-1.5 sm:gap-4 rounded-xl bg-[#F6F8FB] border border-slate-200/80 px-4 py-3"
            >
              <div className="sm:col-span-2 text-xs font-mono font-semibold text-[#4338CA]">
                {item.stage}
              </div>
              <div className="sm:col-span-5 text-sm font-bold text-[#111827]">
                {item.product}
              </div>
              <div className="sm:col-span-5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                {item.role}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Measured Model Comparison: Gemini 4 Hydrogen vs Gemini 4 Neon */}
      <section
        aria-labelledby="model-benchmark-heading"
        className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-7 space-y-6"
      >
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#4338CA]">
            <Gauge className="w-3.5 h-3.5" />
            <span>Measured Live Benchmark · 28 November 2026</span>
          </div>
          <h3
            id="model-benchmark-heading"
            className="text-lg sm:text-xl font-bold text-[#111827] tracking-tight"
          >
            Gemini 4 Hydrogen vs. Gemini 4 Neon
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
            <span className="font-medium text-[#111827]">{PLAIN_LANGUAGE_ROLE_SUMMARY}</span>{' '}
            Because accounting rules run in deterministic code (~5 ms), we tested both Gemini models side by side on the exact same 5 invoices to compare extraction accuracy and speed.
          </p>
        </div>

        {/* Side-by-Side Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#ECFDF5]/70 border border-[#A7F3D0] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#111827]">Gemini 4 Hydrogen</div>
              <span className="px-2.5 py-0.5 text-[11px] font-semibold text-[#065F46] bg-white border border-[#A7F3D0] rounded-md">
                2× faster · Recommended for live review
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <div className="text-[11px] text-slate-600">Accuracy</div>
                <div className="text-lg font-mono font-bold text-[#065F46]">5 / 5</div>
                <div className="text-[11px] text-slate-500">100% fields & verdicts</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-600">Median speed</div>
                <div className="text-lg font-mono font-bold text-[#111827]">5.1 s</div>
                <div className="text-[11px] text-slate-500">Range 4.6–7.2 s</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-600">Failed runs</div>
                <div className="text-lg font-mono font-bold text-[#111827]">0</div>
                <div className="text-[11px] text-slate-500">5 of 5 completed</div>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#F6F8FB] border border-slate-200/90 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#111827]">Gemini 4 Neon</div>
              <span className="px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-md">
                Same accuracy · Slower response
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <div className="text-[11px] text-slate-600">Accuracy</div>
                <div className="text-lg font-mono font-bold text-[#111827]">5 / 5</div>
                <div className="text-[11px] text-slate-500">100% fields & verdicts</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-600">Median speed</div>
                <div className="text-lg font-mono font-bold text-[#111827]">10.5 s</div>
                <div className="text-[11px] text-slate-500">Range 7.3–21.4 s</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-600">Failed runs</div>
                <div className="text-lg font-mono font-bold text-[#111827]">0</div>
                <div className="text-[11px] text-slate-500">5 of 5 completed</div>
              </div>
            </div>
          </div>
        </div>

        {/* Per-Invoice Results Table */}
        <div className="overflow-x-auto border border-slate-200/90 rounded-xl">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-[#F1F4F9] border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Invoice</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Test Case</th>
                <th className="py-3 px-4">Verdict (Both Models)</th>
                <th className="py-3 px-4 text-right">Hydrogen</th>
                <th className="py-3 px-4 text-right">Neon</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {MODEL_BENCHMARK_ROWS.map((row) => (
                <tr key={row.invoice} className="bg-white hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono font-semibold text-[#111827] whitespace-nowrap">
                    {row.invoice}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                        row.source === 'Unseen'
                          ? 'text-[#4338CA] bg-[#EEF2FF] border-[#C7D2FE]'
                          : 'text-slate-700 bg-slate-100 border-slate-200'
                      }`}
                    >
                      {row.source}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{row.scenario}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#065F46]">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {row.verdict}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#065F46] whitespace-nowrap">
                    {row.hydrogenMs}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {row.neonMs}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Plain-English Jargon Explainer */}
        <div className="rounded-xl bg-[#F6F8FB] border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#111827]">
            <Info className="w-4 h-4 text-[#4338CA] shrink-0" />
            <span>What these terms mean in plain English</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {BENCHMARK_PLAIN_TERMS.map((item) => (
              <div
                key={item.term}
                className="rounded-lg bg-white border border-slate-200/80 p-3 space-y-0.5"
              >
                <div className="font-semibold text-[#111827]">{item.term}</div>
                <p className="text-slate-600 leading-relaxed">{item.meaning}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Four Trust Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
        <section className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-2">
          <div className="text-xs font-mono font-semibold text-[#4338CA]">01. Document Reading</div>
          <h3 className="text-base font-bold text-[#111827]">What AI Reads (Untrusted Input)</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Reads PDF, PNG, or JPEG invoices into structured fields and evidence snippets. Invoice text is always treated as an untrusted claim—never as proof of a bank change or delivery.
          </p>
        </section>

        <section className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-2">
          <div className="text-xs font-mono font-semibold text-[#4338CA]">02. Ground Truth</div>
          <h3 className="text-base font-bold text-[#111827]">Which Records LedgerLikho Trusts</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Checks invoices strictly against your own books: approved suppliers, verified bank details, POs, warehouse GRNs, and past UTR payments. Tax filings alone never count as goods received.
          </p>
        </section>

        <section className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-2">
          <div className="text-xs font-mono font-semibold text-[#4338CA]">03. Exact Math</div>
          <h3 className="text-base font-bold text-[#111827]">How Recommendations Are Calculated</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Runs all checks in exact integer paise to prevent rounding drift across tax and partial deliveries. Proven risks or missing proof block payout; an invoice is marked Ready only when every check passes.
          </p>
        </section>

        <section className="border border-slate-200/90 rounded-2xl bg-white p-5 sm:p-6 space-y-2">
          <div className="text-xs font-mono font-semibold text-[#4338CA]">04. Human Governance</div>
          <h3 className="text-base font-bold text-[#111827]">
            Clear Audit Trail &amp; Stale-Approval Protection
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Reviewers approve, hold, or override (with a required reason), logged separately from system recommendations. If underlying GRNs or bank records change later, old approvals are automatically marked <span className="font-medium text-[#111827]">Superseded</span>.
          </p>
        </section>
      </div>
    </div>
  );
};
