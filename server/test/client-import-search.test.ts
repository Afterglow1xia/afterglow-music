import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { metadataWithFallback, readAudioTags } from '../../client/src/standalone/audio-tags';
import { beginSearch, fileStem, importSummary, matchesText, pairLyrics, unmatchedLyrics } from '../../client/src/standalone/import-logic';
import { parseLrcText } from '../../client/src/standalone/phone-sources';

const enc = new TextEncoder();

function syncsafe(n: number): number[] {
  return [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
}

function id3v23(frames: Record<string, string>): Uint8Array {
  const parts: number[] = [];
  for (const [id, value] of Object.entries(frames)) {
    const body = [3, ...enc.encode(value)];
    const size = body.length;
    parts.push(...enc.encode(id), (size >> 24) & 255, (size >> 16) & 255, (size >> 8) & 255, size & 255, 0, 0, ...body);
  }
  return new Uint8Array([...enc.encode('ID3'), 3, 0, 0, ...syncsafe(parts.length), ...parts, 0, 0, 0, 0]);
}

function flacFile(): Uint8Array {
  const info = new Uint8Array(34);
  // sample rate 44100, total samples 44100 * 65
  const rate = 44100;
  info[10] = rate >> 12;
  info[11] = (rate >> 4) & 255;
  info[12] = (rate & 15) << 4;
  const total = rate * 65;
  info[14] = (total >>> 24) & 255;
  info[15] = (total >>> 16) & 255;
  info[16] = (total >>> 8) & 255;
  info[17] = total & 255;
  const comments = ['TITLE=夜航', 'ARTIST=林间电台', 'ALBUM=潮汐'];
  const vendor = enc.encode('test');
  const chunks: number[] = [];
  const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];
  chunks.push(...le32(vendor.length), ...vendor, ...le32(comments.length));
  for (const c of comments) {
    const b = enc.encode(c);
    chunks.push(...le32(b.length), ...b);
  }
  const be24 = (n: number) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return new Uint8Array([
    ...enc.encode('fLaC'),
    0x00, ...be24(info.length), ...info,
    0x84, ...be24(chunks.length), ...chunks,
  ]);
}

describe('歌词配对', () => {
  it('同名 .lrc 配给音频，忽略大小写；不认识的文件算跳过', () => {
    const files = [{ name: 'Song.mp3' }, { name: 'song.LRC' }, { name: 'other.flac' }, { name: 'readme.txt' }, { name: 'lonely.lrc' }];
    const plan = pairLyrics(files);
    assert.deepEqual(plan.audio.map((f) => f.name), ['Song.mp3', 'other.flac']);
    assert.equal(plan.lyricFor[0]?.name, 'song.LRC');
    assert.equal(plan.lyricFor[1], undefined);
    assert.deepEqual(plan.skipped.map((f) => f.name), ['readme.txt']);
    assert.deepEqual(unmatchedLyrics(plan).map((f) => f.name), ['lonely.lrc']);
  });

  it('文件名去掉扩展名', () => {
    assert.equal(fileStem('A.Song.MP3'), 'a.song');
    assert.equal(fileStem('歌.tr.lrc'), '歌');
  });

  it('导入结果按四类计数', () => {
    assert.equal(importSummary({ audioOk: 2, lyricsMatched: 1, skipped: 1, failed: 1 }), '音频成功 2、歌词匹配 1、跳过 1、失败 1');
  });

  it('解析 LRC，多时间标签拆成多行', () => {
    const lines = parseLrcText('[ti:x]\n[00:01.50][00:03.00]你好\n[00:02.00]世界\n');
    assert.deepEqual(lines.map((l) => [l.time, l.text]), [[1.5, '你好'], [2, '世界'], [3, '你好']]);
  });
});

describe('元数据与兜底', () => {
  it('读取 ID3v2.3 UTF-8 标签', () => {
    const tags = readAudioTags(id3v23({ TIT2: '雨落青石巷', TPE1: '陈默', TALB: '巷' }));
    assert.equal(tags.title, '雨落青石巷');
    assert.equal(tags.artist, '陈默');
    assert.equal(tags.album, '巷');
  });

  it('读取 FLAC 注释和 STREAMINFO 时长', () => {
    const tags = readAudioTags(flacFile());
    assert.equal(tags.title, '夜航');
    assert.equal(tags.artist, '林间电台');
    assert.equal(tags.album, '潮汐');
    assert.equal(tags.durationMs, 65000);
  });

  it('没有标签时用文件名、未知歌手和音频元素时长', () => {
    assert.deepEqual(metadataWithFallback({}, '纸飞机.mp3', 12345.6), { title: '纸飞机', artist: '未知歌手', album: '', durationMs: 12346 });
    assert.deepEqual(metadataWithFallback({ title: '北岛来信', durationMs: 5000 }, 'x.mp3', 9000), { title: '北岛来信', artist: '未知歌手', album: '', durationMs: 5000 });
  });

  it('损坏的数据不抛异常', () => {
    assert.deepEqual(readAudioTags(new Uint8Array([0x49, 0x44, 0x33, 4])), {});
    assert.deepEqual(readAudioTags(new Uint8Array(0)), {});
  });
});

describe('搜索结果状态', () => {
  it('新搜索开始时清掉旧结果', () => {
    const next = beginSearch<string, string>(' B ');
    assert.equal(next.submitted, 'B');
    assert.deepEqual(next.tracks, []);
    assert.deepEqual(next.playlists, []);
    assert.equal(next.loading, true);
    assert.match(next.message, /B/);
  });

  it('歌曲和歌单都忽略大小写', () => {
    assert.equal(matchesText('Hello World', 'hello'), true);
    assert.equal(matchesText('夜航', '航'), true);
    assert.equal(matchesText('abc', 'z'), false);
  });
});
