"""
Generates identical Arabic Quranic Tafsir + Story audition MP3s across multiple TTS providers
and voice styles so the user can listen side-by-side inside Yusr and choose their favorite
before generating the complete Quran narration library.
"""

import asyncio
import json
import os
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path

import edge_tts

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "audio" / "voice-auditions"
OUT_DIR.mkdir(parents=True, exist_ok=True)

SAMPLE_TEXT = (
    "تفسير آية الكرسي. سأل النبي صلى الله عليه وسلم أُبيّ بن كعب: أيّ آيةٍ في كتاب الله أعظم؟ "
    "فقال: الله لا إله إلا هو الحيّ القيّوم، فضرب النبي في صدره وقال: ليهنِك العلم أبا المنذر. "
    "والمعنى: الله وحده المعبود بحق، الحي الذي له كمال الحياة، القيّوم القائم على تدبير شؤون خلقه، "
    "لا تأخذه سِنة ولا نوم، له ما في السماوات وما في الأرض."
)

EDGE_VOICES = [
    {
        "id": "ms-hamed-sa",
        "voice": "ar-SA-HamedNeural",
        "company": "Microsoft Neural (Edge-TTS)",
        "license": "مجاني عبر edge-tts (أو Azure Speech API رسمياً)",
        "nameAr": "حامد — سعودي فصيح فخم (رجالي)",
        "styleAr": "نبرة وقورة وواضحة جداً، ممتازة للشرح القرآني والقصص",
    },
    {
        "id": "ms-hamdan-ae",
        "voice": "ar-AE-HamdanNeural",
        "company": "Microsoft Neural (Edge-TTS)",
        "license": "مجاني عبر edge-tts (أو Azure Speech API رسمياً)",
        "nameAr": "حمدان — خليجي هادئ (رجالي)",
        "styleAr": "هادئ ودافئ ومريح للاستماع الطويل أثناء القيادة والعمل",
    },
    {
        "id": "ms-fahed-kw",
        "voice": "ar-KW-FahedNeural",
        "company": "Microsoft Neural (Edge-TTS)",
        "license": "مجاني عبر edge-tts (أو Azure Speech API رسمياً)",
        "nameAr": "فهد — كويتي واضح (رجالي)",
        "styleAr": "إيقاع متوازن ونطق حروف فصيح وواضح",
    },
    {
        "id": "ms-shakir-eg",
        "voice": "ar-EG-ShakirNeural",
        "company": "Microsoft Neural (Edge-TTS)",
        "license": "مجاني عبر edge-tts (أو Azure Speech API رسمياً)",
        "nameAr": "شاكر — إذاعي فصيح (رجالي)",
        "styleAr": "أسلوب إذاعي وثائقي مميز في سرد القصص القرآنية",
    },
    {
        "id": "ms-bassel-sy",
        "voice": "ar-SY-BasselNeural",
        "company": "Microsoft Neural (Edge-TTS)",
        "license": "مجاني عبر edge-tts (أو Azure Speech API رسمياً)",
        "nameAr": "باسل — شامي متزن (رجالي)",
        "styleAr": "صوت رخيم ومتأنٍّ يناسب التدبر",
    },
    {
        "id": "ms-zariyah-sa",
        "voice": "ar-SA-ZariyahNeural",
        "company": "Microsoft Neural (Edge-TTS)",
        "license": "مجاني عبر edge-tts (أو Azure Speech API رسمياً)",
        "nameAr": "زارية — سعودي فصيح (نسائي)",
        "styleAr": "صوت نسائي فصيح واضح جداً",
    },
]


