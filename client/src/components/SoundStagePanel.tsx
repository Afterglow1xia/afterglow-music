import { updateDspSettings, useDspSettings } from '../audio/dspEngine';
import { getAmbienceLevels, setAmbienceLevel } from '../audio/ambienceEngine';
import { usePlayer } from '../player';
import './sound-stage.css';

type SceneId = 'direct' | 'speakers' | 'wide' | 'vocal' | 'nightvinyl';

const SCENES: { id: SceneId; label: string }[] = [
  { id: 'direct', label: '原声直出' },
  { id: 'speakers', label: '自然音箱' },
  { id: 'wide', label: '宽阔声场' },
  { id: 'vocal', label: '人声焦点' },
  { id: 'nightvinyl', label: '深夜黑胶' },
];

function near(a: number, b: number, eps = 0.03) {
  return Math.abs(a - b) < eps;
}

/** 黑胶物理仪式感 + 耳放级声场 + 夜间等响度（音效面板与「设置 → 播放与音频」共用） */
export function SoundStagePanel({ compact = false }: { compact?: boolean }) {
  const dsp = useDspSettings();
  const player = usePlayer();

  const activeScene: SceneId | null = (() => {
    if (player.varispeed && near(player.playbackRate, 0.85) && dsp.reverbMode === 'vinyl_room') return 'nightvinyl';
    if (player.varispeed) return null;
    if (near(dsp.stereoWidth, 1) && dsp.crossfeed === 0 && dsp.tubeDrive === 0 && dsp.reverbMode === 'off') return 'direct';
    if (near(dsp.stereoWidth, 1) && near(dsp.crossfeed, 45, 1) && dsp.reverbMode === 'off') return 'speakers';
    if (near(dsp.stereoWidth, 1.6) && dsp.crossfeed === 0) return 'wide';
    if (near(dsp.stereoWidth, 0.65) && near(dsp.crossfeed, 20, 1)) return 'vocal';
    return null;
  })();

  const applyScene = (id: SceneId) => {
    switch (id) {
      case 'direct':
        player.setVarispeed(false);
        player.setPlaybackRate(1);
        updateDspSettings({ stereoWidth: 1, crossfeed: 0, tubeDrive: 0, reverbMode: 'off' });
        break;
      case 'speakers':
        player.setVarispeed(false);
        updateDspSettings({ stereoWidth: 1, crossfeed: 45, tubeDrive: 12, reverbMode: 'off' });
        break;
      case 'wide':
        player.setVarispeed(false);
        updateDspSettings({ stereoWidth: 1.6, crossfeed: 0, reverbMode: 'concert_hall', reverbWet: 0.16 });
        break;
      case 'vocal':
        player.setVarispeed(false);
        updateDspSettings({ stereoWidth: 0.65, crossfeed: 20, tubeDrive: 8 });
        break;
      case 'nightvinyl':
        applyNightVinyl();
        break;
    }
  };

  const applyNightVinyl = () => {
    player.setVarispeed(true);
    player.setPlaybackRate(0.85);
    if (!player.tapeStopInertia) player.setTapeStopInertia(true);
    updateDspSettings({ reverbMode: 'vinyl_room', reverbWet: 0.3, tubeDrive: Math.max(dsp.tubeDrive, 35), stereoWidth: 1.05 });
    const lv = getAmbienceLevels();
    if ((lv.vinyl ?? 0) < 0.05) void setAmbienceLevel('vinyl', 0.06);
  };

  return (
    <div className={compact ? 'ss-panel is-compact' : 'ss-panel'} data-sound-stage="true">
      <div className="ss-head">
        <strong>音效预设</strong>
        <small>一键切换耳放级听感</small>
      </div>
      <div className="ss-scenes" role="group" aria-label="音效预设">
        {SCENES.map((sc) => (
          <button
            key={sc.id}
            type="button"
            data-scene={sc.id}
            className={activeScene === sc.id ? 'ss-scene on' : 'ss-scene'}
            aria-pressed={activeScene === sc.id}
            onClick={() => applyScene(sc.id)}
          >
            {sc.id === 'nightvinyl' ? '🌙 ' : ''}
            {sc.label}
          </button>
        ))}
      </div>

      <div className="ss-head ss-head-gap">
        <strong>黑胶手感</strong>
        <small>变速同步变调 · 唱盘启停惯性</small>
      </div>
      <div className="ss-row">
        <span>
          <strong>黑胶变速变调 Varispeed</strong>
          <small>{player.varispeed ? '已开启：倍速同时改变音高，像真唱盘' : '关闭：变速不变调（适合练歌）'}</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={player.varispeed}
          aria-label="黑胶变速变调"
          className={player.varispeed ? 'ss-switch on' : 'ss-switch'}
          onClick={() => player.setVarispeed(!player.varispeed)}
        >
          <i />
        </button>
      </div>
      <div className="ss-row">
        <span>
          <strong>唱盘启停惯性</strong>
          <small>暂停时约 0.26 秒惯性刹停，播放时平滑起步</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={player.tapeStopInertia}
          aria-label="唱盘启停惯性"
          className={player.tapeStopInertia ? 'ss-switch on' : 'ss-switch'}
          onClick={() => player.setTapeStopInertia(!player.tapeStopInertia)}
        >
          <i />
        </button>
      </div>
      <div className="ss-row">
        <span>
          <strong>播放速度</strong>
          <small className="ag-tabular">{player.playbackRate.toFixed(2)}x{player.varispeed ? ' · 变调' : ''}</small>
        </span>
        <input
          type="range"
          min={0.5}
          max={1.5}
          step={0.01}
          value={player.playbackRate}
          aria-label="播放速度"
          onChange={(e) => player.setPlaybackRate(Number(e.target.value))}
        />
      </div>
      <button
        type="button"
        className={activeScene === 'nightvinyl' ? 'ss-night on' : 'ss-night'}
        data-night-vinyl="true"
        onClick={applyNightVinyl}
      >
        <span>🌙 深夜黑胶 Slowed+Reverb</span>
        <small>0.85x 变速变调 · 暖色唱片房混响 · 轻黑胶底噪</small>
      </button>

      <div className="ss-head ss-head-gap">
        <strong>耳放级声场</strong>
        <small>立体声宽度 · 耳机交叉馈送 · 胆味</small>
      </div>
      <label className="ss-slider">
        <span className="ss-slider-head"><strong>立体声宽度</strong><em className="ag-tabular">{Math.round(dsp.stereoWidth * 100)}%</em></span>
        <input type="range" min={0.5} max={1.8} step={0.05} value={dsp.stereoWidth} aria-label="立体声宽度" onChange={(e) => updateDspSettings({ stereoWidth: Number(e.target.value) })} />
      </label>
      <label className="ss-slider">
        <span className="ss-slider-head"><strong>耳机交叉馈送 Crossfeed</strong><em className="ag-tabular">{Math.round(dsp.crossfeed)}%</em></span>
        <input type="range" min={0} max={100} step={1} value={dsp.crossfeed} aria-label="耳机交叉馈送" onChange={(e) => updateDspSettings({ crossfeed: Number(e.target.value) })} />
      </label>
      <label className="ss-slider">
        <span className="ss-slider-head"><strong>胆味温暖度</strong><em className="ag-tabular">{Math.round(dsp.tubeDrive)}%</em></span>
        <input type="range" min={0} max={100} step={1} value={dsp.tubeDrive} aria-label="胆味温暖度" onChange={(e) => updateDspSettings({ tubeDrive: Number(e.target.value) })} />
      </label>
      <div className="ss-row">
        <span>
          <strong>夜间等响度补偿 {dsp.dynamicLoudness && player.volume < 0.55 && player.volume > 0.001 ? <em className="ss-loud-dot" title="正在补偿">●</em> : null}</strong>
          <small>音量低于 55% 时自动抬起暖低频与空气感（当前音量 {Math.round(player.volume * 100)}%）</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={dsp.dynamicLoudness}
          aria-label="夜间等响度补偿"
          className={dsp.dynamicLoudness ? 'ss-switch on' : 'ss-switch'}
          onClick={() => updateDspSettings({ dynamicLoudness: !dsp.dynamicLoudness })}
        >
          <i />
        </button>
      </div>
    </div>
  );
}
