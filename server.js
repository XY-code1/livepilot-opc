'use strict';
/**
 * 直播智控台 LivePilot —— 本地单机服务入口
 * 纯 Node.js 实现，无第三方运行时依赖；默认仅监听 127.0.0.1
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { exec } = require('child_process');

const config = require('./server/config');
const store = require('./server/core/store');
const security = require('./server/core/security');
const audit = require('./server/core/audit');
const modules = require('./server/modules');
const travelReview = require('./server/modules/travel-review');
const agent = require('./server/agent/agent');
const guard = require('./server/engine/guard');
const metrics = require('./server/engine/metrics');
const { ApiError, truncate, round, now } = require('./server/core/util');
const { MODULES, GROUPS, MODULE_MAP, CATEGORIES, PRODUCT_TYPES } = require('./server/modules/meta');
const { STYLES, SEGMENTS, PLATFORMS } = require('./server/engine/text');

/* ================= 静态资源 ================= */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json'
};
const staticCache = new Map();

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method Not Allowed');
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end('Bad Request'); }
  if (rel.includes('\0') || rel.includes('..')) { res.writeHead(400); return res.end('Bad Request'); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.resolve(config.WEB_DIR, '.' + rel);
  if (!filePath.startsWith(config.WEB_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  let stat;
  try { stat = fs.statSync(filePath); } catch { stat = null; }
  if (!stat || !stat.isFile()) {
    security.applySecurityHeaders(res);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  security.applySecurityHeaders(res);
  res.removeHeader('Cache-Control');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('ETag', etag);
  res.setHeader('Content-Type', type);
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
  let entry = staticCache.get(filePath);
  if (!entry || entry.mtimeMs !== stat.mtimeMs) {
    const raw = fs.readFileSync(filePath);
    const compressible = /^(text\/|application\/(javascript|json)|image\/svg)/.test(type);
    entry = { mtimeMs: stat.mtimeMs, raw, gzip: compressible && raw.length > 1024 ? zlib.gzipSync(raw, { level: 6 }) : null };
    staticCache.set(filePath, entry);
  }
  const acceptGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (entry.gzip && acceptGzip) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', entry.gzip.length);
    res.writeHead(200);
    return res.end(req.method === 'HEAD' ? undefined : entry.gzip);
  }
  res.setHeader('Content-Length', entry.raw.length);
  res.writeHead(200);
  res.end(req.method === 'HEAD' ? undefined : entry.raw);
}

/* ================= API 工具 ================= */
function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  security.applySecurityHeaders(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.writeHead(status);
  res.end(body);
}
const ok = (res, data) => sendJson(res, 200, { ok: true, data });
const fail = (res, status, code, message, detail) => sendJson(res, status, { ok: false, error: { code, message, detail: detail || null } });

function readJson(req, limit = config.BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0; let aborted = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { aborted = true; reject(new ApiError('PAYLOAD_TOO_LARGE', '请求体过大', 413)); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (aborted) return;
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(new ApiError('BAD_REQUEST', '请求体必须是 JSON 对象', 400));
        }
        resolve(parsed);
      } catch { reject(new ApiError('BAD_JSON', '请求体不是合法的 JSON', 400)); }
    });
    req.on('error', () => reject(new ApiError('REQUEST_ERROR', '请求读取失败', 400)));
  });
}

function beginStream(res) {
  security.applySecurityHeaders(res);
  res.removeHeader('Cache-Control');
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    'Connection': 'keep-alive'
  });
  let closed = false;
  res.on('close', () => { closed = true; });
  return (event) => {
    if (closed || res.writableEnded) return;
    try { res.write(JSON.stringify(event) + '\n'); } catch { /* 连接已断开 */ }
  };
}

/* ================= 参考数据 / 总览 ================= */
function productsView(db) {
  return db.products.map((p) => {
    const stockStatus = p.stock <= 0 ? '缺货' : p.stock <= 300 ? '紧张' : '充足';
    return { ...p, stockStatus, marginRate: round(((p.price - p.cost) / p.price) * 100, 1) };
  });
}

