/** 共享 Web Audio 音频总线：支持双轨 <audio>（deckA / deckB 真叠化交叉淡入淡出）与内置合成器/氛围音景共用一套 DSP（10段EQ + 声场实验室 + 响度均衡 + 日落定时）与 AnalyserNode。 */

import { useEffect, useState } from 'react';
import { attachDspChain, rampMicroGain, setMicroGainImmediate } from './dspEngine';

export interface AudioEnergy {
  bass: number;
  mid: number;
  treble: number;
  level: number;
  live: boolean;
}

export interface DspConnectionStatus {
  hooked: boolean;
  externalBypassed: boolean;
}

const idle: AudioEnergy = { bass: 0.18, mid: 0.16, treble: 0.12, level: 0.16, live: false };

let audioEl: HTMLAudioElement | null = null;
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let dspInput: GainNode | null = null;
// Cache MediaElementAudioSourceNode per <audio> element so dual-deck switching never double-creates a source node.
const sourceNodes = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();
const hookedElements = new Set<HTMLAudioElement>();
let bins: Uint8Array<ArrayBuffer> | null = null;
let graphReady = false;
let externalBypassed = false;
let failed = false;
let unlocking = false;
let last: AudioEnergy = idle;
let smooth: AudioEnergy = idle;
let cachedAt = 0;

const statusListeners = new Set<() => void>();

function notifyStatus(): void {
  for (const fn of statusListeners) fn();
}

