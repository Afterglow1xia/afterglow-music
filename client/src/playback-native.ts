import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativePlayableUrl, shouldUseNativePlayback } from './playback-logic';

export interface NativePlayOptions {
  url: string;
  title: string;
  artist: string;
  album: string;
  cover?: string;
  durationMs: number;
  playToken: string;
}

export interface NativeSaveAudioOptions {
  trackId: string;
  fileName: string;
  base64: string;
  append?: boolean;
}

export interface NativeSaveAudioResult {
  uri: string;
  nativePath: string;
  size: number;
}

export interface NativeCheckAudioResult {
  exists: boolean;
  size: number;
}

export interface NativePlayback {
  play(options: NativePlayOptions): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  resume(): Promise<void>;
  seek(options: { seconds: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  openBatterySettings(): Promise<void>;
  saveLocalAudio(options: NativeSaveAudioOptions): Promise<NativeSaveAudioResult>;
  checkLocalAudio(options: { uri: string }): Promise<NativeCheckAudioResult>;
  deleteLocalAudio(options: { uri: string }): Promise<void>;
  addListener(event: 'playing', listener: (event: { playToken?: string; seconds: number; duration: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'time', listener: (event: { playToken?: string; seconds: number; duration: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'ended', listener: (event: { playToken?: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'paused', listener: (event: { playToken?: string; resume: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'error', listener: (event: { playToken?: string; code?: string; message: string; detail?: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'skip', listener: (event: { direction: 'next' | 'prev' }) => void): Promise<PluginListenerHandle>;
}

export const nativePlayback = registerPlugin<NativePlayback>('FeimaoPlayback');

export function isNativePlaybackPlatform(): boolean {
  const platform = Capacitor.getPlatform();
  return platform === 'android' || platform === 'ios';
}

export { isNativePlayableUrl };

export function usesNativePlayback(url: string): boolean {
  return shouldUseNativePlayback(Capacitor.getPlatform(), url);
}

export function openBatterySettings(): Promise<void> {
  return nativePlayback.openBatterySettings();
}
