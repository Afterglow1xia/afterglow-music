/** 在浏览器里读取音频文件自带的标签（标题、歌手、专辑、时长）。只读常见格式，读不到就交给调用方用文件名兜底。 */

export interface AudioTags {
  title?: string;
  artist?: string;
  album?: string;
  durationMs?: number;
  /** 文件内嵌的歌词（ID3 USLT、Vorbis LYRICS、MP4 ©lyr），没有同名 .lrc 时可以用 */
  lyrics?: string;
}

function latin1(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
}

function clean(value: string | undefined): string | undefined {
  if (value == null) return undefined;
  const text = value.replace(/\0+$/g, '').replace(/^\0+/, '').trim();
  return text ? text : undefined;
}

function decodeText(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 1) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
      return new TextDecoder('utf-16le').decode(bytes);
    }
    if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes);
    if (encoding === 3) return new TextDecoder('utf-8').decode(bytes);
    // ID3v2.3 及以前的 0 表示 ISO-8859-1；中文标签常被写成 GBK，先按 UTF-8 严格尝试。
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      try {
        return new TextDecoder('gbk').decode(bytes);
      } catch {
        return new TextDecoder('latin1').decode(bytes);
      }
    }
  } catch {
    return latin1(bytes, 0, bytes.length);
  }
}

function synchsafe(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14) | ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f);
}

function be32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function findTerminator(bytes: Uint8Array, start: number, end: number, wide: boolean): number {
  let i = start;
  if (wide) {
    while (i + 1 < end && !(bytes[i] === 0 && bytes[i + 1] === 0)) i += 2;
    return i;
  }
  while (i < end && bytes[i] !== 0) i += 1;
  return i;
}

function readId3v2(bytes: Uint8Array): AudioTags | null {
  if (latin1(bytes, 0, 3) !== 'ID3' || bytes.length < 10) return null;
  const version = bytes[3];
  const flags = bytes[5];
  const tagSize = synchsafe(bytes, 6);
  const end = Math.min(bytes.length, 10 + tagSize);
  let offset = 10;
  if (flags & 0x40) {
    if (version === 3) offset += 4 + be32(bytes, 10);
    else if (version === 4) offset += synchsafe(bytes, 10);
  }
  const tags: AudioTags = {};
  const idLength = version === 2 ? 3 : 4;
  const headerLength = version === 2 ? 6 : 10;
  while (offset + headerLength <= end) {
    const id = latin1(bytes, offset, offset + idLength);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let size: number;
    if (version === 2) size = (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5];
    else if (version === 4) size = synchsafe(bytes, offset + 4);
    else size = be32(bytes, offset + 4);
    const body = offset + headerLength;
    if (size <= 0 || body + size > bytes.length) break;
    const frame = bytes.subarray(body, body + size);
    const set = (key: 'title' | 'artist' | 'album') => {
      if (frame.length > 1 && !tags[key]) tags[key] = clean(decodeText(frame.subarray(1), frame[0]).split('\0')[0]);
    };
    if (id === 'TIT2' || id === 'TT2') set('title');
    else if (id === 'TPE1' || id === 'TP1') set('artist');
    else if (id === 'TALB' || id === 'TAL') set('album');
    else if ((id === 'TLEN' || id === 'TLE') && frame.length > 1) {
      const ms = Number(decodeText(frame.subarray(1), frame[0]).replace(/\0/g, ''));
      if (Number.isFinite(ms) && ms > 0) tags.durationMs = Math.round(ms);
    } else if ((id === 'USLT' || id === 'ULT') && frame.length > 4 && !tags.lyrics) {
      const encoding = frame[0];
      const wide = encoding === 1 || encoding === 2;
      const descEnd = findTerminator(frame, 4, frame.length, wide);
      const start = Math.min(frame.length, descEnd + (wide ? 2 : 1));
      tags.lyrics = clean(decodeText(frame.subarray(start), encoding));
    }
    offset = body + size;
  }
  return tags;
}

function readId3v1(bytes: Uint8Array): AudioTags | null {
  if (bytes.length < 128) return null;
  const start = bytes.length - 128;
  if (latin1(bytes, start, start + 3) !== 'TAG') return null;
  const field = (from: number, to: number) => clean(decodeText(bytes.subarray(start + from, start + to), 0));
  return { title: field(3, 33), artist: field(33, 63), album: field(63, 93) };
}

