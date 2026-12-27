import { useEffect, useState } from 'react';

export type CrossfadeMode = 'off' | 'gapless' | '2s' | '4s';
export type EqPresetId = 'flat' | 'dusk' | 'vocal' | 'bass' | 'live' | 'custom';
export type ReverbMode = 'off' | 'vinyl_room' | 'concert_hall' | 'rain_car';
export type SleepMode = 'off' | '15' | '30' | '45' | '60' | 'track';

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_BAND_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

export interface EqPreset {
  id: Exclude<EqPresetId, 'custom'>;
  label: string;
  gains: readonly number[];
}

export const EQ_PRESETS: readonly EqPreset[] = [
  { id: 'flat', label: '原声', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'dusk', label: '深夜暖声', gains: [2.5, 3.0, 2.5, 1.5, 0.5, 0, -0.5, -1.5, -2.5, -3.5] },
  { id: 'vocal', label: '人声通透', gains: [-1.5, -1.0, 0, 1.0, 2.5, 3.5, 3.0, 1.5, 0.5, 0] },
  { id: 'bass', label: '澎湃低音', gains: [6.0, 5.0, 3.5, 1.5, 0, -0.5, 0, 0.5, 1.0, 1.0] },
  { id: 'live', label: '现场空间', gains: [2.0, 1.5, 0, -1.0, 0, 1.5, 2.5, 3.5, 4.0, 3.5] },
];

export const REVERB_PRESETS: { id: ReverbMode; label: string; desc: string }[] = [
  { id: 'off', label: '原声直出', desc: '关闭空间混响与染色' },
  { id: 'vinyl_room', label: '深夜唱片房', desc: '0.55s 暖衰减 + 柔和暖管谐波' },
  { id: 'concert_hall', label: '音乐厅', desc: '1.8s 宽阔空间早反射' },
  { id: 'rain_car', label: '雨夜车厢', desc: '0.28s 紧致包裹 + 低频暖感' },
];

export const SLEEP_OPTIONS: { id: SleepMode; label: string }[] = [
  { id: 'off', label: '关闭' },
  { id: '15', label: '15分' },
  { id: '30', label: '30分' },
  { id: '45', label: '45分' },
  { id: '60', label: '60分' },
  { id: 'track', label: '播完本曲' },
];

export interface DspSettings {
  eqEnabled: boolean;
  preset: EqPresetId;
  gains: number[];
  loudnessEnabled: boolean;
  crossfade: CrossfadeMode;
  reverbMode: ReverbMode;
  reverbWet: number; // 0..0.55
  /** Mid/Side 立体声宽度 0.5..1.8（1 = 原始） */
  stereoWidth: number;
  /** Bauer 耳机交叉馈送 0..100 (%) */
  crossfeed: number;
  /** 胆味谐波温暖度 0..100 (%) */
  tubeDrive: number;
  /** 夜间小音量动态等响度补偿 */
  dynamicLoudness: boolean;
}

export interface SleepState {
  mode: SleepMode;
  remainingSec: number | null; // null when off or 'track'
  fading: boolean;
}

const STORAGE_KEY = 'afterglow.dsp.settings.v2';

const DEFAULT_SETTINGS: DspSettings = {
  eqEnabled: true,
  preset: 'flat',
  gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  loudnessEnabled: true,
  crossfade: 'gapless',
  reverbMode: 'off',
  reverbWet: 0.24,
  stereoWidth: 1,
  crossfeed: 0,
  tubeDrive: 0,
  dynamicLoudness: true,
};

function clampGain(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-12, Math.min(12, Math.round(v * 2) / 2));
}

