// Gregorian months carrying the bulk of Ramadan/Lebaran spending; a bundled table, no network.
export const RAMADAN_SEASON: Record<number, number[]> = {
    2024: [3, 4],
    2025: [3],
    2026: [2, 3],
    2027: [2, 3],
    2028: [1, 2],
    2029: [1, 2],
    2030: [1, 2, 12],
    2031: [1, 12],
    2032: [1, 11, 12],
};

const MONTH_NAMES = [
    '', 'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

// A month averaging this multiple of the overall monthly average counts as a personal spike.
export const SEASONAL_RATIO = 1.25;
// Below this much history the learned signal isn't trusted — Hijri prior only, no numbers quoted.
export const MIN_MONTHS_FOR_LEARNING = 12;
// Clamped so one wild historical month can't switch the anomaly detector off entirely.
const MAX_MULTIPLIER = 2.0;
const HIJRI_ONLY_MULTIPLIER = 1.4; // modest prior when we only have the calendar, not the history

interface SnapshotRow {
    yearMonth?: string;
    expense?: number;
}

interface MonthStats {
    sum: number;
    samples: number;
    avg: number;
    ratio: number;
}

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
export const monthName = (m: number): string => MONTH_NAMES[m] || '';

export const hijriSeasonMonths = (year: number): number[] => RAMADAN_SEASON[year] || [];
export const isHijriSeasonMonth = (year: number, monthNum: number): boolean => hijriSeasonMonths(year).includes(monthNum);

export const monthlyProfile = (
    snapshots: SnapshotRow[] | null | undefined,
    excludeYm: string | null = null,
): { baseline: number, byMonth: Record<string, MonthStats>, sampleMonths: number } => {
    const rows = (snapshots || []).filter(s =>
        s && Number(s.expense) > 0 && s.yearMonth && s.yearMonth !== excludeYm);
    if (rows.length === 0) return { baseline: 0, byMonth: {}, sampleMonths: 0 };

    const baseline = rows.reduce((a, s) => a + Number(s.expense), 0) / rows.length;
    const byMonth: Record<string, MonthStats> = {};
    for (const s of rows) {
        const m = Number(String(s.yearMonth).slice(5, 7));
        if (!m) continue;
        // avg and ratio are filled by the loop below, so every reader can count on them.
        if (!byMonth[m]) byMonth[m] = { sum: 0, samples: 0 } as MonthStats;
        byMonth[m].sum += Number(s.expense);
        byMonth[m].samples++;
    }
    for (const m of Object.keys(byMonth)) {
        const b = byMonth[m];
        b.avg = b.sum / b.samples;
        b.ratio = baseline > 0 ? b.avg / baseline : 1;
    }
    return { baseline, byMonth, sampleMonths: rows.length };
};

export const seasonalContext = (
    snapshots: SnapshotRow[] | null | undefined,
    year: number,
    monthNum: number,
    excludeYm: string | null = null,
) => {
    const { byMonth, sampleMonths } = monthlyProfile(snapshots, excludeYm);
    const hijri = isHijriSeasonMonth(year, monthNum);

    const learnedTrusted = sampleMonths >= 6; // need at least a half-year baseline
    const bucket = byMonth[monthNum];
    const learnedSpike = learnedTrusted && bucket && bucket.ratio >= SEASONAL_RATIO;

    if (learnedSpike) {
        return {
            isSeasonal: true,
            ratio: Math.round(bucket.ratio * 100) / 100,
            multiplier: clamp(bucket.ratio, SEASONAL_RATIO, MAX_MULTIPLIER),
            source: hijri ? 'both' : 'history',
            label: hijri ? 'Ramadan / Lebaran season' : `your usual ${monthName(monthNum)} spike`,
        };
    }

    if (hijri) {
        return {
            isSeasonal: true,
            ratio: bucket ? Math.round(bucket.ratio * 100) / 100 : null,
            multiplier: HIJRI_ONLY_MULTIPLIER,
            source: 'hijri',
            label: 'Ramadan / Lebaran season',
        };
    }

    return { isSeasonal: false, ratio: null, multiplier: 1, source: 'none', label: '' };
};

// The season moves about eleven days a year, so its past months are found on the calendar, not by month number.
const pastSeasonRose = (snapshots: SnapshotRow[] | null | undefined, excludeYm: string): boolean => {
    const { baseline, sampleMonths } = monthlyProfile(snapshots, excludeYm);
    const past = (snapshots || [])
        .filter(s => s?.yearMonth && s.yearMonth !== excludeYm && Number(s.expense) > 0
            && isHijriSeasonMonth(Number(s.yearMonth.slice(0, 4)), Number(s.yearMonth.slice(5, 7))))
        .map(s => Number(s.expense));
    if (!past.length || sampleMonths < 6) return false;
    return past.reduce((a, b) => a + b, 0) / past.length >= baseline * SEASONAL_RATIO;
};

export const lookAhead = (
    snapshots: SnapshotRow[] | null | undefined,
    nowYm: { year: number, month: number },
    horizon = 2,
    // Off, a season counts only when the user's own past figures rose in it.
    { calendar = true }: { calendar?: boolean } = {},
) => {
    const currentYm = `${nowYm.year}-${String(nowYm.month).padStart(2, '0')}`;
    const { baseline, byMonth, sampleMonths } = monthlyProfile(snapshots, currentYm);
    const coldStart = sampleMonths < MIN_MONTHS_FOR_LEARNING;

    for (let ahead = 1; ahead <= horizon; ahead++) {
        const idx = (nowYm.month - 1) + ahead;
        const monthNum = (idx % 12) + 1;
        const year = nowYm.year + Math.floor(idx / 12);

        const ctx = seasonalContext(snapshots, year, monthNum, currentYm);
        if (!ctx.isSeasonal) continue;
        const ownRise = ctx.source !== 'hijri' || pastSeasonRose(snapshots, currentYm);
        if (!ownRise && !calendar) continue;

        const bucket = byMonth[monthNum];
        // Only quote a number with a full year of history and a learned read for this month.
        const canQuote = !coldStart && bucket && ctx.source !== 'hijri' && baseline > 0;
        const expectedExtra = canQuote ? Math.round(baseline * (bucket.ratio - 1)) : null;

        return {
            monthNum,
            monthName: monthName(monthNum),
            year,
            monthsAway: ahead,
            ratio: ctx.ratio,
            source: ctx.source,
            ownRise,
            coldStart,
            baseline: Math.round(baseline),
            expectedExtra,
            suggestedSetAside: expectedExtra,
            label: ctx.label,
        };
    }
    return null;
};
