/** BIB-33 · 动感歌词工具：逐字拆分与大字节奏分块 */

export interface KineticUnit {
  text: string;
  /** 参与逐字进度的权重（空白与标点为 0，不单独弹跳） */
  weight: number;
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const WORD_RE = /[A-Za-z0-9\u00c0-\u024f'’\-]/;
const SPACE_RE = /\s/;
const PUNCT_RE = /[，。！？、；：,.!?;:~…—「」『』“”"'（）()\[\]【】]/;

/** 中日韩逐字、拉丁按词拆分；空白与标点保留为独立单元但不参与弹跳。 */
export function splitKineticUnits(raw: string): KineticUnit[] {
  const chars = Array.from(raw);
  const units: KineticUnit[] = [];
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    if (CJK_RE.test(c)) {
      units.push({ text: c, weight: 1 });
      i += 1;
    } else if (WORD_RE.test(c)) {
      let j = i + 1;
      while (j < chars.length && WORD_RE.test(chars[j]) && !CJK_RE.test(chars[j])) j += 1;
      units.push({ text: chars.slice(i, j).join(''), weight: 1 });
      i = j;
    } else {
      let j = i + 1;
      while (j < chars.length && !CJK_RE.test(chars[j]) && !WORD_RE.test(chars[j])) j += 1;
      units.push({ text: chars.slice(i, j).join(''), weight: 0 });
      i = j;
    }
  }
  return units;
}

export type KineticState = 'sung' | 'singing' | 'next';

/** 按整句进度 0..1 计算每个单元的状态。 */
export function kineticStates(units: KineticUnit[], progress: number): KineticState[] {
  const total = units.reduce((s, u) => s + u.weight, 0) || 1;
  const p = Math.max(0, Math.min(1, progress));
  if (p <= 0) return units.map(() => 'next' as KineticState);
  const head = p * total;
  let acc = 0;
  return units.map((u) => {
    if (u.weight === 0) {
      // 空白/标点跟随它前面的字
      return acc <= head - 0.0001 || progress >= 1 ? (progress >= 1 ? 'sung' : acc < head ? 'sung' : 'next') : 'next';
    }
    const start = acc;
    const end = acc + u.weight;
    acc = end;
    if (progress >= 1 || head >= end) return 'sung';
    if (head >= start) return 'singing';
    return 'next';
  });
}

/** 大字节奏：把一句歌词拆成 2–3 个错落分块（优先按标点/空格，否则按字数均分）。 */
export function splitPosterChunks(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  const len = Array.from(text).length;
  if (len <= 4) return [text];

  const pieces: string[] = [];
  let buf = '';
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    buf += c;
    const next = chars[i + 1];
    if ((PUNCT_RE.test(c) || SPACE_RE.test(c)) && next && !PUNCT_RE.test(next)) {
      pieces.push(buf.trim());
      buf = '';
    }
  }
  if (buf.trim()) pieces.push(buf.trim());

  let chunks = pieces.filter(Boolean);
  if (chunks.length >= 2 && chunks.length <= 3 && chunks.every((c) => Array.from(c).length >= 2)) {
    return chunks;
  }
  if (chunks.length >= 2 && chunks.length <= 3 && len > 12) {
    // 分块过长会在手机上折行：改按字数均分成 3 块
    const out: string[] = [];
    const per = Math.ceil(len / 3);
    const all = Array.from(text);
    for (let i = 0; i < len; i += per) out.push(all.slice(i, i + per).join('').trim());
    return out.filter(Boolean);
  }
  if (chunks.length > 3) {
    // 合并成 3 块，尽量均衡
    const merged: string[] = ['', '', ''];
    const target = Array.from(chunks.join('')).length / 3;
    let k = 0;
    for (const p of chunks) {
      if (k < 2 && Array.from(merged[k]).length >= target && merged[k]) k += 1;
      merged[k] += (merged[k] && /^[A-Za-z0-9]/.test(p) && /[A-Za-z0-9]$/.test(merged[k]) ? ' ' : '') + p;
    }
    return merged.filter(Boolean);
  }

  // 没有合适的标点：按字数均分
  const parts = len >= 11 ? 3 : 2;
  const hasLatin = /[A-Za-z]/.test(text);
  if (hasLatin && /\s/.test(text)) {
    const words = text.split(/\s+/);
    if (words.length >= parts) {
      const out: string[] = [];
      const per = Math.ceil(words.length / parts);
      for (let i = 0; i < words.length; i += per) out.push(words.slice(i, i + per).join(' '));
      return out;
    }
  }
  const out: string[] = [];
  const per = Math.ceil(len / parts);
  for (let i = 0; i < len; i += per) out.push(chars.slice(i, i + per).join(''));
  return out;
}