function buildOverview(db) {
  const weekly = metrics.buildPeriodicReport(db, 'week');
  const planned = db.sessions.filter((s) => s.status === 'planned').sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))[0] || null;
  const ended = db.sessions.filter((s) => s.status === 'ended').sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
  const last = ended[0] || null;
  let lastReport = last ? (db.reviewReports.find((r) => r.sessionId === last.id) || metrics.buildReviewReport(db, last)) : null;
  const ck = planned && db.checklists[planned.id] ? db.checklists[planned.id] : null;
  const checklist = ck ? { total: ck.items.length, checked: ck.items.filter((i) => i.checked).length } : null;
  const lastCalls = db.auditLogs.slice(-8).reverse();
  return {
    now: now(),
    planned: planned ? {
      ...planned,
      checklist,
      hasSchedule: db.schedules.some((s) => s.sessionId === planned.id),
      scriptCount: db.scripts.filter((s) => s.sessionId === planned.id).length,
      promoCount: db.promoCopy.filter((p) => p.sessionId === planned.id).length
    } : null,
    weekly: { label: weekly.label, range: weekly.range, current: weekly.current, delta: weekly.delta, sessions: weekly.sessions },
    lastSession: last ? {
      id: last.id, title: last.title, date: last.date, gmv: last.gmv, orders: last.orders, peakOnline: last.peakOnline,
      conversion: metrics.conversionRate(last), completion: round((last.gmv / last.gmvTarget) * 100, 1),
      dropWindows: lastReport ? lastReport.dropWindows : []
    } : null,
    trend: ended.slice(0, 5).reverse().map((s) => ({ date: s.date, title: s.title, gmv: s.gmv, target: s.gmvTarget })),
    stats: {
      talkCount: db.talkLibrary.length,
      productCount: db.products.length,
      fanCount: db.fans.length,
      fanHighValue: db.fans.filter((f) => f.lastActiveDays < 45 && f.totalSpend >= 2000).length,
      pendingTodos: checklist ? checklist.total - checklist.checked : 0,
      agentRuns: db.agentRuns.length,
      corrections: db.agentRuns.reduce((a, r) => a + (r.corrections ? r.corrections.length : 0), 0)
    },
    recentRuns: db.agentRuns.slice(0, 4).map((r) => ({ id: r.id, time: r.time, userText: r.userText, intentLabel: r.intentLabel, status: r.status, steps: r.plan.length })),
    recentAudit: lastCalls.map((l) => ({ id: l.id, time: l.time, actor: l.actor, module: l.module, action: l.action, risk: l.risk, status: l.status, result: l.result }))
  };
}

function buildSecurityStatus(db) {
  return {
    bind: `${config.HOST}:${config.PORT}`,
    transport: '仅监听本机回环地址 127.0.0.1',
    session: 'HttpOnly + SameSite=Strict Cookie，会话级 CSRF Token 校验，Origin / Host 白名单',
    csp: "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'",
    riskControl: {
      highRiskActions: countActions('confirm'),
      totalActions: countActions(),
      confirmToken: '一次性、绑定会话+模块+接口、90 秒过期',
      crossModule: '手动页面仅可调用本模块接口；跨模块调用仅限智能体（actor=agent）'
    },
    guard: {
      model: '本地规则生成引擎（零外部模型调用，无数据出境）',
      inputRules: guard.INJECTION_RULES.length,
      bannedRules: guard.BANNED_RULES.length,
      tabooWords: (db.preferences.tabooWords || []).length,
      selfCorrection: '生成内容自动检测违禁词 / 禁忌词并改写，改写记录写入调用追踪',
      blockedInputs: db.auditLogs.filter((l) => l.status === 'blocked').length
    },
    storage: {
      engine: 'AES-256-GCM（授权凭证加密存储，主密钥仅保存在本机 data/.master.key）',
      dataFile: 'data/db.json（本机磁盘，无云端同步）',
      auditLogs: db.auditLogs.length,
      agentRuns: db.agentRuns.length
    },
    limits: Object.entries(config.RATE).map(([k, v]) => ({ name: k, max: v.max, windowSec: v.windowMs / 1000 })),
    updatedAt: now()
  };
}
function countActions(kind) {
  let total = 0; let confirm = 0;
  for (const m of MODULES) {
    if (m.id === '00') continue;
    const acts = modules.listActions(m.id);
    total += acts.length;
    confirm += acts.filter((a) => a.confirm).length;
  }
  return kind === 'confirm' ? confirm : total;
}

