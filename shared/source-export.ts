import type { CustomCapability, CustomSourceConfig } from './types';

export interface ExportedSource extends CustomSourceConfig {
  /** 导出时移除、重新导入后需要补填的字段名称；不包含字段值。 */
  reenterFields?: string[];
}

const CAPS = ['search', 'getPlayUrl', 'getLyric', 'getCover', 'getPlaylist'] as const;
const CAP_FIELDS = ['method', 'path', 'body', 'listPath', 'idPath', 'titlePath', 'artistPath', 'albumPath', 'durationPath', 'durationUnit', 'coverPath', 'urlPath', 'lyricPath', 'namePath'] as const;
const CAP_LABELS: Record<(typeof CAPS)[number], string> = {
  search: '搜索', getPlayUrl: '播放地址', getLyric: '歌词', getCover: '封面', getPlaylist: '歌单',
};
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'user-agent']);
const SENSITIVE = /(auth|token|cookie|secret|passw|pwd|credential|api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?key|key|sign|signature|sig|session|sessid|jwt|bearer|ticket|license|oauth|code)/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function decode(value: string): string {
  try { return decodeURIComponent(value.replace(/\+/g, ' ')); } catch { return value; }
}
function sensitive(name: string): boolean {
  return SENSITIVE.test(decode(name));
}
function isTemplate(value: string): boolean {
  return /^\{[a-zA-Z]+\}$/.test(decode(value));
}

