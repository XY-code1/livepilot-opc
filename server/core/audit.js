'use strict';
const { uid, now, truncate } = require('./util');
const store = require('./store');

const SENSITIVE_KEY = /(token|secret|password|passwd|cookie|authorization|key)/i;

/** 参数脱敏：仅保留摘要，敏感字段打码，防止日志泄露授权信息 */
function sanitizeParams(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  for (const [k, v] of Object.entries(params)) {
    if (SENSITIVE_KEY.test(k)) { out[k] = '***'; continue; }
    if (typeof v === 'string') { out[k] = truncate(v, 120); continue; }
    if (Array.isArray(v)) {
      out[k] = v.length > 6 ? `[${v.length} 项]` : v.map((x) => (typeof x === 'string' ? truncate(x, 50) : x));
      continue;
    }
    if (v && typeof v === 'object') {
      out[k] = JSON.parse(JSON.stringify(v).slice(0, 400) || '{}');
      continue;
    }
    out[k] = v;
  }
  return out;
}

function summarizeResult(result) {
  if (result === null || result === undefined) return '';
  if (typeof result === 'string') return truncate(result, 140);
  if (Array.isArray(result)) return `返回 ${result.length} 条数据`;
  if (typeof result === 'object') {
    if (result.summary) return truncate(String(result.summary), 160);
    const keys = Object.keys(result).slice(0, 6);
    const parts = keys.map((k) => {
      const v = result[k];
      if (typeof v === 'string') return `${k}:${truncate(v, 32)}`;
      if (typeof v === 'number') return `${k}:${v}`;
      if (Array.isArray(v)) return `${k}:[${v.length}]`;
      return null;
    }).filter(Boolean);
    return truncate(parts.join(' · '), 160) || '执行成功';
  }
  return truncate(String(result), 100);
}

function record(entry) {
  const db = store.get();
  const log = {
    id: uid('log'),
    time: now(),
    actor: entry.actor || 'user',
    module: entry.module || '00',
    action: entry.action || '',
    risk: entry.risk || '低',
    params: sanitizeParams(entry.params),
    result: entry.resultSummary || '',
    status: entry.status || 'ok',
    durationMs: entry.durationMs || 0,
    runId: entry.runId || null,
    error: entry.error || null
  };
  db.auditLogs.push(log);
  if (db.auditLogs.length > 600) db.auditLogs.splice(0, db.auditLogs.length - 600);
  store.scheduleSave();
  return log;
}

module.exports = { record, sanitizeParams, summarizeResult };
