/**
 * 本地音频持久化存储：
 * - 原生端（Android / iOS）：通过 FeimaoPlayback 原生插件分块写入应用私有目录，返回持久化 file:// URI。
 * - 网页端（Web / 桌面浏览器）：通过 IndexedDB 持久化存储 File / Blob，刷新或重开后可恢复播放。
 */

import { isNativePlaybackPlatform, nativePlayback } from '../playback-native';

const IDB_NAME = 'afterglow.local.audio.v1';
const IDB_STORE = 'files';
const IDB_VERSION = 1;
const CHUNK_BYTES = 1024 * 1024; // 1MB 分块，避免 Capacitor 桥接大图/大音频 OOM

interface StoredAudioRecord {
  trackId: string;
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  updatedAt: number;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'trackId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地音频数据库'));
  });
}

export async function saveAudioBlobToIdb(trackId: string, file: Blob, fileName: string): Promise<boolean> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const record: StoredAudioRecord = {
        trackId,
        fileName,
        mimeType: file.type || 'audio/mpeg',
        size: file.size,
        blob: file,
        updatedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('写入本地音频缓存失败'));
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function getAudioBlobFromIdb(trackId: string): Promise<Blob | null> {
  try {
    const db = await openAudioDb();
    const record = await new Promise<StoredAudioRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(trackId);
      req.onsuccess = () => resolve(req.result as StoredAudioRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteAudioBlobFromIdb(trackId: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export interface PersistAudioResult {
  nativeUri?: string;
  hasIdbBlob: boolean;
}

/**
 * 将用户选中的音频文件持久化：
 * - 原生端（Android/iOS）：复制到应用私有目录，返回持久化 file:// URI；
 * - 网页端：保存到 IndexedDB。
 */
export async function persistLocalAudioFile(
  trackId: string,
  file: Blob,
  fileName: string,
  bytes?: Uint8Array,
): Promise<PersistAudioResult> {
  if (isNativePlaybackPlatform()) {
    const raw = bytes ?? new Uint8Array(await file.arrayBuffer());
    let uri = '';
    if (raw.byteLength === 0) {
      throw new Error('音频文件为空，无法导入');
    }
    for (let offset = 0; offset < raw.byteLength; offset += CHUNK_BYTES) {
      const chunk = raw.subarray(offset, Math.min(offset + CHUNK_BYTES, raw.byteLength));
      const res = await nativePlayback.saveLocalAudio({
        trackId,
        fileName,
        base64: uint8ToBase64(chunk),
        append: offset > 0,
      });
      uri = res.uri;
    }
    return { nativeUri: uri, hasIdbBlob: false };
  }
  const saved = await saveAudioBlobToIdb(trackId, file, fileName);
  return { hasIdbBlob: saved };
}

/**
 * 检查原生持久化文件是否仍然存在且可读。
 */
export async function checkNativeAudioExists(uri: string): Promise<boolean> {
  if (!isNativePlaybackPlatform() || !uri) return false;
  try {
    const res = await nativePlayback.checkLocalAudio({ uri });
    return Boolean(res?.exists && res.size > 0);
  } catch {
    return false;
  }
}
