import { useEffect, useMemo, useState } from 'react';
import { getDspSettings, type ReverbMode } from '../audio/dspEngine';
import { AMBIENCE_CHANNELS, getAmbienceLevels } from '../audio/ambienceEngine';

const JOURNAL_KEY = 'afterglow.journal.v1';
const JOURNAL_EVENT = 'afterglow:journal-updated';
const MAX_ENTRIES = 120;

export interface JournalEntry {
  id: string;
  title: string;
  artist: string;
  source: string;
  timestamp: number;
  hour: number; // 0..23
  durationSec: number;
  room: string;
  ambience: string[];
}

const ROOM_LABELS: Record<ReverbMode, string> = {
  off: '原声直通',
  vinyl_room: '深夜唱片房',
  concert_hall: '音乐厅',
  rain_car: '雨夜车厢',
};

function describeTimeOfDay(hour: number): { label: string; color: string } {
  if (hour >= 0 && hour < 5) return { label: '深夜微醺', color: '#9ab0e6' };
  if (hour >= 5 && hour < 9) return { label: '晨光初醒', color: '#e89b84' };
  if (hour >= 9 && hour < 13) return { label: '上午晴光', color: '#f2bd78' };
  if (hour >= 13 && hour < 17) return { label: '午后慢行', color: '#f4a261' };
  if (hour >= 17 && hour < 21) return { label: '傍晚', color: '#e76f51' };
  return { label: '暮色私听', color: '#d4849a' };
}