function cleanUrl(input: string, removed: () => void): string {
  let value = input;
  value = value.replace(/^([a-z][a-z\d+.-]*:\/\/|\/\/)[^/?#]*@/i, (_all, prefix: string) => {
    removed();
    return prefix;
  });
  // 去掉路径中以 token=... 或 /token/... 形式携带的凭据
  const q = value.search(/[?#]/);
  let base = q < 0 ? value : value.slice(0, q);
  const rest = q < 0 ? '' : value.slice(q);
  base = base.replace(/;([^/;=]+)=([^/]*)/g, (all, key: string, val: string) => {
    if (sensitive(key) && val && !isTemplate(val)) { removed(); return ''; }
    return all;
  });
  base = base.replace(/\/(token|access_token|api[-_]?key|apikey|secret|auth)\/([^/?#]+)/gi, (all, key: string, val: string) => {
    if (isTemplate(val)) return all;
    removed();
    return '/' + key;
  });

  const hashAt = rest.indexOf('#');
  const query = hashAt < 0 ? rest : rest.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : rest.slice(hashAt);
  const cleanPairs = (text: string, prefix: string): string => {
    const kept: string[] = [];
    for (const pair of text.split('&')) {
      const eq = pair.indexOf('=');
      const key = eq < 0 ? pair : pair.slice(0, eq);
      const val = eq < 0 ? '' : pair.slice(eq + 1);
      if (sensitive(key) && val !== '' && !isTemplate(val)) { removed(); continue; }
      const decoded = decode(val);
      if (/https?:\/\/|[?&]/i.test(decoded)) {
        const cleaned = cleanUrl(decoded, removed);
        if (cleaned !== decoded) {
          kept.push(key + '=' + encodeURIComponent(cleaned));
          continue;
        }
      }
      kept.push(pair);
    }
    return kept.length ? prefix + kept.join('&') : '';
  };
  let cleanQuery = query.startsWith('?') ? cleanPairs(query.slice(1), '?') : query;
  let cleanHash = '';
  if (hash) {
    const fragment = hash.slice(1);
    if (fragment.includes('=')) cleanHash = cleanPairs(fragment, '#');
    else if (sensitive(fragment) || /\b(bearer|jwt)\b/i.test(fragment)) removed();
    else cleanHash = hash;
  }
  return base + cleanQuery + cleanHash;
}

function cleanBody(body: string, removedFields: Set<string>, label: string): string {
  const clean = (value: unknown, path: string): unknown => {
    if (Array.isArray(value)) return value.map((v, i) => clean(v, path + '[' + i + ']'));
    if (isObj(value)) {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value)) {
        const next = path ? path + '.' + key : key;
        if (sensitive(key) && val !== null && val !== '' && !(typeof val === 'string' && isTemplate(val))) {
          removedFields.add(label + '.' + next);
          continue;
        }
        const child = clean(val, next);
        if (child !== undefined) {
          Object.defineProperty(out, key, { value: child, enumerable: true, writable: true, configurable: true });
        }
      }
      return out;
    }
    if (typeof value === 'string' && (/^(https?:)?\/\//i.test(value) || /[?&][^=]+=/.test(value))) {
      return cleanUrl(value, () => removedFields.add(label + '.' + path));
    }
    return value;
  };
  let parsed: unknown;
  let isJson = true;
  const placeholders: string[] = [];
  try {
    const masked = body.replace(/(?<=[:,\[]\s*)\{(keyword|id|page)\}(?=\s*[,}\]])/g, (match) => {
      placeholders.push(match);
      return JSON.stringify('__afterglow_placeholder_' + (placeholders.length - 1) + '__');
    });
    parsed = JSON.parse(masked);
  } catch {
    isJson = false;
  }
  if (isJson) {
    const previous = new Set(removedFields);
    removedFields.clear();
    const cleaned = clean(parsed, '');
    const found = [...removedFields];
    removedFields.clear();
    for (const field of previous) removedFields.add(field);
    for (const field of found) removedFields.add(field);
    if (!found.length) return body;
    let output = JSON.stringify(cleaned);
    placeholders.forEach((match, i) => {
      output = output.replace(JSON.stringify('__afterglow_placeholder_' + i + '__'), match);
    });
    return output;
  }
  {
    // 非 JSON 请求体：按表单或逐行键值处理
    let changed = false;
    const parts = body.split(/([&;\n])/);
    const out: string[] = [];
    for (const part of parts) {
      const m = part.match(/^\s*["']?([^=:\s"']+)["']?\s*[:=]\s*(.*)$/);
      if (m && sensitive(m[1]) && m[2] && !isTemplate(m[2].trim().replace(/^["']|["']$/g, ''))) {
        removedFields.add(label + '.' + m[1]);
        changed = true;
        continue;
      }
      if (/https?:\/\//i.test(part)) {
        const cleaned = part.replace(/https?:\/\/[^\s"'&]+/gi, (url) => cleanUrl(url, () => removedFields.add(label)));
        // URL 内的后续查询参数若敏感，会由上面的键值检查单独处理
        if (cleaned !== part) changed = true;
        out.push(cleaned);
      } else out.push(part);
    }
    if (!changed) return body;
    return out.join('').replace(/&{2,}/g, '&').replace(/^[&;\n]+|[&;\n]+$/g, '');
  }
}

/** 手机端、管理端和服务器共用：只复制允许导出的字段，不修改原始记录。 */
export function exportSource(input: CustomSourceConfig): ExportedSource {
  const raw = input as unknown as Obj;
  const removed = new Set<string>();
  const out: ExportedSource = {
    id: typeof raw.id === 'string' ? raw.id : '',
    name: typeof raw.name === 'string' ? raw.name : '',
    enabled: raw.enabled !== false,
    baseUrl: typeof raw.baseUrl === 'string' ? cleanUrl(raw.baseUrl, () => removed.add('baseUrl')) : '',
    headers: {},
  };
  if (isObj(raw.headers)) {
    for (const [name, value] of Object.entries(raw.headers)) {
      if (SAFE_HEADERS.has(name.toLowerCase()) && typeof value === 'string' && !/(bearer\s+|https?:\/\/[^/\s]*@)/i.test(value)) {
        out.headers[name] = /[?&]/.test(value) ? cleanUrl(value, () => removed.add('headers.' + name)) : value;
      } else {
        removed.add('headers.' + name);
      }
    }
  }
  for (const cap of CAPS) {
    const value = raw[cap];
    if (!isObj(value)) continue;
    const copied: Obj = {};
    for (const field of CAP_FIELDS) {
      const v = value[field];
      if (typeof v !== 'string') continue;
      if (field === 'path') copied.path = cleanUrl(v, () => removed.add(cap + '.path'));
      else if (field === 'body') copied.body = cleanBody(v, removed, cap + '.body');
      else copied[field] = v;
    }
    if (copied.method !== 'POST') copied.method = 'GET';
    out[cap] = copied as unknown as CustomCapability;
  }
  if (Array.isArray(raw.reenterFields)) {
    for (const field of raw.reenterFields) {
      if (typeof field === 'string' && /^(baseUrl|headers\.[A-Za-z0-9_-]+|(search|getPlayUrl|getLyric|getCover|getPlaylist)\.(path|body)(\.[A-Za-z0-9_\[\]-]+)*)$/.test(field)) removed.add(field);
    }
  }
  if (removed.size) out.reenterFields = [...removed];
  return out;
}

export function exportSources(input: CustomSourceConfig[]): ExportedSource[] {
  return input.map((source) => exportSource(source));
}

export function serializeSources(input: CustomSourceConfig[]): string {
  return JSON.stringify({ sources: exportSources(input) }, null, 2);
}

function fieldLabel(field: string): string {
  if (field === 'baseUrl') return '接口根地址中的用户名、密码或密钥参数';
  if (field.startsWith('headers.')) return '请求头 ' + field.slice(8);
  const [cap, kind, ...rest] = field.split('.');
  const label = CAP_LABELS[cap as (typeof CAPS)[number]] ?? cap;
  if (kind === 'path') return label + '接口路径中的凭据';
  if (kind === 'body') return label + '请求体' + (rest.length ? ' ' + rest.join('.') : '');
  return field;
}

/** 导入后显示需要用户重新填写的字段，只读取字段名。 */
export function sourceImportNotice(input: unknown): string {
  if (!Array.isArray(input)) return '';
  const lines: string[] = [];
  for (const item of input) {
    if (!isObj(item) || !Array.isArray(item.reenterFields)) continue;
    const fields = item.reenterFields.filter((f): f is string => typeof f === 'string');
    const headers = isObj(item.headers) ? item.headers : {};
    const missing = fields.filter((field) => {
      if (!field.startsWith('headers.')) return true;
      const name = field.slice(8).toLowerCase();
      return !Object.entries(headers).some(([k, v]) => k.toLowerCase() === name && typeof v === 'string' && v.trim() !== '');
    });
    if (missing.length) lines.push('「' + (typeof item.name === 'string' ? item.name : '未命名音源') + '」需要补填：' + missing.map(fieldLabel).join('、'));
  }
  return lines.length ? '导出文件未包含敏感信息。' + lines.join('；') + '。请编辑对应音源后保存。' : '';
}
