/** 从本机文件夹导入音频。桌面版弹出选择框，开发模式也可以粘贴路径。 */

import { useEffect, useState } from 'react';
import { localTracks, scanLocalFolder } from '../api';
import { saveParsedCover } from '../covers/resolve';
import { isPhoneApp, rememberPhoneTrack } from '../standalone/dispatch';
import { usePlayer } from '../player';
import { CoverImage } from './CoverImage';
import { CategoryBar, CategoryTag, useCategoryFilter } from './CategoryBar';

interface LocalTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export function LocalMusic({ onClose }: { onClose: () => void }) {
  const [folder, setFolder] = useState('');
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [message, setMessage] = useState('选择一个文件夹。支持 mp3、flac、m4a、ogg、wav。会读取文件里的封面，或同目录的 cover.jpg、folder.jpg，并认旁边的同名 .lrc 歌词。');
  const [busy, setBusy] = useState(false);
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
    const body = await localTracks();
    setTracks(body.tracks ?? []);
  }

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);

  async function scan(target: string) {
    if (!target.trim()) {
      setMessage('请先选择或填写文件夹。');
      return;
    }
    setBusy(true);
    try {
      const body = await scanLocalFolder(target.trim());
      setMessage(`扫描完成，收录 ${body.added ?? 0} 首。可以回到搜索里搜歌名。`);
      await refresh();
    } catch {
      setMessage('扫描失败，请确认Afterglow服务还在运行。');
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

  return (
    <section className="custom-page">
      <div className="detail-head">
        <h2>本地音乐</h2>
        <button type="button" className="ghost-button" onClick={onClose}>返回</button>
      </div>
      <p className="empty">{message}</p>
      {isPhoneApp() && (
        <label className="ghost-button file-button">
          从手机选择音频
          <input
            type="file"
            accept="audio/*,.mp3,.flac,.m4a,.ogg,.wav,.lrc"
            multiple
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              void (async () => {
                for (const file of files) {
                  if (!/\.(mp3|flac|m4a|ogg|wav)$/i.test(file.name)) continue;
                  const title = file.name.replace(/\.[^.]+$/, '');
                  const id = `p${Math.random().toString(16).slice(2, 10)}`;
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  await saveParsedCover('local', id, bytes);
                  rememberPhoneTrack({
                    id,
                    title,
                    artist: '未知歌手',
                    album: '',
                    durationMs: 0,
                    url: URL.createObjectURL(file),
                  });
                }
                setMessage(`已从手机加入 ${files.length} 个文件。`);
                await refresh();
              })();
            }}
          />
        </label>
      )}
      <div className="create-row">
        <input
          aria-label="音乐文件夹"
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
          placeholder={window.feimaoDesktop ? '点右侧按钮选择文件夹' : '选择本机音乐文件夹，自动扫描曲库'}
        />
        <button type="button" className="primary-button" onClick={() => void choose()} disabled={busy}>
          {window.feimaoDesktop ? '选择文件夹' : '扫描'}
        </button>
        <button type="button" className="ghost-button" onClick={() => void scan(folder)} disabled={busy || !folder}>
          重新扫描
        </button>
      </div>
      <CategoryBar tracks={tracks} value={filter.selected} onChange={filter.setSelected} overview={tracks.length === 0} />
      {tracks.length === 0 && <p className="empty">本地曲库还是空的，导入后会自动归类到上面的分类里。</p>}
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
              <small>{track.artist}{track.album ? ` · ${track.album}` : ''}</small>
            </span>
            <span className="song-album">{track.album || '本地'}</span>
            <CategoryTag track={{ ...track, source: 'local', sourceTrackId: track.id }} />
            <span className="song-time">{track.durationMs ? `${Math.floor(track.durationMs / 60000)}:${String(Math.floor((track.durationMs / 1000) % 60)).padStart(2, '0')}` : '—'}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
