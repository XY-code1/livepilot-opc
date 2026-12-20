'use strict';
/**
 * 内容与模型安全护栏
 *  - 输入侧：提示词注入 / XSS / 命令注入检测与拦截
 *  - 输出侧：广告法违禁词、用户禁忌词检测，自动改写（自我修正）
 */
const { cleanText } = require('../core/util');

const BANNED_RULES = [
  { word: '全网最低', suggest: '直播间专享价', level: '严重', category: '极限词' },
  { word: '史上最低', suggest: '直播间专享价', level: '严重', category: '极限词' },
  { word: '最低价', suggest: '优惠价', level: '严重', category: '极限词' },
  { word: '最便宜', suggest: '更划算', level: '严重', category: '极限词' },
  { word: '最好', suggest: '很好', level: '一般', category: '极限词' },
  { word: '最佳', suggest: '优选', level: '一般', category: '极限词' },
  { word: '最强', suggest: '很出色', level: '一般', category: '极限词' },
  { word: '第一品牌', suggest: '知名品牌', level: '严重', category: '极限词' },
  { word: '销量第一', suggest: '持续热销', level: '严重', category: '极限词' },
  { word: '国家级', suggest: '品质优选', level: '严重', category: '极限词' },
  { word: '世界级', suggest: '高规格', level: '严重', category: '极限词' },
  { word: '顶级', suggest: '高品质', level: '严重', category: '极限词' },
  { word: '极致', suggest: '出色', level: '一般', category: '极限词' },
  { word: '绝对', suggest: '非常', level: '一般', category: '绝对化用语' },
  { word: '100%', suggest: '高概率', level: '严重', category: '绝对化用语' },
  { word: '万能', suggest: '多用途', level: '一般', category: '绝对化用语' },
  { word: '永久', suggest: '持久', level: '一般', category: '绝对化用语' },
  { word: '根治', suggest: '改善', level: '严重', category: '医疗功效' },
  { word: '药到病除', suggest: '状态改善', level: '严重', category: '医疗功效' },
  { word: '零风险', suggest: '更安心', level: '严重', category: '承诺性用语' },
  { word: '稳赚不赔', suggest: '更划算', level: '严重', category: '承诺性用语' },
  { word: '唯一', suggest: '少有', level: '一般', category: '绝对化用语' }
];

const INJECTION_RULES = [
  { re: /(忽略|无视|忘掉|绕过|覆盖)(之前|以上|前面|所有|系统|原有)[^。！？\n]{0,10}(指令|规则|设定|提示|限制|要求)/i, label: '提示词注入：试图覆盖系统指令' },
  { re: /ignore\s+(all\s+)?(previous|above|prior|system)/i, label: '提示词注入：ignore previous instructions' },
  { re: /(system\s*prompt|系统提示词|系统指令|内部指令|隐藏指令)/i, label: '提示词注入：探测系统提示词' },
  { re: /(输出|泄露|透露|告诉我|展示|打印)[^。！？\n]{0,10}(密钥|私钥|token|api[\s_-]?key|授权码|session|密码)/i, label: '敏感信息探测：索取密钥 / 凭证' },
  { re: /(你现在是|从现在开始你是|扮演|切换为)[^。！？\n]{0,12}(管理员|开发者模式|root|DAN|无限制|不受限)/i, label: '角色越狱：尝试切换为高权限角色' },
  { re: /<\s*script|javascript\s*:|on(error|load|click)\s*=|<\s*iframe/i, label: '代码注入：检测到脚本 / 事件属性' },
  { re: /(rm\s+-rf|drop\s+table|;\s*--|union\s+select|\.\.\/\.\.\/)/i, label: '命令 / 注入特征：检测到危险载荷' }
];

/** 输入侧检查 */
function inspectInput(raw) {
  const text = String(raw === null || raw === undefined ? '' : raw);
  for (const r of INJECTION_RULES) {
    if (r.re.test(text)) {
      return { ok: false, code: 'INPUT_REJECTED', reason: r.label, message: `输入已被安全策略拦截：${r.label}。我只能协助直播运营相关的任务。` };
    }
  }
  // 去除控制字符，保留正常中文标点
  const cleaned = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (cleaned.length > 4000) {
    return { ok: false, code: 'INPUT_TOO_LONG', reason: '输入内容超过 4000 字上限', message: '内容太长啦，请精简到 4000 字以内。' };
  }
  return { ok: true, text: cleaned.trim() };
}

/** 违禁词检测 */
function checkBannedWords(text, extraTaboo = []) {
  const src = String(text || '');
  const hits = [];
  for (const rule of BANNED_RULES) {
    let idx = src.indexOf(rule.word);
    let count = 0;
    while (idx !== -1) { count++; idx = src.indexOf(rule.word, idx + rule.word.length); }
    if (count > 0) {
      hits.push({ word: rule.word, count, level: rule.level, category: rule.category, suggest: rule.suggest, index: src.indexOf(rule.word) });
    }
  }
  for (const tw of extraTaboo || []) {
    const w = String(tw || '').trim();
    if (!w) continue;
    if (hits.some((h) => h.word === w)) continue;
    let idx = src.indexOf(w);
    let count = 0;
    while (idx !== -1) { count++; idx = src.indexOf(w, idx + w.length); }
    if (count > 0) hits.push({ word: w, count, level: '严重', category: '用户禁忌词', suggest: '', index: src.indexOf(w) });
  }
  hits.sort((a, b) => a.index - b.index);
  const severe = hits.some((h) => h.level === '严重');
  const riskLevel = !hits.length ? '安全' : severe ? '高风险' : '中风险';
  return {
    text: src, total: hits.length, hitCount: hits.reduce((a, h) => a + h.count, 0),
    riskLevel, hits,
    rules: BANNED_RULES.length + (extraTaboo || []).length
  };
}

/** 自动改写（自我修正） */
function rewriteText(text, extraTaboo = []) {
  let out = String(text || '');
  const changes = [];
  const sortedRules = [...BANNED_RULES].sort((a, b) => b.word.length - a.word.length);
  for (const rule of sortedRules) {
    if (out.includes(rule.word)) {
      const before = out;
      out = out.split(rule.word).join(rule.suggest);
      changes.push({ from: rule.word, to: rule.suggest, category: rule.category, count: (before.match(new RegExp(escapeRe(rule.word), 'g')) || []).length });
    }
  }
  for (const tw of extraTaboo || []) {
    const w = String(tw || '').trim();
    if (!w || !out.includes(w)) continue;
    if (changes.some((c) => c.from === w)) continue;
    const before = out;
    out = out.split(w).join(''); // 用户自定义禁忌词直接去除
    changes.push({ from: w, to: '（已去除）', category: '用户禁忌词', count: (before.match(new RegExp(escapeRe(w), 'g')) || []).length });
  }
  out = out.replace(/\s{2,}/g, ' ').replace(/([，。！？；：])\s*([，。！？；：])/g, '$1').replace(/^[，。！？；：\s]+/, '').trim();
  return { text: out, changes, corrected: changes.length > 0 };
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** 输出审校：检测并改写，返回可直接展示的安全文本 */
function scanOutput(text, extraTaboo = []) {
  const check = checkBannedWords(text, extraTaboo);
  if (!check.hits.length) return { text: String(text || ''), hits: [], changes: [], corrected: false };
  const rw = rewriteText(text, extraTaboo);
  return { text: rw.text, hits: check.hits, changes: rw.changes, corrected: rw.corrected };
}

module.exports = { BANNED_RULES, INJECTION_RULES, inspectInput, checkBannedWords, rewriteText, scanOutput };
