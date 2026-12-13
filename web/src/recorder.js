// F1: record one short clip for server speech-to-text (MediaRecorder + an AnalyserNode level check).
// Stops on 1.5 s of silence after speech, on stop() (a tap), or at 15 s. Nothing is kept on the
// device: the clip goes to /api/stt once and is dropped.
import { createSilenceDetector } from './speechCore.js';

export const canRecord = typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && Boolean(window.AudioContext || window.webkitAudioContext);

function pickMime() {
  const MR = window.MediaRecorder;
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']) if (MR.isTypeSupported?.(m)) return m;
  return '';
}

/**
 * -> { done: Promise<{ blob, ms, heard, aborted }>, stop(), abort() }
 * done rejects with { name: 'NotAllowedError' | ... } when the mic cannot be opened.
 */
export function startRecording({ onSpeech } = {}) {
  let finish = null;
  let aborted = false;
  let stopAsked = false;
  const done = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const mime = pickMime();
    const mr = new window.MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    mr.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const det = createSilenceDetector();
    const t0 = performance.now();
    return await new Promise((resolve) => {
      let timer = null;
      mr.onstop = () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close?.().catch?.(() => {});
        resolve({ blob: new Blob(chunks, { type: (mr.mimeType || mime || 'audio/webm').split(';')[0] }), ms: performance.now() - t0, heard: det.heard || stopAsked, aborted });
      };
      finish = () => {
        clearInterval(timer);
        if (mr.state !== 'inactive') mr.stop();
      };
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const v = det.update(Math.sqrt(sum / buf.length), performance.now() - t0);
        if (v === 'speech') onSpeech?.();
        else if (v !== 'go') finish();
      }, 50);
      mr.start(250);
      if (aborted || stopAsked) finish();
    });
  })();
  return {
    done,
    stop: () => {
      stopAsked = true; // a tap = "I'm done": send what was said
      finish?.();
    },
    abort: () => {
      aborted = true;
      finish?.();
    },
  };
}
