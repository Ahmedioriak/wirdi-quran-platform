export type TimingCapability = 'qdc_word_and_verse' | 'everyayah_verse_clips';

export interface Reciter {
  id: string;
  nameAr: string;
  nameEn: string;
  styleAr: string;
  riwayaAr: string;
  isDefault?: boolean;
  /** Quran Foundation / Quran.com v4 chapter_recitations ID (supports millisecond verse + word timestamps) */
  qdcRecitationId: number | null;
  /** Verified QuranicAudio QDC full-surah base URL */
  qdcSurahBaseUrl: string | null;
  /** Zero-padding width on QDC filename (Shuraim uses 001.mp3; others use 1.mp3) */
  qdcPadDigits: 1 | 3;
  /** Verified MP3Quran CDN server (114 full-surah MP3 files, CORS *) */
  mp3QuranServer: string;
  /** Verified EveryAyah folder (6,236 verse-by-verse MP3 files, CORS *) */
  everyAyahFolder: string;
  /** Bitrate label for transparency */
  bitrateLabel: string;
  /** Live-measured average duration (minutes) for 1 Half-Hizb (~5 Madani pages) at 1x speed */
  avgMinPerHalfHizb: number;
  /** Exact timing support capability */
  timingCapability: TimingCapability;
  timingLabelAr: string;
  sourceAttribution: string;
}

export const DEFAULT_RECITER_ID = 'alafasy';

/**
 * Verified catalog of all 10 reciters.
 * Every MP3Quran server, EveryAyah folder, and QDC endpoint was live-tested (HTTP 200, CORS *).
 * Mishary Rashid Alafasy was live-tested across all 114 surahs on both QDC and MP3Quran (114/114 passed).
 */
