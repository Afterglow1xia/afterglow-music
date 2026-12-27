/** 余晖氛围音景混音器（纯 Web Audio 程序化合成，0KB 外部素材）：黑胶炒豆 / 雨夜车窗 / 余晖海浪 / 深夜壁炉。 */

import { useEffect, useState } from 'react';
import { ensureLiveAudioGraph } from './energy';
import { getSleepStageInput } from './dspEngine';

export type AmbienceId = 'vinyl' | 'rain' | 'surf' | 'hearth';

export interface AmbienceChannelMeta {
  id: AmbienceId;
  label: string;
  desc: string;
}

export const AMBIENCE_CHANNELS: readonly AmbienceChannelMeta[] = [
  { id: 'vinyl', label: '黑胶炒豆', desc: '低通粉红噪声与微温唱针微脉冲' },
  { id: 'rain', label: '雨夜车窗', desc: '柔细雨幕与轻拍玻璃的雨滴共振' },
  { id: 'surf', label: '海浪', desc: '0.11Hz 慢速潮汐拍岸呼吸' },
  { id: 'hearth', label: '深夜壁炉', desc: '120Hz 暖低频炉火与木柴轻响' },
];

export type AmbienceLevels = Record<AmbienceId, number>;

const STORAGE_KEY = 'afterglow.ambience.levels.v1';

const DEFAULT_LEVELS: AmbienceLevels = {
  vinyl: 0,
  rain: 0,
  surf: 0,
  hearth: 0,
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, Math.round(v * 100) / 100));
}

function loadLevels(): AmbienceLevels {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LEVELS };
    const parsed = JSON.parse(raw) as Partial<AmbienceLevels>;
    return {
      vinyl: clamp01(Number(parsed.vinyl ?? 0)),
      rain: clamp01(Number(parsed.rain ?? 0)),
      surf: clamp01(Number(parsed.surf ?? 0)),
      hearth: clamp01(Number(parsed.hearth ?? 0)),
    };
  } catch {
    return { ...DEFAULT_LEVELS };
  }
}

let levels: AmbienceLevels = loadLevels();
let activeRunning = false;
const listeners = new Set<() => void>();

interface RunningNodes {
  stop: () => void;
  gain: GainNode;
}

const running = new Map<AmbienceId, RunningNodes>();

function notify(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(levels));
  } catch {
    // ignore
  }
  activeRunning = Object.values(levels).some((v) => v > 0.005);
  for (const fn of listeners) fn();
}

function createNoiseBuffer(ctx: AudioContext, kind: 'pink' | 'brown' | 'crackle', seconds = 4): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buf.getChannelData(ch);
    if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    } else if (kind === 'brown') {
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 1.4;
      }
    } else {
      // Sparse Poisson micro-crackles
      for (let i = 0; i < len; i += 1) {
        const r = Math.random();
        if (r < 0.00045) {
          data[i] = (Math.random() * 2 - 1) * (0.4 + Math.random() * 0.55);
        } else if (r < 0.0022) {
          data[i] = (Math.random() * 2 - 1) * 0.12;
        } else {
          data[i] = 0;
        }
      }
    }
  }
  return buf;
}