function clampRange(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (typeof v !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

function clampWet(v: number): number {
  if (!Number.isFinite(v)) return 0.24;
  return Math.max(0, Math.min(0.55, Math.round(v * 100) / 100));
}

function loadSettings(): DspSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('afterglow.dsp.settings.v1');
    if (!raw) return { ...DEFAULT_SETTINGS, gains: [...DEFAULT_SETTINGS.gains] };
    const parsed = JSON.parse(raw) as Partial<DspSettings>;
    const gains = Array.isArray(parsed.gains) && parsed.gains.length === EQ_BANDS.length
      ? parsed.gains.map((g) => clampGain(Number(g)))
      : [...DEFAULT_SETTINGS.gains];
    const crossfade: CrossfadeMode =
      parsed.crossfade === 'off' || parsed.crossfade === 'gapless' || parsed.crossfade === '2s' || parsed.crossfade === '4s'
        ? parsed.crossfade
        : DEFAULT_SETTINGS.crossfade;
    const validPreset =
      parsed.preset === 'flat' ||
      parsed.preset === 'dusk' ||
      parsed.preset === 'vocal' ||
      parsed.preset === 'bass' ||
      parsed.preset === 'live' ||
      parsed.preset === 'custom'
        ? parsed.preset
        : 'flat';
    const reverbMode: ReverbMode =
      parsed.reverbMode === 'off' ||
      parsed.reverbMode === 'vinyl_room' ||
      parsed.reverbMode === 'concert_hall' ||
      parsed.reverbMode === 'rain_car'
        ? parsed.reverbMode
        : 'off';
    return {
      eqEnabled: typeof parsed.eqEnabled === 'boolean' ? parsed.eqEnabled : DEFAULT_SETTINGS.eqEnabled,
      preset: validPreset,
      gains,
      loudnessEnabled: typeof parsed.loudnessEnabled === 'boolean' ? parsed.loudnessEnabled : DEFAULT_SETTINGS.loudnessEnabled,
      crossfade,
      reverbMode,
      reverbWet: typeof parsed.reverbWet === 'number' ? clampWet(parsed.reverbWet) : DEFAULT_SETTINGS.reverbWet,
      stereoWidth: clampRange(parsed.stereoWidth, 0.5, 1.8, DEFAULT_SETTINGS.stereoWidth),
      crossfeed: clampRange(parsed.crossfeed, 0, 100, DEFAULT_SETTINGS.crossfeed),
      tubeDrive: clampRange(parsed.tubeDrive, 0, 100, DEFAULT_SETTINGS.tubeDrive),
      dynamicLoudness: typeof parsed.dynamicLoudness === 'boolean' ? parsed.dynamicLoudness : DEFAULT_SETTINGS.dynamicLoudness,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, gains: [...DEFAULT_SETTINGS.gains] };
  }
}

let settings: DspSettings = loadSettings();
const listeners = new Set<() => void>();

// Sleep timer state
let sleepState: SleepState = { mode: 'off', remainingSec: null, fading: false };
let sleepInterval: number | null = null;
const sleepListeners = new Set<() => void>();
const sleepCompleteCallbacks = new Set<() => void>();

// Live Web Audio nodes
let audioCtx: AudioContext | null = null;
let microFadeGain: GainNode | null = null;
let eqFilters: BiquadFilterNode[] = [];
let dryGain: GainNode | null = null;
let wetGain: GainNode | null = null;
let convolver: ConvolverNode | null = null;
let tubeShaper: WaveShaperNode | null = null;
let cabinWarmth: BiquadFilterNode | null = null;
let compressor: DynamicsCompressorNode | null = null;
let makeupGain: GainNode | null = null;
let sleepLowpass: BiquadFilterNode | null = null;
let sleepGain: GainNode | null = null;
let activeIrMode: ReverbMode = 'off';
const irCache = new Map<Exclude<ReverbMode, 'off'>, AudioBuffer>();

// BIB-29 耳放级声场 + 胆味 + 夜间等响度
let msSideGain: GainNode | null = null;
let xfCrossL: GainNode | null = null; // R -> L
let xfCrossR: GainNode | null = null; // L -> R
let tubeDryGain: GainNode | null = null;
let tubeWetGain: GainNode | null = null;
let tubeWarmthShaper: WaveShaperNode | null = null;
let loudBass: BiquadFilterNode | null = null;
let loudAir: BiquadFilterNode | null = null;
let outputVolume = 0.9;
let lastTubeAmount = -1;

function makeWarmTubeCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / (n - 1) - 1;
    // Gentle asymmetric even-harmonic soft saturation
    curve[i] = Math.tanh(x * (1 + amount)) + amount * 0.06 * x * x;
  }
  return curve;
}

function makeBypassCurve(): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    curve[i] = (i * 2) / (n - 1) - 1;
  }
  return curve;
}

