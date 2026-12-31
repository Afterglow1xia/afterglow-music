import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { useFreeDrag } from '../components/FreeDraggable';
import { resizeImageToDataUrl, usePersonal } from './themeStore';
import { ZoneColorPanel } from './ZoneColorPanel';
import { CoverAlchemyCard } from './CoverAlchemyCard';
import { ThemePresetGrid } from './ThemePresetGrid';
import {
  FONT_FAMILY_OPTIONS,
  HOME_MODULE_META,
  MODULE_META,
  QUICK_STARTERS,
  useUiConfig,
  type ContentWidth,
  type LibraryView,
  type NavAlign,
  type NavPosition,
  type PlaybarPosition,
  type PlaybackStageMode,
  type PlaybarStyle,
  type UiDensity,
  type UiFontFamily,
  UI_FONT_PRESETS,
  type LyricFontChoice,
  type UiFontChoice,
} from './uiConfigStore';
import {
  STARTER_ROOMS,
  applyRoomAudio,
  decodeRecipeCode,
  encodeRecipeCode,
  exportRoomJson,
  getActiveRoomId,
  loadSavedRooms,
  parseRoomJsonFile,
  saveUserRooms,
  setActiveRoomId,
  snapshotCurrentRoom,
  type RoomProfile,
} from './roomProfiles';
import {
  deleteCustomFont,
  formatFontSize,
  importFontFiles,
  useCustomFonts,
  type CustomFontMeta,
  CUSTOM_FONT_PREFIX,
} from './fontStore';

const FONT_PREVIEW_TEXT = '歌词预览 · Afterglow';

function customChoice(font: CustomFontMeta): UiFontChoice {
  return (CUSTOM_FONT_PREFIX + font.id) as UiFontChoice;
}

function stackForChoice(choice: string, fonts: readonly CustomFontMeta[], fallback: string): string {
  if (choice.startsWith(CUSTOM_FONT_PREFIX)) {
    const found = fonts.find((f) => f.id === choice.slice(CUSTOM_FONT_PREFIX.length));
    return found ? "'" + found.family + "', " + fallback : fallback;
  }
  return UI_FONT_PRESETS.find((p) => p.id === choice)?.stack ?? fallback;
}

const STAGE_MODE_OPTIONS_UI: { id: PlaybackStageMode; label: string }[] = [
  { id: 'fluid', label: '流体' },
  { id: 'spectrum', label: '声波' },
  { id: 'cassette', label: '磁带' },
  { id: 'lyrics', label: '歌词' },
  { id: 'vinyl', label: '黑胶' },
];

const PLAYBAR_OPTIONS: { id: PlaybarStyle; label: string }[] = [
  { id: 'capsule', label: '悬浮胶囊' },
  { id: 'docked', label: '贴底通栏' },
  { id: 'mini', label: '极简迷你' },
];

const NAV_POS_OPTIONS: { id: NavPosition; label: string }[] = [
  { id: 'top', label: '顶部横栏' },
  { id: 'left', label: '左侧竖栏' },
  { id: 'hidden', label: '沉浸隐藏' },
];

const NAV_ALIGN_OPTIONS: { id: NavAlign; label: string }[] = [
  { id: 'left', label: '左对齐' },
  { id: 'center', label: '居中' },
  { id: 'right', label: '右对齐' },
];

const LIBRARY_VIEW_OPTIONS: { id: LibraryView; label: string }[] = [
  { id: 'list', label: '清爽列表' },
  { id: 'grid', label: '封面网格' },
  { id: 'split', label: '左右分屏' },
];

const CONTENT_WIDTH_OPTIONS: { id: ContentWidth; label: string }[] = [
  { id: 'centered', label: '居中聚焦' },
  { id: 'wide', label: '宽屏铺满' },
];

const DENSITY_OPTIONS: { id: UiDensity; label: string }[] = [
  { id: 'compact', label: '紧凑' },
  { id: 'normal', label: '标准' },
  { id: 'spacious', label: '舒适' },
];

const PLAYBAR_POS_OPTIONS: { id: PlaybarPosition; label: string }[] = [
  { id: 'bottom', label: '底部停靠' },
  { id: 'top', label: '顶部停靠' },
];

