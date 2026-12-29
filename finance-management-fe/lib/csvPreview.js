// @ts-check

// The import finds the header with the same words (stripPreamble in controllers/transaction.js).
const HEADER_WORDS = ['description', 'title', 'amount', 'type', 'category'];

/** A file as text, in the alphabet the import uses (helpers/csvReader.ts on the server). @param {ArrayBuffer|Uint8Array} bytes */
export const csvDecode = (bytes) => {
  const text = new TextDecoder().decode(bytes);
  let broken = 0, whole = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd) broken++;
    else if (code > 0x7f) whole++;
  }
  return broken > whole ? new TextDecoder('windows-1252').decode(bytes) : text;
};

/** @param {string} line */
const cellsOf = (line) => {
  /** @type {string[]} */
  const cells = [];
  let cell = '', quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { cells.push(cell); cell = ''; }
    else cell += char;
  }
  return [...cells, cell];
};
/** @param {string} line */
const trimmedCellsOf = (line) => cellsOf(line).map(cell => cell.trim());

/** @param {string[]} lines */
const headerIndex = (lines) => lines.findIndex(line => {
  const cells = trimmedCellsOf(line.toLowerCase());
  return HEADER_WORDS.filter(word => cells.includes(word)).length >= 2;
});

/** @param {string} text */
const linesOf = (text) => text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);

// The names the import reads without help, one group for each value it needs (readImportRow in controllers/transaction.js).
const KNOWN_NAMES = [
  ['Title', 'Description', 'title', 'description'],
  ['Amount', 'amount'],
  ['Type', 'type'],
  ['Category', 'category'],
  ['Date & Time', 'Timestamp', 'Date', 'Time', 'date & time', 'time'],
];

/** Whether the import can read this file as it is. A wrong "no" only means the user is asked for the columns. @param {string} text */
export function hasKnownColumns(text) {
  const lines = linesOf(text);
  const cells = cellsOf(lines[headerIndex(lines)] ?? '');
  return KNOWN_NAMES.every(names => names.some(name => cells.includes(name)));
}

/**
 * The header and first three rows of a CSV, past any title block above the header.
 * @param {string} text @returns {{ headers: string[], rows: string[][] } | null}
 */
export function csvPreview(text) {
  const lines = linesOf(text);
  const [headers, ...rows] = lines.slice(Math.max(headerIndex(lines), 0)).slice(0, 4).map(trimmedCellsOf);
  return headers ? { headers, rows } : null;
}
