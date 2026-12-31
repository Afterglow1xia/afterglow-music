/** 手机导入：把同名 .lrc 和音频配对，并汇总导入结果。纯逻辑，方便单测。 */

export interface NamedFile {
  name: string;
}

export const AUDIO_EXT = /\.(mp3|flac|m4a|aac|ogg|oga|opus|wav)$/i;
export const LRC_EXT = /\.lrc$/i;

export function fileStem(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/\.(tr|roma)$/i, '').trim().toLocaleLowerCase();
}

export function isAudioName(name: string): boolean {
  return AUDIO_EXT.test(name);
}

export function isLyricName(name: string): boolean {
  return LRC_EXT.test(name);
}

export interface PairPlan<T extends NamedFile> {
  audio: T[];
  /** 与 audio 同下标：同批次里同名的歌词文件 */
  lyricFor: (T | undefined)[];
  lyrics: T[];
  skipped: T[];
}

/** 按文件名（不含扩展名，忽略大小写）把歌词配给音频。 */
export function pairLyrics<T extends NamedFile>(files: T[]): PairPlan<T> {
  const audio = files.filter((file) => isAudioName(file.name));
  const lyrics = files.filter((file) => !isAudioName(file.name) && isLyricName(file.name));
  const skipped = files.filter((file) => !isAudioName(file.name) && !isLyricName(file.name));
  const byStem = new Map<string, T>();
  for (const lyric of lyrics) {
    const stem = fileStem(lyric.name);
    // 同名时优先普通 .lrc，其次 .tr/.roma
    if (!byStem.has(stem) || /\.lrc$/i.test(lyric.name) && !/\.(tr|roma)\.lrc$/i.test(lyric.name)) byStem.set(stem, lyric);
  }
  return { audio, lyricFor: audio.map((file) => byStem.get(fileStem(file.name))), lyrics, skipped };
}

/** 没配上本批次音频的歌词，可以补给曲库里已有的同名歌曲。 */
export function unmatchedLyrics<T extends NamedFile>(plan: PairPlan<T>): T[] {
  const used = new Set(plan.lyricFor.filter(Boolean));
  return plan.lyrics.filter((lyric) => !used.has(lyric));
}

export interface ImportCounts {
  audioOk: number;
  lyricsMatched: number;
  skipped: number;
  failed: number;
}

export function importSummary(counts: ImportCounts): string {
  return '音频成功 ' + counts.audioOk + '、歌词匹配 ' + counts.lyricsMatched + '、跳过 ' + counts.skipped + '、失败 ' + counts.failed;
}

export interface SearchResultState<T, P> {
  /** 当前列表对应的已提交关键词；空串表示还没搜过 */
  submitted: string;
  tracks: T[];
  playlists: P[];
  message: string;
  loading: boolean;
  noResult: boolean;
}

/** 开始一次新搜索：立刻清掉上一次的歌曲、歌单和提示，只显示「正在搜索」。 */
export function beginSearch<T, P>(query: string): SearchResultState<T, P> {
  return { submitted: query.trim(), tracks: [], playlists: [], message: '正在搜索“' + query.trim() + '”…', loading: true, noResult: false };
}

export function matchesText(haystack: string, query: string): boolean {
  return haystack.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