/* ================= API 路由 ================= */
async function handleApi(req, res, url) {
  const method = req.method;
  const pathname = url.pathname;

  if (pathname === '/api/session' && method === 'GET') {
    const ip = req.socket.remoteAddress || 'local';
    const rl = security.rateLimit('session:' + ip, { windowMs: 60000, max: 120 });
    if (!rl.ok) return fail(res, 429, 'RATE_LIMITED', '会话请求过于频繁，请稍后再试');
    const s = security.issueSession(res);
    security.applySecurityHeaders(res);
    return ok(res, { csrf: s.csrf, app: '直播智控台 LivePilot', agentName: '小微' });
  }

  const session = security.getSession(req);
  if (!session) return fail(res, 401, 'UNAUTHENTICATED', '会话已失效，请刷新页面重试');

  if (method !== 'GET' && method !== 'HEAD') {
    if (!security.isOriginAllowed(req.headers.origin)) return fail(res, 403, 'ORIGIN_REJECTED', '请求来源不被信任');
    if (!req.headers['x-csrf-token'] || req.headers['x-csrf-token'] !== session.csrf) {
      return fail(res, 403, 'CSRF_FAILED', '请求校验失败（缺少或错误的 CSRF Token）');
    }
  }

  const bucket = pathname.startsWith('/api/agent') ? 'agent' : 'general';
  const rl = security.rateLimit(session.sid + ':' + bucket, config.RATE[bucket]);
  if (!rl.ok) {
    res.setHeader('Retry-After', String(rl.retryAfter));
    return fail(res, 429, 'RATE_LIMITED', `操作过于频繁，请 ${rl.retryAfter} 秒后再试`);
  }

  const db = store.get();

  /* ---- 旅游开播前核验（仅在本地手动使用） ---- */
  if (pathname === '/api/travel-review' && method === 'GET') {
    return ok(res, travelReview.view(db.travelReview));
  }
  if (pathname === '/api/travel-review/prompter' && method === 'GET') {
    return ok(res, travelReview.prompter(db.travelReview, url.searchParams.get('id'), url.searchParams.get('version')));
  }
  const travelAction = pathname.match(/^\/api\/travel-review\/(import|save|evidence|confirm)$/);
  if (travelAction && method === 'POST') {
    const body = await readJson(req);
    return ok(res, travelReview.handle(db, travelAction[1], body, store.save));
  }

  /* ---- 参考数据 ---- */
  if (pathname === '/api/ref/meta' && method === 'GET') {
    return ok(res, {
      app: '直播智控台 LivePilot', agentName: '小微',
      preferences: { talkStyle: db.preferences.talkStyle, tabooWords: db.preferences.tabooWords || [] },
      modules: MODULES, groups: GROUPS, categories: CATEGORIES, productTypes: PRODUCT_TYPES,
      styles: STYLES, segments: SEGMENTS, platforms: PLATFORMS,
      tomorrow: (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })()
    });
  }
  if (pathname === '/api/ref/products' && method === 'GET') {
    return ok(res, { products: productsView(db), categories: CATEGORIES });
  }
  if (pathname === '/api/ref/sessions' && method === 'GET') {
    return ok(res, {
      sessions: db.sessions.map((s) => ({ ...s, conversion: metrics.conversionRate(s) })),
      today: new Date().toISOString().slice(0, 10)
    });
  }
  if (pathname === '/api/ref/overview' && method === 'GET') {
    return ok(res, buildOverview(db));
  }
  if (pathname === '/api/ref/highlights' && method === 'GET') {
    // 公共只读引用：供「20 短视频联动」等页面选择高光来源
    const sid = url.searchParams.get('sessionId');
    let session = sid ? db.sessions.find((s) => s.id === sid) : null;
    if (!session) {
      session = db.sessions.filter((s) => s.status === 'ended').sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))[0];
    }
    if (!session) return ok(res, { items: [], sessionId: null, sessionTitle: '', duration: 0 });
    return ok(res, {
      sessionId: session.id, sessionTitle: session.title, date: session.date, duration: session.duration * 60,
      items: db.highlights.filter((h) => h.sessionId === session.id).sort((a, b) => a.time - b.time)
    });
  }

  /* ---- 高风险确认令牌 ---- */
  if (pathname === '/api/security/confirm' && method === 'POST') {
    const body = await readJson(req, 16 * 1024);
    const moduleId = String(body.module || ''); const action = String(body.action || '');
    const def = modules.getDef(moduleId, action);
    if (!def) return fail(res, 404, 'UNKNOWN_ACTION', '目标接口不存在');
    if (!def.confirm) return fail(res, 400, 'NOT_REQUIRED', '该接口不属于需确认的高风险操作');
    const t = security.issueConfirm(session, moduleId, action);
    audit.record({ actor: 'user', module: moduleId, action: 'confirm:' + action, risk: def.risk, params: {}, resultSummary: '已通过二次确认并签发一次性令牌', status: 'ok' });
    return ok(res, { ...t, module: moduleId, action });
  }

  if (pathname === '/api/security/status' && method === 'GET') {
    return ok(res, buildSecurityStatus(db));
  }

  if (pathname === '/api/audit' && method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 60)));
    const moduleFilter = url.searchParams.get('module');
    const statusFilter = url.searchParams.get('status');
    const actorFilter = url.searchParams.get('actor');
    let logs = [...db.auditLogs].reverse();
    if (moduleFilter) logs = logs.filter((l) => l.module === moduleFilter);
    if (statusFilter) logs = logs.filter((l) => l.status === statusFilter);
    if (actorFilter) logs = logs.filter((l) => l.actor === actorFilter);
    return ok(res, { total: db.auditLogs.length, items: logs.slice(0, limit) });
  }

  /* ---- 业务模块（手动调用：仅限本模块） ---- */
  const modMatch = pathname.match(/^\/api\/modules\/(\d{2})\/([a-z_]+)$/);
  if (modMatch && method === 'POST') {
    const moduleId = modMatch[1]; const action = modMatch[2];
    if (!MODULE_MAP[moduleId] || moduleId === '00') return fail(res, 404, 'MODULE_NOT_FOUND', '模块不存在');
    const body = await readJson(req);
    const clientModule = String(req.headers['x-module'] || '');
    const tokenHeader = req.headers['x-confirm-token'];
    let confirmOk = false;
    if (tokenHeader) {
      confirmOk = security.consumeConfirm(String(tokenHeader), session, moduleId, action);
      if (!confirmOk) return fail(res, 403, 'CONFIRM_INVALID', '确认已过期或无效，请重新确认后再操作');
    }
    try {
      const data = await modules.invoke({
        moduleId, action, params: body.params && typeof body.params === 'object' ? body.params : body,
        ctx: { db, save: store.save, actor: 'user', clientModule, confirmOk }
      });
      return ok(res, data);
    } catch (e) {
      if (e instanceof ApiError) return fail(res, e.status, e.code, e.message, e.detail);
      throw e;
    }
  }

  /* ---- 智能体 ---- */
  if (pathname === '/api/agent/message' && method === 'POST') {
    const body = await readJson(req, 32 * 1024);
    const raw = typeof body.text === 'string' ? body.text : '';
    const inspected = guard.inspectInput(raw);
    if (!inspected.ok) {
      audit.record({ actor: 'user', module: '00', action: 'input_guard', risk: '高', params: { text: truncate(raw, 60) }, status: 'blocked', resultSummary: inspected.reason, error: inspected.code });
      store.save();
      return fail(res, inspected.code === 'INPUT_TOO_LONG' ? 413 : 400, inspected.code, inspected.message, { reason: inspected.reason });
    }
    if (!inspected.text) return fail(res, 400, 'EMPTY_INPUT', '请输入你想让我完成的任务');
    const emit = beginStream(res);
    await agent.start(inspected.text, emit);
    if (!res.writableEnded) res.end();
    return;
  }

  if (pathname === '/api/agent/answer' && method === 'POST') {
    const body = await readJson(req, 32 * 1024);
    const runId = String(body.runId || '');
    const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
    if (!runId) return fail(res, 400, 'VALIDATION_ERROR', '缺少 runId');
    try { agent.assertPending(runId, 'question'); }
    catch (e) { if (e instanceof ApiError) return fail(res, e.status, e.code, e.message); throw e; }
    let emit;
    try {
      emit = beginStream(res);
      await agent.answer(runId, answers, emit);
      if (!res.writableEnded) res.end();
    } catch (e) {
      if (e instanceof ApiError) {
        if (!res.headersSent) return fail(res, e.status, e.code, e.message);
        emit && emit({ type: 'error', runId, code: e.code, message: e.message });
        emit && emit({ type: 'done', runId, status: 'error' });
        res.end();
        return;
      }
      throw e;
    }
    return;
  }

  if (pathname === '/api/agent/confirm' && method === 'POST') {
    const body = await readJson(req, 16 * 1024);
    const runId = String(body.runId || ''); const confirmId = String(body.confirmId || '');
    const approved = body.approved === true;
    if (!runId || !confirmId) return fail(res, 400, 'VALIDATION_ERROR', '缺少 runId 或 confirmId');
    try { agent.assertPending(runId, 'confirm', confirmId); }
    catch (e) { if (e instanceof ApiError) return fail(res, e.status, e.code, e.message); throw e; }
    let emit;
    try {
      emit = beginStream(res);
      await agent.confirm(runId, confirmId, approved, emit);
      if (!res.writableEnded) res.end();
    } catch (e) {
      if (e instanceof ApiError) {
        if (!res.headersSent) return fail(res, e.status, e.code, e.message);
        emit && emit({ type: 'error', runId, code: e.code, message: e.message });
        emit && emit({ type: 'done', runId, status: 'error' });
        res.end();
        return;
      }
      throw e;
    }
    return;
  }

  if (pathname === '/api/agent/stop' && method === 'POST') {
    const body = await readJson(req, 8 * 1024);
    const result = agent.stop(String(body.runId || ''));
    return ok(res, result);
  }

  if (pathname === '/api/agent/runs' && method === 'GET') {
    const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit') || 30)));
    return ok(res, agent.listRuns(limit));
  }
  const runMatch = pathname.match(/^\/api\/agent\/runs\/(run_[a-f0-9]+)$/);
  if (runMatch && method === 'GET') {
    try { return ok(res, agent.getRunDetail(runMatch[1])); }
    catch (e) { if (e instanceof ApiError) return fail(res, e.status, e.code, e.message); throw e; }
  }

  return fail(res, 404, 'NOT_FOUND', '接口不存在');
}

