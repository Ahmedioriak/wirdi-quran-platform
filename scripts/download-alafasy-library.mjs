import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const OUT_DIR = path.resolve(process.cwd(), 'local-audio', 'alafasy');
fs.mkdirSync(OUT_DIR, { recursive: true });

function pad3(n) {
  return String(n).padStart(3, '0');
}

function writeManifest() {
  const availableSurahs = [];
  let totalBytes = 0;
  for (let s = 1; s <= 114; s++) {
    const p = path.join(OUT_DIR, `${pad3(s)}.mp3`);
    if (fs.existsSync(p)) {
      const sz = fs.statSync(p).size;
      if (sz > 10_000) {
        availableSurahs.push(s);
        totalBytes += sz;
      }
    }
  }
  const manifest = {
    reciterId: 'alafasy',
    reciterNameAr: 'مشاري بن راشد العفاسي',
    source: 'QuranicAudio (QDC) — Personal Offline Local Copy',
    surahCount: availableSurahs.length,
    availableSurahs,
    totalBytes,
    totalMB: Number((totalBytes / 1024 / 1024).toFixed(1)),
    hasTimestamps: fs.existsSync(path.join(OUT_DIR, 'timestamps.json')),
    downloadedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function downloadSurah(surahNumber, retries = 4) {
  const url = `https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/${surahNumber}.mp3`;
  const destPath = path.join(OUT_DIR, `${pad3(surahNumber)}.mp3`);

  // Fast skip if already downloaded with matching size
  if (fs.existsSync(destPath)) {
    const existingSize = fs.statSync(destPath).size;
    if (existingSize > 10_000) {
      try {
        const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
        const expected = Number(head.headers.get('content-length') || 0);
        if (head.ok && (expected === 0 || existingSize === expected)) {
          return existingSize;
        }
      } catch {
        // Keep existing valid file if offline
        return existingSize;
      }
    }
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const tmpPath = `${destPath}.part`;
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpPath));
      fs.renameSync(tmpPath, destPath);
      return fs.statSync(destPath).size;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  return 0;
}

// Priority order: Al-Fatiha, Juz Amma (78..114), Al-Mulk, Al-Waqi'ah, Ar-Rahman, Yasin, Al-Kahf, Al-Baqara, then rest
const priority = [
  1,
  ...Array.from({ length: 37 }, (_, i) => 114 - i), // 114..78 (Juz Amma — small & fast!)
  67, 56, 55, 36, 18, 2,
];
const seen = new Set(priority);
const orderedSurahs = [...priority];
for (let s = 3; s <= 77; s++) {
  if (!seen.has(s)) orderedSurahs.push(s);
}

writeManifest();

let idx = 0;
await Promise.all(
  Array.from({ length: 3 }, async () => {
    while (idx < orderedSurahs.length) {
      const s = orderedSurahs[idx++];
      try {
        await downloadSurah(s);
        const m = writeManifest();
        if (m.surahCount % 5 === 0 || s === 1 || s === 2 || s === 18 || m.surahCount === 114) {
          console.log(`Progress: ${m.surahCount}/114 surahs (${m.totalMB} MB) — just finished Surah ${s}`);
        }
      } catch (e) {
        console.error(`Failed Surah ${s}:`, e.message);
      }
    }
  }),
);

const finalManifest = writeManifest();
console.log(`DONE: ${finalManifest.surahCount}/114 surahs (${finalManifest.totalMB} MB) in ${OUT_DIR}`);
