/** 把歌名、歌手、专辑写回 mp3 的 ID3v2.3 标签。其他格式只改数据库。 */

import fs from 'node:fs';

function frame(id: string, text: string): Buffer {
  const body = Buffer.concat([Buffer.from([0x01, 0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const header = Buffer.alloc(10);
  header.write(id, 0, 'latin1');
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
}

function pictureFrame(bytes: Buffer, mime: string): Buffer {
  const mimeBytes = Buffer.from(`${mime}\0`, 'latin1');
  const body = Buffer.concat([
    Buffer.from([0x00]),
    mimeBytes,
    Buffer.from([0x03]),
    Buffer.from([0x00]),
    bytes,
  ]);
  const header = Buffer.alloc(10);
  header.write('APIC', 0, 'latin1');
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
}

export function writeMp3Tags(
  filePath: string,
  tags: { title: string; artist: string; album: string; cover?: Buffer | null },
): { written: boolean; reason?: string } {
  if (pathExt(filePath) !== '.mp3') return { written: false, reason: '这种格式暂不能写回标签，已只改数据库' };
  const original = fs.readFileSync(filePath);
  let audio = original;
  if (original.length >= 10 && original.toString('latin1', 0, 3) === 'ID3') {
    const size = ((original[6] & 0x7f) << 21) | ((original[7] & 0x7f) << 14) | ((original[8] & 0x7f) << 7) | (original[9] & 0x7f);
    const skip = Math.min(original.length, 10 + size);
    audio = original.subarray(skip);
  }
  const frames = [frame('TIT2', tags.title), frame('TPE1', tags.artist), frame('TALB', tags.album)];
  if (tags.cover && tags.cover.length > 32) {
    const mime = tags.cover[0] === 0x89 ? 'image/png' : 'image/jpeg';
    frames.push(pictureFrame(tags.cover, mime));
  }
  const payload = Buffer.concat(frames);
  const header = Buffer.alloc(10);
  header.write('ID3', 0, 'latin1');
  header[3] = 3;
  const size = payload.length;
  header[6] = (size >> 21) & 0x7f;
  header[7] = (size >> 14) & 0x7f;
  header[8] = (size >> 7) & 0x7f;
  header[9] = size & 0x7f;
  fs.writeFileSync(filePath, Buffer.concat([header, payload, audio]));
  return { written: true };
}

function pathExt(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot >= 0 ? filePath.slice(dot).toLowerCase() : '';
}