function readVorbisComments(block: Uint8Array, littleEndianHeader: boolean): AudioTags {
  const tags: AudioTags = {};
  const u32 = (offset: number) =>
    littleEndianHeader
      ? (block[offset] | (block[offset + 1] << 8) | (block[offset + 2] << 16) | (block[offset + 3] << 24)) >>> 0
      : be32(block, offset);
  let cursor = 0;
  if (cursor + 4 > block.length) return tags;
  const vendorLength = u32(cursor);
  cursor += 4 + vendorLength;
  if (cursor + 4 > block.length) return tags;
  const count = u32(cursor);
  cursor += 4;
  for (let i = 0; i < count && cursor + 4 <= block.length; i += 1) {
    const length = u32(cursor);
    cursor += 4;
    if (length < 0 || cursor + length > block.length) break;
    const entry = new TextDecoder('utf-8').decode(block.subarray(cursor, cursor + length));
    cursor += length;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).toUpperCase();
    const value = clean(entry.slice(eq + 1));
    if (!value) continue;
    if (key === 'TITLE' && !tags.title) tags.title = value;
    else if ((key === 'ARTIST' || key === 'ALBUMARTIST') && !tags.artist) tags.artist = value;
    else if (key === 'ALBUM' && !tags.album) tags.album = value;
    else if ((key === 'LYRICS' || key === 'UNSYNCEDLYRICS') && !tags.lyrics) tags.lyrics = value;
  }
  return tags;
}

function readFlac(bytes: Uint8Array): AudioTags | null {
  if (latin1(bytes, 0, 4) !== 'fLaC') return null;
  let tags: AudioTags = {};
  let offset = 4;
  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const type = header & 0x7f;
    const length = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    const block = bytes.subarray(offset + 4, offset + 4 + length);
    if (type === 0 && block.length >= 18) {
      // STREAMINFO：第 10 字节起 20 位采样率 + 3 位声道 + 5 位位深 + 36 位总采样数
      const sampleRate = (block[10] << 12) | (block[11] << 4) | (block[12] >> 4);
      const totalSamples = (block[13] & 0x0f) * 2 ** 32 + be32(block, 14);
      if (sampleRate > 0 && totalSamples > 0) tags.durationMs = Math.round((totalSamples / sampleRate) * 1000);
    } else if (type === 4) {
      tags = { ...readVorbisComments(block, true), durationMs: tags.durationMs };
    }
    offset += 4 + length;
    if (header & 0x80) break;
  }
  return tags;
}

function readOgg(bytes: Uint8Array): AudioTags | null {
  if (latin1(bytes, 0, 4) !== 'OggS') return null;
  const head = Math.min(bytes.length, 128 * 1024);
  const slice = bytes.subarray(0, head);
  const marker = (name: string) => {
    const raw = new TextEncoder().encode(name);
    for (let i = 0; i + raw.length < slice.length; i += 1) {
      let ok = true;
      for (let j = 0; j < raw.length; j += 1) if (slice[i + j] !== raw[j]) { ok = false; break; }
      if (ok) return i + raw.length;
    }
    return -1;
  };
  let at = marker('\x03vorbis');
  if (at < 0) at = marker('OpusTags');
  if (at < 0) return {};
  // Ogg 页会插入分段表，评论区可能被切开；这里只处理评论完整落在同一段的常见情况。
  return readVorbisComments(slice.subarray(at), true);
}

