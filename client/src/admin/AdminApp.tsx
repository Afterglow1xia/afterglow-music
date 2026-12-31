import { isPhoneApp } from '../standalone/dispatch';
import { serializeSources, sourceImportNotice } from '../../../shared/source-export';
import type { CustomSourceConfig } from '../../../shared/types';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { request } from '../api';
import { useAppLayout } from '../platform';
import './admin.css';

type Page = 'overview' | 'sources' | 'source-edit' | 'library' | 'duplicates' | 'failures' | 'playlists' | 'playlist' | 'access' | 'login';
type Phase = 'loading' | 'error' | 'empty' | 'ready';
type Probe = { ok: boolean; ms: number; detail: string };
type SourceRow = {
  id: string; name: string; enabled: boolean; baseUrl: string; kind: string;
  searchPath?: string; playPath?: string; lyricPath?: string;
};
type TrackRow = {
  id: string; title: string; artist: string; album: string; durationMs: number;
  hasCover: boolean; coverSrc?: string; error?: string; duplicateKind?: 'confirmed' | 'suspected' | null;
};
type PlaylistRow = { id: string; name: string; trackCount: number };
type Toast = { text: string; undo?: () => void } | null;
type ImportPreview = {
  fileName: string;
  raw: unknown[];
  created: string[];
  conflicts: string[];
  mode: Record<string, 'overwrite' | 'skip' | 'rename'>;
};

const NAV: { id: Page; label: string }[] = [
  { id: 'overview', label: '概览' },
  { id: 'sources', label: '音源' },
  { id: 'library', label: '歌曲库' },
  { id: 'playlists', label: '歌单' },
  { id: 'access', label: '访问与安全' },
];

function readPage(): { page: Page; id?: string } {
  const parts = location.pathname.split('/').filter(Boolean);
  const a = parts[1] || '';
  const b = parts[2] || '';
  if (a === 'login') return { page: 'login' };
  if (a === 'sources' && b === 'edit') return { page: 'source-edit', id: new URLSearchParams(location.search).get('id') || undefined };
  if (a === 'sources') return { page: 'sources' };
  if (a === 'library' && b === 'duplicates') return { page: 'duplicates' };
  if (a === 'library' && b === 'failures') return { page: 'failures' };
  if (a === 'library') return { page: 'library' };
  if (a === 'playlists' && b) return { page: 'playlist', id: decodeURIComponent(b) };
  if (a === 'playlists') return { page: 'playlists' };
  if (a === 'access') return { page: 'access' };
  return { page: 'overview' };
}

function navPage(page: Page): Page {
  if (page === 'source-edit') return 'sources';
  if (page === 'duplicates' || page === 'failures') return 'library';
  if (page === 'playlist') return 'playlists';
  return page;
}

function hrefOf(page: Page, id?: string): string {
  if (page === 'source-edit') return id ? `/admin/sources/edit?id=${encodeURIComponent(id)}` : '/admin/sources/edit';
  if (page === 'duplicates') return '/admin/library/duplicates';
  if (page === 'failures') return '/admin/library/failures';
  if (page === 'playlist' && id) return `/admin/playlists/${encodeURIComponent(id)}`;
  if (page === 'overview') return '/admin';
  return `/admin/${page}`;
}

function mb(bytes: number): string {
  return `${Math.max(0, Math.round(bytes / (1024 * 1024)))} MB`;
}
function sourceLabel(name: string): string {
  return name === '本地' ? '本地音乐' : name;
}
function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
function artOf(key: string): string {
  const n = [...key].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return `art${(n % 5) + 1}`;
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="7" cy="7" r="4" /><path d="M10.4 10.4 14 14" />
    </svg>
  );
}
function Arrow() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}
function Grip() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M4 4h8M4 8h8M4 12h8" />
    </svg>
  );
}
function Grip6() {
  return (
    <svg width="18" height="18" viewBox="0 0 12 18" fill="currentColor">
      <circle cx="3" cy="3" r="1.15" /><circle cx="9" cy="3" r="1.15" />
      <circle cx="3" cy="9" r="1.15" /><circle cx="9" cy="9" r="1.15" />
      <circle cx="3" cy="15" r="1.15" /><circle cx="9" cy="15" r="1.15" />
    </svg>
  );
}
function Eye({ off }: { off?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M1.5 8s2.5-4.2 6.5-4.2S14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="1.7" />
      {off ? <path d="M3.2 12.8 12.8 3.2" /> : null}
    </svg>
  );
}
function More() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <circle cx="3.2" cy="8" r="1.15" fill="currentColor" />
      <circle cx="8" cy="8" r="1.15" fill="currentColor" />
      <circle cx="12.8" cy="8" r="1.15" fill="currentColor" />
    </svg>
  );
}
function Chev({ on }: { on: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 16 16" style={{ marginLeft: 4, verticalAlign: 'middle' }}>
      <path d="M4 6l4 4 4-4" fill="none" stroke={on ? '#0d9488' : '#9bb3b1'} strokeWidth="1.6" />
    </svg>
  );
}

function SearchBox({ value, placeholder, full, onChange }: { value: string; placeholder: string; full?: boolean; onChange: (value: string) => void }) {
  return (
    <label className={full ? 'searchbox full' : 'searchbox'}>
      <SearchIcon />
      <input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function Cb({ state }: { state?: '' | 'on' | 'mixed' }) {
  return <i className={`cb ${state || ''}`} />;
}

function Cover({ id, hasCover, label, size, src }: { id?: string; hasCover?: boolean; label: string; size?: number; src?: string }) {
  const style = size ? { width: size, height: size, borderRadius: size > 40 ? 8 : 6 } : undefined;
  if (hasCover && id && src) return <img className="cover" alt="" src={src} style={style} />;
  if (hasCover && id && isPhoneApp()) return <i className={"cover " + artOf(label)} style={style} />;
  if (hasCover && id) return <img className="cover" alt="" src={`/api/cover?source=local&trackId=${encodeURIComponent(id)}`} style={style} />;
  return <i className={`cover ${artOf(label)}`} style={style} />;
}

export function AdminApp() {
  const layout = useAppLayout();
  const mobile = layout === 'mobile';
  const [where, setWhere] = useState(readPage);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState('');
  const [port, setPort] = useState(0);
  const [lanOn, setLanOn] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);

  const go = useCallback((page: Page, id?: string) => {
    history.pushState({}, '', hrefOf(page, id));
    setWhere({ page, id });
  }, []);

  useEffect(() => {
    const onPop = () => setWhere(readPage());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const fromQuery = params.get('token');
    if (fromQuery) sessionStorage.setItem('feimao-admin-token', fromQuery);
    void request<{ token: string; port: number }>('/api/admin/bootstrap')
      .then((body) => {
        sessionStorage.setItem('feimao-admin-token', body.token);
        setPort(body.port);
        setReady(true);
      })
      .catch((error: Error) => {
        setBootError(error.message);
        setReady(true);
        setWhere({ page: 'login' });
      });
  }, []);

  const notify = useCallback((text: string, undo?: () => void) => {
    setToast({ text, undo });
    window.setTimeout(() => setToast((current) => (current?.text === text ? null : current)), undo ? 5000 : 3000);
  }, []);

  const path = location.pathname.endsWith('/') ? location.pathname.slice(0, -1) : location.pathname;
  const shownUrl = port ? `http://127.0.0.1:${port}${path || '/admin'}` : `${location.origin}${path || '/admin'}`;
  const active = navPage(where.page);
  const showOpen = !(where.page === 'access' && lanOn);

  if (where.page === 'login' || (!ready && bootError)) {
    return <Login onDone={() => { setReady(true); go('overview'); }} lockedText={bootError} />;
  }

  return (
    <div className={mobile ? 'admin is-mobile' : 'admin'}>
      <nav className="nav">
        <button type="button" className="brand" onClick={() => { location.href = '/'; }}>
          <img className="logo" src="/icons/icon-32.png" alt="" />
          <span><strong>Afterglow</strong><small>管理后台</small></span>
        </button>
        {NAV.map((item) => (
          <button key={item.id} type="button" className={active === item.id ? 'item on' : 'item'} onClick={() => go(item.id)}>{item.label}</button>
        ))}
        {lanOn ? <div className="lan-on">局域网访问已开启</div> : null}
      </nav>
      <div className="work">
        <header className="topbar">
          <span className="url">{shownUrl}</span>
          <div className="top-actions">
            <button type="button" className="btn ghost tiny" onClick={() => void navigator.clipboard.writeText(shownUrl).then(() => notify('已复制'))}>复制</button>
            {showOpen ? (
              <button type="button" className="btn ghost tiny" onClick={() => {
                if (window.feimaoDesktop?.openExternal) void window.feimaoDesktop.openExternal(shownUrl);
                else window.open(shownUrl, '_blank');
              }}>在浏览器打开</button>
            ) : null}
          </div>
        </header>
        <div className="seg">
          {NAV.map((item) => (
            <button key={item.id} type="button" className={active === item.id ? 'on' : ''} onClick={() => go(item.id)}>{item.label}</button>
          ))}
        </div>
        {ready && where.page === 'overview' ? <Overview go={go} notify={notify} /> : null}
        {ready && where.page === 'sources' ? <Sources go={go} notify={notify} importPreview={importPreview} setImportPreview={setImportPreview} /> : null}
        {ready && where.page === 'source-edit' ? <SourceEdit id={where.id} go={go} notify={notify} onImport={setImportPreview} /> : null}
        {ready && where.page === 'library' ? <Library go={go} notify={notify} mobile={mobile} /> : null}
        {ready && where.page === 'duplicates' ? <Duplicates go={go} notify={notify} /> : null}
        {ready && where.page === 'failures' ? <Failures go={go} notify={notify} /> : null}
        {ready && where.page === 'playlists' ? <Playlists go={go} notify={notify} /> : null}
        {ready && where.page === 'playlist' && where.id ? <PlaylistDetail id={where.id} go={go} notify={notify} /> : null}
        {ready && where.page === 'access' ? <Access notify={notify} shownUrl={shownUrl} onLan={setLanOn} mobile={mobile} /> : null}
        {!ready ? <div className="page"><div className="empty"><p>正在打开管理后台</p></div></div> : null}
        {toast ? (
          <div className="toast"><span>{toast.text}</span>{toast.undo ? <button type="button" onClick={toast.undo}>撤销</button> : null}</div>
        ) : null}
      </div>
    </div>
  );
}

function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    setPhase('loading');
    return load().then((value) => { setData(value); setPhase('ready'); }).catch((reason: Error) => { setError(reason.message); setPhase('error'); });
  }, deps);
  useEffect(() => { void reload(); }, [reload]);
  return { phase, data, error, reload };
}

