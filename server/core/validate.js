'use strict';
const { ApiError, cleanText } = require('./util');

function str(v, name, opts = {}) {
  const { required = false, max = 2000, min = 0, fallback = '' } = opts;
  if (v === undefined || v === null || v === '') {
    if (required) throw new ApiError('VALIDATION_ERROR', `缺少必填参数：${name}`, 400);
    return fallback;
  }
  if (typeof v !== 'string' && typeof v !== 'number') throw new ApiError('VALIDATION_ERROR', `参数 ${name} 必须是文本`, 400);
  const s = cleanText(v, max + 1);
  if (s.length > max) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 超过长度上限（${max} 字）`, 400);
  if (required && s.length < Math.max(1, min)) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 不能为空`, 400);
  return s;
}

function num(v, name, opts = {}) {
  const { required = false, min = -Infinity, max = Infinity, int = false, fallback = undefined } = opts;
  if (v === undefined || v === null || v === '') {
    if (required) throw new ApiError('VALIDATION_ERROR', `缺少必填参数：${name}`, 400);
    return fallback;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 必须是数字`, 400);
  if (n < min || n > max) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 超出允许范围（${min}–${max}）`, 400);
  return int ? Math.round(n) : n;
}

function arr(v, name, opts = {}) {
  const { required = false, max = 200, fallback = [] } = opts;
  if (v === undefined || v === null) {
    if (required) throw new ApiError('VALIDATION_ERROR', `缺少必填参数：${name}`, 400);
    return fallback;
  }
  if (!Array.isArray(v)) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 必须是数组`, 400);
  if (v.length > max) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 数量超过上限（${max}）`, 400);
  return v;
}

function oneOf(v, name, list, opts = {}) {
  const { required = false, fallback = undefined } = opts;
  if (v === undefined || v === null || v === '') {
    if (required) throw new ApiError('VALIDATION_ERROR', `缺少必填参数：${name}`, 400);
    return fallback;
  }
  if (!list.includes(v)) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 取值不合法，可选：${list.join(' / ')}`, 400);
  return v;
}

function bool(v, fallback = false) { return v === undefined || v === null ? fallback : Boolean(v); }

function timeHM(v, name, opts = {}) {
  const { required = false, fallback = '' } = opts;
  if (!v) {
    if (required) throw new ApiError('VALIDATION_ERROR', `缺少必填参数：${name}`, 400);
    return fallback;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) throw new ApiError('VALIDATION_ERROR', `参数 ${name} 需为 HH:mm 格式`, 400);
  return String(v);
}

function pickFields(obj, allowed) {
  const out = {};
  for (const k of allowed) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

module.exports = { str, num, arr, oneOf, bool, timeHM, pickFields };
