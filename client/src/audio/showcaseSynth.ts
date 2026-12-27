/** 余晖试音厅：45 秒程序化 Web Audio 暮光 Rhodes + 氛围低音 + 暮色铃音实景样曲，直连 Afterglow DSP 与 AnalyserNode。 */

import type { LyricLine } from '../../../shared/types';
import { ensureLiveAudioGraph } from './energy';

export const SHOWCASE_DURATION_SEC = 45;

export type ShowcaseMoodId = 'horizon' | 'darkroom' | 'stardust';

export const SHOWCASE_TRACKS: Record<ShowcaseMoodId, {
  key: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  source: string;
  sourceName: string;
  sourceTrackId: string;
}> = {
  horizon: {
    key: 'afterglow-showcase-horizon',
    title: '落日海平线 · 轻快钢琴',
    artist: 'Afterglow 试音厅',
    album: '琥珀晚霞 · 暖色唱片',
    durationMs: SHOWCASE_DURATION_SEC * 1000,
    source: 'showcase',
    sourceName: '内置示例',
    sourceTrackId: 'horizon-live-v1',
  },
  darkroom: {
    key: 'afterglow-showcase-glacier',
    title: '极夜冰川 · 氛围低音',
    artist: 'Afterglow 试音厅',
    album: '冰川极光 · 冷色唱片',
    durationMs: SHOWCASE_DURATION_SEC * 1000,
    source: 'showcase',
    sourceName: '内置示例',
    sourceTrackId: 'darkroom-glacier-v1',
  },
  stardust: {
    key: 'afterglow-showcase-emerald',
    title: '翠雾星尘 · 夜间节奏',
    artist: 'Afterglow 试音厅',
    album: '松林极光 · 青翠唱片',
    durationMs: SHOWCASE_DURATION_SEC * 1000,
    source: 'showcase',
    sourceName: '内置示例',
    sourceTrackId: 'stardust-emerald-v1',
  },
};

export const SHOWCASE_TRACK = SHOWCASE_TRACKS.horizon;

export const SHOWCASE_LYRICS: LyricLine[] = [
  { time: 0.2, text: '暮色缓缓落向海平线', romanization: 'mu se huan huan luo xiang hai ping xian', translation: 'Dusk settles softly along the quiet horizon' },
  { time: 5.0, text: '黑胶在暗房里转出微温的光', romanization: 'hei jiao zai an fang li zhuan chu wei wen de guang', translation: 'Vinyl spins a warm amber glow in the darkroom' },
  { time: 8.0, text: '琥珀光落进海面，像替今晚按下慢放键', romanization: 'hu po guang luo jin hai mian, xiang ti jin wan an xia man fang jian', translation: 'Amber light meets the tide, slowing tonight to a whisper' },
  { time: 13.5, text: '和弦像晚风一样穿过玻璃窗', romanization: 'he xian xiang wan feng yi yang chuan guo bo li chuang', translation: 'Warm Rhodes chords drift gently past the windowpane' },
  { time: 19.0, text: '水波随低频呼吸，星尘在唱片边缘游走', romanization: 'shui bo sui di pin hu xi, xing chen zai chang pian bian yuan you zou', translation: 'Waves breathe with the bass while stardust orbits the platter' },
  { time: 24.5, text: '此刻无需喧哗，只留声音与余晖', romanization: 'ci ke wu xu xuan hua, zhi liu sheng yin yu yu hui', translation: 'No noise tonight — only music and afterglow' },
  { time: 30.0, text: '把一句悄悄话封进水波上的琥珀刻度', romanization: 'ba yi ju qiao qiao hua feng jin shui bo shang de hu po ke du', translation: 'Seal a quiet note onto the amber star-point of the wave' },
  { time: 35.5, text: '下一次重逢这首歌，它会替你轻轻回响', romanization: 'xia yi ci chong feng zhe shou ge, ta hui ti ni qing qing hui xiang', translation: 'Next time this song plays, your memory will softly echo back' },
  { time: 40.5, text: '欢迎来到只属于你的 Afterglow 私人声场', romanization: 'huan ying lai dao zhi shu yu ni de Afterglow si ren sheng chang', translation: 'Welcome to Afterglow — your private twilight soundstage' },
];

