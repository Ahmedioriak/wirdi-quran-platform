/**
 * Vercel Serverless Function: Google Arabic Text-to-Speech (`/api/tts`).
 * Supports all official Google Cloud Arabic voices (Chirp 3 HD, WaveNet A/B/C/D) when
 * `GOOGLE_TTS_API_KEY` is set in Vercel Environment Variables (or passed via `x-google-tts-key`),
 * and falls back cleanly to free Google TTS (`translate.google.com/translate_tts`) otherwise.
 */

const MAX_TEXT_LENGTH = 260;

const ALLOWED_CLOUD_VOICES = new Set([
  'ar-XA-Chirp3-HD-Charon',
  'ar-XA-Chirp3-HD-Fenrir',
  'ar-XA-Chirp3-HD-Orus',
  'ar-XA-Chirp3-HD-Aoede',
  'ar-XA-Chirp3-HD-Leda',
  'ar-XA-Wavenet-B',
  'ar-XA-Wavenet-C',
  'ar-XA-Wavenet-A',
  'ar-XA-Wavenet-D',
  'ar-XA-Standard-B',
  'ar-XA-Standard-A',
]);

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
  const requestedVoice = (url.searchParams.get('voice') || 'ar-XA-Chirp3-HD-Charon').trim();
  const statusCheck = url.searchParams.get('status') === '1';

  const headerKey = (request.headers.get('x-google-tts-key') || '').trim();
  const serverKey = (process.env.GOOGLE_TTS_API_KEY || '').trim();
  const effectiveKey = headerKey || serverKey;

  if (statusCheck) {
    return new Response(
      JSON.stringify({
        googleCloudConfigured: Boolean(serverKey),
        freeGoogleTtsAvailable: true,
        supportedVoices: Array.from(ALLOWED_CLOUD_VOICES),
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

  // Tier 1: Official Google Cloud TTS (Chirp 3 HD / WaveNet) when key is present & not explicitly google-free
  if (effectiveKey && requestedVoice !== 'google-free') {
    try {
      let result = await synthesizeGoogleCloud(effectiveKey, text, requestedVoice);
      // If Chirp3-HD isn't enabled in user's region/tier, fall back automatically to WaveNet-B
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
      // Fall through to free Google TTS
    }
  }

  // Tier 2: Free Google Arabic TTS audio stream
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
      return new Response(JSON.stringify({ error: 'Google TTS unavailable', status: upstream.status }), {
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
    return new Response(JSON.stringify({ error: 'Failed to fetch Google TTS audio' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
