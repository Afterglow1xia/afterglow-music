import { useEffect, useRef, useState } from 'react';
import {
  applyEqPreset,
  EQ_BAND_LABELS,
  EQ_PRESETS,
  REVERB_PRESETS,
  resetEq,
  setEqBand,
  setSleepTimer,
  SLEEP_OPTIONS,
  updateDspSettings,
  useDspSettings,
  useSleepState,
  type CrossfadeMode,
} from '../audio/dspEngine';
import { useDspConnectionStatus } from '../audio/energy';
import { useShowRoma } from '../pure/romaPref';
import { SoundStagePanel } from './SoundStagePanel';
import {
  AMBIENCE_CHANNELS,
  setAmbienceLevel,
  stopAllAmbience,
  useAmbience,
} from '../audio/ambienceEngine';

type ConsoleTab = 'eq' | 'stage' | 'ambience' | 'sleep';

const CROSSFADE_OPTIONS: { id: CrossfadeMode; label: string }[] = [
  { id: 'off', label: '关闭' },
  { id: 'gapless', label: '无缝' },
  { id: '2s', label: '2s 淡入' },
  { id: '4s', label: '4s 淡入' },
];

function formatSleepCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AudioConsole({
  open,
  onClose,
  compact = false,
}: {
  open: boolean;
  onClose: () => void;
  compact?: boolean;
}) {
  const dsp = useDspSettings();
  const conn = useDspConnectionStatus();
  const ambience = useAmbience();
  const sleep = useSleepState();
  const [showRoma, setShowRoma] = useShowRoma();
  const [tab, setTab] = useState<ConsoleTab>('eq');
  const panelRef = useRef<HTMLDivElement>(null);

  const ambienceActive = Object.values(ambience).some((v) => v > 0.005);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('[data-eq-trigger="true"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      className={compact ? 'ag-console ag-console-compact' : 'ag-console'}
      role="dialog"
      aria-label="听感调音台"
    >
      <header className="ag-console-head">
        <div className="ag-console-title">
          <span className="ag-console-dot" aria-hidden="true" />
          <strong>听感调音台</strong>
          <small>Afterglow DSP</small>
        </div>
        <div className="ag-console-head-actions">
          {tab === 'eq' && (
            <>
              <button
                type="button"
                className="ag-console-reset"
                onClick={resetEq}
                title="重置 EQ 与声场为原声"
              >
                重置
              </button>
              <button
                type="button"
                className={dsp.eqEnabled ? 'ag-switch on' : 'ag-switch'}
                role="switch"
                aria-checked={dsp.eqEnabled}
                aria-label="开启 10 段均衡器"
                onClick={() => updateDspSettings({ eqEnabled: !dsp.eqEnabled })}
              >
                <i />
              </button>
            </>
          )}
          {tab === 'ambience' && ambienceActive && (
            <button
              type="button"
              className="ag-console-reset"
              onClick={stopAllAmbience}
            >
              全部静音
            </button>
          )}
          <button
            type="button"
            className="ag-console-close"
            onClick={onClose}
            aria-label="关闭调音台"
          >
            ×
          </button>
        </div>
      </header>

      <div className="ag-console-tabs" role="tablist" aria-label="调音台功能分区">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'eq'}
          className={tab === 'eq' ? 'ag-console-tab on' : 'ag-console-tab'}
          onClick={() => setTab('eq')}
        >
          均衡与声场
          {dsp.reverbMode !== 'off' && <i className="ag-tab-pip" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'stage'}
          className={tab === 'stage' ? 'ag-console-tab on' : 'ag-console-tab'}
          onClick={() => setTab('stage')}
        >
          黑胶与声场
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ambience'}
          className={tab === 'ambience' ? 'ag-console-tab on' : 'ag-console-tab'}
          onClick={() => setTab('ambience')}
        >
          氛围音景
          {ambienceActive && <i className="ag-tab-pip" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sleep'}
          className={tab === 'sleep' ? 'ag-console-tab on' : 'ag-console-tab'}
          onClick={() => setTab('sleep')}
        >
          日落定时
          {sleep.mode !== 'off' && <i className="ag-tab-pip" aria-hidden="true" />}
        </button>
      </div>

      {tab === 'eq' && (
        <>
          {conn.externalBypassed && (
            <div className="ag-dsp-notice" role="status">
              <span className="ag-dsp-notice-dot" aria-hidden="true" />
              当前外链音源未接入本地 DSP
            </div>
          )}

          <div className="ag-console-row">
            <div className="ag-console-meta">
              <span>切歌衔接</span>
              <small>预缓冲无缝衔接或柔和交叉淡入</small>
            </div>
            <div className="ag-seg" role="radiogroup" aria-label="切歌衔接模式">
              {CROSSFADE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={dsp.crossfade === opt.id}
                  className={dsp.crossfade === opt.id ? 'ag-seg-btn on' : 'ag-seg-btn'}
                  onClick={() => updateDspSettings({ crossfade: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ag-console-row">
            <div className="ag-console-meta">
              <span>自动响度均衡</span>
              <small>柔和平滑不同音源之间的音量落差</small>
            </div>
            <button
              type="button"
              className={dsp.loudnessEnabled ? 'ag-switch on' : 'ag-switch'}
              role="switch"
              aria-checked={dsp.loudnessEnabled}
              aria-label="自动响度均衡"
              onClick={() => updateDspSettings({ loudnessEnabled: !dsp.loudnessEnabled })}
            >
              <i />
            </button>
          </div>

          <div className="ag-console-row ag-console-row-roma">
            <div className="ag-console-meta">
              <span>歌词音译</span>
              <small>开启后在歌词下方显示罗马音 / 音译注音，支持自带音译轨与日韩离线自动音译</small>
            </div>
            <button
              type="button"
              className={showRoma ? 'ag-switch on' : 'ag-switch'}
              role="switch"
              aria-checked={showRoma}
              aria-label="歌词音译"
              data-roma-toggle="console"
              onClick={() => setShowRoma(!showRoma)}
            >
              <i />
            </button>
          </div>

          <div className="ag-lab-block">
            <div className="ag-lab-head">
              <span>声场设置</span>
              <small>程序化卷积混响与暖管谐波染色</small>
            </div>
            <div className="ag-lab-presets" role="radiogroup" aria-label="声场预设">
              {REVERB_PRESETS.map((rp) => (
                <button
                  key={rp.id}
                  type="button"
                  role="radio"
                  aria-checked={dsp.reverbMode === rp.id}
                  className={dsp.reverbMode === rp.id ? 'ag-preset-pill on' : 'ag-preset-pill'}
                  title={rp.desc}
                  onClick={() => updateDspSettings({ reverbMode: rp.id })}
                >
                  {rp.label}
                </button>
              ))}
            </div>
            {dsp.reverbMode !== 'off' && (
              <label className="ag-wet-slider">
                <span>空间感</span>
                <input
                  type="range"
                  min={0}
                  max={0.55}
                  step={0.01}
                  value={dsp.reverbWet}
                  aria-label="声场空间感"
                  onChange={(e) => updateDspSettings({ reverbWet: Number(e.target.value) })}
                />
                <em className="ag-tabular">{Math.round(dsp.reverbWet * 100)}%</em>
              </label>
            )}
          </div>

          <div className="ag-console-presets" role="group" aria-label="EQ 预设">
            {EQ_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={dsp.eqEnabled && dsp.preset === preset.id ? 'ag-preset-pill on' : 'ag-preset-pill'}
                onClick={() => applyEqPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
            {dsp.preset === 'custom' && dsp.eqEnabled && (
              <span className="ag-preset-pill on ag-preset-custom">自定义</span>
            )}
          </div>

          <div className={dsp.eqEnabled ? 'ag-eq-deck' : 'ag-eq-deck disabled'}>
            <div className="ag-eq-horizon" aria-hidden="true" />
            {EQ_BAND_LABELS.map((label, index) => {
              const val = dsp.gains[index] ?? 0;
              const pct = ((val + 12) / 24) * 100;
              const fillBottom = val >= 0 ? 50 : pct;
              const fillHeight = Math.abs(pct - 50);
              return (
                <div className="ag-eq-band" key={label}>
                  <span className="ag-eq-db ag-tabular">
                    {val > 0 ? `+${val.toFixed(val % 1 === 0 ? 0 : 1)}` : val.toFixed(val % 1 === 0 ? 0 : 1)}
                  </span>
                  <div className="ag-eq-rail">
                    <div className="ag-eq-track" aria-hidden="true">
                      <div
                        className="ag-eq-fill"
                        style={{ bottom: `${fillBottom}%`, height: `${fillHeight}%` }}
                      />
                      <div className="ag-eq-thumb" style={{ bottom: `${pct}%` }} />
                    </div>
                    <input
                      type="range"
                      className="ag-eq-input"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      aria-label={`${label}Hz 增益`}
                      onChange={(event) => setEqBand(index, Number(event.target.value))}
                    />
                  </div>
                  <span className="ag-eq-freq ag-tabular">{label}</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {tab === 'ambience' && (
        <div className="ag-ambience-panel">
          <p className="ag-panel-note">纯本地实时合成环境声，可与任意歌曲混音，也可在无曲库时单独开启伴读或助眠。</p>
          <div className="ag-ambience-list">
            {AMBIENCE_CHANNELS.map((ch) => {
              const level = ambience[ch.id] ?? 0;
              const active = level > 0.005;
              return (
                <div className={active ? 'ag-amb-row on' : 'ag-amb-row'} key={ch.id}>
                  <div className="ag-amb-head">
                    <div>
                      <strong>{ch.label}</strong>
                      <small>{ch.desc}</small>
                    </div>
                    <span className="ag-amb-val ag-tabular">{Math.round(level * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={level}
                    aria-label={`${ch.label} 音量`}
                    onChange={(e) => void setAmbienceLevel(ch.id, Number(e.target.value))}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'stage' && <SoundStagePanel />}

      {tab === 'sleep' && (
        <div className="ag-sleep-panel">
          <p className="ag-panel-note">
            最后 60 秒将以水下低通滤波柔化高频并渐暗暗房画面，结束时自动暂停音乐与氛围音景，绝不突兀截断。
          </p>
          <div className="ag-sleep-grid" role="radiogroup" aria-label="日落渐暗睡眠定时">
            {SLEEP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={sleep.mode === opt.id}
                className={sleep.mode === opt.id ? 'ag-sleep-btn on' : 'ag-sleep-btn'}
                onClick={() => setSleepTimer(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {sleep.mode !== 'off' && (
            <div className="ag-sleep-status" role="status">
              <span className="ag-sleep-pulse" aria-hidden="true" />
              {sleep.mode === 'track' ? (
                <span>将在当前歌曲播放完毕后轻柔停播</span>
              ) : sleep.fading ? (
                <span className="ag-tabular">日落渐暗收尾中 · {formatSleepCountdown(sleep.remainingSec ?? 0)}</span>
              ) : (
                <span className="ag-tabular">距离日落收尾还有 {formatSleepCountdown(sleep.remainingSec ?? 0)}</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