export const SHOWCASE_CAPSULE = {
  id: 'showcase-echo-01',
  trackKey: SHOWCASE_TRACK.key,
  title: SHOWCASE_TRACK.title,
  artist: SHOWCASE_TRACK.artist,
  lyric: '琥珀光落进海面，像替今晚按下慢放键',
  note: '写给此刻的自己：愿每个深夜都有余晖陪你慢下来',
  time: 8.0,
  createdAt: Date.now(),
};

// Fmaj7 -> Em7 -> Dm9 -> Cmaj9 (MIDI note numbers)
const CHORDS: readonly (readonly number[])[] = [
  [53, 60, 64, 69, 72], // Fmaj7
  [52, 59, 62, 67, 71], // Em7
  [50, 57, 60, 64, 69], // Dm9
  [48, 55, 59, 62, 67], // Cmaj9
];

const BELL_PENTATONIC = [72, 74, 76, 79, 81, 84, 86];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

class ShowcaseEngine {
  private ctx: AudioContext | null = null;
  private outGain: GainNode | null = null;
  private playing = false;
  private startCtxTime = 0;
  private offsetSec = 0;
  private volume = 0.9;
  private playbackRate = 1;
  private schedulerTimer: number | null = null;
  private tickTimer: number | null = null;
  private nextBarIndex = 0;
  private onTimeCb: ((sec: number) => void) | null = null;
  private onEndCb: (() => void) | null = null;
  private activeNodes: Set<AudioScheduledSourceNode> = new Set();

