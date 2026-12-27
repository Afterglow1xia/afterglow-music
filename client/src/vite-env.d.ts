/// <reference types="vite/client" />

interface FeimaoDesktop {
  pickFolder: () => Promise<string | null>;
  setFullscreen?: (on: boolean) => Promise<boolean>;
  onFullscreen?: (cb: (full: boolean) => void) => () => void;
  onClosePrompt?: (cb: () => void) => () => void;
  chooseClose?: (action: 'tray' | 'quit', remember: boolean) => Promise<void>;
  getCloseBehavior?: () => Promise<'tray' | 'quit' | null>;
  setCloseBehavior?: (mode: 'tray' | 'quit') => Promise<void>;
  openExternal?: (url: string) => Promise<void>;
  showItem?: (file: string) => Promise<void>;
  setNowPlaying?: (state: { title: string; artist: string; playing: boolean; cover?: string; duration?: number; currentTime?: number; lyric?: string; liked?: boolean; volume?: number; accentHex?: string; accentRgb?: string; secondaryHex?: string; secondaryRgb?: string } | null) => void;
  onPlaybackCommand?: (cb: (command: 'toggle' | 'next' | 'prev' | { type: 'toggle' | 'next' | 'prev' | 'seek' | 'volume' | 'like' | 'openMain'; time?: number; volume?: number }) => void) => () => void;
  getIsland?: () => Promise<boolean>;
  setIsland?: (on: boolean) => Promise<boolean>;
}

interface Window {
  feimaoDesktop?: FeimaoDesktop;
}
