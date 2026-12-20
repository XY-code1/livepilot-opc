/* 页面级通用 UI 构件 */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;

  LP.ui = {
    pageHead(opts) {
      return `<div class="page-head">
        <div class="page-head-main">
          <div class="page-head-title"><span class="ph-icon">${icon(opts.icon || 'sparkles', 20)}</span><span>${esc(opts.title)}</span></div>
          ${opts.desc ? `<div class="page-head-desc">${esc(opts.desc)}</div>` : ''}
        </div>
        ${opts.actions ? `<div class="page-head-actions">${opts.actions}</div>` : ''}
      </div>`;
    },
    cardHead(title, opts) {
      const o = opts || {};
      return `<div class="card-head"><div class="card-title">${o.icon ? `<span class="ct-ico">${icon(o.icon, 16)}</span>` : ''}<span>${esc(title)}</span>${o.sub ? `<span class="card-sub" style="font-weight:400;margin-left:4px">${esc(o.sub)}</span>` : ''}</div>${o.actions ? `<div class="card-actions">${o.actions}</div>` : ''}</div>`;
    },
    statCard(o) {
      const money = Boolean(o.money);
      const fmtAttr = money ? ' data-money="1"' : '';
      const val = o.value === null || o.value === undefined ? 0 : o.value;
      return `<div class="glass card stat-card spot card-hover">
        <div class="stat-top"><span class="stat-label">${esc(o.label)}</span><span class="stat-ico">${icon(o.icon || 'activity', 16)}</span></div>
        <div class="stat-value"><span data-count="${Number(val) || 0}" data-decimals="${o.decimals || 0}"${fmtAttr}>0</span>${o.unit ? `<span class="unit">${esc(o.unit)}</span>` : ''}</div>
        <div class="stat-foot">${o.delta !== undefined && o.delta !== null ? LP.deltaHTML(o.delta, o.deltaSuffix) : ''}${o.foot ? `<span>${esc(o.foot)}</span>` : ''}</div>
      </div>`;
    },
    bindCounters(root) {
      if (!root) return;
      root.querySelectorAll('[data-count]').forEach((el) => {
        if (el.__counted) return; el.__counted = true;
        const to = Number(el.dataset.count) || 0;
        const dec = Number(el.dataset.decimals) || 0;
        const money = el.dataset.money === '1';
        LP.countUp(el, to, {
          format: (v) => money ? '¥' + LP.fmtNum(Math.round(v)) : (dec ? v.toFixed(dec) : LP.fmtNum(Math.round(v)))
        });
      });
    },
    /** 选择控件 options -> html */
    options(list, selected, placeholder) {
      let html = placeholder !== undefined ? `<option value="">${esc(placeholder)}</option>` : '';
      list.forEach((o) => {
        const value = typeof o === 'object' ? o.value : o;
        const label = typeof o === 'object' ? o.label : o;
        html += `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`;
      });
      return html;
    },
    sessionOptions(sessions, selected, onlyEnded) {
      return LP.ui.options(sessions.filter((s) => !onlyEnded || s.status === 'ended').map((s) => ({ value: s.id, label: `${s.title} · ${s.date}${s.status === 'planned' ? '（未开播）' : ''}` })), selected);
    },
    spinner(text) { return `<div class="loading-row"><span class="spinner"></span><span>${esc(text || '加载中…')}</span></div>`; },
    skeleton(count) { return `<div class="grid g3">${Array.from({ length: count || 3 }).map(() => '<div class="skeleton sk-card"></div>').join('')}</div>`; }
  };
})();