function buildImpulseResponse(ctx: AudioContext, mode: Exclude<ReverbMode, 'off'>): AudioBuffer {
  const cached = irCache.get(mode);
  if (cached && cached.sampleRate === ctx.sampleRate) return cached;
  const sr = ctx.sampleRate;
  const duration = mode === 'concert_hall' ? 1.8 : mode === 'vinyl_room' ? 0.55 : 0.28;
  const decay = mode === 'concert_hall' ? 2.4 : mode === 'vinyl_room' ? 3.2 : 4.2;
  const length = Math.max(1, Math.floor(sr * duration));
  const buffer = ctx.createBuffer(2, length, sr);

  // Deterministic pseudo-random for consistent acoustic character
  let seed = mode === 'concert_hall' ? 4219 : mode === 'vinyl_room' ? 1337 : 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    const damp = mode === 'vinyl_room' ? 0.34 : mode === 'rain_car' ? 0.28 : 0.52;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      const env = Math.pow(1 - t, decay);
      const noise = rand();
      lp = lp + damp * (noise - lp);
      let sample = lp * env;
      // Add subtle early reflections for concert hall
      if (mode === 'concert_hall') {
        if (i === Math.floor(sr * 0.018) || i === Math.floor(sr * 0.037) || i === Math.floor(sr * 0.061)) {
          sample += (ch === 0 ? 0.38 : -0.34) * (1 - t);
        }
      }
      data[i] = sample;
    }
  }
  irCache.set(mode, buffer);
  return buffer;
}

type RgbTuple = [number, number, number];
let sleepStartAura1: { raw: string; rgb: RgbTuple } | null = null;
let sleepStartAura2: { raw: string; rgb: RgbTuple } | null = null;

