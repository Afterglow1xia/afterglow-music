import { usePlayer } from '../player';
import { makeShowcaseSvgCover } from '../covers/resolve';
import { formatDuration } from '../format';
import { SHOWCASE_TRACKS, type ShowcaseMoodId } from '../audio/showcaseSynth';

type Mood = {
  id: ShowcaseMoodId;
  trackId: string;
  title: string;
  desc: string;
  startAt: number;
};

/**
 * BIB-40 · 发现页「推荐试听」：去掉三张大块占位卡，改为可直接播放的歌曲列表，
 * 顶部只留一条随专辑色轻染的圆弧形氛围带。
 */
export function ShowcaseList({
  moods,
  onPlayAt,
  desktop = false,
}: {
  moods: readonly Mood[];
  onPlayAt: (startAt: number, moodId: ShowcaseMoodId) => void;
  desktop?: boolean;
}) {
  const player = usePlayer();
  const currentTrackId = player.item?.source === 'showcase' ? player.item.sourceTrackId : null;
  const playing = player.status === 'playing';
  const fillId = desktop ? 'agArcFillD' : 'agArcFillM';

  return (
    <section className={`ag-shelf ag-taste${desktop ? ' ag-dd-shelf' : ''}`} aria-label="推荐试听">
      <div className="ag-taste-arc" aria-hidden="true">
        <svg viewBox={desktop ? '0 0 1200 56' : '0 0 1200 42'} preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
              <stop offset="20%" stopColor="currentColor" stopOpacity="0.45" />
              <stop offset="80%" stopColor="currentColor" stopOpacity="0.45" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* BIB-45 r2 · 细雾弧线：2px，两端淡出 */}
          <path
            className="ag-taste-arc-band"
            d={desktop ? 'M0 50 Q 600 -30 1200 50' : 'M0 36 Q 600 -20 1200 36'}
            fill="none"
            stroke={`url(#${fillId})`}
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div className="ag-shelf-head ag-taste-head">
        <h2>推荐试听</h2>
        <button type="button" className="ag-shelf-more ag-taste-all" onClick={() => onPlayAt(0, moods[0]?.id ?? 'horizon')}>
          <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8.5 5.8v12.4l10.2-6.2L8.5 5.8z" fill="currentColor" /></svg>
          播放全部
        </button>
      </div>

      <ol className="ag-taste-list">
        {moods.map((mood, index) => {
          const meta = SHOWCASE_TRACKS[mood.id];
          const active = currentTrackId === mood.trackId;
          const [name, moodText] = mood.title.split(' · ');
          return (
            <li key={mood.id} className="ag-taste-item">
              <button
                type="button"
                className={`ag-taste-row${active ? ' is-active' : ''}`}
                onClick={() => {
                  // BIB-44 · 当前这首：播放中点一下暂停（保留进度），暂停中点一下从原处继续。
                  if (active) {
                    player.toggle();
                    return;
                  }
                  onPlayAt(mood.startAt, mood.id);
                }}
                aria-current={active ? 'true' : undefined}
                aria-label={active && playing ? `暂停 ${mood.title}` : active ? `继续播放 ${mood.title}` : `播放 ${mood.title}`}
              >
                <span className="ag-taste-index ag-tabular" aria-hidden="true">
                  {active ? (
                    <span className={`eq${playing ? ' playing' : ''}`}><i /><i /><i /></span>
                  ) : (
                    String(index + 1).padStart(2, '0')
                  )}
                </span>
                <img className="ag-taste-cover" src={makeShowcaseSvgCover(mood.trackId)} alt="" aria-hidden="true" />
                <span className="ag-taste-meta">
                  <strong>{name}</strong>
                  <small>{desktop
                    ? [moodText, meta?.artist, (meta?.album ?? mood.desc).split(' · ')[0]].filter(Boolean).join(' · ')
                    : [moodText ?? mood.desc, meta?.artist].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="ag-taste-dur ag-tabular">{formatDuration(meta?.durationMs ?? 45000)}</span>
                <span className="ag-taste-play" aria-hidden="true">
                  {active && playing ? (
                    <svg viewBox="0 0 24 24" width="17" height="17"><path d="M6.5 5h3.8v14H6.5zM13.7 5h3.8v14h-3.8z" fill="currentColor" /></svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="16" height="16"><path d="M8.5 5.8v12.4l10.2-6.2L8.5 5.8z" fill="currentColor" /></svg>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
