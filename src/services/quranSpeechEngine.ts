import type { TarteelModelPreset } from '../workers/quranAsr.worker';

export type SpeechEngineMode = 'instant' | 'tarteel_ai';
export type SpeechEngineState = 'idle' | 'loading_model' | 'listening' | 'processing' | 'error';

export interface SpeechRecognitionCallbacks {
  onTranscript: (text: string, isFinal: boolean) => void;
  onStateChange: (state: SpeechEngineState, message?: string) => void;
  onModelProgress?: (percent: number, message?: string) => void;
  onAudioLevel?: (level01: number) => void;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string; confidence: number };
  }>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isWebSpeechSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

/**
 * Downsamples any microphone AudioContext sample rate (44.1kHz / 48kHz) cleanly to 16kHz mono Float32Array
 * required by Tarteel Whisper ONNX.
 */
function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) return new Float32Array(input);
  const ratio = inputSampleRate / targetRate;
  const newLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(newLen);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let sum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      sum += input[i];
      count += 1;
    }
    out[offsetResult] = count > 0 ? sum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

/**
 * Dual-Engine Quranic Arabic Speech Recognition Controller:
 * 1) 'instant': Browser SpeechRecognition (ar-SA) with continuous streaming interim deltas (<200ms latency)
 * 2) 'tarteel_ai': On-device Tarteel Quranic Whisper ONNX inside a Vite Web Worker + 16kHz VAD chunking
 */
export class QuranSpeechEngine {
  private mode: SpeechEngineMode = isWebSpeechSupported() ? 'instant' : 'tarteel_ai';
  private modelPreset: TarteelModelPreset = 'tiny_quran';
  private active = false;
  private callbacks: SpeechRecognitionCallbacks | null = null;

  // Web Speech API state
  private recognition: BrowserSpeechRecognition | null = null;
  private lastEmittedFinalIndex = 0;
  private lastInterimSent = '';

  // Microphone + AudioContext + Live Level Meter
  private mediaStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelRafId: number | null = null;
  private processorNode: ScriptProcessorNode | null = null;

  // Tarteel AI Web Worker + Rolling VAD PCM buffer
  private worker: Worker | null = null;
  private workerReadyPreset: TarteelModelPreset | null = null;
  private pcmChunks: Float32Array[] = [];
  private pcmTotalSamples = 0;
  private speechDetectedInBuffer = false;
  private silenceFramesCount = 0;
  private workerBusy = false;
  private transcribeSeq = 0;
  private lastOverlapTail: Float32Array = new Float32Array(0);

  public getMode(): SpeechEngineMode {
    return this.mode;
  }

  public setMode(mode: SpeechEngineMode) {
    this.mode = mode;
  }

  public getModelPreset(): TarteelModelPreset {
    return this.modelPreset;
  }

  public setModelPreset(preset: TarteelModelPreset) {
    this.modelPreset = preset;
  }

  public isRunning(): boolean {
    return this.active;
  }

