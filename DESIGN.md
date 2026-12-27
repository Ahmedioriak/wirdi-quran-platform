# Wirdi (وِردي) — Flagship Design System Specification

Crafted following **Impeccable Craft Floor**, **Anthropic Frontend Design**, **UI/UX Pro Max (RTL Full)**, **3-Layer Design Tokens**, and **Vercel Web Interface Guidelines**.

## 1. Aesthetic Direction & Modes
- **Product Surface Mode:** **Operate + Read** (daily Quran listening/review companion + authentic 15-line Madani Mushaf reading experience).
- **Visual World:** *Modern Madani Editorial* — restrained luxury inspired by King Fahd Complex manuscripts and flagship iOS reading tools. The Mushaf is the sacred hero; UI chrome recedes quietly.
- **Three Native Reading Themes (Zero-Flash):**
  - **النهاري (Alabaster Light):** `#F7F4EC` canvas, `#FFFFFF` elevated cards, `#0D2B22` deep emerald ink, `#B4862C` antique gold accent.
  - **ورق دافئ (Warm Sepia):** `#EDE1C6` parchment canvas, `#F7EDD5` paper surface, `#291D0F` warm ink, `#9D7120` aged gold.
  - **الليلي (Obsidian Emerald Night):** `#08110E` OLED-friendly dark canvas, `#101E19` card surface, `#EFE7D5` soft ivory Quran script, `#D9AE4E` warm nocturnal gold.

## 2. Three-Layer Token Architecture
- **Primitive Layer:** Raw emerald, parchment, obsidian, and antique-gold color ramps + type/radius scales.
- **Semantic Layer:** `--surface-canvas`, `--surface-card`, `--surface-subtle`, `--border-hairline`, `--text-primary`, `--text-secondary`, `--accent-emerald`, `--accent-gold`.
- **Component Layer:** `.mushaf-page-frame`, `.wirdi-card`, `.wirdi-btn-primary`, `.wirdi-scrubber`, `.wirdi-skeleton-line`.

## 3. Typography
- **UI Typeface:** `IBM Plex Sans Arabic` (400, 500, 600, 700) — engineered for crisp Arabic RTL legibility, balanced proportions, and `font-variant-numeric: tabular-nums` for clocks, timers, and page counters.
- **Quranic Script:** King Fahd Complex **QCF V2** page-exact fonts (with `Amiri Quran` Unicode fallback).

## 4. Accessibility & Craft Floor Guarantees
- WCAG AA contrast (≥4.5:1 body text, ≥3:1 large text/controls) across all 3 themes.
- Minimum touch-friendly interactive ergonomics (`cursor-pointer`, clear `:focus-visible` gold ring).
- Full `prefers-reduced-motion: reduce` support.
- Skeleton 15-line Mushaf loading state (`CLS = 0`) instead of jarring spinners.
- Zero vertical scroll & zero bottom/top line clipping on iPhone (`390×780`–`430×932`) via `ResizeObserver`.
