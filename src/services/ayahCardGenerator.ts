import { getSurahInfo, toArabicIndicDigits } from '../data/quranMeta';

export interface AyahCardOptions {
  surahNumber: number;
  ayahNumber: number;
  textUthmani: string;
  theme?: 'emerald' | 'sepia';
}

function wrapArabicLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 12,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates a high-resolution 1080×1350 Islamic emerald-and-gold Ayah card PNG
 * ready for WhatsApp, Status, or saving directly to the phone gallery.
 */
export async function generateAyahShareCardBlob(opts: AyahCardOptions): Promise<Blob> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  try {
    /* Canvas does not trigger font loading by itself */
    await Promise.all([
      document.fonts.load('600 34px "Reem Kufi"', 'سورة'),
      document.fonts.load('400 40px "Amiri Quran"', 'بسم'),
    ]);
  } catch {
    // Proceed with loaded fonts
  }

  const surah = getSurahInfo(opts.surahNumber);
  const isSepia = opts.theme === 'sepia';

  // 1. Rich background gradient
  const grad = ctx.createRadialGradient(width / 2, height * 0.35, 80, width / 2, height / 2, height * 0.85);
  if (isSepia) {
    grad.addColorStop(0, '#fbf3e0');
    grad.addColorStop(1, '#e8d7b2');
  } else {
    grad.addColorStop(0, '#164236');
    grad.addColorStop(0.55, '#0f2e25');
    grad.addColorStop(1, '#081a15');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Subtle Islamic geometric diamond corner accents & double golden border
  const gold = isSepia ? '#9c7322' : '#d9ae4e';
  const goldSoft = isSepia ? 'rgba(156,115,34,0.32)' : 'rgba(217,174,78,0.35)';

  ctx.strokeStyle = gold;
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  ctx.strokeStyle = goldSoft;
  ctx.lineWidth = 2;
  ctx.strokeRect(66, 66, width - 132, height - 132);

  // Ornamental corner stars
  const corners = [
    [66, 66],
    [width - 66, 66],
    [66, height - 66],
    [width - 66, height - 66],
  ];
  ctx.fillStyle = gold;
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 14);
    ctx.lineTo(cx + 14, cy);
    ctx.lineTo(cx, cy + 14);
    ctx.lineTo(cx - 14, cy);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Top Surah Banner Pill
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const pillW = 460;
  const pillH = 66;
  const pillX = (width - pillW) / 2;
  const pillY = 128;
  ctx.fillStyle = isSepia ? 'rgba(15,46,37,0.09)' : 'rgba(217,174,78,0.14)';
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 33);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isSepia ? '#0f2e25' : '#f6de9b';
  ctx.font = '600 34px "Reem Kufi", "Readex Pro", sans-serif';
  ctx.fillText(
    `سورة ${surah.nameAr.replace(/[\u064B-\u0652\u0670]/g, '')}، الآية ${toArabicIndicDigits(opts.ayahNumber)}`,
    width / 2,
    pillY + pillH / 2 + 2,
  );

  // 4. Ayah Text (auto-sized to fit cleanly inside central reading frame)
  const cleanText = `﴿ ${opts.textUthmani.trim()} ﴾`;
  const maxTextWidth = width - 190;
  let fontSize = cleanText.length > 260 ? 38 : cleanText.length > 150 ? 46 : cleanText.length > 80 ? 54 : 62;
  let lines: string[] = [];

  while (fontSize >= 30) {
    ctx.font = `400 ${fontSize}px "Amiri Quran", serif`;
    lines = wrapArabicLines(ctx, cleanText, maxTextWidth, 13);
    if (lines.length * (fontSize * 1.85) <= 760) break;
    fontSize -= 4;
  }

  const lineHeight = fontSize * 1.85;
  const totalTextHeight = lines.length * lineHeight;
  let startY = 230 + (820 - totalTextHeight) / 2 + lineHeight / 2;

  ctx.fillStyle = isSepia ? '#1f170c' : '#faf4e6';
  ctx.font = `400 ${fontSize}px "Amiri Quran", serif`;
  for (const line of lines) {
    ctx.fillText(line, width / 2, startY);
    startY += lineHeight;
  }

  // 5. Divider line above branding footer
  ctx.strokeStyle = goldSoft;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(220, height - 205);
  ctx.lineTo(width - 220, height - 205);
  ctx.stroke();

  // 6. Wirdi Logo + Branding Footer
  const logoImg = await loadImage('/logo.png');
  if (logoImg) {
    const logoSize = 68;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(width / 2 - logoSize / 2, height - 180, logoSize, logoSize, 16);
    ctx.clip();
    ctx.drawImage(logoImg, width / 2 - logoSize / 2, height - 180, logoSize, logoSize);
    ctx.restore();
  }

  ctx.fillStyle = isSepia ? '#0f2e25' : '#f6de9b';
  ctx.font = '600 30px "Reem Kufi", "Readex Pro", sans-serif';
  ctx.fillText('منصة وِردي للقرآن الكريم', width / 2, height - 86);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('تعذر إنشاء صورة الآية.'));
      },
      'image/png',
      0.95,
    );
  });
}

export async function shareOrDownloadAyahCard(opts: AyahCardOptions): Promise<'shared' | 'downloaded'> {
  const blob = await generateAyahShareCardBlob(opts);
  const fileName = `wirdi-${opts.surahNumber}-${opts.ayahNumber}.png`;
  const surah = getSurahInfo(opts.surahNumber);

  // Use native share sheet on iPhone/Android when file sharing is supported
  if (typeof navigator !== 'undefined' && 'share' in navigator && typeof File !== 'undefined') {
    const file = new File([blob], fileName, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (!nav.canShare || nav.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `سورة ${surah.nameAr} — الآية ${opts.ayahNumber}`,
          text: `${opts.textUthmani} — سورة ${surah.nameAr} (${opts.ayahNumber})`,
          files: [file],
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'shared';
        }
        // Fallback to download
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
  return 'downloaded';
}
