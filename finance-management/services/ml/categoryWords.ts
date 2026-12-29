// Finds one of the user's own categories from the words of a description. Every word also sits in KEYWORD_RULES.
import { asWords } from './classifier';

interface Subject {
  /** What the user may call the category, the best match first. */
  names: string[];
  words: string[];
}

export const EXPENSE_SUBJECTS: Subject[] = [
  { names: ['coffee', 'kopi'], words: ['coffee', 'kopi', 'cafe', 'ngopi', 'starbucks'] },
  { names: ['snack', 'snacks', 'jajan', 'jajanan', 'cemilan'], words: ['snack', 'cemilan', 'jajanan', 'jajan', 'boba', 'bubble tea', 'es krim', 'martabak'] },
  { names: ['grocery', 'groceries', 'sembako', 'belanja bulanan'], words: ['groceries', 'grocery', 'supermarket', 'pasar', 'sembako', 'sayur', 'beras', 'telur'] },
  { names: ['food', 'makan', 'makanan', 'dining', 'dining out', 'eating out', 'restaurant'], words: ['food', 'makan', 'makanan', 'nasi', 'warung', 'warteg', 'ayam', 'bubur', 'takeaway', 'sarapan', 'lunch', 'dinner', 'breakfast', 'makan siang', 'makan malam', 'makan pagi', 'dining', 'restaurant', 'fastfood', 'fast food'] },
  { names: ['laundry'], words: ['laundry', 'binatu', 'cuci baju', 'cuci kering', 'dry cleaning'] },
  { names: ['household', 'rumah tangga'], words: ['household', 'sabun', 'deterjen', 'galon', 'plumber', 'tukang', 'cleaning service', 'pembantu'] },
  { names: ['rent/mortgage', 'rent', 'mortgage', 'housing', 'kos', 'kost', 'kontrakan'], words: ['rent', 'mortgage', 'kos', 'kost', 'kontrakan', 'sewa rumah', 'cicilan rumah'] },
  { names: ['electricity', 'listrik', 'bill', 'bills', 'utilities', 'tagihan'], words: ['electricity', 'listrik', 'token listrik'] },
  { names: ['internet', 'wifi', 'phone', 'pulsa', 'bill', 'bills', 'utilities', 'tagihan'], words: ['internet', 'wifi', 'pulsa', 'kuota', 'paket data'] },
  { names: ['bill', 'bills', 'utilities', 'tagihan'], words: ['bill', 'bills', 'utilities', 'pam', 'ipl', 'iuran rt', 'iuran sampah'] },
  { names: ['gasoline', 'fuel', 'petrol', 'bensin', 'vehicle', 'kendaraan', 'transport', 'transportation'], words: ['gasoline', 'petrol', 'fuel', 'bensin', 'bbm'] },
  { names: ['vehicle', 'kendaraan', 'car', 'mobil', 'motor', 'transport', 'transportation'], words: ['ganti oli', 'stnk', 'vehicle', 'kendaraan'] },
  { names: ['transport', 'transportation', 'transportasi'], words: ['transport', 'bus', 'train', 'mrt', 'lrt', 'krl', 'kereta', 'transjakarta', 'ojek', 'ojol', 'angkot', 'grab car', 'gocar', 'taxi', 'taksi', 'toll', 'parkir', 'parking'] },
  { names: ['travel fares', 'travel', 'vacation', 'holiday', 'liburan'], words: ['flight', 'pesawat', 'tiket pesawat', 'hotel', 'airbnb', 'villa', 'vacation', 'liburan', 'mudik', 'travel'] },
  { names: ['health', 'medical', 'kesehatan'], words: ['medicine', 'obat', 'hospital', 'rumah sakit', 'clinic', 'klinik', 'dokter', 'doctor', 'pharmacy', 'apotek', 'vitamin', 'vitamins', 'dentist', 'bpjs'] },
  { names: ['personal care', 'beauty', 'kecantikan'], words: ['salon', 'spa', 'skincare', 'makeup', 'barbershop', 'barber', 'pangkas', 'haircut', 'potong rambut', 'parfum'] },
  { names: ['fashion', 'clothes', 'pakaian', 'shopping'], words: ['clothes', 'fashion', 'pakaian', 'baju', 'sepatu', 'shoes'] },
  { names: ['entertainment', 'hiburan', 'subscription', 'langganan'], words: ['cinema', 'bioskop', 'konser', 'concert', 'nonton', 'movies', 'karaoke', 'netflix', 'spotify', 'youtube', 'disney', 'hbo', 'streaming', 'game', 'games', 'gaming'] },
  { names: ['gadget', 'electronics', 'elektronik'], words: ['gadget', 'smartphone', 'electronics', 'elektronik'] },
  { names: ['book', 'books', 'buku'], words: ['book', 'buku'] },
  { names: ['self improve', 'education', 'pendidikan'], words: ['course', 'kursus', 'tuition', 'spp', 'lesson'] },
  { names: ['pets', 'pet', 'cat', 'dog'], words: ['pet', 'pets', 'vet', 'kucing', 'anjing'] },
  { names: ['cigar', 'cigarettes', 'rokok'], words: ['cigar', 'cigarettes', 'rokok'] },
  { names: ['taxes', 'tax', 'pajak'], words: ['tax', 'taxes', 'pajak'] },
  { names: ['sharing', 'donation', 'charity', 'sedekah'], words: ['donation', 'charity', 'sedekah', 'zakat', 'infaq', 'wakaf'] },
  { names: ['mutual fund', 'reksa dana'], words: ['mutual fund', 'reksa dana', 'reksadana'] },
  { names: ['stocks', 'stock', 'saham'], words: ['stock', 'stocks', 'saham'] },
  { names: ['savings', 'saving', 'tabungan'], words: ['savings', 'tabungan', 'menabung', 'nabung', 'emergency fund', 'dana darurat'] },
];

export const INCOME_SUBJECTS: Subject[] = [
  { names: ['salary', 'gaji'], words: ['salary', 'gaji', 'upah', 'wage'] },
  { names: ['bonus', 'thr'], words: ['bonus', 'thr'] },
  { names: ['freelance'], words: ['freelance', 'freelancing', 'honorarium'] },
  { names: ['investment', 'investasi', 'dividend', 'dividen'], words: ['dividend', 'dividen', 'interest income', 'bunga tabungan'] },
  { names: ['rental income'], words: ['rental income'] },
  { names: ['side income', 'other income'], words: ['sampingan', 'commission', 'komisi'] },
  { names: ['other income'], words: ['refund', 'cashback', 'reimburse'] },
];

/** The longest word that names a subject the user has a category for, or null. */
export const matchCategory = (description: string, type: 'income' | 'expense', categories: string[]): string | null => {
  const text = asWords(description);
  let best: { name: string | null; length: number } = { name: null, length: 0 };
  for (const { names, words } of type === 'income' ? INCOME_SUBJECTS : EXPENSE_SUBJECTS) {
    const length = Math.max(0, ...words.filter((w) => text.includes(` ${w} `)).map((w) => w.length));
    if (length <= best.length) continue;
    best = { name: names.find((n) => categories.includes(n)) ?? null, length };
  }
  return best.name;
};
