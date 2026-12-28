/**
 * Specialized Quranic Arabic (Uthmani Rasm) Phonetic Normalizer & Streaming Word-by-Word Aligner.
 *
 * Bridges the orthographic gap between canonical Madani Mushaf Uthmani script (with dagger alifs,
 * Uthmani Waw-for-Alif spellings like الصلوة/الزكوة/الحيوة, Alef Wasla, Muqatta'at, and merged
 * vocatives like يأيها) and Modern Standard Arabic / Quranic ASR transcripts (Web Speech API &
 * Tarteel Whisper ONNX).
 */

export type WordMatchStatus = 'hidden' | 'current' | 'correct' | 'missed' | 'hinted';

export interface TargetRecitationWord {
  index: number;
  verseKey: string;
  surahNumber: number;
  ayahNumber: number;
  pageNumber: number;
  positionInVerse: number;
  /** Original Uthmani Mushaf word (displayed when revealed) */
  displayText: string;
  /** Primary normalized Arabic form */
  normalized: string;
  /** All valid spoken/orthographic normalized variants (e.g. مع/بدون ألف خنجرية، حروف مقطعة) */
  variants: string[];
  /** Multi-word spoken expansions (e.g. "الٓمٓ" -> ["الف","لام","ميم"], "يَـٰٓأَيُّهَا" -> ["يا","ايها"]) */
  multiWordExpansions: string[][];
}

export interface RecitationMistake {
  wordIndex: number;
  expectedDisplay: string;
  expectedVerseKey: string;
  heardWord: string;
  timestamp: number;
}

export interface AlignmentSnapshot {
  cursor: number;
  statuses: WordMatchStatus[];
  correctCount: number;
  missedCount: number;
  hintedCount: number;
  totalWords: number;
  accuracyPercent: number;
  progressPercent: number;
  completed: boolean;
  lastMistake: RecitationMistake | null;
  lastMatchedWordIndex: number | null;
}

// All 29 Quranic Al-Huruf Al-Muqatta'at spoken expansions (normalized)
const MUQATTAAT_EXPANSIONS: Record<string, string[][]> = {
  الم: [['الف', 'لام', 'ميم']],
  المص: [['الف', 'لام', 'ميم', 'صاد']],
  الر: [['الف', 'لام', 'را']],
  المر: [['الف', 'لام', 'ميم', 'را']],
  كهيعص: [['كاف', 'ها', 'يا', 'عين', 'صاد']],
  طه: [['طا', 'ها']],
  طسم: [['طا', 'سين', 'ميم']],
  طس: [['طا', 'سين']],
  يس: [['يا', 'سين']],
  ص: [['صاد']],
  حم: [['حا', 'ميم']],
  عسق: [['عين', 'سين', 'قاف']],
  ق: [['قاف']],
  ن: [['نون']],
};

// Canonical Uthmani Rasm -> Modern Arabic spoken spelling pairs (after basic cleanup, before dagger removal)
const UTHMANI_SPECIAL_STEMS: Array<[RegExp, string]> = [
  [/صلو\u0670?ه/g, 'صلاه'],
  [/زكو\u0670?ه/g, 'زكاه'],
  [/حيو\u0670?ه/g, 'حياه'],
  [/ربو\u0670?ا?/g, 'ربا'],
  [/مشكو\u0670?ه/g, 'مشكاه'],
  [/غدو\u0670?ه/g, 'غداه'],
  [/نجو\u0670?ه/g, 'نجاه'],
  [/منو\u0670?ه/g, 'مناه'],
  [/اوليك/g, 'اولئك'],
  [/اولاءك/g, 'اولئك'],
  [/هولاء/g, 'هؤلاء'],
  [/السمو\u0670?ت/g, 'السماوات'],
  [/سمو\u0670?ت/g, 'سماوات'],
  [/الرحم\u0670?ن/g, 'الرحمن'],
  [/شيط\u0670?ن/g, 'شيطان'],
  [/ابره\u0670?م/g, 'ابراهيم'],
  [/ابرهيم/g, 'ابراهيم'],
  [/اسمع\u0670?ل/g, 'اسماعيل'],
  [/اسمعيل/g, 'اسماعيل'],
  [/اسح\u0670?ق/g, 'اسحاق'],
  [/سليم\u0670?ن/g, 'سليمان'],
  [/هر\u0670?ن/g, 'هارون'],
  [/قر\u0670?ن/g, 'قران'],
  [/سبح\u0670?ن/g, 'سبحان'],
  [/مل\u0670?يكه/g, 'ملائكه'],
  [/مليكه/g, 'ملائكه'],
  [/العلم\u0670?ن/g, 'العالمين'],
  [/علم\u0670?ن/g, 'عالمين'],
  [/ل\u0670?كن/g, 'لكن'],
];

