// Coefficient of variation, not absolute size, so a coffee habit and rent are judged on relative swing.

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

const sampleStd = (xs: number[], m: number): number => {
  if (xs.length < 2) return 0;
  const s = xs.reduce((acc, x) => acc + (x - m) ** 2, 0);
  return Math.sqrt(s / (xs.length - 1));
};

export const MIN_MONTHS            = 3;    // fewer active months than this → can't judge stability
export const CV_FIXED             = 0.15; // CV at or below → amounts barely move month to month
export const CV_FLEXIBLE          = 0.35; // CV at or above → amounts swing
export const MAX_FIXED_TX_PER_MONTH = 1.5; // a committed charge posts ~once/month; food is many
export const LUMPY_TX_PER_MONTH     = 2;   // few, big, irregular hits a month → inherently lumpy

export const classifyVolatility = (
  monthlyTotals?: Array<number | null | undefined>,
  txPerMonth?: number | null,
): { volatility: 'fixed' | 'semi' | 'flexible' | 'unknown', cv: number | null } => {
  const series = (monthlyTotals || []).filter(x => Number.isFinite(x) && Number(x) > 0) as number[];
  if (series.length < MIN_MONTHS) return { volatility: 'unknown', cv: null };

  const m = mean(series);
  if (m <= 0) return { volatility: 'unknown', cv: null };

  const cv = sampleStd(series, m) / m;

  let volatility: 'fixed' | 'semi' | 'flexible';
  if (cv <= CV_FIXED && (txPerMonth == null || txPerMonth <= MAX_FIXED_TX_PER_MONTH)) {
    volatility = 'fixed';
  } else if (cv >= CV_FLEXIBLE) {
    volatility = 'flexible';
  } else {
    volatility = 'semi';
  }

  return { volatility, cv: Math.round(cv * 1000) / 1000 };
};
