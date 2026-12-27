import { useEffect, useState } from 'react';

/** 第一次关窗。记住之后，下次按这个选择收起或退出。 */
export function ClosePrompt() {
  const [open, setOpen] = useState(false);
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    const syncHash = () => {
      if (location.hash === '#close') setOpen(true);
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    const stop = window.feimaoDesktop?.onClosePrompt?.(() => {
      setRemember(false);
      setOpen(true);
    });
    return () => {
      window.removeEventListener('hashchange', syncHash);
      stop?.();
    };
  }, []);
  if (!open) return null;
  function choose(action: 'tray' | 'quit') {
    setOpen(false);
    void window.feimaoDesktop?.chooseClose?.(action, remember);
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,38,38,.32)', display: 'grid', placeItems: 'center', zIndex: 80 }}>
      <div role="dialog" style={{ width: 460, maxWidth: 'calc(100% - 32px)', background: 'rgba(246,253,252,.62)', color: '#0f2626', borderRadius: 16, padding: 22, boxShadow: '0 24px 60px rgba(15,80,76,.16), inset 0 1px 0 rgba(255,255,255,.55)', border: '1px solid rgba(255,255,255,.84)', backdropFilter: 'blur(32px) saturate(1.4)', WebkitBackdropFilter: 'blur(32px) saturate(1.4)' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>关闭窗口</h2>
        <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.55, color: '#526b6a' }}>可以收到托盘里继续播放，也可以现在退出。</p>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 18 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: 13, color: '#526b6a', whiteSpace: 'nowrap', flexShrink: 0 }}>
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            记住我的选择
          </label>
          <span style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button type="button" onClick={() => choose('quit')} style={{ height: 36, borderRadius: 999, border: '1px solid rgba(255,255,255,.86)', background: 'rgba(246,253,252,.52)', color: '#0f2626', padding: '0 14px', whiteSpace: 'nowrap', flexShrink: 0, backdropFilter: 'blur(14px) saturate(1.3)', WebkitBackdropFilter: 'blur(14px) saturate(1.3)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.62), 0 6px 16px rgba(15,80,76,.08)' }}>退出 Afterglow</button>
            <button type="button" onClick={() => choose('tray')} style={{ height: 36, borderRadius: 999, border: '1px solid rgba(255,255,255,.58)', background: 'linear-gradient(180deg, rgba(62,206,194,.90), rgba(13,148,136,.84))', color: '#ffffff', fontWeight: 600, padding: '0 14px', whiteSpace: 'nowrap', flexShrink: 0, backdropFilter: 'blur(16px) saturate(1.35)', WebkitBackdropFilter: 'blur(16px) saturate(1.35)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.48), 0 8px 18px rgba(13,148,136,.18)' }}>最小化到托盘</button>
          </span>
        </div>
      </div>
    </div>
  );
}