export function UiCustomizer() {
  const {
    config,
    customizerOpen,
    closeCustomizer,
    applyStarter,
    updateConfig,
    toggleModule,
    moveModule,
    toggleDesktopNav,
    moveDesktopNav,
    toggleMobileTab,
    moveMobileTab,
    moveHomeModule,
    toggleHomeModule,
    applyFullConfig,
    exportConfigJson,
    importConfigJson,
    resetUiConfig,
  } = useUiConfig();
  const { theme, updateTheme, setThemePreset } = usePersonal();
  const freeDrag = useFreeDrag();
  const customFonts = useCustomFonts();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const [fontBusy, setFontBusy] = useState(false);
  const [fontDragOver, setFontDragOver] = useState(false);
  const [fontNotice, setFontNotice] = useState<{ kind: 'ok' | 'err'; lines: string[] } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savedRooms, setSavedRooms] = useState<RoomProfile[]>(() => loadSavedRooms());
  const [activeRoomId, setActiveRoomState] = useState<string | null>(() => getActiveRoomId());
  const [newRoomName, setNewRoomName] = useState('');
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [shareMenu, setShareMenu] = useState<'share' | 'import' | null>(null);
  const [recipeDraft, setRecipeDraft] = useState('');
  const [lastRecipeCode, setLastRecipeCode] = useState<string | null>(null);
  const [roomNotice, setRoomNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [activeStarter, setActiveStarter] = useState<string | null>(null);
  const roomFileInputRef = useRef<HTMLInputElement>(null);

  const allRooms = [...STARTER_ROOMS, ...savedRooms];


  /** Applies the theme preset carried by a room / recipe before the zone config is applied. */
  function applyRoomTheme(room: RoomProfile) {
    const t = room.theme;
    if (!t) return;
    setThemePreset(t.presetId as Parameters<typeof setThemePreset>[0]);
    if (t.customAccent) updateTheme({ customAccent: t.customAccent });
  }

  function handleApplyRoom(room: RoomProfile) {
    applyRoomTheme(room);
    applyFullConfig(room.ui);
    applyRoomAudio(room.audio);
    setActiveRoomState(room.id);
    setActiveRoomId(room.id);
    setRoomNotice({ kind: 'ok', text: `已切换到「${room.name}」` });
  }

  function handleSaveCurrentRoom() {
    const label = newRoomName.trim() || `我的房间 ${savedRooms.length + 1}`;
    const created = snapshotCurrentRoom(label, config);
    const next = [created, ...savedRooms];
    setSavedRooms(next);
    saveUserRooms(next);
    setActiveRoomState(created.id);
    setActiveRoomId(created.id);
    setNewRoomName('');
    setRoomNotice({ kind: 'ok', text: `已保存私人房间「${created.name}」` });
  }

  function handleDeleteRoom(id: string) {
    const next = savedRooms.filter((r) => r.id !== id);
    setSavedRooms(next);
    saveUserRooms(next);
    if (activeRoomId === id) {
      setActiveRoomState(null);
      setActiveRoomId(null);
    }
    setRoomNotice({ kind: 'ok', text: '已删除该房间' });
  }

  async function handleCopyRecipeCode() {
    const currentRoom = snapshotCurrentRoom(
      allRooms.find((r) => r.id === activeRoomId)?.name || 'Afterglow 私人房间',
      config,
    );
    const code = encodeRecipeCode(currentRoom);
    setLastRecipeCode(code);
    try {
      await navigator.clipboard.writeText(code);
      setRoomNotice({ kind: 'ok', text: '配置码已复制到剪贴板，发给朋友即可一键复刻' });
    } catch {
      setRoomNotice({ kind: 'ok', text: '已生成配置码，可直接选中下方文本复制' });
    }
  }

  function handleImportRecipeCode() {
    const res = decodeRecipeCode(recipeDraft);
    if (!res.ok) {
      setRoomNotice({ kind: 'err', text: res.error });
      return;
    }
    applyRoomTheme(res.profile);
    applyFullConfig(res.profile.ui);
    applyRoomAudio(res.profile.audio);
    setActiveRoomState(res.profile.id);
    setActiveRoomId(res.profile.id);
    setRecipeDraft('');
    setRecipeOpen(false);
    setRoomNotice({ kind: 'ok', text: `已通过配置码载入「${res.profile.name}」` });
  }

  function handleExportRoomFile() {
    const currentRoom = snapshotCurrentRoom(
      allRooms.find((r) => r.id === activeRoomId)?.name || 'afterglow-room',
      config,
    );
    const json = exportRoomJson(currentRoom);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentRoom.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}.afterglow.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setRoomNotice({ kind: 'ok', text: '已导出 .afterglow.json 房间配置文件' });
  }

  async function handleImportRoomFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseRoomJsonFile(text);
      if (!res.ok) {
        setRoomNotice({ kind: 'err', text: res.error });
        return;
      }
      applyRoomTheme(res.profile);
    applyFullConfig(res.profile.ui);
      applyRoomAudio(res.profile.audio);
      setActiveRoomState(res.profile.id);
      setActiveRoomId(res.profile.id);
      setRoomNotice({ kind: 'ok', text: `已导入房间「${res.profile.name}」` });
    } catch {
      setRoomNotice({ kind: 'err', text: '读取配置文件失败' });
    }
  }

  useEffect(() => {
    if (!customizerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCustomizer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customizerOpen, closeCustomizer]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 2600);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  if (!customizerOpen) return null;

  async function handleBgUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 1600, 0.82);
      updateTheme({ bgImage: dataUrl });
      setFeedback({ kind: 'ok', text: '已应用自定义背景图' });
    } catch {
      setFeedback({ kind: 'err', text: '背景图读取失败，请换一张图片试试' });
    }
  }

  async function handleCopyConfig() {
    const json = exportConfigJson();
    try {
      await navigator.clipboard.writeText(json);
      setFeedback({ kind: 'ok', text: '已复制界面配置 JSON 到剪贴板' });
    } catch {
      setImportDraft(json);
      setImportOpen(true);
      setFeedback({ kind: 'ok', text: '已展开配置 JSON，可直接复制' });
    }
  }

  function handleApplyImport() {
    const res = importConfigJson(importDraft);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || '导入失败' });
      return;
    }
    setImportOpen(false);
    setImportDraft('');
    setFeedback({ kind: 'ok', text: '配置方案已导入并实时生效' });
  }

  function handleReset() {
    resetUiConfig();
    freeDrag.reset();
    freeDrag.setEnabled(false);
    setImportOpen(false);
    setFeedback({ kind: 'ok', text: '已恢复全部默认界面设置' });
  }

  async function handleFontFiles(files: FileList | File[] | null) {
    const list = files ? Array.from(files) : [];
    if (!list.length) return;
    setFontBusy(true);
    try {
      const res = await importFontFiles(list);
      const lines: string[] = [];
      if (res.imported.length) {
        lines.push('已导入 ' + res.imported.map((f) => '「' + f.displayName + '」').join('、') + '，可在下方设为全局或歌词字体');
      }
      lines.push(...res.errors);
      setFontNotice({ kind: res.errors.length && !res.imported.length ? 'err' : res.errors.length ? 'err' : 'ok', lines });
    } catch {
      setFontNotice({ kind: 'err', lines: ['字体导入失败，请稍后重试'] });
    } finally {
      setFontBusy(false);
    }
  }

  async function handleFontInput(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    await handleFontFiles(files);
  }

  function handleFontDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setFontDragOver(false);
    void handleFontFiles(event.dataTransfer?.files ?? null);
  }

  async function handleDeleteFont(font: CustomFontMeta) {
    if (confirmDeleteId !== font.id) {
      setConfirmDeleteId(font.id);
      window.setTimeout(() => setConfirmDeleteId((cur) => (cur === font.id ? null : cur)), 3200);
      return;
    }
    setConfirmDeleteId(null);
    const choice = customChoice(font);
    await deleteCustomFont(font.id);
    const patch: { uiFont?: UiFontChoice; lyricFont?: LyricFontChoice } = {};
    if (config.uiFont === choice) patch.uiFont = 'default';
    if (config.lyricFont === choice) patch.lyricFont = 'follow-ui';
    if (patch.uiFont || patch.lyricFont) updateConfig(patch);
    setFontNotice({ kind: 'ok', lines: ['已删除字体「' + font.displayName + '」'] });
  }

  function resetFonts() {
    updateConfig({ uiFont: 'default', lyricFont: 'default', fontFamily: 'sans' });
    setFontNotice({ kind: 'ok', lines: ['已恢复默认字体（已导入的字体仍保留在列表中）'] });
  }

  const enabledDesktopNavCount = config.desktopNavItems.filter((i) => i.enabled).length;
  const enabledMobileTabCount = config.mobileTabItems.filter((i) => i.enabled).length;

  return createPortal(
    <div
      className="ag-customizer-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeCustomizer();
      }}
    >
      <aside className="ag-customizer-drawer" role="dialog" aria-modal="false" aria-label="自由界面自定义">
        <header className="ag-cz-head">
          <div>
            <h2>界面自定义</h2>
          </div>
          <button type="button" className="ag-cz-close" onClick={closeCustomizer} aria-label="关闭界面自定义">
            ×
          </button>
        </header>

        <div className="ag-cz-body">
          {/* 整套主题：与手机设置共用同一组圆形色块（含自定义主色） */}
          <section className="ag-cz-section ag-cz-theme-section" data-section="theme-presets">
            <div className="ag-cz-sec-head">
              <h3>整套主题</h3>
              <small>一键切换，背景、卡片、导航栏、播放栏与文字全部跟随</small>
            </div>
            <ThemePresetGrid className="pf-theme-grid pfc-theme-grid" />
          </section>

          {/* Personal Rooms, Recipe Code Sharing & Stage Atmosphere */}
          <section className="ag-cz-section ag-rooms-sec" data-section="personal-rooms">
            <div className="ag-cz-sec-head">
              <h3>私人房间与分享</h3>
              <small>一键切换视觉与声场，也可以分享给朋友</small>
            </div>

            <div className="ag-room-grid" role="list" aria-label="私人房间列表">
              {allRooms.map((room) => {
                const isActive = activeRoomId === room.id;
                const [cBg, cAcc, cAura] = room.accentPreview.map((c, i) => c || ['#0b0a10', '#5b7cd6', '#7f8fe0'][i]);
                return (
                  <div
                    key={room.id}
                    role="listitem"
                    className={isActive ? 'ag-room-card on' : 'ag-room-card'}
                    data-room-id={room.id}
                  >
                    <button
                      type="button"
                      className="ag-room-apply"
                      onClick={() => handleApplyRoom(room)}
                    >
                      <span
                        className="ag-room-swatch"
                        style={{
                          background: `radial-gradient(circle at 28% 28%, ${cAcc}, ${cAura} 52%, ${cBg} 100%)`,
                        }}
                        aria-hidden="true"
                      />
                      <span className="ag-room-info">
                        <strong>{room.name}</strong>
                        <small>{room.subtitle || '私人定制快照'}</small>
                      </span>
                      {isActive && <em className="ag-room-dot" aria-label="当前使用" />}
                    </button>
                    {!room.builtin && (
                      <button
                        type="button"
                        className="ag-room-del"
                        aria-label={`删除房间 ${room.name}`}
                        onClick={() => handleDeleteRoom(room.id)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="ag-room-save-row">
              <input
                type="text"
                className="ag-room-name-input"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="给这套搭配起个名字"
                maxLength={28}
                aria-label="新房间名称"
              />
              <button
                type="button"
                className="ag-cz-btn primary"
                data-action="save-room"
                onClick={handleSaveCurrentRoom}
              >
                保存当前为新房间
              </button>
            </div>

            <div className="ag-room-share-bar">
              <div className="ag-share-menu-wrap">
                <button
                  type="button"
                  className={shareMenu === 'share' ? 'ag-cz-btn on' : 'ag-cz-btn'}
                  data-action="share-config"
                  aria-haspopup="menu"
                  aria-expanded={shareMenu === 'share'}
                  onClick={() => setShareMenu((v) => (v === 'share' ? null : 'share'))}
                >
                  分享配置
                </button>
                {shareMenu === 'share' && (
                  <div className="ag-share-menu" role="menu">
                    <button type="button" role="menuitem" data-action="copy-recipe" onClick={() => { setShareMenu(null); void handleCopyRecipeCode(); }}>
                      复制配置码
                    </button>
                    <button type="button" role="menuitem" data-action="export-room-json" onClick={() => { setShareMenu(null); handleExportRoomFile(); }}>
                      导出为文件
                    </button>
                  </div>
                )}
              </div>
              <div className="ag-share-menu-wrap">
                <button
                  type="button"
                  className={shareMenu === 'import' || recipeOpen ? 'ag-cz-btn on' : 'ag-cz-btn'}
                  data-action="import-config"
                  aria-haspopup="menu"
                  aria-expanded={shareMenu === 'import'}
                  onClick={() => setShareMenu((v) => (v === 'import' ? null : 'import'))}
                >
                  导入配置
                </button>
                {shareMenu === 'import' && (
                  <div className="ag-share-menu" role="menu">
                    <button type="button" role="menuitem" data-action="toggle-import-recipe" onClick={() => { setShareMenu(null); setRecipeOpen(true); }}>
                      粘贴配置码
                    </button>
                    <button type="button" role="menuitem" data-action="import-room-json" onClick={() => { setShareMenu(null); roomFileInputRef.current?.click(); }}>
                      从文件导入
                    </button>
                  </div>
                )}
              </div>
              <input
                ref={roomFileInputRef}
                type="file"
                accept=".json,.afterglow.json,application/json"
                hidden
                onChange={(e) => void handleImportRoomFile(e)}
              />
            </div>

            {lastRecipeCode && (
              <div className="ag-recipe-output" data-recipe-output="true">
                <input
                  type="text"
                  readOnly
                  value={lastRecipeCode}
                  aria-label="已生成的配置码"
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            )}

            {recipeOpen && (
              <div className="ag-cz-import-box">
                <textarea
                  value={recipeDraft}
                  onChange={(e) => setRecipeDraft(e.target.value)}
                  placeholder="粘贴配置码，自动校验并还原整套搭配…"
                  rows={3}
                  aria-label="粘贴配置码"
                  data-recipe-input="true"
                />
                <div className="ag-cz-import-foot">
                  <button
                    type="button"
                    className="ag-cz-btn ghost"
                    onClick={() => { setRecipeOpen(false); setRecipeDraft(''); }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="ag-cz-btn primary"
                    data-action="apply-recipe"
                    onClick={handleImportRecipeCode}
                  >
                    校验并载入房间
                  </button>
                </div>
              </div>
            )}

            {roomNotice && (
              <p className={roomNotice.kind === 'err' ? 'ag-cz-feedback err' : 'ag-cz-feedback ok'} role="status">
                {roomNotice.text}
              </p>
            )}

            <div className="ag-atmo-strip">
              <div className="ag-atmo-head">
                <span>舞台氛围图层</span>
                <small>纯享舞台可自由叠加的光影与指尖触感</small>
              </div>
              <div className="ag-atmo-pills">
                {([
                  { key: 'atmoFilmGrain', label: '胶片颗粒' },
                  { key: 'atmoRainGlass', label: '雨滴玻璃' },
                  { key: 'atmoVignette', label: '暗房暗角' },
                  { key: 'atmoPointerRipple', label: '指尖涟漪' },
                ] as const).map((layer) => {
                  const on = config[layer.key];
                  return (
                    <button
                      key={layer.key}
                      type="button"
                      className={on ? 'ag-atmo-pill on' : 'ag-atmo-pill'}
                      aria-pressed={on}
                      data-atmo-toggle={layer.key}
                      onClick={() => updateConfig({ [layer.key]: !on })}
                    >
                      <i aria-hidden="true" />
                      <span>{layer.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Section 0: Full Structural Layout & Navigation Customization */}
          <section className="ag-cz-section ag-cz-layout-section">
            <div className="ag-cz-sec-head">
              <h3>界面布局与导航栏</h3>
              <small>骨架与入口自由定制</small>
            </div>

            <div className="ag-cz-field">
              <span className="ag-cz-sub-label">导航栏位置</span>
              <div className="ag-cz-seg-3" role="radiogroup" aria-label="导航栏位置">
                {NAV_POS_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={config.navPosition === opt.id}
                    className={config.navPosition === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    onClick={() => updateConfig({ navPosition: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {config.navPosition === 'top' && (
              <div className="ag-cz-field">
                <span className="ag-cz-sub-label">顶栏对齐方式</span>
                <div className="ag-cz-seg-3" role="radiogroup" aria-label="顶栏对齐方式">
                  {NAV_ALIGN_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={config.navAlign === opt.id}
                      className={config.navAlign === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                      onClick={() => updateConfig({ navAlign: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="ag-cz-field">
              <span className="ag-cz-sub-label">纯享播放舞台形态</span>
              <div className="ag-cz-seg-3" role="radiogroup" aria-label="纯享播放舞台形态" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
                {STAGE_MODE_OPTIONS_UI.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={config.stageMode === opt.id}
                    className={config.stageMode === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    onClick={() => updateConfig({ stageMode: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="ag-cz-field">
              <span className="ag-cz-sub-label">曲库展示形态</span>
              <div className="ag-cz-seg-3" role="radiogroup" aria-label="曲库展示形态">
                {LIBRARY_VIEW_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={config.libraryView === opt.id}
                    className={config.libraryView === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    onClick={() => updateConfig({ libraryView: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="ag-cz-two-col">
              <div className="ag-cz-field">
                <span className="ag-cz-sub-label">内容区宽度</span>
                <div className="ag-cz-seg-2" role="radiogroup" aria-label="内容区宽度">
                  {CONTENT_WIDTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={config.contentWidth === opt.id}
                      className={config.contentWidth === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                      onClick={() => updateConfig({ contentWidth: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ag-cz-field">
                <span className="ag-cz-sub-label">播放栏位置</span>
                <div className="ag-cz-seg-2" role="radiogroup" aria-label="播放栏位置">
                  {PLAYBAR_POS_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={config.playbarPosition === opt.id}
                      className={config.playbarPosition === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                      onClick={() => updateConfig({ playbarPosition: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="ag-cz-field">
              <span className="ag-cz-sub-label">列表行距密度</span>
              <div className="ag-cz-seg-3" role="radiogroup" aria-label="列表行距密度">
                {DENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={config.density === opt.id}
                    className={config.density === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    onClick={() => updateConfig({ density: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="ag-cz-field">
              <div className="ag-cz-sub-head">
                <span className="ag-cz-sub-label">桌面导航栏功能与顺序</span>
                <small className="ag-tabular">已启用 {enabledDesktopNavCount}/{config.desktopNavItems.length}</small>
              </div>
              <ul className="ag-cz-nav-list">
                {config.desktopNavItems.map((item, idx) => {
                  const lockedOff = item.enabled && enabledDesktopNavCount <= 1;
                  return (
                    <li key={item.id} className={item.enabled ? 'ag-cz-nav-row is-on' : 'ag-cz-nav-row'}>
                      <span className="ag-cz-nav-label">{item.label}</span>
                      <div className="ag-cz-nav-controls">
                        <button
                          type="button"
                          className="ag-cz-order-btn"
                          aria-label={`上移 ${item.label}`}
                          disabled={idx === 0}
                          onClick={() => moveDesktopNav(item.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="ag-cz-order-btn"
                          aria-label={`下移 ${item.label}`}
                          disabled={idx === config.desktopNavItems.length - 1}
                          onClick={() => moveDesktopNav(item.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={`切换桌面导航 ${item.label}`}
                          disabled={lockedOff}
                          className={item.enabled ? 'ag-cz-switch is-on' : 'ag-cz-switch'}
                          onClick={() => toggleDesktopNav(item.id)}
                        >
                          <i />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="ag-cz-field">
              <div className="ag-cz-sub-head">
                <span className="ag-cz-sub-label">手机底部导航栏（2–5 项）</span>
                <small className="ag-tabular">已启用 {enabledMobileTabCount}/5</small>
              </div>
              <ul className="ag-cz-nav-list">
                {config.mobileTabItems.map((item, idx) => {
                  const cannotDisable = item.enabled && enabledMobileTabCount <= 2;
                  const cannotEnable = !item.enabled && enabledMobileTabCount >= 5;
                  return (
                    <li key={item.id} className={item.enabled ? 'ag-cz-nav-row is-on' : 'ag-cz-nav-row'}>
                      <span className="ag-cz-nav-label">{item.label}</span>
                      <div className="ag-cz-nav-controls">
                        <button
                          type="button"
                          className="ag-cz-order-btn"
                          aria-label={`上移手机标签 ${item.label}`}
                          disabled={idx === 0}
                          onClick={() => moveMobileTab(item.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="ag-cz-order-btn"
                          aria-label={`下移手机标签 ${item.label}`}
                          disabled={idx === config.mobileTabItems.length - 1}
                          onClick={() => moveMobileTab(item.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={`切换手机导航 ${item.label}`}
                          disabled={cannotDisable || cannotEnable}
                          className={item.enabled ? 'ag-cz-switch is-on' : 'ag-cz-switch'}
                          onClick={() => toggleMobileTab(item.id)}
                        >
                          <i />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          {/* Section 1: Freeform Colors & Custom Background */}
          <section className="ag-cz-section">
            <div className="ag-cz-sec-head">
              <h3>自由配色与背景</h3>
              <small>实时渲染画布</small>
            </div>

            <CoverAlchemyCard />

            <ZoneColorPanel />

            <div className="ag-cz-bg-row">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => void handleBgUpload(e)}
              />
              <button
                type="button"
                className="ag-cz-btn primary"
                onClick={() => fileInputRef.current?.click()}
              >
                {theme.bgImage ? '更换背景图' : '上传自定义背景图'}
              </button>
              <button
                type="button"
                className="ag-cz-btn ghost"
                disabled={!theme.bgImage}
                onClick={() => {
                  updateTheme({ bgImage: null });
                  setFeedback({ kind: 'ok', text: '已清除自定义背景图' });
                }}
              >
                清除背景
              </button>
            </div>

            <label className="ag-cz-slider-row">
              <div>
                <span>背景遮罩深浅</span>
                <strong className="ag-tabular">{config.bgScrimOpacity}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={1}
                value={config.bgScrimOpacity}
                aria-label="背景遮罩深浅"
                onChange={(e) => updateConfig({ bgScrimOpacity: Number(e.target.value) })}
              />
            </label>
          </section>

          {/* Section 2: Continuous Material, Radius & Typography Sliders */}
          <section className="ag-cz-section">
            <div className="ag-cz-sec-head">
              <h3>材质、圆角与排版</h3>
              <small>无级精细微调</small>
            </div>

            <div className="ag-cz-sliders-stack">
              <label className="ag-cz-slider-row">
                <div>
                  <span>玻璃磨砂度</span>
                  <strong className="ag-tabular">{config.glassBlur}px</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={48}
                  step={1}
                  value={config.glassBlur}
                  aria-label="玻璃磨砂度"
                  onChange={(e) => updateConfig({ glassBlur: Number(e.target.value) })}
                />
              </label>

              <label className="ag-cz-slider-row">
                <div>
                  <span>卡片不透明度</span>
                  <strong className="ag-tabular">{config.surfaceOpacity}%</strong>
                </div>
                <input
                  type="range"
                  min={20}
                  max={95}
                  step={1}
                  value={config.surfaceOpacity}
                  aria-label="卡片不透明度"
                  onChange={(e) => updateConfig({ surfaceOpacity: Number(e.target.value) })}
                />
              </label>

              <label className="ag-cz-slider-row">
                <div>
                  <span>全局圆角</span>
                  <strong className="ag-tabular">{config.borderRadius}px</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={36}
                  step={1}
                  value={config.borderRadius}
                  aria-label="全局圆角"
                  onChange={(e) => updateConfig({ borderRadius: Number(e.target.value) })}
                />
              </label>

              <label className="ag-cz-slider-row">
                <div>
                  <span>全局字号</span>
                  <strong className="ag-tabular">{config.fontScale}%</strong>
                </div>
                <input
                  type="range"
                  min={85}
                  max={120}
                  step={1}
                  value={config.fontScale}
                  aria-label="全局字号"
                  onChange={(e) => updateConfig({ fontScale: Number(e.target.value) })}
                />
              </label>

              <label className="ag-cz-slider-row">
                <div>
                  <span>氛围光晕强度</span>
                  <strong className="ag-tabular">{config.glowIntensity}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={config.glowIntensity}
                  aria-label="氛围光晕强度"
                  onChange={(e) => updateConfig({ glowIntensity: Number(e.target.value) })}
                />
              </label>

              <label className="ag-cz-slider-row">
                <div>
                  <span>暗房胶片颗粒</span>
                  <strong className="ag-tabular">{config.grainIntensity}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={config.grainIntensity}
                  aria-label="暗房胶片颗粒"
                  onChange={(e) => updateConfig({ grainIntensity: Number(e.target.value) })}
                />
              </label>
            </div>

            <div className="ag-cz-subrow">
              <span className="ag-cz-sublabel">界面字体</span>
              <div className="ag-cz-font-grid" role="radiogroup" aria-label="界面字体">
                {FONT_FAMILY_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={!config.uiFont.startsWith(CUSTOM_FONT_PREFIX) && config.fontFamily === f.id}
                    className={!config.uiFont.startsWith(CUSTOM_FONT_PREFIX) && config.fontFamily === f.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    style={{ fontFamily: f.stack }}
                    onClick={() => updateConfig({ fontFamily: f.id as UiFontFamily })}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </section>


          {/* Section: Custom font import & typography */}
          <section className="ag-cz-section ag-cz-fonts-section" aria-label="自定义字体">
            <div className="ag-cz-sec-head">
              <h3>自定义字体</h3>
              <small>导入字体包 · 全局与歌词分别设置</small>
            </div>

            <div
              className={fontDragOver ? 'ag-cz-font-drop is-over' : 'ag-cz-font-drop'}
              onDragOver={(e) => {
                e.preventDefault();
                setFontDragOver(true);
              }}
              onDragLeave={() => setFontDragOver(false)}
              onDrop={handleFontDrop}
            >
              <input
                ref={fontInputRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                multiple
                hidden
                onChange={handleFontInput}
                aria-label="选择字体文件"
                data-testid="ag-font-input"
              />
              <button
                type="button"
                className="ag-cz-btn primary ag-cz-font-upload-btn"
                disabled={fontBusy}
                onClick={() => fontInputRef.current?.click()}
              >
                {fontBusy ? '正在导入字体…' : '＋ 导入字体文件'}
              </button>
              <p className="ag-cz-font-hint">
                支持 <code>.ttf</code> / <code>.otf</code> / <code>.woff</code> / <code>.woff2</code> 字体文件，本地持久化保存，大体积中文字体也支持。可点击选择或直接拖入此处。
              </p>
            </div>

            {fontNotice && (
              <div className={fontNotice.kind === 'err' ? 'ag-cz-feedback err' : 'ag-cz-feedback ok'} role="status">
                {fontNotice.lines.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}

            <div className="ag-cz-subrow">
              <span className="ag-cz-sublabel">全局界面字体</span>
              <div className="ag-cz-font-choice-grid" role="radiogroup" aria-label="全局界面字体">
                {UI_FONT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={config.uiFont === p.id}
                    className={config.uiFont === p.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    style={{ fontFamily: p.id === 'default' ? undefined : p.stack }}
                    onClick={() => updateConfig({ uiFont: p.id })}
                  >
                    {p.label}
                  </button>
                ))}
                {customFonts.map((f) => {
                  const choice = customChoice(f);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="radio"
                      aria-checked={config.uiFont === choice}
                      className={config.uiFont === choice ? 'ag-cz-seg-btn is-active ag-cz-font-custom-btn' : 'ag-cz-seg-btn ag-cz-font-custom-btn'}
                      style={{ fontFamily: "'" + f.family + "'" }}
                      title={f.displayName}
                      onClick={() => updateConfig({ uiFont: choice })}
                    >
                      {f.displayName}
                    </button>
                  );
                })}
              </div>
              <p
                className="ag-cz-font-preview"
                style={{ fontFamily: stackForChoice(config.uiFont, customFonts, 'var(--ag-font-ui)') }}
              >
                {FONT_PREVIEW_TEXT}
              </p>
            </div>

            <div className="ag-cz-subrow">
              <span className="ag-cz-sublabel">歌词专属字体</span>
              <div className="ag-cz-font-choice-grid" role="radiogroup" aria-label="歌词专属字体">
                <button
                  type="button"
                  role="radio"
                  aria-checked={config.lyricFont === 'follow-ui'}
                  className={config.lyricFont === 'follow-ui' ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                  onClick={() => updateConfig({ lyricFont: 'follow-ui' })}
                >
                  跟随全局
                </button>
                {UI_FONT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={config.lyricFont === p.id}
                    className={config.lyricFont === p.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                    style={{ fontFamily: p.id === 'default' ? undefined : p.stack }}
                    onClick={() => updateConfig({ lyricFont: p.id })}
                  >
                    {p.id === 'default' ? '歌词默认' : p.label}
                  </button>
                ))}
                {customFonts.map((f) => {
                  const choice = customChoice(f) as LyricFontChoice;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="radio"
                      aria-checked={config.lyricFont === choice}
                      className={config.lyricFont === choice ? 'ag-cz-seg-btn is-active ag-cz-font-custom-btn' : 'ag-cz-seg-btn ag-cz-font-custom-btn'}
                      style={{ fontFamily: "'" + f.family + "'" }}
                      title={f.displayName}
                      onClick={() => updateConfig({ lyricFont: choice })}
                    >
                      {f.displayName}
                    </button>
                  );
                })}
              </div>
              <p className="ag-cz-font-preview is-lyric" style={{ fontFamily: 'var(--ag-font-lyric)' }}>
                {FONT_PREVIEW_TEXT}
              </p>
            </div>

            <div className="ag-cz-subrow">
              <span className="ag-cz-sublabel">已导入字体{customFonts.length ? '（' + customFonts.length + '）' : ''}</span>
              {customFonts.length === 0 ? (
                <p className="ag-cz-font-empty">还没有导入字体。从网上下载字体包后，点击上方按钮导入即可使用。</p>
              ) : (
                <ul className="ag-cz-font-list">
                  {customFonts.map((f) => {
                    const choice = customChoice(f);
                    const isUi = config.uiFont === choice;
                    const isLyric = config.lyricFont === choice;
                    return (
                      <li key={f.id} className={isUi || isLyric ? 'ag-cz-font-item is-applied' : 'ag-cz-font-item'} data-font-id={f.id}>
                        <div className="ag-cz-font-item-head">
                          <strong title={f.fileName}>{f.displayName}</strong>
                          <span className="ag-cz-font-meta">
                            {f.format.toUpperCase()} · {formatFontSize(f.sizeBytes)}
                          </span>
                          {(isUi || isLyric) && (
                            <span className="ag-cz-font-badge">{isUi && isLyric ? '全局 + 歌词' : isUi ? '全局' : '歌词'}</span>
                          )}
                        </div>
                        <p className="ag-cz-font-preview" style={{ fontFamily: "'" + f.family + "'" }}>
                          {FONT_PREVIEW_TEXT}
                        </p>
                        <div className="ag-cz-font-actions">
                          <button type="button" className={isUi ? 'ag-cz-btn primary' : 'ag-cz-btn'} onClick={() => { updateConfig({ uiFont: choice }); setFontNotice(null); }}>
                            设为全局
                          </button>
                          <button
                            type="button"
                            className={isLyric ? 'ag-cz-btn primary' : 'ag-cz-btn'}
                            onClick={() => { updateConfig({ lyricFont: choice as LyricFontChoice }); setFontNotice(null); }}
                          >
                            设为歌词
                          </button>
                          <button
                            type="button"
                            className="ag-cz-btn"
                            onClick={() => { updateConfig({ uiFont: choice, lyricFont: choice as LyricFontChoice }); setFontNotice(null); }}
                          >
                            全部应用
                          </button>
                          <button
                            type="button"
                            className="ag-cz-btn ghost ag-cz-font-delete"
                            onClick={() => void handleDeleteFont(f)}
                          >
                            {confirmDeleteId === f.id ? '确认删除？' : '删除'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="ag-cz-font-foot">
              <button type="button" className="ag-cz-btn ghost" onClick={resetFonts}>
                恢复默认字体
              </button>
            </div>
          </section>

          {/* Section 3: Freeform Layout, Free Drag & PlayBar */}
          <section className="ag-cz-section">
            <div className="ag-cz-sec-head">
              <h3>播放栏与自由布局</h3>
              <small>桌面与手机同步</small>
            </div>

            <div className="ag-cz-seg" role="radiogroup" aria-label="底部播放栏形态">
              {PLAYBAR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={config.playbarStyle === opt.id}
                  className={config.playbarStyle === opt.id ? 'ag-cz-seg-btn is-active' : 'ag-cz-seg-btn'}
                  onClick={() => updateConfig({ playbarStyle: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="ag-cz-toggles">
              <button
                type="button"
                role="switch"
                aria-checked={config.showPlaybarWave}
                className="ag-cz-switch-row"
                onClick={() => updateConfig({ showPlaybarWave: !config.showPlaybarWave })}
              >
                <span>
                  <strong>流动水波</strong>
                  <small>播放栏液态声波进度条</small>
                </span>
                <i className={config.showPlaybarWave ? 'ag-cz-switch on' : 'ag-cz-switch'} aria-hidden="true" />
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={config.spinCoverDisc}
                className="ag-cz-switch-row"
                onClick={() => updateConfig({ spinCoverDisc: !config.spinCoverDisc })}
              >
                <span>
                  <strong>旋转圆封面</strong>
                  <small>迷你黑胶唱片随播放旋转</small>
                </span>
                <i className={config.spinCoverDisc ? 'ag-cz-switch on' : 'ag-cz-switch'} aria-hidden="true" />
              </button>

              <div className="ag-cz-drag-row">
                <button
                  type="button"
                  role="switch"
                  aria-checked={freeDrag.enabled}
                  className="ag-cz-switch-row"
                  onClick={() => freeDrag.setEnabled(!freeDrag.enabled)}
                >
                  <span>
                    <strong>自由拖动布局模式</strong>
                    <small>开启后可在桌面自由拖拽任意模块摆位</small>
                  </span>
                  <i className={freeDrag.enabled ? 'ag-cz-switch on' : 'ag-cz-switch'} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ag-cz-btn ghost ag-cz-reset-drag"
                  onClick={() => {
                    freeDrag.reset();
                    setFeedback({ kind: 'ok', text: '已复位全部自由拖动模块位置' });
                  }}
                >
                  复位位置
                </button>
              </div>
            </div>
          </section>

          {/* Customizable Home / Library Module Order */}
          <section className="ag-cz-section" data-section="home-order">
            <div className="ag-cz-sec-head">
              <h3>主页积木顺序与显隐</h3>
              <small>自定义资料库主页模块排列</small>
            </div>
            <div className="ag-cz-module-list">
              {config.homeOrder.map((id, index) => {
                const meta = HOME_MODULE_META[id];
                const enabled = !config.homeHidden.includes(id);
                return (
                  <div key={id} className={enabled ? 'ag-cz-mod-row' : 'ag-cz-mod-row is-off'} data-home-order-item={id}>
                    <div className="ag-cz-mod-info">
                      <strong>{meta.label}</strong>
                      <small>{meta.desc}</small>
                    </div>
                    <div className="ag-cz-mod-acts">
                      <button
                        type="button"
                        className="ag-cz-step"
                        aria-label={`上移 ${meta.label}`}
                        disabled={index === 0}
                        onClick={() => moveHomeModule(id, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="ag-cz-step"
                        aria-label={`下移 ${meta.label}`}
                        disabled={index === config.homeOrder.length - 1}
                        onClick={() => moveHomeModule(id, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className={enabled ? 'gold-switch on' : 'gold-switch'}
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`切换 ${meta.label}`}
                        onClick={() => toggleHomeModule(id)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 4: Module Visibility & Reordering */}
          <section className="ag-cz-section">
            <div className="ag-cz-sec-head">
              <h3>模块显隐与顺序</h3>
              <small>按需增减排序</small>
            </div>
            <ul className="ag-cz-mod-list">
              {config.modules.map((mod, idx) => (
                <li key={mod.id} className={mod.enabled ? 'ag-cz-mod-row' : 'ag-cz-mod-row is-off'}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mod.enabled}
                    className="ag-cz-mod-toggle"
                    onClick={() => toggleModule(mod.id)}
                  >
                    <i className={mod.enabled ? 'ag-cz-switch sm on' : 'ag-cz-switch sm'} aria-hidden="true" />
                    <span>
                      <strong>{mod.label}</strong>
                      <small>{MODULE_META[mod.id].desc}</small>
                    </span>
                  </button>
                  <div className="ag-cz-mod-order">
                    <button
                      type="button"
                      className="ag-cz-order-btn"
                      disabled={idx === 0}
                      aria-label={`上移 ${mod.label}`}
                      title="上移"
                      onClick={() => moveModule(mod.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="ag-cz-order-btn"
                      disabled={idx === config.modules.length - 1}
                      aria-label={`下移 ${mod.label}`}
                      title="下移"
                      onClick={() => moveModule(mod.id, 1)}
                    >
                      ↓
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* Section 5: Export / Import JSON, Reset & Optional 1-Row Quick Starters */}
          <section className="ag-cz-section">
            <div className="ag-cz-sec-head">
              <h3>配置备份与恢复</h3>
              <small>JSON 导入导出</small>
            </div>

            <div className="ag-cz-share-actions">
              <button type="button" className="ag-cz-btn primary" onClick={() => void handleCopyConfig()}>
                导出配置码
              </button>
              <button
                type="button"
                className="ag-cz-btn"
                onClick={() => setImportOpen((v) => !v)}
              >
                {importOpen ? '收起导入' : '导入配置码'}
              </button>
              <button type="button" className="ag-cz-btn ghost" onClick={handleReset}>
                一键重置
              </button>
            </div>

            {importOpen && (
              <div className="ag-cz-import-box">
                <textarea
                  value={importDraft}
                  onChange={(e) => setImportDraft(e.target.value)}
                  placeholder="粘贴 Afterglow 界面配置 JSON…"
                  rows={4}
                  aria-label="配置 JSON"
                />
                <div className="ag-cz-import-foot">
                  <button
                    type="button"
                    className="ag-cz-btn ghost"
                    onClick={() => setImportDraft(exportConfigJson())}
                  >
                    填入当前配置
                  </button>
                  <button type="button" className="ag-cz-btn primary" onClick={handleApplyImport}>
                    应用配置
                  </button>
                </div>
              </div>
            )}

            {feedback && (
              <p className={feedback.kind === 'err' ? 'ag-cz-feedback err' : 'ag-cz-feedback ok'} role="status">
                {feedback.text}
              </p>
            )}

            {/* 快捷起点：4 个互斥模板，统一样式的分段控件 */}
            <div className="ag-cz-starters-bar" aria-label="快捷起点">
              <span>快捷起点</span>
              <div className="ag-cz-seg ag-cz-seg-4 ag-cz-starters-seg" role="radiogroup" aria-label="快捷起点模板">
                {QUICK_STARTERS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={activeStarter === s.id}
                    className={activeStarter === s.id ? 'ag-cz-seg-btn ag-cz-starter-chip is-active' : 'ag-cz-seg-btn ag-cz-starter-chip'}
                    onClick={() => {
                      setActiveStarter(s.id);
                      applyStarter(s.id);
                      setFeedback({ kind: 'ok', text: `已载入「${s.name}」参数，可继续任意自由微调` });
                    }}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