function parseCssColor(color: string, fallback: RgbTuple): RgbTuple {
  const rgbMatch = color.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  const raw = color.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return fallback;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHex(from: RgbTuple, to: RgbTuple, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(from[0] + (to[0] - from[0]) * k);
  const g = Math.round(from[1] + (to[1] - from[1]) * k);
  const b = Math.round(from[2] + (to[2] - from[2]) * k);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function setSunsetSkyProgress(progress: number): void {
  try {
    const root = document.documentElement;
    if (progress <= 0) {
      if (sleepStartAura1) {
        root.style.setProperty('--ag-aura-1', sleepStartAura1.raw);
        sleepStartAura1 = null;
      }
      if (sleepStartAura2) {
        root.style.setProperty('--ag-aura-2', sleepStartAura2.raw);
        sleepStartAura2 = null;
      }
      root.removeAttribute('data-sunset-sleeping');
      return;
    }
    if (!sleepStartAura1 || !sleepStartAura2) {
      const styles = getComputedStyle(root);
      const a1 = styles.getPropertyValue('--ag-aura-1').trim() || '#f4a261';
      const a2 = styles.getPropertyValue('--ag-aura-2').trim() || '#e76f51';
      sleepStartAura1 = { raw: a1, rgb: parseCssColor(a1, [244, 162, 97]) };
      sleepStartAura2 = { raw: a2, rgb: parseCssColor(a2, [231, 111, 81]) };
    }
    const target1: RgbTuple = [0x3d, 0x3b, 0x7a]; // #3D3B7A deep twilight indigo
    const target2: RgbTuple = [0x1d, 0x1b, 0x3a]; // #1D1B3A midnight horizon
    root.style.setProperty('--ag-aura-1', lerpHex(sleepStartAura1.rgb, target1, progress));
    root.style.setProperty('--ag-aura-2', lerpHex(sleepStartAura2.rgb, target2, progress));
    root.setAttribute('data-sunset-sleeping', 'true');
  } catch {
    // ignore SSR
  }
}

function setSunsetDim(value: number): void {
  try {
    document.documentElement.style.setProperty('--sunset-dim', String(Math.max(0.28, Math.min(1, value))));
  } catch {
    // ignore SSR
  }
}

function notifySleep(): void {
  for (const fn of sleepListeners) fn();
}

function persistAndNotify(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota/private mode errors
  }
  applyNodes();
  for (const fn of listeners) fn();
}

function applyNodes(): void {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const tc = 0.03;

  if (eqFilters.length === EQ_BANDS.length) {
    for (let i = 0; i < EQ_BANDS.length; i += 1) {
      const target = settings.eqEnabled ? settings.gains[i] : 0;
      eqFilters[i].gain.setTargetAtTime(target, now, tc);
    }
  }

  if (dryGain && wetGain && convolver && tubeShaper && cabinWarmth) {
    if (settings.reverbMode === 'off' || settings.reverbWet <= 0.001) {
      dryGain.gain.setTargetAtTime(1.0, now, tc);
      wetGain.gain.setTargetAtTime(0.0, now, tc);
      cabinWarmth.gain.setTargetAtTime(0, now, tc);
      tubeShaper.curve = makeBypassCurve();
    } else {
      if (activeIrMode !== settings.reverbMode) {
        convolver.buffer = buildImpulseResponse(audioCtx, settings.reverbMode);
        activeIrMode = settings.reverbMode;
      }
      const wet = clampWet(settings.reverbWet);
      const dry = Math.max(0.65, 1.0 - wet * 0.45);
      dryGain.gain.setTargetAtTime(dry, now, tc);
      wetGain.gain.setTargetAtTime(wet, now, tc);
      tubeShaper.curve = settings.reverbMode === 'vinyl_room' ? makeWarmTubeCurve(0.42) : makeBypassCurve();
      cabinWarmth.gain.setTargetAtTime(settings.reverbMode === 'rain_car' ? 2.6 : 0, now, tc);
    }
  }

  if (msSideGain) {
    msSideGain.gain.setTargetAtTime(clampRange(settings.stereoWidth, 0.5, 1.8, 1), now, tc);
  }
  if (xfCrossL && xfCrossR) {
    const k = (clampRange(settings.crossfeed, 0, 100, 0) / 100) * 0.45;
    xfCrossL.gain.setTargetAtTime(k, now, tc);
    xfCrossR.gain.setTargetAtTime(k, now, tc);
  }
  if (tubeDryGain && tubeWetGain && tubeWarmthShaper) {
    const drive = clampRange(settings.tubeDrive, 0, 100, 0) / 100;
    if (Math.abs(drive - lastTubeAmount) > 0.001) {
      tubeWarmthShaper.curve = drive <= 0.001 ? makeBypassCurve() : makeWarmTubeCurve(0.15 + drive * 1.1);
      lastTubeAmount = drive;
    }
    tubeWetGain.gain.setTargetAtTime(drive <= 0.001 ? 0 : 0.35 + drive * 0.65, now, tc);
    tubeDryGain.gain.setTargetAtTime(drive <= 0.001 ? 1 : 1 - drive * 0.35, now, tc);
  }
  applyLoudnessContour(false);

  if (compressor && makeupGain) {
    if (settings.loudnessEnabled) {
      // Gentle, musical loudness levelling without pumping
      compressor.threshold.setTargetAtTime(-14, now, tc);
      compressor.knee.setTargetAtTime(26, now, tc);
      compressor.ratio.setTargetAtTime(2.2, now, tc);
      compressor.attack.setTargetAtTime(0.016, now, tc);
      compressor.release.setTargetAtTime(0.24, now, tc);
      makeupGain.gain.setTargetAtTime(1.12, now, tc);
    } else {
      compressor.threshold.setTargetAtTime(0, now, tc);
      compressor.knee.setTargetAtTime(0, now, tc);
      compressor.ratio.setTargetAtTime(1, now, tc);
      makeupGain.gain.setTargetAtTime(1.0, now, tc);
    }
  }
}

function applyLoudnessContour(immediate: boolean): void {
  if (!audioCtx || !loudBass || !loudAir) return;
  const now = audioCtx.currentTime;
  let bass = 0;
  let air = 0;
  if (settings.dynamicLoudness && outputVolume < 0.55 && outputVolume > 0.001) {
    const t = Math.min(1, (0.55 - outputVolume) / 0.45);
    const eased = Math.pow(t, 0.85);
    bass = eased * 7.5;
    air = eased * 3.5;
  }
  if (immediate) {
    loudBass.gain.setValueAtTime(bass, now);
    loudAir.gain.setValueAtTime(air, now);
  } else {
    loudBass.gain.setTargetAtTime(bass, now, 0.08);
    loudAir.gain.setTargetAtTime(air, now, 0.08);
  }
}

/** 播放器音量变化时调用，驱动夜间动态等响度补偿 */
export function setDspOutputVolume(volume: number): void {
  outputVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
  applyLoudnessContour(false);
}

export function getLoudnessContourActive(): boolean {
  return settings.dynamicLoudness && outputVolume < 0.55 && outputVolume > 0.001;
}

/**
 * Wire the full Afterglow DSP chain between source and post-EQ analyser:
 * source -> microFadeGain -> 10-band EQ -> [dry || convolver->tubeShaper->cabinWarmth->wet] -> compressor -> makeupGain -> sleepLowpass -> sleepGain -> analyser -> destination
 */
export function attachDspChain(ctx: AudioContext, source: AudioNode, analyser: AnalyserNode): void {
  audioCtx = ctx;
  microFadeGain = ctx.createGain();
  microFadeGain.gain.setValueAtTime(1.0, ctx.currentTime);

  eqFilters = EQ_BANDS.map((freq, index) => {
    const filter = ctx.createBiquadFilter();
    if (index === 0) filter.type = 'lowshelf';
    else if (index === EQ_BANDS.length - 1) filter.type = 'highshelf';
    else {
      filter.type = 'peaking';
      filter.Q.value = 1.4;
    }
    filter.frequency.value = freq;
    filter.gain.value = settings.eqEnabled ? settings.gains[index] : 0;
    return filter;
  });

  dryGain = ctx.createGain();
  dryGain.gain.setValueAtTime(1.0, ctx.currentTime);

  convolver = ctx.createConvolver();
  tubeShaper = ctx.createWaveShaper();
  tubeShaper.oversample = '2x';
  tubeShaper.curve = makeBypassCurve();

  cabinWarmth = ctx.createBiquadFilter();
  cabinWarmth.type = 'lowshelf';
  cabinWarmth.frequency.value = 85;
  cabinWarmth.gain.value = 0;

  wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.0, ctx.currentTime);

  const mixBus = ctx.createGain();
  mixBus.gain.setValueAtTime(1.0, ctx.currentTime);

  compressor = ctx.createDynamicsCompressor();
  makeupGain = ctx.createGain();

  sleepLowpass = ctx.createBiquadFilter();
  sleepLowpass.type = 'lowpass';
  sleepLowpass.frequency.setValueAtTime(20000, ctx.currentTime);
  sleepLowpass.Q.setValueAtTime(0.7, ctx.currentTime);

  sleepGain = ctx.createGain();
  sleepGain.gain.setValueAtTime(1.0, ctx.currentTime);

  let cursor: AudioNode = source;
  cursor.connect(microFadeGain);
  cursor = microFadeGain;

  for (const filter of eqFilters) {
    cursor.connect(filter);
    cursor = filter;
  }

  // Mid/Side stereo width (Side path high-passed at 120Hz to keep bass tight)
  {
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    const midFromL = ctx.createGain();
    const midFromR = ctx.createGain();
    midFromL.gain.value = 0.5;
    midFromR.gain.value = 0.5;
    const sideFromL = ctx.createGain();
    const sideFromR = ctx.createGain();
    sideFromL.gain.value = 0.5;
    sideFromR.gain.value = -0.5;
    const sideHp = ctx.createBiquadFilter();
    sideHp.type = 'highpass';
    sideHp.frequency.value = 120;
    sideHp.Q.value = 0.707;
    const sideLowKeep = ctx.createBiquadFilter();
    sideLowKeep.type = 'lowpass';
    sideLowKeep.frequency.value = 120;
    sideLowKeep.Q.value = 0.707;
    msSideGain = ctx.createGain();
    msSideGain.gain.value = settings.stereoWidth;
    const sideToRight = ctx.createGain();
    sideToRight.gain.value = -1;
    const lowToRight = ctx.createGain();
    lowToRight.gain.value = -1;

    cursor.connect(split);
    split.connect(midFromL, 0);
    split.connect(midFromR, 1);
    split.connect(sideFromL, 0);
    split.connect(sideFromR, 1);
    const sideSum = ctx.createGain();
    sideFromL.connect(sideSum);
    sideFromR.connect(sideSum);
    sideSum.connect(sideHp);
    sideSum.connect(sideLowKeep);
    sideHp.connect(msSideGain);
    midFromL.connect(merge, 0, 0);
    midFromR.connect(merge, 0, 0);
    msSideGain.connect(merge, 0, 0);
    sideLowKeep.connect(merge, 0, 0);
    midFromL.connect(merge, 0, 1);
    midFromR.connect(merge, 0, 1);
    msSideGain.connect(sideToRight);
    sideToRight.connect(merge, 0, 1);
    sideLowKeep.connect(lowToRight);
    lowToRight.connect(merge, 0, 1);
    cursor = merge;
  }

  // Bauer headphone crossfeed: opposite channel -> 0.25ms delay -> 700Hz lowpass -> gentle blend
  {
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    cursor.connect(split);
    split.connect(merge, 0, 0);
    split.connect(merge, 1, 1);
    const mkCross = (fromCh: number, toCh: number): GainNode => {
      const delay = ctx.createDelay(0.01);
      delay.delayTime.value = 0.00025;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      lp.Q.value = 0.707;
      const g = ctx.createGain();
      g.gain.value = (settings.crossfeed / 100) * 0.45;
      split.connect(delay, fromCh);
      delay.connect(lp);
      lp.connect(g);
      g.connect(merge, 0, toCh);
      return g;
    };
    xfCrossL = mkCross(1, 0);
    xfCrossR = mkCross(0, 1);
    cursor = merge;
  }

  // Parallel Acoustic Lab dry/wet split
  cursor.connect(dryGain);
  dryGain.connect(mixBus);

  cursor.connect(convolver);
  convolver.connect(tubeShaper);
  tubeShaper.connect(cabinWarmth);
  cabinWarmth.connect(wetGain);
  wetGain.connect(mixBus);

  // Adjustable tube warmth (wet/dry parallel waveshaper)
  {
    const tubeIn = ctx.createGain();
    mixBus.connect(tubeIn);
    tubeDryGain = ctx.createGain();
    tubeWetGain = ctx.createGain();
    tubeWarmthShaper = ctx.createWaveShaper();
    tubeWarmthShaper.oversample = '2x';
    tubeWarmthShaper.curve = makeBypassCurve();
    const tubeOut = ctx.createGain();
    tubeIn.connect(tubeDryGain);
    tubeDryGain.connect(tubeOut);
    tubeIn.connect(tubeWarmthShaper);
    tubeWarmthShaper.connect(tubeWetGain);
    tubeWetGain.connect(tubeOut);

    loudBass = ctx.createBiquadFilter();
    loudBass.type = 'lowshelf';
    loudBass.frequency.value = 75;
    loudBass.gain.value = 0;
    loudAir = ctx.createBiquadFilter();
    loudAir.type = 'highshelf';
    loudAir.frequency.value = 11000;
    loudAir.gain.value = 0;
    tubeOut.connect(loudBass);
    loudBass.connect(loudAir);
    loudAir.connect(compressor);
  }
  compressor.connect(makeupGain);
  makeupGain.connect(sleepLowpass);
  sleepLowpass.connect(sleepGain);
  sleepGain.connect(analyser);
  analyser.connect(ctx.destination);

  applyNodes();
}

