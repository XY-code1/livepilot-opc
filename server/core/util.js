'use strict';
const crypto = require('crypto');

function uid(prefix = 'id') {
  return prefix + '_' + crypto.randomBytes(6).toString('hex');
}

function now() { return new Date().toISOString(); }

function pad(n) { return String(n).padStart(2, '0'); }

function formatDateTime(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 确定性伪随机数（同一 seed 生成同一序列） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
function round(n, digits = 2) { const p = Math.pow(10, digits); return Math.round(n * p) / p; }
function sum(arr, fn = (x) => x) { return arr.reduce((a, b) => a + fn(b), 0); }
function pick(arr, rand) { return arr[Math.floor(rand() * arr.length) % arr.length]; }

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

class ApiError extends Error {
  constructor(code, message, status = 400, detail = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

/** 基础文本清洗：去控制字符、首尾空白、长度截断 */
function cleanText(v, max = 2000) {
  if (v === null || v === undefined) return '';
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function truncate(s, n = 80) {
  if (!s) return '';
  const str = String(s).replace(/\s+/g, ' ');
  return str.length > n ? str.slice(0, n) + '…' : str;
}

module.exports = {
  uid, now, pad, formatDateTime, formatDate, mulberry32, hashSeed,
  clamp, round, sum, pick, clone, ApiError, cleanText, truncate
};
