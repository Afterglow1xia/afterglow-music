/** 本地音乐。桌面版扫描文件夹；手机和手机宽度的浏览器用系统文件选择器选音频和同名 .lrc。 */

import { useEffect, useRef, useState } from 'react';
import { localTracks, scanLocalFolder } from '../api';
import { saveParsedCover } from '../covers/resolve';
import { isPhoneApp, persistPhoneTrackAudio, phoneTrackMemoryUrl, relinkPhoneTrack } from '../standalone/dispatch';
import { computeStableTrackIdFromBytes, needsLocalTrackRelink } from '../playback-logic';
import { metadataWithFallback, readAudioTags } from '../standalone/audio-tags';
import { fileStem, importSummary, pairLyrics, unmatchedLyrics, type ImportCounts } from '../standalone/import-logic';
import { readDurationWithElement, readLyricFile, savePhoneLyrics } from '../standalone/phone-lyrics';
import { usePlayer } from '../player';
import { CoverImage } from './CoverImage';
import { CategoryBar, CategoryTag, useCategoryFilter } from './CategoryBar';

interface LocalTrack {
  id: string;
  origin?: 'server' | 'phone';
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  url?: string;
  nativeUri?: string;
  hasIdbBlob?: boolean;
  missing?: boolean;
  playable?: boolean;
}

type ImportState = 'idle' | 'scanning' | 'done' | 'none' | 'failed';

const LOCAL_KEY = 'feimao.local.tracks';
const PHONE_IDLE = '从手机选择音频文件。支持 mp3、flac、m4a、ogg、wav，可以一起选同名的 .lrc 歌词。';
const DESKTOP_IDLE = '选择一个文件夹。支持 mp3、flac、m4a、ogg、wav。会读取文件里的封面，或同目录的 cover.jpg、folder.jpg，并认旁边的同名 .lrc 歌词。';

/** 按文件头判断是不是常见音频，避免把改了扩展名的坏文件当成导入成功。 */
function looksLikeAudio(bytes: Uint8Array): boolean {
  const at = (offset: number, text: string) => text.split('').every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
  if (at(0, 'ID3') || at(0, 'fLaC') || at(0, 'OggS') || at(0, 'RIFF')) return true;
  if (at(4, 'ftyp')) return true;
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true; // MP3 / AAC 帧同步
  return false;
}

function isNarrow(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 979px)').matches;
}

/** 手机 App，或手机宽度下的网页：用文件选择器，不用文件夹路径。 */
function usesFilePicker(): boolean {
  return !window.feimaoDesktop && (isPhoneApp() || isNarrow());
}

function storedPhoneTracks(): LocalTrack[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]') as LocalTrack[];
  } catch {
    return [];
  }
}

function patchPhoneTrack(id: string, meta: { title: string; artist: string; album: string; durationMs: number }): void {
  const all = storedPhoneTracks() as (LocalTrack & Record<string, unknown>)[];
  localStorage.setItem(LOCAL_KEY, JSON.stringify(all.map((track) => (track.id === id ? { ...track, ...meta } : track))));
}

