/* API 客户端：会话握手、CSRF、高风险二次确认、NDJSON 流读取 */
(function () {
  'use strict';
  const LP = window.LP;

  function headers(extra) {
    const h = { 'Content-Type': 'application/json' };
    if (LP.state.csrf) h['X-CSRF-Token'] = LP.state.csrf;
    return Object.assign(h, extra || {});
  }

  async function parseError(res) {
    let json = null;
    try { json = await res.json(); } catch { /* ignore */ }
    const info = (json && json.error) || {};
    const err = new Error(info.message || `请求失败（HTTP ${res.status}）`);
    err.code = info.code || 'HTTP_' + res.status;
    err.status = res.status;
    err.detail = info.detail || null;
    return err;
  }

  async function request(method, path, body, extra) {
    let res;
    try { res = await fetch(path, { method, headers: headers(extra), body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch (e) { const err = new Error('无法连接到本地服务，请确认服务正在运行'); err.code = 'NETWORK'; throw err; }
    let json = null;
    try { json = await res.json(); } catch { /* ignore */ }
    if (!res.ok || !json || json.ok === false) {
      const info = (json && json.error) || {};
      const err = new Error(info.message || `请求失败（HTTP ${res.status}）`);
      err.code = info.code || 'HTTP_' + res.status;
      err.status = res.status;
      err.detail = info.detail || null;
      throw err;
    }
    return json.data;
  }

  const api = {
    async initSession() {
      const res = await fetch('/api/session');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok) throw new Error('初始化会话失败，请刷新页面');
      LP.state.csrf = json.data.csrf;
      LP.state.agentName = json.data.agentName || '小微';
      return json.data;
    },
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body || {}),

    /** 调用业务模块接口；遇到高风险操作自动弹出二次确认并申请一次性令牌 */
    async call(moduleId, action, params) {
      const doCall = (token) => request('POST', `/api/modules/${moduleId}/${action}`, { params: params || {} },
        token ? { 'X-Module': moduleId, 'X-Confirm-Token': token } : { 'X-Module': moduleId });
      try {
        return await doCall(null);
      } catch (e) {
        if (e.code === 'CONFIRM_REQUIRED') {
          const ok = await LP.confirmRisk(Object.assign({ module: moduleId, action }, e.detail || {}));
          if (!ok) { const err = new Error('已取消操作'); err.cancelled = true; throw err; }
          const c = await request('POST', '/api/security/confirm', { module: moduleId, action });
          return doCall(c.token);
        }
        throw e;
      }
    },

    /** 读取 NDJSON 事件流 */
    async stream(path, body, onEvent, signal) {
      let res;
      try { res = await fetch(path, { method: 'POST', headers: headers(), body: JSON.stringify(body || {}), signal }); }
      catch (e) {
        if (e && e.name === 'AbortError') return;
        const err = new Error('无法连接到本地服务，请确认服务正在运行'); err.code = 'NETWORK'; throw err;
      }
      if (!res.ok) throw await parseError(res);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (!line) continue;
            try { onEvent(JSON.parse(line)); } catch (e) { /* 忽略无法解析的行 */ }
          }
        }
        if (buf.trim()) { try { onEvent(JSON.parse(buf.trim())); } catch (e) { /* ignore */ } }
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        throw e;
      }
    },

    stop: (runId) => request('POST', '/api/agent/stop', { runId }),
    listRuns: () => api.get('/api/agent/runs?limit=30'),
    getRun: (id) => api.get('/api/agent/runs/' + id),
    audit: (q) => api.get('/api/audit?limit=60' + (q || ''))
  };

  LP.api = api;
})();