function Overview({ go, notify }: { go: (page: Page, id?: string) => void; notify: (text: string, undo?: () => void) => void }) {
  const { phase, data, error, reload } = useLoad(
    () => request<{ tracks: number; playlists: number; sources: { id: string; name: string; enabled: boolean }[]; cache: { cover: number; lyric: number; audio: number } }>('/api/admin/overview'),
    [],
  );
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState({ cover: true, lyric: true, audio: false });
  if (phase === 'loading') return <div className="page"><h1>概览</h1><p className="sub">正在加载</p></div>;
  if (phase === 'error' || !data) return <div className="page"><div className="errbox"><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></div></div>;
  const enabled = data.sources.filter((source) => source.enabled).length;
  const selectedBytes = (picked.cover ? data.cache.cover : 0) + (picked.lyric ? data.cache.lyric : 0) + (picked.audio ? data.cache.audio : 0);
  return (
    <div className="page">
      <div className="head"><div><h1>概览</h1><p className="d-only">这台设备上的曲库、歌单和缓存。</p></div></div>
      <div className="stats">
        <div className="stat"><b>{data.tracks.toLocaleString('zh-CN')}</b><span>歌曲</span></div>
        <div className="stat"><b>{data.playlists}</b><span>歌单</span></div>
        <button type="button" className="stat" onClick={() => go('sources')}><b>{enabled} / {data.sources.length}</b><span>音源可用</span></button>
        <div className="stat"><b>{mb(data.cache.cover + data.cache.lyric + data.cache.audio)}</b><span>缓存</span></div>
      </div>
      <section className="panel">
        <h2>缓存</h2>
        <div className="rowline"><span>封面</span><span>{mb(data.cache.cover)}</span></div>
        <div className="rowline"><span>歌词</span><span>{mb(data.cache.lyric)}</span></div>
        <div className="rowline"><span>音频</span><span>{mb(data.cache.audio)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}><button type="button" className="btn ghost" onClick={() => setOpen(true)}>清理缓存</button></div>
      </section>
      <section className="panel">
        <h2>音源状态</h2>
        {data.sources.length === 0 ? <p className="sub">还没有音源。</p> : data.sources.map((source) => (
          <button key={source.id} type="button" className="rowline" style={{ width: '100%', background: 'transparent', border: 0 }} onClick={() => go('sources')}>
            <span className="status"><i className={source.enabled ? 'dot ok' : 'dot idle'} />{sourceLabel(source.name)}</span>
            <span className="trail" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>{source.enabled ? '正常' : '已停用'} <Arrow /></span>
          </button>
        ))}
      </section>
      {open ? (
        <div className="modal-mask">
          <div className="modal" role="dialog" style={{ position: 'relative' }}>
            <button type="button" className="x" aria-label="关闭" onClick={() => setOpen(false)} style={{ position: 'absolute', top: 14, right: 14, color: '#526b6a' }}>×</button>
            <h2>清理缓存</h2>
            {(['cover', 'lyric', 'audio'] as const).map((kind) => (
              <button key={kind} type="button" className="cache-row" style={{ width: '100%', background: 'transparent', border: 0 }} onClick={() => setPicked((current) => ({ ...current, [kind]: !current[kind] }))}>
                <Cb state={picked[kind] ? 'on' : ''} /><span style={{ flex: 1, textAlign: 'left' }}>{kind === 'cover' ? '封面' : kind === 'lyric' ? '歌词' : '音频'}</span>
                <span>{mb(data.cache[kind])}</span>
              </button>
            ))}
            <div className="actions"><span className="faint" style={{ marginRight: 'auto' }}>将释放 {mb(selectedBytes)}</span>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>取消</button>
              <button type="button" className="btn gold" onClick={() => {
                const kinds = (['cover', 'lyric', 'audio'] as const).filter((kind) => picked[kind]);
                void request<{ freed: number }>('/api/admin/cache/clear', { method: 'POST', body: JSON.stringify({ kinds }) }).then((body) => {
                  setOpen(false);
                  notify(`已释放 ${mb(body.freed)}`);
                  void reload();
                }).catch((reason: Error) => notify(reason.message));
              }}>清理</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Sources({ go, notify, importPreview, setImportPreview }: { go: (page: Page, id?: string) => void; notify: (text: string) => void; importPreview: ImportPreview | null; setImportPreview: (value: ImportPreview | null) => void }) {
  const { phase, data, error, reload } = useLoad(() => request<{ sources: SourceRow[] }>('/api/admin/sources'), []);
  const [tests, setTests] = useState<Record<string, { search: Probe; play: Probe; lyric: Probe }>>({});
  const [busy, setBusy] = useState('');
  const [sheet, setSheet] = useState<SourceRow | null>(null);
  async function testOne(source: SourceRow) {
    setBusy(source.id);
    try {
      const body = await request<{ search: Probe; play: Probe; lyric: Probe }>(`/api/admin/sources/${source.id}/test`, { method: 'POST', body: '{}' });
      setTests((current) => ({ ...current, [source.id]: body }));
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : '测试失败');
    } finally {
      setBusy('');
    }
  }
  const [importNotice, setImportNotice] = useState('');
  const sources = data?.sources ?? [];
  return (
    <div className="page">
      <div className="head">
        <div><h1>音源</h1><p className="d-only">启用、测试和导入。</p></div>
        <div className="sources-tools d-only">
          <button type="button" className="btn ghost" onClick={() => { for (const source of sources) void testOne(source); }}>全部测试</button>
          <button type="button" className="btn gold" onClick={() => go('source-edit')}>新增音源</button>
        </div>
        <button type="button" className="btn ghost" onClick={() => {
            void request<{ sources: CustomSourceConfig[] }>('/api/admin/sources/export').then((result) => {
              const blob = new Blob([serializeSources(result.sources)], { type: 'application/json;charset=utf-8' });
              const link = document.createElement('a');
              link.href = URL.createObjectURL(blob);
              link.download = 'afterglow-sources.json';
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            }).catch((reason: Error) => notify(reason.message));
          }}>导出音源</button>
      </div>
      {phase === 'loading' ? <p className="sub">正在加载</p> : null}
      {phase === 'error' ? <div className="errbox"><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></div> : null}
      {importNotice ? <div className="panel" role="status" style={{ background: '#fff', color: '#1c2426' }}><p style={{ color: '#1c2426', lineHeight: 1.6 }}>{importNotice}</p><button type="button" className="btn tiny ghost" onClick={() => setImportNotice('')}>知道了</button></div> : null}
      {phase === 'ready' && sources.length === 0 ? <div className="empty"><b>还没有音源</b><button type="button" className="btn gold" onClick={() => go('source-edit')}>新增音源</button></div> : null}
      {sources.length > 0 ? (
        <>
          <table className="d-only">
            <thead><tr><th>名称</th><th className="num">搜索</th><th className="num">播放地址</th><th className="num">歌词</th><th className="ops" /></tr></thead>
            <tbody>
              {sources.map((source) => {
                const probe = tests[source.id];
                const cell = (part?: Probe, local?: string) => {
                  if (!source.enabled) return '—';
                  if (source.kind !== 'custom' && !probe) return local || '本机';
                  if (!probe) return '—';
                  return part?.ok ? `${part.ms} ms` : '失败';
                };
                return (
                  <tr key={source.id} className={source.enabled ? '' : 'dim'}>
                    <td>{sourceLabel(source.name)}</td>
                    <td className="num">{cell(probe?.search, '本机')}</td>
                    <td className="num">{cell(probe?.play, '本机')}</td>
                    <td className="num" style={probe && !probe.lyric.ok && source.enabled ? { color: '#e5604d' } : undefined}>{cell(probe?.lyric, '本机')}</td>
                    <td className="ops">
                      <span className="slot">
                        <button type="button" className="btn tiny ghost" onClick={() => void testOne(source)}>{busy === source.id ? '测试中' : '测试'}</button>
                        {source.kind === 'custom' ? <button type="button" className="btn tiny ghost" onClick={() => go('source-edit', source.id)}>编辑</button> : null}
                      </span>
                      <button type="button" className={source.enabled ? 'switch on' : 'switch'} onClick={() => void request(`/api/admin/sources/${source.id}/enabled`, { method: 'POST', body: JSON.stringify({ enabled: !source.enabled }) }).then(() => reload())}><i /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="m-only">
            {sources.map((source) => (
              <button key={source.id} type="button" className="mcard" onClick={() => setSheet(source)}>
                <span className="srcico"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="2.5" y="2" width="11" height="3.5" rx="1" /><rect x="2.5" y="7" width="11" height="3.5" rx="1" /><path d="M8 10.5V13M5.5 13.5h5" /></svg></span>
                <span><b>{sourceLabel(source.name)}</b><small className="status"><i className={source.enabled ? 'dot ok' : 'dot idle'} />{source.enabled ? '已启用' : '已停用'}</small></span>
                <More />
              </button>
            ))}
          </div>
        </>
      ) : null}
      {sheet ? (
        <div className="sheet">
          <div className="handle" />
          <div className="sheettitle">{sourceLabel(sheet.name)}</div>
          <button type="button" onClick={() => { void testOne(sheet); setSheet(null); }}>测试</button>
          {sheet.kind === 'custom' ? <button type="button" onClick={() => go('source-edit', sheet.id)}>编辑</button> : null}
          <button type="button" onClick={() => { void request(`/api/admin/sources/${sheet.id}/enabled`, { method: 'POST', body: JSON.stringify({ enabled: !sheet.enabled }) }).then(() => { setSheet(null); void reload(); }); }}>{sheet.enabled ? '停用' : '启用'}</button>
        </div>
      ) : null}
      {importPreview ? (
        <div className="modal-mask">
          <div className="modal" style={{ width: 520 }} role="dialog">
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>导入预览</h2><button type="button" className="x" onClick={() => setImportPreview(null)}>×</button></div>
            <p className="sub">{importPreview.fileName} · 新增 {importPreview.created.length} 个，同名 {importPreview.conflicts.length} 个</p>
            {sourceImportNotice(importPreview.raw) ? <p className="sub" role="status">{sourceImportNotice(importPreview.raw)}</p> : null}
            {importPreview.created.map((name) => (
              <div key={name} className="rowline"><span>{name}</span><span className="tag solid">新增</span></div>
            ))}
            {importPreview.conflicts.map((name) => (
              <div key={name} className="rowline"><span>{name}</span>
                <span style={{ display: 'flex', gap: 6 }}>
                  {(['overwrite', 'skip', 'rename'] as const).map((mode) => (
                    <button key={mode} type="button" className="btn tiny ghost" style={importPreview.mode[name] === mode ? { background: '#dff6f3', color: '#0f766e' } : undefined} onClick={() => setImportPreview({ ...importPreview, mode: { ...importPreview.mode, [name]: mode } })}>{mode === 'overwrite' ? '覆盖' : mode === 'skip' ? '跳过' : '重命名'}</button>
                  ))}
                </span>
              </div>
            ))}
            <div className="actions">
              <button type="button" className="btn ghost" onClick={() => setImportPreview(null)}>取消</button>
              <button type="button" className="btn gold" onClick={() => {
                void (async () => {
                  await request('/api/admin/sources/import', { method: 'POST', body: JSON.stringify({ sources: importPreview.raw, mode: 'skip' }) });
                  for (const name of importPreview.conflicts) {
                    const mode = importPreview.mode[name];
                    if (mode === 'skip') continue;
                    const one = importPreview.raw.filter((item) => item && typeof item === 'object' && (item as { name?: string }).name === name);
                    await request('/api/admin/sources/import', { method: 'POST', body: JSON.stringify({ sources: one, mode }) });
                  }
                  setImportPreview(null);
                  const imported = importPreview.raw.filter((item) => {
                    const name = sourceName(item);
                    return !importPreview.conflicts.includes(name) || importPreview.mode[name] !== 'skip';
                  });
                  const notice = sourceImportNotice(imported);
                  setImportNotice(notice);
                  notify(notice ? '导入完成，请补填未导出的字段' : '导入完成');
                  void reload();
                })().catch((reason: Error) => notify(reason.message));
              }}>确认导入</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function sourceName(item: unknown): string {
  if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') return (item as { name: string }).name;
  return '';
}

function SourceEdit({ id, go, notify, onImport }: { id?: string; go: (page: Page) => void; notify: (text: string) => void; onImport: (value: ImportPreview) => void }) {
  const { data } = useLoad(() => request<{ sources: SourceRow[] }>('/api/admin/sources'), []);
  const existing = data?.sources.find((source) => source.id === id);
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [searchPath, setSearchPath] = useState('/search');
  const [playPath, setPlayPath] = useState('/play');
  const [lyricPath, setLyricPath] = useState('/lyric');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [probe, setProbe] = useState<{ search: Probe; play: Probe; lyric: Probe } | null>(null);
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (!existing || filled) return;
    setName(existing.name);
    setBaseUrl(existing.baseUrl);
    setSearchPath(existing.searchPath || '/search');
    setPlayPath(existing.playPath || '/play');
    setLyricPath(existing.lyricPath || '/lyric');
    setEnabled(existing.enabled);
    setFilled(true);
  }, [existing, filled]);
  function payload() {
    return {
      name, baseUrl, enabled,
      search: searchPath ? { path: searchPath, method: 'GET' } : undefined,
      getPlayUrl: playPath ? { path: playPath, method: 'GET' } : undefined,
      getLyric: lyricPath ? { path: lyricPath, method: 'GET' } : undefined,
      headers: secret ? { Authorization: secret } : undefined,
    };
  }
  return (
    <>
      <div className="page narrow">
        <p className="crumb"><button type="button" className="link" onClick={() => go('sources')}><b>音源</b></button> / {id ? '编辑音源' : '新增音源'}</p>
        <div className="head"><div><h1>{id ? '编辑音源' : '新增音源'}</h1><p>{name || '未命名'}</p></div>
          {id ? null : <label className="btn ghost">导入
            <input type="file" accept="application/json" hidden onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              void file.text().then(async (text) => {
                const parsed = JSON.parse(text) as unknown[] | { sources?: unknown[] };
                const raw = (Array.isArray(parsed) ? parsed : parsed.sources) as unknown[];
                if (!Array.isArray(raw)) throw new Error('文件里没有 sources 列表');
                const body = await request<{ create: number; conflicts: string[] }>('/api/admin/sources/preview', { method: 'POST', body: JSON.stringify({ sources: raw }) });
                const mode: Record<string, 'overwrite' | 'skip' | 'rename'> = {};
                for (const item of body.conflicts) mode[item] = 'skip';
                const created = (Array.isArray(raw) ? raw : []).map(sourceName).filter((name) => name && !body.conflicts.includes(name));
                onImport({ fileName: file.name, raw, created, conflicts: body.conflicts, mode });
                go('sources');
              }).catch((reason: Error) => notify(reason.message));
            }} />
          </label>}
        </div>
        <label className="field">名称<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="field">根地址<input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} /></label>
        <label className="field">搜索路径<input value={searchPath} onChange={(event) => setSearchPath(event.target.value)} /></label>
        <label className="field">播放地址路径<input value={playPath} onChange={(event) => setPlayPath(event.target.value)} /></label>
        <label className="field">歌词路径<input value={lyricPath} onChange={(event) => setLyricPath(event.target.value)} /></label>
        <label className="field">密钥
          <span className="box"><input type={showSecret ? 'text' : 'password'} value={secret} onChange={(event) => setSecret(event.target.value)} /><button type="button" className="x" aria-label={showSecret ? '藏' : '看'} onClick={() => setShowSecret((value) => !value)}><Eye off={showSecret} /></button></span>
        </label>
        <div className="switch-row"><span>启用</span><button type="button" className={enabled ? 'switch on' : 'switch'} onClick={() => setEnabled((value) => !value)}><i /></button></div>
        {probe ? (
          <section className="panel"><h2>测试结果</h2>
            <div className="rowline"><span className="status"><i className={probe.search.ok ? 'dot ok' : 'dot bad'} />搜索</span><span>{probe.search.ok ? `${probe.search.ms} ms` : '失败'}</span></div>
            <div className="rowline"><span className="status"><i className={probe.play.ok ? 'dot ok' : 'dot bad'} />播放地址</span><span>{probe.play.ok ? `${probe.play.ms} ms` : '失败'}</span></div>
            <div className="rowline"><span className="status"><i className={probe.lyric.ok ? 'dot ok' : 'dot bad'} />歌词</span><span style={probe.lyric.ok ? undefined : { color: '#e5604d' }}>{probe.lyric.ok ? `${probe.lyric.ms} ms` : '失败'}</span></div>
            <button type="button" className="btn ghost fit" style={{ marginTop: 8 }} onClick={() => id && void request<{ search: Probe; play: Probe; lyric: Probe }>(`/api/admin/sources/${id}/test`, { method: 'POST', body: '{}' }).then(setProbe)}>重新测试</button>
          </section>
        ) : id ? <button type="button" className="btn ghost" style={{ marginTop: 12 }} onClick={() => void request<{ search: Probe; play: Probe; lyric: Probe }>(`/api/admin/sources/${id}/test`, { method: 'POST', body: '{}' }).then(setProbe)}>重新测试</button> : null}
      </div>
      <div className="footbar">
        <button type="button" className="btn ghost" onClick={() => go('sources')}>取消</button>
        <button type="button" className="btn gold" onClick={() => {
          const path = id ? `/api/admin/sources/${id}` : '/api/admin/sources';
          void request(path, { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload()) })
            .then(() => { notify('已保存'); go('sources'); })
            .catch((reason: Error) => notify(reason.message));
        }}>保存</button>
      </div>
    </>
  );
}

function Library({ go, notify, mobile }: { go: (page: Page, id?: string) => void; notify: (text: string, undo?: () => void) => void; mobile: boolean }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'title' | 'artist' | 'duration'>('title');
  const [filter, setFilter] = useState<'all' | 'suspected' | 'confirmed'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [edit, setEdit] = useState<TrackRow | null>(null);
  const [writeTags, setWriteTags] = useState(false);
  const [coverData, setCoverData] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [lists, setLists] = useState<{ id: string; name: string }[]>([]);
  const [addPick, setAddPick] = useState<string[]>([]);
  const [listQuery, setListQuery] = useState('');
  const [scan, setScan] = useState<{ scanned: number; added: number; failed: number; total: number; running: boolean } | null>(null);
  const [scanError, setScanError] = useState('');
  const [root, setRoot] = useState('');
  const [failed, setFailed] = useState(0);
  const { phase, data, error, reload } = useLoad(
    () => request<{ total: number; tracks: TrackRow[] }>(`/api/admin/library?q=${encodeURIComponent(q)}&limit=10000`),
    [q],
  );
  useEffect(() => {
    void request<{ roots: string[] }>('/api/admin/library/roots').then((body) => setRoot(body.roots[0] || '')).catch(() => undefined);
    void request<{ failures: unknown[] }>('/api/admin/library/failures').then((body) => setFailed(body.failures.length)).catch(() => undefined);
    void request<{ scanned: number; added: number; failed: number; total: number; running: boolean }>('/api/admin/library/scan').then((body) => { setScan(body); setFailed(body.failed); setScanError(''); }).catch((reason: Error) => { setScan(null); setScanError(reason.message || '扫描失败'); });
  }, [phase]);
  const tracks = (data?.tracks ?? []).filter((track) => filter === 'all' || track.duplicateKind === filter).slice().sort((a, b) => {
    if (sort === 'duration') return a.durationMs - b.durationMs;
    return (sort === 'artist' ? a.artist : a.title).localeCompare(sort === 'artist' ? b.artist : b.title, 'zh');
  });
  function toggle(id: string) {
    setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }
  async function chooseFolder() {
    if (isPhoneApp()) {
      try {
        const body = await request<{ scanned: number; added: number; failed: number; total: number; running: boolean }>('/api/admin/library/scan', { method: 'POST', body: '{}' });
        setScan(body);
        setFailed(body.failed);
        setScanError('');
        await reload();
        notify('已检查 ' + body.scanned + ' 首，失败 ' + body.failed + ' 首');
      } catch (reason) {
        setScan(null);
        setScanError(reason instanceof Error ? reason.message : '扫描失败');
        throw reason;
      }
      return;
    }
    const folder = await window.feimaoDesktop?.pickFolder();
    if (!folder) return;
    await request('/api/admin/library/roots', { method: 'POST', body: JSON.stringify({ path: folder }) });
    setRoot(folder);
    notify('已扫描选中的文件夹');
    void reload();
  }
  const allOn = tracks.length > 0 && tracks.every((track) => picked.includes(track.id));
  const mixed = picked.length > 0 && !allOn;
  return (
    <div className="page" style={mobile && picked.length ? { paddingBottom: 80 } : undefined}>
      {mobile && picked.length ? (
        <div className="head" style={{ display: 'grid', gridTemplateColumns: '64px 1fr 64px', alignItems: 'center' }}>
          <button type="button" className="btn tiny ghost" onClick={() => setPicked([])}>取消</button>
          <b style={{ textAlign: 'center' }}>已选 {picked.length} 首</b>
          <button type="button" className="btn tiny ghost" onClick={() => setPicked(tracks.map((track) => track.id))}>全选</button>
        </div>
      ) : (
        <div className="head">
          <div><h1>歌曲库</h1><p className="d-only">{isPhoneApp() ? '检查手机上已导入的音乐。扫描文件夹：暂不支持。' : phase === 'ready' && (data?.total ?? 0) === 0 ? '还没有歌曲。' : '只扫描你选过的文件夹。'}</p></div>
          {phase === 'ready' && (data?.total ?? 0) === 0 ? null : <button type="button" className="btn gold" onClick={() => void chooseFolder().catch((reason: Error) => notify(reason.message))}>{isPhoneApp() ? '检查曲库' : '扫描文件夹'}</button>}
        </div>
      )}
      {scanError ? <div className="errbox" role="alert">扫描失败：{scanError}</div> : null}
      {isPhoneApp() && !scanError && phase === 'ready' && picked.length === 0 ? (
        <div className="rowline sub">
          <span>{scan ? '已检查 ' + scan.scanned + ' / ' + scan.total + ' 首 · 扫描文件夹：暂不支持' : '正在检查曲库'}</span>
          {scan ? <button type="button" className="btn tiny ghost" onClick={() => go('failures')}>失败 {scan.failed}</button> : null}
        </div>
      ) : null}
      {phase === 'error' ? (
        <div className="errbox">
          <span className="status"><i className="dot bad" />{error}</span>
          <p className="sub">文件夹可能被移动、改名，或者硬盘没有连接。</p>
          <div className="tools"><button type="button" className="btn gold" onClick={() => void reload()}>重试</button><button type="button" className="btn ghost" onClick={() => void chooseFolder()}>重新选择文件夹</button></div>
        </div>
      ) : null}
      {phase === 'ready' && (data?.total ?? 0) === 0 ? (
        <div className="empty">
          <div className="vinyl"><img src="/icons/cover-fallback.png" alt="" /></div>
          <b>曲库是空的</b>
          <p className="sub">{isPhoneApp() ? '手机版暂不支持扫描文件夹，请在本地音乐中导入文件。' : '选一个文件夹开始扫描，不会修改你的文件。支持 MP3 / FLAC / M4A / OGG / WAV。'}</p>
          <button type="button" className="btn gold" onClick={() => void chooseFolder().catch((reason: Error) => notify(reason.message))}>{isPhoneApp() ? '检查曲库' : '扫描文件夹'}</button>
        </div>
      ) : null}
      {phase !== 'error' && (phase === 'loading' || (data?.total ?? 0) > 0) ? (
        <>
          {picked.length === 0 ? (
            isPhoneApp() ? null : <section className="panel d-only" style={{ marginTop: 0, marginBottom: 12 }}>
              <div className="rowline"><span>增量扫描{root ? ` · ${root}` : ''}</span><span>已扫描 {scan?.scanned ?? data?.total ?? 0} · 新增 {scan?.added ?? 0} · <button type="button" className="btn tiny ghost" onClick={() => go('failures')}>失败 {scanError ? '扫描失败' : scan ? scan.failed || failed : failed}</button></span></div>
              <div className="progress"><i style={{ width: `${scan?.total ? Math.round(((scan.scanned || 0) / scan.total) * 100) : 68}%` }} /></div>
            </section>
          ) : (
            <div className="batch d-only"><strong>已选 {picked.length} 首</strong><button type="button" className="btn ghost tiny" onClick={() => { setAddOpen(true); void request<{ playlists: { id: string; name: string }[] }>('/api/admin/playlists').then((body) => setLists(body.playlists)); }}>加到歌单</button><button type="button" className="btn danger tiny" onClick={() => setConfirm(true)}>移出库</button><button type="button" className="btn ghost tiny" onClick={() => setPicked([])}>取消</button></div>
          )}
          {mobile || picked.length === 0 ? (
            <div className="tools">
              <SearchBox value={q} placeholder="搜索歌名或歌手" full={mobile} onChange={setQ} />
              {picked.length === 0 ? <span style={{ marginLeft: 'auto' }} className="faint d-only">共 {(data?.total ?? 0).toLocaleString('zh-CN')} 首</span> : null}
            </div>
          ) : null}
          {mobile ? (
            <div className="filters">
              <button type="button" className={filter === 'all' ? 'chip on' : 'chip'} onClick={() => setFilter('all')}>全部</button>
              <button type="button" className={filter === 'suspected' ? 'chip on' : 'chip'} onClick={() => setFilter('suspected')}>疑似重复</button>
              <button type="button" className={filter === 'confirmed' ? 'chip on' : 'chip'} onClick={() => setFilter('confirmed')}>确定重复</button>
            </div>
          ) : null}
          {phase === 'loading' ? (
            <table className="d-only"><thead><tr><th className="check" /><th>歌曲</th><th>歌手</th><th>专辑</th><th className="num">时长</th></tr></thead>
              <tbody>{Array.from({ length: 6 }, (_, index) => <tr key={index}><td /><td><i className="skel" style={{ width: 140 }} /></td><td><i className="skel" style={{ width: 72 }} /></td><td><i className="skel" /></td><td /></tr>)}</tbody>
            </table>
          ) : (
            <>
              <table className="d-only">
                <thead>
                  <tr>
                    <th className="check"><button type="button" style={{ border: 0, background: 'transparent' }} onClick={() => setPicked(allOn ? [] : tracks.map((track) => track.id))}><Cb state={allOn ? 'on' : mixed ? 'mixed' : ''} /></button></th>
                    <th><button type="button" className="link" onClick={() => setSort('title')}>歌曲 <Chev on={sort === 'title'} /></button></th>
                    <th><button type="button" className="link" onClick={() => setSort('artist')}>歌手 <Chev on={sort === 'artist'} /></button></th>
                    <th>专辑</th>
                    <th className="num"><button type="button" className="link" onClick={() => setSort('duration')}>时长 <Chev on={sort === 'duration'} /></button></th>
                    <th>重复</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {tracks.map((track) => (
                    <tr key={track.id} className={picked.includes(track.id) ? 'sel' : ''}>
                      <td className="check"><button type="button" style={{ border: 0, background: 'transparent' }} onClick={() => toggle(track.id)}><Cb state={picked.includes(track.id) ? 'on' : ''} /></button></td>
                      <td><div className="who"><Cover id={track.id} src={track.coverSrc} hasCover={track.hasCover} label={track.title} />{track.title}{track.error ? <small className="faint"> · {track.error}</small> : null}</div></td>
                      <td>{track.artist}</td>
                      <td>{track.album}</td>
                      <td className="num">{clock(track.durationMs)}</td>
                      <td>{track.duplicateKind === 'confirmed' ? <button type="button" className="tag hot" onClick={() => go('duplicates')}>确定</button> : track.duplicateKind === 'suspected' ? <button type="button" className="tag warn" onClick={() => go('duplicates')}>疑似</button> : '—'}</td>
                      <td className="act"><span className="row-actions peek"><button type="button" className="btn tiny ghost" onClick={() => { setCoverData(null); setEdit(track); setWriteTags(false); }}>编辑</button><button type="button" className="btn tiny ghost" onClick={() => { setPicked([track.id]); setConfirm(true); }}><More /></button></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="m-only">
                {tracks.map((track) => (
                  <button key={track.id} type="button" className="mcard" style={picked.includes(track.id) ? { background: '#dff6f3' } : undefined} onClick={() => { if (picked.length) toggle(track.id); else { setCoverData(null); setEdit(track); setWriteTags(false); } }}>
                    <Cover id={track.id} src={track.coverSrc} hasCover={track.hasCover} label={track.title} size={48} />
                    <span><b>{track.title}</b><small>{track.artist}{track.error ? ' · ' + track.error : ''}{track.duplicateKind === 'suspected' ? ' · 疑似重复' : track.duplicateKind === 'confirmed' ? ' · 确定重复' : ` · ${clock(track.durationMs)}`}</small></span>
                    {picked.length ? <Cb state={picked.includes(track.id) ? 'on' : ''} /> : <More />}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      ) : null}
      {mobile && picked.length ? (
        <div className="mbar"><button type="button" className="btn ghost" onClick={() => { setAddOpen(true); void request<{ playlists: { id: string; name: string }[] }>('/api/admin/playlists').then((body) => setLists(body.playlists)); }}>加到歌单</button><button type="button" className="btn danger" onClick={() => setConfirm(true)}>移出库</button></div>
      ) : null}
      {addOpen ? (
        <div className="modal-mask"><div className="modal" role="dialog">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>加到歌单</h2><button type="button" className="x" onClick={() => setAddOpen(false)}>×</button></div>
          <div style={{ marginTop: 12 }}><SearchBox value={listQuery} placeholder="搜索歌单" full onChange={setListQuery} /></div>
          {lists.filter((list) => list.name.includes(listQuery)).map((list) => (
            <button key={list.id} type="button" className="rowline" style={{ width: '100%', background: 'transparent', border: 0, justifyContent: 'flex-start', gap: 12 }} onClick={() => setAddPick((current) => current.includes(list.id) ? current.filter((item) => item !== list.id) : [...current, list.id])}>
              <Cb state={addPick.includes(list.id) ? 'on' : ''} /><span>{list.name}</span>
            </button>
          ))}
          <div className="actions">
            <button type="button" className="btn ghost" onClick={() => {
              const name = window.prompt('新歌单名称');
              if (!name) return;
              void request<{ playlist: { id: string; name: string } }>('/api/admin/playlists', { method: 'POST', body: JSON.stringify({ name }) }).then((body) => setLists((current) => [body.playlist, ...current]));
            }}>新建歌单</button>
            <button type="button" className="btn gold" onClick={() => {
              const chosen = tracks.filter((track) => picked.includes(track.id)).map((track) => ({ source: 'local', sourceTrackId: track.id, title: track.title, artist: track.artist, album: track.album, durationMs: track.durationMs }));
              void Promise.all(addPick.map((listId) => request(`/api/admin/playlists/${listId}/tracks/bulk`, { method: 'POST', body: JSON.stringify({ tracks: chosen }) }))).then(() => { setAddOpen(false); notify('已加入歌单'); });
            }}>加入</button>
          </div>
        </div></div>
      ) : null}
      {confirm ? (
        <div className="modal-mask"><div className="modal" role="dialog">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>从曲库移出这 {picked.length} 首？</h2><button type="button" className="x" onClick={() => setConfirm(false)}>×</button></div>
          <p>这些歌会从Afterglow 的歌曲库里去掉，硬盘上的文件还在。</p>
          <div className="actions">
            <button type="button" className="btn ghost" onClick={() => setConfirm(false)}>取消</button>
            <button type="button" className="btn solid-danger" onClick={() => {
              const ids = picked.slice();
              void request('/api/admin/library/remove', { method: 'POST', body: JSON.stringify({ ids }) }).then(() => {
                setConfirm(false);
                setPicked([]);
                notify(`已移出 ${ids.length} 首`, () => { void request('/api/admin/library/undo', { method: 'POST', body: '{}' }).then(() => reload()); });
                void reload();
              });
            }}>移出库</button>
          </div>
        </div></div>
      ) : null}
      {edit && mobile ? (
        <div style={{ position: 'fixed', inset: 0, zIndex: 40, background: 'rgba(232,247,245,.72)', color: '#0f2626', display: 'flex', flexDirection: 'column', backdropFilter: 'blur(22px) saturate(1.16)', WebkitBackdropFilter: 'blur(22px) saturate(1.16)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '48px 1fr 48px', alignItems: 'center', height: 48 }}>
            <button type="button" className="x" onClick={() => setEdit(null)} aria-label="返回"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 4 6 8l4 4" /></svg></button>
            <b style={{ textAlign: 'center' }}>编辑歌曲</b><span />
          </div>
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <Cover id={edit.id} src={edit.coverSrc} hasCover={edit.hasCover || Boolean(coverData)} label={edit.title} size={72} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {isPhoneApp() ? <span className="faint">更换封面：暂不支持</span> : <><label className="btn tiny ghost">更换封面<input type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => setCoverData(String(reader.result || '')); reader.readAsDataURL(file); }} /></label></>}
                {isPhoneApp() ? null : <><button type="button" className="btn tiny ghost" onClick={() => { setCoverData(null); void request(`/api/admin/library/${edit.id}`, { method: 'PUT', body: JSON.stringify({ title: edit.title, artist: edit.artist, album: edit.album, writeTags: false, restoreCover: true }) }).then(() => { notify('已恢复原封面'); setEdit({ ...edit, hasCover: true }); }); }}>恢复原封面</button></>}
              </div>
            </div>
            <label className="field">歌名<input value={edit.title} onChange={(event) => setEdit({ ...edit, title: event.target.value })} /></label>
            <label className="field">歌手<input value={edit.artist} onChange={(event) => setEdit({ ...edit, artist: event.target.value })} /></label>
            <label className="field">专辑<input value={edit.album} onChange={(event) => setEdit({ ...edit, album: event.target.value })} /></label>
            {isPhoneApp() ? <div className="switch-row"><span>写回文件标签</span><span className="faint">暂不支持</span></div> : null}
            {!isPhoneApp() ? <><div className="switch-row"><span>写回文件标签</span><button type="button" className={writeTags ? 'switch on' : 'switch'} onClick={() => setWriteTags((value) => !value)}><i /></button></div></> : null}
          </div>
          <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 16, borderTop: '1px solid #d8ebe8' }}>
            <button type="button" className="btn ghost" onClick={() => setEdit(null)}>取消</button>
            <button type="button" className="btn gold" onClick={() => void request(`/api/admin/library/${edit.id}`, { method: 'PUT', body: JSON.stringify({ title: edit.title, artist: edit.artist, album: edit.album, writeTags, coverBase64: coverData }) }).then(() => { setEdit(null); notify('已保存'); void reload(); }).catch((reason: Error) => notify(reason.message))}>保存</button>
          </div>
        </div>
      ) : null}
      {edit && !mobile ? (
        <>
          <div className="drawer-mask" onClick={() => setEdit(null)} />
          <aside className="drawer">
            <header style={{ display: 'flex', justifyContent: 'space-between' }}><div><h2>编辑歌曲</h2><p className="sub">只改曲库里的信息。</p></div><button type="button" className="x" onClick={() => setEdit(null)}>×</button></header>
            <div className="body">
              <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                <Cover id={edit.id} src={edit.coverSrc} hasCover={edit.hasCover || Boolean(coverData)} label={edit.title} size={96} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
                  {isPhoneApp() ? <span className="faint">更换封面：暂不支持</span> : <><label className="btn tiny ghost">更换封面<input type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => setCoverData(String(reader.result || '')); reader.readAsDataURL(file); }} /></label></>}
                  {isPhoneApp() ? null : <><button type="button" className="btn tiny ghost" onClick={() => { setCoverData(null); void request(`/api/admin/library/${edit.id}`, { method: 'PUT', body: JSON.stringify({ title: edit.title, artist: edit.artist, album: edit.album, writeTags: false, restoreCover: true }) }).then(() => notify('已恢复原封面')); }}>恢复原封面</button></>}
                </div>
              </div>
              <label className="field">歌名<input value={edit.title} onChange={(event) => setEdit({ ...edit, title: event.target.value })} /></label>
              <label className="field">歌手<input value={edit.artist} onChange={(event) => setEdit({ ...edit, artist: event.target.value })} /></label>
              <label className="field">专辑<input value={edit.album} onChange={(event) => setEdit({ ...edit, album: event.target.value })} /></label>
              {isPhoneApp() ? <div className="switch-row"><span>写回文件标签</span><span className="faint">暂不支持</span></div> : null}
              {!isPhoneApp() ? <><div className="switch-row"><div><b style={{ fontSize: 14 }}>写回文件标签</b></div><button type="button" className={writeTags ? 'switch on' : 'switch'} onClick={() => setWriteTags((value) => !value)}><i /></button></div></> : null}
            </div>
            <footer><span className="faint" style={{ marginRight: 'auto' }}>有未保存的修改</span><button type="button" className="btn ghost" onClick={() => setEdit(null)}>取消</button>
              <button type="button" className="btn gold" onClick={() => void request(`/api/admin/library/${edit.id}`, { method: 'PUT', body: JSON.stringify({ title: edit.title, artist: edit.artist, album: edit.album, writeTags, coverBase64: coverData }) }).then(() => { setEdit(null); notify('已保存'); void reload(); }).catch((reason: Error) => notify(reason.message))}>保存</button>
            </footer>
          </aside>
        </>
      ) : null}
    </div>
  );
}

function fileBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function Duplicates({ go, notify }: { go: (page: Page) => void; notify: (text: string) => void }) {
  const { phase, data, error, reload } = useLoad(() => request<{ groups: { kind: string; tracks: (TrackRow & { filePath?: string; fileSize?: number; bitrate?: number | null })[] }[] }>('/api/admin/library/duplicates'), []);
  const [index, setIndex] = useState(0);
  const groups = data?.groups ?? [];
  const group = groups[index];
  return (
    <div className="page">
      <p className="crumb"><button type="button" className="link" onClick={() => go('library')}><b>歌曲库</b></button> / 重复歌曲</p>
      <div className="head">
        <div><h1>重复歌曲</h1><p>{phase === 'error' ? '无法读取重复歌曲' : group ? `${group.tracks[0]?.title || ''} · ${group.tracks[0]?.artist || ''} · 共 ${groups.length} 组，当前第 ${index + 1} 组` : '没有重复。'}</p></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn ghost tiny" onClick={() => setIndex((value) => Math.max(0, value - 1))}>上一组</button>
          <button type="button" className="btn ghost tiny" onClick={() => setIndex((value) => Math.min(groups.length - 1, value + 1))}>下一组</button>
          {isPhoneApp() ? <span className="faint">合并：暂不支持</span> : <><button type="button" className="btn ghost" disabled={!group} onClick={() => group && void request('/api/admin/library/duplicates', { method: 'POST', body: JSON.stringify({ action: 'merge', ids: group.tracks.map((track) => track.id), keepId: group.tracks[0].id }) }).then(() => { notify('已合并'); void reload(); }).catch((reason: Error) => notify(reason.message))}>合并</button></>}
          <button type="button" className="btn ghost" disabled={!group} onClick={() => group && void request('/api/admin/library/duplicates', { method: 'POST', body: JSON.stringify({ action: 'ignore', ids: group.tracks.map((track) => track.id), keepId: group.tracks[0].id }) }).then(() => { notify('已忽略这组'); void reload(); }).catch((reason: Error) => notify(reason.message))}>忽略这组</button>
        </div>
      </div>
      {phase === 'error' ? <div className="errbox"><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></div> : null}
      {phase === 'ready' && !group ? <div className="empty"><b>没有重复歌曲</b></div> : null}
      {group ? (
        <>
          <div className="compare">
            {group.tracks.slice(0, 2).map((track, trackIndex) => (
              <div key={track.id} className="cmp">
                <Cover id={track.id} src={track.coverSrc} hasCover={track.hasCover} label={track.title} size={64} />
                <b>{track.title}</b>
                {trackIndex === 0 ? <span className="tag warn">{isPhoneApp() ? '第一首' : '推荐 · 音质更高'}</span> : null}
                <span className="meta">{[track.filePath?.split('.').pop()?.toUpperCase(), track.bitrate ? `${track.bitrate} kbps` : '', track.fileSize ? fileBytes(track.fileSize) : ''].filter(Boolean).join(' · ')}</span>
                {track.filePath ? <span className="path">{track.filePath}</span> : null}
                <span className="same">时长 {clock(track.durationMs)}</span>
                <button type="button" className={trackIndex === 0 ? 'btn gold' : 'btn ghost'} onClick={() => void request('/api/admin/library/duplicates', { method: 'POST', body: JSON.stringify({ action: 'keep', ids: group.tracks.map((item) => item.id), keepId: track.id }) }).then(() => { notify('已保留一首'); void reload(); }).catch((reason: Error) => notify(reason.message))}>保留这首</button>
              </div>
            ))}
          </div>
          <p className="sub">没保留的那首只移出库，不删除文件。</p>
        </>
      ) : null}
    </div>
  );
}

function Failures({ go, notify }: { go: (page: Page) => void; notify: (text: string) => void }) {
  const { phase, data, error, reload } = useLoad(() => request<{ failures: { filePath: string; reason: string }[] }>('/api/admin/library/failures'), []);
  const rows = data?.failures ?? [];
  return (
    <div className="page">
      <p className="crumb"><button type="button" className="link" onClick={() => go('library')}><b>歌曲库</b></button> / 扫描失败</p>
      <div className="head"><div><h1>扫描失败</h1><p>{phase === 'ready' ? rows.length + (isPhoneApp() ? ' 个文件无法读取。' : ' 个文件没有读入曲库。') : ''}</p></div>
        <button type="button" className="btn gold" onClick={() => void request('/api/admin/library/scan', { method: 'POST', body: '{}' }).then((result) => {
        const body = result as { failed?: number } | undefined;
        notify(isPhoneApp() ? '已重新扫描，失败 ' + (body?.failed ?? 0) + ' 个' : '已重新扫描');
        void reload();
      }).catch((reason: Error) => notify(reason.message))}>全部重试</button>
      </div>
      {phase === 'loading' ? <p className="sub">正在加载</p> : null}
      {phase === 'error' ? <div className="errbox"><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></div> : null}
      {phase === 'ready' && rows.length === 0 ? <div className="empty"><b>没有失败的文件</b></div> : null}
      {rows.length > 0 ? (
        <table><thead><tr><th>文件</th><th>原因</th><th /></tr></thead><tbody>
          {rows.map((row) => (
            <tr key={row.filePath}><td>{row.filePath.split(/[/\\]/).pop()}<div className="faint">{row.filePath}</div></td><td>{row.reason}</td>
              <td><button type="button" className="btn tiny ghost" onClick={() => void request('/api/admin/library/scan', { method: 'POST', body: '{}' }).then(() => reload()).catch((reason: Error) => notify(reason.message))}>重试</button> {isPhoneApp() ? <span className="faint">打开文件夹：暂不支持</span> : <button type="button" className="btn tiny ghost" onClick={() => void window.feimaoDesktop?.showItem?.(row.filePath)}>打开所在文件夹</button>}</td>
            </tr>
          ))}
        </tbody></table>
      ) : null}
    </div>
  );
}

function Playlists({ go, notify }: { go: (page: Page, id?: string) => void; notify: (text: string, undo?: () => void) => void }) {
  const { phase, data, error, reload } = useLoad(() => request<{ playlists: PlaylistRow[] }>('/api/admin/playlists'), []);
  const [menu, setMenu] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const lists = data?.playlists ?? [];
  function drop(index: number) {
    if (drag === null || drag === index) return;
    const next = lists.slice();
    const [item] = next.splice(drag, 1);
    next.splice(index, 0, item);
    setDrag(null);
    void request('/api/admin/playlists/reorder', { method: 'POST', body: JSON.stringify({ ids: next.map((list) => list.id) }) }).then(() => reload());
  }
  function remove(list: PlaylistRow) {
    setMenu(null);
    void request(`/api/admin/playlists/${list.id}`, { method: 'DELETE' }).then(() => {
      notify(`已删除「${list.name}」`, () => { void request(`/api/admin/playlists/${list.id}/undo`, { method: 'POST', body: '{}' }).then(() => reload()); });
      void reload();
    });
  }
  return (
    <div className="page">
      <div className="head">
        <div><h1>歌单</h1><p className="d-only">点进歌单可以排序和加减歌曲。</p></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn tiny ghost m-only">排序</button>
          <button type="button" className="btn gold d-only" onClick={() => { setCreating(true); setName(''); }}>新建歌单</button>
          <button type="button" className="btn tiny gold m-only" onClick={() => { setCreating(true); setName(''); }}>新建</button>
        </div>
      </div>
      {phase === 'loading' ? <p className="sub">正在加载</p> : null}
      {phase === 'error' ? <div className="errbox"><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></div> : null}
      {phase === 'ready' && lists.length === 0 ? <div className="empty"><b>还没有歌单</b></div> : null}
      {lists.length > 0 ? (
        <>
          <table className="d-only"><thead><tr><th>歌单</th><th className="num">歌曲</th><th /></tr></thead><tbody>
            {lists.map((list, index) => (
              <tr key={list.id} onDragOver={(event) => event.preventDefault()} onDrop={() => drop(index)}>
                <td><div className="who"><span draggable onDragStart={() => setDrag(index)}><Grip /></span><Cover label={list.name} size={40} /><button type="button" className="link" onClick={() => go('playlist', list.id)}>{list.name}</button></div></td>
                <td className="num">{list.trackCount}</td>
                <td className="menu-cell" style={{ position: 'relative' }}><button type="button" className="btn tiny ghost" onClick={() => setMenu(menu === list.id ? null : list.id)}><More /></button>
                  {menu === list.id ? <div className="menu" style={{ right: 12, top: 40 }}><button type="button" onClick={() => { const next = window.prompt('新的歌单名', list.name); if (next) void request(`/api/admin/playlists/${list.id}`, { method: 'PATCH', body: JSON.stringify({ name: next }) }).then(() => reload()); setMenu(null); }}>重命名</button><button type="button" className="danger" onClick={() => remove(list)}>删除</button></div> : null}
                </td>
              </tr>
            ))}
          </tbody></table>
          <div className="m-only">
            {lists.map((list, index) => (
              <div key={list.id} className="plist" draggable onDragStart={() => setDrag(index)} onDragOver={(event) => event.preventDefault()} onDrop={() => drop(index)}>
                <Cover label={list.name} size={56} />
                <button type="button" className="link" style={{ textAlign: 'left' }} onClick={() => go('playlist', list.id)}><b style={{ display: 'block' }}>{list.name}</b><small>{list.trackCount} 首</small></button>
                <span><Grip6 /></span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      {creating ? (
        <div className="modal-mask"><div className="modal" role="dialog"><h2>新建歌单</h2>
          <label className="field" style={{ marginTop: 12 }}>名称<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <div className="actions"><button type="button" className="btn ghost" onClick={() => setCreating(false)}>取消</button>
            <button type="button" className="btn gold" onClick={() => void request('/api/admin/playlists', { method: 'POST', body: JSON.stringify({ name }) }).then(() => { setCreating(false); notify('已新建'); void reload(); }).catch((reason: Error) => notify(reason.message))}>新建</button>
          </div>
        </div></div>
      ) : null}
    </div>
  );
}

function PlaylistDetail({ id, go, notify }: { id: string; go: (page: Page, id?: string) => void; notify: (text: string, undo?: () => void) => void }) {
  const { phase, data, error, reload } = useLoad(() => request<{ playlist: { id: string; name: string; tracks: { id: string; title: string; artist: string; durationMs: number }[] } }>(`/api/admin/playlists/${id}`), [id]);
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const playlist = data?.playlist;
  const trackIds = playlist?.tracks.map((track) => track.id) ?? [];
  const allOn = trackIds.length > 0 && trackIds.every((trackId) => picked.includes(trackId));
  const mixed = picked.length > 0 && !allOn;
  return (
    <div className="page">
      <p className="crumb"><button type="button" className="link" onClick={() => go('playlists')}><b>歌单</b></button> / {playlist?.name || ''}</p>
      <div className="head">
        <div><h1>{playlist?.name || '歌单'}</h1><p>{playlist?.tracks.length ?? 0} 首</p></div>
        <div style={{ display: 'flex', gap: 8, position: 'relative' }}>
          <button type="button" className="btn tiny ghost" onClick={() => setMenu((value) => !value)}><More /></button>
          {menu ? <div className="menu" style={{ right: 0, top: 36 }}><button type="button" onClick={() => { const next = window.prompt('新的歌单名', playlist?.name || ''); if (next) void request(`/api/admin/playlists/${id}`, { method: 'PATCH', body: JSON.stringify({ name: next }) }).then(() => reload()); setMenu(false); }}>重命名</button><button type="button" className="danger" onClick={() => { setMenu(false); void request(`/api/admin/playlists/${id}`, { method: 'DELETE' }).then(() => { notify(`已删除「${playlist?.name || ''}」`, () => { void request(`/api/admin/playlists/${id}/undo`, { method: 'POST', body: '{}' }).then(() => go('playlist', id)); }); go('playlists'); }); }}>删除歌单</button></div> : null}
          <button type="button" className="btn gold" onClick={() => go('library')}>添加歌曲</button>
        </div>
      </div>
      {phase === 'error' ? <div className="errbox"><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></div> : null}
      {playlist && playlist.tracks.length === 0 ? <div className="empty"><b>歌单是空的</b></div> : null}
      {playlist && playlist.tracks.length > 0 ? (
        <table><thead><tr><th className="check"><button type="button" style={{ border: 0, background: 'transparent' }} onClick={() => setPicked(allOn ? [] : trackIds)}><Cb state={allOn ? 'on' : mixed ? 'mixed' : ''} /></button></th><th>歌曲</th><th>歌手</th><th className="num">时长</th><th /></tr></thead><tbody>
          {playlist.tracks.map((track) => (
            <tr key={track.id}>
              <td className="check"><button type="button" style={{ border: 0, background: 'transparent' }} onClick={() => setPicked((current) => current.includes(track.id) ? current.filter((item) => item !== track.id) : [...current, track.id])}><Cb state={picked.includes(track.id) ? 'on' : ''} /></button></td>
              <td><div className="who"><Grip /><Cover label={track.title} />{track.title}</div></td>
              <td>{track.artist}</td>
              <td className="num">{clock(track.durationMs)}</td>
              <td className="act"><span className="row-actions peek"><button type="button" className="btn tiny ghost" onClick={() => void request(`/api/admin/playlists/${id}/tracks/remove`, { method: 'POST', body: JSON.stringify({ ids: [track.id] }) }).then(() => reload())}>移出</button></span></td>
            </tr>
          ))}
        </tbody></table>
      ) : null}
    </div>
  );
}

function sessionWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
  const start = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(date)) / 86400000);
  if (days <= 0) return `今天 ${time}`;
  if (days === 1) return `昨天 ${time}`;
  return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

function Access({ notify, shownUrl, onLan, mobile }: { notify: (text: string) => void; shownUrl: string; onLan: (on: boolean) => void; mobile: boolean }) {
  const { phase, data, error, reload } = useLoad(() => request<{ lanEnabled: boolean; hasPassword: boolean; port: number; localUrl: string; lanUrls: string[]; sessions: { id: string; label: string; createdAt: string }[] }>('/api/admin/access'), []);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [qr, setQr] = useState('');
  useEffect(() => { if (data) { onLan(data.lanEnabled); if (data.lanUrls[0]) void QRCode.toDataURL(data.lanUrls[0], { margin: 1, width: 132 }).then(setQr); } }, [data, onLan]);
  if (phase !== 'ready' || !data) return <div className="page"><div className="errbox">{phase === 'loading' ? <p>正在加载</p> : <><p>{error}</p><button type="button" className="btn gold" onClick={() => void reload()}>重试</button></>}</div></div>;
  const entryUrl = `http://127.0.0.1:${data.port}/admin`;
  const lanUrl = data.lanUrls[0] || entryUrl;
  const tooShort = password.trim().length > 0 && password.trim().length < 8;
  const mismatch = again.length > 0 && again !== password;
  const passwordOk = password.trim().length >= 8 && password === again;
  return (
    <div className="page">
      {mobile ? (
        <>
          <h1 style={{ fontSize: 24, fontWeight: 600 }}>访问与安全</h1>
          <div className="switch-row" style={{ marginTop: 16 }}><b style={{ fontSize: 18, fontWeight: 600 }}>局域网访问</b><button type="button" className={data.lanEnabled ? 'switch on' : 'switch'} onClick={() => data.lanEnabled ? void request('/api/admin/access/lan', { method: 'POST', body: JSON.stringify({ enabled: false }) }).then(() => reload()) : setStep(data.hasPassword ? 2 : 1)}><i /></button></div>
          <p className="url" style={{ margin: '12px 0' }}>{data.lanEnabled ? lanUrl : entryUrl}</p>
          <button type="button" className="btn ghost tiny" onClick={() => void navigator.clipboard.writeText(data.lanEnabled ? lanUrl : entryUrl).then(() => notify('已复制'))}>复制</button>
          <div className="panel">
            {(data.sessions.length ? data.sessions : [{ id: 'local', label: '这台电脑', createdAt: '' }]).map((session) => (
              <div key={session.id} className="rowline"><div><b style={{ fontSize: 14 }}>{session.label}</b>{session.id !== 'local' ? <div className="faint">{session.createdAt}</div> : null}</div>{session.id !== 'local' ? <button type="button" className="btn tiny ghost" onClick={() => void request(`/api/admin/access/sessions/${session.id}`, { method: 'DELETE' }).then(() => reload())}>踢下线</button> : <span className="faint">刚刚</span>}</div>
            ))}
          </div>
        </>
      ) : null}
      <div className={mobile ? 'd-only' : undefined}>
      <div className="head"><div><h1>访问与安全</h1><p>{data.lanEnabled ? '局域网访问已开启。' : '默认只在这台电脑上打开。'}</p></div></div>
      {data.lanEnabled ? (
        <section className="panel" style={{ marginTop: 0, display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', gap: 20 }}>
          {qr ? <img className="qr" alt="局域网地址二维码" src={qr} style={{ flex: 'none' }} /> : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <span className="status"><i className="dot warn" />局域网访问已开启</span>
            <p className="sub">{lanUrl}</p>
            <div className="tools">
              <button type="button" className="btn ghost tiny" onClick={() => void navigator.clipboard.writeText(lanUrl).then(() => notify('已复制'))}>复制</button>
              <button type="button" className="btn ghost tiny" onClick={() => { if (window.feimaoDesktop?.openExternal) void window.feimaoDesktop.openExternal(lanUrl); else window.open(lanUrl, '_blank'); }}>在浏览器打开</button>
            </div>
            <div className="switch-row beside"><span>局域网访问</span><button type="button" className="switch on" onClick={() => void request('/api/admin/access/lan', { method: 'POST', body: JSON.stringify({ enabled: false }) }).then(() => reload())}><i /></button></div>
          </div>
        </section>
      ) : (
        <section className="panel" style={{ marginTop: 0 }}>
          <div className="switch-row"><div><b>允许局域网访问</b><div className="faint">关闭</div></div><button type="button" className="switch" onClick={() => setStep(data.hasPassword ? 2 : 1)}><i /></button></div>
          <div className="rowline"><span>本机地址</span><span className="url">{entryUrl}</span></div>
          <div className="rowline"><span>端口</span><span>{data.port}</span></div>
          <p className="sub">这个端口可以使用。</p>
          <button type="button" className="btn ghost tiny fit" style={{ marginTop: 8 }} onClick={() => setStep(1)}>设置密码</button>
        </section>
      )}
      <section className="panel">
        <h2>已登录的设备</h2>
        {data.lanEnabled ? <div className="rowline"><span>这台电脑 · 本机</span><button type="button" className="btn tiny ghost">删除</button></div> : <div className="rowline"><span>这台电脑</span><span className="faint">刚刚</span></div>}
        {data.lanEnabled ? data.sessions.map((session) => (
          <div key={session.id} className="rowline"><span>{session.label}</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}><span className="faint">{sessionWhen(session.createdAt)}</span><button type="button" className="btn tiny danger" onClick={() => void request(`/api/admin/access/sessions/${session.id}`, { method: 'DELETE' }).then(() => reload())}>踢下线</button></span></div>
        )) : null}
      </section>
      </div>
      {step === 1 ? (
        <div className="modal-mask"><div className="modal" role="dialog">
          <p className="faint">第 1 步，共 2 步</p><h2>设置局域网密码</h2>
          <label className="field" style={{ marginTop: 16 }}>密码<span className="box"><input type={show ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="x" aria-label={show ? '藏' : '看'} onClick={() => setShow((value) => !value)}><Eye off={show} /></button></span>{tooShort ? <span className="errtext">至少 8 位</span> : null}</label>
          <label className="field" style={{ marginTop: 16 }}>再输入一次<span className="box"><input type={show ? 'text' : 'password'} value={again} onChange={(event) => setAgain(event.target.value)} /><button type="button" className="x" aria-label={show ? '藏' : '看'} onClick={() => setShow((value) => !value)}><Eye off={show} /></button></span>{mismatch ? <span className="errtext">两次输入不一致</span> : null}</label>
          <div className="actions"><button type="button" className="btn ghost" onClick={() => setStep(0)}>取消</button><button type="button" className={passwordOk ? 'btn gold' : 'btn off'} disabled={!passwordOk} onClick={() => setStep(2)}>下一步</button></div>
        </div></div>
      ) : null}
      {step === 2 ? (
        <div className="modal-mask"><div className="modal" role="dialog">
          <p className="faint">第 2 步，共 2 步</p><h2>只在可信网络使用</h2>
          <p>局域网访问没有加密。请只在你信任的网络里打开，不要暴露到公网。</p>
          <div className="actions"><button type="button" className="btn ghost" onClick={() => setStep(data.hasPassword ? 0 : 1)}>返回</button>
            <button type="button" className="btn gold" onClick={() => void request('/api/admin/access/lan', { method: 'POST', body: JSON.stringify({ enabled: true, password: password || undefined }) }).then(() => { setStep(0); notify('局域网访问已开启'); void reload(); }).catch((reason: Error) => notify(reason.message))}>我了解，开启</button>
          </div>
        </div></div>
      ) : null}
    </div>
  );
}

function Login({ onDone, lockedText }: { onDone: () => void; lockedText: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(lockedText.includes('锁定') ? '已锁定 5 分钟。' : '');
  const [show, setShow] = useState(false);
  const locked = error.includes('锁定');
  return (
    <div className="admin" style={{ display: 'grid', placeItems: 'center' }}>
      <div className="modal" style={{ width: 380 }}>
        <div className="brand"><img className="logo" src="/icons/icon-32.png" alt="" /><strong>Afterglow</strong></div>
        <h2 style={{ marginTop: 8 }}>{lockedText && !error.includes('锁定') && !error.includes('密码') ? '无法打开' : '登录管理后台'}</h2>
        {lockedText && !error.includes('密码') && !error.includes('锁定') ? <p className="sub">在Afterglow里打开设置，点「管理后台」。</p> : (
          <>
            {locked ? <p className="sub">{error}</p> : null}
            <label className="field" style={{ marginTop: 14 }}>密码<span className={locked ? 'box off' : 'box'}><input type={show ? 'text' : 'password'} value={password} disabled={locked} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="x" aria-label={show ? '藏' : '看'} onClick={() => setShow((value) => !value)}><Eye off={show} /></button></span>{error && !locked ? <span className="errtext">{error}</span> : null}</label>
            {!locked ? <p className="sub">忘记密码？在电脑上的Afterglow里重设</p> : null}
            <button type="button" className={locked ? 'btn off' : 'btn gold'} style={{ width: '100%', marginTop: 16 }} disabled={locked} onClick={() => {
              void request('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) }).then(() => onDone()).catch((reason: Error) => setError(reason.message));
            }}>{locked ? '请稍后再试' : '登录'}</button>
          </>
        )}
      </div>
    </div>
  );
}