function buildChannel(ctx: AudioContext, id: AmbienceId, dest: AudioNode): RunningNodes {
  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  outGain.connect(dest);

  const sources: AudioScheduledSourceNode[] = [];
  const timers: number[] = [];

  if (id === 'vinyl') {
    const pinkSrc = ctx.createBufferSource();
    pinkSrc.buffer = createNoiseBuffer(ctx, 'pink', 4);
    pinkSrc.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const pinkGain = ctx.createGain();
    pinkGain.gain.value = 0.28;
    pinkSrc.connect(lp);
    lp.connect(pinkGain);
    pinkGain.connect(outGain);

    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = createNoiseBuffer(ctx, 'crackle', 5);
    crackSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2800;
    bp.Q.value = 0.8;
    const crackGain = ctx.createGain();
    crackGain.gain.value = 0.55;
    crackSrc.connect(bp);
    bp.connect(crackGain);
    crackGain.connect(outGain);

    pinkSrc.start();
    crackSrc.start();
    sources.push(pinkSrc, crackSrc);
  } else if (id === 'rain') {
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = createNoiseBuffer(ctx, 'pink', 5);
    rainSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1250;
    bp.Q.value = 0.45;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.62;
    rainSrc.connect(bp);
    bp.connect(rainGain);
    rainGain.connect(outGain);
    rainSrc.start();
    sources.push(rainSrc);

    // Subtle raindrop pings
    const dropTimer = window.setInterval(() => {
      if (ctx.state !== 'running' || outGain.gain.value < 0.01) return;
      if (Math.random() > 0.55) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f = 750 + Math.random() * 1400;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, now + 0.055);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.025 + Math.random() * 0.02, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.connect(g);
      g.connect(outGain);
      osc.start(now);
      osc.stop(now + 0.07);
    }, 260);
    timers.push(dropTimer);
  } else if (id === 'surf') {
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = createNoiseBuffer(ctx, 'brown', 6);
    surfSrc.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;

    const waveGain = ctx.createGain();
    waveGain.gain.value = 0.42;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.28;
    lfo.connect(lfoDepth);
    lfoDepth.connect(waveGain.gain);

    const freqLfoDepth = ctx.createGain();
    freqLfoDepth.gain.value = 220;
    lfo.connect(freqLfoDepth);
    freqLfoDepth.connect(lp.frequency);

    surfSrc.connect(lp);
    lp.connect(waveGain);
    waveGain.connect(outGain);
    surfSrc.start();
    lfo.start();
    sources.push(surfSrc, lfo);
  } else {
    // hearth
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = createNoiseBuffer(ctx, 'brown', 5);
    rumbleSrc.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 140;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.72;
    rumbleSrc.connect(lp);
    lp.connect(rumbleGain);
    rumbleGain.connect(outGain);

    const popSrc = ctx.createBufferSource();
    popSrc.buffer = createNoiseBuffer(ctx, 'crackle', 5);
    popSrc.loop = true;
    const popFilter = ctx.createBiquadFilter();
    popFilter.type = 'bandpass';
    popFilter.frequency.value = 1400;
    popFilter.Q.value = 1.2;
    const popGain = ctx.createGain();
    popGain.gain.value = 0.48;
    popSrc.connect(popFilter);
    popFilter.connect(popGain);
    popGain.connect(outGain);

    rumbleSrc.start();
    popSrc.start();
    sources.push(rumbleSrc, popSrc);
  }

  return {
    gain: outGain,
    stop: () => {
      for (const t of timers) window.clearInterval(t);
      for (const s of sources) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        outGain.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

export async function setAmbienceLevel(id: AmbienceId, level: number): Promise<void> {
  const clamped = clamp01(level);
  levels = { ...levels, [id]: clamped };
  notify();

  if (clamped <= 0.005) {
    const node = running.get(id);
    if (node) {
      node.stop();
      running.delete(id);
    }
    return;
  }

  const graph = await ensureLiveAudioGraph();
  if (!graph) return;
  const dest = getSleepStageInput() || graph.analyser;
  let node = running.get(id);
  if (!node) {
    node = buildChannel(graph.ctx, id, dest);
    running.set(id, node);
  }
  const targetGain = clamped * 0.45;
  node.gain.gain.setTargetAtTime(targetGain, graph.ctx.currentTime, 0.08);
}

export function stopAllAmbience(): void {
  levels = { ...DEFAULT_LEVELS };
  for (const node of running.values()) {
    node.stop();
  }
  running.clear();
  notify();
}

export function isAmbienceActive(): boolean {
  return activeRunning || Object.values(levels).some((v) => v > 0.005);
}

export function getAmbienceLevels(): AmbienceLevels {
  return levels;
}

export function useAmbience(): AmbienceLevels {
  const [snap, setSnap] = useState<AmbienceLevels>(() => ({ ...levels }));
  useEffect(() => {
    const sync = () => setSnap({ ...levels });
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return snap;
}
