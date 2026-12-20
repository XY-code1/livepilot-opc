'use strict';
const crypto = require('crypto');
const fs = require('fs');
const config = require('../config');

/* ------------------------------------------------------------------ *
 *  主密钥：首次启动生成，仅保存在本机数据目录（权限 600）
 *  用途：加密存储第三方平台授权 Token（AES-256-GCM）
 * ------------------------------------------------------------------ */
let MASTER_KEY = null;
function masterKey() {
  if (MASTER_KEY) return MASTER_KEY;
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  if (fs.existsSync(config.KEY_FILE)) {
    MASTER_KEY = Buffer.from(fs.readFileSync(config.KEY_FILE, 'utf8').trim(), 'hex');
  } else {
    MASTER_KEY = crypto.randomBytes(32);
    fs.writeFileSync(config.KEY_FILE, MASTER_KEY.toString('hex'), { mode: 0o600 });
  }
  return MASTER_KEY;
}

function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { v: 1, iv: iv.toString('base64'), tag: tag.toString('base64'), data: enc.toString('base64') };
}

function decryptSecret(box) {
  if (!box || !box.data) return '';
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
}

/** 生成演示用授权凭证密文（无需真实 token 即可展示"加密存储"） */
function maskSecret(secret) {
  const s = String(secret || '');
  if (s.length <= 8) return '••••••••';
  return s.slice(0, 3) + '••••••••' + s.slice(-4);
}

/* ------------------------------------------------------------------ *
 *  会话（本机单用户）：HttpOnly Cookie + CSRF Token 双保险
 * ------------------------------------------------------------------ */
const sessions = new Map();

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function issueSession(res) {
  const sid = crypto.randomBytes(24).toString('hex');
  const csrf = crypto.randomBytes(18).toString('hex');
  sessions.set(sid, { sid, csrf, createdAt: Date.now(), lastSeen: Date.now() });
  res.setHeader('Set-Cookie',
    `wb_sid=${sid}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(config.SESSION_TTL_MS / 1000)}`);
  return { sid, csrf };
}

function getSession(req) {
  const sid = parseCookies(req).wb_sid;
  if (!sid) return null;
  const s = sessions.get(sid);
  if (!s) return null;
  if (Date.now() - s.lastSeen > config.SESSION_TTL_MS) { sessions.delete(sid); return null; }
  s.lastSeen = Date.now();
  return s;
}

function cleanupSessions() {
  const now = Date.now();
  for (const [sid, s] of sessions) {
    if (now - s.lastSeen > config.SESSION_TTL_MS) sessions.delete(sid);
  }
}

/* ------------------------------------------------------------------ *
 *  高风险操作确认令牌：一次性、绑定会话 + 模块 + 接口、90 秒过期
 * ------------------------------------------------------------------ */
const confirmTokens = new Map();

function issueConfirm(session, moduleId, action) {
  const token = crypto.randomBytes(20).toString('hex');
  confirmTokens.set(token, {
    sid: session.sid, moduleId, action, exp: Date.now() + config.CONFIRM_TTL_MS
  });
  return { token, expiresIn: Math.floor(config.CONFIRM_TTL_MS / 1000) };
}

function consumeConfirm(token, session, moduleId, action) {
  if (!token) return false;
  const rec = confirmTokens.get(token);
  if (!rec) return false;
  confirmTokens.delete(token); // 一次性：无论成功失败都作废
  if (rec.exp < Date.now()) return false;
  return rec.sid === session.sid && rec.moduleId === moduleId && rec.action === action;
}

function cleanupConfirmTokens() {
  const now = Date.now();
  for (const [t, r] of confirmTokens) if (r.exp < now) confirmTokens.delete(t);
}

/* ------------------------------------------------------------------ *
 *  速率限制（令牌桶简化：固定窗口）
 * ------------------------------------------------------------------ */
const buckets = new Map();
function rateLimit(key, rule) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.resetAt) { b = { count: 0, resetAt: now + rule.windowMs }; buckets.set(key, b); }
  b.count += 1;
  if (b.count > rule.max) {
    return { ok: false, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
  }
  return { ok: true, remaining: rule.max - b.count };
}
function cleanupBuckets() {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.resetAt + 60000) buckets.delete(k);
}

/* ------------------------------------------------------------------ *
 *  Host / Origin 校验：防 DNS Rebinding、跨站请求
 * ------------------------------------------------------------------ */
function allowedHosts() {
  return new Set([
    `127.0.0.1:${config.PORT}`, `localhost:${config.PORT}`, `[::1]:${config.PORT}`,
    '127.0.0.1', 'localhost'
  ]);
}
function isHostAllowed(hostHeader) {
  if (!hostHeader) return false;
  return allowedHosts().has(String(hostHeader).toLowerCase());
}
function isOriginAllowed(origin) {
  if (!origin) return true; // 非浏览器客户端（本机测试脚本）
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') &&
      ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname) &&
      (u.port === String(config.PORT) || u.port === '');
  } catch { return false; }
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function applySecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Cache-Control', 'no-store');
}

module.exports = {
  encryptSecret, decryptSecret, maskSecret,
  issueSession, getSession, parseCookies, cleanupSessions,
  issueConfirm, consumeConfirm, cleanupConfirmTokens,
  rateLimit, cleanupBuckets,
  isHostAllowed, isOriginAllowed, applySecurityHeaders
};
