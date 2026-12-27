import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { listCategories, useCategories } from './categories';
import {
  FIELD_META,
  LIMIT_OPTIONS,
  SORT_OPTIONS,
  SOURCE_OPTIONS,
  TIME_SLOTS,
  defaultRule,
  evaluateSmartPlaylist,
  newId,
  type EvalContext,
  type MatchMode,
  type RuleField,
  type SmartPlaylist,
  type SmartRule,
  type SmartSortBy,
  type SmartTrack,
  type SortDir,
  type TimeSlot,
} from './smartPlaylists';

interface Props {
  initial: SmartPlaylist | null;
  tracks: SmartTrack[];
  context: EvalContext;
  onSave: (playlist: SmartPlaylist) => void;
  onClose: () => void;
}

function blank(): SmartPlaylist {
  return {
    id: newId('custom'),
    name: '',
    matchMode: 'all',
    rules: [defaultRule('favorite')],
    sortBy: 'recent',
    sortDir: 'desc',
    limit: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function changeField(rule: SmartRule, field: RuleField): SmartRule {
  const next = defaultRule(field);
  return { ...next, id: rule.id } as SmartRule;
}

export function SmartPlaylistEditor({ initial, tracks, context, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<SmartPlaylist>(() => (initial ? { ...initial, rules: initial.rules.map((r) => ({ ...r })) } : blank()));
  const [error, setError] = useState('');
  const categories = useCategories();
  const categoryOptions = useMemo(() => listCategories(categories.state).filter((c) => c !== '全部'), [categories.state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const previewCount = useMemo(() => {
    try {
      return evaluateSmartPlaylist({ ...draft, limit: null }, tracks, context).length;
    } catch {
      return 0;
    }
  }, [draft, tracks, context]);
  const limitedCount = draft.limit ? Math.min(previewCount, draft.limit) : previewCount;

  const updateRule = (id: string, next: SmartRule) =>
    setDraft((d) => ({ ...d, rules: d.rules.map((r) => (r.id === id ? next : r)) }));

  const save = () => {
    const name = draft.name.trim();
    if (!name) {
      setError('请给这个规则歌单起个名字');
      return;
    }
    if (draft.rules.some((r) => r.field === 'keyword' && !r.value.trim())) {
      setError('关键词条件不能为空');
      return;
    }
    onSave({ ...draft, name: name.slice(0, 30), updatedAt: Date.now() });
  };

  const sourceOptions = useMemo(() => {
    const known = new Map(SOURCE_OPTIONS.map((s) => [s.id, s.label]));
    for (const t of tracks) {
      if (t.source && t.source !== 'showcase' && !known.has(t.source) && !t.source.startsWith('c-')) known.set(t.source, t.sourceName || t.source);
    }
    return [...known.entries()].map(([id, label]) => ({ id, label }));
  }, [tracks]);

  const node = (
    <div className="sp-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sp-modal" role="dialog" aria-modal="true" aria-label={initial ? '编辑规则歌单' : '新建规则歌单'}>
        <header className="sp-modal-head">
          <p className="sp-kicker">{initial ? '编辑规则' : '新建规则歌单'}</p>
          <button type="button" className="sp-close" aria-label="关闭" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
          <input
            className="sp-title-input"
            value={draft.name}
            maxLength={30}
            placeholder="规则歌单名称"
            aria-label="规则歌单名称"
            autoFocus={!initial}
            onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); setError(''); }}
          />
        </header>

        <div className="sp-modal-body">
          <div className="sp-match-row">
            <div className="sp-seg" role="radiogroup" aria-label="条件关系">
              {([['all', '满足全部条件'], ['any', '满足任一条件']] as [MatchMode, string][]).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={draft.matchMode === mode}
                  className={draft.matchMode === mode ? 'on' : ''}
                  onClick={() => setDraft((d) => ({ ...d, matchMode: mode }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="sp-rules" aria-label="条件列表">
            {draft.rules.length === 0 && <p className="sp-hint">还没有条件，将匹配曲库里的全部歌曲。</p>}
            {draft.rules.map((rule, index) => (
              <div className="sp-rule-row" key={rule.id} data-rule-index={index}>
                <span className="sp-rule-join">{index === 0 ? '当' : draft.matchMode === 'any' ? '或' : '且'}</span>
                <select
                  className="sp-select sp-rule-field"
                  aria-label="条件字段"
                  value={rule.field}
                  onChange={(e) => updateRule(rule.id, changeField(rule, e.target.value as RuleField))}
                >
                  {FIELD_META.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
                <RuleOperator rule={rule} onChange={(next) => updateRule(rule.id, next)} />
                <RuleValue
                  rule={rule}
                  categories={categoryOptions}
                  sources={sourceOptions}
                  onChange={(next) => updateRule(rule.id, next)}
                />
                <button
                  type="button"
                  className="sp-rule-del"
                  aria-label="删除条件"
                  onClick={() => setDraft((d) => ({ ...d, rules: d.rules.filter((r) => r.id !== rule.id) }))}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 12h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              </div>
            ))}
            <button
              type="button"
              className="sp-add-rule"
              onClick={() => setDraft((d) => ({ ...d, rules: [...d.rules, defaultRule(d.rules.length === 0 ? 'category' : 'playCount')] }))}
            >
              <span aria-hidden="true">+</span> 添加条件
            </button>
          </div>

          <div className="sp-sort-grid">
            <label className="sp-field">
              <span>排序</span>
              <select className="sp-select" aria-label="排序方式" value={draft.sortBy} onChange={(e) => setDraft((d) => ({ ...d, sortBy: e.target.value as SmartSortBy }))}>
                {SORT_OPTIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <label className="sp-field">
              <span>顺序</span>
              <select className="sp-select" aria-label="排序顺序" value={draft.sortDir} onChange={(e) => setDraft((d) => ({ ...d, sortDir: e.target.value as SortDir }))}>
                <option value="desc">降序</option>
                <option value="asc">升序</option>
              </select>
            </label>
            <label className="sp-field">
              <span>数量上限</span>
              <select
                className="sp-select"
                aria-label="数量上限"
                value={draft.limit ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, limit: e.target.value ? Number(e.target.value) : null }))}
              >
                {LIMIT_OPTIONS.map((n) => <option key={String(n)} value={n ?? ''}>{n ? n + ' 首' : '不限'}</option>)}
                {draft.limit && !LIMIT_OPTIONS.includes(draft.limit) && <option value={draft.limit}>{draft.limit} 首</option>}
              </select>
            </label>
          </div>
        </div>

        <footer className="sp-modal-foot">
          <p className="sp-preview" aria-live="polite">
            匹配 <b>{previewCount}</b> 首
            {draft.limit && previewCount > draft.limit ? <small>（取前 {limitedCount} 首）</small> : null}
          </p>
          {error && <p className="sp-error" role="alert">{error}</p>}
          <div className="sp-foot-actions">
            <button type="button" className="sp-text-btn quiet" onClick={onClose}>取消</button>
            <button type="button" className="sp-pill-btn primary" onClick={save}>保存</button>
          </div>
        </footer>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}

function RuleOperator({ rule, onChange }: { rule: SmartRule; onChange: (r: SmartRule) => void }) {
  const options: [string, string][] = (() => {
    switch (rule.field) {
      case 'category':
        return [['is', '是'], ['isNot', '不是']];
      case 'favorite':
        return [['is', '是']];
      case 'duration':
        return [['gte', '不少于 ≥'], ['lte', '不超过 ≤']];
      case 'playCount':
        return [['gte', '≥'], ['lte', '≤'], ['eq', '=']];
      case 'timeSlot':
        return [['in', '属于']];
      case 'lastPlayedDays':
        return [['olderThan', '超过 N 天未听'], ['within', 'N 天内听过']];
      case 'keyword':
        return [['contains', '包含'], ['notContains', '不包含']];
      case 'source':
        return [['is', '是']];
    }
  })();
  return (
    <select
      className="sp-select sp-rule-op"
      aria-label="条件运算符"
      value={rule.op}
      onChange={(e) => onChange({ ...rule, op: e.target.value } as SmartRule)}
    >
      {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </select>
  );
}

function RuleValue({
  rule,
  categories,
  sources,
  onChange,
}: {
  rule: SmartRule;
  categories: string[];
  sources: { id: string; label: string }[];
  onChange: (r: SmartRule) => void;
}) {
  switch (rule.field) {
    case 'category': {
      const opts = categories.includes(rule.value) ? categories : [rule.value, ...categories];
      return (
        <select className="sp-select sp-rule-val" aria-label="分类" value={rule.value} onChange={(e) => onChange({ ...rule, value: e.target.value })}>
          {opts.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      );
    }
    case 'favorite':
      return (
        <select className="sp-select sp-rule-val" aria-label="喜欢状态" value={rule.value ? 'true' : 'false'} onChange={(e) => onChange({ ...rule, value: e.target.value === 'true' })}>
          <option value="true">已喜欢</option>
          <option value="false">未喜欢</option>
        </select>
      );
    case 'duration':
      return (
        <span className="sp-rule-val sp-num">
          <input className="sp-input" type="number" min={0} step={0.5} aria-label="时长（分钟）" value={rule.value} onChange={(e) => onChange({ ...rule, value: Math.max(0, Number(e.target.value) || 0) })} />
          <em>分钟</em>
        </span>
      );
    case 'playCount':
      return (
        <span className="sp-rule-val sp-num">
          <input className="sp-input" type="number" min={0} step={1} aria-label="播放次数" value={rule.value} onChange={(e) => onChange({ ...rule, value: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          <em>次</em>
        </span>
      );
    case 'timeSlot':
      return (
        <select className="sp-select sp-rule-val" aria-label="听歌时段" value={rule.value} onChange={(e) => onChange({ ...rule, value: e.target.value as TimeSlot })}>
          {TIME_SLOTS.map((s) => <option key={s.id} value={s.id}>{s.label} {s.range}</option>)}
        </select>
      );
    case 'lastPlayedDays':
      return (
        <span className="sp-rule-val sp-num">
          <input className="sp-input" type="number" min={1} step={1} aria-label="天数" value={rule.value} onChange={(e) => onChange({ ...rule, value: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} />
          <em>天</em>
        </span>
      );
    case 'keyword':
      return (
        <input className="sp-input sp-rule-val" aria-label="关键词" placeholder="歌名 / 歌手 / 专辑" maxLength={40} value={rule.value} onChange={(e) => onChange({ ...rule, value: e.target.value })} />
      );
    case 'source': {
      const opts = sources.some((s) => s.id === rule.value) ? sources : [{ id: rule.value, label: rule.value }, ...sources];
      return (
        <select className="sp-select sp-rule-val" aria-label="来源" value={rule.value} onChange={(e) => onChange({ ...rule, value: e.target.value })}>
          {opts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      );
    }
  }
}