// Single-word Uthmani merged vocatives -> valid 2-word spoken equivalents
const MERGED_VOCATIVE_PREFIXES: Array<[string, string]> = [
  ['يايها', 'ايها'],
  ['يايتها', 'ايتها'],
  ['يابني', 'بني'],
  ['يبني', 'بني'],
  ['ياقوم', 'قوم'],
  ['يقوم', 'قوم'],
  ['ياموسي', 'موسي'],
  ['يموسي', 'موسي'],
  ['ياعيسي', 'عيسي'],
  ['يعيسي', 'عيسي'],
  ['يانوح', 'نوح'],
  ['ينوح', 'نوح'],
  ['ياادم', 'ادم'],
  ['يادم', 'ادم'],
  ['ياابراهيم', 'ابراهيم'],
  ['يابراهيم', 'ابراهيم'],
  ['ياهل', 'اهل'],
  ['يااهل', 'اهل'],
  ['يارب', 'رب'],
  ['يرب', 'رب'],
  ['ياايها', 'ايها'],
  ['ياايتها', 'ايتها'],
  ['ياويلتي', 'ويلتي'],
  ['ياويلتنا', 'ويلتنا'],
  ['ياعباد', 'عباد'],
  ['ياعبادي', 'عبادي'],
  ['ياصاحبي', 'صاحبي'],
  ['يانسا', 'نسا'],
  ['ياولي', 'ولي'],
  ['يااولي', 'اولي'],
];

// Pause signs, Tajweed annotations, decorative Quranic symbols, and invisible marks
const QURAN_ANNOTATIONS_RE =
  /[\u0610-\u061A\u06D6-\u06ED\u0640\u06DF\u06E0\u06E2\u06E5\u06E6\u06EA-\u06ED\u08D3-\u08FF\u200B-\u200F\uFEFF۞۩۝﴿﴾]/g;

// Standard Arabic Harakat (excluding U+0670 Dagger Alif, which we handle specially!)
const HARAKAT_NO_DAGGER_RE = /[\u064B-\u065F]/g;

/**
 * Normalizes any Quranic Uthmani or MSA Arabic word into a clean comparable string.
 * @param keepDaggerAsAlif When true, U+0670 (الألف الخنجرية) becomes 'ا' (e.g. مَـٰلِكِ -> مالك).
 */
export function normalizeQuranWord(raw: string, keepDaggerAsAlif = false): string {
  if (!raw) return '';
  let s = raw
    .replace(QURAN_ANNOTATIONS_RE, '')
    .replace(/[^\u0621-\u064A\u064B-\u065F\u0670\u0671\s]/g, '');

  // Alef Wasla -> standard Alef
  s = s.replace(/\u0671/g, 'ا');

  // Strip regular harakat while preserving dagger alif for Uthmani stem mapping
  s = s.replace(HARAKAT_NO_DAGGER_RE, '');

  // Normalize Ta Marbuta & Alif Maqsura early so stem rules match consistently
  s = s.replace(/ة/g, 'ه').replace(/ى/g, 'ي');

  // Normalize Hamza forms
  s = s.replace(/[أإآ]/g, 'ا').replace(/[ؤئء]/g, '');

  // Handle Dagger Alif (U+0670)
  if (keepDaggerAsAlif) {
    // Replace وٰ (like الصَّلَوٰة) -> ا, يٰ -> ا, and standalone ٰ -> ا
    s = s.replace(/و\u0670/g, 'ا').replace(/ي\u0670/g, 'ا').replace(/\u0670/g, 'ا');
  } else {
    s = s.replace(/\u0670/g, '');
  }

  // Apply canonical Uthmani Rasm normalizations
  for (const [pattern, replacement] of UTHMANI_SPECIAL_STEMS) {
    s = s.replace(pattern, replacement);
  }

  // Collapse duplicate Alefs created by dagger replacement (e.g. اا -> ا)
  s = s.replace(/ا{2,}/g, 'ا');

  return s.replace(/\s+/g, '').trim();
}

