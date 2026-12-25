import fs from 'node:fs';

const logo = `<img class="logo" src="assets/icon-32.png" alt="">`;
const ico = (d, size = 16) => `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const prev = ico('<path d="M3.5 3v10M13 3.5 6.5 8 13 12.5V3.5z"/>');
const next = ico('<path d="M12.5 3v10M3 3.5 9.5 8 3 12.5V3.5z"/>');
const pause = ico('<path d="M5 3.5v9M11 3.5v9"/>');
const play = ico('<path d="M5 3.5v9l8-4.5-8-4.5z"/>');
const heart = ico('<path d="M8 13s-4.5-2.7-4.5-5.4A2.4 2.4 0 0 1 8 6a2.4 2.4 0 0 1 4.5 1.6C12.5 10.3 8 13 8 13z"/>');
const more = `<svg class="ico" viewBox="0 0 16 16"><circle cx="3.2" cy="8" r="1.15" fill="currentColor"/><circle cx="8" cy="8" r="1.15" fill="currentColor"/><circle cx="12.8" cy="8" r="1.15" fill="currentColor"/></svg>`;
const grip = ico('<path d="M4 4h8M4 8h8M4 12h8"/>');
const arrow = ico('<path d="M6 4l4 4-4 4"/>', 14);
const chev = (on) => `<svg width="10" height="10" viewBox="0 0 16 16" style="vertical-align:middle;margin-left:4px"><path d="M4 6l4 4 4-4" fill="none" stroke="${on ? '#f2c27b' : 'rgba(255,255,255,.4)'}" stroke-width="1.6"/></svg>`;
const eye = ico('<path d="M1.5 8S4 4 8 4s6.5 4 6.5 4S12 12 8 12 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.6"/>');
const cb = (state = '') => `<i class="cb ${state}"></i>`;
const cover = (n, size) => `<i class="cover art${n}"${size ? ` style="width:${size}px;height:${size}px;border-radius:8px"` : ''}></i>`;
const up = ico('<path d="M8 12V4M5 7l3-3 3 3"/>');
const down = ico('<path d="M8 4v8M5 9l3 3 3-3"/>');
const closeIco = ico('<path d="M4 4l8 8M12 4L4 12"/>');

const NAV = ['概览', '音源', '歌曲库', '歌单', '访问与安全'];
function nav(active, lan = false) {
  return `<nav class="nav"><div class="brand">${logo}<div><strong>飞猫音乐</strong><small>管理后台</small></div></div>${NAV.map((name) => `<a class="${name === active ? 'on' : ''}">${name}</a>`).join('')}${lan ? '<div class="lan-on">局域网访问已开启</div>' : ''}</nav>`;
}
function top(url) {
  return `<div class="topbar"><span class="url">${url}</span><div class="top-actions"><button class="btn ghost tiny">复制</button><button class="btn ghost tiny">在浏览器打开</button></div></div>`;
}
function desk(active, url, body, { lan = false, klass = '' } = {}) {
  return `<div class="desk ${klass}">${nav(active, lan)}<div class="work" style="position:relative">${top(url)}${body}</div></div>`;
}
function phone(active, body) {
  return `<div class="phone" style="position:relative"><div class="clock"><span>9:41</span><span></span></div><div class="seg">${NAV.map((name) => `<span class="${name === active ? 'on' : ''}">${name}</span>`).join('')}</div>${body}</div>`;
}
function fig(id, frame, caption) {
  return `<figure class="shot" id="${id}">${frame}<figcaption>${caption}</figcaption></figure>`;
}

const shots = [];

shots.push(fig('overview-desktop', desk('概览', 'http://127.0.0.1:41234/admin', `
<div class="page"><div class="head"><div><h1>概览</h1><p>这台设备上的曲库、歌单和缓存。</p></div></div>
<div class="stats"><div class="stat"><b>1,284</b><span>歌曲</span></div><div class="stat"><b>6</b><span>歌单</span></div><div class="stat"><b>2 / 3</b><span>音源可用</span></div><div class="stat"><b>186 MB</b><span>缓存</span></div></div>
<div class="panel"><h2>缓存</h2><div class="rowline"><span>封面</span><span>42 MB</span></div><div class="rowline"><span>歌词</span><span>8 MB</span></div><div class="rowline"><span>音频</span><span>136 MB</span></div><div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn ghost">清理缓存</button></div></div>
<div class="panel"><h2>音源状态</h2>
<div class="rowline"><span class="status"><i class="dot ok"></i>本地音乐</span><span>正常 ${arrow}</span></div>
<div class="rowline"><span class="status"><i class="dot ok"></i>晚风电台</span><span>正常 ${arrow}</span></div>
<div class="rowline"><span class="status"><i class="dot idle"></i>旧接口</span><span>已停用 ${arrow}</span></div>
</div></div>`), '电脑概览：统计卡、分类缓存，音源行是状态文字加箭头。'));

shots.push(fig('clear-cache-confirm', desk('概览', 'http://127.0.0.1:41234/admin', `<div class="page"><div class="head"><div><h1>概览</h1></div></div></div>
<div class="modal-mask"><div class="modal" style="width:440px"><div style="display:flex;justify-content:space-between"><h2>清理缓存</h2><button class="x">${closeIco}</button></div>
<div class="switch-row" style="margin-top:14px"><span>${cb('on')} 封面</span><span>42 MB</span></div>
<div class="switch-row"><span>${cb('on')} 歌词</span><span>8 MB</span></div>
<div class="switch-row"><span>${cb('')} 音频</span><span>136 MB</span></div>
<div class="actions"><button class="btn ghost">取消</button><button class="btn gold">清理</button></div></div></div>`), '按类别勾选要清的缓存，确认后才会清理。'));

shots.push(fig('clear-cache-done', desk('概览', 'http://127.0.0.1:41234/admin', `<div class="page"><div class="head"><div><h1>概览</h1><p>缓存已更新。</p></div></div>
<div class="stats"><div class="stat"><b>1,284</b><span>歌曲</span></div><div class="stat"><b>6</b><span>歌单</span></div><div class="stat"><b>2 / 3</b><span>音源可用</span></div><div class="stat"><b>136 MB</b><span>缓存</span></div></div>
<div class="panel"><div class="rowline"><span>封面</span><span>0 MB</span></div><div class="rowline"><span>歌词</span><span>0 MB</span></div><div class="rowline"><span>音频</span><span>136 MB</span></div></div></div>
<div class="toast">已释放 50 MB</div>`), '清理结束后提示释放了多少空间。'));

shots.push(fig('sources-desktop', desk('音源', 'http://127.0.0.1:41234/admin/sources', `
<div class="page"><div class="head"><div><h1>音源</h1><p>启用、测试和导入。</p></div><div style="display:flex;gap:8px"><button class="btn ghost">全部测试</button><button class="btn gold">新增音源</button></div></div>
<table><thead><tr><th>名称</th><th>状态</th><th class="num">搜索</th><th class="num">播放地址</th><th class="num">歌词</th><th></th><th></th></tr></thead><tbody>
<tr><td>本地音乐</td><td><span class="status"><i class="dot ok"></i>已启用</span></td><td class="num">本机</td><td class="num">本机</td><td class="num">本机</td><td><button class="btn tiny ghost">测试</button></td><td><button class="switch on" type="button"><i></i></button></td></tr>
<tr class="hover"><td>晚风电台</td><td><span class="status"><i class="dot ok"></i>已启用</span></td><td class="num">42 ms</td><td class="num">118 ms</td><td class="num" style="color:#e5604d">失败</td><td><button class="btn tiny ghost">测试</button></td><td style="display:flex;gap:8px;align-items:center;height:48px"><button class="btn tiny ghost">编辑</button><button class="switch on" type="button"><i></i></button></td></tr>
<tr class="dim"><td>旧接口</td><td><span class="status"><i class="dot idle"></i>已停用</span></td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td><button class="btn tiny ghost">测试</button></td><td style="display:flex;gap:8px;align-items:center;height:48px"><button class="btn tiny ghost">编辑</button><button class="switch" type="button"><i></i></button></td></tr>
</tbody></table></div>
<div class="modal-mask"><div class="modal" style="width:520px"><div style="display:flex;justify-content:space-between"><h2>导入预览</h2><button class="x">${closeIco}</button></div>
<p class="sub">sources.json · 新增 2 个，同名 1 个</p>
<div class="rowline"><span>港口夜航</span><span class="tag solid">新增</span></div>
<div class="rowline"><span>窗台电台</span><span class="tag solid">新增</span></div>
<div class="rowline"><span>晚风电台</span><span style="display:flex;gap:6px"><button class="btn tiny ghost">覆盖</button><button class="btn tiny ghost">跳过</button><button class="btn tiny ghost">重命名</button></span></div>
<div class="actions"><button class="btn ghost">取消</button><button class="btn gold">确认导入</button></div></div></div>`), '电脑音源：每行可测试和开关；停用行变淡。导入前逐条确认同名处理。'));

shots.push(fig('source-edit', desk('音源', 'http://127.0.0.1:41234/admin/sources/edit', `
<div class="page" style="max-width:640px"><div class="head"><div><h1>编辑音源</h1><p>晚风电台</p></div><button class="btn gold">保存</button></div>
<label class="field">名称<input value="晚风电台"/></label>
<label class="field" style="margin-top:12px">根地址<input value="https://radio.example"/></label>
<label class="field" style="margin-top:12px">搜索路径<input value="/search"/></label>
<div class="switch-row" style="margin-top:16px"><span>启用</span><button class="switch on" type="button"><i></i></button></div>
<div class="panel"><h2>测试结果</h2>
<div class="rowline"><span class="status"><i class="dot ok"></i>搜索</span><span>42 ms</span></div>
<div class="rowline"><span class="status"><i class="dot ok"></i>播放地址</span><span>118 ms</span></div>
<div class="rowline"><span class="status"><i class="dot bad"></i>歌词</span><span style="color:#e5604d">失败</span></div>
<button class="btn ghost" style="margin-top:8px">重新测试</button></div></div>`), '编辑音源的表单，以及搜索、播放地址、歌词三项测试结果。'));

const song = (art, title, artist, album, time, extra, hover = false, sel = '') => `<tr class="${hover ? 'hover' : ''} ${sel}"><td class="check">${cb(sel ? 'on' : '')}</td><td><div class="who">${cover(art)}${title}</div></td><td>${artist}</td><td>${album}</td><td class="num">${time}</td><td>${extra}</td><td class="row-actions"><button class="btn tiny ghost">编辑</button><button class="btn tiny ghost">${more}</button></td></tr>`;

shots.push(fig('library-desktop', desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `
<div class="page"><div class="head"><div><h1>歌曲库</h1><p>只扫描你选过的文件夹。</p></div><button class="btn gold">扫描文件夹</button></div>
<div class="panel" style="margin-top:0;margin-bottom:12px"><div class="rowline"><span>增量扫描 · D:\\Music</span><span>已扫描 420 · 新增 12 · <button class="btn tiny ghost">失败 2</button></span></div><div class="progress"><i></i></div></div>
<div class="tools"><input class="search" placeholder="搜索歌名或歌手"/><span style="margin-left:auto" class="faint">共 1,284 首</span></div>
<table><thead><tr><th class="check">${cb()}</th><th>歌曲 ${chev(true)}</th><th>歌手 ${chev(false)}</th><th>专辑</th><th class="num">时长 ${chev(false)}</th><th>重复</th><th></th></tr></thead><tbody>
${song(1, '窗边的晚霞', '阿晚', '试听', '0:42', '—')}
${song(2, '晚风邮局', '林小北', '城市夜航', '3:12', '<span class="tag warn">疑似</span>', true)}
${song(3, '晚风邮局', '林小北', '单曲', '3:13', '<span class="tag warn">疑似</span>')}
${song(4, '橘猫步进', '飞猫室内乐', '窗台', '2:40', '<span class="tag solid">确定</span>')}
${song(5, '雨停在星期二', '阿晚', '试听', '2:58', '—')}
</tbody></table></div>`), '电脑歌曲库：可排序的表头、悬停出编辑，失败数和重复标签都可以点开。'));

shots.push(fig('library-batch-desktop', desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `
<div class="page"><div class="head"><div><h1>歌曲库</h1><p>已选 3 首。</p></div></div>
<div class="batch"><strong>已选 3 首</strong><button class="btn ghost tiny">加到歌单</button><button class="btn danger tiny">移出库</button><button class="btn ghost tiny">取消</button></div>
<table><thead><tr><th class="check">${cb('mixed')}</th><th>歌曲</th><th>歌手</th><th>专辑</th><th class="num">时长</th></tr></thead><tbody>
<tr class="sel"><td class="check">${cb('on')}</td><td><div class="who">${cover(1)}窗边的晚霞</div></td><td>阿晚</td><td>试听</td><td class="num">0:42</td></tr>
<tr class="sel"><td class="check">${cb('on')}</td><td><div class="who">${cover(2)}晚风邮局</div></td><td>林小北</td><td>城市夜航</td><td class="num">3:12</td></tr>
<tr><td class="check">${cb()}</td><td><div class="who">${cover(3)}晚风邮局</div></td><td>林小北</td><td>单曲</td><td class="num">3:13</td></tr>
<tr class="sel"><td class="check">${cb('on')}</td><td><div class="who">${cover(5)}雨停在星期二</div></td><td>阿晚</td><td>试听</td><td class="num">2:58</td></tr>
</tbody></table></div>
<div class="toast">已移出 3 首<button>撤销</button></div>
<div class="modal-mask"><div class="modal"><div style="display:flex;justify-content:space-between;align-items:start"><h2>从曲库移出这 3 首？</h2><button class="x">${closeIco}</button></div>
<p>这些歌会从飞猫的歌曲库里去掉，硬盘上的文件还在。</p>
<div class="actions"><button class="btn ghost">取消</button><button class="btn" style="background:#e5604d;color:#fff">移出库</button></div></div></div>`), '批量选择仍保留专辑列。确认按钮是实心红色，移出后可以在 5 秒内撤销。'));

function drawer(widthClass, wlabel) {
  return desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `
