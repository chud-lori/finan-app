// One pass over the period's expenses, nothing stored. Keys strip filler; recurring keys raw.
import type { MlTransaction } from './types';
import { merchantKey } from '../../helpers/merchantKey';
import { toCents } from '../../helpers/toCents';

const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;
const MIN_TXNS = 2; // one purchase is not a spending pattern

export interface MerchantGroup {
  key: string;
  total: number;
  count: number;
  txIds: string[];
  categories: Map<string, number>;
  lastDate: string | null;
}

const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

// The category the merchant mostly sits in: one stray re-tag shouldn't rename it.
const dominantCategory = (counts: Map<string, number>): string => {
  let best = '', bestN = 0;
  for (const [category, n] of counts) {
    if (n > bestN) { best = category; bestN = n; }
  }
  return best;
};

const topMerchants = (
  transactions: MlTransaction[],
  opts: { limit?: number, savingsCategories?: Set<string> | string[] | null } = {},
) => {
  const empty = { merchants: [], oneOff: null, total: 0, merchantCount: 0 };
  if (!Array.isArray(transactions) || transactions.length === 0) return empty;

  const requested = Number(opts.limit);
  const limit = Number.isFinite(requested) && requested > 0
    ? Math.min(Math.floor(requested), MAX_LIMIT)
    : DEFAULT_LIMIT;

  // Savings outflow is money moved, not spent.
  const savings = opts.savingsCategories instanceof Set
    ? opts.savingsCategories
    : new Set(opts.savingsCategories || []);

  const spend = transactions.filter(t =>
    (t.type || 'expense') === 'expense' &&
    Number(t.amount) > 0 &&
    !savings.has(String(t.category || '').toLowerCase().trim()));
  if (spend.length === 0) return empty;

  const groups = new Map<string, MerchantGroup>();
  for (const tx of spend) {
    const key = merchantKey(tx.description, { stripFiller: true }) || 'no description';
    let g = groups.get(key);
    if (!g) {
      g = { key, total: 0, count: 0, txIds: [], categories: new Map(), lastDate: null };
      groups.set(key, g);
    }
    g.total += Number(tx.amount);
    g.count += 1;
    if (tx.id != null) g.txIds.push(String(tx.id));
    const category = tx.category || '';
    g.categories.set(category, (g.categories.get(category) || 0) + 1);
    if (tx.date && (!g.lastDate || tx.date > g.lastDate)) g.lastDate = tx.date;
  }

  // Share is of the whole non-savings spend, so a row's % survives cutting the list.
  const total = toCents(spend.reduce((s, t) => s + Number(t.amount), 0));

  const repeat: MerchantGroup[] = [];
  const singles: MerchantGroup[] = [];
  for (const g of groups.values()) (g.count >= MIN_TXNS ? repeat : singles).push(g);

  repeat.sort((a, b) => b.total - a.total);

  const merchants = repeat.slice(0, limit).map(g => ({
    key:      g.key,
    total:    toCents(g.total),
    count:    g.count,
    share:    pct(g.total, total),
    avg:      toCents(g.total / g.count),
    category: dominantCategory(g.categories),
    lastDate: g.lastDate,
    txIds:    g.txIds,
  }));

  const oneOffTotal = singles.reduce((s, g) => s + g.total, 0);
  const oneOff = singles.length > 0 ? {
    count: singles.length,
    total: toCents(oneOffTotal),
    share: pct(oneOffTotal, total),
    txIds: singles.flatMap(g => g.txIds),
  } : null;

  return { merchants, oneOff, total, merchantCount: repeat.length };
};

export { topMerchants, DEFAULT_LIMIT, MAX_LIMIT, MIN_TXNS };