/** Exposes the sleep-stage input so ambience channels fade smoothly with Sunset Sleep too. */
export function getSleepStageInput(): AudioNode | null {
  return sleepLowpass;
}

function resetSleepAudio(): void {
  setSunsetDim(1);
  setSunsetSkyProgress(0);
  if (audioCtx && sleepGain && sleepLowpass) {
    const now = audioCtx.currentTime;
    sleepGain.gain.cancelScheduledValues(now);
    sleepGain.gain.setTargetAtTime(1.0, now, 0.08);
    sleepLowpass.frequency.cancelScheduledValues(now);
    sleepLowpass.frequency.setTargetAtTime(20000, now, 0.08);
  }
}

export function setSleepTimer(mode: SleepMode): void {
  if (sleepInterval !== null) {
    window.clearInterval(sleepInterval);
    sleepInterval = null;
  }
  resetSleepAudio();

  if (mode === 'off') {
    sleepState = { mode: 'off', remainingSec: null, fading: false };
    notifySleep();
    return;
  }

  if (mode === 'track') {
    sleepState = { mode: 'track', remainingSec: null, fading: false };
    notifySleep();
    return;
  }

  const totalSec = Number(mode) * 60;
  sleepState = { mode, remainingSec: totalSec, fading: false };
  notifySleep();

  sleepInterval = window.setInterval(() => {
    const next = (sleepState.remainingSec ?? 1) - 1;
    if (next <= 0) {
      if (sleepInterval !== null) {
        window.clearInterval(sleepInterval);
        sleepInterval = null;
      }
      sleepState = { mode: 'off', remainingSec: null, fading: false };
      for (const cb of sleepCompleteCallbacks) cb();
      window.setTimeout(() => resetSleepAudio(), 280);
      notifySleep();
      return;
    }

    const fading = next <= 60;
    if (fading) {
      const ratio = next / 60; // 1 -> 0
      const dim = 0.32 + 0.68 * ratio;
      setSunsetDim(dim);
      setSunsetSkyProgress(1 - ratio);
      if (audioCtx && sleepGain && sleepLowpass && audioCtx.state === 'running') {
        const now = audioCtx.currentTime;
        const targetGain = Math.max(0.0005, Math.pow(ratio, 1.8));
        const targetFreq = 700 + (20000 - 700) * Math.pow(ratio, 2.1);
        sleepGain.gain.setTargetAtTime(targetGain, now, 0.25);
        sleepLowpass.frequency.setTargetAtTime(targetFreq, now, 0.25);
      }
    }

    sleepState = { ...sleepState, remainingSec: next, fading };
    notifySleep();
  }, 1000);
}