<div class="page" style="opacity:.8"><div class="head"><div><h1>歌曲库</h1></div></div>
<table><tbody><tr class="sel"><td class="check">${cb()}</td><td><div class="who">${cover(1)}窗边的晚霞</div></td><td>阿晚</td><td class="num">0:42</td></tr>
<tr><td></td><td><div class="who">${cover(2)}晚风邮局</div></td><td>林小北</td><td class="num">3:12</td></tr></tbody></table></div>
<div class="drawer-mask" style="background:rgba(0,0,0,.4)"></div>
<aside class="drawer ${widthClass}"><header style="display:flex;justify-content:space-between"><div><h1 style="font-size:20px;font-weight:600">编辑歌曲</h1><p class="sub">只改曲库里的信息。</p></div><button class="x">${closeIco}</button></header>
<div class="body"><div style="position:relative;width:96px"><i class="cover art1" style="width:96px;height:96px;border-radius:12px"></i><button class="btn tiny ghost" style="position:absolute;left:8px;bottom:8px">更换封面</button></div>
<button class="btn tiny ghost">恢复原封面</button>
<label class="field">歌名<input value="窗边的晚霞"/></label>
<label class="field">歌手<input value="阿晚"/></label>
<label class="field">专辑<input value="试听"/></label>
<div class="switch-row"><div><b style="font-size:14px">写回文件标签</b></div><button class="switch on" type="button"><i></i></button></div>
<div class="warnbox">保存后会修改硬盘上的文件</div></div>
<footer><span class="faint" style="margin-right:auto">有未保存的修改</span><button class="btn ghost">取消</button><button class="btn gold">保存</button></footer></aside>`, { klass: widthClass === 'w400' ? 'w1024' : '' });
}
shots.push(fig('library-edit-desktop', drawer('', '480px'), '宽屏编辑抽屉 480px。列表仍可见，当前行高亮，写回标签打开时有黄色提示。'));
shots.push(fig('library-edit-1024', drawer('w400', '400px'), '1024 宽时编辑抽屉收成 400px。'));

shots.push(fig('library-duplicates', desk('歌曲库', 'http://127.0.0.1:41234/admin/library/duplicates', `
<div class="page"><div class="head"><div><h1>重复歌曲</h1><p>晚风邮局 · 林小北</p></div></div>
<div class="compare">
<div class="cmp">${cover(2, 64)}<b>晚风邮局</b><span class="faint">FLAC · 960 kbps · 28 MB</span><span class="faint">D:\\Music\\晚风邮局.flac</span><span class="tag warn">时长 3:12</span><div class="tools"><button class="btn tiny gold">保留这首</button><button class="btn tiny ghost">合并</button><button class="btn tiny ghost">忽略</button></div></div>
<div class="cmp">${cover(3, 64)}<b>晚风邮局</b><span class="faint">MP3 · 320 kbps · 8 MB</span><span class="faint">D:\\Music\\单曲\\晚风邮局.mp3</span><span class="tag warn">时长 3:13</span><div class="tools"><button class="btn tiny ghost">保留这首</button><button class="btn tiny ghost">合并</button><button class="btn tiny ghost">忽略</button></div></div>
</div></div>`), '疑似重复并排对比格式、码率、大小和路径，每首可以保留、合并或忽略。'));

shots.push(fig('library-scan-failures', desk('歌曲库', 'http://127.0.0.1:41234/admin/library/failures', `
<div class="page"><div class="head"><div><h1>扫描失败</h1><p>2 个文件没有读入曲库。</p></div></div>
<table><thead><tr><th>文件</th><th>原因</th><th></th></tr></thead><tbody>
<tr><td>track-09.flac</td><td>无法读取标签</td><td><button class="btn tiny ghost">重试</button></td></tr>
<tr><td>录音.wav</td><td>文件被占用</td><td><button class="btn tiny ghost">重试</button></td></tr>
</tbody></table></div>`), '扫描失败列表写出文件名和原因，每一项都能重试。'));

shots.push(fig('library-empty-desktop', desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `
<div class="page"><div class="head"><div><h1>歌曲库</h1><p>还没有歌曲。</p></div></div>
<div class="empty"><div class="vinyl"><img src="assets/cover-fallback.png" alt=""></div><b>曲库是空的</b><p class="sub">MP3 / FLAC / M4A / OGG / WAV</p><button class="btn gold">扫描文件夹</button></div></div>`), '电脑空状态用黑胶和猫头，右上角不再放按钮，并写明支持的格式。'));

shots.push(fig('library-error-desktop', desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `
<div class="page"><div class="head"><div><h1>歌曲库</h1></div></div>
<div class="errbox"><span class="status"><i class="dot bad"></i>打不开 D:\\Music</span><div class="tools"><button class="btn ghost">重试</button><button class="btn ghost">重新选择文件夹</button><button class="btn ghost">把这个文件夹移出库</button></div></div></div>`), '整页出错只留在页面里，重试是描边按钮，还可以重选或移出这个文件夹。'));

shots.push(fig('library-loading-desktop', desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `
<div class="page"><div class="head"><div><h1>歌曲库</h1></div></div>
<table><tbody>${Array.from({ length: 9 }, () => `<tr><td class="check"><i class="skel" style="width:16px;height:16px;border-radius:4px;display:block"></i></td><td><div class="who"><i class="skel" style="width:32px;height:32px;border-radius:6px"></i><i class="skel" style="width:140px;height:12px"></i></div></td><td><i class="skel" style="width:72px;height:12px;display:block"></i></td><td><i class="skel" style="width:64px;height:12px;display:block"></i></td><td class="num"><i class="skel" style="width:36px;height:12px;display:inline-block"></i></td></tr>`).join('')}</tbody></table></div>`), '电脑加载用 9 行带封面方块的骨架，并有流光。'));

shots.push(fig('playlists-desktop', desk('歌单', 'http://127.0.0.1:41234/admin/playlists', `
<div class="page"><div class="head"><div><h1>歌单</h1><p>点进歌单可以排序和加减歌曲。</p></div><button class="btn gold">新建歌单</button></div>
<table><thead><tr><th></th><th>歌单</th><th class="num">歌曲</th><th></th></tr></thead><tbody>
<tr><td>${grip}</td><td><div class="who">${cover(3)}通勤</div></td><td class="num">24</td><td></td></tr>
<tr class="hover"><td>${grip}</td><td><div class="who">${cover(2)}晚风</div></td><td class="num">8</td><td class="row-actions"><button class="btn tiny ghost">${more}</button></td></tr>
<tr><td>${grip}</td><td><div class="who">${cover(5)}窗台</div></td><td class="num">15</td><td></td></tr>
</tbody></table>
<div class="modal" style="position:absolute;right:80px;top:230px;width:180px;padding:8px"><button class="btn" style="width:100%;text-align:left">重命名</button><button class="btn" style="width:100%;text-align:left;color:#e5604d">删除</button></div></div>
<div class="toast">已删除「窗台」<button>撤销</button></div>`), '歌单带 40px 封面。悬停出现菜单，删除后用深色提示条撤销。'));

shots.push(fig('playlist-detail', desk('歌单', 'http://127.0.0.1:41234/admin/playlists/1', `
<div class="page"><div class="head"><div><h1>晚风</h1><p>8 首 · 可拖拽排序</p></div><button class="btn gold">添加歌曲</button></div>
<table><thead><tr><th class="check">${cb()}</th><th></th><th>歌曲</th><th class="num">时长</th><th></th></tr></thead><tbody>
<tr><td class="check">${cb()}</td><td>${grip}</td><td><div class="who">${cover(2)}晚风邮局</div></td><td class="num">3:12</td><td><button class="btn tiny ghost">移出</button></td></tr>
<tr class="hover"><td class="check">${cb()}</td><td>${grip}</td><td><div class="who">${cover(1)}窗边的晚霞</div></td><td class="num">0:42</td><td><button class="btn tiny ghost">移出</button></td></tr>
<tr><td class="check">${cb()}</td><td>${grip}</td><td><div class="who">${cover(5)}雨停在星期二</div></td><td class="num">2:58</td><td><button class="btn tiny ghost">移出</button></td></tr>
</tbody></table></div>`), '歌单详情可以排序、移出歌曲，并用主按钮批量加歌。'));

shots.push(fig('add-to-playlist', desk('歌曲库', 'http://127.0.0.1:41234/admin/library', `<div class="page"></div>
<div class="modal-mask"><div class="modal"><div style="display:flex;justify-content:space-between"><h2>加到歌单</h2><button class="x">${closeIco}</button></div>
<input placeholder="搜索歌单" style="width:100%;margin-top:12px"/>
<div class="rowline">${cb('on')} 晚风</div>
<div class="rowline">${cb()} 通勤</div>
<div class="rowline">${cb()} 窗台</div>
<div class="actions"><button class="btn ghost">新建歌单</button><button class="btn gold">加入</button></div></div></div>`), '加到歌单时可以搜索已有歌单，也可以当场新建。'));

shots.push(fig('access-desktop', desk('访问与安全', 'http://127.0.0.1:41234/admin/access', `
<div class="page"><div class="head"><div><h1>访问与安全</h1><p>默认只在这台电脑上打开。</p></div></div>
<div class="panel" style="margin-top:0"><div class="switch-row"><div><b>允许局域网访问</b><div class="faint">关闭</div></div><button class="switch" type="button"><i></i></button></div>
<div class="rowline"><span>本机地址</span><span class="url">http://127.0.0.1:41234/admin</span></div>
<div class="rowline"><span>端口</span><label class="field" style="width:120px"><input value="41234"/></label></div>
<p class="sub">这个端口可以使用。</p>
<button class="btn ghost" style="margin-top:8px">修改密码</button></div>
<div class="panel"><h2>已登录的设备</h2><div class="rowline"><span>这台电脑</span><span class="faint">刚刚</span></div></div></div>`), '可以改密码、编辑端口，并看到端口是否被占用。'));

shots.push(fig('lan-set-password', desk('访问与安全', 'http://127.0.0.1:41234/admin/access', `<div class="page"></div>
<div class="modal-mask"><div class="modal"><p class="faint">第 1 步，共 2 步</p><h2>设置局域网密码</h2>
<label class="field" style="margin-top:12px">密码<div class="box"><input type="password" value="cat"/><button class="eye">${eye}</button></div><span class="errtext">至少 8 位</span></label>
<label class="field">再输入一次<div class="box"><input type="password" value="cats"/><button class="eye">${eye}</button></div><span class="errtext">两次输入不一致</span></label>
<div class="actions"><button class="btn ghost">取消</button><button class="btn gold">下一步</button></div></div></div>`), '设置密码时可显示或隐藏，并提示太短和两次不一致。'));

shots.push(fig('lan-security-warning', desk('访问与安全', 'http://127.0.0.1:41234/admin/access', `<div class="page"></div>
<div class="modal-mask"><div class="modal"><p class="faint">第 2 步，共 2 步</p><h2>只在可信网络使用</h2>
<p>局域网访问没有加密。请只在你信任的网络里打开，不要暴露到公网。</p>
<div class="actions"><button class="btn ghost">返回</button><button class="btn gold">我了解，开启</button></div></div></div>`), '开启前说明这是未加密访问，只适合可信网络。'));

shots.push(fig('lan-enabled', desk('访问与安全', 'http://192.168.1.24:41234/admin', `
<div class="page"><div class="head"><div><h1>访问与安全</h1><p>局域网访问已开启。</p></div></div>
<div class="panel" style="margin-top:0;display:flex;gap:20px;align-items:center"><svg class="qr" viewBox="0 0 21 21"><rect width="21" height="21" fill="#f4ede6"/><path fill="#120e0c" d="M1 1h7v7H1zm2 2v3h3V3zM13 1h7v7h-7zm2 2v3h3V3zM1 13h7v7H1zm2 2v3h3v-3zM13 13h2v2h-2zm4 0h2v2h-2zm-2 3h2v2h-2z"/></svg>
<div><span class="status"><i class="dot warn"></i>局域网访问已开启</span><p class="sub">http://192.168.1.24:41234/admin</p><div class="tools"><button class="btn ghost tiny">复制</button><button class="btn ghost tiny">在浏览器打开</button></div>
<div class="switch-row"><span>关闭局域网访问</span><button class="switch on" type="button"><i></i></button></div></div></div>
<div class="panel"><h2>已登录的设备</h2><div class="rowline"><span>这台电脑 · 本机</span><span class="faint">刚刚</span></div><div class="rowline"><span>客厅平板 · 192.168.1.40</span><span class="faint">昨天 21:08 <button class="btn tiny danger">踢下线</button></span></div></div></div>`, { lan: true }), '开启后给出地址和二维码，可以关闭访问，设备带最后活跃时间。'));

function login(id, title, extra, caption) {
  shots.push(fig(id, `<div class="float" style="display:grid;place-items:center"><div class="topbar" style="position:absolute;top:0;left:0;right:0"><span class="url">http://192.168.1.24:41234/admin</span><button class="btn ghost tiny">复制</button></div>
  <div class="modal" style="width:380px;text-align:left"><div class="brand" style="padding-bottom:12px">${logo}<strong>飞猫音乐</strong></div><h2>${title}</h2>${extra}</div></div>`, caption));
}
login('login', '登录管理后台', `<label class="field" style="margin-top:14px">密码<div class="box"><input type="password" value=""/><button class="eye">${eye}</button></div></label><button class="btn gold" style="width:100%;margin-top:16px">登录</button>`, '局域网登录页。浏览器里只保留复制，不出现「在浏览器打开」。');
login('login-error', '登录管理后台', `<label class="field" style="margin-top:14px">密码<div class="box"><input type="password" value="wrong"/><button class="eye">${eye}</button></div><span class="errtext">密码不正确</span></label><button class="btn gold" style="width:100%;margin-top:16px">登录</button>`, '密码错误时停在登录页并说明原因。');
login('login-locked', '登录管理后台', `<p class="sub">已锁定，请 4 分 12 秒后再试。</p><button class="btn ghost" style="width:100%;margin-top:16px" disabled>登录</button>`, '连续失败 5 次后锁定 5 分钟。');
login('login-no-token', '无法打开', `<p class="sub">请从飞猫音乐应用里打开管理后台。</p>`, '本机没有带令牌直接打开时的提示。');

function mcard(art, title, sub, side) {
  return `<div class="mcard"><i class="c ${art}"></i><div><b>${title}</b><small>${sub}</small></div><span>${side}</span></div>`;
}

shots.push(fig('overview-mobile', phone('概览', `<div class="pad"><h1 style="font-size:24px;font-weight:600">概览</h1><div class="stats" style="grid-template-columns:1fr 1fr;margin-top:12px"><div class="stat"><b>1,284</b><span>歌曲</span></div><div class="stat"><b>6</b><span>歌单</span></div><div class="stat"><b>2 / 3</b><span>音源可用</span></div><div class="stat"><b>186 MB</b><span>缓存</span></div></div>
<div class="panel"><div class="rowline"><span>封面 42 MB</span><span>歌词 8 MB</span></div><div class="rowline"><span>音频 136 MB</span><button class="btn tiny ghost">清理缓存</button></div>
<div class="rowline"><span class="status"><i class="dot ok"></i>本地音乐</span><span>正常 ${arrow}</span></div>
<div class="rowline"><span class="status"><i class="dot idle"></i>旧接口</span><span>已停用 ${arrow}</span></div></div></div>`), '手机概览补上音源状态和清理缓存。'));

shots.push(fig('sources-mobile', phone('音源', `<div class="pad"><div class="head"><div><h1>音源</h1></div></div>
${mcard('', '晚风电台', '<span class="status"><i class="dot ok"></i>已启用</span> · <span style="color:#e5604d">歌词失败</span>', more)}
${mcard('', '旧接口', '<span class="status"><i class="dot idle"></i>已停用</span>', more)}
</div><div class="sheet"><div class="handle"></div><button>测试</button><button>编辑</button><button>停用</button></div>`.replaceAll('<i class="c "></i>', `<img src="assets/icon-48.png" alt="" style="width:40px;height:40px;border-radius:10px">`)), '手机音源用 40px 图标和状态圆点，「⋯」里可以测试。'));

shots.push(fig('library-mobile', phone('歌曲库', `<div class="pad"><div class="head"><div><h1>歌曲库</h1></div><button class="btn gold tiny">扫描文件夹</button></div>
<input class="search" placeholder="搜索歌名或歌手" style="width:100%"/>
<div class="filters"><span class="chip on">全部</span><span class="chip">疑似重复</span><span class="chip">确定重复</span></div>
${mcard('art1', '窗边的晚霞', '阿晚 · 0:42', more)}
${mcard('art2', '晚风邮局', '林小北 · <span class="tag warn">疑似重复</span>', more)}
${mcard('art5', '雨停在星期二', '阿晚 · 2:58', more)}
</div>`), '手机歌曲库有搜索、筛选和扫描，疑似重复用金色标签。'));

shots.push(fig('library-batch-mobile', `<div class="phone" style="position:relative"><div class="clock" style="display:grid;grid-template-columns:64px 1fr 64px;align-items:center"><button class="btn tiny ghost">取消</button><b style="text-align:center;font-size:15px">已选 2 首</b><button class="btn tiny ghost">全选</button></div>
<div class="pad">
<div class="mcard" style="background:rgba(242,194,123,.08)"><i class="c art1"></i><div><b>窗边的晚霞</b><small>阿晚</small></div>${cb('on')}</div>
<div class="mcard" style="background:rgba(242,194,123,.08)"><i class="c art2"></i><div><b>晚风邮局</b><small>林小北</small></div>${cb('on')}</div>
<div class="mcard"><i class="c art5"></i><div><b>雨停在星期二</b><small>阿晚</small></div>${cb()}</div>
</div>
<div class="mbar"><button class="btn ghost" style="flex:1">加到歌单</button><button class="btn danger" style="flex:1">移出库</button></div></div>`, '手机多选保留歌手。顶栏是取消、已选数量和全选，底部两个按钮平分。'));

shots.push(fig('library-edit-mobile', `<div class="phone"><div class="clock" style="display:grid;grid-template-columns:48px 1fr 48px;align-items:center"><span>${arrow.replace('M6 4l4 4-4 4', 'M10 4L6 8l4 4')}</span><b style="text-align:center">编辑歌曲</b><span></span></div>
<div class="pad" style="display:flex;flex-direction:column;gap:10px"><div style="position:relative;width:72px"><i class="cover art1" style="width:72px;height:72px;border-radius:12px"></i></div><button class="btn tiny ghost">更换封面</button>
<label class="field">歌名<input value="窗边的晚霞"/></label><label class="field">歌手<input value="阿晚"/></label>
<div class="switch-row"><span>写回文件标签</span><button class="switch on" type="button"><i></i></button></div>
<div class="warnbox">保存后会修改硬盘上的文件</div>
<button class="btn gold">保存</button><div class="kbd"></div></div></div>`, '手机编辑顶栏只有返回和标题。键盘弹出时保存按钮留在键盘上方。'));

shots.push(fig('library-empty-mobile', phone('歌曲库', `<div class="pad empty"><div class="vinyl"><img src="assets/cover-fallback.png" alt=""></div><b>曲库是空的</b><p class="sub">MP3 / FLAC / M4A / OGG / WAV</p><button class="btn gold">扫描文件夹</button></div>`), '手机空状态同样用黑胶和猫头，并列出支持的格式。'));

shots.push(fig('library-error-mobile', phone('歌曲库', `<div class="pad errbox"><span class="status"><i class="dot bad"></i>打不开音乐文件夹</span><button class="btn ghost">重试</button><button class="btn ghost">重新选择文件夹</button><button class="btn ghost">把这个文件夹移出库</button></div>`), '手机出错只在页面里给出重试、重选和移出文件夹。'));

shots.push(fig('library-loading-mobile', phone('歌曲库', `<div class="pad" style="display:flex;flex-direction:column">${Array.from({ length: 8 }, () => `<div class="mcard"><i class="skel" style="width:48px;height:48px;border-radius:8px"></i><div><i class="skel" style="width:120px;height:12px;display:block"></i><i class="skel" style="width:72px;height:10px;display:block;margin-top:8px"></i></div></div>`).join('')}</div>`), '手机加载骨架铺满一屏。'));

shots.push(fig('playlists-mobile', phone('歌单', `<div class="pad"><div class="head"><div><h1>歌单</h1></div><div style="display:flex;gap:8px"><button class="btn tiny ghost">排序</button><button class="btn tiny gold">新建</button></div></div>
<div class="mcard"><span>${grip}</span><i class="c art3"></i><div><b>通勤</b><small>24 首</small></div><span>${up}</span></div>
<div class="mcard"><span>${grip}</span><i class="c art2"></i><div><b>晚风</b><small>8 首</small></div><span>${down}</span></div>
</div><div class="toast">已删除「窗台」<button>撤销</button></div>`), '手机歌单右上角进入排序，行内有拖动手柄，同时保留上移下移，删除可撤销。'));

shots.push(fig('access-mobile', phone('访问与安全', `<div class="pad"><h1 style="font-size:24px;font-weight:600">访问与安全</h1>
<div class="switch-row" style="margin-top:12px"><span>局域网访问</span><button class="switch on" type="button"><i></i></button></div>
<p class="url" style="margin:12px 0">http://192.168.1.24:41234/admin</p>
<button class="btn ghost tiny">复制</button>
<div class="panel"><div class="rowline"><div><b style="font-size:14px">客厅平板</b><div class="faint">192.168.1.40 · 昨天 21:08</div></div><button class="btn tiny ghost">踢下线</button></div></div></div>`), '手机访问页不放二维码，保留地址、关闭开关、设备 IP 和最后活跃时间。'));

shots.push(fig('tray-menu', `<div class="float os"><div class="icons" style="position:absolute;left:24px;top:24px;align-items:flex-end">
${[16, 20, 24, 32].map((n) => `<div class="iconcell"><div class="plate dark" style="width:${n + 8}px;height:${n + 8}px"><img src="assets/tray-on-dark-${n}.png" width="${n}" height="${n}" alt=""></div>${n} 深</div>`).join('')}
${[16, 20, 24, 32].map((n) => `<div class="iconcell"><div class="plate light" style="width:${n + 8}px;height:${n + 8}px"><img src="assets/tray-on-light-${n}.png" width="${n}" height="${n}" alt=""></div>${n} 浅</div>`).join('')}
</div>
<div style="position:absolute;right:18px;bottom:56px;width:220px;background:#2b2b2b;border-radius:8px;padding:6px 0;color:#f4ede6;font-size:13px"><div style="padding:8px 14px;color:rgba(255,255,255,.4)">窗边的晚霞 — 阿晚</div><div style="height:1px;background:rgba(255,255,255,.08);margin:4px 0"></div><div style="padding:8px 14px">暂停</div><div style="padding:8px 14px">上一首</div><div style="padding:8px 14px">下一首</div><div style="height:1px;background:rgba(255,255,255,.08);margin:4px 0"></div><div style="padding:8px 14px">显示主窗口</div><div style="padding:8px 14px">管理后台</div><div style="height:1px;background:rgba(255,255,255,.08);margin:4px 0"></div><div style="padding:8px 14px">退出</div></div>
<div class="winbar"><img src="assets/tray-on-dark-16.png" width="16" height="16" alt=""><span class="faint">悬停：窗边的晚霞 - 阿晚</span><span class="faint" style="margin-left:auto">局域网访问已开启</span></div></div>`, '托盘图标是图标 C 的单色剪影，深浅任务栏各一套，16px 仍能认出猫。'));

shots.push(fig('close-dialog', `<div class="float" style="display:grid;place-items:center;background:#1a1512"><div class="modal"><h2>关闭窗口</h2><p>可以收到托盘里继续播放，也可以现在退出。</p>
<div class="actions" style="justify-content:space-between;align-items:center"><label class="checkline" style="margin:0">${cb()} 记住我的选择</label><span style="display:flex;gap:8px"><button class="btn ghost">退出飞猫音乐</button><button class="btn gold">最小化到托盘</button></span></div></div></div>`, '第一次关窗：最小化是金色主按钮，退出是描边，复选框在按钮左侧。'));

shots.push(fig('android-notification', `<div class="float" style="background:#111;display:flex;flex-direction:column;align-items:center;padding:28px 24px"><p class="legend" style="position:static;margin-bottom:16px">系统通知模板。我们提供小图标、封面、歌名、歌手、上一首、播放或暂停、下一首，以及收藏。</p>
<div style="width:380px;background:#2b2724;border-radius:20px;padding:14px 16px"><div style="display:flex;gap:8px;align-items:center" class="faint"><img src="assets/tray-on-dark-16.png" width="16" height="16" alt="">飞猫音乐</div>
<div style="display:grid;grid-template-columns:56px 1fr;gap:12px;margin-top:12px;align-items:center"><i class="c art1" style="width:56px;height:56px;border-radius:8px"></i><div><b>窗边的晚霞</b><div class="faint">阿晚</div></div></div>
<div class="progress" style="margin-top:12px"><i style="width:36%"></i></div>
<div style="display:flex;justify-content:space-between;margin-top:12px;padding:0 8px">${prev}${pause}${next}${heart}</div></div></div>`, 'Android 13 通知：播放中显示暂停，封面和歌名分开，并多一个收藏。'));

shots.push(fig('android-lockscreen', `<div class="phone lock"><div class="clock"><span></span><span></span></div><div class="time">21:08</div><div class="faint">12月10日 星期四</div>
<div style="margin-top:36px;display:flex;flex-direction:column;align-items:center;gap:12px"><i class="c art1" style="width:160px;height:160px;border-radius:16px"></i><b style="font-size:20px">窗边的晚霞</b><span class="faint">阿晚</span><div style="display:flex;gap:28px;margin-top:8px">${prev}${pause}${next}${heart}</div></div></div>`, '锁屏封面在歌名上方，不和文字叠在一起，控制与通知一致。'));

shots.push(fig('windows-media', `<div class="float os"><p class="legend">系统媒体浮层。我们提供封面、歌名、歌手、进度和 3 个按钮。</p><div class="media"><i class="cover art1" style="width:72px;height:72px;border-radius:8px"></i><div><b>窗边的晚霞</b><div class="faint">阿晚</div><div class="progress"><i style="width:42%"></i></div><div class="faint">1:21 / 3:12</div><div style="display:flex;gap:18px;margin-top:8px">${prev}${pause}${next}</div></div></div><div class="winbar"></div></div>`, 'Windows 媒体浮层只使用我们提交的封面、文字、进度和三个按钮。'));

shots.push(fig('windows-taskbar', `<div class="float os"><p class="legend">任务栏缩略图按钮是 16px 白色线条图标。</p><div class="thumb"><div class="pic art1"></div><div style="padding:6px 8px;font-size:12px;display:flex;gap:8px;align-items:center"><img src="assets/icon-16.png" width="16" height="16" alt="">窗边的晚霞</div><div class="keys">${prev}${pause}${next}</div></div><div class="winbar"><img src="assets/icon-32.png" width="28" height="28" alt="" style="border-radius:6px"></div></div>`, '任务栏使用正式应用图标，缩略图下是上一首、暂停和下一首。'));

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>飞猫音乐 0.5.9 方案图</title><link rel="stylesheet" href="styles.css"></head><body><div class="stage">${shots.join('\n')}</div></body></html>`;
fs.writeFileSync(new URL('./screens.html', import.meta.url), html);
console.log('screens', shots.length);
