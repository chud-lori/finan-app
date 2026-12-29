import moment from 'moment-timezone';
import { csvText, readCells, unwrapCell } from './csvReader';
import { MAX_AMOUNT, MAX_CATEGORY_LENGTH, MAX_DESCRIPTION_LENGTH, sanitizeText } from '../dtos/transaction.dto';

// Reads a CSV with columns the user picked. The preview and the import both go through here, so they cannot disagree.
// Columns are known by position only: a name from a file is untrusted and can appear twice.

type Direction = 'income' | 'expense';
type DateOrder = 'dmy' | 'mdy' | 'ymd';
type Row = Record<number, string>;

export interface Table {
    start: number;
    separator: string;
    hasHeader: boolean;
    names: string[];
    /** The cells in a full row. More than the names when every row ends with a separator. */
    width: number;
    sample: string[][];
    /** The first two dates of a line above the table, usually the period it covers. */
    period: string[];
}

const COLUMN_FIELDS = ['date', 'description', 'amount', 'moneyOut', 'moneyIn', 'type', 'category', 'currency'] as const;
const CHOICES = {
    // sign: plus and minus. two: a column each for out and in. words: another column says which. letters: CR or DB beside the amount.
    layout: ['sign', 'two', 'words', 'letters'],
    dateOrder: ['dmy', 'mdy', 'ymd'],
    decimal: ['.', ','],
    minus: ['expense', 'income'],
    blank: ['expense', 'income'],
    signCurrency: ['usd', 'sgd', 'aud', 'cad', 'hkd', 'nzd', 'jpy', 'cny'],
} as const;
const CATEGORY_FIELDS = ['expenseCategory', 'incomeCategory'] as const;

type ColumnField = typeof COLUMN_FIELDS[number];
type ChoiceField = keyof typeof CHOICES;
export type Columns =
    & Record<ColumnField, number | null>
    & { [F in ChoiceField]: typeof CHOICES[F][number] | null }
    & Record<typeof CATEGORY_FIELDS[number], string | null>
    & { years: string | null }; // for dates without one: 2026, or 2025-2026 across New Year

// Bank words read from the account holder's side: credit is money in, debit is money out.
export const INCOME_WORDS = new Set(['income', 'credit', 'cr', 'in', 'deposit', 'pemasukan', 'pendapatan', 'kredit', 'masuk', 'uang masuk', 'dana masuk']);
export const EXPENSE_WORDS = new Set(['', 'expense', 'expenses', 'debit', 'dr', 'db', 'out', 'withdraw', 'withdrawal', 'purchase', 'spending', 'pengeluaran', 'debet', 'keluar', 'uang keluar', 'dana keluar']);

const wordDirection = (raw: string): Direction | 'blank' | null => {
    const word = raw.trim().toLowerCase();
    if (!word) return 'blank';
    if (INCOME_WORDS.has(word) || ['c', 'k', 'h', 'haben', '+'].includes(word)) return 'income';
    return EXPENSE_WORDS.has(word) || ['d', 's', 'soll', '-'].includes(word) ? 'expense' : null;
};

// Fewer than the words above: the K of 45K is not kredit.
const LETTERS: ReadonlyMap<string, Direction> = new Map([
    ['cr', 'income'], ['c', 'income'], ['h', 'income'], ['credit', 'income'], ['kredit', 'income'],
    ['db', 'expense'], ['dr', 'expense'], ['d', 'expense'], ['s', 'expense'], ['debit', 'expense'], ['debet', 'expense'],
]);
const CURRENCY_CODES = new Set(Intl.supportedValuesOf('currency').map((code) => code.toLowerCase()));
// Several currencies share a sign, and then the preferred one or the user settles it.
const CURRENCY_SIGNS: ReadonlyMap<string, readonly string[]> = new Map([
    ['$', ['usd', 'sgd', 'aud', 'cad', 'hkd', 'nzd']], ['¥', ['jpy', 'cny']], ['￥', ['jpy', 'cny']],
    ['us$', ['usd']], ['s$', ['sgd']], ['sg$', ['sgd']], ['a$', ['aud']], ['au$', ['aud']], ['c$', ['cad']], ['ca$', ['cad']], ['hk$', ['hkd']], ['nz$', ['nzd']], ['r$', ['brl']],
    ['rp', ['idr']], ['rupiah', ['idr']], ['rm', ['myr']], ['ringgit', ['myr']], ['€', ['eur']], ['euro', ['eur']], ['euros', ['eur']], ['£', ['gbp']],
    ['yen', ['jpy']], ['yuan', ['cny']], ['rmb', ['cny']], ['₩', ['krw']], ['won', ['krw']], ['₹', ['inr']], ['฿', ['thb']], ['₫', ['vnd']], ['₱', ['php']],
]);
const currenciesOf = (text: string): readonly string[] | null => CURRENCY_SIGNS.get(text) ?? (CURRENCY_CODES.has(text) ? [text] : null);

const withDashes = (cell: string) => cell.replace(/[\u2010-\u2015\u2212\uFF0D\uFE63\u00AD]/g, '-');
const isBlankCell = (cell: string) => /^[-\s]*$/.test(withDashes(cell));
const shortCell = (text: string) => text.slice(0, 40);
// No date or amount is longer, and the patterns below get slow on a cell that is.
const MAX_VALUE_LENGTH = 60;

// ── Amounts ──────────────────────────────────────────────────────────────────

interface AmountParts { core: string; negative: boolean; direction: Direction | null; currencies: readonly string[] | null }

