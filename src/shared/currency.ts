/**
 * All monetary logic in Ledgerly uses integer paise (1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point rounding drift.
 */

export function rupeesToPaise(rupees: number | null | undefined): number | null {
  if (rupees === null || rupees === undefined || !Number.isFinite(rupees)) {
    return null;
  }
  return Math.round(rupees * 100);
}

export function formatIndianRupeesFromPaise(
  paise: number | null | undefined,
  options?: { showDecimals?: boolean }
): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) {
    return '—';
  }
  const isNegative = paise < 0;
  const absPaise = Math.abs(Math.trunc(paise));
  const wholeRupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;

  const formattedWhole = wholeRupees.toLocaleString('en-IN');
  const hasSubRupee = remainderPaise !== 0;
  const showDecimals = options?.showDecimals ?? hasSubRupee;

  const sign = isNegative ? '-' : '';
  if (showDecimals) {
    return `${sign}₹${formattedWhole}.${String(remainderPaise).padStart(2, '0')}`;
  }
  return `${sign}₹${formattedWhole}`;
}

export function formatPlainInrForPdf(paise: number): string {
  const absPaise = Math.abs(Math.trunc(paise));
  const wholeRupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;
  return `INR ${wholeRupees.toLocaleString('en-IN')}.${String(remainderPaise).padStart(2, '0')}`;
}
