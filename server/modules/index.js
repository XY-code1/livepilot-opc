'use strict';
const { ApiError } = require('../core/util');
const audit = require('../core/audit');

const registry = {};
function reg(moduleId, defs) {
  registry[moduleId] = registry[moduleId] || {};
  for (const [action, def] of Object.entries(defs)) registry[moduleId][action] = def;
}

require('./pre').register(reg);
require('./live').register(reg);
require('./post').register(reg);
require('./settings').register(reg);

function getDef(moduleId, action) {
  return registry[moduleId] && registry[moduleId][action] ? registry[moduleId][action] : null;
}

function confirmDetail(def, moduleId, action, params) {
  let summary = '';
  try { summary = def.confirmText ? String(def.confirmText(params || {})) : ''; } catch { summary = ''; }
  return { module: moduleId, action, risk: def.risk, title: def.confirmTitle || '高风险操作确认', summary };
}

/**
 * 统一调用入口（手动页面 & 智能体共用）
 * 权限模型：
 *  - 手动（actor=user）：只能调用当前页面模块的接口，禁止跨模块
 *  - 智能体（actor=agent）：可跨模块调用，但高风险接口必须经过用户确认（approved=true）
 *  - 高风险接口对任何调用方都必须有确认（user 需一次性确认令牌；agent 需确认恢复）
 */
async function invoke({ moduleId, action, params, ctx }) {
  const def = getDef(moduleId, action);
  if (!def) throw new ApiError('UNKNOWN_ACTION', `模块 ${moduleId} 不存在接口「${action}」`, 404);
  const safeParams = params && typeof params === 'object' && !Array.isArray(params) ? params : {};

  if (ctx.actor === 'user' && ctx.clientModule !== moduleId) {
    throw new ApiError('FORBIDDEN_CROSS_MODULE', `当前页面（模块 ${ctx.clientModule || '未知'}）无权调用模块 ${moduleId} 的接口「${action}」，跨模块调用仅限智能体`, 403);
  }
  if (def.confirm) {
    if (ctx.actor === 'agent') {
      if (!ctx.approved) {
        throw new ApiError('CONFIRM_REQUIRED', '该操作属于高风险操作，需用户确认后才能执行', 409, confirmDetail(def, moduleId, action, safeParams));
      }
    } else if (!ctx.confirmOk) {
      const err = new ApiError('CONFIRM_REQUIRED', '该操作属于高风险操作，需要二次确认', 409, confirmDetail(def, moduleId, action, safeParams));
      throw err;
    }
  }

  const fullCtx = {
    db: ctx.db, save: ctx.save, actor: ctx.actor, prefs: ctx.db.preferences,
    clientModule: ctx.clientModule, runId: ctx.runId || null,
    moduleId, action, approved: Boolean(ctx.approved)
  };
  const t0 = process.hrtime.bigint();
  try {
    const data = await def.fn(fullCtx, safeParams);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    audit.record({
      actor: ctx.actor, module: moduleId, action, risk: def.risk, params: safeParams,
      resultSummary: audit.summarizeResult(data), status: 'ok', durationMs: Math.round(ms * 10) / 10, runId: ctx.runId
    });
    return data;
  } catch (e) {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    audit.record({
      actor: ctx.actor, module: moduleId, action, risk: def.risk, params: safeParams,
      resultSummary: '', status: 'error', durationMs: Math.round(ms * 10) / 10, runId: ctx.runId,
      error: e.code || e.message
    });
    throw e;
  }
}

function listActions(moduleId) {
  const defs = registry[moduleId] || {};
  return Object.entries(defs).map(([action, d]) => ({ action, risk: d.risk, confirm: Boolean(d.confirm) }));
}

module.exports = { invoke, getDef, listActions, registry };
