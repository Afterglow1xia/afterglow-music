/**
 * 纯逻辑模块：播放地址判定、本地曲目稳定 ID 与去重、续播索引重算、原生事件令牌校验。
 * 无 DOM / Capacitor 依赖，可直接用于 Node 单元测试。
 */

const FNV_OFFSET_1 = 0x811c9dc5;
const FNV_OFFSET_2 = 0x9e3779b9;
const FNV_PRIME = 0x01000193;

function fnv1aStep(hash: number, byte: number): number {
  return Math.imul((hash ^ byte) >>> 0, FNV_PRIME) >>> 0;
}

function hashStringPair(input: string, h1 = FNV_OFFSET_1, h2 = FNV_OFFSET_2): [number, number] {
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = fnv1aStep(h1, code & 0xff);
    h2 = fnv1aStep(h2, (code >>> 8) & 0xff);
    h2 = fnv1aStep(h2, (code ^ 0x5a) & 0xff);
  }
  return [h1 >>> 0, h2 >>> 0];
}

/**
 * 基于音频字节内容（长度 + 头尾各 32KB 采样）计算稳定曲目 ID。
 * 同一音频文件无论从哪个目录重复选择，都会得到相同的稳定 ID。
 */
export function computeStableTrackIdFromBytes(bytes: Uint8Array, fallbackName = ''): string {
  const len = bytes.byteLength;
  let [h1, h2] = hashStringPair(`len:${len}:${len === 0 ? fallbackName.toLowerCase() : ''}`);
  const sampleLimit = 32768;
  if (len <= sampleLimit * 2) {
    for (let i = 0; i < len; i++) {
      const b = bytes[i];
      h1 = fnv1aStep(h1, b);
      h2 = fnv1aStep(h2, b ^ (i & 0xff));
    }
  } else {
    for (let i = 0; i < sampleLimit; i++) {
      const b = bytes[i];
      h1 = fnv1aStep(h1, b);
      h2 = fnv1aStep(h2, b ^ (i & 0xff));
    }
    const tailStart = len - sampleLimit;
    for (let i = tailStart; i < len; i++) {
      const b = bytes[i];
      h1 = fnv1aStep(h1, b);
      h2 = fnv1aStep(h2, b ^ ((i - tailStart) & 0xff));
    }
  }
  return `loc_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * 基于文件名、大小与修改时间生成稳定 ID（无字节内容时的回退）。
 */
export function computeStableTrackIdFromMeta(fileName: string, size: number, lastModified = 0): string {
  const normalized = fileName.trim().toLowerCase();
  const [h1, h2] = hashStringPair(`meta:${normalized}:${Math.max(0, Math.floor(size))}:${Math.max(0, Math.floor(lastModified))}`);
  return `loc_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * 判断地址是否可交给原生播放器（Android ExoPlayer / iOS AVPlayer）。
 * blob: 与 data: 地址属于 WebView 内存，禁止直接交给原生层。
 */
export function isNativePlayableUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /^(file|content|https?):\/\//i.test(trimmed);
}

/**
 * 根据平台与地址决定是否走原生播放。
 */
export function shouldUseNativePlayback(platform: string, url: string): boolean {
  if (!isNativePlayableUrl(url)) return false;
  if (platform === 'android') return true;
  if (platform === 'ios') {
    return /^(file|https?):\/\//i.test(url.trim());
  }
  return false;
}

export interface LocalTrackPlayability {
  /** 由刷新本地列表的一方标记：服务端托管，或从手机/浏览器文件选择器导入 */
  origin?: 'server' | 'phone';
  url?: string;
  nativeUri?: string;
  hasIdbBlob?: boolean;
  missing?: boolean;
}

/**
 * 判断一条本地曲目记录当前是否真正可播放（搜索页不再把失效旧记录标为 playable）。
 */
