/**
 * Vercel Serverless Function: Google Arabic Text-to-Speech proxy (`/api/tts`).
 * - If `GOOGLE_TTS_API_KEY` is configured in Vercel Environment Variables, uses official
 *   Google Cloud Neural2 / WaveNet Arabic TTS (`ar-XA-Wavenet-B`).
 * - Otherwise uses Google TTS (`translate.google.com/translate_tts?tl=ar&client=tw-ob`)
 *   returning crisp `audio/mpeg` cached on Vercel Edge CDN (`s-maxage=604800`).
 */

const MAX_TEXT_LENGTH = 200;

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const rawText = (url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
  const lang = (url.searchParams.get('lang') || 'ar').replace(/[^a-zA-Z-]/g, '') || 'ar';

  if (!rawText) {
    return new Response(JSON.stringify({ error: 'Missing q parameter' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const text = rawText.slice(0, MAX_TEXT_LENGTH);

  // Tier 1: Official Google Cloud TTS when API key is configured
  const cloudApiKey = process.env.GOOGLE_TTS_API_KEY?.trim();
  if (cloudApiKey) {
    try {
      const cloudRes = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(cloudApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: { text },
            voice: { languageCode: 'ar-XA', name: 'ar-XA-Wavenet-B' },
            audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
          }),
        },
      );
      if (cloudRes.ok) {
        const json = (await cloudRes.json()) as { audioContent?: string };
        if (json.audioContent) {
          const audioBuf = Buffer.from(json.audioContent, 'base64');
          return new Response(audioBuf, {
            status: 200,
            headers: {
              'Content-Type': 'audio/mpeg',
              'Content-Length': String(audioBuf.byteLength),
              'Cache-Control': 'public, max-age=86400, s-maxage=604800',
              'X-TTS-Provider': 'google-cloud-wavenet',
            },
          });
        }
      }
    } catch {
      // Fall through to free Google TTS
    }
  }

  // Tier 2: Free Google Arabic TTS audio stream
  try {
    const googleUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(text)}`;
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
        'X-TTS-Provider': 'google-tts',
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Failed to fetch Google TTS audio' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
