import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/** 《音源接入操作指南》：暗房玻璃弹窗。 */
export function SourceHelpModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="dialog-backdrop ag-help-backdrop" onClick={onClose}>
      <div
        className="dialog help-panel ag-help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ag-help-head">
          <div>
            <p className="ag-help-eyebrow">AFTERGLOW · SOURCE GUIDE</p>
            <h2 id="help-title">音源接入操作指南</h2>
          </div>
          <button type="button" className="ag-help-close" aria-label="关闭指南" onClick={onClose}>×</button>
        </header>

        <section className="ag-help-block">
          <h3><i>01</i>核心原理</h3>
          <p>Afterglow 本身不内置曲库，也不做任何破解或会员绕过。它通过你填写的<b>自建 HTTP 音源接口</b>来搜歌、播放、获取歌词和封面，所有请求只发往你自己的地址。</p>
        </section>

        <section className="ag-help-block">
          <h3><i>02</i>三步快速接入</h3>
          <ol className="ag-help-steps">
            <li><b>准备自建接口</b><span>在自己的电脑或服务器上运行网易云 / 酷狗兼容的开源 API 服务，得到一个根地址，例如 <code>http://127.0.0.1:3000</code>。</span></li>
            <li><b>一键保存为音源</b><span>在「自建平台一键接入」里选择网易云或酷狗，填入接口地址和可选的 UID / Cookie，点「一键保存为音源」。</span></li>
            <li><b>测试或同步歌单</b><span>点「测试连通」确认能搜到歌；或点「读取账号与歌单」，把你的头像、昵称和歌单同步进 Afterglow。</span></li>
          </ol>
        </section>

        <section className="ag-help-block">
          <h3><i>03</i>UID 与 Cookie</h3>
          <p>只同步<b>公开歌单</b>时，填用户 UID 即可。要读取「我喜欢」等私密歌单，需要填写你自己账号的 Cookie。Cookie 只保存在本机，并只发送给你填写的自建接口。</p>
        </section>

        <section className="ag-help-block">
          <h3><i>04</i>JSON 导入导出</h3>
          <p>在「新建音源 → 导入 JSON」里可以导入以前导出的音源配置；也可以在高级 / 手动填写里自行配置字段位置，再导出成 JSON 备份或分享。</p>
        </section>

        <section className="ag-help-block">
          <h3><i>05</i>常见排查</h3>
          <ul className="ag-help-list">
            <li>地址必须以 <code>http://</code> 或 <code>https://</code> 开头，且不要带解锁类路径。</li>
            <li>用手机访问电脑上的自建接口时，把 <code>127.0.0.1</code> 换成电脑的局域网 IP（如 <code>192.168.x.x</code>），并保证手机和电脑在同一 Wi-Fi。</li>
            <li>提示连不上时，先在浏览器里打开接口地址，确认服务已经启动、端口没有被占用。</li>
            <li>提示需要登录时，检查 Cookie 是否复制完整、是否已经过期。</li>
          </ul>
        </section>

        <footer className="ag-help-foot">
          <button type="button" className="primary-button" onClick={onClose}>我知道了</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

export function SourceHelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ag-help-btn" aria-label="音源接入操作指南" title="音源接入操作指南" onClick={onClick}>
      ?
    </button>
  );
}