function hourArcColor(hour: number): string {
  return describeTimeOfDay(hour).color;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatClockTime(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function readJournalEntries(): JournalEntry[] {
  try {
    const raw = localStorage.getItem(JOURNAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is JournalEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.timestamp === 'number' &&
        typeof item.hour === 'number',
    );
  } catch {
    return [];
  }
}

function writeJournalEntries(entries: JournalEntry[]): void {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
    window.dispatchEvent(new Event(JOURNAL_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function recordJournalSession(input: {
  title: string;
  artist: string;
  source: string;
  durationSec?: number;
}): string {
  const now = new Date();
  const dsp = getDspSettings();
  const amb = getAmbienceLevels();
  const activeAmbience = AMBIENCE_CHANNELS.filter((ch) => (amb[ch.id] ?? 0) > 0.02).map((ch) => ch.label);
  const id = `j-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`;
  const entry: JournalEntry = {
    id,
    title: input.title || '未命名曲目',
    artist: input.artist || '未知歌手',
    source: input.source,
    timestamp: now.getTime(),
    hour: now.getHours(),
    durationSec: Math.max(10, Math.round(input.durationSec ?? 30)),
    room: ROOM_LABELS[dsp.reverbMode] || '原声直通',
    ambience: activeAmbience,
  };
  const prev = readJournalEntries();
  // Avoid duplicating the exact same track within 15 seconds
  const head = prev[0];
  if (head && head.title === entry.title && head.source === entry.source && entry.timestamp - head.timestamp < 15_000) {
    return head.id;
  }
  writeJournalEntries([entry, ...prev]);
  return id;
}

export function updateJournalSessionDuration(id: string | null, elapsedSec: number): void {
  if (!id || !Number.isFinite(elapsedSec) || elapsedSec < 3) return;
  const entries = readJournalEntries();
  const idx = entries.findIndex((e) => e.id === id);
  if (idx < 0) return;
  const nextSec = Math.max(entries[idx].durationSec, Math.round(elapsedSec));
  if (nextSec === entries[idx].durationSec) return;
  entries[idx] = { ...entries[idx], durationSec: nextSec };
  writeJournalEntries(entries);
}

export function useSoundJournal(): JournalEntry[] {
  const [entries, setEntries] = useState<JournalEntry[]>(() => readJournalEntries());
  useEffect(() => {
    const sync = () => setEntries(readJournalEntries());
    window.addEventListener(JOURNAL_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(JOURNAL_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return entries;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

interface SoundJournalProps {
  capsuleCount: number;
  onPlayShowcase: () => void;
}

export function SoundJournal({ capsuleCount, onPlayShowcase }: SoundJournalProps) {
  const entries = useSoundJournal();
  const currentHour = new Date().getHours();

  const stats = useMemo(() => {
    const hourWeights = new Array<number>(24).fill(0);
    let totalSec = 0;
    for (const entry of entries) {
      const h = ((entry.hour % 24) + 24) % 24;
      hourWeights[h] += Math.max(1, Math.round(entry.durationSec / 30));
      totalSec += entry.durationSec;
    }
    const maxWeight = Math.max(1, ...hourWeights);

    // Find dominant 2-hour window
    let bestHour = currentHour;
    let bestScore = -1;
    for (let h = 0; h < 24; h += 1) {
      const score = hourWeights[h] + hourWeights[(h + 1) % 24] * 0.65;
      if (score > bestScore) {
        bestScore = score;
        bestHour = h;
      }
    }

    const hasData = entries.length > 0;
    const dominantMeta = describeTimeOfDay(bestHour);
    const windowEnd = (bestHour + 2) % 24;
    const dominantWindow = `${pad2(bestHour)}:00–${pad2(windowEnd)}:00`;
    const totalMinutes = Math.max(hasData ? 1 : 0, Math.round(totalSec / 60));

    return {
      hourWeights,
      maxWeight,
      hasData,
      dominantLabel: hasData ? dominantMeta.label : '暂无记录',
      dominantWindow: hasData ? dominantWindow : '尚未点亮节律',
      dominantColor: hasData ? dominantMeta.color : '#5b7cd6',
      totalSessions: entries.length,
      totalMinutes,
      recent: entries.slice(0, 5),
    };
  }, [entries, currentHour]);

  const cx = 130;
  const cy = 130;
  const nowPos = polarToCartesian(cx, cy, 102, currentHour * 15 + 7.5);

  return (
    <section className="pf-section pf-journal-section" aria-label="听歌统计">
      <div className="pf-section-head">
        <div>
          <h2>听歌统计 · 24 小时分布</h2>
          <p>按小时统计你的听歌时长</p>
        </div>
        <span className="pf-journal-pill ag-tabular">
          {stats.totalSessions} 次聆听 · {capsuleCount} 枚胶囊
        </span>
      </div>

      <div className="pf-journal-card">
        <div className="pf-clock-col">
          <svg
            className="pf-twilight-clock"
            viewBox="0 0 260 260"
            role="img"
            aria-label={`24 小时听歌时段分布，最常聆听时段 ${stats.dominantLabel} ${stats.dominantWindow}`}
          >
            <defs>
              <filter id="ag-clock-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <radialGradient id="ag-clock-core" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={stats.dominantColor} stopOpacity="0.16" />
                <stop offset="100%" stopColor="#0b0a10" stopOpacity="0" />
              </radialGradient>
            </defs>

            <circle cx={cx} cy={cy} r={96} fill="url(#ag-clock-core)" />
            <circle cx={cx} cy={cy} r={94} fill="none" stroke="rgba(255,240,232,0.08)" strokeWidth="1" />
            <circle cx={cx} cy={cy} r={76} fill="none" stroke="rgba(255,240,232,0.06)" strokeWidth="10" />
            <circle cx={cx} cy={cy} r={54} fill="none" stroke="rgba(255,240,232,0.05)" strokeWidth="1" strokeDasharray="2 5" />

            {/* 24 subtle radial ticks */}
            {Array.from({ length: 24 }, (_, h) => {
              const angle = h * 15;
              const isCardinal = h % 6 === 0;
              const p1 = polarToCartesian(cx, cy, isCardinal ? 89 : 91, angle);
              const p2 = polarToCartesian(cx, cy, 96, angle);
              return (
                <line
                  key={`tick-${h}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isCardinal ? 'rgba(255,240,232,0.34)' : 'rgba(255,240,232,0.12)'}
                  strokeWidth={isCardinal ? 1.4 : 1}
                />
              );
            })}

            {/* Luminous hourly listening arcs */}
            {stats.hourWeights.map((weight, h) => {
              if (weight <= 0) return null;
              const ratio = Math.min(1, weight / stats.maxWeight);
              const startAngle = h * 15 + 1.4;
              const endAngle = (h + 1) * 15 - 1.4;
              const color = hourArcColor(h);
              return (
                <path
                  key={`arc-${h}`}
                  d={describeArc(cx, cy, 76, startAngle, endAngle)}
                  fill="none"
                  stroke={color}
                  strokeWidth={6 + ratio * 7}
                  strokeLinecap="round"
                  strokeOpacity={0.42 + ratio * 0.56}
                  filter="url(#ag-clock-glow)"
                />
              );
            })}

            {/* Current hour marker dot */}
            <circle cx={nowPos.x} cy={nowPos.y} r="3.4" fill="rgb(var(--ag-rgb))" filter="url(#ag-clock-glow)" />

            {/* Cardinal hour labels */}
            <text x={cx} y={20} textAnchor="middle" className="pf-clock-cardinal">00</text>
            <text x={244} y={cy + 4} textAnchor="middle" className="pf-clock-cardinal">06</text>
            <text x={cx} y={248} textAnchor="middle" className="pf-clock-cardinal">12</text>
            <text x={16} y={cy + 4} textAnchor="middle" className="pf-clock-cardinal">18</text>

            {/* Center dominant listening window */}
            <text x={cx} y={cy - 10} textAnchor="middle" className="pf-clock-kicker">
              {stats.hasData ? '最常聆听' : '听歌时段'}
            </text>
            <text x={cx} y={cy + 10} textAnchor="middle" className="pf-clock-dominant">
              {stats.dominantLabel}
            </text>
            <text x={cx} y={cy + 28} textAnchor="middle" className="pf-clock-window">
              {stats.dominantWindow}
            </text>
          </svg>
        </div>

        <div className="pf-footprint-col">
          <div className="pf-footprint-head">
            <strong>今日 / 近期播放记录</strong>
            <div className="pf-footprint-metrics ag-tabular">
              <span>{stats.totalSessions} 次播放</span>
              <span>·</span>
              <span>{stats.totalMinutes} 分钟</span>
              <span>·</span>
              <span>{capsuleCount} 枚时空胶囊</span>
            </div>
          </div>

          {stats.recent.length > 0 ? (
            <ul className="pf-footprint-list">
              {stats.recent.map((entry) => {
                const tod = describeTimeOfDay(entry.hour);
                const sceneTag = entry.ambience.length > 0
                  ? `${entry.room} · ${entry.ambience[0]}`
                  : entry.room;
                return (
                  <li key={entry.id} className="pf-footprint-row">
                    <span
                      className="pf-footprint-time ag-tabular"
                      style={{ '--tod-color': tod.color } as React.CSSProperties}
                    >
                      <em>{tod.label.slice(0, 2)}</em>
                      {formatClockTime(entry.timestamp)}
                    </span>
                    <div className="pf-footprint-track">
                      <strong>{entry.title}</strong>
                      <small>{entry.artist}</small>
                    </div>
                    <span className="pf-footprint-scene">{sceneTag}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="pf-footprint-empty">
              <p>还没有声音足迹。播放一首喜欢的歌，或试听示例曲，节律环就会在当前时刻亮起暖光。</p>
              <button type="button" className="pf-mini-btn primary spring-press" onClick={onPlayShowcase}>
                试听示例曲，点亮节律环
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
