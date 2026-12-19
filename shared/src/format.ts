export type ValueFormat = 'number' | 'percent' | 'currency' | 'days';

const LOCALE = 'en-IN';
const CURRENCY = 'INR';

const whole = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const money = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: CURRENCY, maximumFractionDigits: 0 });

/** Lakh and crore, e.g. "₹16,347 Cr". */
function moneyCompact(value: number): string {
  const [divisor, unit] = Math.abs(value) >= 1e7 ? [1e7, ' Cr'] : Math.abs(value) >= 1e5 ? [1e5, ' L'] : [1, ''];
  const scaled = value / divisor;
  return `₹${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: unit && Math.abs(scaled) < 100 ? 1 : 0 }).format(scaled)}${unit}`;
}

export function formatValue(value: number, format: ValueFormat, compact = false): string {
  switch (format) {
    case 'percent': return `${oneDecimal.format(value)}%`;
    case 'days': return `${oneDecimal.format(value)} days`;
    case 'currency': return compact ? moneyCompact(value) : money.format(value);
    case 'number': return whole.format(value);
  }
}

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "2026-03" becomes "Mar 2026"; anything else is returned unchanged. */
export function formatLabel(label: string): string {
  if (/^\d{4}-\d{2}$/.test(label)) return monthName.format(new Date(`${label}-01T00:00:00Z`));
  const quarter = /^(\d{4})-(Q\d)$/.exec(label);
  return quarter ? `${quarter[2]} ${quarter[1]}` : label;
}
