import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResumeSnapshot,
  computeStableTrackIdFromBytes,
  computeStableTrackIdFromMeta,
  dedupeLocalTracks,
  isLocalTrackPlayable,
  needsLocalTrackRelink,
  isNativePlayableUrl,
  shouldAcceptNativeEvent,
  shouldUseNativePlayback,
} from '../../client/src/playback-logic';

test('01 · stable track ID is deterministic for identical bytes and distinct for different bytes', () => {
  const a1 = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5, 6]);
  const a2 = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5, 6]);
  const b = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5, 7]);
  const id1 = computeStableTrackIdFromBytes(a1, 'song.wav');
  const id2 = computeStableTrackIdFromBytes(a2, 'renamed.wav');
  const idB = computeStableTrackIdFromBytes(b, 'song.wav');
  assert.match(id1, /^loc_[0-9a-f]{16}$/);
  assert.equal(id1, id2);
  assert.notEqual(id1, idB);

  // Large buffer (>64KB) uses head+tail sampling deterministically
  const big1 = new Uint8Array(100_000);
  big1[10] = 42;
  big1[99_990] = 99;
  const big2 = new Uint8Array(big1);
  const big3 = new Uint8Array(big1);
  big3[99_990] = 100;
  assert.equal(computeStableTrackIdFromBytes(big1), computeStableTrackIdFromBytes(big2));
  assert.notEqual(computeStableTrackIdFromBytes(big1), computeStableTrackIdFromBytes(big3));

  assert.equal(
    computeStableTrackIdFromMeta('Track.MP3', 12345, 1700000),
    computeStableTrackIdFromMeta('track.mp3', 12345, 1700000),
  );
});

test('01 · dedupeLocalTracks avoids duplicates and preserves old ID for playlist references', () => {
  const existing = [
    { id: 'old_id_1', title: '夜航', fileName: 'night.mp3', fileSize: 4096 },
    { id: 'old_id_2', title: '潮汐', fileName: 'tide.mp3', fileSize: 8192 },
  ];
  // Re-import with same stable ID
  const r1 = dedupeLocalTracks(existing, { id: 'old_id_1', title: '夜航(更新)', fileName: 'night.mp3', fileSize: 4096 });
  assert.equal(r1.deduplicated, true);
  assert.equal(r1.matchedId, 'old_id_1');
  assert.equal(r1.list.length, 2);
  assert.equal(r1.list[0].title, '夜航(更新)');

  // Re-import with new ID but same fileName+fileSize preserves old_id_2
  const r2 = dedupeLocalTracks(existing, { id: 'loc_new', title: '潮汐', fileName: 'TIDE.MP3', fileSize: 8192 });
  assert.equal(r2.deduplicated, true);
  assert.equal(r2.matchedId, 'old_id_2');
  assert.equal(r2.list.length, 2);

  // Truly new track appends
  const r3 = dedupeLocalTracks(existing, { id: 'loc_3', title: '星尘', fileName: 'star.mp3', fileSize: 9999 });
  assert.equal(r3.deduplicated, false);
  assert.equal(r3.list.length, 3);
});

test('01 · isLocalTrackPlayable accurately distinguishes playable vs missing/stale tracks', () => {
  // Old v0.5.10 persisted record with empty url and no nativeUri/idb -> NOT playable
  assert.equal(isLocalTrackPlayable({ url: '' }), false);
  // Stale blob URL string in localStorage without memoryAudio -> NOT playable
  assert.equal(isLocalTrackPlayable({ url: 'blob:http://localhost/dead' }), false);
  // Explicitly marked missing -> NOT playable even if nativeUri present
  assert.equal(isLocalTrackPlayable({ nativeUri: 'file:///app/a.mp3', missing: true }), false);
  // Valid native file URI -> playable
  assert.equal(isLocalTrackPlayable({ nativeUri: 'file:///data/user/0/com.feimao.music/files/local_audio/loc_1.mp3' }), true);
  // Valid IndexedDB persisted blob -> playable
  assert.equal(isLocalTrackPlayable({ url: '', hasIdbBlob: true }), true);
  // Active session memoryAudio -> playable
  assert.equal(isLocalTrackPlayable({ url: '' }, 'blob:http://localhost/live'), true);
});

