/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';

// Run entirely client-side from Hugging Face Hub + browser Cache Storage (no local server weights needed)
env.allowLocalModels = false;
env.useBrowserCache = true;

export type TarteelModelPreset = 'tiny_quran' | 'base_quran';

interface ModelSpec {
  id: string;
  dtype: 'int8' | 'q8';
  labelAr: string;
}

const MODEL_SPECS: Record<TarteelModelPreset, ModelSpec> = {
  tiny_quran: {
    id: 'emadjumaah/mishkat-whisper-tiny-ar-quran-onnx',
    dtype: 'int8',
    labelAr: 'نموذج ترتيل القرآني السريع (41 م.ب)',
  },
  base_quran: {
    id: 'Mustanad/whisper-base-ar-quran-onnx',
    dtype: 'q8',
    labelAr: 'نموذج ترتيل القرآني الدقيق (102 م.ب)',
  },
};

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string } | Array<{ text?: string }>>;

let activePreset: TarteelModelPreset | null = null;
let transcriber: AsrPipeline | null = null;
let loadingPromise: Promise<AsrPipeline> | null = null;

async function ensureModel(preset: TarteelModelPreset): Promise<AsrPipeline> {
  if (transcriber && activePreset === preset) return transcriber;
  if (loadingPromise && activePreset === preset) return loadingPromise;

  activePreset = preset;
  transcriber = null;
  const spec = MODEL_SPECS[preset];

  self.postMessage({
    type: 'status',
    status: 'loading',
    preset,
    progress: 0,
    message: `جارٍ تحميل ${spec.labelAr}…`,
  });

  const fileProgress = new Map<string, { loaded: number; total: number }>();

  loadingPromise = (async () => {
    const pipe = await pipeline('automatic-speech-recognition', spec.id, {
      dtype: spec.dtype,
      device: 'wasm',
      progress_callback: (info: {
        status?: string;
        file?: string;
        progress?: number;
        loaded?: number;
        total?: number;
      }) => {
        if (info.file && typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0) {
          fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
          let sumLoaded = 0;
          let sumTotal = 0;
          for (const fp of fileProgress.values()) {
            sumLoaded += fp.loaded;
            sumTotal += fp.total;
          }
          const pct = sumTotal > 0 ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100)) : 0;
          self.postMessage({
            type: 'progress',
            preset,
            progress: pct,
            file: info.file,
          });
        } else if (typeof info.progress === 'number') {
          self.postMessage({
            type: 'progress',
            preset,
            progress: Math.min(99, Math.round(info.progress)),
            file: info.file ?? '',
          });
        }
      },
    });
    return pipe as unknown as AsrPipeline;
  })();

  try {
    transcriber = await loadingPromise;
    self.postMessage({
      type: 'status',
      status: 'ready',
      preset,
      progress: 100,
      message: `${spec.labelAr} جاهز للعمل محلياً ✓`,
    });
    return transcriber;
  } catch (err) {
    loadingPromise = null;
    transcriber = null;
    activePreset = null;
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent) => {
  const msg = event.data as
    | { type: 'load'; preset?: TarteelModelPreset }
    | { type: 'transcribe'; id: number; preset?: TarteelModelPreset; audio: Float32Array };

  if (!msg) return;

  if (msg.type === 'load') {
    const preset: TarteelModelPreset = msg.preset ?? 'tiny_quran';
    try {
      await ensureModel(preset);
    } catch (err) {
      self.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر تحميل نموذج ترتيل القرآني.',
      });
    }
    return;
  }

  if (msg.type === 'transcribe') {
    const preset: TarteelModelPreset = msg.preset ?? activePreset ?? 'tiny_quran';
    try {
      const pipe = await ensureModel(preset);
      const out = await pipe(msg.audio, {
        language: 'arabic',
        task: 'transcribe',
        chunk_length_s: 15,
        stride_length_s: 3,
        return_timestamps: false,
      });
      const text = Array.isArray(out) ? out.map((o) => o.text ?? '').join(' ').trim() : (out?.text ?? '').trim();
      self.postMessage({
        type: 'transcript',
        id: msg.id,
        text,
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: msg.id,
        message: err instanceof Error ? err.message : 'تعذر تحليل الصوت القرآني.',
      });
    }
  }
});
