/* 基础工具与 UI 组件 */
(function () {
  'use strict';
  const LP = window.LP = window.LP || {};
  LP.state = { meta: null, csrf: '', agentName: '小微', currentModule: null, currentPage: null };

  /* ---------------- 图标 ---------------- */
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
    sparkles: '<path d="M12 3l1.9 4.8L18.7 9.7l-4.8 1.9L12 16.4l-1.9-4.8L5.3 9.7l4.8-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/><path d="M5 2l.7 1.7L7.5 4.4 5.8 5.1 5 6.8 4.2 5.1 2.5 4.4l1.7-.7z"/>',
    script: '<path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    layers: '<path d="M12 3 3 8l9 5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17.5 9 5 9-5"/>',
    message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H5l-2 2V11.5A8.5 8.5 0 0 1 11.5 3h1A8.5 8.5 0 0 1 21 11.5z"/><path d="M8 10h8M8 14h5"/>',
    gem: '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M9 3l3 18M15 3l-3 18"/>',
    megaphone: '<path d="M3 10v4a1 1 0 0 0 1 1h2l4 4V5L6 9H4a1 1 0 0 0-1 1z"/><path d="M14 8.5a5 5 0 0 1 0 7M17 5.5a9 9 0 0 1 0 13"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
    checklist: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    teleprompter: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 8h10M7 12h6"/><path d="M8 20h8M12 16v4"/>',
    activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    chat: '<path d="M8 15H5l-2 2V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v2"/><path d="M9 10h9a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-2l-3 2v-2h-1a3 3 0 0 1-3-3z"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    report: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 17v-3M13 17v-5M16 17v-2"/>',
    rewind: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 4v4h4M12 8v4l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.5a3.5 3.5 0 0 1 0 7M17.5 14.5a6.5 6.5 0 0 1 4 5.5"/>',
    library: '<path d="M4 5a2 2 0 0 1 2-2h2v18H6a2 2 0 0 1-2-2z"/><path d="M10 3h4v18h-4z"/><path d="m16 4 3 1-3 15-3-1z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    pulse: '<path d="M20.8 6.6a5 5 0 0 0-8.8-1.6A5 5 0 0 0 3.2 6.6C2 9.4 4 12.6 12 19c8-6.4 10-9.6 8.8-12.4z"/><path d="M3 12h4l1.5-3 3 6 1.5-3h4"/>',
    crown: '<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>',
    video: '<rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="m15.5 10 6-3.5v11l-6-3.5z"/>',
    brain: '<path d="M9.5 3a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3.5 3.5 0 0 0 2.5 5A3 3 0 0 0 12 19V5a2 2 0 0 0-2.5-2z"/><path d="M14.5 3a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3.5 3.5 0 0 1-2.5 5A3 3 0 0 1 12 19"/>',
    plug: '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 7 2.5 8 2.5 8h-17S6 16 6 9z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"/>',
    check: '<path d="m4 12.5 5 5L20 6.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
    edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
    send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    chevronRight: '<path d="m9 5 7 7-7 7"/>',
    chevronDown: '<path d="m5 9 7 7 7-7"/>',
    arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    arrowDown: '<path d="M12 5v14M5 12l7 7 7-7"/>',
    arrowRight: '<path d="M4 12h16M13 5l7 7-7 7"/>',
    zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    alert: '<path d="M12 3 2 21h20z"/><path d="M12 9v5M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    play: '<path d="m7 4 13 8-13 8z"/>',
    pause: '<path d="M8 4v16M16 4v16"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
    wand: '<path d="m4 20 11-11"/><path d="M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/><path d="m18 13 .6 1.4 1.4.6-1.4.6L18 17l-.6-1.4L16 15l1.4-.6z"/>',
    trendUp: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    trendDown: '<path d="m3 7 6 6 4-4 8 8"/><path d="M15 17h6v-6"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
    maximize: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
    grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>',
    thumbsUp: '<path d="M7 10v11H4V10zM7 10l4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17 20H7"/>',
    wave: '<path d="M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/><path d="M2 17c2-3 4-3 6 0s4 3 6 0 4-3 6 0"/>',
    dot: '<circle cx="12" cy="12" r="3" fill="currentColor"/>',
    external2: '<path d="M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/><path d="M14 3h7v7M21 3 11 13"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.8 2.8 0 0 1 5.5.9c0 1.9-2.7 2.3-2.7 4"/><path d="M12 17.4v.2"/>'
  };
  LP.icon = function (name, size, cls) {
    return `<svg class="ico${cls ? ' ' + cls : ''}" width="${size || 18}" height="${size || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.dot}</svg>`;
  };

  /* ---------------- 基础函数 ---------------- */
  const esc = LP.esc = function (s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  const fmtNum = LP.fmtNum = function (n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('zh-CN');
  };
  LP.fmtMoney = function (n) { return '¥' + fmtNum(n); };
  LP.fmtCompact = function (n) {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 100000000) return (v / 100000000).toFixed(2).replace(/\.?0+$/, '') + '亿';
    if (Math.abs(v) >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return fmtNum(v);
  };
  LP.fmtTime = function (iso, withTime) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const p = (x) => String(x).padStart(2, '0');
    const base = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    return withTime ? `${base} ${p(d.getHours())}:${p(d.getMinutes())}` : base;
  };
  LP.timeAgo = function (iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime();
    const diff = Date.now() - t;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + ' 天前';
    return LP.fmtTime(iso);
  };
  LP.fmtSec = function (sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return `${h > 0 ? h + ':' : ''}${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };
  LP.escAttr = esc;

  /** 轻量 Markdown：仅支持 **加粗**、- 列表、段落换行 */
  LP.mdLite = function (text) {
    const lines = String(text || '').split('\n');
    let html = '';
    let listOpen = false;
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (/^\s*[-•]\s+/.test(line)) {
        if (!listOpen) { html += '<div class="md-list">'; listOpen = true; }
        html += `<div class="md-li">• ${inline(line.replace(/^\s*[-•]\s+/, ''))}</div>`;
      } else {
        if (listOpen) { html += '</div>'; listOpen = false; }
        if (!line.trim()) { html += '<div style="height:7px"></div>'; continue; }
        html += `<div>${inline(line)}</div>`;
      }
    }
    if (listOpen) html += '</div>';
    return html;
  };
  LP.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  LP.debounce = function (fn, ms) {
    let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); };
  };
  LP.uid = (p) => (p || 'id') + '_' + Math.random().toString(36).slice(2, 9);

  /* ---------------- 数字滚动 ---------------- */
  LP.countUp = function (el, to, opts) {
    const o = opts || {};
    const duration = o.duration || 900;
    const format = o.format || ((v) => fmtNum(Math.round(v)));
    const from = 0;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = format(to); return; }
    const t0 = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      el.textContent = format(from + (to - from) * ease(p));
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  };

  /* ---------------- Toast ---------------- */
  const TOAST_ICONS = { success: 'check', error: 'alert', info: 'info', warn: 'alert' };
  LP.toast = function (msg, type, title, ms) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    type = type || 'success';
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    const dur = ms || (type === 'error' ? 4600 : 3200);
    el.innerHTML = `<div class="toast-ico">${LP.icon(TOAST_ICONS[type] || 'info', 15)}</div>
      <div class="toast-body">${title ? `<div class="toast-title">${esc(title)}</div>` : ''}<div class="toast-msg">${esc(msg)}</div></div>
      <div class="toast-bar" style="animation-duration:${dur}ms"></div>`;
    root.appendChild(el);
    const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
    const timer = setTimeout(remove, dur);
    el.addEventListener('click', () => { clearTimeout(timer); remove(); });
  };

  /* ---------------- Modal ---------------- */
  LP.modal = function (opts) {
    const root = document.getElementById('modal-root');
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const sizeCls = opts.size === 'wide' ? ' wide' : opts.size === 'xwide' ? ' xwide' : opts.size === 'narrow' ? ' narrow' : '';
    backdrop.innerHTML = `<div class="modal${sizeCls}" role="dialog" aria-modal="true">
      <div class="modal-head"><div class="modal-title">${opts.title || ''}</div><button class="icon-btn" data-close title="关闭">${LP.icon('x', 18)}</button></div>
      <div class="modal-body"></div>
      ${opts.actions && opts.actions.length ? '<div class="modal-foot"></div>' : ''}
    </div>`;
    const panel = backdrop.querySelector('.modal');
    const body = backdrop.querySelector('.modal-body');
    if (opts.html) body.innerHTML = opts.html;
    if (opts.bodyEl) body.appendChild(opts.bodyEl);
    let closed = false;
    function close(result) {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey);
      backdrop.style.animation = 'fadeIn 0.2s reverse';
      panel.style.animation = 'modalIn 0.2s reverse';
      setTimeout(() => backdrop.remove(), 180);
      if (opts.onClose) opts.onClose(result);
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(false); } }
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop && opts.dismissable !== false) close(false); });
    backdrop.querySelector('[data-close]').addEventListener('click', () => close(false));
    document.addEventListener('keydown', onKey);
    if (opts.actions && opts.actions.length) {
      const foot = backdrop.querySelector('.modal-foot');
      opts.actions.forEach((a) => {
        const b = document.createElement('button');
        b.className = 'btn ' + (a.variant === 'primary' ? 'btn-primary' : a.variant === 'danger' ? 'btn-danger' : 'btn-ghost') + (a.id ? ' ' + a.id : '');
        b.innerHTML = (a.icon ? LP.icon(a.icon, 15) : '') + esc(a.label);
        b.addEventListener('click', async () => {
          if (a.onClick) {
            try {
              const r = await a.onClick(close, b);
              if (r === false) return;
            } catch (err) { LP.toast(err.message || '操作失败', 'error'); return; }
          }
          // 默认点击后关闭弹窗；需要保持打开的按钮需显式 close:false 并在回调中自行控制
          if (a.close !== false) close(true);
        });
        if (a.primary) b.dataset.primary = '1';
        foot.appendChild(b);
      });
    }
    root.appendChild(backdrop);
    const focusEl = backdrop.querySelector('[data-primary]') || backdrop.querySelector('input, textarea, select') || backdrop.querySelector('.modal-foot .btn');
    if (focusEl) setTimeout(() => focusEl.focus(), 60);
    return { close, el: backdrop, body, panel };
  };

  /* ---------------- 高风险确认（API 409 时自动触发） ---------------- */
  LP.confirmRisk = function (detail) {
    return new Promise((resolve) => {
      const d = detail || {};
      const meta = LP.state.meta || {};
      const mod = (meta.modules || []).find((m) => m.id === d.module);
      const high = d.risk === '高';
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `<div class="modal narrow" role="alertdialog" aria-modal="true" style="width:min(500px,100%)">
        <div class="risk-modal-head">
          <div class="risk-orb${high ? ' high' : ''}">${LP.icon('alert', 24)}</div>
          <div class="grow">
            <div class="risk-title">${esc(d.title || '高风险操作确认')} <span class="risk-badge risk-${esc(d.risk || '高')}">${esc(d.risk || '高')}风险</span></div>
            <div class="risk-meta"><span>模块 ${esc(d.module || '')}${mod ? ' · ' + esc(mod.name) : ''}</span><span>·</span><span class="mono">${esc(d.action || '')}</span></div>
          </div>
        </div>
        <div class="risk-summary">${esc(d.summary || '该操作会修改数据或向外部发送内容，请确认后再继续。')}</div>
        <div class="risk-note">${LP.icon('shield', 14)}<span>仅智能体具备跨模块调用权限；本次确认将签发一次性令牌并写入调用记录，90 秒内有效。</span></div>
        <div class="modal-foot" style="margin-top:16px;border-top:none;background:transparent;padding-top:10px">
          <button class="btn btn-ghost" data-act="cancel">取消</button>
          <button class="btn btn-primary" data-act="ok">${LP.icon('check', 15)}确认执行</button>
        </div>
      </div>`;
      let done = false;
      const finish = (val) => {
        if (done) return; done = true;
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(val);
      };
      function onKey(e) { if (e.key === 'Escape') finish(false); }
      backdrop.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
      backdrop.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true));
      backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) finish(false); });
      document.addEventListener('keydown', onKey);
      document.getElementById('modal-root').appendChild(backdrop);
      setTimeout(() => backdrop.querySelector('[data-act="ok"]').focus(), 80);
    });
  };

  /* ---------------- 复制 / 下载 ---------------- */
  LP.copyText = async function (text, btn) {
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }
      LP.toast('已复制到剪贴板', 'success');
      if (btn) {
        const old = btn.innerHTML;
        btn.classList.add('copy-ok');
        btn.innerHTML = LP.icon('check', 14) + '已复制';
        setTimeout(() => { btn.classList.remove('copy-ok'); btn.innerHTML = old; }, 1600);
      }
      return true;
    } catch (e) { LP.toast('复制失败，请手动选择文本复制', 'error'); return false; }
  };
  LP.download = function (filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  /* ---------------- 小组件 HTML ---------------- */
  LP.ringSVG = function (percent, size, color1, color2, stroke) {
    const s = size || 96; const r = (s - 12) / 2; const c = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(100, Number(percent) || 0));
    const id = 'rg' + Math.random().toString(36).slice(2, 7);
    return `<svg viewBox="0 0 ${s} ${s}" width="${s}" height="${s}">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color1 || '#6366f1'}"/><stop offset="1" stop-color="${color2 || '#22d3ee'}"/></linearGradient></defs>
      <circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="rgba(146,160,255,0.13)" stroke-width="${stroke || 7}"/>
      <circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="url(#${id})" stroke-width="${stroke || 7}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}" style="transition:stroke-dashoffset 1s cubic-bezier(0.22,1,0.36,1)"/>
    </svg>`;
  };
  LP.emptyHTML = function (opts) {
    return `<div class="empty"><div class="empty-orb">${LP.icon(opts.icon || 'sparkles', 28)}</div>
      <div class="empty-title">${esc(opts.title || '暂无数据')}</div>
      <div class="empty-desc">${esc(opts.desc || '')}</div>
      ${opts.action ? `<button class="btn btn-primary btn-sm" data-empty-action="1" style="margin-top:6px">${LP.icon(opts.actionIcon || 'sparkles', 15)}${esc(opts.action)}</button>` : ''}</div>`;
  };
  LP.skeletonHTML = function (cards) {
    let html = '<div class="grid g3">';
    for (let i = 0; i < (cards || 3); i++) html += '<div class="skeleton sk-card"></div>';
    return html + '</div>';
  };
  LP.riskBadge = function (risk) { return `<span class="risk-badge risk-${esc(risk || '低')}">${esc(risk || '低')}风险</span>`; };
  LP.pill = function (text, kind, icon) { return `<span class="pill pill-${kind || 'brand'}">${icon ? LP.icon(icon, 11) : ''}${esc(text)}</span>`; };
  LP.deltaHTML = function (v, suffix, inverse) {
    if (v === null || v === undefined || isNaN(v)) return '<span class="delta flat">—</span>';
    const up = Number(v) > 0; const flat = Number(v) === 0;
    const cls = flat ? 'flat' : ((up !== Boolean(inverse)) ? 'up' : 'down');
    return `<span class="delta ${cls}">${flat ? '' : (up ? '▲' : '▼')} ${Math.abs(Number(v)).toFixed(1)}${suffix === undefined ? '%' : suffix}</span>`;
  };
  LP.moduleName = function (id) {
    const m = ((LP.state.meta || {}).modules || []).find((x) => x.id === id);
    return m ? m.name : '';
  };

  /* ---------------- 全局动效：波纹 / 聚光 / 侧栏 ---------------- */
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.btn');
    if (btn && !btn.disabled) {
      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.1;
      const span = document.createElement('span');
      span.className = 'ripple';
      span.style.width = span.style.height = size + 'px';
      span.style.left = (e.clientX - rect.left - size / 2) + 'px';
      span.style.top = (e.clientY - rect.top - size / 2) + 'px';
      btn.appendChild(span);
      setTimeout(() => span.remove(), 650);
    }
  });
  let spotRaf = null; let spotTarget = null; let spotEvent = null;
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest && e.target.closest('.spot');
    if (!t) return;
    spotTarget = t; spotEvent = e;
    if (spotRaf) return;
    spotRaf = requestAnimationFrame(() => {
      spotRaf = null;
      if (!spotTarget || !spotEvent) return;
      const r = spotTarget.getBoundingClientRect();
      spotTarget.style.setProperty('--mx', (spotEvent.clientX - r.left) + 'px');
      spotTarget.style.setProperty('--my', (spotEvent.clientY - r.top) + 'px');
    });
  }, { passive: true });

  LP.onEscape = function (fn) {
    const h = (e) => { if (e.key === 'Escape') fn(e); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  };
})();
