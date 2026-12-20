'use strict';
/** 测试用 HTTP 客户端：维护 Cookie 会话 + CSRF Token，支持 NDJSON 流读取 */
const BASE = process.env.LIVEPILOT_URL || 'http://127.0.0.1:8686';

class Client {
  constructor(base = BASE) {
    this.base = base;
    this.cookie = '';
    this.csrf = '';
  }

  async init() {
    const res = await fetch(this.base + '/api/session');
    const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
    this.cookie = setCookie.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
    const json = await res.json();
    if (!json.ok) throw new Error('session failed: ' + JSON.stringify(json));
    this.csrf = json.data.csrf;
    return json.data;
  }

  headers(extra = {}) {
    return { Cookie: this.cookie, 'X-CSRF-Token': this.csrf, 'Content-Type': 'application/json', ...extra };
  }

  async get(path) {
    const res = await fetch(this.base + path, { headers: this.headers() });
    const json = await res.json().catch(() => null);
    return { status: res.status, json, headers: res.headers };
  }

  async post(path, body = {}, extraHeaders = {}) {
    const res = await fetch(this.base + path, { method: 'POST', headers: this.headers(extraHeaders), body: JSON.stringify(body) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* ndjson or text */ }
    return { status: res.status, json, text, headers: res.headers };
  }

  /** 调用业务模块接口 */
  async mod(moduleId, action, params = {}, opts = {}) {
    const headers = { 'X-Module': opts.moduleHeader !== undefined ? opts.moduleHeader : moduleId };
    if (opts.confirmToken) headers['X-Confirm-Token'] = opts.confirmToken;
    return this.post(`/api/modules/${moduleId}/${action}`, { params }, headers);
  }

  /** 调用高风险接口：先申请确认令牌再重试（模拟 UI 二次确认） */
  async modConfirmed(moduleId, action, params = {}) {
    const first = await this.mod(moduleId, action, params);
    if (first.status === 409 && first.json && first.json.error && first.json.error.code === 'CONFIRM_REQUIRED') {
      const c = await this.post('/api/security/confirm', { module: moduleId, action });
      if (!c.json || !c.json.ok) throw new Error('confirm issue failed: ' + JSON.stringify(c.json));
      return this.mod(moduleId, action, params, { confirmToken: c.json.data.token });
    }
    return first;
  }

  async getConfirmToken(moduleId, action) {
    const c = await this.post('/api/security/confirm', { module: moduleId, action });
    return c.json && c.json.ok ? c.json.data.token : null;
  }

  /** 发送智能体消息，收集到流结束 */
  async agentStream(path, body, onEvent) {
    const res = await fetch(this.base + path, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      return { status: res.status, json, events: [] };
    }
    const events = [];
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const ev = JSON.parse(line);
          events.push(ev);
          if (onEvent) onEvent(ev);
        } catch { /* ignore partial */ }
      }
    }
    return { status: res.status, events };
  }

  /** 运行智能体任务，自动处理反问/确认（按策略），返回完整事件序列 */
  async runAgent(text, policy = {}) {
    const events = [];
    const collect = (ev) => events.push(ev);
    let r = await this.agentStream('/api/agent/message', { text }, collect);
    if (r.status !== 200) return { events, final: r, status: r.status, json: r.json };
    let guardLoop = 0;
    while (guardLoop++ < 20) {
      const last = events[events.length - 1];
      if (last && last.type === 'question') {
        const answers = {};
        for (const q of last.questions) {
          if (policy.answer) { const a = policy.answer(q); if (a !== undefined) answers[q.id] = a; }
          else if (policy.useDefault) answers[q.id] = q.defaultValue;
          else answers[q.id] = q.defaultValue;
        }
        const r2 = await this.agentStream('/api/agent/answer', { runId: last.runId, answers: policy.useDefault ? { useDefault: true } : answers }, collect);
        if (r2.status !== 200) return { events, status: r2.status, json: r2.json };
      } else if (last && last.type === 'confirm') {
        const approved = policy.confirm ? policy.confirm(last) : true;
        const r2 = await this.agentStream('/api/agent/confirm', { runId: last.runId, confirmId: last.confirmId, approved }, collect);
        if (r2.status !== 200) return { events, status: r2.status, json: r2.json };
      } else break;
    }
    const done = [...events].reverse().find((e) => e.type === 'done');
    return { events, status: 200, done, runId: events[0] && events[0].runId, finalEvent: events[events.length - 1] };
  }
}

module.exports = { Client, BASE };
