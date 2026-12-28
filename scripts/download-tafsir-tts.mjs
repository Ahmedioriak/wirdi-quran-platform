#!/usr/bin/env node
/**
 * Resumable local disk downloader for Google Arabic TTS Tafsir Al-Muyassar + Asbab Al-Nuzul MP3s.
 * Saves real MP3 files into `public/audio/tafsir-google-tts/SSS/AAA.mp3` + `manifest.json`
 * so the Yusr app plays Google Arabic TTS directly from local disk (0ms, 100% offline!).
 *
 * Usage:
 *   node scripts/download-tafsir-tts.mjs                 # Starter pack: Al-Fatiha + Baqarah Half-Hizb 1 (1-43) + Surahs 108-114
 *   node scripts/download-tafsir-tts.mjs --surah=18      # Download all ayahs of Surah Al-Kahf
 *   node scripts/download-tafsir-tts.mjs --surahs=1,2,36 # Download specific Surahs
 *   node scripts/download-tafsir-tts.mjs --all           # Download all 114 Surahs (6,236 ayahs, resumable)
 */

import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'audio', 'tafsir-google-tts');
const MANIFEST_PATH = path.join(OUT_DIR, 'manifest.json');

const STORIES = {
  '1:1': 'افتتح الله كتابه بالبسملة تعليماً للمؤمنين أن يبدؤوا كل عمل صالح باسم الله طلباً للبركة والعون.',
  '2:1': 'بدأت سورة البقرة بهذه الحروف المقطعة إشارةً إلى إعجاز القرآن؛ فهو مؤلَّف من نفس الحروف العربية التي يتكلمون بها ومع ذلك عجزوا عن الإتيان بمثله.',
  '2:14': 'نزلت في عبد الله بن أُبيّ وأصحابه من المنافقين بالمدينة؛ كانوا إذا لقوا المؤمنين أظهروا الإيمان، وإذا خلوا برؤسائهم قالوا إنما كنا نستهزئ بهم.',
  '2:26': 'لما ضرب الله في القرآن المثل بالذباب والعنكبوت استهزأ المشركون وقالوا كيف يذكر الله هذه الأشياء الحقيرة؟ فأنزل الله هذه الآية بياناً أنه لا يستحيي من ضرب أي مثل يوضح الحق.',
  '2:30': 'تبدأ هنا قصة خلق آدم عليه السلام حين أخبر الله الملائكة أنه جاعل في الأرض خليفة، فاستفهموا عن الحكمة، فأظهر الله لهم فضل آدم بالعلم.',
  '108:1': 'لما مات ابن النبي صلى الله عليه وسلم قال بعض المشركين كالعاص بن وائل إنه أبتر لا عقب له، فأنزل الله سورة الكوثر يبشره بالخير الكثير وبقاء ذكره ورسالته.',
  '111:1': 'لما صعد النبي صلى الله عليه وسلم على الصفا ودعا قريشاً إلى التوحيد، قال له عمه أبو لهب: تباً لك ألهذا جمعتنا؟ فأنزل الله سورة المسد.',
  '112:1': 'جاء المشركون إلى النبي صلى الله عليه وسلم يقولون: صِف لنا ربك وانسبه لنا، فأنزل الله سورة الإخلاص التي تعدل ثلث القرآن في بيان توحيد الله وصفاته.',
};