function readMp4(bytes: Uint8Array): AudioTags | null {
  if (latin1(bytes, 4, 8) !== 'ftyp') return null;
  const tags: AudioTags = {};
  const walk = (start: number, end: number, depth: number) => {
    let offset = start;
    while (offset + 8 <= end && depth < 6) {
      let size = be32(bytes, offset);
      const type = latin1(bytes, offset + 4, offset + 8);
      let header = 8;
      if (size === 1 && offset + 16 <= end) {
        size = be32(bytes, offset + 8) * 2 ** 32 + be32(bytes, offset + 12);
        header = 16;
      } else if (size === 0) size = end - offset;
      if (size < header || offset + size > end) return;
      const body = offset + header;
      const stop = offset + size;
      if (type === 'moov' || type === 'udta' || type === 'trak' || type === 'mdia') walk(body, stop, depth + 1);
      else if (type === 'meta') walk(body + 4, stop, depth + 1);
      else if (type === 'ilst') walk(body, stop, depth + 1);
      else if (type === 'mvhd' && body + 24 <= stop) {
        const version = bytes[body];
        const timescale = version === 1 ? be32(bytes, body + 20) : be32(bytes, body + 12);
        const duration = version === 1 ? be32(bytes, body + 24) * 2 ** 32 + be32(bytes, body + 28) : be32(bytes, body + 16);
        if (timescale > 0 && duration > 0) tags.durationMs = Math.round((duration / timescale) * 1000);
      } else if (['\u00a9nam', '\u00a9ART', 'aART', '\u00a9alb', '\u00a9lyr'].includes(type)) {
        let inner = body;
        while (inner + 8 <= stop) {
          const innerSize = be32(bytes, inner);
          const innerType = latin1(bytes, inner + 4, inner + 8);
          if (innerSize < 8 || inner + innerSize > stop) break;
          if (innerType === 'data' && inner + 16 <= inner + innerSize) {
            const value = clean(new TextDecoder('utf-8').decode(bytes.subarray(inner + 16, inner + innerSize)));
            if (value) {
              if (type === '\u00a9nam' && !tags.title) tags.title = value;
              else if ((type === '\u00a9ART' || type === 'aART') && !tags.artist) tags.artist = value;
              else if (type === '\u00a9alb' && !tags.album) tags.album = value;
              else if (type === '\u00a9lyr' && !tags.lyrics) tags.lyrics = value;
            }
          }
          inner += innerSize;
        }
      }
      offset += size;
    }
  };
  walk(0, bytes.length, 0);
  return tags;
}

function readWavInfo(bytes: Uint8Array): AudioTags | null {
  if (latin1(bytes, 0, 4) !== 'RIFF' || latin1(bytes, 8, 12) !== 'WAVE') return null;
  const tags: AudioTags = {};
  let offset = 12;
  let byteRate = 0;
  while (offset + 8 <= bytes.length) {
    const id = latin1(bytes, offset, offset + 4);
    const size = (bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)) >>> 0;
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      byteRate = (bytes[body + 8] | (bytes[body + 9] << 8) | (bytes[body + 10] << 16) | (bytes[body + 11] << 24)) >>> 0;
    } else if (id === 'data' && byteRate > 0 && size > 0) {
      tags.durationMs = Math.round((Math.min(size, bytes.length - body) / byteRate) * 1000);
    } else if (id === 'LIST' && latin1(bytes, body, body + 4) === 'INFO') {
      let inner = body + 4;
      const stop = Math.min(bytes.length, body + size);
      while (inner + 8 <= stop) {
        const sub = latin1(bytes, inner, inner + 4);
        const subSize = (bytes[inner + 4] | (bytes[inner + 5] << 8) | (bytes[inner + 6] << 16) | (bytes[inner + 7] << 24)) >>> 0;
        const value = clean(decodeText(bytes.subarray(inner + 8, inner + 8 + subSize), 0).split('\0')[0]);
        if (value) {
          if (sub === 'INAM') tags.title = value;
          else if (sub === 'IART') tags.artist = value;
          else if (sub === 'IPRD') tags.album = value;
        }
        inner += 8 + subSize + (subSize % 2);
      }
    }
    offset = body + size + (size % 2);
  }
  return tags;
}

/** 读取标签。任何格式错误都返回空对象，不抛异常。 */
export function readAudioTags(bytes: Uint8Array): AudioTags {
  try {
    const id3 = readId3v2(bytes);
    if (id3) {
      const v1 = readId3v1(bytes);
      return v1 ? { title: id3.title ?? v1.title, artist: id3.artist ?? v1.artist, album: id3.album ?? v1.album, durationMs: id3.durationMs, lyrics: id3.lyrics } : id3;
    }
    return readFlac(bytes) || readOgg(bytes) || readMp4(bytes) || readWavInfo(bytes) || readId3v1(bytes) || {};
  } catch {
    return {};
  }
}

/** 标签缺失时的兜底：标题用文件名（去掉扩展名），歌手写「未知歌手」。 */
export function metadataWithFallback(tags: AudioTags, fileName: string, elementDurationMs = 0): { title: string; artist: string; album: string; durationMs: number } {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  const fromElement = Number.isFinite(elementDurationMs) && elementDurationMs > 0 ? Math.round(elementDurationMs) : 0;
  return {
    title: clean(tags.title) || base || fileName,
    artist: clean(tags.artist) || '未知歌手',
    album: clean(tags.album) || '',
    durationMs: tags.durationMs && tags.durationMs > 0 ? tags.durationMs : fromElement,
  };
}
