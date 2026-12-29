import moment from 'moment-timezone';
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
    sample: string[][];
}

const COLUMN_FIELDS = ['date', 'description', 'amount', 'moneyOut', 'moneyIn', 'type', 'category', 'currency'] as const;
const CHOICES = {
    // sign: plus and minus. two: a column each for out and in. words: another column says which. letters: CR or DB beside the amount.
    layout: ['sign', 'two', 'words', 'letters'],
    dateOrder: ['dmy', 'mdy', 'ymd'],
    decimal: ['.', ','],
    minus: ['expense', 'income'],
    blank: ['expense', 'income'],
} as const;
const CATEGORY_FIELDS = ['expenseCategory', 'incomeCategory'] as const;

type ColumnField = typeof COLUMN_FIELDS[number];
type ChoiceField = keyof typeof CHOICES;
export type Columns =
    & Record<ColumnField, number | null>
    & { [F in ChoiceField]: typeof CHOICES[F][number] | null }
    & Record<typeof CATEGORY_FIELDS[number], string | null>;

// Bank words read from the account holder's side: credit is money in, debit is money out.
export const INCOME_WORDS = new Set(['income', 'credit', 'cr', 'in', 'deposit', 'pemasukan', 'pendapatan', 'kredit', 'masuk', 'uang masuk', 'dana masuk']);
export const EXPENSE_WORDS = new Set(['', 'expense', 'expenses', 'debit', 'dr', 'db', 'out', 'withdraw', 'withdrawal', 'purchase', 'spending', 'pengeluaran', 'debet', 'keluar', 'uang keluar', 'dana keluar']);

const wordDirection = (raw: string): Direction | 'blank' | null => {
    const word = raw.trim().toLowerCase();
    if (!word) return 'blank';
    if (INCOME_WORDS.has(word) || ['c', 'k', '+'].includes(word)) return 'income';
    return EXPENSE_WORDS.has(word) || ['d', '-'].includes(word) ? 'expense' : null;
};

// Fewer than the words above: the K of 45K is not kredit.
const LETTERS: ReadonlyMap<string, Direction> = new Map([
    ['cr', 'income'], ['c', 'income'], ['credit', 'income'], ['kredit', 'income'],
    ['db', 'expense'], ['dr', 'expense'], ['d', 'expense'], ['debit', 'expense'], ['debet', 'expense'],
]);
const CURRENCY_CODES = new Set(Intl.supportedValuesOf('currency').map((code) => code.toLowerCase()));

// Any other word beside an amount refuses it, because 45K or 5 jt is not 45 or 5.
const CURRENCY_TEXT = new Set([...CURRENCY_CODES, 'rp', 'rm', 'kr', 'fr', 'tl', 'dh']);

const isBlankCell = (cell: string) => /^[-\s]*$/.test(cell);
const shortCell = (text: string) => text.slice(0, 40);
// No date or amount is longer, and the patterns below get slow on a cell that is.
const MAX_VALUE_LENGTH = 60;

// ── Amounts ──────────────────────────────────────────────────────────────────

interface AmountParts { core: string; negative: boolean; direction: Direction | null; currency: string | null }

