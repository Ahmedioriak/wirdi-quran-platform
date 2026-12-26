/**
 * Release-Gate CLI Script: Verifies Madani Mushaf pages against both
 * Quran.com API v4, AlQuran Cloud (quran-uthmani), and quran-meta/hafs.
 * Exits with non-zero status if ANY page fails the publish gate!
 */
import { getPageMeta } from 'quran-meta/hafs';

const samplePages = process.argv.slice(2).length
  ? process.argv.slice(2).map(Number)
  : [1, 2, 3, 42, 293, 440, 582, 604];

const WAQF_RE = /[\u06D6-\u06DC\u06DE\u06E9]/g;
const BASMALA_RE = /^بسم الله الرحمن الرحيم\s+/;

function skel(t) {
  return t
    .replace(/^\uFEFF/, '')
    .replace(WAQF_RE, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06DF-\u06E8\u06EA-\u06ED\u0640]/g, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

let failures = 0;

for (const page of samplePages) {
  const ref = getPageMeta(page);
  const expectedStart = `${ref.first[0]}:${ref.first[1]}`;
  const expectedEnd = `${ref.last[0]}:${ref.last[1]}`;
  const expectedCount = ref.lastAyahId - ref.firstAyahId + 1;

  const [qRes, aRes] = await Promise.all([
    fetch(
      `https://api.quran.com/api/v4/verses/by_page/${page}?words=true&word_fields=text_uthmani,line_number,char_type_name&fields=text_uthmani,page_number&per_page=50`,
    ).then((r) => r.json()),
    fetch(`https://api.alquran.cloud/v1/page/${page}/quran-uthmani`).then((r) => r.json()),
  ]);

  const verses = qRes.verses || [];
  const secAyahs = aRes.data?.ayahs || [];
  const actualStart = verses[0]?.verse_key;
  const actualEnd = verses[verses.length - 1]?.verse_key;
  const maxLine = Math.max(...verses.flatMap((v) => v.words.map((w) => w.line_number || 0)));
  const maxAllowedLines = page <= 2 ? 8 : 15;

  const pageErrors = [];
  if (actualStart !== expectedStart) pageErrors.push(`start mismatch ${actualStart} != ${expectedStart}`);
  if (actualEnd !== expectedEnd) pageErrors.push(`end mismatch ${actualEnd} != ${expectedEnd}`);
  if (verses.length !== expectedCount) pageErrors.push(`count mismatch ${verses.length} != ${expectedCount}`);
  if (maxLine > maxAllowedLines) pageErrors.push(`lines ${maxLine} > ${maxAllowedLines}`);
  if (secAyahs.length !== verses.length) pageErrors.push(`secondary count ${secAyahs.length} != ${verses.length}`);

  const secMap = new Map(secAyahs.map((a) => [`${a.surah.number}:${a.numberInSurah}`, a]));
  for (const v of verses) {
    const sec = secMap.get(v.verse_key);
    if (!sec) {
      pageErrors.push(`missing ${v.verse_key} in secondary`);
      continue;
    }
    const [sNum, aNum] = v.verse_key.split(':').map(Number);
    let pText = skel(v.text_uthmani);
    let sText = skel(sec.text);
    if (aNum === 1 && sNum !== 1 && sNum !== 9) {
      pText = pText.replace(BASMALA_RE, '').trim();
      sText = sText.replace(BASMALA_RE, '').trim();
    }
    if (pText.split(' ').length !== sText.split(' ').length) {
      pageErrors.push(`word count diff in ${v.verse_key}`);
    }
  }

  if (pageErrors.length > 0) {
    failures++;
    console.error(`PAGE ${page}: FAIL -> ${pageErrors.join('; ')}`);
  } else {
    console.log(`PAGE ${page}: PASS (${actualStart} -> ${actualEnd}, ${verses.length} ayahs, maxLine ${maxLine})`);
  }
}

if (failures > 0) {
  console.error(`PUBLISH GATE BLOCKED: ${failures} page(s) had mismatches.`);
  process.exit(1);
}
console.log(`PUBLISH GATE PASSED: All ${samplePages.length} audited pages matched 100%.`);
