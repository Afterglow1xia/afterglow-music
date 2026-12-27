/**
 * BIB-35 / BIB-36 R2 · Smart Phrase Tokenizer for MV Kinetic Lyric Choreography
 * Uses Intl.Segmenter('zh-CN', { granularity: 'word' }) so multi-character Chinese
 * words (e.g. "一样", "仿佛", "穿过", "玻璃窗") are NEVER split mid-word.
 */

const SPLIT_PUNCT_RE = /([，。、？！；：—…,.!?;:]+)/;
const KEEP_PUNCT_RE = /^[？！?!…]$/;
const TRAILING_WEAK_CHARS = new Set([
  '的', '了', '着', '过', '在', '把', '被', '像', '替', '向', '与', '和',
  '从', '到', '给', '让', '将', '为', '于', '之', '而', '但', '却', '也', '随', '沿', '同', '跟',
  '都', '就', '还', '又', '很', '太', '更', '最', '不', '没', '别', '请',
]);

let zhWordSegmenter: Intl.Segmenter | null | undefined;
function getZhSegmenter(): Intl.Segmenter | null {
  if (zhWordSegmenter !== undefined) return zhWordSegmenter;
  try {
    const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
    zhWordSegmenter = Seg ? new Seg('zh-CN', { granularity: 'word' }) : null;
  } catch {
    zhWordSegmenter = null;
  }
  return zhWordSegmenter;
}

function cjkLen(str: string): number {
  let n = 0;
  for (const ch of Array.from(str)) {
    n += /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(ch) ? 1 : 0.55;
  }
  return n;
}

function segmentWords(text: string): string[] {
  const seg = getZhSegmenter();
  if (!seg) return Array.from(text);
  const words: string[] = [];
  for (const part of seg.segment(text)) {
    if (part.segment) words.push(part.segment);
  }
  return words.length > 0 ? words : Array.from(text);
}

function splitUnpunctuatedCjk(segment: string): string[] {
  const trimmed = segment.trim();
  const chars = Array.from(trimmed);
  const len = chars.length;
  if (len <= 9) return [trimmed];

  const words = segmentWords(trimmed);
  if (words.length <= 1) return [trimmed];

  const chunkCount = len <= 16 ? 2 : Math.min(3, Math.ceil(len / 7));
  const out: string[] = [];
  let wCursor = 0;
  let charCursor = 0;

  for (let k = 0; k < chunkCount; k += 1) {
    const slotsLeft = chunkCount - k;
    if (slotsLeft === 1 || wCursor >= words.length - 1) {
      out.push(words.slice(wCursor).join('').trim());
      break;
    }

    const remainingChars = len - charCursor;
    const target = remainingChars / slotsLeft;
    let bestIdx = wCursor + 1;
    let bestScore = Infinity;
    let accLen = 0;

    for (let i = wCursor; i < words.length - (slotsLeft - 1); i += 1) {
      accLen += Array.from(words[i]).length;
      const tailLen = remainingChars - accLen;
      if (accLen < 2 || tailLen < 2) continue;

      const dist = Math.abs(accLen - target);
      const lastChar = Array.from(words[i]).slice(-1)[0] ?? '';
      const weakPenalty = TRAILING_WEAK_CHARS.has(lastChar) ? 2.2 : 0;
      // Gentle editorial preference for a slightly fuller top phrase on exact ties
      // (e.g. "和弦像晚风一样" [7] / "穿过玻璃窗" [5] over "和弦像晚风" [5] / "一样穿过玻璃窗" [7])
      const balanceBias = accLen >= target ? -0.15 : 0;
      const score = dist + weakPenalty + balanceBias;

      if (score < bestScore) {
        bestScore = score;
        bestIdx = i + 1;
      }
    }

    const chunk = words.slice(wCursor, bestIdx).join('').trim();
    out.push(chunk);
    charCursor += Array.from(chunk).length;
    wCursor = bestIdx;
  }

  return out.filter(Boolean);
}

function splitEnglishSentence(segment: string): string[] {
  const words = segment.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 5 && segment.length <= 28) return [segment.trim()];
  const parts = words.length >= 10 ? 3 : 2;
  const per = Math.ceil(words.length / parts);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += per) {
    out.push(words.slice(i, i + per).join(' '));
  }
  return out.filter(Boolean);
}

export function splitLyricPhrases(raw: string): string[] {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return [];

  // 1. Split on punctuation first
  const tokens = text.split(SPLIT_PUNCT_RE).filter(Boolean);
  const rawClauses: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i].trim();
    if (!tok) continue;
    if (SPLIT_PUNCT_RE.test(tok)) {
      if (rawClauses.length > 0 && KEEP_PUNCT_RE.test(tok[0])) {
        rawClauses[rawClauses.length - 1] += tok[0];
      }
    } else {
      rawClauses.push(tok);
    }
  }

  // 2. Refine each clause into balanced semantic phrases on word boundaries
  const refined: string[] = [];
  for (const clause of rawClauses) {
    const isLatinHeavy = /[A-Za-z]{3,}/.test(clause) && !/[\u4e00-\u9fff]{3,}/.test(clause);
    if (isLatinHeavy) {
      refined.push(...splitEnglishSentence(clause));
    } else if (cjkLen(clause) > 9.5) {
      refined.push(...splitUnpunctuatedCjk(clause));
    } else {
      refined.push(clause);
    }
  }

  // 3. Merge tiny orphan fragments (<= 2 chars) into neighbor
  const merged: string[] = [];
  for (const p of refined) {
    if (merged.length > 0 && Array.from(p).length <= 2) {
      merged[merged.length - 1] = `${merged[merged.length - 1]}${p}`;
    } else {
      merged.push(p);
    }
  }

  return merged.slice(0, 3);
}
