"""
Resumable local disk downloader for **Fahed (`ar-KW-FahedNeural`)** Tafsir Al-Muyassar + Asbab Al-Nuzul MP3s.
Generates real broadcast-quality Arabic Neural MP3 files into `public/audio/tafsir-fahed-kw/SSS/AAA.mp3`
plus `manifest.json` so Yusr plays Fahed's explanation directly from disk (0ms, 100% offline!).

Usage:
  python scripts/download-tafsir-fahed.py                 # Starter pack: Al-Fatiha + Baqarah Half-Hizb 1 (1-43) + Surahs 108-114
  python scripts/download-tafsir-fahed.py --surah=18      # Download all ayahs of Surah Al-Kahf
  python scripts/download-tafsir-fahed.py --surahs=1,2,36 # Download specific Surahs
  python scripts/download-tafsir-fahed.py --all           # Download all 114 Surahs (6,236 ayahs, resumable)
"""

import asyncio
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import edge_tts

VOICE = "ar-KW-FahedNeural"
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "audio" / "tafsir-fahed-kw"
MANIFEST_PATH = OUT_DIR / "manifest.json"

STORIES = {
    "1:1": "افتتح الله كتابه بالبسملة تعليماً للمؤمنين أن يبدؤوا كل عمل صالح باسم الله طلباً للبركة والعون.",
    "2:1": "بدأت سورة البقرة بهذه الحروف المقطعة إشارةً إلى إعجاز القرآن؛ فهو مؤلَّف من نفس الحروف العربية التي يتكلمون بها ومع ذلك عجزوا عن الإتيان بمثله.",
    "2:14": "نزلت في عبد الله بن أُبيّ وأصحابه من المنافقين بالمدينة؛ كانوا إذا لقوا المؤمنين أظهروا الإيمان، وإذا خلوا برؤسائهم قالوا إنما كنا نستهزئ بهم.",
    "2:26": "لما ضرب الله في القرآن المثل بالذباب والعنكبوت استهزأ المشركون وقالوا كيف يذكر الله هذه الأشياء الحقيرة؟ فأنزل الله هذه الآية بياناً أنه لا يستحيي من ضرب أي مثل يوضح الحق.",
    "2:30": "تبدأ هنا قصة خلق آدم عليه السلام حين أخبر الله الملائكة أنه جاعل في الأرض خليفة، فاستفهموا عن الحكمة، فأظهر الله لهم فضل آدم بالعلم.",
    "2:67": "قُتل رجل من بني إسرائيل ولم يُعرف قاتله، فأمرهم الله عبر موسى عليه السلام أن يذبحوا بقرة ليُضرب الميت ببعضها فيحيا ويخبر عن قاتله، لكنهم شدّدوا على أنفسهم بكثرة الأسئلة فشدّد الله عليهم.",
    "2:142": "صلى النبي صلى الله عليه وسلم بالمدينة ستة عشر شهراً نحو بيت المقدس وكان يتشوق أن يتوجه إلى الكعبة، فلما حوّل الله القبلة إلى المسجد الحرام اعترض السفهاء، فأنزل الله هذه الآية.",
    "2:186": "جاء أعرابي إلى النبي صلى الله عليه وسلم يسأل: أقريب ربنا فنناجيه أم بعيد فنناديه؟ فأنزل الله هذه الآية يبشّر المؤمنين أنه قريب يجيب دعوة الداع إذا دعاه بلا واسطة.",
    "2:255": "سأل النبي صلى الله عليه وسلم أُبيّ بن كعب أي آية في كتاب الله أعظم؟ فقال: الله لا إله إلا هو الحي القيوم، فضرب النبي في صدره وقال: ليهنك العلم أبا المنذر.",
    "108:1": "لما مات ابن النبي صلى الله عليه وسلم قال بعض المشركين كالعاص بن وائل إنه أبتر لا عقب له، فأنزل الله سورة الكوثر يبشره بالخير الكثير وبقاء ذكره ورسالته.",
    "111:1": "لما صعد النبي صلى الله عليه وسلم على الصفا ودعا قريشاً إلى التوحيد، قال له عمه أبو لهب: تباً لك ألهذا جمعتنا؟ فأنزل الله سورة المسد.",
    "112:1": "جاء المشركون إلى النبي صلى الله عليه وسلم يقولون: صِف لنا ربك وانسبه لنا، فأنزل الله سورة الإخلاص التي تعدل ثلث القرآن في بيان توحيد الله وصفاته.",
}


def clean_text(raw: str) -> str:
    txt = re.sub(r'[\(\)\[\]\{\}«»"“”]', " ", raw)
    txt = re.sub(r"\s*-\s*", "، ", txt)
    return re.sub(r"\s+", " ", txt).strip()


