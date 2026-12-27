import { useSyncExternalStore } from 'react';

/**
 * Afterglow 自定义字体仓库
 * 用户导入的 .ttf / .otf / .woff / .woff2 字体以 ArrayBuffer 形式保存在 IndexedDB
 * （数据库 afterglow-fonts，对象仓库 fonts），大体积中文字体也不会受 localStorage 容量限制。
 */

export type CustomFontFormat = 'ttf' | 'otf' | 'woff' | 'woff2';

export interface CustomFontMeta {
  id: string;
  /** 安全且唯一的 CSS 字体族名，例如 ag-custom-lq3k2a9f */
  family: string;
  /** 由文件名（去掉扩展名）得到的展示名 */
  displayName: string;
  fileName: string;
  sizeBytes: number;
  format: CustomFontFormat;
  addedAt: number;
}

interface StoredFont extends CustomFontMeta {
  data: ArrayBuffer;
}

export interface FontImportResult {
  imported: CustomFontMeta[];
  errors: string[];
}

const DB_NAME = 'afterglow-fonts';
const STORE_NAME = 'fonts';
const DB_VERSION = 1;
const ALLOWED_EXT: readonly CustomFontFormat[] = ['ttf', 'otf', 'woff', 'woff2'];
const MAX_FONT_BYTES = 120 * 1024 * 1024;

export const CUSTOM_FONT_PREFIX = 'custom:';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 打开失败'));
    request.onblocked = () => reject(new Error('IndexedDB 被其他页面占用'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 写入失败'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务已中止'));
  });
}

async function readAllStored(): Promise<StoredFont[]> {
  const db = await openDb();
  try {
    return await new Promise<StoredFont[]>((resolve, reject) => {
      const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredFont[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function putStored(record: StoredFont): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    await txDone(tx);
  } finally {
    db.close();
  }
}

async function deleteStored(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await txDone(tx);
  } finally {
    db.close();
  }
}

function toMeta(record: StoredFont | CustomFontMeta): CustomFontMeta {
  return {
    id: record.id,
    family: record.family,
    displayName: record.displayName,
    fileName: record.fileName,
    sizeBytes: record.sizeBytes,
    format: record.format,
    addedAt: record.addedAt,
  };
}

// ---------------------------------------------------------------------------
// Reactive snapshot
// ---------------------------------------------------------------------------

let snapshot: readonly CustomFontMeta[] = [];
let hydrated = false;
const listeners = new Set<() => void>();
const faces = new Map<string, FontFace>();

function emit(next: CustomFontMeta[]) {
  snapshot = next.slice().sort((a, b) => a.addedAt - b.addedAt);
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore listener errors */
    }
  });
}

export function subscribeCustomFonts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCustomFontsSnapshot(): readonly CustomFontMeta[] {
  return snapshot;
}

export function areCustomFontsHydrated(): boolean {
  return hydrated;
}

export function useCustomFonts(): readonly CustomFontMeta[] {
  return useSyncExternalStore(subscribeCustomFonts, getCustomFontsSnapshot, getCustomFontsSnapshot);
}