export function triggerTrackEndSleepIfArmed(): boolean {
  if (sleepState.mode !== 'track') return false;
  sleepState = { mode: 'off', remainingSec: null, fading: false };
  resetSleepAudio();
  for (const cb of sleepCompleteCallbacks) cb();
  notifySleep();
  return true;
}

export function registerSleepComplete(cb: () => void): () => void {
  sleepCompleteCallbacks.add(cb);
  return () => sleepCompleteCallbacks.delete(cb);
}

export function getSleepState(): SleepState {
  return sleepState;
}

export function useSleepState(): SleepState {
  const [snap, setSnap] = useState<SleepState>(() => sleepState);
  useEffect(() => {
    const sync = () => setSnap({ ...sleepState });
    sleepListeners.add(sync);
    return () => {
      sleepListeners.delete(sync);
    };
  }, []);
  return snap;
}

/** Smooth click-free micro-fade or crossfade ramp on the DSP gain stage. */
export function rampMicroGain(target: number, durationSec = 0.03): void {
  if (!audioCtx || !microFadeGain || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  const safeTarget = Math.max(0.0001, Math.min(1.0, target));
  const dur = Math.max(0.005, durationSec);
  microFadeGain.gain.cancelScheduledValues(now);
  microFadeGain.gain.setValueAtTime(Math.max(0.0001, microFadeGain.gain.value), now);
  microFadeGain.gain.linearRampToValueAtTime(safeTarget, now + dur);
}

export function setMicroGainImmediate(value: number): void {
  if (!audioCtx || !microFadeGain || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  microFadeGain.gain.cancelScheduledValues(now);
  microFadeGain.gain.setValueAtTime(Math.max(0.0001, Math.min(1.0, value)), now);
}

export function getDspSettings(): DspSettings {
  return settings;
}

export function updateDspSettings(patch: Partial<DspSettings>): void {
  settings = {
    ...settings,
    ...patch,
    gains: patch.gains ? patch.gains.map(clampGain) : settings.gains,
    reverbWet: typeof patch.reverbWet === 'number' ? clampWet(patch.reverbWet) : settings.reverbWet,
    stereoWidth: patch.stereoWidth !== undefined ? clampRange(patch.stereoWidth, 0.5, 1.8, settings.stereoWidth) : settings.stereoWidth,
    crossfeed: patch.crossfeed !== undefined ? clampRange(patch.crossfeed, 0, 100, settings.crossfeed) : settings.crossfeed,
    tubeDrive: patch.tubeDrive !== undefined ? clampRange(patch.tubeDrive, 0, 100, settings.tubeDrive) : settings.tubeDrive,
  };
  persistAndNotify();
}

export function applyEqPreset(presetId: Exclude<EqPresetId, 'custom'>): void {
  const found = EQ_PRESETS.find((p) => p.id === presetId);
  if (!found) return;
  settings = {
    ...settings,
    eqEnabled: true,
    preset: presetId,
    gains: [...found.gains],
  };
  persistAndNotify();
}

export function setEqBand(index: number, db: number): void {
  if (index < 0 || index >= EQ_BANDS.length) return;
  const next = [...settings.gains];
  next[index] = clampGain(db);
  settings = {
    ...settings,
    eqEnabled: true,
    preset: 'custom',
    gains: next,
  };
  persistAndNotify();
}

export function resetEq(): void {
  settings = {
    ...settings,
    eqEnabled: true,
    preset: 'flat',
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    reverbMode: 'off',
    reverbWet: 0.24,
  };
  persistAndNotify();
}

export function subscribeDsp(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDspSettings(): DspSettings {
  const [snap, setSnap] = useState<DspSettings>(() => settings);
  useEffect(() => subscribeDsp(() => setSnap({ ...settings, gains: [...settings.gains] })), []);
  return snap;
}