def split_chunks(text: str, max_len: int = 165) -> list[str]:
    words = text.split()
    out, cur = [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > max_len:
            out.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        out.append(cur)
    return out


def generate_google_tts(out_path: Path) -> bool:
    try:
        chunks = split_chunks(SAMPLE_TEXT, 165)
        parts = []
        for ch in chunks:
            url = (
                "https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&client=tw-ob&q="
                + urllib.parse.quote(ch)
            )
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                parts.append(resp.read())
        out_path.write_bytes(b"".join(parts))
        return out_path.stat().st_size > 1000
    except Exception as exc:
        print(f"Google TTS failed: {exc}")
        return False


def generate_piper_open_source(out_path: Path) -> bool:
    """Attempts to synthesize via 100% MIT open-source Piper (`ar_JO-kareem-medium`) if installed."""
    try:
        import piper  # type: ignore
    except Exception:
        return False

    model_dir = OUT_DIR / "_piper_models"
    model_dir.mkdir(exist_ok=True)
    onnx_path = model_dir / "ar_JO-kareem-medium.onnx"
    json_path = model_dir / "ar_JO-kareem-medium.onnx.json"
    base_url = "https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium"

    try:
        if not onnx_path.exists():
            print("Downloading open-source Piper Arabic model (ar_JO-kareem-medium)...")
            urllib.request.urlretrieve(f"{base_url}/ar_JO-kareem-medium.onnx", onnx_path)
            urllib.request.urlretrieve(f"{base_url}/ar_JO-kareem-medium.onnx.json", json_path)
        wav_path = out_path.with_suffix(".wav")
        voice = piper.PiperVoice.load(str(onnx_path))
        import wave

        with wave.open(str(wav_path), "wb") as wf:
            voice.synthesize_wav(SAMPLE_TEXT, wf)
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(wav_path), "-codec:a", "libmp3lame", "-b:a", "96k", str(out_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        wav_path.unlink(missing_ok=True)
        return out_path.exists() and out_path.stat().st_size > 1000
    except Exception as exc:
        print(f"Piper failed: {exc}")
        return False


async def main() -> None:
    catalog = []

    # 1) Microsoft Neural voices (via edge-tts)
    for item in EDGE_VOICES:
        mp3_path = OUT_DIR / f"{item['id']}.mp3"
        try:
            comm = edge_tts.Communicate(SAMPLE_TEXT, item["voice"])
            await comm.save(str(mp3_path))
            size = mp3_path.stat().st_size
            print(f"OK {item['id']} ({size} bytes)")
            catalog.append(
                {
                    "id": item["id"],
                    "engine": "edge-tts",
                    "voiceCode": item["voice"],
                    "company": item["company"],
                    "license": item["license"],
                    "nameAr": item["nameAr"],
                    "styleAr": item["styleAr"],
                    "audioUrl": f"/audio/voice-auditions/{item['id']}.mp3",
                    "sizeBytes": size,
                }
            )
        except Exception as exc:
            print(f"FAIL {item['id']}: {exc}")

    # 2) Google TTS
    g_path = OUT_DIR / "google-ar-free.mp3"
    if generate_google_tts(g_path):
        size = g_path.stat().st_size
        print(f"OK google-ar-free ({size} bytes)")
        catalog.append(
            {
                "id": "google-ar-free",
                "engine": "google-tts",
                "voiceCode": "google-free",
                "company": "Google TTS",
                "license": "مجاني (أو Google Cloud WaveNet/Chirp 3 HD بمفتاح)",
                "nameAr": "صوت قوقل العربي (Google TTS)",
                "styleAr": "صوت Google المباشر الذي يعمل الآن في التطبيق",
                "audioUrl": "/audio/voice-auditions/google-ar-free.mp3",
                "sizeBytes": size,
            }
        )

    # 3) Piper TTS (100% Open-Source MIT, runs locally on CPU without internet!)
    p_path = OUT_DIR / "piper-kareem-mit.mp3"
    if generate_piper_open_source(p_path):
        size = p_path.stat().st_size
        print(f"OK piper-kareem-mit ({size} bytes)")
        catalog.append(
            {
                "id": "piper-kareem-mit",
                "engine": "piper-mit",
                "voiceCode": "ar_JO-kareem-medium",
                "company": "Rhasspy Piper (مفتوح المصدر 100%)",
                "license": "مفتوح المصدر MIT — يعمل محلياً 100% بلا إنترنت ولا قيود تجارية",
                "nameAr": "كريم — مفتوح المصدر محلي (رجالي)",
                "styleAr": "توليد سريع جداً على المعالج (CPU) مجاني ومفتوح المصدر بالكامل",
                "audioUrl": "/audio/voice-auditions/piper-kareem-mit.mp3",
                "sizeBytes": size,
            }
        )

    manifest = {
        "sampleTitleAr": "تفسير آية الكرسي وقصة أُبيّ بن كعب رضي الله عنه",
        "sampleTextAr": SAMPLE_TEXT,
        "count": len(catalog),
        "voices": catalog,
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"DONE generated {len(catalog)} audition samples in {OUT_DIR}")


if __name__ == "__main__":
    asyncio.run(main())