test('02 · Android and iOS native handoff rejects blob: and data: URLs', () => {
  assert.equal(isNativePlayableUrl('blob:https://localhost/1234'), false);
  assert.equal(isNativePlayableUrl('data:audio/wav;base64,UklGRg=='), false);
  assert.equal(isNativePlayableUrl(''), false);
  assert.equal(isNativePlayableUrl('file:///data/user/0/com.feimao.music/files/local_audio/loc_1.wav'), true);
  assert.equal(isNativePlayableUrl('content://media/external/audio/media/42'), true);
  assert.equal(isNativePlayableUrl('https://example.com/a.mp3'), true);

  assert.equal(shouldUseNativePlayback('android', 'blob:https://localhost/1234'), false);
  assert.equal(shouldUseNativePlayback('android', 'file:///data/user/0/a.mp3'), true);
  assert.equal(shouldUseNativePlayback('android', 'content://media/audio/1'), true);
  assert.equal(shouldUseNativePlayback('ios', 'file:///var/mobile/a.mp3'), true);
  assert.equal(shouldUseNativePlayback('ios', 'content://media/audio/1'), false);
  assert.equal(shouldUseNativePlayback('web', 'file:///a.mp3'), false);
});

test('03 & 04 · shouldAcceptNativeEvent blocks stale callbacks after stop/clear/switch', () => {
  assert.equal(
    shouldAcceptNativeEvent({ nativeOn: true, activeToken: 'np_1', eventToken: 'np_1', queueLength: 2 }),
    true,
  );
  // Stale token from previous track
  assert.equal(
    shouldAcceptNativeEvent({ nativeOn: true, activeToken: 'np_2', eventToken: 'np_1', queueLength: 2 }),
    false,
  );
  // Cleared queue / removed last track
  assert.equal(
    shouldAcceptNativeEvent({ nativeOn: true, activeToken: 'np_1', eventToken: 'np_1', queueLength: 0 }),
    false,
  );
  // Native turned off (e.g. switched to showcase or stopped)
  assert.equal(
    shouldAcceptNativeEvent({ nativeOn: false, activeToken: 'np_1', eventToken: 'np_1', queueLength: 1 }),
    false,
  );
  assert.equal(
    shouldAcceptNativeEvent({ nativeOn: true, activeToken: null, eventToken: 'np_1', queueLength: 1 }),
    false,
  );
});

test('11 · computeResumeSnapshot preserves last valid resume on showcase and recomputes index with duplicates', () => {
  const S = { source: 'showcase', id: 's1' };
  const A1 = { source: 'local', id: 'A' };
  const B = { source: 'local', id: 'B' };
  const A2 = { source: 'local', id: 'A' };

  // Currently playing showcase -> return null so caller keeps last valid resume
  assert.equal(computeResumeSnapshot([S, A1, B], 0, 20), null);

  // Queue [showcase, A, B], currently playing A (index 1) -> filtered [A, B], index 0
  const r1 = computeResumeSnapshot([S, A1, B], 1, 14.5);
  assert.deepEqual(r1, { queue: [A1, B], index: 0, time: 14.5 });

  // Duplicate tracks: [showcase, A, B, A], playing second A (index 3) -> index 2 (NOT 0!)
  const r2 = computeResumeSnapshot([S, A1, B, A2], 3, 42);
  assert.deepEqual(r2, { queue: [A1, B, A2], index: 2, time: 42 });

  // Duplicate tracks: [A, showcase, B, A], playing B (index 2) -> index 1
  const r3 = computeResumeSnapshot([A1, S, B, A2], 2, 7);
  assert.deepEqual(r3, { queue: [A1, B, A2], index: 1, time: 7 });

  // Negative time clamped to 0
  const r4 = computeResumeSnapshot([A1], 0, -5);
  assert.deepEqual(r4, { queue: [A1], index: 0, time: 0 });
});

test('01 · server-hosted local tracks are playable; only missing phone imports need relinking', () => {
  const serverTracks = [
    { origin: 'server' as const }, // GET /api/local/tracks returns metadata only
    { origin: 'server' as const, url: '/api/stream?source=local&trackId=1' },
    { origin: 'server' as const, url: '/api/local/tracks/1' },
    { url: 'http://127.0.0.1:3780/api/stream?source=local&trackId=1' },
  ];
  for (const track of serverTracks) {
    assert.equal(isLocalTrackPlayable(track), true);
    assert.equal(needsLocalTrackRelink(track), false);
  }

  const phoneMissing = [
    { origin: 'phone' as const, url: '' },
    { origin: 'phone' as const, url: 'blob:http://localhost/dead' },
    { origin: 'phone' as const, nativeUri: 'file:///app/a.mp3', missing: true },
  ];
  for (const track of phoneMissing) {
    assert.equal(isLocalTrackPlayable(track), false);
    assert.equal(needsLocalTrackRelink(track), true);
  }

  for (const track of [
    { origin: 'phone' as const, nativeUri: 'file:///app/a.mp3' },
    { origin: 'phone' as const, url: '', hasIdbBlob: true },
  ]) {
    assert.equal(needsLocalTrackRelink(track), false);
  }
  assert.equal(needsLocalTrackRelink({ origin: 'phone', url: '' }, 'blob:http://localhost/live'), false);
});
