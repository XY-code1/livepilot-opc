/* 模块 08–12：直播中辅助 */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;
  const PAGES = LP.pages = LP.pages || {};

  function parseClock(str) {
    const s = String(str || '').trim();
    if (!s) return NaN;
    if (/^\d+$/.test(s)) return Number(s);
    const parts = s.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return NaN;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return NaN;
  }

  /* ================================================================
     08 提词器
     ================================================================ */
  PAGES['08'] = {
    title: '提词器',
    async render(root, ctx) {
      const SEGMENTS = (LP.state.meta || {}).segments || ['开场', '留人', '讲解', '逼单', '答疑', '过渡', '收尾'];
      const [, reviewId, reviewVersion] = ctx.travel;
      const locked = ctx.travel[0] === 'travel';
      const travelPath = locked ? '/api/travel-review/prompter?' + new URLSearchParams({ id: reviewId, version: reviewVersion }) : '';
      const state = { data: null, productId: '', segFilter: '', idx: 0, fontSize: 40, suggestion: null, customLine: null, pace: null, fullscreen: false, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'teleprompter', title: '提词器',
        desc: locked ? '仅浏览本场已确认的旅游话术版本，可调节字号和逐句浏览。' : '直播中实时话术提词：按商品切换话术、获取下一句建议、调节字号，支持全屏提词与节奏提醒。',
        actions: locked ? '<a class="btn btn-ghost btn-sm" href="#/m/07/travel">返回旅游话术核验</a>' : `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微建议下一句</button>`
      }) + `<div id="m08">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m08');
      root.querySelector('[data-go-agent]')?.addEventListener('click', () => LP.goAgent('生成一套逼单话术'));
      try {
        const [data, pace] = await Promise.all([locked ? ctx.get(travelPath) : ctx.call('get_talk_track', {}), locked ? {} : ctx.call('get_pace_reminder', {})]);
        state.data = data; state.productId = data.product.id; state.pace = pace.paceReminder || { enabled: false, intervalMin: 10, message: '' };
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (ctx.isDead()) return;
      renderBody();
      if (locked) {
        let checking = false;
        const recheck = async () => {
          if (checking || ctx.isDead()) return;
          checking = true;
          try { await ctx.get(travelPath); }
          catch (error) {
            if (ctx.isDead()) return;
            box.innerHTML = `<div class="banner banner-danger" role="alert">${esc(error.message)}</div>`;
            clearInterval(timer);
          }
          finally { checking = false; }
        };
        const timer = setInterval(recheck, 3000);
        window.addEventListener('focus', recheck);
        ctx.onCleanup(() => { clearInterval(timer); window.removeEventListener('focus', recheck); });
      }

      function current() {
        if (state.customLine) return state.customLine;
        const items = state.data.items; return items[Math.min(state.idx, items.length - 1)] || null;
      }
      function currentIndex() {
        const items = state.data.items; const line = current();
        if (!line) return -1;
        return items.findIndex((x) => x.id && x.id === line.id);
      }

      function renderBody() {
        const d = state.data; const line = current();
        const items = d.items;
        const segs = d.segments || [];
        const pace = state.pace || {};
        const filtered = state.segFilter ? items.filter((x) => x.segment === state.segFilter) : items;
        const html = `<div class="two-col">
          <div class="glass card spot" style="padding:14px">
            ${LP.ui.cardHead('实时提词', { icon: 'teleprompter', actions: `<span class="pill pill-cyan">${line ? esc(line.segment) : '暂无话术'}</span><span class="tiny mono faint">${items.length ? (Math.max(0, state.idx) + 1) + ' / ' + items.length : '0 / 0'}</span>` })}
            <div class="prompter-stage${state.fullscreen ? ' fullscreen' : ''}" id="pr-stage">
              <div class="prompter-top">
                <select class="select" id="pr-product"${locked ? ' disabled' : ''} style="width:auto;min-width:180px;height:34px;padding:4px 30px 4px 10px;font-size:12.5px">${LP.ui.options(d.products.map((p) => ({ value: p.id, label: locked ? p.name + ' · v' + d.version : `${p.name} · ¥${p.price}` })), state.productId)}</select>
                <div class="chip-row">
                  <button class="chip chip-sm${state.segFilter === '' ? ' active' : ''}" data-pf="">全部</button>
                  ${segs.map((s) => `<button class="chip chip-sm${state.segFilter === s.name ? ' active' : ''}" data-pf="${esc(s.name)}">${esc(s.name)} ${s.count}</button>`).join('')}
                </div>
                <div class="row" style="margin-left:auto;gap:5px">
                  <button class="btn btn-ghost btn-xs" id="pr-font-dec" title="缩小字号">A-</button>
                  <span class="tiny mono faint" id="pr-font-val">${state.fontSize}px</span>
                  <button class="btn btn-ghost btn-xs" id="pr-font-inc" title="放大字号">A+</button>
                  <button class="btn btn-ghost btn-xs" id="pr-full">${icon('maximize', 13)}${state.fullscreen ? '退出全屏' : '全屏'}</button>
                </div>
              </div>
              <div class="prompter-body">
                ${line ? `<div class="prompter-tag"><span class="pill pill-brand">${esc(line.segment)}</span><span class="pill pill-purple">${esc(line.style)}</span>${line.productName ? `<span class="pill pill-muted">${esc(line.productName)}</span>` : ''}${state.customLine ? `<span class="pill pill-cyan">${icon('zap', 11)}建议话术</span>` : ''}<span class="pill pill-muted">${icon('eye', 11)} ${state.fontSize}px</span>${state.fullscreen ? `<button class="btn btn-ghost btn-xs" id="pr-full-2" style="margin-left:auto">${icon('x', 12)}退出全屏</button>` : ''}</div>
                  ${state.promptIdx !== undefined ? '' : ''}
                  <div class="prompter-text" style="font-size:${state.fontSize}px">${esc(line.content)}</div>
                  ${state.suggestion ? `<div class="prompter-next"><span style="color:#a5f3fc;flex:0 0 auto">${icon('sparkles', 15)}</span><div class="grow"><div class="tiny" style="color:#a5f3fc;font-weight:600">下一句建议 · ${esc(state.suggestion.line.segment)}（${esc(state.suggestion.source)}）</div><div style="margin-top:2px">${esc(state.suggestion.line.content)}</div><div class="tiny faint" style="margin-top:3px">${esc(state.suggestion.reason)}</div></div><div class="row" style="gap:5px;flex:0 0 auto"><button class="btn btn-ghost btn-xs" id="pr-sug-copy">${icon('copy', 12)}复制</button><button class="btn btn-soft btn-xs" id="pr-sug-use">设为当前</button></div></div>` : ''}` : LP.emptyHTML({ icon: 'teleprompter', title: '当前筛选下没有话术', desc: '切换商品或环节筛选，或先到「话术生成」补充话术。', action: '去生成话术', actionIcon: 'message' })}
              </div>
              <div class="prompter-foot">
                <div class="row" style="gap:6px;flex-wrap:wrap">
                  <button class="btn btn-ghost btn-sm" id="pr-prev">${icon('chevronRight', 14, 'flip-x')}上一句</button>
                  <button class="btn btn-ghost btn-sm" id="pr-next">下一句${icon('chevronRight', 14)}</button>
                  <span class="tiny faint">${state.customLine ? '当前为建议话术，切换后回到原话术' : '与右上角话术列表同步'}</span>
                </div>
                <div class="row" style="gap:6px">
                  <button class="btn btn-ghost btn-sm" id="pr-copy">${icon('copy', 14)}复制</button>
                  ${locked ? '' : `<button class="btn btn-soft btn-sm" id="pr-suggest">${icon('sparkles', 14)}获取下一句建议</button>`}
                </div>
              </div>
            </div>
          </div>
          <div class="stack">
            <div class="glass card spot prompter-side">
              ${LP.ui.cardHead('当前商品话术', { icon: 'message', sub: `${filtered.length} 条` })}
              <div style="max-height:300px;overflow-y:auto;padding-right:2px">
                ${filtered.length ? filtered.map((it, i) => `<button class="talk-pick${current() && ((it.id && current().id === it.id) || (!current().id && state.idx === items.indexOf(it))) ? ' active' : ''}" data-pick="${items.indexOf(it)}">
                  <div class="tp-head"><span class="pill pill-brand" style="height:19px;font-size:10px">${esc(it.segment)}</span><span class="pill pill-purple" style="height:19px;font-size:10px">${esc(it.style)}</span>${it.favorite ? `<span style="color:#fbbf24">${icon('star', 11)}</span>` : ''}${it.productId ? '' : '<span class="pill pill-muted" style="height:19px;font-size:10px">通用</span>'}</div>
                  <div class="tp-text">${esc(it.content)}</div>
                </button>`).join('') : '<div class="tiny faint" style="padding:10px 4px">该商品暂无匹配话术</div>'}
              </div>
            </div>
            ${locked ? '' : `<div class="glass card spot">
              ${LP.ui.cardHead('节奏提醒', { icon: 'clock', actions: `<button class="switch${pace.enabled ? ' on' : ''}" id="pc-switch" role="switch" aria-checked="${!!pace.enabled}"></button>` })}
              <div class="reminder-box">
                <div class="row" style="gap:10px;align-items:flex-end;margin-bottom:10px">
                  <div class="field" style="flex:0 0 110px"><label class="field-label">提醒间隔</label><div class="input-group"><input class="input mono" id="pc-interval" type="number" min="1" max="120" value="${esc(pace.intervalMin || 10)}" style="border-radius:10px 0 0 10px"><span class="btn btn-ghost" style="border-radius:0 10px 10px 0;cursor:default;pointer-events:none">分钟</span></div></div>
                  <div class="field grow"><label class="field-label">提醒内容</label><input class="input" id="pc-msg" maxlength="120" value="${esc(pace.message || '')}" placeholder="该上福利 / 过渡话术了"></div>
                </div>
                <button class="btn btn-soft btn-block" id="pc-save">${icon('clock', 14)}保存节奏提醒</button>
                <div class="tiny faint" style="margin-top:8px">${pace.enabled ? `当前已开启：每 ${esc(pace.intervalMin)} 分钟提醒一次` : '当前未开启'} · 设置提醒会二次确认</div>
              </div>
            </div>`}
          </div>
        </div>`;
        box.innerHTML = html;
        bind();
        if (state.fullscreen) { const stage = box.querySelector('#pr-stage'); if (stage) stage.classList.add('fullscreen'); }
      }

      function bind() {
        const d = state.data; const items = d.items;
        box.querySelector('#pr-product').addEventListener('change', async (e) => {
          state.productId = e.target.value;
          try {
            const data = await ctx.call('get_talk_track', { productId: state.productId, segment: state.segFilter || undefined });
            state.data = Object.assign({}, data, { products: d.products, product: data.product || d.product });
            state.idx = 0; state.suggestion = null; state.customLine = null; renderBody();
          } catch (err) { ctx.err(err); }
        });
        box.querySelectorAll('[data-pf]').forEach((b) => b.addEventListener('click', async () => {
          state.segFilter = b.dataset.pf;
          if (locked) {
            state.idx = Math.max(0, items.findIndex((item) => !state.segFilter || item.segment === state.segFilter));
            renderBody();
            return;
          }
          try {
            const data = await ctx.call('get_talk_track', { productId: state.productId, segment: state.segFilter || undefined });
            state.data = Object.assign({}, data, { products: d.products, product: data.product || d.product });
            state.idx = 0; state.suggestion = null; state.customLine = null; renderBody();
          } catch (err) { ctx.err(err); }
        }));
        const stage = box.querySelector('#pr-stage');
        const toggleFull = () => {
          state.fullscreen = !state.fullscreen;
          if (state.fullscreen) {
            if (stage.requestFullscreen) { stage.requestFullscreen().catch(() => {}); }
          } else if (document.fullscreenElement && document.exitFullscreen) { document.exitFullscreen().catch(() => {}); }
          renderBody();
        };
        const fullBtn = box.querySelector('#pr-full'); if (fullBtn) fullBtn.addEventListener('click', toggleFull);
        const fullBtn2 = box.querySelector('#pr-full-2'); if (fullBtn2) fullBtn2.addEventListener('click', toggleFull);
        const onFsChange = () => { if (!document.fullscreenElement && state.fullscreen) { state.fullscreen = false; if (box.isConnected) renderBody(); } };
        document.addEventListener('fullscreenchange', onFsChange);
        ctx.onCleanup(() => document.removeEventListener('fullscreenchange', onFsChange));

        const fontDec = box.querySelector('#pr-font-dec'), fontInc = box.querySelector('#pr-font-inc');
        if (fontDec) fontDec.addEventListener('click', () => { state.fontSize = Math.max(20, state.fontSize - 4); renderBody(); });
        if (fontInc) fontInc.addEventListener('click', () => { state.fontSize = Math.min(84, state.fontSize + 4); renderBody(); });
        const go = (delta) => {
          const candidates = items.filter((item) => !locked || !state.segFilter || item.segment === state.segFilter);
          if (!candidates.length) return;
          const index = Math.max(0, candidates.indexOf(items[state.idx]));
          state.idx = items.indexOf(candidates[(index + delta + candidates.length) % candidates.length]);
          state.suggestion = null; state.customLine = null; renderBody();
        };
        const prev = box.querySelector('#pr-prev'); if (prev) prev.addEventListener('click', () => go(-1));
        const next = box.querySelector('#pr-next'); if (next) next.addEventListener('click', () => go(1));
        const copy = box.querySelector('#pr-copy'); if (copy) copy.addEventListener('click', () => { const l = current(); if (l) LP.copyText(l.content, copy); });
        const sugBtn = box.querySelector('#pr-suggest');
        if (sugBtn) sugBtn.addEventListener('click', async () => {
          const l = current(); if (!l) return;
          sugBtn.disabled = true; sugBtn.innerHTML = '<span class="spinner sm"></span>思考中';
          try {
            const res = await ctx.call('suggest_next_line', { productId: state.productId, lastSegment: l.segment });
            state.suggestion = res; renderBody();
          } catch (err) { ctx.err(err); sugBtn.disabled = false; sugBtn.innerHTML = icon('sparkles', 14) + '获取下一句建议'; }
        });
        const sugUse = box.querySelector('#pr-sug-use'); if (sugUse) sugUse.addEventListener('click', () => { const s = state.suggestion; if (!s) return; state.customLine = { segment: s.line.segment, content: s.line.content, style: s.line.style, productName: '', id: '' }; state.suggestion = null; renderBody(); LP.toast('已切换为建议话术', 'success'); });
        const sugCopy = box.querySelector('#pr-sug-copy'); if (sugCopy) sugCopy.addEventListener('click', () => { if (state.suggestion) LP.copyText(state.suggestion.line.content, sugCopy); });
        box.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { state.idx = Number(b.dataset.pick); state.suggestion = null; state.customLine = null; renderBody(); }));
        const emptyBtn = box.querySelector('[data-empty-action]'); if (emptyBtn) emptyBtn.addEventListener('click', () => ctx.go('#/m/03'));

        // 节奏提醒
        const sw = box.querySelector('#pc-switch');
        if (locked) return;
        sw.addEventListener('click', () => {
          const on = !(state.pace && state.pace.enabled);
          if (state.paceDraft === undefined) state.paceDraft = {};
          state.paceDraft.enabled = on; sw.classList.toggle('on', on); sw.setAttribute('aria-checked', String(on));
        });
        box.querySelector('#pc-save').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const cur = state.pace || {};
          const enabled = state.paceDraft && state.paceDraft.enabled !== undefined ? state.paceDraft.enabled : Boolean(cur.enabled);
          const intervalMin = Number(box.querySelector('#pc-interval').value) || 10;
          const message = box.querySelector('#pc-msg').value.trim();
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
          try {
            const res = await ctx.call('set_pace_reminder', { intervalMin, message: message || undefined, enabled });
            state.pace = res.paceReminder; state.paceDraft = null;
            if (box.querySelector('#pr-stage')) renderBody();
            LP.toast(res.summary, 'success');
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('clock', 14) + '保存节奏提醒'; }
        });
      }
    }
  };

  /* ================================================================
     09 实时看板
     ================================================================ */
  PAGES['09'] = {
    title: '实时看板',
    async render(root, ctx) {
      const state = { requested: '', data: null, sessions: [], metric: 'online', timer: null, loading: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'activity', title: '实时看板',
        desc: '直播中实时数据监测：在线人数、点赞、评论、转化率与趋势图，每 4 秒自动刷新（单机环境基于最近场次回放模拟实时流）。',
        actions: `<button class="btn btn-ghost btn-sm" id="rt-refresh">${icon('refresh', 14)}立即刷新</button><button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微解读数据</button>`
      }) + `<div id="m09">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m09');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('现在在线多少人'));
      root.querySelector('#rt-refresh').addEventListener('click', () => poll(true));
      try {
        const first = await ctx.call('query_realtime_metrics', {});
        state.data = first; state.sessions = first.sessions || [];
        const planned = state.sessions.find((s) => s.status === 'planned');
        state.requested = planned ? planned.id : first.sessionId;
        buildShell();
        apply(first);
        state.timer = setInterval(() => { if (!document.hidden) poll(false); }, 4000);
        ctx.onCleanup(() => { if (state.timer) clearInterval(state.timer); });
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; }
      if (!root.isConnected) return;

      async function poll(force) {
        if (state.loading || !box.isConnected) return;
        state.loading = true;
        try {
          const data = await ctx.call('query_realtime_metrics', { sessionId: state.requested || undefined });
          if (!box.isConnected) return;
          state.data = data; apply(data);
        } catch (e) { if (force) ctx.err(e); }
        state.loading = false;
      }

      function buildShell() {
        const metricTabs = [['online', '在线人数'], ['gmv', '单时段 GMV'], ['conversion', '转化率']];
        box.innerHTML = `
          <div class="row" style="justify-content:space-between;margin-bottom:12px;gap:10px">
            <div class="row" style="gap:8px"><span class="small muted">监测场次</span><select class="select" id="rt-session" style="width:auto;min-width:230px;height:36px;padding:5px 32px 5px 11px;font-size:13px">${LP.ui.sessionOptions(state.sessions, state.requested)}</select></div>
            <div class="tabs" id="rt-tabs">${metricTabs.map(([k, l]) => `<button class="tab${state.metric === k ? ' active' : ''}" data-metric="${k}">${l}</button>`).join('')}</div>
          </div>
          <div id="rt-banner" class="live-banner" style="margin-bottom:14px"></div>
          <div class="live-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:12px">
            <div class="glass live-kpi spot hot"><div class="lk-label"><span class="live-dot"></span> 实时在线</div><div class="lk-val"><span id="kpi-online">—</span><small>人</small></div><div class="lk-foot" id="kpi-online-delta"></div></div>
            <div class="glass live-kpi spot"><div class="lk-label">${icon('trendUp', 13)} 累计 GMV</div><div class="lk-val"><span id="kpi-gmv">—</span></div><div class="lk-foot" id="kpi-gmv-foot"></div></div>
            <div class="glass live-kpi spot"><div class="lk-label">${icon('checklist', 13)} 成交订单</div><div class="lk-val"><span id="kpi-orders">—</span><small>单</small></div><div class="lk-foot" id="kpi-orders-foot"></div></div>
            <div class="glass live-kpi spot"><div class="lk-label">${icon('target', 13)} 成交转化率</div><div class="lk-val"><span id="kpi-conv">—</span><small>%</small></div><div class="lk-foot" id="kpi-conv-foot"></div></div>
            <div class="glass live-kpi spot"><div class="lk-label">${icon('thumbsUp', 13)} 累计点赞</div><div class="lk-val"><span id="kpi-likes">—</span></div><div class="lk-foot" id="kpi-likes-foot"></div></div>
            <div class="glass live-kpi spot"><div class="lk-label">${icon('chat', 13)} 累计评论</div><div class="lk-val"><span id="kpi-comments">—</span></div><div class="lk-foot" id="kpi-comments-foot"></div></div>
          </div>
          <div class="glass card spot" style="margin-top:14px">
            ${LP.ui.cardHead('实时趋势', { icon: 'activity', sub: '每 4 秒自动刷新', actions: `<span class="tiny faint" id="rt-updated"></span>` })}
            <canvas id="rt-chart" class="rc-canvas"></canvas>
            <div id="rt-hint" style="margin-top:10px"></div>
          </div>`;
        box.querySelector('#rt-session').addEventListener('change', (e) => { state.requested = e.target.value; poll(true); });
        box.querySelectorAll('#rt-tabs [data-metric]').forEach((b) => b.addEventListener('click', () => {
          state.metric = b.dataset.metric;
          box.querySelectorAll('#rt-tabs [data-metric]').forEach((x) => x.classList.toggle('active', x === b));
          if (state.data) apply(state.data, true);
        }));
      }

      function animVal(el, to, fmt) {
        if (!el) return;
        const from = el.__cur === undefined ? 0 : el.__cur;
        el.__cur = to;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
        const t0 = performance.now(); const dur = 480;
        function frame(now) {
          const p = Math.min(1, (now - t0) / dur); const e = 1 - Math.pow(1 - p, 3);
          el.textContent = fmt(from + (to - from) * e);
          if (p < 1 && el.isConnected) requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }

      function apply(d, chartOnly) {
        const banner = box.querySelector('#rt-banner'); if (!banner) return;
        banner.innerHTML = `<span class="live-dot"></span><strong>模拟实时数据</strong><span>基于「${esc(d.sessionTitle)}」回放推进 · 直播进度 <b class="mono">${d.minute}/${d.totalMinutes}</b> 分钟</span>${d.fallback ? `<span class="pill pill-warn">${icon('info', 11)}所选场次未开播，已回放最近已结束场次</span>` : ''}<span style="margin-left:auto" class="tiny">更新于 ${new Date(d.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}</span>`;
        if (!chartOnly) {
          animVal(box.querySelector('#kpi-online'), d.online, (v) => LP.fmtNum(Math.round(v)));
          const od = box.querySelector('#kpi-online-delta');
          if (od) od.innerHTML = `较上一时段 <span class="delta ${d.onlineDelta >= 0 ? 'up' : 'down'}">${d.onlineDelta >= 0 ? '▲' : '▼'} ${LP.fmtNum(Math.abs(d.onlineDelta))} 人</span><span>· 近期均值 ${LP.fmtNum(d.avgOnline)} 人</span>`;
          animVal(box.querySelector('#kpi-gmv'), d.gmv, (v) => '¥' + LP.fmtNum(Math.round(v)));
          const gf = box.querySelector('#kpi-gmv-foot'); if (gf) gf.textContent = `目标 ¥${LP.fmtCompact(d.gmvTarget || 0)}`;
          animVal(box.querySelector('#kpi-orders'), d.orders, (v) => LP.fmtNum(Math.round(v)));
          const of = box.querySelector('#kpi-orders-foot'); if (of) of.textContent = `本时段 +${d.ordersDelta} 单`;
          animVal(box.querySelector('#kpi-conv'), d.conversion, (v) => Number(v).toFixed(2));
          const cf = box.querySelector('#kpi-conv-foot'); if (cf) cf.textContent = '订单 / 深度观看人数';
          animVal(box.querySelector('#kpi-likes'), d.likes, (v) => LP.fmtCompact(Math.round(v)));
          const lf = box.querySelector('#kpi-likes-foot'); if (lf) lf.textContent = `本时段 +${LP.fmtNum(d.likesDelta)}`;
          animVal(box.querySelector('#kpi-comments'), d.comments, (v) => LP.fmtCompact(Math.round(v)));
          const cmf = box.querySelector('#kpi-comments-foot'); if (cmf) cmf.textContent = `本时段 +${LP.fmtNum(d.commentsDelta)}`;
          const upd = box.querySelector('#rt-updated'); if (upd) upd.textContent = '';

          const hint = box.querySelector('#rt-hint');
          if (hint) {
            if (d.onlineDelta < -60) hint.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>在线人数较上一时段下降 <b>${LP.fmtNum(Math.abs(d.onlineDelta))}</b> 人，建议立即上福利款或过渡话术拉回在线。<button class="btn btn-ghost btn-xs" data-go-agent-cur="分析一下弹幕情绪">${icon('sparkles', 12)}让小微分析弹幕</button></span></div>`;
            else if (d.onlineDelta > 80) hint.innerHTML = `<div class="banner banner-ok">${icon('trendUp', 15)}<span>在线人数快速上升（+${LP.fmtNum(d.onlineDelta)} 人），当前讲解节奏有效，建议保持并及时上链接承接。</span></div>`;
            else hint.innerHTML = `<div class="banner banner-info">${icon('info', 15)}<span>在线人数波动平稳。保持当前节奏，下一波逼单前记得先发福袋或福利预告。</span></div>`;
            const btn = hint.querySelector('[data-go-agent-cur]'); if (btn) btn.addEventListener('click', () => LP.goAgent(btn.dataset.goAgentCur));
          }
        }
        // 图表
        const canvas = box.querySelector('#rt-chart'); if (!canvas) return;
        const series = d.series || [];
        const key = state.metric; const conf = {
          online: { label: '在线人数', color: '#818cf8', color2: '#22d3ee', fmt: (v) => LP.fmtNum(Math.round(v)) + ' 人', unit: '人' },
          gmv: { label: '单时段 GMV', color: '#a78bfa', color2: '#f472b6', fmt: (v) => '¥' + LP.fmtNum(Math.round(v)), unit: '元' },
          conversion: { label: '转化率', color: '#22d3ee', color2: '#34d399', fmt: (v) => Number(v).toFixed(2) + '%', unit: '%' }
        }[key];
        LP.Charts.line(canvas, {
          points: series.map((p) => ({ x: p.minute, y: p[key] || 0 })), height: 270, color: conf.color, color2: conf.color2, duration: canvas.__first ? 450 : 750, xUnit: ' 分',
          tooltip: (p) => `<div class="tt-title">第 ${p.x} 分钟</div><div class="tt-row"><span class="tt-dot" style="background:${conf.color2}"></span>${conf.label}：${conf.fmt(p.y)}</div>`
        });
        canvas.__first = true;
        const upd = box.querySelector('#rt-updated'); if (upd) upd.textContent = `最近 ${series.length} 个采样点 · ${series.length ? series[0].minute + '–' + series[series.length - 1].minute + ' 分钟' : ''}`;
      }
    }
  };

  /* ================================================================
     10 弹幕分析
     ================================================================ */
  PAGES['10'] = {
    title: '弹幕分析',
    async render(root, ctx) {
      const state = { sessions: [], sessionId: '', analysis: null, danmaku: [], range: 'all', filter: 'all', busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'chat', title: '弹幕分析',
        desc: '实时分析弹幕：情绪曲线、高频问题、流失信号与关键词告警，支持按时段与类型切换查看。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微解读弹幕</button>`
      }) + `<div id="m10">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m10');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('分析一下弹幕情绪'));
      try { await load(''); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function load(sessionId) {
        const a = await ctx.call('analyze_danmaku_sentiment', { sessionId: sessionId || undefined });
        state.analysis = a; state.sessions = a.sessions || []; state.sessionId = a.sessionId;
        const dm = await ctx.call('query_danmaku', { sessionId: a.sessionId, limit: 120 });
        state.danmaku = dm.items;
      }

      function inRange(minute) {
        if (state.range === 'r1') return minute < 60;
        if (state.range === 'r2') return minute >= 60 && minute < 120;
        if (state.range === 'r3') return minute >= 120;
        return true;
      }

      function renderBody() {
        const a = state.analysis;
        const typeLabel = { question: '问题', positive: '正向', drop: '流失', normal: '普通' };
        const points = a.points.filter((p) => inRange(p.minute));
        let dms = state.danmaku.filter((d) => inRange(d.minute));
        if (state.filter !== 'all') dms = dms.filter((d) => d.type === state.filter);
        const qs = a.questions || []; const alerts = a.alerts || []; const drops = a.dropSignals || [];
        box.innerHTML = `
          <div class="row" style="justify-content:space-between;margin-bottom:14px;gap:10px">
            <div class="row" style="gap:8px"><span class="small muted">分析场次</span><select class="select" id="dm-session" style="width:auto;min-width:240px;height:36px;padding:5px 32px 5px 11px;font-size:13px">${LP.ui.sessionOptions(state.sessions, state.sessionId, true)}</select></div>
            <div class="tabs" id="dm-range">${[['all', '全场'], ['r1', '前段 0–60′'], ['r2', '中段 60–120′'], ['r3', '后段 120′+']].map(([k, l]) => `<button class="tab${state.range === k ? ' active' : ''}" data-range="${k}">${l}</button>`).join('')}</div>
          </div>
          <div class="grid g4" style="margin-bottom:14px">
            ${LP.ui.statCard({ icon: 'pulse', label: '全场平均情绪', value: a.avgSentiment, unit: '分', foot: a.avgSentiment >= 65 ? '整体偏正向' : '情绪偏低，需关注' })}
            ${LP.ui.statCard({ icon: 'trendDown', label: '情绪低点', value: a.lowPoint.minute, unit: '分钟', foot: `低点情绪 ${a.lowPoint.sentiment} 分` })}
            ${LP.ui.statCard({ icon: 'alert', label: '流失信号', value: drops.length, unit: '条', foot: drops.length ? '集中在掉量时段' : '未发现明显流失' })}
            ${LP.ui.statCard({ icon: 'help', label: '高频问题', value: qs.length, unit: '类', foot: qs[0] ? `最高频「${qs[0].q}」` : '暂无' })}
          </div>
          <div class="two-col">
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('情绪曲线', { icon: 'activity', sub: '5 分钟粒度 · 0–100 分' })}
                <canvas id="dm-chart" class="rc-canvas"></canvas>
                <div class="rc-note">${esc(a.summary)}</div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('弹幕流', { icon: 'chat', sub: `${dms.length} 条`, actions: `<div class="chip-row" id="dm-filter">${[['all', '全部'], ['question', '问题'], ['positive', '正向'], ['drop', '流失']].map(([k, l]) => `<button class="chip chip-sm${state.filter === k ? ' active' : ''}" data-filter="${k}">${l}</button>`).join('')}</div>` })}
                <div style="max-height:340px;overflow-y:auto;padding-right:3px">
                  ${dms.length ? dms.map((d) => `<div class="dm-item ${d.type}"><span class="dm-time">${LP.fmtSec(d.time)}</span><div class="dm-main"><span class="dm-user">${esc(d.user)}：</span>${esc(d.content)}</div><span class="pill ${d.type === 'drop' ? 'pill-danger' : d.type === 'question' ? 'pill-cyan' : d.type === 'positive' ? 'pill-ok' : 'pill-muted'}" style="height:19px;font-size:10px;flex:0 0 auto">${typeLabel[d.type] || '普通'}</span></div>`).join('') : '<div class="tiny faint" style="padding:14px 4px">该时段没有符合筛选条件的弹幕</div>'}
                </div>
              </div>
            </div>
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('关键词告警', { icon: 'alert', sub: `${alerts.length} 个` })}
                ${alerts.length ? alerts.map((al) => `<div class="alert-item ${al.level}"><span class="al-ico">${icon(al.level === 'danger' ? 'alert' : 'info', 15)}</span><div class="al-main"><strong>「${esc(al.keyword)}」</strong> 出现 ${al.count} 次 <div class="al-sample">示例：${esc(al.sample)}（第 ${al.minute} 分钟）</div></div></div>`).join('') : '<div class="tiny faint">暂无关键词告警</div>'}
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('高频问题', { icon: 'help', sub: '可直接生成答疑话术' })}
                ${qs.length ? qs.map((q, i) => `<div class="rc-bar-row" style="margin-bottom:9px"><div class="rc-bar-label" style="flex-basis:120px;white-space:normal">${esc(q.q)}</div><div class="rc-bar-track"><div class="rc-bar-fill" data-bar-w="${Math.round((q.count / qs[0].count) * 100)}" style="width:0"></div></div><div class="rc-bar-val">×${q.count}</div></div>`).join('') : '<div class="tiny faint">暂无高频问题</div>'}
                <div class="row" style="margin-top:10px"><button class="btn btn-soft btn-sm" id="dm-ask-btn">${icon('sparkles', 14)}让小微生成答疑话术</button></div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('流失信号', { icon: 'trendDown', sub: `${drops.length} 条` })}
                ${drops.length ? drops.slice(0, 8).map((d) => `<div class="dm-item drop"><span class="dm-time">${LP.fmtSec(Math.round(d.minute * 60))}</span><div class="dm-main"><span class="dm-user">${esc(d.user)}：</span>${esc(d.content)}</div></div>`).join('') : '<div class="tiny faint">未识别到明显流失信号</div>'}
              </div>
            </div>
          </div>`;
        LP.ui.bindCounters(box);
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
        const canvas = box.querySelector('#dm-chart');
        if (canvas) LP.Charts.line(canvas, {
          points: points.map((p) => ({ x: p.minute, y: p.sentiment })), height: 230, color: '#a78bfa', color2: '#22d3ee', minY: 0,
          windows: (a.lowPoint && inRange(a.lowPoint.minute)) ? [{ start: Math.max(0, a.lowPoint.minute - 3), end: a.lowPoint.minute + 5, label: `情绪低点 ${a.lowPoint.sentiment}` }] : [],
          tooltip: (p) => `<div class="tt-title">第 ${p.x} 分钟</div><div class="tt-row"><span class="tt-dot" style="background:#a78bfa"></span>情绪 ${p.y} 分</div>`
        });
        box.querySelector('#dm-session').addEventListener('change', async (e) => {
          try { await load(e.target.value); state.range = 'all'; state.filter = 'all'; renderBody(); } catch (err) { ctx.err(err); }
        });
        box.querySelectorAll('#dm-range [data-range]').forEach((b) => b.addEventListener('click', () => { state.range = b.dataset.range; renderBody(); }));
        box.querySelectorAll('#dm-filter [data-filter]').forEach((b) => b.addEventListener('click', () => { state.filter = b.dataset.filter; renderBody(); }));
        const askBtn = box.querySelector('#dm-ask-btn'); if (askBtn) askBtn.addEventListener('click', () => LP.goAgent('生成一套答疑话术'));
      }
    }
  };

  /* ================================================================
     11 违禁词预警
     ================================================================ */
  PAGES['11'] = {
    title: '违禁词预警',
    async render(root, ctx) {
      const state = { text: '', result: null, replacement: null, rules: [], tabooWords: [], ruleSearch: '', busy: false };
      const SAMPLES = ['全网最低，效果最好，绝对正品，100% 有效', '家人们晚上好，今天这场美妆专场我给大家准备了超多福利，喜欢的宝子先点个关注，我们马上开始。'];
      root.innerHTML = LP.ui.pageHead({
        icon: 'shield', title: '违禁词预警',
        desc: '检测口播 / 文案 / 弹幕中的广告法极限词与你的禁忌词，一键替换为安全表达，并可查询完整规则库。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微检查文案</button>`
      }) + `<div id="m11">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m11');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('检查一下这段话有没有违禁词：“全网最低，效果最好，绝对正品”'));
      try { const r = await ctx.call('list_banned_rules', {}); state.rules = r.rules; state.tabooWords = r.tabooWords || []; } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      function highlight(text, hits) {
        const words = [...new Set((hits || []).map((h) => h.word))].sort((a, b) => b.length - a.length);
        let out = ''; let i = 0;
        while (i < text.length) {
          let m = null;
          for (const w of words) { if (w && text.startsWith(w, i)) { m = w; break; } }
          if (m) { out += `<span class="banned-mark">${esc(m)}</span>`; i += m.length; }
          else { out += esc(text[i]); i++; }
        }
        return out;
      }

      function resultHTML() {
        if (state.replacement) {
          const r = state.replacement;
          return `<div class="glass card spot" style="margin-top:14px">
            ${LP.ui.cardHead('一键替换结果', { icon: 'shield', actions: `<span class="pill pill-ok">${icon('check', 11)}已替换 ${r.changes.length} 类</span>` })}
            <div class="rc-rewritten" style="font-size:13.5px"><div class="rw-label">安全文案</div>${esc(r.rewritten)}</div>
            <div class="chip-row" style="margin-top:10px">${r.changes.map((c) => `<span class="tag"><span style="text-decoration:line-through;color:#fda4af">${esc(c.from)}</span> → <span style="color:#6ee7b7">${esc(c.to)}</span>${c.count > 1 ? ' ×' + c.count : ''}</span>`).join('')}</div>
            <div class="row" style="margin-top:12px"><button class="btn btn-primary btn-sm" id="bn-copy">${icon('copy', 14)}复制安全文案</button><button class="btn btn-ghost btn-sm" id="bn-back">${icon('refresh', 14)}填回输入框继续检测</button></div>
          </div>`;
        }
        const r = state.result;
        if (!r) return '';
        const risky = r.total > 0;
        return `<div class="glass card spot" style="margin-top:14px">
          ${LP.ui.cardHead('检测结果', { icon: 'search', actions: `<span class="pill ${r.riskLevel === '安全' ? 'pill-ok' : r.riskLevel === '高风险' ? 'pill-danger' : 'pill-warn'}">${esc(r.riskLevel)}</span><span class="pill pill-muted">${r.total} 类 / ${r.hitCount} 次</span>` })}
          ${risky ? '' : `<div class="banner banner-ok" style="margin-bottom:10px">${icon('check', 15)}<span>未发现违禁词、极限词或你的禁忌词，可以放心使用。</span></div>`}
          <div class="rc-mono-pre" style="font-size:13px;line-height:1.85;color:#e6e9ff">${highlight(state.text, r.hits)}</div>
          ${risky ? `<div style="margin-top:12px">${r.hits.map((h) => `<div class="hit-row"><span class="hw">「${esc(h.word)}」</span><span class="tiny faint">×${h.count}</span><span class="pill ${h.level === '严重' ? 'pill-danger' : 'pill-warn'}" style="height:20px;font-size:10.5px">${esc(h.level)}</span><span class="pill pill-muted" style="height:20px;font-size:10.5px">${esc(h.category)}</span><span class="arrow tiny faint">→</span>${h.suggest ? `<span class="hs">建议改为「${esc(h.suggest)}」</span>` : `<span class="tiny" style="color:#fde68a">你的禁忌词，建议删除</span>`}</div>`).join('')}</div>` : ''}
        </div>`;
      }

      function rulesHTML() {
        const kw = state.ruleSearch.trim().toLowerCase();
        const list = state.rules.filter((r) => !kw || r.word.toLowerCase().includes(kw) || r.suggest.toLowerCase().includes(kw) || r.category.includes(kw));
        return `${state.tabooWords.length ? `<div style="margin-bottom:10px"><div class="tiny faint" style="margin-bottom:6px">你的禁忌词（来自 21 记忆与偏好）</div><div class="chip-row">${state.tabooWords.map((w) => `<span class="tag" style="color:#fecdd3;background:rgba(251,113,133,.09);border-color:rgba(251,113,133,.25)">${esc(w)}</span>`).join('')}</div></div>` : ''}
          <div class="input-affix" style="margin-bottom:10px"><span class="affix">${icon('search', 15)}</span><input class="input" id="bn-rule-search" placeholder="搜索违禁词、分类或建议表达" value="${esc(state.ruleSearch)}"></div>
          <div style="max-height:430px;overflow-y:auto;padding-right:3px">${list.length ? list.map((r) => `<div class="hit-row" style="margin-bottom:6px"><span class="hw" style="min-width:66px">${esc(r.word)}</span><span class="arrow tiny faint">→</span><span class="hs">${esc(r.suggest)}</span><span class="pill ${r.level === '严重' ? 'pill-danger' : 'pill-warn'}" style="height:20px;font-size:10.5px;margin-left:auto">${esc(r.level)}</span><span class="pill pill-muted" style="height:20px;font-size:10.5px">${esc(r.category)}</span></div>`).join('') : '<div class="tiny faint" style="padding:12px 4px">没有匹配的规则</div>'}</div>
          <div class="tiny faint" style="margin-top:8px">广告法极限词库内置 ${state.rules.length} 条规则；自定义禁忌词可在「21 记忆与偏好」中增删。</div>`;
      }

      function renderBody() {
        box.innerHTML = `<div class="two-col">
          <div>
            <div class="glass card spot">
              ${LP.ui.cardHead('文案检测', { icon: 'edit', actions: `<span class="tiny faint mono" id="bn-count">${state.text.length} / 4000</span>` })}
              <textarea class="textarea" id="bn-text" rows="6" maxlength="4000" placeholder="粘贴或输入需要检测的口播文案、话术或弹幕内容…">${esc(state.text)}</textarea>
              <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
                <button class="btn btn-primary btn-sm" id="bn-check">${icon('search', 14)}开始检测</button>
                <button class="btn btn-soft btn-sm" id="bn-replace"${state.result && state.result.total > 0 && !state.replacement ? '' : ' disabled'}>${icon('wand', 14)}一键替换为安全表达</button>
                <button class="btn btn-ghost btn-sm" id="bn-clear">${icon('x', 14)}清空</button>
                <span class="tiny faint">试试：</span>
                <button class="chip chip-sm" data-sample="0">高风险示例</button>
                <button class="chip chip-sm" data-sample="1">安全文案示例</button>
              </div>
              <div id="bn-result">${resultHTML()}</div>
            </div>
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('规则库查询', { icon: 'library', sub: `${state.rules.length} 条 + ${state.tabooWords.length} 个禁忌词` })}
            <div id="bn-rules">${rulesHTML()}</div>
          </div>
        </div>`;
        bind();
      }

      function bind() {
        const ta = box.querySelector('#bn-text');
        ta.addEventListener('input', () => { state.text = ta.value; const c = box.querySelector('#bn-count'); if (c) c.textContent = `${ta.value.length} / 4000`; });
        box.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => {
          state.text = SAMPLES[+b.dataset.sample]; state.result = null; state.replacement = null; renderBody();
        }));
        box.querySelector('#bn-check').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          if (!state.text.trim()) { LP.toast('请先输入要检测的文案', 'warn'); ta.focus(); return; }
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>检测中';
          try {
            const res = await ctx.call('check_banned_words', { text: state.text });
            state.result = res; state.replacement = null;
            box.querySelector('#bn-result').innerHTML = resultHTML();
            const rBtn = box.querySelector('#bn-replace'); if (rBtn) rBtn.disabled = !(res.total > 0);
            bindResult();
            LP.toast(res.summary, res.total ? 'warn' : 'success');
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('search', 14) + '开始检测'; }
        });
        const rBtn = box.querySelector('#bn-replace'); if (rBtn) rBtn.addEventListener('click', doReplace);
        box.querySelector('#bn-clear').addEventListener('click', () => { state.text = ''; state.result = null; state.replacement = null; renderBody(); });
        bindRules();
        bindResult();
      }

      function bindRules() {
        const input = box.querySelector('#bn-rule-search');
        if (!input) return;
        input.addEventListener('input', LP.debounce(() => {
          state.ruleSearch = input.value;
          const holder = box.querySelector('#bn-rules');
          holder.innerHTML = rulesHTML();
          bindRules();
        }, 160));
      }

      async function doReplace() {
        const btn = box.querySelector('#bn-replace') || box.querySelector('#bn-replace-2');
        if (!state.text.trim()) return;
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>替换中'; }
        try {
          const res = await ctx.call('suggest_replacement', { text: state.text });
          state.replacement = res;
          box.querySelector('#bn-result').innerHTML = resultHTML();
          bindResult();
          LP.toast(res.corrected ? `已替换 ${res.changes.length} 类风险词` : '没有需要替换的内容', res.corrected ? 'success' : 'info');
        } catch (err) { ctx.err(err); if (btn) { btn.disabled = false; btn.innerHTML = icon('wand', 14) + '一键替换为安全表达'; } }
      }

      function bindResult() {
        const holder = box.querySelector('#bn-result');
        const copyBtn = holder.querySelector('#bn-copy');
        if (copyBtn) copyBtn.addEventListener('click', () => { if (state.replacement) LP.copyText(state.replacement.rewritten, copyBtn); });
        const backBtn = holder.querySelector('#bn-back');
        if (backBtn) backBtn.addEventListener('click', () => { if (!state.replacement) return; state.text = state.replacement.rewritten; state.replacement = null; state.result = null; renderBody(); LP.toast('已填回输入框，可继续检测', 'info'); });
      }
    }
  };

  /* ================================================================
     12 高光标记
     ================================================================ */
  PAGES['12'] = {
    title: '高光标记',
    async render(root, ctx) {
      const state = { sessions: [], sessionId: '', data: null, selectedId: null, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'star', title: '高光标记',
        desc: '自动识别与手动标记直播精彩时刻，支持时间点微调、编辑与导出（Markdown / CSV / JSON），并可一键转为短视频脚本。',
        actions: `<button class="btn btn-ghost btn-sm" id="hl-detect">${icon('wand', 14)}自动识别高光</button><button class="btn btn-ghost btn-sm" id="hl-add">${icon('plus', 14)}手动标记</button><button class="btn btn-ghost btn-sm" id="hl-export-md">${icon('download', 14)}导出</button><button class="btn btn-soft btn-sm" id="hl-sv">${icon('video', 14)}生成短视频</button>`
      }) + `<div id="m12">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m12');
      try { state.data = await ctx.call('list_highlights', {}); state.sessionId = state.data.sessionId; state.sessions = state.data.sessions || []; } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function reload() {
        state.data = await ctx.call('list_highlights', { sessionId: state.sessionId });
      }

      function renderBody() {
        const d = state.data; const items = d.items || [];
        const maxT = d.duration || 1;
        const pins = items.map((h, i) => `<button class="hl-pin${state.selectedId === h.id ? ' active' : ''}" style="left:${Math.min(97, Math.max(3, (h.time / maxT) * 100))}%" data-pin="${esc(h.id)}" title="${esc(h.title)}">${i + 1}</button>`).join('');
        box.innerHTML = `<div class="glass card spot" style="margin-bottom:14px">
            <div class="row" style="gap:10px;flex-wrap:wrap">
              <span class="small muted">场次</span>
              <select class="select" id="hl-session" style="width:auto;min-width:240px;height:36px;padding:5px 32px 5px 11px;font-size:13px">${LP.ui.sessionOptions(state.sessions, state.sessionId, true)}</select>
              <span class="pill pill-cyan">${icon('star', 11)}${items.length} 个高光</span>
              <span class="pill pill-muted">自动 ${items.filter((h) => h.type === 'auto').length}</span><span class="pill pill-muted">手动 ${items.filter((h) => h.type === 'manual').length}</span>
              <span class="tiny faint" style="margin-left:auto">时长 ${LP.fmtSec(maxT)} · 点击时间轴上的标记可定位</span>
            </div>
            <div class="hl-track" id="hl-track">${pins || '<div class="tiny faint" style="padding:16px;text-align:center">暂无高光标记</div>'}</div>
            <div id="hl-list">
              ${items.length ? items.map((h, i) => `<div class="hl-item${state.selectedId === h.id ? ' active' : ''}" data-hl="${esc(h.id)}">
                <span class="hl-time">${LP.fmtSec(h.time)}</span>
                <div class="hl-main"><div class="hl-title">${i + 1}. ${esc(h.title)} <span class="pill ${h.type === 'auto' ? 'pill-cyan' : 'pill-purple'}" style="height:19px;font-size:10px">${h.type === 'auto' ? '自动识别' : '手动标记'}</span><span class="pill pill-muted" style="height:19px;font-size:10px">${esc(h.tag || '')}</span></div>
                <div class="hl-desc">${esc(h.desc || '')}</div></div>
                <div class="row" style="gap:5px;flex:0 0 auto"><span class="hl-score">${esc(h.score || 80)}<span class="tiny faint" style="font-family:var(--font);font-weight:400"> 分</span></span><button class="btn btn-ghost btn-xs" data-edit-hl="${esc(h.id)}">${icon('edit', 12)}编辑</button><button class="btn btn-soft btn-xs" data-sv-hl="${esc(h.id)}">${icon('video', 12)}短视频</button></div>
              </div>`).join('') : LP.emptyHTML({ icon: 'star', title: '还没有标记高光', desc: '点击右上角「自动识别高光」从在线曲线与转化峰值中识别精彩时刻，或手动标记一个时间点。', action: '自动识别高光', actionIcon: 'wand' })}
            </div>
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('导出高光时刻', { icon: 'download', sub: '用于复盘、剪辑与短视频选题' })}
            <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" data-export="md">${icon('download', 14)}导出 Markdown</button><button class="btn btn-ghost btn-sm" data-export="csv">${icon('download', 14)}导出 CSV</button><button class="btn btn-ghost btn-sm" data-export="json">${icon('download', 14)}导出 JSON</button><span class="tiny faint">共 ${items.length} 个高光，导出文件将直接下载到本机。</span></div>
          </div>`;
        bind();
      }

      function bind() {
        box.querySelector('#hl-session').addEventListener('change', async (e) => { state.sessionId = e.target.value; state.selectedId = null; try { await reload(); renderBody(); } catch (err) { ctx.err(err); } });
        box.querySelectorAll('[data-pin], [data-hl]').forEach((el) => el.addEventListener('click', (e) => {
          if (e.target.closest('[data-edit-hl],[data-sv-hl]')) return;
          const id = el.dataset.pin || el.dataset.hl; state.selectedId = state.selectedId === id ? null : id; renderBody();
          if (el.classList.contains('hl-pin')) { const target = box.querySelector(`.hl-item[data-hl="${id}"]`); if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        }));
        box.querySelectorAll('[data-edit-hl]').forEach((b) => b.addEventListener('click', () => openForm('edit', state.data.items.find((h) => h.id === b.dataset.editHl))));
        box.querySelectorAll('[data-sv-hl]').forEach((b) => b.addEventListener('click', () => { LP.pendingHighlightId = b.dataset.svHl; ctx.go('#/m/20'); }));
        const emptyBtn = box.querySelector('[data-empty-action]'); if (emptyBtn) emptyBtn.addEventListener('click', () => box.querySelector('#hl-detect').click());
        box.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            const res = await ctx.call('export_highlights', { sessionId: state.sessionId, format: b.dataset.export });
            LP.download(res.filename, res.content, res.mime); LP.toast(`已导出 ${res.count} 个高光（${res.filename}）`, 'success');
          } catch (err) { ctx.err(err); } b.disabled = false;
        }));
      }

      function openForm(mode, h) {
        const d = state.data;
        const body = document.createElement('div');
        body.innerHTML = `<div class="stack" style="gap:12px">
          <div class="row" style="gap:10px">
            <div class="field" style="flex:0 0 150px"><label class="field-label">时间点 <span class="req">*</span></label><input class="input mono" id="hlf-time" placeholder="42:30 或 1:02:30" value="${h ? LP.fmtSec(h.time) : ''}"></div>
            <div class="field grow"><label class="field-label">标题 <span class="req">*</span></label><input class="input" id="hlf-title" maxlength="40" placeholder="如：精华液价格揭晓" value="${h ? esc(h.title) : ''}"></div>
          </div>
          <div class="field"><label class="field-label">标签</label><input class="input" id="hlf-tag" maxlength="12" placeholder="如：逼单高光 / 讲解高光" value="${h ? esc(h.tag || '') : ''}"></div>
          <div class="field"><label class="field-label">说明</label><textarea class="textarea" id="hlf-desc" rows="3" maxlength="120" placeholder="这个时刻发生了什么？为什么值得标记？">${h ? esc(h.desc || '') : ''}</textarea><div class="field-hint">时间格式 mm:ss 或 hh:mm:ss，也可直接填写秒数（本场总时长 ${LP.fmtSec(d.duration)}）。</div></div>
        </div>`;
        LP.modal({
          title: icon(mode === 'edit' ? 'edit' : 'plus', 18) + (mode === 'edit' ? ' 编辑高光标记' : ' 手动标记高光'), bodyEl: body, size: 'narrow',
          actions: [
            { label: '取消', variant: 'ghost' },
            { label: mode === 'edit' ? '保存修改' : '添加标记', variant: 'primary', close: false, onClick: async (close, btn) => {
                const time = parseClock(body.querySelector('#hlf-time').value);
                const title = body.querySelector('#hlf-title').value.trim();
                if (!Number.isFinite(time) || time < 0 || time > d.duration) { LP.toast('时间点格式不正确或超出本场时长', 'warn'); return false; }
                if (!title) { LP.toast('请填写高光标题', 'warn'); return false; }
                btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
                try {
                  const payload = { time: Math.round(time), title, tag: body.querySelector('#hlf-tag').value.trim() || '手动标记', desc: body.querySelector('#hlf-desc').value.trim(), sessionId: state.sessionId };
                  if (mode === 'edit') { payload.id = h.id; const res = await ctx.call('update_highlight', payload); LP.toast(res.summary, 'success'); }
                  else { const res = await ctx.call('mark_highlight', payload); LP.toast(res.summary, 'success'); state.selectedId = res.highlight.id; }
                  close(); await reload(); renderBody();
                  return true;
                } catch (e) { ctx.err(e); btn.disabled = false; btn.innerHTML = mode === 'edit' ? '保存修改' : '添加标记'; return false; }
              } }
          ]
        });
      }

      root.querySelector('#hl-detect').addEventListener('click', async (e) => {
        const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>识别中';
        try { const res = await ctx.call('detect_highlights', { sessionId: state.sessionId }); LP.toast(res.summary, res.count ? 'success' : 'info'); await reload(); renderBody(); }
        catch (err) { ctx.err(err); } btn.disabled = false; btn.innerHTML = icon('wand', 14) + '自动识别高光';
      });
      root.querySelector('#hl-add').addEventListener('click', () => openForm('add', null));
      root.querySelector('#hl-export-md').addEventListener('click', async () => {
        try { const res = await ctx.call('export_highlights', { sessionId: state.sessionId, format: 'md' }); LP.download(res.filename, res.content, res.mime); LP.toast(`已导出 ${res.count} 个高光`, 'success'); } catch (err) { ctx.err(err); }
      });
      root.querySelector('#hl-sv').addEventListener('click', () => { if (state.selectedId) LP.pendingHighlightId = state.selectedId; ctx.go('#/m/20'); });
    }
  };
})();