export function isLocalTrackPlayable(track: LocalTrackPlayability, memoryUrl?: string): boolean {
  if (track.missing) return false;
  // 服务端曲库的记录不带音频地址；服务端通过 /api/stream 提供音频。
  if (track.origin === 'server') return true;
  if (track.nativeUri && isNativePlayableUrl(track.nativeUri)) return true;
  if (track.hasIdbBlob) return true;
  if (memoryUrl && memoryUrl.trim().length > 0) return true;
  if (track.url && track.url.trim().length > 0 && !track.url.trim().startsWith('blob:')) return true;
  return false;
}

/** 只有缺少可播放文件的手机导入曲目才需要「重新关联」。 */
export function needsLocalTrackRelink(track: LocalTrackPlayability, memoryUrl?: string): boolean {
  if (track.origin !== 'phone') return false;
  return !isLocalTrackPlayable(track, memoryUrl);
}

export interface DedupeTrackLike {
  id: string;
  fileName?: string;
  fileSize?: number;
}

/**
 * 合并/去重本地曲目：
 * - 同 ID 覆盖更新
 * - 不同 ID 但同文件名且同文件大小（>0）视为同一文件，保留旧 ID（保护已有歌单与收藏引用）
 */
export function dedupeLocalTracks<T extends DedupeTrackLike>(existing: readonly T[], incoming: T): { list: T[]; matchedId: string; deduplicated: boolean } {
  const byId = existing.find((item) => item.id === incoming.id);
  if (byId) {
    const merged = { ...byId, ...incoming, id: byId.id };
    return {
      list: [merged, ...existing.filter((item) => item.id !== byId.id)],
      matchedId: byId.id,
      deduplicated: true,
    };
  }
  const incName = incoming.fileName?.trim().toLowerCase();
  const incSize = incoming.fileSize ?? 0;
  if (incName && incSize > 0) {
    const byFile = existing.find(
      (item) => item.fileName?.trim().toLowerCase() === incName && (item.fileSize ?? 0) === incSize,
    );
    if (byFile) {
      const merged = { ...byFile, ...incoming, id: byFile.id };
      return {
        list: [merged, ...existing.filter((item) => item.id !== byFile.id)],
        matchedId: byFile.id,
        deduplicated: true,
      };
    }
  }
  return {
    list: [incoming, ...existing],
    matchedId: incoming.id,
    deduplicated: false,
  };
}

export interface ResumeQueueItemLike {
  source: string;
}

/**
 * 计算可落盘的续播快照：
 * - 当前曲目是试听曲（showcase）时返回 null，调用方保留上一次有效续播记录。
 * - 否则过滤掉所有试听曲，并按“当前位置之前保留下来的元素数量”重算下标（支持队列含重复曲目）。
 */
export function computeResumeSnapshot<T extends ResumeQueueItemLike>(
  queue: readonly T[],
  index: number,
  time: number,
): { queue: T[]; index: number; time: number } | null {
  if (!Array.isArray(queue) || index < 0 || index >= queue.length) return null;
  const current = queue[index];
  if (!current || current.source === 'showcase') return null;

  const clean: T[] = [];
  let newIndex = -1;
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!item || item.source === 'showcase') continue;
    if (i === index) {
      newIndex = clean.length;
    }
    clean.push(item);
  }
  if (clean.length === 0 || newIndex < 0) return null;
  const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
  return { queue: clean, index: newIndex, time: safeTime };
}

/**
 * 校验原生播放事件是否属于当前活跃播放会话。
 * 防止清空队列、移除最后一首或切歌后的延迟原生回调把状态写回 playing。
 */
export function shouldAcceptNativeEvent(params: {
  nativeOn: boolean;
  activeToken: string | null;
  eventToken?: string;
  queueLength: number;
}): boolean {
  if (!params.nativeOn) return false;
  if (params.queueLength <= 0) return false;
  if (!params.activeToken) return false;
  if (params.eventToken && params.eventToken !== params.activeToken) return false;
  return true;
}
