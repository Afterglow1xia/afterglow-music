import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativePlayback {
  play(options: { url: string; title: string; artist: string; album: string; cover?: string; durationMs: number }): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(options: { seconds: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  openBatterySettings(): Promise<void>;
  addListener(event: 'time', listener: (event: { seconds: number; duration: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'ended', listener: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'paused', listener: (event: { resume: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'skip', listener: (event: { direction: 'next' | 'prev' }) => void): Promise<PluginListenerHandle>;
}

export const nativePlayback = registerPlugin<NativePlayback>('FeimaoPlayback');

export function isNativePlaybackPlatform(): boolean {
  const platform = Capacitor.getPlatform();
  return platform === 'android' || platform === 'ios';
}

export function usesNativePlayback(url: string): boolean {
  const platform = Capacitor.getPlatform();
  if (!url) return false;
  if (platform === 'android') return true;
  if (platform === 'ios') {
    return /^https?:\/\//i.test(url);
  }
  return false;
}

export function openBatterySettings(): Promise<void> {
  return nativePlayback.openBatterySettings();
}
