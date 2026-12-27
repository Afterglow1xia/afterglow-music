import { useState } from 'react';
import { useLibrary } from '../shell/library';
import { usePersonal } from '../personal/themeStore';

type Platform = 'netease' | 'kugou';

interface SyncProfile {
  uid: string;
  nickname: string;
  avatarUrl: string;
}

interface SyncPlaylist {
  id: string;
  name: string;
  trackCount: number;
  coverUrl: string;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('无法连接 Afterglow 服务');
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || '请求失败（' + response.status + '）');
  return data as T;
}

export function PlatformSyncCard({ compact = false, onHelp }: { compact?: boolean; onHelp?: () => void }) {
  const library = useLibrary();
  const personal = usePersonal();
  const [platform, setPlatform] = useState<Platform>('netease');
  const [apiBase, setApiBase] = useState('');
  const [uid, setUid] = useState('');
  const [cookie, setCookie] = useState('');
  const [busy, setBusy] = useState<'save' | 'preview' | 'import' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<SyncProfile | null>(null);
  const [playlists, setPlaylists] = useState<SyncPlaylist[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [syncProfile, setSyncProfile] = useState(true);
  const [savedSourceId, setSavedSourceId] = useState('');

  const placeholder = platform === 'netease' ? 'http://127.0.0.1:3000' : 'http://127.0.0.1:3001';

  function switchPlatform(next: Platform) {
    setPlatform(next);
    setProfile(null);
    setPlaylists([]);
    setSelected({});
    setMessage('');
    setError('');
    setSavedSourceId('');
  }

  async function saveSource() {
    setBusy('save');
    setError('');
    setMessage('');
    try {
      const body = await postJson<{ source: { id: string; name: string } }>('/api/account-sync/quick-source', {
        platform,
        apiBase,
        cookie: cookie.trim() || undefined,
      });
      setSavedSourceId(body.source.id);
      await library.reloadSources().catch(() => undefined);
      setMessage('已保存为音源「' + body.source.name + '」，现在可以搜索和播放了。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(null);
    }
  }

  async function preview() {
    setBusy('preview');
    setError('');
    setMessage('');
    try {
      const body = await postJson<{ profile: SyncProfile; playlists: SyncPlaylist[] }>('/api/account-sync/preview', {
        platform,
        apiBase,
        uid: uid.trim() || undefined,
        cookie: cookie.trim() || undefined,
      });
      setProfile(body.profile);
      setPlaylists(body.playlists);
      const next: Record<string, boolean> = {};
      for (const item of body.playlists) next[item.id] = true;
      setSelected(next);
      setMessage(body.playlists.length ? '读取到 ' + body.playlists.length + ' 个歌单，勾选后点「导入选中歌单」。' : '账号已读取，但没有找到歌单。');
    } catch (err) {
      setProfile(null);
      setPlaylists([]);
      setError(err instanceof Error ? err.message : '读取失败');
    } finally {
      setBusy(null);
    }
  }

  async function importSelected() {
    const chosen = playlists.filter((item) => selected[item.id]).map((item) => ({ id: item.id, name: item.name }));
    if (!chosen.length) {
      setError('请至少勾选一个歌单');
      return;
    }
    setBusy('import');
    setError('');
    setMessage('');
    try {
      const body = await postJson<{ importedPlaylists: number; importedTracks: number }>('/api/account-sync/import', {
        platform,
        apiBase,
        cookie: cookie.trim() || undefined,
        sourceId: savedSourceId || undefined,
        playlists: chosen,
      });
      if (syncProfile && profile) {
        const patch: { nickname?: string; avatarImage?: string } = {};
        if (profile.nickname) patch.nickname = profile.nickname.slice(0, 24);
        if (profile.avatarUrl && /^https?:\/\//.test(profile.avatarUrl)) patch.avatarImage = profile.avatarUrl;
        if (Object.keys(patch).length) personal.updateProfile(patch);
      }
      await library.refreshLibrary().catch(() => undefined);
      setMessage('已导入 ' + body.importedPlaylists + ' 个歌单，共 ' + body.importedTracks + ' 首歌' + (syncProfile && profile ? '，头像与昵称已同步到个人主页。' : '。'));
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusy(null);
    }
  }

  const chosenCount = playlists.filter((item) => selected[item.id]).length;

  return (
    <section className={compact ? 'psync-card compact' : 'psync-card'} aria-label="自建网易云 / 酷狗接口与账号歌单同步">
      <header className="psync-head">
        <div>
          <p className="psync-eyebrow">SELF-HOSTED · ACCOUNT SYNC</p>
          <h2>自建平台一键接入</h2>
          <p className="psync-sub">接入你自己部署的网易云 / 酷狗接口，并同步账号歌单。只请求你填写的地址。</p>
        </div>
        {onHelp && (
          <button type="button" className="ag-help-btn" aria-label="音源接入操作指南" title="音源接入操作指南" onClick={onHelp}>?</button>
        )}
      </header>

      <div className="psync-pills" role="tablist" aria-label="平台">
        <button type="button" role="tab" aria-selected={platform === 'netease'} className={platform === 'netease' ? 'on' : ''} onClick={() => switchPlatform('netease')}>网易云音乐（自建 API）</button>
        <button type="button" role="tab" aria-selected={platform === 'kugou'} className={platform === 'kugou' ? 'on' : ''} onClick={() => switchPlatform('kugou')}>酷狗音乐（自建 API）</button>
      </div>

      <div className="psync-fields">
        <label className="psync-field">
          <span>自建接口根地址</span>
          <input value={apiBase} onChange={(e) => setApiBase(e.target.value)} placeholder={placeholder} inputMode="url" autoCapitalize="off" spellCheck={false} />
        </label>
        <label className="psync-field">
          <span>用户 UID（公开歌单可只填 UID）</span>
          <input value={uid} onChange={(e) => setUid(e.target.value)} placeholder="例如 12345678" autoCapitalize="off" spellCheck={false} />
        </label>
        <label className="psync-field">
          <span>账号 Cookie（可选，用于读取私密 / 我喜欢歌单，仅存在本机）</span>
          <textarea value={cookie} onChange={(e) => setCookie(e.target.value)} rows={2} placeholder="粘贴你自己账号的 Cookie" spellCheck={false} autoComplete="off" />
        </label>
      </div>

      <div className="psync-actions">
        <button type="button" className="ghost-button" disabled={busy !== null || !apiBase.trim()} onClick={() => void saveSource()}>
          {busy === 'save' ? '保存中…' : '一键保存为音源'}
        </button>
        <button type="button" className="primary-button" disabled={busy !== null || !apiBase.trim()} onClick={() => void preview()}>
          {busy === 'preview' ? '读取中…' : '读取账号与歌单'}
        </button>
      </div>

      {error && <p className="psync-msg bad" role="alert">{error}</p>}
      {message && <p className="psync-msg ok">{message}</p>}

      {profile && (
        <div className="psync-result">
          <div className="psync-profile">
            {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span className="psync-avatar-fallback">{(profile.nickname || 'A').slice(0, 1)}</span>}
            <div>
              <strong>{profile.nickname || '未读取到昵称'}</strong>
              <small>UID {profile.uid || '—'}</small>
            </div>
          </div>
          {playlists.length > 0 && (
            <ul className="psync-list">
              {playlists.map((item) => (
                <li key={item.id}>
                  <label>
                    <input type="checkbox" checked={Boolean(selected[item.id])} onChange={(e) => setSelected({ ...selected, [item.id]: e.target.checked })} />
                    {item.coverUrl ? <img src={item.coverUrl} alt="" referrerPolicy="no-referrer" /> : <span className="psync-cover-fallback" />}
                    <span className="psync-name">{item.name}</span>
                    <em className="ag-tabular">{item.trackCount} 首</em>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <label className="psync-check">
            <input type="checkbox" checked={syncProfile} onChange={(e) => setSyncProfile(e.target.checked)} />
            <span>同步头像与昵称到 Afterglow 个人主页</span>
          </label>
          {playlists.length > 0 && (
            <button type="button" className="primary-button" disabled={busy !== null || chosenCount === 0} onClick={() => void importSelected()}>
              {busy === 'import' ? '导入中…' : '导入选中歌单（' + chosenCount + '）'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