/**
 * Generates ALL valid normalized spoken variants for a Mushaf word so ASR outputs
 * (whether Uthmani-like from Tarteel Whisper or MSA from Web Speech API) match accurately.
 */
export function buildWordVariants(displayText: string): {
  primary: string;
  variants: string[];
  multiWordExpansions: string[][];
} {
  const withoutDagger = normalizeQuranWord(displayText, false);
  const withDagger = normalizeQuranWord(displayText, true);

  const set = new Set<string>();
  if (withoutDagger) set.add(withoutDagger);
  if (withDagger) set.add(withDagger);

  // Common Quranic spoken <-> written equivalents
  for (const v of Array.from(set)) {
    // Allow "الرحمان" <-> "الرحمن", "ذالك" <-> "ذلك", "هاذا" <-> "هذا", "هاذه" <-> "هذه", "هاولاء" <-> "هولاء"
    if (v === 'الرحمان') set.add('الرحمن');
    if (v === 'الرحمن') set.add('الرحمان');
    if (v === 'ذالك' || v === 'ذلك') {
      set.add('ذلك');
      set.add('ذالك');
    }
    if (v === 'هاذا' || v === 'هذا') {
      set.add('هذا');
      set.add('هاذا');
    }
    if (v === 'هاذه' || v === 'هذه') {
      set.add('هذه');
      set.add('هاذه');
    }
    if (v === 'الله' || v === 'اللاه') {
      set.add('الله');
      set.add('اللاه');
    }
    if (v === 'اللهم') set.add('اللهم');
    if (v === 'اله' || v === 'الاه') {
      set.add('اله');
      set.add('الاه');
    }
    if (v === 'ولكن' || v === 'ولاكن') {
      set.add('ولكن');
      set.add('ولاكن');
    }
    if (v === 'لكن' || v === 'لاكن') {
      set.add('لكن');
      set.add('لاكن');
    }
    if (v === 'مالك' || v === 'ملك') {
      set.add('مالك');
      set.add('ملك');
    }
    if (v === 'العلمين' || v === 'العالمين') {
      set.add('العالمين');
      set.add('العلمين');
    }
    if (v === 'الصراط' || v === 'الصرط') {
      set.add('الصراط');
      set.add('الصرط');
    }
    if (v === 'صراط' || v === 'صرط') {
      set.add('صراط');
      set.add('صرط');
    }
    // Strip trailing silent alif on plural verbs if ASR omits it (e.g. قالوا <-> قالو)
    if (v.length >= 4 && v.endsWith('وا')) {
      set.add(v.slice(0, -1));
    }
  }

  const multiWordExpansions: string[][] = [];

  // Check Al-Huruf Al-Muqatta'at
  for (const v of Array.from(set)) {
    const muq = MUQATTAAT_EXPANSIONS[v];
    if (muq) {
      for (const exp of muq) {
        multiWordExpansions.push(exp);
        set.add(exp.join(''));
      }
    }
  }

  // Check merged vocative prefixes (يأيها -> ["يا", "ايها"])
  for (const v of Array.from(set)) {
    for (const [merged, rest] of MERGED_VOCATIVE_PREFIXES) {
      if (v === merged) {
        multiWordExpansions.push(['يا', rest]);
        set.add(`يا${rest}`);
      }
    }
    // Also generic Uthmani يـٰ prefix on any word (e.g. يَـٰعِبَادِ -> ["يا", "عباد"])
    if (displayText.includes('يَـٰ') || displayText.includes('يٰ')) {
      const stripped = v.startsWith('يا') ? v.slice(2) : v.startsWith('ي') ? v.slice(1) : '';
      if (stripped.length >= 2) {
        multiWordExpansions.push(['يا', stripped]);
      }
    }
    // Merged ها + انتم / اولاء
    if (v === 'هانتم' || v === 'هاانتم') {
      multiWordExpansions.push(['ها', 'انتم']);
    }
  }

  const primary = withDagger || withoutDagger;
  return {
    primary,
    variants: Array.from(set),
    multiWordExpansions,
  };
}

