// Settles in code what the AI gets wrong when a question is only about one plainly named thing.
import type { AskCategory } from './question';

const set = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

const SALARY = 'salary salaries wage wages paycheck gaji gajian upah';
const GIFT = 'gift gifts present presents hadiah kado';
const CAR = 'car cars mobil';
const MOTORCYCLE = 'motorcycle motorcycles motorbike motorbikes motor';
// "gas" is left out: in Indonesian it is cooking gas.
const RUNNING = 'vehicle vehicles kendaraan gasoline fuel petrol bensin bbm';

// asked: words in the question. covers: words in a category name. not: words that make it another thing.
// add: 'alone' only when the AI chose nothing, 'missing' when nothing it chose fits, 'cost' to complete a running cost.
const SUBJECTS = [
  { types: ['income'], asked: set(`${SALARY} gajiku`), covers: set(SALARY), not: set(''), add: 'alone' },
  { types: ['spending', 'income'], asked: set('gift gifts presents hadiah kado'), covers: set(GIFT), not: set(''), add: 'missing' },
  { types: ['spending'], asked: set(`${CAR} mobilku`), covers: set(`${CAR} ${RUNNING}`), not: set(MOTORCYCLE), add: 'cost' },
  { types: ['spending'], asked: set(`${MOTORCYCLE} motorku`), covers: set(`${MOTORCYCLE} ${RUNNING}`), not: set(CAR), add: 'cost' },
];

// Words that do not change the subject. Any other word ("besides", "insurance", "and") leaves the AI's choice alone.
const PLAIN = `
  how much what was is s did do does have has ve been i my me the a an in on for from to so far total money average per each usually
  today yesterday this last past day days week weeks month months monthly year years
  january february march april may june july august september october november december
  jan feb mar apr jun jul aug sep sept oct nov dec
  berapa brp total jumlah uang duit aku saya gue gw ku nya yang yg udah sudah di pada selama buat untuk utk dari rata rata2 rerata
  hari ini kemarin kemaren minggu bulan bln sebulan tahun thn taun setahun lalu terakhir
  januari februari maret mei juni juli agustus oktober desember`;
const FILLER: Record<string, Set<string>> = {
  spending: set(`${PLAIN} spend spent spending pay paid cost costs give gave given expense expenses
    habis abis bayar keluar pengeluaran biaya kasih ngasih`),
  income: set(`${PLAIN} income earn earned get got receive received come came paid
    masuk terima nerima dapat dapet pemasukan pendapatan penghasilan cair`),
};

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// A year, or a count of days, weeks, months or years. Any other number can be part of a name, like "gaji 13".
const dropTimes = (text: string): string => text.toLowerCase()
  .replace(/\b(?:19|20)\d{2}\b/g, ' ')
  .replace(/\b\d{1,3}(?=\s*(?:days?|weeks?|months?|years?|hari|minggu|bulan|bln|tahun|thn)\b)/g, ' ');

/** The AI's categories, plus the ones the question plainly names. Only ever adds a category of this user. */
export const addNamed = (question: string, measure: string, type: string, chosen: string[], categories: AskCategory[]): string[] => {
  const filler = FILLER[type];
  if (!filler || categories.some((c) => c.saving && chosen.includes(c.name))) return chosen;
  const asked = wordsOf(dropTimes(question)).filter((w) => !filler.has(w));
  const subjects = SUBJECTS.filter((s) => s.types.includes(type) && asked.some((w) => s.asked.has(w)));
  if (!asked.every((w) => subjects.some((s) => s.asked.has(w)))) return chosen;

  const named = subjects.flatMap((subject) => {
    if (subject.add === 'alone' && chosen.length) return [];
    // Fuel belongs in what a car costs, not in its last or average payment.
    if (subject.add === 'cost' && measure !== 'total' && measure !== 'average_per_month') return [];
    const fits = categories.filter((c) => {
      const words = wordsOf(c.name);
      return !c.saving && subject.types.includes(c.income ? 'income' : 'spending')
        && words.some((w) => subject.covers.has(w)) && !words.some((w) => subject.not.has(w));
    });
    if (subject.add === 'missing' && fits.some((c) => chosen.includes(c.name))) return [];
    // A category called exactly what was asked is the one that was meant.
    const exact = fits.filter((c) => asked.includes(c.name));
    return (exact.length ? exact : fits).map((c) => c.name);
  });
  return [...new Set([...chosen, ...named])];
};
