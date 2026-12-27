import { KEYWORD_RULES } from './keywords';

const NGRAM_MIN = 2;
const NGRAM_MAX = 4;
const SIM_THRESHOLD = 0.4;
// Savings are left out of spending, so a wrong guess there changes the user's totals.
const SAVINGS_THRESHOLD = 0.75;
// Every single letter and 43% of letter pairs sit inside some keyword, so a shorter query is answered by insertion order rather than by its text.
const MIN_SUBSTRING_QUERY = 4;

// Mirrors sklearn analyzer="char_wb": pad each word with spaces, then n-gram inside the padded word.
const charWbNgrams = (text: string): string[] => {
  const out: string[] = [];
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    const padded = ` ${word} `;
    for (let n = NGRAM_MIN; n <= NGRAM_MAX; n++) {
      if (padded.length < n) continue;
      for (let i = 0; i <= padded.length - n; i++) {
        out.push(padded.slice(i, i + n));
      }
    }
  }
  return out;
};

const counts = (arr: string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const g of arr) m.set(g, (m.get(g) || 0) + 1);
  return m;
};

const _corpus: Array<{ group: string; keyword: string; tf: Map<string, number>; vec?: Map<string, number> }> = [];
for (const [group, kws] of Object.entries(KEYWORD_RULES)) {
  for (const kw of kws) _corpus.push({ group, keyword: kw, tf: counts(charWbNgrams(kw)) });
}

const _df = new Map<string, number>();
for (const { tf } of _corpus) {
  for (const gram of tf.keys()) _df.set(gram, (_df.get(gram) || 0) + 1);
}

// IDF: sklearn TfidfVectorizer default (smooth_idf=True) ⇒ idf = ln((1+N)/(1+df)) + 1
const _N = _corpus.length;
const _idf = new Map<string, number>();
for (const [gram, df] of _df) _idf.set(gram, Math.log((1 + _N) / (1 + df)) + 1);

const buildTfidfVec = (tf: Map<string, number>): Map<string, number> => {
  const vec = new Map<string, number>();
  let sumSq = 0;
  for (const [gram, cnt] of tf) {
    const idf = _idf.get(gram);
    if (!idf) continue;          // unknown gram → ignored (matches sklearn .transform)
    const w = cnt * idf;
    vec.set(gram, w);
    sumSq += w * w;
  }
  if (sumSq === 0) return vec;
  const norm = Math.sqrt(sumSq);
  for (const [g, w] of vec) vec.set(g, w / norm);
  return vec;
};

for (const entry of _corpus) entry.vec = buildTfidfVec(entry.tf);

// Both vectors are L2-normalised, so cosine similarity is just the dot product.
const cosine = (a: Map<string, number>, b: Map<string, number>): number => {
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [g, w] of smaller) {
    const wb = larger.get(g);
    if (wb !== undefined) dot += w * wb;
  }
  return dot;
};

// Turns "Pet-food" into " pet food ", so a phrase can be looked up as whole words.
export const asWords = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

export const classify = (name: unknown): { group: string; confidence: number } => {
  if (!name || typeof name !== 'string') return { group: 'other', confidence: 0.0 };
  const norm = name.toLowerCase().trim();
  if (!norm) return { group: 'other', confidence: 0.0 };

  for (const [group, kws] of Object.entries(KEYWORD_RULES)) {
    if (kws.includes(norm)) return { group, confidence: 1.0 };
  }

  // Whole words only: "haircut" holds "air" and "party" holds "art". The longest match is the most specific.
  const words = asWords(norm);
  let match = { group: '', length: 0 };
  for (const [group, kws] of Object.entries(KEYWORD_RULES)) {
    for (const kw of kws) {
      if (norm.length >= MIN_SUBSTRING_QUERY && ` ${kw}`.includes(` ${norm}`)) return { group, confidence: 0.9 };
      if (kw.length > match.length && words.includes(` ${kw} `)) match = { group, length: kw.length };
    }
  }
  if (match.length) return { group: match.group, confidence: 0.9 };

  const queryVec = buildTfidfVec(counts(charWbNgrams(norm)));
  if (queryVec.size === 0) return { group: 'other', confidence: 0.0 };

  const groupScores: Record<string, number> = {};
  for (const entry of _corpus) {
    const sim = cosine(queryVec, entry.vec || new Map<string, number>());
    if (sim > (groupScores[entry.group] ?? 0)) groupScores[entry.group] = sim;
  }
  let bestGroup = 'other';
  let bestScore = 0;
  for (const [g, s] of Object.entries(groupScores)) {
    if (s > bestScore) { bestGroup = g; bestScore = s; }
  }
  if (bestScore > (bestGroup === 'savings' ? SAVINGS_THRESHOLD : SIM_THRESHOLD)) {
    // Match Python's rounding: round to 3 decimal places
    return { group: bestGroup, confidence: Math.round(bestScore * 1000) / 1000 };
  }

  return { group: 'other', confidence: 0.0 };
};

export const classifyBatch = (names?: string[]) =>
  (names || []).map((name) => ({ category: name, ...classify(name) }));