/**
 * Tokenizes a raw Arabic ASR transcript into clean normalized words.
 */
export function tokenizeArabicTranscript(transcript: string): string[] {
  if (!transcript) return [];
  return transcript
    .split(/\s+/)
    .map((tok) => normalizeQuranWord(tok, true))
    .filter((tok) => tok.length > 0);
}

/**
 * Fast Levenshtein edit distance between two short strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

/**
 * Computes phonetic similarity [0..1] between a spoken normalized token and a target Quran word.
 */
export function scoreWordMatch(spokenNorm: string, target: TargetRecitationWord): number {
  if (!spokenNorm) return 0;
  for (const variant of target.variants) {
    if (spokenNorm === variant) return 1.0;
  }

  // Check consonant skeleton (ignoring long vowel alif/waw/ya differences that ASR often drops/adds)
  const spokenSkel = spokenNorm.replace(/[اوي]/g, '');
  let best = 0;

  for (const variant of target.variants) {
    const maxLen = Math.max(spokenNorm.length, variant.length);
    if (maxLen === 0) continue;
    const dist = levenshteinDistance(spokenNorm, variant);
    let sim = 1 - dist / maxLen;

    // Slight boost if Arabic consonant skeleton matches identically (e.g. الرحمن vs الرحمان)
    const varSkel = variant.replace(/[اوي]/g, '');
    if (spokenSkel.length >= 2 && spokenSkel === varSkel) {
      sim = Math.max(sim, 0.92);
    }
    if (sim > best) best = sim;
  }

  return best;
}

/**
 * Strict yet practical match threshold scaled by word length so short words
 * (like من / في / لا) don't false-match while long Quranic words tolerate minor ASR slips.
 */
export function isWordMatch(spokenNorm: string, target: TargetRecitationWord, strict = false): boolean {
  const score = scoreWordMatch(spokenNorm, target);
  if (score >= 0.95) return true;
  const len = target.normalized.length;
  if (len <= 2) return score >= 1.0;
  if (len === 3) return score >= (strict ? 0.92 : 0.85);
  if (len <= 5) return score >= (strict ? 0.8 : 0.74);
  return score >= (strict ? 0.78 : 0.7);
}

/**
 * Builds the flat ordered list of TargetRecitationWord items from Mushaf verses.
 * Filters out verse-end markers ("end") so only spoken Arabic words are matched.
 */
export function buildRecitationTargets(
  verses: Array<{
    verseKey: string;
    surahNumber: number;
    ayahNumber: number;
    pageNumber: number;
    textUthmani: string;
    words?: Array<{ charTypeName: string; textUthmani: string; position: number }>;
  }>,
): TargetRecitationWord[] {
  const targets: TargetRecitationWord[] = [];
  let idx = 0;

  for (const verse of verses) {
    const rawWords =
      verse.words && verse.words.length > 0
        ? verse.words
            .filter((w) => w.charTypeName !== 'end' && w.charTypeName !== 'pause')
            .map((w, pos) => ({ text: w.textUthmani, pos: w.position || pos + 1 }))
        : verse.textUthmani
            .split(/\s+/)
            .filter(Boolean)
            .map((t, pos) => ({ text: t, pos: pos + 1 }));

    for (const rw of rawWords) {
      const { primary, variants, multiWordExpansions } = buildWordVariants(rw.text);
      if (!primary) continue; // skip pure pause marks (ۖ ۗ ۚ ۛ ۜ)
      targets.push({
        index: idx++,
        verseKey: verse.verseKey,
        surahNumber: verse.surahNumber,
        ayahNumber: verse.ayahNumber,
        pageNumber: verse.pageNumber,
        positionInVerse: rw.pos,
        displayText: rw.text,
        normalized: primary,
        variants,
        multiWordExpansions,
      });
    }
  }

  return targets;
}

