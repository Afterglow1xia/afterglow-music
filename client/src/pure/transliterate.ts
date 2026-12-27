/**
 * 歌词音译引擎（纯前端、100% 离线）。
 * 优先级 1：歌词自带的原生音译轨（网易云 romalrc、本地 .roma.lrc、自定义音源 roma 字段）。
 * 优先级 2：韩文谚文 → 韩国文化观光部罗马字表记法；日文假名 → 赫本式罗马字。
 * 纯中文 / 纯拉丁且没有原生音译轨时返回 null，不输出乱码。
 */

import type { LyricLine } from '../../../shared/types';

export type TransliterableLine = LyricLine & {
  /** 服务端自动生成的音译（非原生音译轨）会带上此标记 */
  romanizationAuto?: boolean;
  roma?: string;
  transliteration?: string;
};

const HANGUL_CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const HANGUL_JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const HANGUL_JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'p', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];

const KANA: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
};

const DIGRAPH: Record<string, Record<string, string>> = {
  き: { ゃ: 'kya', ゅ: 'kyu', ょ: 'kyo' },
  ぎ: { ゃ: 'gya', ゅ: 'gyu', ょ: 'gyo' },
  し: { ゃ: 'sha', ゅ: 'shu', ょ: 'sho' },
  じ: { ゃ: 'ja', ゅ: 'ju', ょ: 'jo' },
  ち: { ゃ: 'cha', ゅ: 'chu', ょ: 'cho' },
  ぢ: { ゃ: 'ja', ゅ: 'ju', ょ: 'jo' },
  に: { ゃ: 'nya', ゅ: 'nyu', ょ: 'nyo' },
  ひ: { ゃ: 'hya', ゅ: 'hyu', ょ: 'hyo' },
  び: { ゃ: 'bya', ゅ: 'byu', ょ: 'byo' },
  ぴ: { ゃ: 'pya', ゅ: 'pyu', ょ: 'pyo' },
  み: { ゃ: 'mya', ゅ: 'myu', ょ: 'myo' },
  り: { ゃ: 'rya', ゅ: 'ryu', ょ: 'ryo' },
  ふ: { ぁ: 'fa', ぃ: 'fi', ぇ: 'fe', ぉ: 'fo' },
  ゔ: { ぁ: 'va', ぃ: 'vi', ぇ: 've', ぉ: 'vo' },
  て: { ぃ: 'ti' },
  で: { ぃ: 'di' },
  と: { ぅ: 'tu' },
  ど: { ぅ: 'du' },
  う: { ぃ: 'wi', ぇ: 'we', ぉ: 'wo' },
};
DIGRAPH['ち']!['ぇ'] = 'che';
DIGRAPH['し']!['ぇ'] = 'she';
DIGRAPH['じ']!['ぇ'] = 'je';

const SMALL_Y = new Set(['ゃ', 'ゅ', 'ょ']);
const SMALL_VOWEL = new Set(['ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ']);

function kataToHira(char: string): string {
  const code = char.charCodeAt(0);
  // ァ..ヶ → ぁ..ゖ ; ヽヾ 保留
  if (code >= 0x30a1 && code <= 0x30f6) return String.fromCharCode(code - 0x60);
  return char;
}

const isHangul = (text: string) => /[\uac00-\ud7a3]/.test(text);
const isKana = (text: string) => /[\u3041-\u3096\u30a1-\u30fa\u30fc]/.test(text);

/** 韩文谚文逐音节拆解为罗马字，音节之间以空格分隔。 */
export function romanizeHangulSpaced(text: string): string {
  const tokens: string[] = [];
  let latin = '';
  const flushLatin = () => {
    if (latin.trim()) tokens.push(latin.trim());
    latin = '';
  };
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      flushLatin();
      const syllable = code - 0xac00;
      const cho = Math.floor(syllable / 588);
      const jung = Math.floor((syllable % 588) / 28);
      const jong = syllable % 28;
      tokens.push(`${HANGUL_CHO[cho] ?? ''}${HANGUL_JUNG[jung] ?? ''}${HANGUL_JONG[jong] ?? ''}`);
      continue;
    }
    if (/\s/.test(char)) {
      flushLatin();
      continue;
    }
    latin += char;
  }
  flushLatin();
  return tokens.join(' ');
}

/** 日文假名 → 赫本式罗马字（拗音、促音、长音、拨音），每个音拍以空格分隔。汉字原样保留。 */
export function romanizeKanaSpaced(text: string): string {
  const chars = [...text].map(kataToHira);
  const tokens: string[] = [];
  let latin = '';
  let geminate = false;
  const flushLatin = () => {
    if (latin.trim()) tokens.push(latin.trim());
    latin = '';
  };
  const push = (roma: string) => {
    flushLatin();
    let value = roma;
    if (geminate) {
      const first = value[0] ?? '';
      if (first === 'c') value = `t${value}`;
      else if (/[bcdfghjklmpqrstvwxyz]/.test(first)) value = first + value;
      geminate = false;
    }
    tokens.push(value);
  };
  for (let i = 0; i < chars.length; i += 1) {
    const cur = chars[i] ?? '';
    const next = chars[i + 1] ?? '';
    if (cur === 'っ') {
      geminate = true;
      continue;
    }
    if (cur === 'ー') {
      const prev = tokens[tokens.length - 1] ?? '';
      const vowel = [...prev].reverse().find((c) => 'aeiou'.includes(c));
      if (vowel && !latin) tokens.push(vowel);
      continue;
    }
    if ((SMALL_Y.has(next) || SMALL_VOWEL.has(next)) && DIGRAPH[cur]?.[next]) {
      push(DIGRAPH[cur]![next]!);
      i += 1;
      continue;
    }
    if (SMALL_Y.has(cur)) {
      push(cur === 'ゃ' ? 'ya' : cur === 'ゅ' ? 'yu' : 'yo');
      continue;
    }
    if (SMALL_VOWEL.has(cur)) {
      push(KANA[cur] ?? cur);
      continue;
    }
    if (KANA[cur]) {
      push(KANA[cur]!);
      continue;
    }
    if (/\s/.test(cur)) {
      flushLatin();
      geminate = false;
      continue;
    }
    // 汉字、标点、拉丁字母：原样拼接
    geminate = false;
    if (tokens.length && !latin && /[\u4e00-\u9fff]/.test(cur)) {
      // 汉字紧跟假名时另起一段，便于阅读
    }
    latin += cur;
  }
  flushLatin();
  return tokens.join(' ').replace(/\s+/g, ' ').trim();
}

/** 没有原生音译轨时的离线自动音译；中文 / 拉丁返回 null。 */
export function autoTransliterate(text: string): string | null {
  const clean = text.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '').trim();
  if (!clean) return null;
  if (isHangul(clean)) {
    const out = romanizeHangulSpaced(clean);
    return out || null;
  }
  if (isKana(clean)) {
    const out = romanizeKanaSpaced(clean);
    return out || null;
  }
  return null;
}

/** 取一行歌词最终显示的音译文本。 */
export function transliterationFor(line: TransliterableLine): string | null {
  const native = (line.romanizationAuto ? '' : line.romanization ?? '') || line.roma || line.transliteration || '';
  if (native.trim()) return native.trim();
  return autoTransliterate(line.text);
}
