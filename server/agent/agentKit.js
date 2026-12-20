'use strict';
/** 智能体与各模块交互的公共工具：模块调用、内容自检改写、记忆提示 */
const store = require('../core/store');
const audit = require('../core/audit');
const { invoke } = require('../modules');
const { MODULE_MAP } = require('../modules/meta');
const guard = require('../engine/guard');
const { truncate } = require('../core/util');

function getDb() { return store.get(); }

function styleOf(run) {
  const db = getDb();
  const st = run.slots.style;
  return (st && require('../engine/text').STYLES.includes(st)) ? st : (db.preferences.talkStyle || '亲切自然');
}

/** 通过统一网关调用模块接口（actor=agent，可跨模块） */
async function callModule(run, moduleId, action, params, approved = false) {
  const db = getDb();
  const step = run._step || null;
  const t0 = Date.now();
  const rec = {
    module: moduleId, moduleName: (MODULE_MAP[moduleId] || {}).name || moduleId, action,
    params: audit.sanitizeParams(params || {}), status: 'ok', durationMs: 0,
    stepId: step ? step.id : null, time: new Date().toISOString()
  };
  try {
    const data = await invoke({
      moduleId, action, params: params || {},
      ctx: { db, save: store.save, actor: 'agent', approved, runId: run.id, clientModule: '00' }
    });
    rec.durationMs = Date.now() - t0;
    run.calls.push(rec);
    return data;
  } catch (e) {
    rec.durationMs = Date.now() - t0;
    rec.status = 'error';
    rec.error = e.code || e.message;
    run.calls.push(rec);
    throw e;
  }
}

/**
 * 输出内容审校 + 自我修正：
 * 生成文本命中违禁词 / 用户禁忌词时自动改写，并通过事件告知用户
 */
function runGuard(run, emit, step, texts) {
  const db = getDb();
  const taboo = db.preferences.tabooWords || [];
  const out = [];
  const changeMap = new Map();
  for (const t of texts) {
    const r = guard.scanOutput(t, taboo);
    out.push(r.text);
    for (const c of r.changes) {
      const key = c.from + '→' + c.to;
      if (!changeMap.has(key)) changeMap.set(key, { from: c.from, to: c.to, category: c.category, count: 0, sample: truncate(t, 60) });
      changeMap.get(key).count += c.count || 1;
    }
  }
  const changes = [...changeMap.values()];
  if (changes.length) {
    run.corrections.push({ stepId: step ? step.id : null, changes: changes.map(({ sample, ...rest }) => rest), time: new Date().toISOString() });
    emit({
      type: 'self_correct', runId: run.id, stepId: step ? step.id : null, changes,
      message: `检测到生成内容包含${changes.map((c) => `「${c.from}」`).join('、')}（违禁词 / 你的禁忌词），已自动改写为「${changes.map((c) => c.to).join('」「')}」后继续。`
    });
  }
  return out;
}

/** 记忆提示：首次使用某风格时告知用户已按偏好生成 */
function emitStyleHint(run, emit, style) {
  run._hinted = run._hinted || {};
  const key = 'style:' + style;
  if (run._hinted[key]) return;
  run._hinted[key] = true;
  const prefs = getDb().preferences;
  const taboo = (prefs.tabooWords || []).length;
  emit({
    type: 'memory_hint', runId: run.id,
    text: `已记住你的偏好：话术风格「${style}」${taboo ? '；生成内容会自动规避你的 ' + taboo + ' 个禁忌词' : ''}`
  });
}

/** 开播前 N 分钟提醒时间 */
function reminderTime(startTime, minusMin = 30) {
  const [h, m] = String(startTime || '20:00').split(':').map(Number);
  let total = h * 60 + m - minusMin;
  if (total < 0) total += 24 * 60;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

module.exports = { getDb, styleOf, callModule, runGuard, emitStyleHint, reminderTime };