  private ensureWorker(cb: SpeechRecognitionCallbacks): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../workers/quranAsr.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data as {
        type: string;
        status?: string;
        preset?: TarteelModelPreset;
        progress?: number;
        text?: string;
        message?: string;
      };
      if (!data) return;
      if (data.type === 'progress') {
        cb.onModelProgress?.(data.progress ?? 0);
        cb.onStateChange('loading_model', `جارٍ تحميل نموذج ترتيل القرآني (${data.progress ?? 0}%)…`);
      } else if (data.type === 'status') {
        if (data.status === 'ready') {
          this.workerReadyPreset = data.preset ?? this.modelPreset;
          cb.onModelProgress?.(100, data.message);
          if (this.active) {
            cb.onStateChange('listening', 'نموذج ترتيل القرآني جاهز — اقرأ الآن');
          } else {
            cb.onStateChange('idle', data.message);
          }
        } else if (data.status === 'loading') {
          cb.onStateChange('loading_model', data.message);
        }
      } else if (data.type === 'transcript') {
        this.workerBusy = false;
        if (this.active) {
          cb.onStateChange('listening', 'يستمع لتلاوتك بنموذج ترتيل القرآني…');
        }
        if (data.text && data.text.trim()) {
          cb.onTranscript(data.text.trim(), true);
        }
        // Flush any buffered speech accumulated while worker was busy
        if (this.active && this.speechDetectedInBuffer && this.pcmTotalSamples >= 16000 * 1.4) {
          this.flushPcmToWorker();
        }
      } else if (data.type === 'error') {
        this.workerBusy = false;
        cb.onStateChange('error', data.message || 'تعذر تشغيل نموذج ترتيل القرآني.');
      }
    };
    this.worker = worker;
    return worker;
  }

  public preloadTarteelModel(cb: SpeechRecognitionCallbacks, preset?: TarteelModelPreset) {
    if (preset) this.modelPreset = preset;
    const w = this.ensureWorker(cb);
    w.postMessage({ type: 'load', preset: this.modelPreset });
  }

  public async start(cb: SpeechRecognitionCallbacks): Promise<void> {
    this.stop();
    this.callbacks = cb;
    this.active = true;

    if (this.mode === 'instant') {
      if (!isWebSpeechSupported()) {
        this.mode = 'tarteel_ai';
        await this.startTarteelAi(cb);
        return;
      }
      await this.startInstantWebSpeech(cb);
      return;
    }

    await this.startTarteelAi(cb);
  }

  private async startInstantWebSpeech(cb: SpeechRecognitionCallbacks) {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      cb.onStateChange('error', 'متصفحك لا يدعم التعرّف الفوري — استخدم محرك «ذكاء ترتيل القرآني (AI)».');
      this.active = false;
      return;
    }

    // Start lightweight mic volume visualizer (non-fatal if device shares mic exclusively)
    void this.startMicMeterOnly(cb);

    const rec = new Ctor();
    rec.lang = 'ar-SA';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.lastEmittedFinalIndex = 0;
    this.lastInterimSent = '';

    rec.onstart = () => {
      if (this.active) {
        cb.onStateChange('listening', 'يستمع لتلاوتك مباشرة — اقرأ الآن');
      }
    };

    rec.onresult = (ev) => {
      if (!this.active) return;

      // 1) Process newly finalized segments first
      for (let i = Math.max(ev.resultIndex, this.lastEmittedFinalIndex); i < ev.results.length; i++) {
        const res = ev.results[i];
        const text = res[0]?.transcript?.trim() ?? '';
        if (res.isFinal) {
          this.lastEmittedFinalIndex = i + 1;
          this.lastInterimSent = '';
          if (text) cb.onTranscript(text, true);
        } else if (text && text !== this.lastInterimSent) {
          // Stream ONLY the newly spoken suffix of interim speech for instant word-by-word reveal!
          const delta = text.startsWith(this.lastInterimSent)
            ? text.slice(this.lastInterimSent.length).trim()
            : text;
          this.lastInterimSent = text;
          if (delta) cb.onTranscript(delta, false);
        }
      }
    };

    rec.onerror = (ev) => {
      if (!this.active) return;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.active = false;
        cb.onStateChange('error', 'يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح لبدء التسميع.');
      } else if (ev.error === 'no-speech' || ev.error === 'aborted') {
        // Harmless silence timeout; onend will auto-restart seamlessly
      } else if (ev.error === 'network') {
        cb.onStateChange('error', 'انقطع اتصال خدمة التعرف الفوري — يمكنك التبديل إلى «ذكاء ترتيل القرآني المحلي».');
      }
    };

    rec.onend = () => {
      if (!this.active) return;
      // Seamless auto-restart on Chrome/Safari 60s utterance cap
      this.lastEmittedFinalIndex = 0;
      this.lastInterimSent = '';
      setTimeout(() => {
        if (!this.active || this.recognition !== rec) return;
        try {
          rec.start();
        } catch {
          // Ignore double-start race
        }
      }, 120);
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch (err) {
      this.active = false;
      cb.onStateChange('error', err instanceof Error ? err.message : 'تعذر بدء التعرف الصوتي.');
    }
  }

  private async startMicMeterOnly(cb: SpeechRecognitionCallbacks) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!this.active) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.mediaStream = stream;
      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtxCtor();
      this.audioCtx = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this.analyser = analyser;

      const bins = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        if (!this.active || !this.analyser) return;
        this.analyser.getByteTimeDomainData(bins);
        let sumSq = 0;
        for (let i = 0; i < bins.length; i++) {
          const v = (bins[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / bins.length);
        cb.onAudioLevel?.(Math.min(1, rms * 4.5));
        this.levelRafId = requestAnimationFrame(loop);
      };
      this.levelRafId = requestAnimationFrame(loop);
    } catch {
      // Visualizer is optional in instant mode
    }
  }

  private async startTarteelAi(cb: SpeechRecognitionCallbacks) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.active = false;
      cb.onStateChange('error', 'الميكروفون غير متاح في هذا المتصفح.');
      return;
    }

    const worker = this.ensureWorker(cb);
    if (this.workerReadyPreset !== this.modelPreset) {
      cb.onStateChange('loading_model', 'جارٍ تجهيز نموذج ترتيل القرآني محلياً…');
      worker.postMessage({ type: 'load', preset: this.modelPreset });
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!this.active) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.mediaStream = stream;

      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtxCtor();
      this.audioCtx = ctx;
      const src = ctx.createMediaStreamSource(stream);

      // ScriptProcessorNode provides universal cross-browser 16kHz PCM capture (Chrome/Safari/Firefox/iOS)
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      this.processorNode = processor;
      this.pcmChunks = [];
      this.pcmTotalSamples = 0;
      this.speechDetectedInBuffer = false;
      this.silenceFramesCount = 0;
      this.lastOverlapTail = new Float32Array(0);

      const inputRate = ctx.sampleRate || 48000;

      processor.onaudioprocess = (ev) => {
        if (!this.active) return;
        const input = ev.inputBuffer.getChannelData(0);

        // Compute RMS energy for live meter + Voice Activity Detection (VAD)
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const rms = Math.sqrt(sumSq / input.length);
        cb.onAudioLevel?.(Math.min(1, rms * 4.5));

        const chunk16k = downsampleTo16k(input, inputRate);
        const isSpeech = rms > 0.014;

        if (isSpeech) {
          this.speechDetectedInBuffer = true;
          this.silenceFramesCount = 0;
        } else if (this.speechDetectedInBuffer) {
          this.silenceFramesCount += 1;
        }

        // Only accumulate audio once speech starts (keeps memory tiny during silence)
        if (this.speechDetectedInBuffer) {
          this.pcmChunks.push(chunk16k);
          this.pcmTotalSamples += chunk16k.length;

          const bufferedSec = this.pcmTotalSamples / 16000;
          const silenceSec = (this.silenceFramesCount * input.length) / inputRate;

          // Flush on natural verse/word pause (~0.65s silence after >=1s speech) OR rolling window >= 3.2s
          const shouldFlush =
            (bufferedSec >= 1.0 && silenceSec >= 0.65) || bufferedSec >= 3.2;

          if (shouldFlush && !this.workerBusy && this.workerReadyPreset === this.modelPreset) {
            this.flushPcmToWorker();
          }
        }
      };

      src.connect(processor);
      processor.connect(ctx.destination);

      if (this.workerReadyPreset === this.modelPreset) {
        cb.onStateChange('listening', 'نموذج ترتيل القرآني يستمع لتلاوتك…');
      }
    } catch (err) {
      this.active = false;
      cb.onStateChange(
        'error',
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'يرجى السماح بالوصول إلى الميكروفون لبدء التسميع.'
          : 'تعذر فتح الميكروفون.',
      );
    }
  }

  private flushPcmToWorker() {
    if (!this.worker || this.pcmTotalSamples === 0) return;

    // Prepend 0.35s tail from previous chunk so words spanning a chunk boundary are never clipped!
    const overlapLen = this.lastOverlapTail.length;
    const merged = new Float32Array(overlapLen + this.pcmTotalSamples);
    if (overlapLen > 0) merged.set(this.lastOverlapTail, 0);
    let offset = overlapLen;
    for (const c of this.pcmChunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    // Save last 0.35s (~5600 samples) for next chunk overlap
    const tailSize = Math.min(5600, merged.length);
    this.lastOverlapTail = merged.slice(merged.length - tailSize);

    this.pcmChunks = [];
    this.pcmTotalSamples = 0;
    this.speechDetectedInBuffer = false;
    this.silenceFramesCount = 0;
    this.workerBusy = true;

    this.callbacks?.onStateChange('processing', 'يحلل تلاوتك بنموذج ترتيل…');
    const id = ++this.transcribeSeq;
    this.worker.postMessage({ type: 'transcribe', id, preset: this.modelPreset, audio: merged }, [merged.buffer]);
  }

  public stop() {
    this.active = false;
    if (this.levelRafId !== null) {
      cancelAnimationFrame(this.levelRafId);
      this.levelRafId = null;
    }
    if (this.recognition) {
      const r = this.recognition;
      this.recognition = null;
      r.onend = null;
      r.onresult = null;
      r.onerror = null;
      try {
        r.stop();
      } catch {
        // ignore
      }
    }
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try {
        this.processorNode.disconnect();
      } catch {}
      this.processorNode = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    this.pcmChunks = [];
    this.pcmTotalSamples = 0;
    this.speechDetectedInBuffer = false;
    this.callbacks?.onAudioLevel?.(0);
    this.callbacks?.onStateChange('idle');
  }

  public dispose() {
    this.stop();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.workerReadyPreset = null;
    }
  }
}
