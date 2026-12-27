/**
 * BIB-35 · Smart Phrase Tokenizer for MV Kinetic Lyric Choreography
 * Splits lyric lines cleanly on Chinese/English punctuation and balanced
 * semantic chunks (5–9 chars) so orphan breaks like "像替 / 今晚按下慢放键" never occur.
 */

const SPLIT_PUNCT_RE = /([，。、？！；：—…,.!?;:]+)/;
const KEEP_PUNCT_RE = /^[？！?!…]$/;
const TRAILING_WEAK_CHARS = new Set([
  '的', '了', '着', '过', '在', '把', '被', '像', '替', '向', '与', '和',
  '从', '到', '给', '让', '将', '为', '于', '之', '而', '但', '却', '也', '随', '沿', '同', '跟',
  '都', '就', '还', '又', '很', '太', '更', '最', '不', '没', '别', '请',
]);

function cjkLen(str: string): number {
  let n = 0;
  for (const ch of Array.from(str)) {
    n += /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(ch) ? 1 : 0.55;
  }
  return n;
}

function splitUnpunctuatedCjk(segment: string): string[] {
  const chars = Array.from(segment.trim());
  const len = chars.length;
  if (len <= 9) return [segment.trim()];

  // Determine balanced number of chunks (each ideally 5–9 chars)
  const chunkCount = len <= 16 ? 2 : Math.min(3, Math.ceil(len / 7));
  const out: string[] = [];
  let cursor = 0;

  for (let k = 0; k < chunkCount; k += 1) {
    const remaining = len - cursor;
    const slotsLeft = chunkCount - k;
    if (slotsLeft === 1) {
      out.push(chars.slice(cursor).join('').trim());
      break;
    }
    let cut = Math.round(remaining / slotsLeft);
    // Avoid leaving a weak/preposition character dangling at the end of a phrase
    const minCut = Math.max(4, cut - 2);
    const maxCut = Math.min(remaining - 4, cut + 2);
    let bestCut = cut;
    if (TRAILING_WEAK_CHARS.has(chars[cursor + cut - 1])) {
      if (cut - 1 >= minCut && !TRAILING_WEAK_CHARS.has(chars[cursor + cut - 2])) {
        bestCut = cut - 1;
      } else if (cut + 1 <= maxCut && !TRAILING_WEAK_CHARS.has(chars[cursor + cut])) {
        bestCut = cut + 1;
      }
    }
    out.push(chars.slice(cursor, cursor + bestCut).join('').trim());
    cursor += bestCut;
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
      // Keep expressive punctuation (? ! …) attached to previous clause; drop editorial commas/periods
      if (rawClauses.length > 0 && KEEP_PUNCT_RE.test(tok[0])) {
        rawClauses[rawClauses.length - 1] += tok[0];
      }
    } else {
      rawClauses.push(tok);
    }
  }

  // 2. Refine each clause into balanced 5–9 char phrases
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
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${p}`;
    } else {
      merged.push(p);
    }
  }

  // Cap at 3 visual blocks so choreography stays airy and uncrowded
  if (merged.length > 3) {
    return [merged[0], merged[1], merged.slice(2).join(' · ')];
  }
  return merged.length > 0 ? merged : [text];
}