export async function listCustomFonts(): Promise<CustomFontMeta[]> {
  await hydrateAllCustomFonts();
  return snapshot.slice();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${Date.now().toString(36)}${rand}`.replace(/[^a-z0-9]/g, '');
}

function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
}

function displayNameOf(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, '').trim();
  return base || '未命名字体';
}

function detectFormat(buffer: ArrayBuffer): CustomFontFormat | 'collection' | null {
  if (buffer.byteLength < 4) return null;
  const b = new Uint8Array(buffer, 0, 4);
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'OTTO') return 'otf';
  if (tag === 'ttcf') return 'collection';
  if (tag === 'true' || tag === 'typ1') return 'ttf';
  if (b[0] === 0x00 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return 'ttf';
  return null;
}

function registerFace(family: string, data: ArrayBuffer): Promise<FontFace> {
  const face = new FontFace(family, data.slice(0));
  return face.load();
}

function addFace(id: string, face: FontFace) {
  const prev = faces.get(id);
  if (prev) {
    try {
      document.fonts.delete(prev);
    } catch {
      /* ignore */
    }
  }
  document.fonts.add(face);
  faces.set(id, face);
}

export function formatFontSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

let hydratePromise: Promise<void> | null = null;

/** 启动时调用：把 IndexedDB 中保存的字体全部注册到 document.fonts。可重复调用。 */
export function hydrateAllCustomFonts(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    if (typeof document === 'undefined' || typeof FontFace === 'undefined') {
      hydrated = true;
      return;
    }
    let stored: StoredFont[] = [];
    try {
      stored = await readAllStored();
    } catch {
      hydrated = true;
      emit([]);
      return;
    }
    const metas: CustomFontMeta[] = [];
    for (const record of stored) {
      if (!record || typeof record.id !== 'string' || !(record.data instanceof ArrayBuffer)) continue;
      const family = record.family || `ag-custom-${record.id}`;
      try {
        if (!faces.has(record.id)) {
          const face = await registerFace(family, record.data);
          addFace(record.id, face);
        }
        metas.push({ ...toMeta(record), family });
      } catch {
        // 损坏的字体：保留在列表里但无法注册，避免启动崩溃
        metas.push({ ...toMeta(record), family });
      }
    }
    hydrated = true;
    emit(metas);
  })();
  return hydratePromise;
}

/** 导入一个或多个字体文件；逐个用 FontFace 校验，失败的给出中文错误，不影响其他文件。 */
export async function importFontFiles(files: ArrayLike<File> | Iterable<File>): Promise<FontImportResult> {
  await hydrateAllCustomFonts();
  const list = Array.from(files as ArrayLike<File>);
  const imported: CustomFontMeta[] = [];
  const errors: string[] = [];
  const next = snapshot.slice();

  for (const file of list) {
    const name = file?.name || '未命名文件';
    const ext = extOf(name);
    if (!ALLOWED_EXT.includes(ext as CustomFontFormat)) {
      errors.push(`「${name}」格式不支持，仅支持 .ttf / .otf / .woff / .woff2 字体文件`);
      continue;
    }
    if (!file.size) {
      errors.push(`「${name}」是空文件，无法作为字体使用`);
      continue;
    }
    if (file.size > MAX_FONT_BYTES) {
      errors.push(`「${name}」体积过大（超过 120 MB），请换一个字体文件`);
      continue;
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await file.arrayBuffer();
    } catch {
      errors.push(`「${name}」读取失败，请重新选择文件`);
      continue;
    }
    const detected = detectFormat(buffer);
    if (detected === 'collection') {
      errors.push(`「${name}」是字体集合（.ttc），暂不支持，请改用单个 .ttf / .otf 字体`);
      continue;
    }
    if (typeof FontFace === 'undefined') {
      errors.push('当前浏览器不支持自定义字体（缺少 FontFace）');
      continue;
    }
    const id = makeId();
    const family = `ag-custom-${id}`;
    let face: FontFace;
    try {
      face = await registerFace(family, buffer);
    } catch {
      errors.push(`「${name}」不是有效的字体文件或已损坏，无法加载`);
      continue;
    }
    const record: StoredFont = {
      id,
      family,
      displayName: displayNameOf(name),
      fileName: name,
      sizeBytes: file.size,
      format: detected ?? (ext as CustomFontFormat),
      addedAt: Date.now() + imported.length,
      data: buffer,
    };
    try {
      await putStored(record);
    } catch (err) {
      const quota = err instanceof DOMException && err.name === 'QuotaExceededError';
      errors.push(quota ? `「${name}」保存失败：浏览器本地存储空间不足` : `「${name}」保存失败，请稍后重试`);
      continue;
    }
    addFace(id, face);
    const meta = toMeta(record);
    imported.push(meta);
    next.push(meta);
  }

  if (imported.length) emit(next);
  return { imported, errors };
}

/** 删除已导入字体，同时从 document.fonts 与 IndexedDB 中移除。 */
export async function deleteCustomFont(id: string): Promise<void> {
  await hydrateAllCustomFonts();
  const face = faces.get(id);
  if (face) {
    try {
      document.fonts.delete(face);
    } catch {
      /* ignore */
    }
    faces.delete(id);
  }
  try {
    await deleteStored(id);
  } catch {
    /* ignore storage errors */
  }
  emit(snapshot.filter((f) => f.id !== id));
}

/** 生成可直接用于 CSS font-family 的字体栈（自定义字体后附系统兜底）。 */
export function customFontStack(family: string, fallback: string): string {
  return `'${family}', ${fallback}`;
}