const splitAmount = (cell: string): AmountParts | null => {
    if (cell.length > MAX_VALUE_LENGTH) return null;
    const text = cell.trim().replace(/[\u2212\u2013]/g, '-')
        .replace(/[.,]-{1,2}(?=\D*$)/, '') // "1.500,-" is a way to write no cents
        .replace(/[a-z]{1,3}\$/i, '$'); // the C of C$ is not credit
    const match = /^((?:[^\d.,]|(?<=[a-z])\.)*)((?:[.,]?\d)(?:[\d.,'’\s]*\d)?)([^\d,]*)$/i.exec(text);
    if (!match) return null;
    const [, before, core, after] = match;
    const around = `${before} ${after}`;
    if (/[/:%]/.test(around)) return null;
    const minuses = around.split('-').length - 1 + (before.includes('(') && after.includes(')') ? 1 : 0);
    const words = around.toLowerCase().match(/[a-z]+/g) ?? [];
    const directions = new Set(words.flatMap((word) => LETTERS.get(word) ?? []));
    const others = words.filter((word) => !LETTERS.has(word));
    if (minuses > 1 || (minuses && around.includes('+')) || directions.size > 1 || others.length > 1 || others.some((word) => !CURRENCY_TEXT.has(word))) return null;
    return {
        core,
        negative: minuses === 1,
        direction: [...directions][0] ?? null,
        currency: others.find((word) => CURRENCY_CODES.has(word)) ?? null,
    };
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
    [['jan'], ['feb', 'peb'], ['mar'], ['apr'], ['may', 'mei'], ['jun'], ['jul'], ['aug', 'agu', 'ags', 'agt'], ['sep'], ['oct', 'okt'], ['nov', 'nop'], ['dec', 'des']]
        .flatMap((names, i) => names.map((name): [string, number] => [name, i + 1])),
);
const ZONE_MINUTES: Record<string, number> = { z: 0, utc: 0, gmt: 0, wib: 420, wita: 480, wit: 540 };
const DATE_CELL = /^(\d{1,4}|[a-z]{3,9})\.?[\s/.-]+(\d{1,2}|[a-z]{3,9})[\s/.,-]+(\d{4}|\d{1,2})(?:[T\s,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2})(?:[.,]\d+)?)?(?:\s*([ap])\.?m\.?)?\s*(Z|UTC|GMT|WIB|WITA|WIT|[+-]\d{2}:?\d{2})?)?$/i;

type Day = [year: number, month: number, day: number];
interface DateParts { fixed: Day | null; numbers: [string, string, string]; clock: [number, number, number]; offset: number | null }

const realDay = (year: number, month: number, day: number): Day | null =>
    year >= 1970 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
        ? [year, month, day] : null;

const fullYear = (text: string) => (text.length > 2 ? Number(text) : Number(text) + (Number(text) < 70 ? 2000 : 1900));

const splitDate = (cell: string): DateParts | null => {
    if (cell.length > MAX_VALUE_LENGTH) return null;
    const text = cell.trim().replace(/^'/, '').replace(/^[a-z]+,\s*(?=\d)/i, '').replace(/^((?:19|20)\d{2})(\d{2})(\d{2})$/, '$1-$2-$3');
    const match = DATE_CELL.exec(text);
    if (!match) return null;
    const [, a, b, c, hours, minutes, seconds = '0', half, zone] = match;

    let hour = Number(hours ?? 0);
    if (half) {
        if (hour < 1 || hour > 12) return null;
        hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0);
    }
    const clock: DateParts['clock'] = [hour, Number(minutes ?? 0), Number(seconds)];
    if (clock[0] > 23 || clock[1] > 59 || clock[2] > 59) return null;
    const signed = zone && /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
    const offset = signed ? (signed[1] === '-' ? -1 : 1) * (Number(signed[2]) * 60 + Number(signed[3])) : zone ? ZONE_MINUTES[zone.toLowerCase()] : null;

    const month = [a, b].map((part) => (/\d/.test(part) ? null : MONTHS.get(part.slice(0, 3).toLowerCase()) ?? 0));
    const parts = { numbers: [a, b, c] as DateParts['numbers'], clock, offset };
    let fixed: Day | null;
    if (month[0] !== null) fixed = month[1] === null ? realDay(fullYear(c), month[0], Number(b)) : null;
    else if (a.length === 4) fixed = c.length < 3 ? realDay(Number(a), month[1] ?? Number(b), Number(c)) : null;
    else if (month[1] !== null) fixed = a.length < 3 ? realDay(fullYear(c), month[1], Number(a)) : null;
    else return a.length < 3 ? { ...parts, fixed: null } : null;
    return fixed && { ...parts, fixed };
};

const dayIn = ({ fixed, numbers: [a, b, c] }: DateParts, order: DateOrder): Day | null => {
    if (fixed) return fixed;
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

// ── Finding the table and guessing its columns ───────────────────────────────

const HEADER_NAMES: [ColumnField | 'balance' | 'both', RegExp][] = [
    ['balance', /balance|saldo/],
    ['date', /\b(date|tanggal|tgl|waktu|timestamp|time)\b/],
    ['currency', /\b(currency|mata uang|ccy|valuta)\b/],
    ['both', /\b(debit|debet|db|dr|d)\b.*\b(credit|kredit|cr|k|c)\b|\b(credit|kredit|cr|k|c)\b.*\b(debit|debet|db|dr|d)\b/],
    ['moneyOut', /\b(debit|debet|withdrawals?|out|keluar|pengeluaran)\b/],
    ['moneyIn', /\b(credit|kredit|deposits?|in|masuk|pemasukan)\b/],
    ['amount', /\b(amount|jumlah|nominal|mutasi|nilai|value)\b/],
    ['category', /\b(category|kategori)\b/],
    ['type', /\b(type|jenis|tipe)\b/],
    ['description', /\b(description|deskripsi|keterangan|uraian|details?|narrative|memo|particulars|remarks?|payee|merchant|title|rincian|berita)\b/],
];
const headerRole = (name: string) => {
    const words = name.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    return HEADER_NAMES.find(([, pattern]) => pattern.test(words))?.[0];
};

const LINES_SEARCHED = 200;
const SAMPLE_ROWS = 50;
export const MAX_COLUMNS = 100;

export const csvText = (buffer: Buffer) => buffer.toString('utf8').replace(/^\uFEFF/, '');
/** The rows under the header that findTable found. */
export const tableText = (buffer: Buffer, start = 0) => csvText(buffer).replace(/\r\n?/g, '\n').slice(start);

const cellsOf = (line: string, separator: string) => {
    const cells: string[] = [];
    let cell = '', quoted = false;
    for (const char of line) {
        if (char === '"') quoted = !quoted;
        else if (char === separator && !quoted) { cells.push(cell.trim()); cell = ''; }
        else cell += char;
        if (cells.length > MAX_COLUMNS) return cells;
    }
    return [...cells, cell.trim()];
};

/** The separator, header and column names of a CSV, or null when it does not look like a table. */
export const findTable = (buffer: Buffer): Table | null => {
    const lines = tableText(buffer).split('\n', LINES_SEARCHED);
    const readings = [',', ';', '\t'].map((separator) => {
        const rows = lines.map((line) => cellsOf(line, separator));
        const dated = rows.map((cells) => cells.length > 1 && cells.some((cell) => splitDate(cell)));
        const roles = rows.map((cells, i) => (dated[i] ? 0 : new Set(cells.flatMap((cell) => headerRole(cell) ?? [])).size));
        const width = rows.reduce((most, cells) => Math.max(most, cells.length), 0);
        const best = Math.max(...roles);
        return { separator, rows, dated, header: best >= 2 ? roles.indexOf(best) : -1, best: best >= 2 ? best : 0, days: dated.filter(Boolean).length, width };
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
    const sample = rows.slice(firstRow).filter((cells) => cells.some(Boolean)).slice(0, SAMPLE_ROWS);
    const count = Math.max(headerAt >= 0 ? rows[headerAt].length : 0, ...sample.map((cells) => cells.length));
    return {
        start: lines.slice(0, firstRow).reduce((length, line) => length + line.length + 1, 0),
        separator,
        hasHeader: headerAt >= 0,
        names: Array.from({ length: count }, (_, i) => ((headerAt >= 0 && rows[headerAt][i]) || `Column ${i + 1}`).slice(0, 60)),
        sample,
    };
};

const noColumns = (): Columns => ({
    date: null, description: null, amount: null, moneyOut: null, moneyIn: null, type: null, category: null, currency: null,
    layout: null, dateOrder: null, decimal: null, minus: null, blank: null, expenseCategory: null, incomeCategory: null,
});

/** A first choice of columns. A guess that decides money in or out needs proof in the cells, not only a name. */
export const guessColumns = ({ names, sample, hasHeader }: Table): Columns => {
    const columns = noColumns();
    const roles = names.map((name) => (hasHeader ? headerRole(name) : undefined));
    const filled = names.map((_, i) => sample.map((row) => row[i] ?? '').filter((cell) => !isBlankCell(cell)));
    const mostly = (i: number, test: (cell: string) => unknown) => filled[i].length > 0 && filled[i].filter(test).length * 2 > filled[i].length;
    const isDate = names.map((_, i) => mostly(i, splitDate));
    const isMoney = names.map((_, i) => !isDate[i] && mostly(i, (cell) => {
        const parts = splitAmount(cell);
        return parts && (readNumber(parts.core, '.') ?? readNumber(parts.core, ',')) !== null;
    }));
    const isDirection = names.map((_, i) => mostly(i, wordDirection));
    const find = (role: string, fits: boolean[]) => {
        const at = names.findIndex((_, i) => roles[i] === role && fits[i]);
        return at < 0 ? null : at;
    };
    const all = names.map(() => true);

    columns.date = find('date', isDate);
    if (columns.date === null && isDate.includes(true)) columns.date = isDate.indexOf(true);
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
        columns.amount = find('amount', isMoney) ?? find('both', isMoney) ?? (money.length === 1 ? money[0] : null);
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
    if (given.size) return null;
    // Columns of a layout that is not in use are dropped, so they cannot clash with the ones that are.
    if (columns.layout === 'two') columns.amount = null;
    else columns.moneyOut = columns.moneyIn = null;
    if (columns.layout !== 'words') columns.type = null;
    const used = COLUMN_FIELDS.flatMap((field) => columns[field] ?? []);
    return new Set(used).size === used.length ? columns : null;
};

// ── Reading rows ─────────────────────────────────────────────────────────────

interface Money { parts: AmountParts; cell: string; type: Direction | 'blank' | null }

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
            if (!isZero(parts.core)) used.push({ parts, cell, type });
        }
        if (used.length > 1) return { error: 'has both money out and money in' };
        return used[0] ?? { error: 'amount is empty' };
    }
    const cell = cellAt(row, columns.amount);
    if (isBlankCell(cell)) return { error: 'amount is empty' };
    const parts = read(cell);
    if ('error' in parts) return parts;
    if (columns.layout === 'letters') return { parts, cell, type: parts.direction ?? 'blank' };
    if (columns.layout === 'sign') {
        return parts.direction ? { error: `"${shortCell(cell)}" has letters that say money in or out` } : { parts, cell, type: null };
    }
    const word = cellAt(row, columns.type);
    const type = wordDirection(word);
    if (!type) return { error: `"${shortCell(word)}" does not say money in or out` };
    if (parts.direction && parts.direction !== type) return { error: `"${shortCell(cell)}" does not match "${shortCell(word)}"` };
    return { parts, cell, type };
};

const categoryOf = (row: Row, columns: Columns, storedCategories: Set<string>): string => {
    const raw = cellAt(row, columns.category).trim().toLowerCase();
    // As written first: a name stored before names were cleaned can hold a tag.
    return storedCategories.has(raw) ? raw : sanitizeText(raw);
};

interface Question {
    field: ChoiceField;
    example: string;
    detail?: string;
    sameForAll?: boolean;
    options: { value: string; day?: string; amount?: number; type?: Direction }[];
}
export interface Plan {
    columns: Columns;
    order: DateOrder;
    decimal: '.' | ',';
    minusOnExpense: boolean;
    questions: Question[];
    needsCategory: boolean;
    missing: string[];
}

const ORDERS: DateOrder[] = ['dmy', 'mdy', 'ymd'];

/** Reads every row once to learn what the file proves and what only the user can say. */
export const planColumns = async (rows: AsyncIterable<{ row: Row }>, columns: Columns, storedCategories: Set<string>): Promise<Plan> => {
    const fits: Record<DateOrder, number> = { dmy: 0, mdy: 0, ymd: 0 };
    // One date for each set of orders it can be read in.
    const dateExamples = new Map<string, { days: (Day | null)[]; text: string; readings: number }>();
    const proofs = { '.': 0, ',': 0 };
    let unclear = '';
    const signs = { expense: { minus: 0, plus: 0 }, blank: { minus: 0, plus: 0 } };
    let blankExample: { cell: string; detail: string } | null = null;
    let signExample: { cell: string; detail: string; negative: boolean } | null = null;
    let needsCategory = columns.category === null;

    for await (const { row } of rows) {
        const date = splitDate(cellAt(row, columns.date));
        if (date && !date.fixed) {
            const days = ORDERS.map((order) => dayIn(date, order));
            ORDERS.forEach((order, i) => { if (days[i]) fits[order]++; });
            const key = ORDERS.filter((_, i) => days[i]).join();
            const readings = new Set(days.flatMap((day) => (day ? dayText(day) : []))).size;
            // 5/12 shows the difference, 5/5 does not.
            if (readings > (dateExamples.get(key)?.readings ?? 0)) dateExamples.set(key, { days, readings, text: date.numbers.join('/') });
        }
        needsCategory ||= !categoryOf(row, columns, storedCategories);

        const money = moneyOf(row, columns);
        if ('error' in money || isZero(money.parts.core)) continue;
        const { parts, cell, type } = money;
        const proof = decimalProof(parts.core);
        if (proof === 'unclear') unclear ||= parts.core;
        else if (proof) proofs[proof]++;
        const example = { cell: shortCell(cell.trim()), detail: shortCell(sanitizeText(cellAt(row, columns.description)) || '') };
        if (type === 'expense' || type === 'blank') signs[type][parts.negative ? 'minus' : 'plus']++;
        if (type === 'blank') blankExample ??= example;
        if (type === null && (!signExample || (parts.negative && !signExample.negative))) signExample = { ...example, negative: parts.negative };
    }

    const questions: Question[] = [];

    const most = Math.max(fits.dmy, fits.mdy, fits.ymd);
    const orders = most ? ORDERS.filter((order) => fits[order] === most) : ORDERS.slice(0, 1);
    if (orders.length > 1) {
        const example = [...dateExamples.values()].filter(({ days }) => orders.every((order) => days[ORDERS.indexOf(order)]))
            .sort((a, b) => b.readings - a.readings)[0];
        const options = orders.map((value) => ({ value, ...(example && { day: dayText(example.days[ORDERS.indexOf(value)]!) }) }));
        const mixed = [...dateExamples.keys()].some((key) => orders.some((order) => !key.includes(order)));
        if (mixed || new Set(options.map(({ day }) => day)).size > 1) questions.push({ field: 'dateOrder', example: example?.text ?? '', options });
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
        // The answer counts only while the question stands, so one given for another column is ignored.
        order: isAsked('dateOrder') && columns.dateOrder ? columns.dateOrder : orders[0],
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
    const { columns } = plan;
    const refuse = (error: string) => ({ rowNum, error });

    const dateCell = cellAt(row, columns.date);
    const date = splitDate(dateCell);
    const day = date && dayIn(date, plan.order);
    if (!date || !day) return refuse(`invalid date "${shortCell(dateCell)}"`);

    const description: string = sanitizeText(cellAt(row, columns.description));
    if (!description) return refuse('description is empty');
    if (description.length > MAX_DESCRIPTION_LENGTH) return refuse(`description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`);

    const money = moneyOf(row, columns);
    if ('error' in money) return refuse(money.error);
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
        || pastCategories.get(`${type}|${description.toLowerCase()}`)
        || (type === 'expense' ? columns.expenseCategory : columns.incomeCategory);
    if (!category) return refuse('category is empty');
    if (category.length > MAX_CATEGORY_LENGTH) return refuse(`category must be ${MAX_CATEGORY_LENGTH} characters or fewer`);

    const time = readTime(date, day, fallbackTz);
    const currency = cellAt(row, columns.currency).trim().toLowerCase();
    return {
        rowNum,
        description,
        amount,
        category,
        type,
        currency: /^[a-z]{3}$/.test(currency) ? currency : parts.currency ?? fallbackCurrency,
        time: time.toDate(),
        timezone: fallbackTz,
        ym: time.format('YYYY-MM'),
        day: time.format('YYYY-MM-DD'),
    };
};
