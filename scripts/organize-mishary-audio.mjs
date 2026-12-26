/**
 * Organizes Sheikh Mishary Rashid Alafasy's 114 surah MP3 files into the canonical folder:
 *   public/audio/mishary-alafasy/001-al-fatihah.mp3 ... 114-an-nas.mp3
 * Validates every MP3 file header (ID3 or MPEG frame sync), computes exact duration from
 * verified QDC timestamps, and generates `public/audio/mishary-alafasy/catalog.json`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { getSurahMeta } from 'quran-meta/hafs';

const SURAH_SLUGS = [
  'al-fatihah','al-baqarah','ali-imran','an-nisa','al-maidah','al-anam','al-araf','al-anfal','at-tawbah','yunus',
  'hud','yusuf','ar-rad','ibrahim','al-hijr','an-nahl','al-isra','al-kahf','maryam','taha',
  'al-anbiya','al-hajj','al-muminun','an-nur','al-furqan','ash-shuara','an-naml','al-qasas','al-ankabut','ar-rum',
  'luqman','as-sajdah','al-ahzab','saba','fatir','ya-sin','as-saffat','sad','az-zumar','ghafir',
  'fussilat','ash-shura','az-zukhruf','ad-dukhan','al-jathiyah','al-ahqaf','muhammad','al-fath','al-hujurat','qaf',
  'adh-dhariyat','at-tur','an-najm','al-qamar','ar-rahman','al-waqiah','al-hadid','al-mujadila','al-hashr','al-mumtahanah',
  'as-saff','al-jumuah','al-munafiqun','at-taghabun','at-talaq','at-tahrim','al-mulk','al-qalam','al-haqqah','al-maarij',
  'nuh','al-jinn','al-muzzammil','al-muddaththir','al-qiyamah','al-insan','al-mursalat','an-naba','an-naziat','abasa',
  'at-takwir','al-infitar','al-mutaffifin','al-inshiqaq','al-buruj','at-tariq','al-ala','al-ghashiyah','al-fajr','al-balad',
  'ash-shams','al-layl','ad-duhaa','ash-sharh','at-tin','al-alaq','al-qadr','al-bayyinah','az-zalzalah','al-adiyat',
  'al-qariah','at-takathur','al-asr','al-humazah','al-fil','quraysh','al-maun','al-kawthar','al-kafirun','an-nasr',
  'al-masad','al-ikhlas','al-falaq','an-nas',
];

const SRC_DIR = path.resolve(process.cwd(), 'local-audio', 'alafasy');
const DEST_DIR = path.resolve(process.cwd(), 'public', 'audio', 'mishary-alafasy');
fs.mkdirSync(DEST_DIR, { recursive: true });

function pad3(n) {
  return String(n).padStart(3, '0');
}

function isValidMp3File(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (stat.size < 16_000) return false;
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    // Check ID3 header ("ID3") OR raw MPEG frame sync (0xFF 0xE0+)
    const hasId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const hasMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return hasId3 || hasMpegSync;
  } finally {
    fs.closeSync(fd);
  }
}

// Load verified QDC timestamps if present
let timestampsMap = {};
const srcTs = path.join(SRC_DIR, 'timestamps.json');
const destTs = path.join(DEST_DIR, 'timestamps.json');
if (fs.existsSync(srcTs)) {
  timestampsMap = JSON.parse(fs.readFileSync(srcTs, 'utf8'));
  fs.copyFileSync(srcTs, destTs);
} else if (fs.existsSync(destTs)) {
  timestampsMap = JSON.parse(fs.readFileSync(destTs, 'utf8'));
}

const surahs = [];
let verifiedCount = 0;
let totalBytes = 0;
let totalDurationSec = 0;

for (let s = 1; s <= 114; s++) {
  const slug = SURAH_SLUGS[s - 1];
  const fileName = `${pad3(s)}-${slug}.mp3`;
  const srcFile = path.join(SRC_DIR, `${pad3(s)}.mp3`);
  const destFile = path.join(DEST_DIR, fileName);

  // Link or copy into public/audio/mishary-alafasy/{fileName} without duplicating disk usage when possible
  if (!fs.existsSync(destFile) && fs.existsSync(srcFile)) {
    try {
      fs.linkSync(srcFile, destFile);
    } catch {
      fs.copyFileSync(srcFile, destFile);
    }
  }

  const valid = isValidMp3File(destFile);
  const sizeBytes = fs.existsSync(destFile) ? fs.statSync(destFile).size : 0;
  const meta = getSurahMeta(s);
  const tsList = Array.isArray(timestampsMap[String(s)]) ? timestampsMap[String(s)] : [];
  const lastEndMs = tsList.length ? tsList[tsList.length - 1].timestampTo : 0;
  const durationSec = lastEndMs > 0 ? Math.round(lastEndMs / 1000) : Math.round(sizeBytes / 16_000);

  if (valid) {
    verifiedCount++;
    totalBytes += sizeBytes;
    totalDurationSec += durationSec;
  }

  surahs.push({
    surahNumber: s,
    nameAr: meta.name,
    slug,
    fileName,
    localPath: `/audio/mishary-alafasy/${fileName}`,
    durationSec,
    sizeBytes,
    sizeMB: Number((sizeBytes / 1024 / 1024).toFixed(2)),
    verified: valid,
    hasVerseTimestamps: tsList.length > 0,
    riwaya: 'حفص عن عاصم',
    source: 'QuranicAudio (QDC) / Quran Foundation',
    license:
      'حقوق التلاوة الصوتية محفوظة للشيخ مشاري العفاسي؛ يُسمح بالاستخدام الشخصي المحلي أو البث المباشر المنسوب دون إعادة استضافة/توزيع عام إلا بإذن خطي.',
  });
}

const catalog = {
  reciterId: 'alafasy',
  reciterNameAr: 'مشاري بن راشد العفاسي',
  reciterNameEn: 'Mishary Rashid Alafasy',
  riwaya: 'حفص عن عاصم',
  style: 'مرتل',
  format: 'MP3 (128 kbps)',
  totalSurahs: 114,
  verifiedLocalSurahs: verifiedCount,
  totalBytes,
  totalMB: Number((totalBytes / 1024 / 1024).toFixed(1)),
  totalDurationSec,
  source: 'QuranicAudio (QDC) / Quran Foundation',
  licenseSummary:
    'ملفات التلاوة للاستخدام الشخصي المحلي فقط ولا تُرفع إلى GitHub أو الاستضافة العامة بدون تصريح إعادة توزيع؛ للنشر العام على Vercel يُستخدم البث المرخص أو تخزين خارجي مصرح عبر VITE_AUDIO_BASE_URL.',
  generatedAt: new Date().toISOString(),
  surahs,
};

fs.writeFileSync(path.join(DEST_DIR, 'catalog.json'), JSON.stringify(catalog, null, 2));
console.log(
  JSON.stringify(
    {
      verifiedLocalSurahs: verifiedCount,
      totalSurahs: 114,
      totalMB: catalog.totalMB,
      catalogPath: path.join(DEST_DIR, 'catalog.json'),
    },
    null,
    2,
  ),
);