/**
 * Stateful streaming word-by-word recitation aligner.
 * Handles:
 * - Exact & phonetic single-word matches
 * - Multi-word spoken expansions (Al-Huruf Al-Muqatta'at & merged vocatives like يأيها -> يا أيها)
 * - ASR 2-word merge (e.g. ASR emits "وما" for Mushaf "و" + "ما")
 * - 1–2 word lookahead skip recovery (marks skipped word as 'missed' instead of freezing!)
 * - Duplicate/interim transcript protection (monotonically advances without double-triggering)
 */
export class RecitationSessionAligner {
  private targets: TargetRecitationWord[];
  private statuses: WordMatchStatus[];
  private cursor = 0;
  private lastMistake: RecitationMistake | null = null;
  private lastMatchedWordIndex: number | null = null;
  private processedFinalTokensCount = 0;

  constructor(targets: TargetRecitationWord[]) {
    this.targets = targets;
    this.statuses = targets.map((_, i) => (i === 0 ? 'current' : 'hidden'));
  }

  public getTargets(): TargetRecitationWord[] {
    return this.targets;
  }

  public getSnapshot(): AlignmentSnapshot {
    let correctCount = 0;
    let missedCount = 0;
    let hintedCount = 0;
    for (const s of this.statuses) {
      if (s === 'correct') correctCount += 1;
      else if (s === 'missed') missedCount += 1;
      else if (s === 'hinted') hintedCount += 1;
    }
    const totalWords = this.targets.length;
    const attempted = correctCount + missedCount + hintedCount;
    const accuracyPercent = attempted > 0 ? Math.round((correctCount / attempted) * 100) : 100;
    const progressPercent = totalWords > 0 ? Math.round((this.cursor / totalWords) * 100) : 0;

    return {
      cursor: this.cursor,
      statuses: [...this.statuses],
      correctCount,
      missedCount,
      hintedCount,
      totalWords,
      accuracyPercent,
      progressPercent,
      completed: totalWords > 0 && this.cursor >= totalWords,
      lastMistake: this.lastMistake,
      lastMatchedWordIndex: this.lastMatchedWordIndex,
    };
  }

  public reset() {
    this.cursor = 0;
    this.statuses = this.targets.map((_, i) => (i === 0 ? 'current' : 'hidden'));
    this.lastMistake = null;
    this.lastMatchedWordIndex = null;
    this.processedFinalTokensCount = 0;
  }

  /** Reveal just the current word as a hint and move cursor forward */
  public revealNextHint(): AlignmentSnapshot {
    if (this.cursor < this.targets.length) {
      this.statuses[this.cursor] = 'hinted';
      this.lastMatchedWordIndex = this.cursor;
      this.cursor += 1;
      if (this.cursor < this.targets.length) {
        this.statuses[this.cursor] = 'current';
      }
      this.lastMistake = null;
    }
    return this.getSnapshot();
  }

  /** Jump cursor manually to a specific word index (e.g. start from Ayah 3) */
  public jumpToWord(wordIndex: number): AlignmentSnapshot {
    const clamped = Math.max(0, Math.min(this.targets.length, Math.trunc(wordIndex)));
    this.cursor = clamped;
    this.statuses = this.targets.map((_, i) => {
      if (i < clamped) return 'correct';
      if (i === clamped) return 'current';
      return 'hidden';
    });
    this.lastMistake = null;
    this.lastMatchedWordIndex = clamped > 0 ? clamped - 1 : null;
    return this.getSnapshot();
  }