  setCallbacks(onTime: (sec: number) => void, onEnd: () => void): void {
    this.onTimeCb = onTime;
    this.onEndCb = onEnd;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.outGain) {
      this.outGain.gain.setTargetAtTime(this.volume * 0.65, this.ctx.currentTime, 0.03);
    }
  }

  setPlaybackRate(rate: number): void {
    const next = Math.max(0.5, Math.min(1.5, Number.isFinite(rate) ? rate : 1));
    if (this.playing && this.ctx) {
      this.offsetSec = this.getCurrentTime();
      this.startCtxTime = this.ctx.currentTime;
    }
    this.playbackRate = next;
  }

  getCurrentTime(): number {
    if (!this.playing || !this.ctx) return this.offsetSec;
    return Math.min(
      SHOWCASE_DURATION_SEC,
      this.offsetSec + (this.ctx.currentTime - this.startCtxTime) * this.playbackRate,
    );
  }

  isPlaying(): boolean {
    return this.playing;
  }

  async start(fromSec = 0): Promise<boolean> {
    const graph = await ensureLiveAudioGraph();
    if (!graph) return false;
    this.stopScheduledNodes();

    this.ctx = graph.ctx;
    if (!this.outGain) {
      this.outGain = this.ctx.createGain();
      this.outGain.connect(graph.dspInput);
    }
    const now = this.ctx.currentTime;
    this.outGain.gain.cancelScheduledValues(now);
    this.outGain.gain.setValueAtTime(0.0001, now);
    this.outGain.gain.linearRampToValueAtTime(this.volume * 0.65, now + 0.12);

    this.offsetSec = Math.max(0, Math.min(SHOWCASE_DURATION_SEC - 0.1, fromSec));
    this.startCtxTime = now;
    this.playing = true;
    this.nextBarIndex = Math.floor(this.offsetSec / 3.75);

    this.scheduleAhead();
    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), 350);
    this.tickTimer = window.setInterval(() => {
      if (!this.playing) return;
      const t = this.getCurrentTime();
      this.onTimeCb?.(t);
      if (t >= SHOWCASE_DURATION_SEC - 0.05) {
        this.pause();
        this.offsetSec = 0;
        this.onEndCb?.();
      }
    }, 90);
    return true;
  }

  pause(): void {
    if (!this.playing) return;
    this.offsetSec = this.getCurrentTime();
    this.playing = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.ctx && this.outGain) {
      const now = this.ctx.currentTime;
      this.outGain.gain.cancelScheduledValues(now);
      this.outGain.gain.setTargetAtTime(0.0001, now, 0.03);
    }
    window.setTimeout(() => {
      if (!this.playing) this.stopScheduledNodes();
    }, 120);
  }

  seek(sec: number): void {
    const clamped = Math.max(0, Math.min(SHOWCASE_DURATION_SEC, sec));
    if (this.playing) {
      void this.start(clamped);
    } else {
      this.offsetSec = clamped;
      this.onTimeCb?.(clamped);
    }
  }

  stop(): void {
    this.pause();
    this.offsetSec = 0;
  }

  private stopScheduledNodes(): void {
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes.clear();
  }

  private scheduleAhead(): void {
    if (!this.playing || !this.ctx || !this.outGain) return;
    const barDur = 3.75; // 12 bars = 45.0s
    const currentSongSec = this.getCurrentTime();

    while (this.nextBarIndex < 12) {
      const barSongSec = this.nextBarIndex * barDur;
      if (barSongSec > currentSongSec + 2.2) break;
      const playAt = this.startCtxTime + Math.max(0, barSongSec - this.offsetSec);
      const chord = CHORDS[this.nextBarIndex % CHORDS.length];
      this.scheduleBar(this.ctx, this.outGain, playAt, barDur, chord, this.nextBarIndex);
      this.nextBarIndex += 1;
    }
  }

  private scheduleBar(
    ctx: AudioContext,
    dest: AudioNode,
    at: number,
    dur: number,
    chord: readonly number[],
    barIdx: number,
  ): void {
    // 1. Warm sub-bass pad
    const bassOsc = ctx.createOscillator();
    const bassFilter = ctx.createBiquadFilter();
    const bassGain = ctx.createGain();
    bassOsc.type = 'triangle';
    bassOsc.frequency.setValueAtTime(midiToHz(chord[0] - 12), at);
    bassFilter.type = 'lowpass';
    bassFilter.frequency.setValueAtTime(240, at);
    bassGain.gain.setValueAtTime(0.0001, at);
    bassGain.gain.linearRampToValueAtTime(0.24, at + 0.35);
    bassGain.gain.exponentialRampToValueAtTime(0.14, at + dur * 0.72);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.15);
    bassOsc.connect(bassFilter);
    bassFilter.connect(bassGain);
    bassGain.connect(dest);
    this.trackNode(bassOsc, at, at + dur + 0.2);

    // 2. Rhodes electric piano chord (gently arpeggiated with stereo detune)
    chord.slice(1).forEach((midi, idx) => {
      const noteAt = at + idx * 0.055;
      const freq = midiToHz(midi);
      for (const detune of [-5, 5]) {
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const overtoneGain = ctx.createGain();
        const env = ctx.createGain();
        const lp = ctx.createBiquadFilter();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, noteAt);
        osc.detune.setValueAtTime(detune, noteAt);

        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 2, noteAt);
        overtoneGain.gain.setValueAtTime(0.18, noteAt);
        overtoneGain.gain.exponentialRampToValueAtTime(0.015, noteAt + 0.65);

        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2400, noteAt);
        lp.frequency.exponentialRampToValueAtTime(920, noteAt + dur * 0.85);

        env.gain.setValueAtTime(0.0001, noteAt);
        env.gain.linearRampToValueAtTime(0.075, noteAt + 0.035);
        env.gain.exponentialRampToValueAtTime(0.032, noteAt + 1.1);
        env.gain.exponentialRampToValueAtTime(0.0001, noteAt + dur - 0.05);

        osc.connect(lp);
        overtone.connect(overtoneGain);
        overtoneGain.connect(lp);
        lp.connect(env);
        env.connect(dest);

        this.trackNode(osc, noteAt, noteAt + dur);
        this.trackNode(overtone, noteAt, noteAt + dur);
      }
    });

    // 3. Delicate twilight pentatonic bell melody
    const melodySlots = [0.55, 1.5, 2.45, 3.1];
    melodySlots.forEach((slot, sIdx) => {
      if ((barIdx + sIdx) % 3 === 1 && sIdx === 2) return; // breathe space
      const noteAt = at + slot;
      const midi = BELL_PENTATONIC[(barIdx * 2 + sIdx * 3) % BELL_PENTATONIC.length];
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(midiToHz(midi), noteAt);
      env.gain.setValueAtTime(0.0001, noteAt);
      env.gain.linearRampToValueAtTime(0.052, noteAt + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, noteAt + 1.35);
      osc.connect(env);
      env.connect(dest);
      this.trackNode(osc, noteAt, noteAt + 1.4);
    });
  }

  private trackNode(node: AudioScheduledSourceNode, start: number, stop: number): void {
    this.activeNodes.add(node);
    node.onended = () => {
      this.activeNodes.delete(node);
    };
    node.start(start);
    node.stop(stop);
  }
}

export const showcaseEngine = new ShowcaseEngine();
