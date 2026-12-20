'use strict';
/**
 * 智能体运行时（模块 00）
 *  - 意图识别 → 反问 → 任务拆解 → 逐步骤调用模块 → 结果校验 / 重试 / 自我修正
 *  - 高风险操作暂停等待确认，支持中断、追加、连续执行
 *  - 全流程事件流（NDJSON）实时输出，便于前端可视化
 */
const config = require('../config');
const store = require('../core/store');
const audit = require('../core/audit');
const { uid, now, ApiError, cleanText } = require('../core/util');
const { getDef } = require('../modules');
const { MODULE_MAP } = require('../modules/meta');
const { classify, INTENT_LABELS } = require('./nlu');
const { HANDLERS } = require('./handlers');
const { getDb, callModule } = require('./agentKit');

const runs = new Map();

function delay(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ---------------- 会话上下文（短期记忆 / 业务上下文） ---------------- */
function getConv() {
  const db = getDb();
  if (!db.conversations || !db.conversations.length) {
    db.conversations = [{ id: uid('conv'), context: {}, createdAt: now(), updatedAt: now() }];
  }
  return db.conversations[0];
}
function saveConv(run) {
  const conv = getConv();
  conv.context = { ...conv.context, ...run.context };
  conv.updatedAt = now();
  // 控制上下文大小：只保留必要字段
  delete conv.context._replaceSrc;
  store.save();
}

function normalizeQuestion(q) {
  return {
    id: q.id, slot: q.slot || q.id, text: q.text,
    options: (q.options || []).map((o) => ({ label: String(o.label), value: String(o.value), desc: o.desc || '' })),
    defaultValue: String(q.defaultValue === undefined ? '' : q.defaultValue),
    defaultLabel: q.defaultLabel || String(q.defaultValue === undefined ? '' : q.defaultValue),
    allowDefault: true
  };
}

function assignSteps(run, rawSteps) {
  run.steps = rawSteps.map((s, i) => {
    const def = getDef(s.module, s.action);
    const meta = MODULE_MAP[s.module] || { name: s.module };
    return {
      id: 's' + (i + 1), index: i,
      module: s.module, moduleName: meta.name, action: s.action, title: s.title,
      risk: (def && def.risk) || '低', confirm: Boolean(def && def.confirm),
      params: s.params, executor: s.executor, post: s.post, validate: s.validate, retries: s.retries || 0,
      onRetry: s.onRetry, fatal: s.fatal !== false,
      status: 'pending', summary: '', approved: false, durationMs: 0
    };
  });
}

function persistRun(run) {
  const db = getDb();
  const summary = {
    id: run.id, time: run.createdAt, userText: run.userText, intent: run.intent, intentLabel: run.intentLabel,
    status: run.status, durationMs: Date.now() - run.startedAt,
    plan: run.steps.map((s) => ({
      id: s.id, index: s.index, module: s.module, moduleName: s.moduleName, title: s.title, action: s.action,
      risk: s.risk, confirm: s.confirm, status: s.status, summary: s.summary || '', durationMs: s.durationMs || 0
    })),
    calls: run.calls.map((c) => ({ module: c.module, moduleName: c.moduleName, action: c.action, params: c.params, status: c.status, error: c.error || null, durationMs: c.durationMs, stepId: c.stepId })),
    corrections: run.corrections,
    pending: run.pending ? { type: run.pending.type, confirmId: run.pending.confirmId || null, detail: run.pending.detail || null, questions: run.pending.questions || null } : null,
    suggestions: run.suggestions || [],
    error: run.error || null
  };
  const idx = db.agentRuns.findIndex((r) => r.id === run.id);
  if (idx >= 0) db.agentRuns[idx] = summary; else db.agentRuns.unshift(summary);
  if (db.agentRuns.length > 60) db.agentRuns.length = 60;
  store.save();
}

function completeRun(run, emit, handler) {
  if (run.status !== 'running') return;
  try {
    if (handler && handler.finish) handler.finish(run, emit);
  } catch (e) {
    emit({ type: 'text', runId: run.id, text: '任务已执行完成，但整理总结时出现了一点问题，你可以在模块页面查看完整结果。' });
  }
  run.status = 'done';
  emit({ type: 'done', runId: run.id, status: 'done', durationMs: Date.now() - run.startedAt });
  saveConv(run);
  persistRun(run);
}

function handleRunError(run, emit, e) {
  run.status = 'error';
  run.error = (e && e.message) || '执行失败';
  for (const s of run.steps) if (['pending', 'running', 'waiting'].includes(s.status)) { s.status = 'skipped'; s.summary = '因任务异常未执行'; }
  emit({ type: 'error', runId: run.id, code: (e && e.code) || 'AGENT_ERROR', message: run.error });
  emit({ type: 'done', runId: run.id, status: 'error', durationMs: Date.now() - run.startedAt });
  saveConv(run);
  persistRun(run);
}

/* ---------------- 步骤执行引擎 ---------------- */
async function executeRun(run, emit, startIndex = 0) {
  run._emit = emit;
  const delayMs = config.AGENT_STEP_DELAY_MS;

  for (let i = startIndex; i < run.steps.length; i++) {
    if (run.cancelled) break;
    const step = run.steps[i];
    if (['done', 'skipped', 'error'].includes(step.status)) continue;

    let params;
    try {
      params = typeof step.params === 'function' ? step.params(run) : (step.params || {});
    } catch (e) {
      step.status = 'error'; step.summary = e.message || '参数准备失败'; step.error = e.code || 'PARAM_ERROR';
      emit({ type: 'step_done', runId: run.id, stepId: step.id, status: 'error', summary: step.summary, errorCode: step.error, durationMs: 0, cards: [] });
      if (step.fatal) { run.status = 'error'; run.error = step.summary; break; }
      continue;
    }

    const def = getDef(step.module, step.action);
    if (def && def.confirm && !step.approved) {
      const confirmId = uid('cf');
      let summary = step.title;
      try { summary = def.confirmText ? String(def.confirmText(params)) : step.title; } catch { summary = step.title; }
      step.status = 'waiting';
      run.pending = {
        type: 'confirm', confirmId, stepIndex: i, params,
        detail: { module: step.module, moduleName: step.moduleName, action: step.action, risk: def.risk || step.risk, title: def.confirmTitle || step.title, summary }
      };
      run.status = 'awaiting_confirm';
      emit({ type: 'confirm', runId: run.id, confirmId, stepId: step.id, ...run.pending.detail });
      persistRun(run);
      return;
    }

    step.status = 'running';
    run._step = step;
    emit({
      type: 'step_start', runId: run.id, stepId: step.id, index: i, module: step.module, moduleName: step.moduleName,
      action: step.action, title: step.title, risk: step.risk, confirm: Boolean(def && def.confirm)
    });
    if (delayMs > 0) await delay(delayMs);
    if (run.cancelled) break;

    const t0 = Date.now();
    const maxAttempts = 1 + (step.retries || 0);
    let attempt = 0; let data = null; let ok = false; let lastErr = null;
    while (attempt < maxAttempts) {
      try {
        if (step.executor) data = await step.executor(run, params, step);
        else data = await callModule(run, step.module, step.action, params, Boolean(step.approved));
        const v = step.validate ? step.validate(data, run) : null;
        if (v && v.retry) {
          if (attempt < maxAttempts - 1) {
            attempt += 1;
            emit({ type: 'retry', runId: run.id, stepId: step.id, attempt, reason: v.reason || '结果校验未通过，正在调整条件重试' });
            if (step.onRetry) params = step.onRetry(params, attempt, run) || params;
            if (delayMs > 0) await delay(Math.min(200, delayMs));
            continue;
          }
          throw new ApiError('EMPTY_RESULT', v.reason || '结果为空或异常，重试后仍未获得有效结果', 422);
        }
        ok = true;
        break;
      } catch (e) {
        lastErr = e;
        break;
      }
    }
    if (run.cancelled) break;

    if (!ok) {
      const e = lastErr || new Error('执行失败');
      run._step = null;
      step.status = 'error'; step.summary = e.message || '执行失败'; step.error = e.code || 'ERROR'; step.durationMs = Date.now() - t0;
      emit({ type: 'step_done', runId: run.id, stepId: step.id, status: 'error', summary: step.summary, errorCode: step.error, durationMs: step.durationMs, cards: [] });
      if (step.fatal) { run.status = 'error'; run.error = step.summary; break; }
      continue;
    }

    step.durationMs = Date.now() - t0;
    let post;
    try {
      post = (step.post ? await step.post(run, data, step, emit) : null) || { summary: audit.summarizeResult(data), cards: [] };
    } catch (e) {
      run._step = null;
      step.status = 'error'; step.summary = e.message || '结果处理失败'; step.error = e.code || 'POST_ERROR';
      emit({ type: 'step_done', runId: run.id, stepId: step.id, status: 'error', summary: step.summary, errorCode: step.error, durationMs: step.durationMs, cards: [] });
      if (step.fatal) { run.status = 'error'; run.error = step.summary; break; }
      continue;
    }
    run._step = null;
    step.status = 'done';
    step.summary = (post && post.summary) || '';
    emit({
      type: 'step_done', runId: run.id, stepId: step.id, status: 'done', summary: step.summary,
      durationMs: step.durationMs, cards: (post && post.cards) || []
    });
  }

  if (run.cancelled) {
    run.status = 'cancelled';
    for (const s of run.steps) if (['pending', 'running', 'waiting'].includes(s.status)) { s.status = 'skipped'; s.summary = s.summary || '因中断未执行'; }
    emit({ type: 'text', runId: run.id, text: '已中断当前任务。已完成的步骤结果会保留，你可以继续发送新指令或追加要求。' });
    emit({ type: 'done', runId: run.id, status: 'cancelled', durationMs: Date.now() - run.startedAt });
    saveConv(run);
    persistRun(run);
  }
}

async function continueBuild(run, emit, handler) {
  run._emit = emit;
  run._hinted = {};
  const steps = handler.build ? handler.build(run, run.slots) : [];
  if (steps && steps.length) {
    assignSteps(run, steps);
    run.status = 'running';
    emit({
      type: 'plan', runId: run.id,
      steps: run.steps.map((s) => ({ id: s.id, module: s.module, moduleName: s.moduleName, title: s.title, action: s.action, risk: s.risk, confirm: s.confirm }))
    });
    await executeRun(run, emit, 0);
    if (run.status === 'running') completeRun(run, emit, handler);
    return;
  }
  // 无步骤：直接给出文本说明（如帮助、缺少上下文）
  run.steps = [];
  run.status = 'running';
  completeRun(run, emit, handler);
}

/* ---------------- 公开 API ---------------- */
/** 在开始流式响应之前校验任务状态，便于返回正确的 HTTP 错误码 */
function assertPending(runId, type) {
  const run = runs.get(runId);
  if (!run) throw new ApiError('RUN_NOT_FOUND', '任务不存在或已过期，请重新发送指令', 404);
  if (!run.pending || run.pending.type !== type) throw new ApiError('INVALID_STATE', '当前任务不在等待' + (type === 'question' ? '回答' : '确认') + '状态', 409);
  if (type === 'confirm') {
    const cid = arguments[2];
    if (cid !== undefined && run.pending.confirmId !== cid) throw new ApiError('CONFIRM_MISMATCH', '确认信息与当前任务不匹配，请重新发起', 409);
  }
  return run;
}

async function start(userText, emit) {
  const db = getDb();
  const { intent, slots } = classify(userText, db);
  const handler = HANDLERS[intent] || HANDLERS.help;
  const conv = getConv();
  const run = {
    id: uid('run'), createdAt: now(), startedAt: Date.now(), userText, rawText: userText,
    intent, intentLabel: INTENT_LABELS[intent] || '智能任务',
    slots: { ...slots }, status: 'running', steps: [], calls: [], corrections: [],
    context: { ...conv.context }, pending: null, cancelled: false, suggestions: [], error: null, _emit: emit
  };
  runs.set(run.id, run);
  emit({ type: 'run_start', runId: run.id, userText, intent, intentLabel: run.intentLabel });
  try {
    const prep = handler.prepare ? handler.prepare(run, run.slots, db) : {};
    if (prep && prep.questions && prep.questions.length) {
      run.pending = { type: 'question', stage: 'prep', questions: prep.questions.slice(0, 3).map(normalizeQuestion) };
      run.status = 'awaiting_question';
      emit({ type: 'question', runId: run.id, questions: run.pending.questions });
      persistRun(run);
      return run.id;
    }
    await continueBuild(run, emit, handler);
  } catch (e) {
    handleRunError(run, emit, e);
  }
  return run.id;
}

async function answer(runId, answers, emit) {
  const run = runs.get(runId);
  if (!run) throw new ApiError('RUN_NOT_FOUND', '任务不存在或已过期，请重新发送指令', 404);
  if (!run.pending || run.pending.type !== 'question') throw new ApiError('INVALID_STATE', '当前任务不在等待回答状态', 409);
  const pending = run.pending;
  run.pending = null; run.cancelled = false; run._emit = emit; run.rawText = run.userText;
  const applied = [];
  if (answers && answers.useDefault) {
    for (const q of pending.questions) {
      run.slots[q.slot || q.id] = q.defaultValue;
      applied.push({ id: q.id, label: q.defaultLabel });
    }
  } else {
    for (const q of pending.questions) {
      const slot = q.slot || q.id;
      let v = answers ? (answers[q.id] !== undefined ? answers[q.id] : answers[slot]) : undefined;
      if (v === undefined || v === null || String(v).trim() === '') v = q.defaultValue;
      v = cleanText(v, 80);
      run.slots[slot] = v;
      const opt = q.options.find((o) => String(o.value) === String(v));
      applied.push({ id: q.id, label: opt ? opt.label : v });
    }
  }
  if (run.slots.gmvTarget !== undefined) run.slots.gmvTarget = Number(run.slots.gmvTarget) || null;
  run.status = 'running';
  emit({ type: 'answers_applied', runId: run.id, answers: applied });
  try {
    await continueBuild(run, emit, HANDLERS[run.intent] || HANDLERS.help);
  } catch (e) {
    handleRunError(run, emit, e);
  }
}

async function confirm(runId, confirmId, approved, emit) {
  const run = runs.get(runId);
  if (!run) throw new ApiError('RUN_NOT_FOUND', '任务不存在或已过期，请重新发送指令', 404);
  if (!run.pending || run.pending.type !== 'confirm') throw new ApiError('INVALID_STATE', '当前任务不在等待确认状态', 409);
  if (run.pending.confirmId !== confirmId) throw new ApiError('CONFIRM_MISMATCH', '确认信息与当前任务不匹配，请重新发起', 409);
  const pending = run.pending;
  run.pending = null; run._emit = emit; run._emitConfirm = true;
  const step = run.steps[pending.stepIndex];
  emit({ type: 'confirm_result', runId: run.id, confirmId, approved: Boolean(approved), stepId: step ? step.id : null });
  if (approved) {
    if (step) step.approved = true;
  } else if (step) {
    step.status = 'skipped';
    step.summary = '你已取消该操作，已跳过';
    emit({ type: 'step_done', runId: run.id, stepId: step.id, status: 'skipped', summary: step.summary, durationMs: 0, cards: [] });
  }
  run.status = 'running';
  try {
    await executeRun(run, emit, approved ? pending.stepIndex : pending.stepIndex + 1);
    if (run.status === 'running') completeRun(run, emit, HANDLERS[run.intent] || HANDLERS.help);
  } catch (e) {
    handleRunError(run, emit, e);
  }
}

function stop(runId) {
  const run = runs.get(runId);
  if (!run) return { stopped: false, message: '任务不存在或已结束' };
  if (['done', 'cancelled', 'error'].includes(run.status)) return { stopped: false, message: '任务已结束' };
  run.cancelled = true;
  if (run.status === 'awaiting_question' || run.status === 'awaiting_confirm' || run.status === 'running') {
    if (run.pending) {
      run.pending = null;
      run.status = 'cancelled';
      for (const s of run.steps) if (['pending', 'waiting'].includes(s.status)) { s.status = 'skipped'; s.summary = '因中断未执行'; }
      saveConv(run);
      persistRun(run);
    }
  }
  return { stopped: true, runId, message: '已中断当前任务' };
}

function listRuns(limit = 30) {
  const db = getDb();
  return { items: db.agentRuns.slice(0, limit) };
}

function getRunDetail(id) {
  const db = getDb();
  const saved = db.agentRuns.find((r) => r.id === id);
  const live = runs.get(id);
  if (!saved && !live) throw new ApiError('RUN_NOT_FOUND', '调用记录不存在', 404);
  if (live) {
    return {
      id: live.id, time: live.createdAt, userText: live.userText, intent: live.intent, intentLabel: live.intentLabel,
      status: live.status, durationMs: Date.now() - live.startedAt,
      plan: live.steps.map((s) => ({ id: s.id, index: s.index, module: s.module, moduleName: s.moduleName, title: s.title, action: s.action, risk: s.risk, confirm: s.confirm, status: s.status, summary: s.summary || '', durationMs: s.durationMs || 0 })),
      calls: live.calls, corrections: live.corrections, pending: live.pending || null, error: live.error || null, live: true
    };
  }
  return saved;
}

/* 定期清理：过期等待中的任务 & 内存中的旧任务 */
function cleanup() {
  const nowMs = Date.now();
  for (const [id, run] of runs) {
    if (nowMs - run.startedAt > config.RUN_TTL_MS) {
      if (run.pending) { run.status = 'expired'; run.pending = null; persistRun(run); }
      if (run.status !== 'running') runs.delete(id);
    }
  }
}

module.exports = { start, answer, confirm, stop, listRuns, getRunDetail, cleanup, assertPending, _runs: runs };