  /**
   * Feeds newly spoken Arabic text (either incremental delta tokens or a fresh chunk from Whisper)
   * and advances the word-by-word cursor accurately.
   */
  public ingestSpokenText(rawText: string, isFinalChunk = true): AlignmentSnapshot {
    const tokens = tokenizeArabicTranscript(rawText);
    if (tokens.length === 0 || this.cursor >= this.targets.length) {
      return this.getSnapshot();
    }

    let ti = 0;
    while (ti < tokens.length && this.cursor < this.targets.length) {
      const tok = tokens[ti];
      const curTarget = this.targets[this.cursor];

      // 1) Check multi-word expansion of current Mushaf word (e.g. "الف لام ميم" -> "الٓمٓ", "يا ايها" -> "يَـٰٓأَيُّهَا")
      let matchedMultiLen = 0;
      for (const exp of curTarget.multiWordExpansions) {
        if (ti + exp.length <= tokens.length) {
          let allOk = true;
          for (let k = 0; k < exp.length; k++) {
            const dist = levenshteinDistance(tokens[ti + k], exp[k]);
            if (dist > (exp[k].length >= 4 ? 1 : 0)) {
              allOk = false;
              break;
            }
          }
          if (allOk) {
            matchedMultiLen = exp.length;
            break;
          }
        }
      }
      if (matchedMultiLen > 0) {
        this.markMatched(this.cursor);
        ti += matchedMultiLen;
        continue;
      }

      // 2) Check 2 spoken tokens merged -> 1 Mushaf word (e.g. "ب" + "سم" -> "بسم")
      if (ti + 1 < tokens.length) {
        const joined = tok + tokens[ti + 1];
        if (isWordMatch(joined, curTarget, true)) {
          this.markMatched(this.cursor);
          ti += 2;
          continue;
        }
      }

      // 3) Check 1 spoken token -> 2 consecutive Mushaf words merged by ASR (e.g. "وما" -> "و" + "ما", "فيما" -> "في" + "ما")
      if (this.cursor + 1 < this.targets.length) {
        const nextTarget = this.targets[this.cursor + 1];
        const combinedExpected = curTarget.normalized + nextTarget.normalized;
        if (
          tok.length >= 3 &&
          levenshteinDistance(tok, combinedExpected) <= (combinedExpected.length >= 6 ? 1 : 0)
        ) {
          this.markMatched(this.cursor);
          this.markMatched(this.cursor);
          ti += 1;
          continue;
        }
      }

      // 4) Standard single-word match on current expected word
      if (isWordMatch(tok, curTarget, false)) {
        this.markMatched(this.cursor);
        ti += 1;
        continue;
      }

      // 5) Lookahead 1..2 words ahead (user skipped a word or ASR missed one short word)
      // Require high confidence (strict=true) so random words don't cause false skips!
      let lookaheadHit = -1;
      for (let ahead = 1; ahead <= 2 && this.cursor + ahead < this.targets.length; ahead++) {
        const cand = this.targets[this.cursor + ahead];
        if (isWordMatch(tok, cand, true)) {
          // For 2-word skip, prefer confirming next token too if available
          if (ahead === 2 && ti + 1 < tokens.length && this.cursor + 3 < this.targets.length) {
            const confirmNext = isWordMatch(tokens[ti + 1], this.targets[this.cursor + 3], false);
            if (!confirmNext && cand.normalized.length < 4) continue;
          }
          lookaheadHit = this.cursor + ahead;
          break;
        }
      }

      if (lookaheadHit >= 0) {
        for (let m = this.cursor; m < lookaheadHit; m++) {
          this.statuses[m] = 'missed';
        }
        this.cursor = lookaheadHit;
        this.markMatched(this.cursor);
        ti += 1;
        continue;
      }

      // 6) Ignore already-recited previous word echoed by rolling Whisper/interim stream
      const isEchoOfPrevious =
        (this.cursor >= 1 && isWordMatch(tok, this.targets[this.cursor - 1], false)) ||
        (this.cursor >= 2 && isWordMatch(tok, this.targets[this.cursor - 2], true));
      if (isEchoOfPrevious) {
        ti += 1;
        continue;
      }

      // 7) Genuine mismatch on final chunk -> record helpful mistake feedback without locking up!
      if (isFinalChunk && tok.length >= 2) {
        this.lastMistake = {
          wordIndex: this.cursor,
          expectedDisplay: curTarget.displayText,
          expectedVerseKey: curTarget.verseKey,
          heardWord: tok,
          timestamp: Date.now(),
        };
      }
      ti += 1;
    }

    if (isFinalChunk) {
      this.processedFinalTokensCount += tokens.length;
    }
    return this.getSnapshot();
  }

  public getProcessedTokenCount(): number {
    return this.processedFinalTokensCount;
  }

  private markMatched(wordIndex: number) {
    this.statuses[wordIndex] = 'correct';
    this.lastMatchedWordIndex = wordIndex;
    this.lastMistake = null;
    this.cursor = wordIndex + 1;
    if (this.cursor < this.targets.length) {
      this.statuses[this.cursor] = 'current';
    }
  }
}
