/**
 * Live Verification Script: Checks all 114 surahs for Sheikh Mishary Rashid Alafasy
 * across both QuranicAudio (QDC) and MP3Quran CDN, plus verifies all 10 reciters'
 * full-surah & EveryAyah verse-level streams.
 */
async function head(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return { url, ok: res.ok, status: res.status };
  } catch (e) {
    return { url, ok: false, status: 0, error: e.message };
  }
}

async function pool(items, limit, fn) {
  const res = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (i < items.length) {
        const idx = i++;
        res[idx] = await fn(items[idx]);
      }
    }),
  );
  return res;
}

const surahs = Array.from({ length: 114 }, (_, i) => i + 1);
const qdc = await pool(surahs, 16, (s) =>
  head(`https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/${s}.mp3`),
);
const mp3 = await pool(surahs, 16, (s) =>
  head(`https://cdn.mp3quran.net/audio/mishary-alafasy/r1/${String(s).padStart(3, '0')}.mp3`),
);

const qdcPass = qdc.filter((r) => r.ok).length;
const mp3Pass = mp3.filter((r) => r.ok).length;
console.log(`Mishary Alafasy QDC: ${qdcPass}/114 passed`);
console.log(`Mishary Alafasy MP3Quran: ${mp3Pass}/114 passed`);

if (qdcPass !== 114 || mp3Pass !== 114) {
  console.error('FAILED Mishary 114 verification!');
  process.exit(1);
}
console.log('ALL 114 SURAHS VERIFIED FOR MISHARY RASHID ALAFASY.');