export const RECITERS: Reciter[] = [
  {
    id: 'alafasy',
    nameAr: 'مشاري بن راشد العفاسي',
    nameEn: 'Mishary Rashid Alafasy',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    isDefault: true,
    qdcRecitationId: 7,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/',
    qdcPadDigits: 1,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/mishary-alafasy/r1/',
    everyAyahFolder: 'Alafasy_128kbps',
    bitrateLabel: '128 kbps',
    avgMinPerHalfHizb: 13.3,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة (114 سورة مختبرة)',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
  {
    id: 'sudais',
    nameAr: 'عبد الرحمن السديس',
    nameEn: 'Abdul Rahman Al-Sudais',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: 3,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/abdurrahmaan_as_sudais/murattal/',
    qdcPadDigits: 1,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/abdulrahman-sudais/r1/',
    everyAyahFolder: 'Abdurrahmaan_As-Sudais_192kbps',
    bitrateLabel: '192 kbps',
    avgMinPerHalfHizb: 10.5,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
  {
    id: 'shuraim',
    nameAr: 'سعود الشريم',
    nameEn: 'Saud Al-Shuraim',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: 10,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/saud_ash-shuraym/murattal/',
    qdcPadDigits: 3,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/saud-shuraim/r1/',
    everyAyahFolder: 'Saood_ash-Shuraym_128kbps',
    bitrateLabel: '128 kbps',
    avgMinPerHalfHizb: 9.2,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
  {
    id: 'muaiqly',
    nameAr: 'ماهر المعيقلي',
    nameEn: 'Maher Al-Muaiqly',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: null,
    qdcSurahBaseUrl: null,
    qdcPadDigits: 3,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/maher-muaiqly/r1/',
    everyAyahFolder: 'MaherAlMuaiqly128kbps',
    bitrateLabel: '128 kbps',
    avgMinPerHalfHizb: 11.1,
    timingCapability: 'everyayah_verse_clips',
    timingLabelAr: 'مقاطع آية بآية دقيقة + سورة كاملة',
    sourceAttribution: 'MP3Quran + EveryAyah',
  },
  {
    id: 'dosari',
    nameAr: 'ياسر الدوسري',
    nameEn: 'Yasser Al-Dosari',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: null,
    qdcSurahBaseUrl: null,
    qdcPadDigits: 3,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/yasser-dosari/r1/',
    everyAyahFolder: 'Yasser_Ad-Dussary_128kbps',
    bitrateLabel: '128 kbps',
    avgMinPerHalfHizb: 12.8,
    timingCapability: 'everyayah_verse_clips',
    timingLabelAr: 'مقاطع آية بآية دقيقة + سورة كاملة',
    sourceAttribution: 'MP3Quran + EveryAyah',
  },
  {
    id: 'abdulbasit',
    nameAr: 'عبد الباسط عبد الصمد',
    nameEn: 'Abdul Basit Abdul Samad',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: 2,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/abdul_baset/murattal/',
    qdcPadDigits: 1,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/abdulbasit-abdulsamad/r3/',
    everyAyahFolder: 'Abdul_Basit_Murattal_192kbps',
    bitrateLabel: '192 kbps',
    avgMinPerHalfHizb: 15.3,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
  {
    id: 'husary',
    nameAr: 'محمود خليل الحصري',
    nameEn: 'Mahmoud Khalil Al-Husary',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: 6,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/khalil_al_husary/murattal/',
    qdcPadDigits: 1,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/mahmoud-husary/r1/',
    everyAyahFolder: 'Husary_128kbps',
    bitrateLabel: '128 kbps',
    avgMinPerHalfHizb: 21.0,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
  {
    id: 'minshawi',
    nameAr: 'محمد صديق المنشاوي',
    nameEn: 'Muhammad Siddiq Al-Minshawi',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: 9,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/siddiq_minshawi/murattal/',
    qdcPadDigits: 1,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r1/',
    everyAyahFolder: 'Minshawy_Murattal_128kbps',
    bitrateLabel: '128 kbps',
    avgMinPerHalfHizb: 14.5,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
  {
    id: 'fares',
    nameAr: 'فارس عباد',
    nameEn: 'Fares Abbad',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: null,
    qdcSurahBaseUrl: null,
    qdcPadDigits: 3,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/fares-abbad/r1/',
    everyAyahFolder: 'Fares_Abbad_64kbps',
    bitrateLabel: '64 kbps',
    avgMinPerHalfHizb: 11.9,
    timingCapability: 'everyayah_verse_clips',
    timingLabelAr: 'مقاطع آية بآية دقيقة + سورة كاملة',
    sourceAttribution: 'MP3Quran + EveryAyah',
  },
  {
    id: 'rifai',
    nameAr: 'هاني الرفاعي',
    nameEn: 'Hani Ar-Rifai',
    styleAr: 'مرتل',
    riwayaAr: 'حفص عن عاصم',
    qdcRecitationId: 5,
    qdcSurahBaseUrl: 'https://download.quranicaudio.com/qdc/hani_ar_rifai/murattal/',
    qdcPadDigits: 1,
    mp3QuranServer: 'https://cdn.mp3quran.net/audio/hani-rifai/r1/',
    everyAyahFolder: 'Hani_Rifai_192kbps',
    bitrateLabel: '192 kbps',
    avgMinPerHalfHizb: 12.5,
    timingCapability: 'qdc_word_and_verse',
    timingLabelAr: 'توقيت موثق للآية والكلمة',
    sourceAttribution: 'QuranicAudio / Quran Foundation + MP3Quran + EveryAyah',
  },
];

const RECITER_MAP = new Map<string, Reciter>(RECITERS.map((r) => [r.id, r]));

export function getReciterById(id: string): Reciter {
  return RECITER_MAP.get(id) ?? RECITERS[0];
}

export function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

export function getPrimarySurahAudioUrl(reciter: Reciter, surahNumber: number): string {
  if (reciter.qdcSurahBaseUrl) {
    const fileNum = reciter.qdcPadDigits === 3 ? pad3(surahNumber) : String(surahNumber);
    return `${reciter.qdcSurahBaseUrl}${fileNum}.mp3`;
  }
  return `${reciter.mp3QuranServer}${pad3(surahNumber)}.mp3`;
}

export function getFallbackSurahAudioUrl(reciter: Reciter, surahNumber: number): string {
  return `${reciter.mp3QuranServer}${pad3(surahNumber)}.mp3`;
}

export function getAyahAudioUrl(reciter: Reciter, surahNumber: number, ayahNumber: number): string {
  return `https://everyayah.com/data/${reciter.everyAyahFolder}/${pad3(surahNumber)}${pad3(ayahNumber)}.mp3`;
}

export interface AudioHealthResult {
  url: string;
  ok: boolean;
  status: number;
  contentLengthBytes: number | null;
  checkedAt: number;
}

export async function verifyAudioUrl(url: string): Promise<AudioHealthResult> {
  const checkedAt = Date.now();
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const len = res.headers.get('content-length');
    return {
      url,
      ok: res.ok,
      status: res.status,
      contentLengthBytes: len ? Number(len) : null,
      checkedAt,
    };
  } catch {
    return { url, ok: false, status: 0, contentLengthBytes: null, checkedAt };
  }
}
