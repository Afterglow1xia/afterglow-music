/** 管理后台的本机令牌、局域网密码和会话。每次启动换一把令牌。 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from '../errors';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LOCK_MS = 5 * 60 * 1000;

export interface AdminAuth {
  token: string;
  port: () => number;
  lanEnabled: () => boolean;
  authorize: (request: FastifyRequest) => void;
  bootstrap: (request: FastifyRequest) => { token: string; port: number; localUrl: string };
  login: (request: FastifyRequest, reply: FastifyReply, password: string) => void;
  logout: (request: FastifyRequest, reply: FastifyReply) => void;
  accessView: () => AccessView;
  setLan: (enabled: boolean, password?: string) => AccessView;
  setPassword: (password: string) => void;
  dropSession: (id: string) => void;
  guardRequest: (request: FastifyRequest) => void;
}

export interface AccessView {
  lanEnabled: boolean;
  hasPassword: boolean;
  lockedUntil: string | null;
  port: number;
  localUrl: string;
  lanUrls: string[];
  sessions: { id: string; label: string; createdAt: string }[];
}

function localAddresses(): string[] {
  const found = new Set<string>();
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      found.add(entry.address);
    }
  }
  return [...found];
}

function hostnameOf(value: string | undefined): string {
  if (!value) return '';
  const bare = value.replace(/^\[|\]$/g, '');
  try {
    return new URL(`http://${bare}`).hostname.toLowerCase();
  } catch {
    return bare.split(':')[0]?.toLowerCase() ?? '';
  }
}

export function isLoopback(ip: string | undefined): boolean {
  const value = ip ?? '';
  return value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1';
}

function allowedHost(name: string, lan: boolean): boolean {
  if (name === 'localhost' || name === '127.0.0.1' || name === '::1') return true;
  return lan && localAddresses().includes(name);
}

function hashPassword(password: string, salt = randomBytes(16)): { salt: string; hash: string } {
  const hash = scryptSync(password, salt, 32);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

function sameHash(password: string, saltHex: string, hashHex: string): boolean {
  const next = scryptSync(password, Buffer.from(saltHex, 'hex'), 32);
  const stored = Buffer.from(hashHex, 'hex');
  return next.length === stored.length && timingSafeEqual(next, stored);
}

function checkPassword(password: string): string {
  const value = password.trim();
  if (value.length < 8) throw new HttpError(400, '密码至少 8 位');
  if (value.length > 100) throw new HttpError(400, '密码太长了');
  return value;
}

export function createAdminAuth(db: DatabaseSync, dataDir: string, port: () => number): AdminAuth {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id TEXT PRIMARY KEY,
      csrf TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);
  const token = randomBytes(24).toString('hex');
  fs.writeFileSync(pathJoin(dataDir, 'admin.token'), token, { mode: 0o600 });

  function setting(key: string): string {
    const row = db.prepare('SELECT value FROM admin_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? '';
  }
  function putSetting(key: string, value: string): void {
    db.prepare(
      `INSERT INTO admin_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(key, value);
  }

  function localUrl(): string {
    return `http://127.0.0.1:${port()}/admin?token=${token}`;
  }

  function readSession(request: FastifyRequest): { id: string; csrf: string } | null {
    const cookie = request.headers.cookie ?? '';
    const match = cookie.match(/(?:^|;\s*)feimao_session=([^;]+)/);
    if (!match) return null;
    const id = decodeURIComponent(match[1]);
    const row = db.prepare('SELECT id, csrf, expires_at FROM admin_sessions WHERE id = ?').get(id) as
      | { id: string; csrf: string; expires_at: number }
      | undefined;
    if (!row || Number(row.expires_at) < Date.now()) {
      if (row) db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(id);
      return null;
    }
    return { id: row.id, csrf: row.csrf };
  }

  function authorize(request: FastifyRequest): void {
    const host = hostnameOf(request.headers.host);
    if (!allowedHost(host, setting('lan_enabled') === '1')) throw new HttpError(403, '主机名不被允许');
    const header = String(request.headers['x-feimao-token'] ?? '');
    if (isLoopback(request.ip) && header === token) return;
    const session = readSession(request);
    if (session && header === session.csrf) return;
    throw new HttpError(401, '需要管理令牌或重新登录');
  }

  function guardRequest(request: FastifyRequest): void {
    const lan = setting('lan_enabled') === '1';
    const host = hostnameOf(request.headers.host);
    if (host && !allowedHost(host, lan)) throw new HttpError(403, '主机名不被允许');
    if (!isLoopback(request.ip) && !lan) throw new HttpError(403, '只允许本机访问');
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    const origin = request.headers.origin;
    if (origin) {
      const name = hostnameOf(origin.replace(/^[a-z]+:\/\//i, ''));
      if (!allowedHost(name, lan)) throw new HttpError(403, '来源不被允许');
    } else if (!isLoopback(request.ip)) {
      throw new HttpError(403, '缺少来源');
    }
  }

  function accessView(): AccessView {
    const locked = Number(setting('locked_until') || 0);
    const sessions = db
      .prepare('SELECT id, label, created_at, expires_at FROM admin_sessions ORDER BY created_at DESC')
      .all() as unknown as { id: string; label: string; created_at: string; expires_at: number }[];
    return {
      lanEnabled: setting('lan_enabled') === '1',
      hasPassword: Boolean(setting('password_hash')),
      lockedUntil: locked > Date.now() ? new Date(locked).toISOString() : null,
      port: port(),
      localUrl: localUrl(),
      lanUrls: localAddresses()
        .filter((address) => address.includes('.') && !address.includes(':'))
        .map((address) => `http://${address}:${port()}/admin`),
      sessions: sessions
        .filter((item) => Number(item.expires_at) >= Date.now())
        .map((item) => ({ id: item.id, label: item.label, createdAt: item.created_at })),
    };
  }

  return {
    token,
    port,
    lanEnabled: () => setting('lan_enabled') === '1',
    authorize,
    guardRequest,
    bootstrap(request) {
      if (!isLoopback(request.ip)) throw new HttpError(404, '没有这个接口');
      return { token, port: port(), localUrl: localUrl() };
    },
    login(request, reply, password) {
      const locked = Number(setting('locked_until') || 0);
      if (locked > Date.now()) throw new HttpError(429, '失败次数过多，请 5 分钟后再试');
      const hash = setting('password_hash');
      const salt = setting('password_salt');
      if (!hash || !salt || !sameHash(password, salt, hash)) {
        const fails = Number(setting('fail_count') || 0) + 1;
        putSetting('fail_count', String(fails));
        if (fails >= 5) putSetting('locked_until', String(Date.now() + LOCK_MS));
        throw new HttpError(401, '密码不正确');
      }
      putSetting('fail_count', '0');
      putSetting('locked_until', '0');
      const id = randomBytes(18).toString('hex');
      const csrf = randomBytes(18).toString('hex');
      const label = String(request.headers['user-agent'] ?? '浏览器').slice(0, 80);
      db.prepare('INSERT INTO admin_sessions (id, csrf, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
        id,
        csrf,
        label,
        new Date().toISOString(),
        Date.now() + WEEK_MS,
      );
      reply.header('set-cookie', [
        `feimao_session=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${WEEK_MS / 1000}`,
        `feimao_csrf=${csrf}; Path=/; SameSite=Strict; Max-Age=${WEEK_MS / 1000}`,
      ]);
    },
    logout(request, reply) {
      const session = readSession(request);
      if (session) db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(session.id);
      reply.header('set-cookie', ['feimao_session=; Path=/; Max-Age=0', 'feimao_csrf=; Path=/; Max-Age=0']);
    },
    accessView,
    setLan(enabled, password) {
      if (enabled) {
        if (password) {
          const clean = checkPassword(password);
          const next = hashPassword(clean);
          putSetting('password_salt', next.salt);
          putSetting('password_hash', next.hash);
        } else if (!setting('password_hash')) {
          throw new HttpError(400, '打开局域网访问前请设置至少 8 位密码');
        }
      }
      putSetting('lan_enabled', enabled ? '1' : '0');
      return accessView();
    },
    setPassword(password) {
      const clean = checkPassword(password);
      const next = hashPassword(clean);
      putSetting('password_salt', next.salt);
      putSetting('password_hash', next.hash);
    },
    dropSession(id) {
      db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(id);
    },
  };
}

function pathJoin(dir: string, name: string): string {
  return `${dir.replace(/[\\/]$/, '')}/${name}`;
}