const splitAmount = (cell: string): AmountParts | null => {
    if (cell.length > MAX_VALUE_LENGTH) return null;
    const text = withDashes(cell).trim().replace(/^'/, '').replace(/[.,]-{1,2}(?=\D*$)/, ''); // "1.500,-" is a way to write no cents
    const match = /^((?:[^\d.,]|(?<=[a-z])\.)*)((?:[.,]?\d)(?:[\d.,'’\s]*\d)?)([^\d,]*)$/i.exec(text);
    if (!match) return null;
    const [, before, core, after] = match;
    const found = { minuses: 0, pluses: 0, opened: 0, closed: 0 };
    const directions = new Set<Direction>();
    let currencies: readonly string[] | null = null;
    // Everything beside the number must be understood: 45K is not 45, and an unknown mark may be a minus.
    for (const token of `${before} ${after}`.toLowerCase().match(/[a-z]*\$|[a-z]+\.?|\S/g) ?? []) {
        const word = token.replace(/\.$/, '');
        const direction = LETTERS.get(word);
        const named = currenciesOf(word);
        if (token === '-') found.minuses++;
        else if (token === '+') found.pluses++;
        else if (token === '(') found.opened++;
        else if (token === ')') found.closed++;
        else if (direction) directions.add(direction);
        else if (named && !currencies) currencies = named;
        else return null;
    }
    const minuses = found.minuses + found.opened;
    if (found.opened !== found.closed || minuses + found.pluses > 1 || directions.size > 1) return null;
    return { core, negative: minuses === 1, direction: [...directions][0] ?? null, currencies };
};

const numberPattern = (group: string, mark: string) =>
    new RegExp(`^(?:\\d+|\\d{1,3}(?:([${group}\\s'’])\\d{2,3})(?:\\1\\d{2,3})*(?<=\\1\\d{3}))?(?:\\${mark}\\d+)?$`);
const NUMBERS = { '.': numberPattern(',', '.'), ',': numberPattern('.', ',') };

const readNumber = (core: string, decimal: '.' | ','): number | null => {
    if (!NUMBERS[decimal].test(core)) return null;
    const [units, cents = ''] = core.split(decimal);
    return Number(`${units.replace(/\D/g, '') || '0'}.${cents || '0'}`);
};

const isZero = (core: string) => !/[1-9]/.test(core);

/** Which decimal mark an amount proves, 'unclear' for 1.234, or null when it says nothing. */
const decimalProof = (core: string): '.' | ',' | 'unclear' | null => {
    const marks = core.match(/[.,]/g);
    if (!marks) return null;
    const last = marks[marks.length - 1] as '.' | ',';
    const other = last === '.' ? ',' : '.';
    if (marks.includes(other)) return last;
    if (marks.length > 1) return other;
    const [units, rest] = core.split(last);
    return rest.length === 3 && /^[1-9]\d{0,2}$/.test(units) ? 'unclear' : last;
};

// ── Dates ────────────────────────────────────────────────────────────────────

const MONTHS: ReadonlyMap<string, number> = new Map(
    ['jan january januari', 'feb february februari peb pebruari', 'mar march maret', 'apr april', 'may mei', 'jun june juni', 'jul july juli',
        'aug august agu ags agt agust agustus', 'sep sept september', 'oct october okt oktober', 'nov november nop nopember', 'dec december des desember']
        .flatMap((names, i) => names.split(' ').map((name): [string, number] => [name, i + 1])),
);
const ZONE_MINUTES: Record<string, number> = { z: 0, utc: 0, gmt: 0, wib: 420, wita: 480, wit: 540 };
const CLOCK = String.raw`(?:[T\s,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2})(?:[.,]\d+)?)?(?:\s*([ap])\.?m\.?)?\s*(Z|UTC|GMT|WIB|WITA|WIT|[+-]\d{2}:?\d{2})?)?$`;
const DATE_CELL = new RegExp(String.raw`^(\d{1,4}|[a-z]{3,9})\.?[\s/.-]+(\d{1,2}|[a-z]{3,9})[\s/.,-]+(\d{4}|\d{1,2})${CLOCK}`, 'i');
// Not 4.10, which is an amount.
const YEARLESS_CELL = new RegExp(String.raw`^(?:(\d{1,2})[/-](\d{1,2})|(\d{1,2})[\s/.-]*([a-z]{3,9})|([a-z]{3,9})[\s/.-]*(\d{1,2}))${CLOCK}`, 'i');

type Day = [year: number, month: number, day: number];
/** `fixed` can be read one way only. Without a year, `numbers` ends with an empty text and `monthDay` is known when the month has a name. */
interface DateParts { fixed: Day | null; monthDay: [month: number, day: number] | null; numbers: [string, string, string]; clock: [number, number, number]; offset: number | null }
type YearOf = (month: number, day: number) => number | null;

const realDay = (year: number, month: number, day: number): Day | null =>
    year >= 1970 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
        ? [year, month, day] : null;

const LEAP_YEAR = 2000;
const fullYear = (text: string) => (text.length > 2 ? Number(text) : Number(text) + (Number(text) < 70 ? 2000 : 1900));

const splitDate = (cell: string): DateParts | null => {
    if (cell.length > MAX_VALUE_LENGTH) return null;
    const text = cell.trim().replace(/^'/, '').replace(/^[a-z]+,\s*(?=\d)/i, '').replace(/^((?:19|20)\d{2})(\d{2})(\d{2})$/, '$1-$2-$3');
    const full = DATE_CELL.exec(text);
    const short = full ? null : YEARLESS_CELL.exec(text);
    if (!full && !short) return null;
    const [a, b, c] = full ? full.slice(1, 4) : [short![1] ?? short![3] ?? short![5], short![2] ?? short![4] ?? short![6], ''];
    const [hours, minutes, seconds = '0', half, zone] = full ? full.slice(4) : short!.slice(7);

    let hour = Number(hours ?? 0);
    if (half) {
        if (hour < 1 || hour > 12) return null;
        hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0);
    }
    const clock: DateParts['clock'] = [hour, Number(minutes ?? 0), Number(seconds)];
    if (clock[0] > 23 || clock[1] > 59 || clock[2] > 59) return null;
    const signed = zone && /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
    const offset = signed ? (signed[1] === '-' ? -1 : 1) * (Number(signed[2]) * 60 + Number(signed[3])) : zone ? ZONE_MINUTES[zone.toLowerCase()] : null;

    const month = [a, b].map((part) => (/\d/.test(part) ? null : MONTHS.get(part.toLowerCase()) ?? 0));
    const parts = { numbers: [a, b, c] as DateParts['numbers'], monthDay: null, clock, offset };
    if (!c) {
        const monthDay: DateParts['monthDay'] = month[0] !== null ? [month[0], Number(b)] : month[1] !== null ? [month[1], Number(a)] : null;
        return monthDay && !realDay(LEAP_YEAR, ...monthDay) ? null : { ...parts, monthDay, fixed: null };
    }
    let fixed: Day | null;
    if (month[0] !== null) fixed = month[1] === null ? realDay(fullYear(c), month[0], Number(b)) : null;
    else if (a.length === 4) fixed = c.length < 3 ? realDay(Number(a), month[1] ?? Number(b), Number(c)) : null;
    else if (month[1] !== null) fixed = a.length < 3 ? realDay(fullYear(c), month[1], Number(a)) : null;
    else return a.length < 3 ? { ...parts, fixed: null } : null;
    return fixed && { ...parts, fixed };
};

const dayIn = ({ fixed, monthDay, numbers: [a, b, c] }: DateParts, order: DateOrder, yearOf: YearOf = () => null): Day | null => {
    if (fixed) return fixed;
    if (!c) {
        const [month, day] = monthDay ?? (order === 'dmy' ? [Number(b), Number(a)] : [Number(a), Number(b)]);
        const year = order === 'ymd' && !monthDay ? null : yearOf(month, day);
        return year === null ? null : realDay(year, month, day);
    }
    if (order === 'dmy') return realDay(fullYear(c), Number(b), Number(a));
    if (order === 'mdy') return realDay(fullYear(c), Number(a), Number(b));
    return c.length > 2 ? null : realDay(fullYear(a), Number(b), Number(c));
};

const dayText = (day: Day) => day.map((part) => String(part).padStart(2, '0')).join('-');

const readTime = (parts: DateParts, day: Day, timezone: string) => {
    const [year, month, date] = day;
    const [hour, minute, second] = parts.clock;
    return parts.offset === null
        ? moment.tz([year, month - 1, date, hour, minute, second], timezone)
        : moment.tz(Date.UTC(year, month - 1, date, hour, minute, second) - parts.offset * 60_000, timezone);
};

const DATE_IN_TEXT = /\b(?:\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}[ -][a-z]{3,9}[ -]\d{4})\b/gi;
const PERIOD_LABEL = /\b(periode?|statement dates?|dari|from|between)\b/i;
const FROM_LABEL = /\b(dari|from|mulai|start)\b/i;
const TO_LABEL = /\b(sampai|hingga|to|until|end)\b/i;
const ONLY_A_RANGE = /^(?:[^a-z\d]|to|until|through|sampai|hingga|s\/d|sd)*$/i;
/** The two dates of the line about the period, or none when lines disagree. Other dates above a table, such as the last sign-in, say nothing. */
const periodIn = (lines: string[]): string[] => {
    const found = new Map<string, string[]>();
    const datesOf = (text: string) => text.match(DATE_IN_TEXT)?.filter((date) => splitDate(date)) ?? [];
    lines.map((line) => line.slice(0, 200)).forEach((line, i, all) => {
        const label = PERIOD_LABEL.exec(line);
        let dates = datesOf(label ? line.slice(label.index) : line);
        if (!label && !ONLY_A_RANGE.test(line.replace(DATE_IN_TEXT, ''))) dates = [];
        const next = all[i + 1] ?? '';
        if (datesOf(line).length === 1 && FROM_LABEL.test(line) && TO_LABEL.test(next)) dates = [...datesOf(line), ...datesOf(next)];
        if (dates.length >= 2) found.set(dates.slice(0, 2).join(), dates.slice(0, 2));
    });
    return found.size === 1 ? [...found.values()][0] : [];
};

/** The only year that puts a day inside the period, or null when none or several do. */
const yearsOfPeriod = (period: string[], order: DateOrder): YearOf | null => {
    const [from, to] = period.map((text) => dayIn(splitDate(text)!, order)).map((day) => day && dayText(day));
    if (!from || !to || from > to) return null;
    return (month, day) => {
        const years = [];
        for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
            const real = realDay(year, month, day);
            if (real && dayText(real) >= from && dayText(real) <= to) years.push(year);
        }
        return years.length === 1 ? years[0] : null;
    };
};

// 2025-2026 covers one New Year: the second half of 2025 and the first of 2026.
const yearsOfAnswer = (years: string): YearOf => {
    const [first, second = first] = years.split('-').map(Number);
    return (month) => (month > 6 ? first : second);
};

// ── Finding the table and guessing its columns ───────────────────────────────

type HeaderRole = ColumnField | 'balance' | 'both';
// One column for both, such as Debit/Credit, DB/CR, D/K or S/H.
const BOTH_NAMES = [
    [/\b(debit|debet|soll)\b/, /\b(credit|kredit|haben)\b/],
    [/\b(db|dr|d|s)\b/, /\b(cr|c|k|h)\b/],
];
const HEADER_NAMES: [HeaderRole, RegExp][] = [
    ['balance', /balance|saldo|kontostand|running total/],
    ['date', /\b(date|tanggal|tgl|waktu|timestamp|time)\b/],
    ['currency', /\b(currency|mata uang|ccy|valuta)\b/],
    ['moneyOut', /\b(debit|debet|soll|withdrawals?|out|keluar|pengeluaran)\b/],
    ['moneyIn', /\b(credit|kredit|haben|deposits?|in|masuk|pemasukan)\b/],
    ['amount', /\b(amount|jumlah|nominal|mutasi|nilai|value)\b/],
    ['category', /\b(category|kategori)\b/],
    ['type', /\b(type|jenis|tipe|indicator|direction)\b/],
    ['description', /\b(description|deskripsi|keterangan|uraian|details?|narrative|memo|particulars|remarks?|payee|merchant|title|rincian|berita)\b/],
];
const MAX_NAME_LENGTH = 60;
const headerRole = (name: string): HeaderRole | undefined => {
    const words = name.slice(0, MAX_NAME_LENGTH).toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    const role = HEADER_NAMES.find(([, pattern]) => pattern.test(words))?.[0];
    if (role === 'balance' || role === 'date' || role === 'currency') return role;
    return BOTH_NAMES.some(([out, into]) => out.test(words) && into.test(words)) ? 'both' : role;
};

const LINES_SEARCHED = 200;
const MAX_LINE_SEARCHED = 8_000;
const SAMPLE_ROWS = 50;
const ROWS_SEARCHED = 5_000;
export const MAX_COLUMNS = 100;

/** The rows under the header that findTable found. */
const tableText = (buffer: Buffer, start = 0) => csvText(buffer).replace(/\r\n?/g, '\n').slice(start);
export const tableRows = function* (buffer: Buffer, { start, separator }: Pick<Table, 'start' | 'separator'>): Generator<string[]> {
    for (const cells of readCells(tableText(buffer, start), separator)) yield cells.map(unwrapCell);
};

/** The cells of one line that may not be part of the table, so a broken quote in it is only text. */
const lineCells = (line: string, separator: string): string[] => {
    const text = line.slice(0, MAX_LINE_SEARCHED);
    let cells: string[];
    try {
        cells = [...readCells(text, separator)][0] ?? [''];
    } catch {
        cells = text.split(separator, MAX_COLUMNS + 1);
    }
    return cells.slice(0, MAX_COLUMNS + 1).map(unwrapCell);
};
const hasDate = (cells: string[]) => cells.length > 1 && cells.some((cell) => splitDate(cell));

/** Whether a cell over several lines holds a full row of its own, which an unclosed quote would have swallowed. */
export const holdsRow = (cells: string[], { separator, names, width }: Table) =>
    cells.some((cell, at) => {
        if (!cell.includes('\n')) return false;
        const lines = cell.split('\n').map((line) => lineCells(line, separator));
        const isFull = (count: number) => count === names.length || count === width;
        // The first line starts after the cells before this one, and the last runs on into the cells after it.
        return isFull(at + lines[0].length)
            && lines.slice(1).some((line, i) => splitDate(line[0]) && isFull(line.length + (i === lines.length - 2 ? cells.length - 1 - at : 0)));
    });

/** The separator, header and column names of a CSV, or null when it does not look like a table. */
export const findTable = (buffer: Buffer): Table | null => {
    const lines = tableText(buffer).split('\n', LINES_SEARCHED);
    const readings = [',', ';', '\t'].map((separator) => {
        const rows = lines.map((line) => lineCells(line, separator));
        const dated = rows.map(hasDate);
        const days = dated.filter(Boolean).length;
        let above = 0;
        let widestAbove = 0;
        const roles = rows.map((cells, i) => {
            const filled = cells.filter(Boolean).length;
            if (dated[i]) {
                above++;
                widestAbove = Math.max(widestAbove, filled);
                return 0;
            }
            const found = new Set(cells.flatMap((cell) => headerRole(cell) ?? []));
            // A footer can hold the same words, but has the rows above it. Dated title lines are shorter than the header.
            const underTitles = above < days && found.has('date') && widestAbove < filled;
            return !days || above * 2 < days || underTitles ? found.size : 0;
        });
        const width = rows.reduce((most, cells) => Math.max(most, cells.length), 0);
        const best = Math.max(...roles);
        return { separator, rows, dated, header: best >= 2 ? roles.indexOf(best) : -1, best: best >= 2 ? best : 0, days, width };
    });
    const { separator, rows, dated, header, width } = readings.reduce((a, b) => (b.best - a.best || b.days - a.days || b.width - a.width) > 0 ? b : a);
    if (width < 2) return null;

    let headerAt = header;
    if (header < 0) {
        // Unknown names: the header is the line above the first dated row, if it has the same number of cells.
        const firstDated = dated.indexOf(true);
        if (firstDated < 0) headerAt = rows.findIndex((cells) => cells.length > 1);
        else if (rows[firstDated - 1]?.length === rows[firstDated].length && rows[firstDated - 1].some(Boolean)) headerAt = firstDated - 1;
    }
    const firstRow = headerAt >= 0 ? headerAt + 1 : dated.indexOf(true);
    const start = lines.slice(0, firstRow).reduce((length, line) => length + line.length + 1, 0);
    const sample: string[][] = [];
    let walked = 0;
    try {
        for (const cells of tableRows(buffer, { start, separator })) {
            if (++walked > ROWS_SEARCHED) break;
            if (cells.some(Boolean)) sample.push(cells.slice(0, MAX_COLUMNS + 1));
            if (sample.length === SAMPLE_ROWS || cells.length > MAX_COLUMNS) break;
        }
    } catch {
        // Reading the whole file reports the row that stopped this.
    }
    // Totals under a short table can outnumber its rows.
    const full = sample.some(hasDate) ? sample.filter(hasDate) : sample;
    const widths = full.map((cells) => cells.length);
    const named = headerAt >= 0 ? rows[headerAt].length : 0;
    const usualWidth = named || widths.reduce((usual, one) => {
        const [a, b] = [usual, one].map((value) => widths.filter((other) => other === value).length);
        return b > a || (b === a && one > usual) ? one : usual;
    }, 0);
    const endsWithSeparator = named > 0 && full.length > 0 && full.every((cells) => cells.length === widths[0] && cells.slice(named).every((cell) => !cell));
    const count = sample.some((cells) => cells.length > MAX_COLUMNS) ? MAX_COLUMNS + 1 : usualWidth;
    return {
        start,
        separator,
        hasHeader: headerAt >= 0,
        names: Array.from({ length: count }, (_, i) => ((headerAt >= 0 && rows[headerAt][i]) || `Column ${i + 1}`).slice(0, MAX_NAME_LENGTH)),
        width: endsWithSeparator ? Math.max(named, widths[0]) : count,
        sample,
        period: periodIn(lines.slice(0, Math.max(firstRow, 0))),
    };
};

const noColumns = (): Columns => ({
    date: null, description: null, amount: null, moneyOut: null, moneyIn: null, type: null, category: null, currency: null,
    layout: null, dateOrder: null, decimal: null, minus: null, blank: null, signCurrency: null,
    years: null, expenseCategory: null, incomeCategory: null,
});

/** A first choice of columns. A guess that decides money in or out needs proof in the cells, not only a name. */
export const guessColumns = ({ names, sample, hasHeader }: Table): Columns => {
    const columns = noColumns();
    const roles = names.map((name) => (hasHeader ? headerRole(name) : undefined));
    const dates = names.map((_, i) => sample.filter((row) => splitDate(row[i] ?? '')).length);
    const most = names.map((_, i) => i).filter((i) => dates[i]).sort((a, b) => dates[b] - dates[a]);
    columns.date = most.find((i) => roles[i] === 'date') ?? most[0] ?? null;
    // Totals under the table say nothing about its columns.
    const rows = columns.date === null ? sample : sample.filter((row) => splitDate(row[columns.date!] ?? ''));
    const filled = names.map((_, i) => rows.map((row) => row[i] ?? '').filter((cell) => !isBlankCell(cell)));
    const mostly = (i: number, test: (cell: string) => unknown) => filled[i].length > 0 && filled[i].filter(test).length * 2 > filled[i].length;
    const isDate = names.map((_, i) => mostly(i, splitDate));
    const isMoney = names.map((_, i) => !isDate[i] && mostly(i, (cell) => {
        const parts = splitAmount(cell);
        return parts && (readNumber(parts.core, '.') ?? readNumber(parts.core, ',')) !== null;
    }));
    // A status can be C as well, so single letters need a header that fits.
    const isDirection = names.map((_, i) => mostly(i, wordDirection) && (roles[i] === 'type' || roles[i] === 'both' || mostly(i, (cell) => cell.length > 1)));
    const find = (role: string, fits: boolean[]) => {
        const at = names.findIndex((_, i) => roles[i] === role && fits[i]);
        return at < 0 ? null : at;
    };
    const all = names.map(() => true);

    columns.category = find('category', all);
    columns.currency = find('currency', all);
    columns.description = find('description', isDate.map((date, i) => !date && !isDirection[i]));

    const direction = isDirection.indexOf(true);
    columns.type = direction < 0 ? null : direction;
    columns.moneyOut = find('moneyOut', isMoney);
    columns.moneyIn = find('moneyIn', isMoney);
    // An empty column proves nothing, but with its partner filled its name is enough.
    if (columns.moneyOut !== null && columns.moneyIn === null) columns.moneyIn = find('moneyIn', filled.map((cells) => !cells.length));
    if (columns.moneyIn !== null && columns.moneyOut === null) columns.moneyOut = find('moneyOut', filled.map((cells) => !cells.length));

    if (columns.moneyOut !== null && columns.moneyIn !== null) {
        columns.layout = 'two';
        columns.type = null;
    } else {
        columns.moneyOut = columns.moneyIn = null;
        const money = names.map((_, i) => i).filter((i) => isMoney[i] && roles[i] !== 'balance');
        // A named amount column that cannot be read is for the user to sort out, not a reason to take another one.
        const isNamed = roles.some((role, i) => ['amount', 'moneyOut', 'moneyIn'].includes(role ?? '') && filled[i].length && !isMoney[i]);
        columns.amount = find('amount', isMoney) ?? find('both', isMoney) ?? (money.length === 1 && !isNamed ? money[0] : null);
        const letters = columns.amount !== null && filled[columns.amount].some((cell) => splitAmount(cell)?.direction);
        if (columns.amount !== null) columns.layout = letters ? 'letters' : columns.type !== null ? 'words' : 'sign';
        if (letters) columns.type = null;
    }
    if (columns.description === null) {
        const used = new Set(COLUMN_FIELDS.map((field) => columns[field]));
        const length = (i: number) => filled[i].reduce((sum, cell) => sum + cell.length, 0);
        const text = names.map((_, i) => i).filter((i) => !used.has(i) && !isDate[i] && !isMoney[i] && filled[i].length);
        if (text.length) columns.description = text.reduce((a, b) => (length(b) > length(a) ? b : a));
    }
    return columns;
};

/** Copies the known fields of a request and refuses anything else. */
export const checkColumns = (raw: unknown, count: number): Columns | null => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const given = new Map<string, unknown>(Object.entries(raw));
    const columns = noColumns();
    for (const field of COLUMN_FIELDS) {
        const value = given.get(field) ?? null;
        if (value !== null && !(Number.isInteger(value) && (value as number) >= 0 && (value as number) < count)) return null;
        columns[field] = value as number | null;
        given.delete(field);
    }
    for (const field of Object.keys(CHOICES) as ChoiceField[]) {
        const value = given.get(field) ?? null;
        if (value !== null && !(CHOICES[field] as readonly unknown[]).includes(value)) return null;
        Object.assign(columns, { [field]: value });
        given.delete(field);
    }
    for (const field of CATEGORY_FIELDS) {
        const value = given.get(field) ?? null;
        if (value !== null && (typeof value !== 'string' || value.length > MAX_CATEGORY_LENGTH)) return null;
        columns[field] = value;
        given.delete(field);
    }
    const years = given.get('years') ?? null;
    if (years !== null) {
        const [first, second] = typeof years === 'string' && /^\d{4}(-\d{4})?$/.test(years) ? years.split('-').map(Number) : [0];
        if (first < 1970 || first > 2100 || (second !== undefined && second !== first + 1)) return null;
        columns.years = years as string;
    }
    given.delete('years');
    if (given.size) return null;
    // Columns of a layout that is not in use are dropped, so they cannot clash with the ones that are.
    if (columns.layout === 'two') columns.amount = null;
    else columns.moneyOut = columns.moneyIn = null;
    if (columns.layout !== 'words') columns.type = null;
    const used = COLUMN_FIELDS.flatMap((field) => columns[field] ?? []);
    return new Set(used).size === used.length ? columns : null;
};

// ── Reading rows ─────────────────────────────────────────────────────────────

interface Money { parts: AmountParts; cell: string; column: number | null; type: Direction | 'blank' | null }

const cellAt = (row: Row, column: number | null) => (column === null ? '' : row[column] ?? '');

const moneyOf = (row: Row, columns: Columns): Money | { error: string } => {
    const read = (cell: string) => {
        const parts = splitAmount(cell);
        return parts ?? { error: `invalid amount "${shortCell(cell)}"` };
    };
    if (columns.layout === 'two') {
        const used: Money[] = [];
        for (const [column, type] of [[columns.moneyOut, 'expense'], [columns.moneyIn, 'income']] as const) {
            const cell = cellAt(row, column);
            if (isBlankCell(cell)) continue;
            const parts = read(cell);
            if ('error' in parts) return parts;
            if (parts.direction && parts.direction !== type) return { error: `"${shortCell(cell)}" does not match its column` };
            if (!isZero(parts.core)) used.push({ parts, cell, column, type });
        }
        if (used.length > 1) return { error: 'has both money out and money in' };
        return used[0] ?? { error: 'amount is empty' };
    }
    const column = columns.amount;
    const cell = cellAt(row, column);
    if (isBlankCell(cell)) return { error: 'amount is empty' };
    const parts = read(cell);
    if ('error' in parts) return parts;
    if (columns.layout === 'letters') return { parts, cell, column, type: parts.direction ?? 'blank' };
    if (columns.layout === 'sign') {
        return parts.direction ? { error: `"${shortCell(cell)}" has letters that say money in or out` } : { parts, cell, column, type: null };
    }
    const word = cellAt(row, columns.type);
    const type = wordDirection(word);
    if (!type) return { error: `"${shortCell(word)}" does not say money in or out` };
    if (parts.direction && parts.direction !== type) return { error: `"${shortCell(cell)}" does not match "${shortCell(word)}"` };
    return { parts, cell, column, type };
};

const categoryOf = (row: Row, columns: Columns, storedCategories: Set<string>): string => {
    const raw = cellAt(row, columns.category).trim().toLowerCase();
    // As written first: a name stored before names were cleaned can hold a tag.
    return storedCategories.has(raw) ? raw : sanitizeText(raw);
};

// Codes that are not words of their own, unlike ALL, TRY and TOP. Those count only in brackets.
const CODES_IN_NAMES = new Set(['idr', 'usd', 'eur', 'gbp', 'sgd', 'myr', 'jpy', 'cny', 'aud', 'cad', 'krw', 'hkd', 'nzd', 'inr', 'thb', 'php', 'vnd', 'brl', 'chf']);
/** The currency in a name such as Amount (CHF) or Amount in EUR. */
const namedCurrencies = (name = ''): readonly string[] | null => {
    const text = name.toLowerCase();
    const inBrackets = currenciesOf(/\(([^()]+)\)\s*$/.exec(text)?.[1].trim() ?? '');
    if (inBrackets) return inBrackets;
    const words = text.match(/[a-z]*\$|[a-z]+|[^\s\w]/g) ?? [];
    const lists = words.filter((word) => CURRENCY_SIGNS.has(word) || CODES_IN_NAMES.has(word)).map((word) => currenciesOf(word)!);
    return lists.length ? lists.reduce((left, right) => left.filter((code) => right.includes(code))) : null;
};

/** The currency of a row, from the amount and the currency column together, else from the name of the amount column. */
const currencyOf = (row: Row, { parts, cell, column }: Money, columns: Columns, names: string[], preferred: string): { currency: string } | { options: string[]; sign: string } | { error: string } => {
    const written = cellAt(row, columns.currency).trim();
    const named = written ? currenciesOf(written.toLowerCase()) : null;
    if (written && !named) return { error: `unknown currency "${shortCell(written)}"` };
    const inName = parts.currencies || named ? null : namedCurrencies(names[column ?? -1]);
    const both = [parts.currencies, named, inName].filter((list) => list !== null);
    if (!both.length) return { currency: preferred };
    const options = both.reduce((left, right) => left.filter((code) => right.includes(code)));
    if (!options.length) return { error: `"${shortCell(cell)}" does not match the currency "${shortCell(written || names[column ?? -1])}"` };
    if (options.length === 1) return { currency: options[0] };
    const settled = [preferred, columns.signCurrency].find((code) => code && options.includes(code));
    return settled ? { currency: settled } : { options: [...options], sign: parts.currencies ? cell.trim() : written || names[column ?? -1] };
};

type Shape = Pick<Table, 'names' | 'width'>;
/** Whether a comma inside a cell may have split the row: an amount written 3,50 turns into two cells. */
const isSplitRow = (row: Row, columns: Columns, { names, width }: Shape) => {
    const cells = Object.values(row);
    if (cells.length <= names.length) return false;
    if (cells.length > width || cells.slice(names.length).some((cell) => cell.trim())) return true;
    // Every row ends with a separator, or every row was split. After a split, the rest of the amount is in the next cell.
    return [columns.amount, columns.moneyOut, columns.moneyIn].some((column) => column !== null
        && !NUMBER_ROLES.has(headerRole(names[column + 1] ?? '')) && splitAmount(cells[column + 1] ?? '') !== null);
};
const NUMBER_ROLES = new Set<HeaderRole | undefined>(['balance', 'amount', 'moneyOut', 'moneyIn', 'both']);

const descriptionOf = (row: Row, columns: Columns): { text: string } | { error: string } => {
    const text: string = sanitizeText(cellAt(row, columns.description));
    if (!text) return { error: 'description is empty' };
    return text.length > MAX_DESCRIPTION_LENGTH ? { error: `description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer` } : { text };
};

interface Question {
    field: ChoiceField | 'years';
    example: string;
    detail?: string;
    sameForAll?: boolean;
    options: { value: string; day?: string; amount?: number; type?: Direction }[];
}
export interface Plan {
    columns: Columns;
    names: string[];
    width: number;
    order: DateOrder;
    yearOf: YearOf;
    decimal: '.' | ',';
    minusOnExpense: boolean;
    questions: Question[];
    needsCategory: boolean;
    missing: string[];
}

const ORDERS: DateOrder[] = ['dmy', 'mdy', 'ymd'];

type Rows = () => AsyncIterable<{ row: Row }>;
const YEARS_OFFERED = 5;

/** Which order the dates are in and which year they leave out, from every date in the file. */
const planDates = async (rows: Rows, columns: Columns, period: string[]) => {
    const dates = new Map<string, { parts: DateParts; count: number }>();
    for await (const { row } of rows()) {
        const parts = splitDate(cellAt(row, columns.date));
        if (!parts || parts.fixed) continue;
        const key = parts.numbers.join('/');
        const seen = dates.get(key);
        if (seen) seen.count++;
        else dates.set(key, { parts, count: 1 });
    }
    const all = [...dates.values()];
    const inAnyYear: YearOf = () => LEAP_YEAR;
    const yearless = all.filter(({ parts }) => !parts.numbers[2] && ORDERS.some((order) => dayIn(parts, order, inAnyYear)));
    // The period above the table counts only when it gives every row its year.
    const periods = new Map(ORDERS.flatMap((order): [DateOrder, YearOf][] => {
        const yearOf = yearsOfPeriod(period, order);
        return yearOf && yearless.length && yearless.every(({ parts }) => dayIn(parts, order, yearOf)) ? [[order, yearOf]] : [];
    }));
    const asksYear = yearless.length > 0 && periods.size === 0;
    const yearOfOrder = (order: DateOrder): YearOf => periods.get(order) ?? (asksYear ? inAnyYear : () => null);

    const questions: Question[] = [];
    const fits = ORDERS.map((order) => all.reduce((sum, { parts, count }) => sum + (dayIn(parts, order, yearOfOrder(order)) ? count : 0), 0));
    const most = Math.max(...fits);
    const orders = most ? ORDERS.filter((_, i) => fits[i] === most) : ORDERS.slice(0, 1);
    const answered = columns.years ? yearsOfAnswer(columns.years) : null;
    if (orders.length > 1) {
        const daysOf = (parts: DateParts) => orders.map((order) => dayIn(parts, order, yearOfOrder(order)));
        const readings = (days: (Day | null)[]) => new Set(days.map((day) => day && dayText(day))).size;
        let example: { parts: DateParts; count: number } | undefined;
        let differs = false;
        for (const { parts } of all) {
            const days = daysOf(parts);
            const count = readings(days);
            if (count > 1) differs = true;
            // 5/12 shows the difference, 5/5 does not.
            if (days.every(Boolean) && count > (example?.count ?? 0)) example = { parts, count };
        }
        if (differs) {
            questions.push({
                field: 'dateOrder',
                example: example ? example.parts.numbers.filter(Boolean).join('/') : '',
                options: orders.map((value) => {
                    const day = example && dayIn(example.parts, value, asksYear && !example.parts.numbers[2] ? answered ?? (() => null) : yearOfOrder(value));
                    return { value, ...(day && { day: dayText(day) }) };
                }),
            });
        }
    }
    const order = questions.length && columns.dateOrder && orders.includes(columns.dateOrder) ? columns.dateOrder : orders[0];

    if (asksYear) {
        const months = new Set(yearless.map(({ parts }) => dayIn(parts, order, inAnyYear)?.[1]));
        const newest = new Date().getFullYear();
        const years = Array.from({ length: YEARS_OFFERED }, (_, i) => String(newest - i));
        const overNewYear = months.has(12) && months.has(1) ? years.map((year) => `${Number(year) - 1}-${year}`) : [];
        questions.push({ field: 'years', example: yearless[0].parts.numbers.filter(Boolean).join('/'), options: [...years, ...overNewYear].map((value) => ({ value })) });
    }
    return { order, questions, yearOf: asksYear ? answered ?? inAnyYear : yearOfOrder(order) };
};

/** Reads every row to learn what the file proves and what only the user can say. Rows that will not be saved prove nothing. */
export const planColumns = async (rows: Rows, columns: Columns, { names, width, period }: Table, { storedCategories, fallbackCurrency }: Pick<ReadOptions, 'storedCategories' | 'fallbackCurrency'>): Promise<Plan> => {
    const { order, yearOf, questions } = await planDates(rows, columns, period);
    const proofs = { '.': 0, ',': 0 };
    let unclear = '';
    const signs = { expense: { minus: 0, plus: 0 }, blank: { minus: 0, plus: 0 } };
    let blankExample: { cell: string; detail: string } | null = null;
    let signExample: { cell: string; detail: string; negative: boolean } | null = null;
    let currencyExample: { options: string[]; sign: string } | null = null;
    let needsCategory = columns.category === null;

    for await (const { row } of rows()) {
        const date = splitDate(cellAt(row, columns.date));
        if (!date || !dayIn(date, order, yearOf) || isSplitRow(row, columns, { names, width })) continue;
        const description = descriptionOf(row, columns);
        if (columns.description !== null && 'error' in description) continue;
        const money = moneyOf(row, columns);
        if ('error' in money || isZero(money.parts.core)) continue;
        const currency = currencyOf(row, money, columns, names, fallbackCurrency);
        if ('error' in currency) continue;
        if ('options' in currency) currencyExample ??= currency;
        needsCategory ||= !categoryOf(row, columns, storedCategories);

        const { parts, cell, type } = money;
        const proof = decimalProof(parts.core);
        if (proof === 'unclear') unclear ||= parts.core;
        else if (proof) proofs[proof]++;
        const example = { cell: shortCell(cell.trim()), detail: 'text' in description ? shortCell(description.text) : '' };
        if (type === 'expense' || type === 'blank') signs[type][parts.negative ? 'minus' : 'plus']++;
        if (type === 'blank') blankExample ??= example;
        if (type === null && (!signExample || (parts.negative && !signExample.negative))) signExample = { ...example, negative: parts.negative };
    }

    const decimalKnown = proofs['.'] > 0 !== proofs[','] > 0;
    if (unclear && !decimalKnown) {
        const amounts = (['.', ','] as const).map((value) => ({ value, amount: readNumber(unclear, value)! }));
        questions.push({ field: 'decimal', example: unclear, options: amounts.sort((a, b) => b.amount - a.amount) });
    }

    if (signExample) {
        const { cell, detail, negative } = signExample;
        questions.push({
            field: 'minus', example: cell, detail, sameForAll: !negative,
            options: [
                { value: negative ? 'expense' : 'income', type: 'expense' },
                { value: negative ? 'income' : 'expense', type: 'income' },
            ],
        });
    }
    if (blankExample) {
        questions.push({ field: 'blank', example: blankExample.cell, detail: blankExample.detail, options: [{ value: 'expense', type: 'expense' }, { value: 'income', type: 'income' }] });
    }

    if (currencyExample) {
        questions.push({ field: 'signCurrency', example: shortCell(currencyExample.sign), options: currencyExample.options.map((value) => ({ value })) });
    }

    const isAsked = (field: ChoiceField) => questions.some((question) => question.field === field);
    const missing: string[] = [];
    if (columns.date === null) missing.push('date');
    if (columns.description === null) missing.push('description');
    if (!columns.layout) missing.push('layout');
    else if (columns.layout === 'two') missing.push(...(['moneyOut', 'moneyIn'] as const).filter((field) => columns[field] === null));
    else if (columns.amount === null) missing.push('amount');
    if (columns.layout === 'words' && columns.type === null) missing.push('type');
    for (const { field, options } of questions) if (!options.some(({ value }) => value === columns[field])) missing.push(field);
    if (needsCategory) missing.push(...CATEGORY_FIELDS.filter((field) => !storedCategories.has(columns[field] ?? '')));

    const minus = signs.expense.minus + (columns.blank === 'expense' ? signs.blank.minus : 0);
    const plus = signs.expense.plus + (columns.blank === 'expense' ? signs.blank.plus : 0);
    return {
        columns,
        names,
        width,
        // The answer counts only while the question stands, so one given for another column is ignored.
        order,
        yearOf,
        decimal: isAsked('decimal') && columns.decimal ? columns.decimal : proofs[','] > proofs['.'] ? ',' : '.',
        minusOnExpense: minus > plus,
        questions,
        needsCategory,
        missing,
    };
};

interface ReadOptions {
    fallbackTz: string;
    fallbackCurrency: string;
    storedCategories: Set<string>;
    pastCategories: Map<string, string>;
}

/** Returns the fields to save, or { rowNum, error } for a row that cannot be used. */
export const readPlannedRow = (row: Row, rowNum: number, plan: Plan, { fallbackTz, fallbackCurrency, storedCategories, pastCategories }: ReadOptions) => {
    const { columns, names } = plan;
    const refuse = (error: string) => ({ rowNum, error });

    const dateCell = cellAt(row, columns.date);
    const date = splitDate(dateCell);
    const day = date && dayIn(date, plan.order, plan.yearOf);
    if (!date || !day) return refuse(`invalid date "${shortCell(dateCell)}"`);

    if (isSplitRow(row, columns, plan)) return refuse('has more cells than the table has columns');
    const description = descriptionOf(row, columns);
    if ('error' in description) return refuse(description.error);

    const money = moneyOf(row, columns);
    if ('error' in money) return refuse(money.error);
    const currency = currencyOf(row, money, columns, names, fallbackCurrency);
    if ('error' in currency) return refuse(currency.error);
    if ('options' in currency) return refuse(`unknown currency "${shortCell(currency.sign)}"`);
    const { parts, cell } = money;
    const amount = readNumber(parts.core, plan.decimal);
    if (amount === null || amount <= 0 || amount > MAX_AMOUNT) return refuse(`invalid amount "${shortCell(cell)}"`);

    let type = money.type === 'blank' ? columns.blank : money.type;
    if (type) {
        // A refund written as a negative purchase would otherwise be saved the wrong way round.
        if (parts.negative !== (type === 'expense' && plan.minusOnExpense)) return refuse(`"${shortCell(cell)}" has a different sign from the other rows`);
    } else {
        type = parts.negative === (columns.minus === 'expense') ? 'expense' : 'income';
    }

    const category = categoryOf(row, columns, storedCategories)
        || pastCategories.get(`${type}|${description.text.toLowerCase()}`)
        || (type === 'expense' ? columns.expenseCategory : columns.incomeCategory);
    if (!category) return refuse('category is empty');
    if (category.length > MAX_CATEGORY_LENGTH) return refuse(`category must be ${MAX_CATEGORY_LENGTH} characters or fewer`);

    const time = readTime(date, day, fallbackTz);
    return {
        rowNum,
        description: description.text,
        amount,
        category,
        type,
        currency: currency.currency,
        time: time.toDate(),
        timezone: fallbackTz,
        ym: time.format('YYYY-MM'),
        day: time.format('YYYY-MM-DD'),
    };
};