def build_script(surah: int, ayah: int, tafsir_raw: str) -> str:
    concise = clean_text(tafsir_raw)
    if len(concise) > 300:
        cut = concise[:300]
        stop = max(cut.rfind("،"), cut.rfind("."), cut.rfind(" "))
        concise = (cut[:stop] if stop > 120 else cut).strip() + "."
    story = STORIES.get(f"{surah}:{ayah}")
    if story:
        return f"تفسير الآية {ayah}. {story} والمعنى: {concise}"
    return f"تفسير الآية {ayah}: {concise}"


def fetch_surah_tafsir(surah: int) -> list[dict]:
    url = f"https://api.alquran.cloud/v1/surah/{surah}/ar.muyassar"
    with urllib.request.urlopen(url, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data.get("data", {}).get("ayahs", [])


def write_manifest() -> tuple[int, int]:
    keys: list[str] = []
    total_bytes = 0
    if OUT_DIR.exists():
        for s_dir in sorted(OUT_DIR.iterdir()):
            if not s_dir.is_dir() or not s_dir.name.isdigit():
                continue
            s_num = int(s_dir.name)
            for f in sorted(s_dir.glob("*.mp3")):
                if not f.stem.isdigit():
                    continue
                sz = f.stat().st_size
                if sz > 200:
                    keys.append(f"{s_num}:{int(f.stem)}")
                    total_bytes += sz
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(
        json.dumps(
            {
                "provider": "ms-neural-tts",
                "voice": VOICE,
                "voiceLabelAr": "فهد — كويتي واضح (رجالي)",
                "source": "Tafsir Al-Muyassar (King Fahd Quran Complex) + Curated Asbab Al-Nuzul",
                "totalFiles": len(keys),
                "totalSizeBytes": total_bytes,
                "updatedAt": datetime.now(timezone.utc).isoformat(),
                "ayahKeys": keys,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return len(keys), total_bytes


async def main() -> None:
    args = sys.argv[1:]
    targets: list[tuple[int, int, int]] = []
    if "--all" in args:
        targets = [(s, 1, 999) for s in range(1, 115)]
    elif any(a.startswith("--surah=") for a in args):
        s = int(next(a for a in args if a.startswith("--surah=")).split("=")[1])
        targets = [(s, 1, 999)]
    elif any(a.startswith("--surahs=") for a in args):
        raw = next(a for a in args if a.startswith("--surahs=")).split("=")[1]
        targets = [(int(p.strip()), 1, 999) for p in raw.split(",") if p.strip().isdigit()]
    else:
        targets = [
            (1, 1, 7),
            (2, 1, 43),
            (108, 1, 3),
            (109, 1, 6),
            (110, 1, 3),
            (111, 1, 5),
            (112, 1, 4),
            (113, 1, 5),
            (114, 1, 6),
        ]

    downloaded = 0
    skipped = 0
    failed = 0
    sem = asyncio.Semaphore(2)

    async def process_ayah(surah: int, num: int, text: str, out_file: Path) -> None:
        nonlocal downloaded, failed
        async with sem:
            script = build_script(surah, num, text)
            for attempt in range(2):
                try:
                    comm = edge_tts.Communicate(script, VOICE)
                    await asyncio.wait_for(comm.save(str(out_file)), timeout=20.0)
                    if out_file.exists() and out_file.stat().st_size > 200:
                        downloaded += 1
                        if downloaded % 10 == 0:
                            print(f"Progress: downloaded={downloaded} (surah {surah}:{num})", flush=True)
                        return
                except Exception:
                    await asyncio.sleep(0.8)
            failed += 1

    for surah, from_a, to_a in targets:
        surah_dir = OUT_DIR / f"{surah:03d}"
        surah_dir.mkdir(parents=True, exist_ok=True)
        ayahs = fetch_surah_tafsir(surah)
        tasks = []
        for a in ayahs:
            num = int(a.get("numberInSurah", 0))
            if num < from_a or num > to_a:
                continue
            out_file = surah_dir / f"{num:03d}.mp3"
            if out_file.exists() and out_file.stat().st_size > 200:
                skipped += 1
                continue
            tasks.append(process_ayah(surah, num, a.get("text", ""), out_file))
        if tasks:
            await asyncio.gather(*tasks)
            print(f"Surah {surah}: downloaded={downloaded} skipped={skipped} failed={failed}", flush=True)

    total_files, total_bytes = write_manifest()
    print(
        f"DONE voice={VOICE} downloaded={downloaded} skipped={skipped} failed={failed} totalFiles={total_files} sizeMB={total_bytes / 1048576:.2f}",
        flush=True,
    )


if __name__ == "__main__":
    asyncio.run(main())