function sameOrigin(url: string): boolean {
  if (!url) return false;
  try {
    return new URL(url, location.origin).origin === location.origin;
  } catch {
    return false;
  }
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function damp(next: AudioEnergy): AudioEnergy {
  const amount = reducedMotion() ? 1 : 0.12;
  smooth = {
    bass: lerp(smooth.bass, next.bass, amount),
    mid: lerp(smooth.mid, next.mid, amount),
    treble: lerp(smooth.treble, next.treble, amount),
    level: lerp(smooth.level, next.level, amount),
    live: next.live,
  };
  return smooth;
}

export function bindAudioElement(audio: HTMLAudioElement | null): void {
  audioEl = audio;
}

export function isDspHooked(): boolean {
  return graphReady && !failed && Boolean(ctx && ctx.state === 'running');
}

export function getDspConnectionStatus(): DspConnectionStatus {
  return { hooked: isDspHooked(), externalBypassed };
}

export function useDspConnectionStatus(): DspConnectionStatus {
  const [snap, setSnap] = useState<DspConnectionStatus>(() => getDspConnectionStatus());
  useEffect(() => {
    const sync = () => setSnap(getDspConnectionStatus());
    statusListeners.add(sync);
    return () => {
      statusListeners.delete(sync);
    };
  }, []);
  return snap;
}

export function microFadeIn(durationSec = 0.03): void {
  if (!isDspHooked()) return;
  setMicroGainImmediate(0.001);
  rampMicroGain(1.0, durationSec);
}

export function microFadeOut(durationSec = 0.028): void {
  if (!isDspHooked()) return;
  rampMicroGain(0.001, durationSec);
}

export function restoreMicroGain(durationSec = 0.03): void {
  if (!isDspHooked()) return;
  rampMicroGain(1.0, durationSec);
}

function ensureCoreGraph(): boolean {
  if (failed) return false;
  const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return false;
  if (!ctx) ctx = new Ctor();
  if (!graphReady) {
    dspInput = ctx.createGain();
    dspInput.gain.setValueAtTime(1.0, ctx.currentTime);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;
    attachDspChain(ctx, dspInput, analyser);
    bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    graphReady = true;
  }
  return true;
}

/**
 * Ensures the shared AudioContext + DSP chain + AnalyserNode are created and resumed.
 * Used by procedural engines (Showcase Synth, Ambience Mixer) even before any <audio> loads.
 */
export async function ensureLiveAudioGraph(): Promise<{ ctx: AudioContext; dspInput: GainNode; analyser: AnalyserNode } | null> {
  try {
    if (!ensureCoreGraph() || !ctx || !dspInput || !analyser) return null;
    if (ctx.state !== 'running') {
      await ctx.resume();
    }
    notifyStatus();
    return { ctx, dspInput, analyser };
  } catch {
    return null;
  }
}

function hookAudioElementIfReady(target: HTMLAudioElement): void {
  if (failed || !ctx || !dspInput || ctx.state !== 'running') return;
  if (sourceNodes.has(target)) {
    if (externalBypassed) {
      externalBypassed = false;
      notifyStatus();
    }
    return;
  }
  const node = ctx.createMediaElementSource(target);
  node.connect(dspInput);
  sourceNodes.set(target, node);
  hookedElements.add(target);
  externalBypassed = false;
  notifyStatus();
}

export function unlockAudioGraph(target?: HTMLAudioElement | null): void {
  const el = target ?? audioEl;
  if (failed || !el) return;
  const src = el.currentSrc || el.src;
  if (!src) return;
  if (!sameOrigin(src)) {
    if (!externalBypassed) {
      externalBypassed = true;
      notifyStatus();
    }
    return;
  }
  if (externalBypassed) {
    externalBypassed = false;
    notifyStatus();
  }
  try {
    if (!ensureCoreGraph() || !ctx) return;
    if (ctx.state !== 'running') {
      if (!unlocking) {
        unlocking = true;
        void ctx.resume().then(() => {
          unlocking = false;
          unlockAudioGraph(el);
        }).catch(() => {
          unlocking = false;
        });
      }
      return;
    }
    hookAudioElementIfReady(el);
  } catch {
    failed = true;
    analyser = null;
    if (ctx) {
      for (const hooked of hookedElements) {
        const node = sourceNodes.get(hooked);
        if (node) {
          try {
            node.connect(ctx.destination);
          } catch {
            // keep existing connection
          }
        }
      }
    }
    notifyStatus();
  }
}

export function clearExternalBypassNotice(): void {
  if (externalBypassed) {
    externalBypassed = false;
    notifyStatus();
  }
}

function fallbackEnergy(playing: boolean): AudioEnergy {
  if (!playing || reducedMotion()) return idle;
  const t = performance.now() / 1000;
  const bass = 0.34 + Math.sin(t * 1.85) * 0.16 + Math.sin(t * 0.62) * 0.08;
  const mid = 0.28 + Math.sin(t * 2.35 + 0.8) * 0.12;
  const treble = 0.2 + Math.sin(t * 2.9 + 1.4) * 0.08;
  const level = (bass + mid + treble) / 3;
  return { bass, mid, treble, level, live: false };
}

function average(data: Uint8Array, from: number, to: number): number {
  let sum = 0;
  let count = 0;
  for (let i = from; i < to && i < data.length; i += 1) {
    sum += data[i];
    count += 1;
  }
  return count ? sum / (count * 255) : 0;
}

export function readAudioEnergy(playing: boolean): AudioEnergy {
  const now = performance.now();
  if (now - cachedAt < 14) return last;
  cachedAt = now;
  if (!playing && !hasLiveAudioSignal()) {
    last = damp(idle);
    return last;
  }
  if (analyser && bins && ctx?.state === 'running') {
    analyser.getByteFrequencyData(bins);
    const bass = average(bins, 1, 7);
    const mid = average(bins, 7, 26);
    const treble = average(bins, 26, 60);
    const level = Math.min(1, bass * 0.45 + mid * 0.38 + treble * 0.27);
    if (level > 0.01) {
      last = damp({ bass, mid, treble, level, live: true });
      return last;
    }
  }
  last = damp(fallbackEnergy(playing));
  return last;
}

function hasLiveAudioSignal(): boolean {
  if (!analyser || !bins || ctx?.state !== 'running') return false;
  analyser.getByteFrequencyData(bins);
  return average(bins, 1, 40) > 0.012;
}

/** 填充 64 段归一化频谱（0..255），供纯享律动光环 / 星尘 / 光幕使用；无实音频谱时平滑降级为有机律动曲线。 */
export function readFrequencyBins(out: Uint8Array, playing: boolean): boolean {
  if (analyser && bins && ctx?.state === 'running') {
    analyser.getByteFrequencyData(bins);
    let energy = 0;
    const len = Math.min(out.length, bins.length);
    for (let i = 0; i < len; i += 1) {
      out[i] = bins[i];
      energy += bins[i];
    }
    if (energy > len * 1.5) return true;
  }
  if (!playing || reducedMotion()) {
    out.fill(0);
    return false;
  }
  const t = performance.now() / 1000;
  for (let i = 0; i < out.length; i += 1) {
    const norm = i / out.length;
    const wave =
      Math.sin(t * 2.1 + i * 0.26) * 0.32 +
      Math.sin(t * 3.7 - i * 0.14) * 0.22 +
      Math.cos(t * 1.3 + i * 0.41) * 0.16 +
      0.42;
    const rolloff = 1 - norm * 0.58;
    out[i] = Math.max(8, Math.min(245, Math.round(wave * rolloff * 185)));
  }
  return false;
}

export function publishEnergyVars(energy: AudioEnergy): void {
  const root = document.documentElement.style;
  root.setProperty('--energy-bass', energy.bass.toFixed(3));
  root.setProperty('--energy-mid', energy.mid.toFixed(3));
  root.setProperty('--energy-treble', energy.treble.toFixed(3));
  root.setProperty('--energy-level', energy.level.toFixed(3));
}
