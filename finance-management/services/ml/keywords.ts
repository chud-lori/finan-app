// Bilingual (EN/ID) keyword taxonomy.
export const KEYWORD_RULES = {
  essential: [
    // Food (basic)
    'food', 'groceries', 'grocery', 'supermarket', 'market', 'pasar',
    'makan', 'nasi', 'warung', 'beli makan', 'sembako', 'sayur',
    'snack', 'cemilan', 'jajanan', 'makanan', 'minuman', 'drinks',
    'beras', 'telur', 'ayam', 'bakery', 'takeaway',
    'bubur', 'warteg', 'dapur', 'galon',
    'sarapan', 'lunch', 'dinner', 'breakfast', 'makan pagi', 'makan siang', 'makan malam',
    // Housing
    'rent', 'rental', 'housing', 'kost', 'kos', 'kontrakan', 'sewa rumah',
    'mortgage', 'cicilan rumah', 'ipl', 'iuran rt', 'iuran sampah',
    'renovasi', 'sabun', 'deterjen',
    'household', 'plumber', 'tukang', 'living budget', 'monthly budget',
    // Household services
    'laundry', 'binatu', 'cuci baju', 'dry cleaning', 'cuci kering',
    'cleaning service', 'pembantu', 'art', 'asisten rumah tangga',
    // Utilities
    'utilities', 'electricity', 'listrik', 'water', 'air', 'pam',
    'bill', 'bills', 'kuota', 'gas', 'internet', 'wifi', 'phone', 'pulsa', 'paket data', 'token listrik',
    // Transport (commute)
    'transport', 'transportation', 'commute', 'bus', 'train', 'mrt', 'lrt',
    'ojek', 'bensin', 'fuel', 'petrol', 'bbm', 'toll', 'parkir',
    'transjakarta', 'krl', 'kereta', 'ojol', 'ganti oli', 'stnk',
    'motor', 'motorcycle', 'sepeda motor', 'mobil', 'car', 'angkot', 'angkutan',
    'grab car', 'gocar', 'taksi', 'taxi', 'gasoline', 'vehicle', 'kendaraan', 'parking',
    // Obligations
    'biaya admin', 'student loan', 'tax', 'taxes', 'pajak', 'utang', 'bayar utang', 'bank fees',
    // Health & medical
    'health', 'medical', 'medicine', 'obat', 'hospital', 'rumah sakit',
    'clinic', 'klinik', 'dokter', 'doctor', 'pharmacy', 'apotek',
    'vitamins', 'vitamin', 'dentist', 'kacamata', 'personal care',
    // Insurance
    'insurance', 'asuransi', 'bpjs',
    // Education
    'education', 'school', 'sekolah', 'tuition', 'spp', 'kursus', 'les',
    'university', 'kampus', 'semester', 'course', 'lesson',
    // Childcare
    'childcare', 'daycare', 'baby', 'bayi', 'susu bayi', 'popok', 'diapers',
  ],
  discretionary: [
    // Dining out / café
    'dining', 'dining out', 'restaurant', 'cafe', 'coffee', 'kopi',
    'boba', 'bubble tea', 'fastfood', 'fast food', 'jajan',
    'nongkrong', 'hangout', 'ngopi', 'es krim', 'martabak', 'eating out', 'starbucks',
    // Entertainment
    'entertainment', 'hiburan', 'cinema', 'bioskop', 'konser', 'concert',
    'event', 'tiket', 'ticket', 'tickets', 'nonton', 'movies', 'karaoke', 'party', 'cable tv',
    // Shopping / fashion
    'shopping', 'belanja', 'clothes', 'fashion', 'pakaian', 'baju',
    'sepatu', 'shoes', 'tas', 'bag', 'accessories', 'aksesoris',
    // Travel / vacation
    'travel', 'vacation', 'holiday', 'liburan', 'wisata', 'hotel',
    'jalan jalan', 'oleh oleh', 'mudik', 'trip', 'villa', 'airport lounge',
    'airbnb', 'flight', 'pesawat', 'tiket pesawat',
    // Fitness / sport
    'golf', 'badminton', 'cardio', 'sewa lapangan',
    'sport', 'sports', 'gym', 'fitness', 'olahraga', 'futsal',
    // Subscriptions / digital
    'subscription', 'langganan', 'streaming', 'netflix', 'spotify', 'youtube',
    'disney', 'hbo', 'prime video',
    // Beauty / personal care
    'beauty', 'kecantikan', 'salon', 'spa', 'skincare', 'makeup',
    'barbershop', 'barber', 'pangkas', 'haircut', 'potong rambut',
    'parfum', 'perawatan wajah', 'nail art',
    'me time', 'self reward', 'healing',
    // Gadgets / electronics
    'gadget', 'electronics', 'elektronik', 'hp', 'smartphone',
    // Alcohol / nightlife
    'cigar', 'cigarettes', 'rokok',
    'alcohol', 'bar', 'pub', 'nightclub', 'rooftop',
    // Hobbies
    'hobby', 'hobbies', 'gaming', 'game', 'games', 'buku', 'book', 'art supplies', 'artwork', 'toys', 'mainan',
    // Pets
    'pet', 'pets', 'vet', 'hewan peliharaan', 'kucing', 'anjing',
  ],
  savings: [
    'saving', 'savings', 'tabungan', 'menabung', 'nabung',
    'investment', 'invest', 'investing', 'investasi',
    'stock', 'stocks', 'saham', 'reksa dana', 'reksadana',
    'mutual fund', 'bonds', 'obligasi',
    'crypto', 'cryptocurrency', 'bitcoin', 'eth',
    'dana pendidikan', 'rainy day fund', 'brokerage', 'etf', '401k', 'ira', 'index funds',
    'retirement', 'pension', 'pensiun', 'dana pensiun',
    'emergency fund', 'dana darurat',
    'deposit', 'deposito', 'time deposit',
    'property', 'properti', 'tanah', 'rumah investasi',
    'gold', 'emas', 'logam mulia',
  ],
  social: [
    'gift', 'gifts', 'present', 'hadiah', 'kado',
    'offering', 'pinjaman teman', 'amplop', 'kurban', 'uang kas',
    'donation', 'donate', 'charity', 'sedekah', 'zakat', 'infaq', 'wakaf',
    'sharing', 'berbagi',
    'family', 'keluarga', 'parents', 'orang tua', 'saudara',
    'wedding', 'pernikahan', 'nikahan', 'kondangan', 'walimah',
    'funeral', 'duka', 'lelayu',
    'gathering', 'arisan', 'reuni',
    'social', 'socializing',
    'transfer', 'kirim uang', 'send money',
    'tip', 'tips',
    'traktir', 'mentraktir',
  ],
  income: [
    'salary', 'gaji', 'upah', 'wage',
    'freelance', 'freelancing', 'project income', 'fee', 'honorarium',
    'business income', 'revenue', 'profit', 'usaha', 'pendapatan',
    'dividend', 'dividen',
    'interest income', 'bunga tabungan',
    'bonus', 'thr', 'commission', 'komisi',
    'rental income', 'passive income', 'sampingan',
    'refund', 'cashback', 'reimburse',
    'allowance', 'uang saku',
  ],
};
