/**
 * Vercel Serverless Function: Arabic Neural Text-to-Speech (`/api/tts`).
 * Default voice: **فهد — كويتي واضح (`ar-KW-FahedNeural`)** via Microsoft Neural TTS (`msedge-tts`).
 * Also supports Hamed (`ar-SA-HamedNeural`), Hamdan (`ar-AE-HamdanNeural`), Shakir (`ar-EG-ShakirNeural`),
 * Zariyah (`ar-SA-ZariyahNeural`), official Google Cloud voices (when `GOOGLE_TTS_API_KEY` is provided),
 * and free Google TTS fallback.
 */
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const MAX_TEXT_LENGTH = 550;

const ALLOWED_MS_NEURAL_VOICES = new Set([
  'ar-KW-FahedNeural',
  'ar-SA-HamedNeural',
  'ar-AE-HamdanNeural',
  'ar-EG-ShakirNeural',
  'ar-SA-ZariyahNeural',
]);

const ALLOWED_CLOUD_VOICES = new Set([
  'ar-XA-Chirp3-HD-Charon',
  'ar-XA-Chirp3-HD-Fenrir',
  'ar-XA-Chirp3-HD-Orus',
  'ar-XA-Chirp3-HD-Aoede',
  'ar-XA-Wavenet-B',
  'ar-XA-Wavenet-C',
  'ar-XA-Wavenet-A',
  'ar-XA-Wavenet-D',
]);

async function synthesizeMsNeural(text: string, voiceName: string): Promise<Buffer | null> {
  const safeVoice = ALLOWED_MS_NEURAL_VOICES.has(voiceName) ? voiceName : 'ar-KW-FahedNeural';
  const tts = new MsEdgeTTS();
  await tts.setMetadata(safeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text);
  const chunks: Buffer[] = [];
  for await (const chunk of audioStream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const buf = Buffer.concat(chunks);
  return buf.byteLength > 200 ? buf : null;
}

async function synthesizeGoogleCloud(
  apiKey: string,
  text: string,
  voiceName: string,
): Promise<{ audioBuf: Buffer; voiceUsed: string } | null> {
  const safeVoice = ALLOWED_CLOUD_VOICES.has(voiceName) ? voiceName : 'ar-XA-Wavenet-B';
  const cloudRes = await fetch(
    `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: 'ar-XA', name: safeVoice },
        audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
      }),
    },
  );
  if (!cloudRes.ok) return null;
  const json = (await cloudRes.json()) as { audioContent?: string };
  if (!json.audioContent) return null;
  return { audioBuf: Buffer.from(json.audioContent, 'base64'), voiceUsed: safeVoice };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const rawText = (url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
  const lang = (url.searchParams.get('lang') || 'ar').replace(/[^a-zA-Z-]/g, '') || 'ar';
  const requestedVoice = (url.searchParams.get('voice') || 'ar-KW-FahedNeural').trim();
  const statusCheck = url.searchParams.get('status') === '1';

  const headerKey = (request.headers.get('x-google-tts-key') || '').trim();
  const serverKey = (process.env.GOOGLE_TTS_API_KEY || '').trim();
  const effectiveKey = headerKey || serverKey;

  if (statusCheck) {
    return new Response(
      JSON.stringify({
        defaultVoice: 'ar-KW-FahedNeural',
        msNeuralAvailable: true,
        googleCloudConfigured: Boolean(serverKey),
        freeGoogleTtsAvailable: true,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' },
      },
    );
  }

  if (!rawText) {
    return new Response(JSON.stringify({ error: 'Missing q parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const text = rawText.slice(0, MAX_TEXT_LENGTH);

  // Tier 1: Microsoft Neural Voices (Default: ar-KW-FahedNeural — فهد كويتي واضح)
  if (ALLOWED_MS_NEURAL_VOICES.has(requestedVoice)) {
    try {
      const audioBuf = await synthesizeMsNeural(text, requestedVoice);
      if (audioBuf) {
        return new Response(audioBuf, {
          status: 200,
          headers: {
            'Content-Type': 'audio/mpeg',
            'Content-Length': String(audioBuf.byteLength),
            'Cache-Control': 'public, max-age=86400, s-maxage=604800',
            'X-TTS-Provider': 'ms-neural-tts',
            'X-TTS-Voice': requestedVoice,
          },
        });
      }
    } catch {
      // Fall through to Google fallback below
    }
  }

  // Tier 2: Official Google Cloud TTS (Chirp 3 HD / WaveNet) when key is present
  if (effectiveKey && ALLOWED_CLOUD_VOICES.has(requestedVoice)) {
    try {
      let result = await synthesizeGoogleCloud(effectiveKey, text, requestedVoice);
      if (!result && requestedVoice.includes('Chirp3')) {
        result = await synthesizeGoogleCloud(effectiveKey, text, 'ar-XA-Wavenet-B');
      }
      if (result) {
        return new Response(result.audioBuf, {
          status: 200,
          headers: {
            'Content-Type': 'audio/mpeg',
            'Content-Length': String(result.audioBuf.byteLength),
            'Cache-Control': headerKey ? 'private, max-age=86400' : 'public, max-age=86400, s-maxage=604800',
            'X-TTS-Provider': 'google-cloud-tts',
            'X-TTS-Voice': result.voiceUsed,
          },
        });
      }
    } catch {
      // Fall through
    }
  }

  // Tier 3: Free Google Arabic TTS audio stream fallback
  try {
    const shortText = text.slice(0, 195);
    const googleUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(shortText)}`;
    const upstream = await fetch(googleUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'audio/mpeg, audio/*;q=0.9, */*;q=0.8',
      },
    });

    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: 'TTS unavailable', status: upstream.status }), {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.includes('audio')) {
      return new Response(JSON.stringify({ error: 'Unexpected TTS content type' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const audioBytes = await upstream.arrayBuffer();
    return new Response(audioBytes, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audioBytes.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=604800',
        'X-TTS-Provider': 'google-tts-free',
        'X-TTS-Voice': 'google-free',
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Failed to fetch TTS audio' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
