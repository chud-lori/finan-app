import { isUtf8 } from 'buffer';

export const MAX_ROW_BYTES = 64 * 1024;

/** Why a file cannot be read any further. */
export class CsvError extends Error {
    constructor(readonly reason: 'long' | 'quote') { super(`CSV ${reason}`); }
}

// Spreadsheets save with a byte order mark, and older bank software in the Windows alphabet.
export const csvText = (buffer: Buffer): string =>
    (isUtf8(buffer) ? buffer.toString('utf8') : new TextDecoder('windows-1252').decode(buffer)).replace(/^\uFEFF/, '');

/**
 * The cells of each row. A quote opens a quoted cell only at its start, so one inside a cell is plain text.
 * A cell that opens after a space or an equals sign keeps both, with its quotes: see unwrapCell.
 */
export const readCells = function* (text: string, separator = ','): Generator<string[]> {
    // As the first line ends, so do the others. A lone \r is text in a file that uses \n.
    const firstBreak = /\r\n?|\n/.exec(text)?.[0];
    const lineEnd = firstBreak === '\r' ? '\r' : '\n';
    const plain = new RegExp(`[^${separator}${lineEnd}]*`, 'y');
    const spaces = separator === '\t' ? / */y : /[ \t]*/y;
    const skip = (pattern: RegExp, at: number) => {
        pattern.lastIndex = at;
        pattern.exec(text);
        return pattern.lastIndex;
    };

    let at = 0;
    while (at < text.length) {
        const cells: string[] = [];
        const rowStart = at;
        const checkLength = (end: number) => {
            const length = end - rowStart;
            if (length > MAX_ROW_BYTES || (length * 3 > MAX_ROW_BYTES && Buffer.byteLength(text.slice(rowStart, end)) > MAX_ROW_BYTES)) throw new CsvError('long');
        };
        for (;;) {
            const start = skip(spaces, at);
            const quote = text[start] === '=' ? start + 1 : start;
            if (text[quote] === '"') {
                let end = quote + 1;
                for (;;) {
                    end = text.indexOf('"', end);
                    if (end < 0) {
                        checkLength(text.length);
                        throw new CsvError('quote');
                    }
                    if (text[end + 1] !== '"') break;
                    end += 2;
                }
                checkLength(end);
                const inner = text.slice(quote + 1, end).replace(/""/g, '"');
                cells.push(quote > at ? `${text.slice(at, quote)}"${inner}"` : inner);
                at = skip(spaces, end + 1);
                if (text[at] === '\r' && text[at + 1] === '\n') at++;
                if (at < text.length && text[at] !== separator && text[at] !== lineEnd) throw new CsvError('quote');
            } else {
                const end = skip(plain, at);
                const isWindowsEnd = lineEnd === '\n' && text[end] === '\n' && end > at && text[end - 1] === '\r';
                cells.push(text.slice(at, isWindowsEnd ? end - 1 : end));
                at = end;
            }
            if (text[at] !== separator) break;
            at++;
        }
        checkLength(at);
        at++; // the line end
        yield cells;
    }
};

/** Takes the wrapping off ="text", which stops a spreadsheet from changing the text, and off a cell quoted after a space. */
export const unwrapCell = (cell: string) => {
    const text = cell.trim();
    return /^=?"/.test(text) && text.length > 2 && text.endsWith('"') ? text.slice(text.indexOf('"') + 1, -1) : text;
};
