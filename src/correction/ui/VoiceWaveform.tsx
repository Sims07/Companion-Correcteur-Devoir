import { useEffect, useRef } from 'react';

const barCount = 48;
const center = 14;

export function VoiceWaveform({ stream }: { stream: MediaStream }) {
  const shape = useRef<SVGPathElement>(null);

  useEffect(() => {
    const path = shape.current;
    if (!path || typeof AudioContext !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let context: AudioContext | undefined;
    let input: MediaStreamAudioSourceNode | undefined;
    let interval: number | undefined;
    try {
      context = new AudioContext();
      input = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      input.connect(analyser);
      void context.resume().catch(() => undefined);
      const samples = new Float32Array(analyser.fftSize);
      const history = new Array<number>(barCount).fill(0);
      interval = window.setInterval(() => {
        if (context?.state !== 'running') return;
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const rms = Math.sqrt(energy / samples.length);
        history.shift();
        history.push(Math.min(12, Math.max(0, (rms - 0.008) * 90)));
        path.setAttribute('d', history.map((height, i) => {
          const x = 2 + i * 5;
          return `M${x} ${center - height - 0.5}v${1 + height * 2}`;
        }).join(''));
      }, 45);
    } catch {
      // The visual meter is optional: recording remains available without Web Audio.
    }

    return () => {
      if (interval !== undefined) window.clearInterval(interval);
      input?.disconnect();
      if (context && context.state !== 'closed') void context.close().catch(() => undefined);
    };
  }, [stream]);

  return <svg className="voice-notebook-waveform" viewBox="0 0 239 28" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path d="M1 14h237" stroke="currentColor" opacity=".22" />
    <path ref={shape} stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
  </svg>;
}