export function LocalMusic({ onClose }: { onClose: () => void }) {
  const picker = usesFilePicker();
  const [folder, setFolder] = useState('');
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [message, setMessage] = useState(picker ? PHONE_IDLE : DESKTOP_IDLE);
  const [state, setState] = useState<ImportState>('idle');
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [justImported, setJustImported] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const player = usePlayer();
  const filter = useCategoryFilter(tracks);
  const shown = filter.entries;
  const queueOf = (item: LocalTrack) => ({
    key: item.id,
    title: item.title,
    artist: item.artist,
    album: item.album,
    durationMs: item.durationMs,
    source: 'local',
    sourceName: '本地',
    sourceTrackId: item.id,
  });

  async function refresh() {
    if (picker && !isPhoneApp()) {
      // 手机宽度的网页没有手机内置曲库，文件选择导入的歌存在本机记录里。
      const server = await localTracks().then((body) => body.tracks ?? []).catch(() => [] as LocalTrack[]);
      const ids = new Set(server.map((track) => track.id));
      const phone: LocalTrack[] = storedPhoneTracks()
        .filter((track) => !ids.has(track.id))
        .map((track) => ({ ...track, origin: 'phone' }));
      const hosted: LocalTrack[] = server.map((track) => ({ ...track, origin: 'server' }));
      setTracks([...phone, ...hosted]);
      return;
    }
    const body = await localTracks();
    const origin = isPhoneApp() ? 'phone' : 'server';
    setTracks((body.tracks ?? []).map((track) => ({ ...track, origin })));
  }

  useEffect(() => {
    void refresh().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function scan(target: string) {
    if (!target.trim()) {
      setMessage('请先选择或填写文件夹。');
      return;
    }
    setBusy(true);
    setState('scanning');
    setMessage('正在扫描…');
    try {
      const body = await scanLocalFolder(target.trim());
      const added = body.added ?? 0;
      await refresh();
      if (added === 0) {
        setState('none');
        setMessage('未找到歌曲。这个文件夹里没有支持的音频文件（mp3、flac、m4a、ogg、wav）。');
      } else {
        setState('done');
        setMessage('扫描完成，收录 ' + added + ' 首。可以回到搜索里搜歌名。');
      }
    } catch (error) {
      setState('failed');
      setMessage('扫描失败：' + (error instanceof Error ? error.message : '无法连接服务') + '。');
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    if (window.feimaoDesktop) {
      const picked = await window.feimaoDesktop.pickFolder();
      if (!picked) return;
      setFolder(picked);
      await scan(picked);
      return;
    }
    await scan(folder);
  }

  async function importFiles(files: File[]) {
    if (files.length === 0) return; // 取消选择不算失败
    setBusy(true);
    setState('scanning');
    setMessage('正在读取 ' + files.length + ' 个文件…');
    setFailures([]);
    const counts: ImportCounts = { audioOk: 0, lyricsMatched: 0, skipped: 0, failed: 0 };
    const problems: string[] = [];
    const importedIds: string[] = [];
    const plan = pairLyrics(files);
    counts.skipped += plan.skipped.length;
    for (const file of plan.skipped) problems.push(file.name + '：不是音频或歌词文件，已跳过');
    for (let index = 0; index < plan.audio.length; index += 1) {
      const file = plan.audio[index];
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.length === 0) throw new Error('文件是空的');
        if (!looksLikeAudio(bytes)) throw new Error('文件已损坏或不是音频');
        const tags = readAudioTags(bytes);
        const elementMs = tags.durationMs ? 0 : await readDurationWithElement(file);
        const meta = metadataWithFallback(tags, file.name, elementMs);
        const stableId = computeStableTrackIdFromBytes(bytes, file.name);
        const saved = await persistPhoneTrackAudio(
          {
            id: stableId,
            title: meta.title,
            artist: meta.artist,
            album: meta.album,
            durationMs: meta.durationMs,
            fileName: file.name,
            fileSize: file.size,
          },
          file,
          bytes,
        );
        const id = saved.id;
        try {
          await saveParsedCover('local', id, bytes);
        } catch {
          // 封面读不出不影响导入
        }
        patchPhoneTrack(id, meta);
        importedIds.push(id);
        counts.audioOk += 1;
        const lyric = plan.lyricFor[index];
        if (lyric) {
          try {
            const text = await readLyricFile(lyric);
            if (text.trim()) {
              savePhoneLyrics(id, text);
              counts.lyricsMatched += 1;
            } else {
              counts.skipped += 1;
              problems.push(lyric.name + '：歌词文件是空的');
            }
          } catch {
            counts.failed += 1;
            problems.push(lyric.name + '：歌词读取失败');
          }
        } else if (tags.lyrics && /\[\d+:\d+/.test(tags.lyrics)) {
          savePhoneLyrics(id, tags.lyrics);
          counts.lyricsMatched += 1;
        }
      } catch (error) {
        counts.failed += 1;
        problems.push(file.name + '：' + (error instanceof Error ? error.message : '读取失败'));
      }
    }
    // 单独选的歌词：补给曲库里已有的同名歌曲
    const after = storedPhoneTracks();
    for (const lyric of unmatchedLyrics(plan)) {
      const stem = fileStem(lyric.name);
      const match = after.find((track) => fileStem(track.title) === stem || track.title.trim().toLocaleLowerCase() === stem);
      if (!match) {
        counts.skipped += 1;
        problems.push(lyric.name + '：没有找到同名歌曲，已跳过');
        continue;
      }
      try {
        const text = await readLyricFile(lyric);
        if (!text.trim()) throw new Error('空文件');
        savePhoneLyrics(match.id, text);
        counts.lyricsMatched += 1;
      } catch {
        counts.failed += 1;
        problems.push(lyric.name + '：歌词读取失败');
      }
    }
    try {
      await refresh();
    } catch {
      // 列表刷新失败不影响导入结果
    }
    setBusy(false);
    setFailures(problems);
    setJustImported(importedIds);
    const summary = importSummary(counts);
    if (counts.audioOk === 0 && counts.lyricsMatched === 0 && counts.failed > 0) {
      setState('failed');
      setMessage('导入失败：' + summary + '。');
    } else if (counts.audioOk === 0 && counts.lyricsMatched === 0) {
      setState('none');
      setMessage('未找到歌曲：' + summary + '。');
    } else {
      setState('done');
      setMessage(summary + (counts.audioOk > 0 ? '。点下面的歌曲就能播放。' : '。'));
    }
  }

  const showStatus = state !== 'idle' || tracks.length > 0;
  const canRetry = state === 'failed' || state === 'none';

  return (
    <section className="custom-page ag-local-page" data-import-state={state}>
      <div className="detail-head ag-local-head">
        {picker && (
          <button type="button" className="m-text-btn ag-local-back" onClick={onClose} aria-label="返回">
            ‹ 返回
          </button>
        )}
        <div>
          <h2>本地音乐</h2>
          <p className="local-desc">{picker ? '从手机选择音频文件，会读取歌名、歌手、专辑、时长和同名歌词。' : '选择本机文件夹，自动扫描曲目、封面与歌词。'}</p>
        </div>
      </div>
      {showStatus && (
        <p className={'empty local-message' + (state === 'failed' ? ' is-error' : '')} role="status" aria-live="polite">
          {state === 'scanning' ? '扫描中…' : message}
        </p>
      )}
      {failures.length > 0 && (
        <ul className="local-failures">
          {failures.map((item) => <li key={item}>{item}</li>)}
        </ul>
      )}
      {picker && (
        <div className="create-row local-pick-row">
          <label className="primary-button file-button">
            {busy ? '读取中…' : tracks.length > 0 ? '继续选择音频' : '从手机选择音频'}
            <input
              ref={fileInput}
              type="file"
              accept="audio/*,.mp3,.flac,.m4a,.ogg,.wav,.lrc"
              multiple
              disabled={busy}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = '';
                void importFiles(files);
              }}
            />
          </label>
          {canRetry && (
            <button type="button" className="ghost-button" onClick={() => fileInput.current?.click()} disabled={busy}>
              重新选择
            </button>
          )}
          {state === 'done' && justImported.length > 0 && (
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                const list = tracks.filter((track) => justImported.includes(track.id));
                if (list.length) player.playQueue(list.map(queueOf), 0);
              }}
            >
              播放刚导入的歌
            </button>
          )}
        </div>
      )}
      {!picker && (folder || tracks.length > 0 || !window.feimaoDesktop) && <div className="create-row local-pick-row">
        <button type="button" className="primary-button" onClick={() => void choose()} disabled={busy}>
          {busy ? '扫描中…' : folder ? '更换文件夹' : '选择文件夹'}
        </button>
        {!window.feimaoDesktop && (
          <input
            aria-label="音乐文件夹"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void choose(); }}
            placeholder="或输入本机文件夹路径，回车扫描"
          />
        )}
        {folder && <span className="local-path" title={folder}>{folder}</span>}
        {(folder || state === 'failed') && (
          <button type="button" className="ghost-button" onClick={() => void (folder ? scan(folder) : choose())} disabled={busy}>
            {state === 'failed' ? '重试' : '重新扫描'}
          </button>
        )}
      </div>}
      {tracks.length > 0 && <CategoryBar tracks={tracks} value={filter.selected} onChange={filter.setSelected} />}
      {tracks.length === 0 && state !== 'failed' && state !== 'none' && (
        <div className="ag-empty-clean ag-empty-inline">
          <span className="ag-empty-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
          </span>
          <p className="empty">{picker ? '尚未导入。点「从手机选择音频」，选好后这里会列出歌曲。' : '尚未导入。本地曲库还是空的，选好文件夹后会自动扫描曲目与封面。'}</p>
          {!picker && window.feimaoDesktop && <div className="empty-rows-actions">
            <button type="button" className="primary-button" onClick={() => void choose()} disabled={busy}>
              选择文件夹
            </button>
          </div>}
        </div>
      )}
      {tracks.length === 0 && (state === 'failed' || state === 'none') && (
        <div className="ag-empty-clean ag-empty-inline">
          <p className="empty">{state === 'failed' ? '这次没有导入成功。可以检查文件后再试一次。' : '这次没有找到可以导入的歌曲。'}</p>
          {!picker && (
            <div className="empty-rows-actions">
              <button type="button" className="primary-button" onClick={() => void (folder ? scan(folder) : choose())} disabled={busy}>重试</button>
            </div>
          )}
        </div>
      )}
      {tracks.length > 0 && shown.length === 0 && (
        <p className="cat-empty-filter">「{filter.selected}」分类下还没有歌曲。点歌曲右侧的分类标签，就能把歌归到这里。</p>
      )}
      <div className="song-table">
        {shown.map(({ track, index }, order) => (
          <button
            className="song-row has-cat-pill"
            type="button"
            key={track.id}
            onClick={() => {
              const list = shown.map((entry) => entry.track);
              player.playQueue(list.map(queueOf), Math.max(0, list.indexOf(track)));
            }}
          >
            <span className="song-index">{order + 1}</span>
            <CoverImage source="local" trackId={track.id} title={track.title} artist={track.artist} alt="" />
            <span className="song-title">
              <strong>{track.title}</strong>
              <small>{track.artist}{track.album ? ' · ' + track.album : ''}</small>
            </span>
            <span className="song-album">{track.album || '本地'}</span>
            <CategoryTag track={{ ...track, source: 'local', sourceTrackId: track.id }} />
            <span className="song-time">{track.durationMs ? Math.floor(track.durationMs / 60000) + ':' + String(Math.floor((track.durationMs / 1000) % 60)).padStart(2, '0') : '—'}</span>
            {picker && needsLocalTrackRelink(track, phoneTrackMemoryUrl(track.id)) && (
              <label
                className="ghost-button"
                style={{ fontSize: 12, padding: '2px 8px', marginLeft: 6 }}
                onClick={(e) => e.stopPropagation()}
              >
                重新关联
                <input
                  type="file"
                  accept="audio/*,.mp3,.flac,.m4a,.ogg,.wav"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    e.target.value = '';
                    if (!picked) return;
                    void relinkPhoneTrack(track.id, picked)
                      .then(() => {
                        setMessage(`已重新关联「${track.title}」，原有歌单和收藏保持不变。`);
                        return refresh();
                      })
                      .catch((err) => {
                        setMessage('重新关联失败：' + (err instanceof Error ? err.message : '无法读取文件'));
                      });
                  }}
                />
              </label>
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