function cleanText(raw) {
  return raw
    .replace(/[\(\)\[\]\{\}«»"“”]/g, ' ')
    .replace(/\s*-\s*/g, '، ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildScript(surah, ayah, tafsirRaw) {
  let concise = cleanText(tafsirRaw);
  if (concise.length > 280) {
    const cut = concise.slice(0, 280);
    const stop = Math.max(cut.lastIndexOf('،'), cut.lastIndexOf('.'), cut.lastIndexOf(' '));
    concise = `${(stop > 120 ? cut.slice(0, stop) : cut).trim()}.`;
  }
  const story = STORIES[`${surah}:${ayah}`];
  return story ? `تفسير الآية ${ayah}. ${story} والمعنى: ${concise}` : `تفسير الآية ${ayah}: ${concise}`;
}

function splitChunks(text, maxLen = 170) {
  const norm = text.replace(/\s+/g, ' ').trim();
  if (!norm) return [];
  if (norm.length <= maxLen) return [norm];
  const parts = norm.split(/(?<=[.!؟،؛:])\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  let cur = '';
  for (const p of parts) {
    if (!cur) {
      if (p.length <= maxLen) {
        cur = p;
      } else {
        let buf = '';
        for (const w of p.split(' ')) {
          if (buf && buf.length + 1 + w.length > maxLen) {
            out.push(buf);
            buf = w;
          } else {
            buf = buf ? `${buf} ${w}` : w;
          }
        }
        if (buf) cur = buf;
      }
    } else if (cur.length + 1 + p.length <= maxLen) {
      cur = `${cur} ${p}`;
    } else {
      out.push(cur);
      cur = p;
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function fetchGoogleChunkMp3(chunk) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&client=tw-ob&q=${encodeURIComponent(chunk)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'audio/mpeg, audio/*;q=0.9',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('audio')) throw new Error(`Non-audio response: ${ct}`);
  return Buffer.from(await res.arrayBuffer());
}

async function fetchSurahTafsir(surah) {
  const res = await fetch(`https://api.alquran.cloud/v1/surah/${surah}/ar.muyassar`);
  if (!res.ok) throw new Error(`Tafsir HTTP ${res.status} for surah ${surah}`);
  const json = await res.json();
  return json?.data?.ayahs ?? [];
}

function scanExistingManifest() {
  const keys = [];
  let totalBytes = 0;
  if (!fs.existsSync(OUT_DIR)) return { keys, totalBytes };
  for (const sDir of fs.readdirSync(OUT_DIR)) {
    const fullSurah = path.join(OUT_DIR, sDir);
    if (!fs.statSync(fullSurah).isDirectory()) continue;
    const surahNum = Number(sDir);
    if (!Number.isFinite(surahNum)) continue;
    for (const f of fs.readdirSync(fullSurah)) {
      if (!f.endsWith('.mp3')) continue;
      const ayahNum = Number(f.replace('.mp3', ''));
      if (!Number.isFinite(ayahNum)) continue;
      const st = fs.statSync(path.join(fullSurah, f));
      if (st.size > 200) {
        keys.push(`${surahNum}:${ayahNum}`);
        totalBytes += st.size;
      }
    }
  }
  keys.sort((a, b) => {
    const [s1, a1] = a.split(':').map(Number);
    const [s2, a2] = b.split(':').map(Number);
    return s1 - s2 || a1 - a2;
  });
  return { keys, totalBytes };
}

function writeManifest() {
  const { keys, totalBytes } = scanExistingManifest();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    MANIFEST_PATH,
    JSON.stringify(
      {
        provider: 'google-tts',
        source: 'Tafsir Al-Muyassar (King Fahd Quran Complex) + Curated Asbab Al-Nuzul',
        totalFiles: keys.length,
        totalSizeBytes: totalBytes,
        updatedAt: new Date().toISOString(),
        ayahKeys: keys,
      },
      null,
      2,
    ),
    'utf8',
  );
  return { totalFiles: keys.length, totalBytes };
}

async function main() {
  const args = process.argv.slice(2);
  let targets = []; // Array of { surah, fromAyah, toAyah }

  const allFlag = args.includes('--all');
  const surahArg = args.find((a) => a.startsWith('--surah='));
  const surahsArg = args.find((a) => a.startsWith('--surahs='));

  if (allFlag) {
    for (let s = 1; s <= 114; s++) targets.push({ surah: s, fromAyah: 1, toAyah: 999 });
  } else if (surahArg) {
    const s = Number(surahArg.split('=')[1]);
    if (s >= 1 && s <= 114) targets.push({ surah: s, fromAyah: 1, toAyah: 999 });
  } else if (surahsArg) {
    for (const part of surahsArg.split('=')[1].split(',')) {
      const s = Number(part.trim());
      if (s >= 1 && s <= 114) targets.push({ surah: s, fromAyah: 1, toAyah: 999 });
    }
  } else {
    // Default Starter Pack: Al-Fatiha (1:1-7), Al-Baqarah Half-Hizb 1 (2:1-43), and Short Surahs 108-114!
    targets = [
      { surah: 1, fromAyah: 1, toAyah: 7 },
      { surah: 2, fromAyah: 1, toAyah: 43 },
      { surah: 108, fromAyah: 1, toAyah: 3 },
      { surah: 109, fromAyah: 1, toAyah: 6 },
      { surah: 110, fromAyah: 1, toAyah: 3 },
      { surah: 111, fromAyah: 1, toAyah: 5 },
      { surah: 112, fromAyah: 1, toAyah: 4 },
      { surah: 113, fromAyah: 1, toAyah: 5 },
      { surah: 114, fromAyah: 1, toAyah: 6 },
    ];
  }

  let downloaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const t of targets) {
    const surahDir = path.join(OUT_DIR, String(t.surah).padStart(3, '0'));
    fs.mkdirSync(surahDir, { recursive: true });
    const ayahs = await fetchSurahTafsir(t.surah);

    for (const a of ayahs) {
      const num = a.numberInSurah;
      if (num < t.fromAyah || num > t.toAyah) continue;
      const outFile = path.join(surahDir, `${String(num).padStart(3, '0')}.mp3`);
      if (fs.existsSync(outFile) && fs.statSync(outFile).size > 200) {
        skipped += 1;
        continue;
      }
      try {
        const script = buildScript(t.surah, num, a.text || '');
        const chunks = splitChunks(script, 170);
        const buffers = [];
        for (const chunk of chunks) {
          buffers.push(await fetchGoogleChunkMp3(chunk));
        }
        const combined = Buffer.concat(buffers);
        fs.writeFileSync(outFile, combined);
        downloaded += 1;
        if (downloaded % 10 === 0) {
          process.stdout.write(`Downloaded ${downloaded} ayahs (surah ${t.surah}:${num})...\n`);
        }
      } catch (err) {
        failed += 1;
        process.stderr.write(`Failed ${t.surah}:${num}: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    }
  }

  const summary = writeManifest();
  console.log(
    `DONE downloaded=${downloaded} skipped=${skipped} failed=${failed} totalFiles=${summary.totalFiles} sizeMB=${(summary.totalBytes / 1048576).toFixed(2)}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