/* ================= HTTP 服务 ================= */
async function onRequest(req, res) {
  try {
    // Host 白名单：防御 DNS Rebinding
    if (!security.isHostAllowed(req.headers.host)) {
      security.applySecurityHeaders(res);
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: false, error: { code: 'HOST_REJECTED', message: '非法 Host 请求头' } }));
    }
    let url;
    try { url = new URL(req.url, `http://${req.headers.host}`); } catch {
      res.writeHead(400); return res.end('Bad Request');
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        await handleApi(req, res, url);
      } catch (e) {
        if (res.headersSent) { if (!res.writableEnded) res.end(); return; }
        if (e instanceof ApiError) return fail(res, e.status, e.code, e.message, e.detail);
        console.error('[API ERROR]', e);
        return fail(res, 500, 'INTERNAL_ERROR', '服务内部错误，请稍后重试');
      }
      return;
    }
    serveStatic(req, res, url.pathname);
  } catch (e) {
    console.error('[SERVER ERROR]', e);
    try { if (!res.headersSent) { res.writeHead(500); } if (!res.writableEnded) res.end('Internal Server Error'); } catch { /* ignore */ }
  }
}

store.load();
const server = http.createServer(onRequest);
server.requestTimeout = 0;
server.headersTimeout = 30000;
server.keepAliveTimeout = 65000;

const cleanupTimer = setInterval(() => {
  security.cleanupSessions(); security.cleanupConfirmTokens(); security.cleanupBuckets(); agent.cleanup();
}, 5 * 60 * 1000);
cleanupTimer.unref();

function shutdown() {
  try { store.save(); } catch { /* ignore */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 600).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(config.PORT, config.HOST, () => {
  const url = `http://${config.HOST}:${config.PORT}`;
  console.log('');
  console.log('  ✦ 直播智控台 LivePilot 已启动');
  console.log(`  ✦ 访问地址：${url}`);
  console.log(`  ✦ 仅监听本机回环地址，数据保存在 ${config.DB_FILE}`);
  console.log('');
  if (process.argv.includes('--open')) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd, () => {});
  }
});
