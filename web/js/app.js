/* 应用壳层：导航、路由、顶部栏、智能体页 / 抽屉、命令面板、背景粒子 */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  let currentPageId = null;
  let cleanups = [];
  let pageToken = 0;
  let drawerView = null;
  let agentPageChat = null;
  let paletteState = { open: false, items: [], sel: 0 };

  /* ================================================================ 启动 */
  async function boot() {
    try {
      await LP.api.initSession();
      const meta = await LP.api.get('/api/ref/meta');
      LP.state.meta = meta;
      LP.state.agentName = meta.agentName || '小微';
    } catch (e) {
      $('#view').innerHTML = `<div class="banner banner-danger" style="margin-top:30px">${icon('alert', 16)}<span>初始化失败：${esc(e.message)}。请确认本地服务已启动，然后刷新页面。</span></div>`;
      return;
    }
    renderNav();
    bindChrome();
    initParticles();
    refreshAuditCount();
    setInterval(refreshAuditCount, 20000);
    window.addEventListener('hashchange', router);
    router();
  }

  async function refreshAuditCount() {
    try {
      const res = await LP.api.get('/api/audit?limit=1');
      const el = $('#side-audit-count');
      if (el) el.textContent = res.total;
    } catch (e) { /* ignore */ }
  }

  /* ================================================================ 导航 */
  function renderNav() {
    const meta = LP.state.meta || {};
    const nav = $('#nav');
    const modMap = Object.fromEntries((meta.modules || []).map((m) => [m.id, m]));
    nav.innerHTML = (meta.groups || []).map((g) => {
      const items = g.items.map((id) => {
        const m = id === 'home' ? { id: 'home', name: '工作台', icon: 'home', desc: '总览与快捷入口' } : modMap[id];
        if (!m) return '';
        const href = id === 'home' ? '#/home' : id === '00' ? '#/agent' : `#/m/${id}`;
        const num = id === 'home' ? '' : `<span class="nav-num">${id === '00' ? 'AI' : id}</span>`;
        return `<a class="nav-item" href="${href}" data-nav="${id}" title="${esc(m.desc || m.name)}"><span class="nav-ico">${icon(m.icon, 17)}</span><span class="nav-name">${esc(m.name)}</span>${num}</a>`;
      }).join('');
      return `<div class="nav-group"><div class="nav-group-label">${esc(g.label)}</div>${items}</div>`;
    }).join('');
  }

  function setActiveNav(id) {
    $$('#nav .nav-item').forEach((a) => a.classList.toggle('active', a.dataset.nav === id));
  }

  /* ================================================================ 路由 */
  function parseRoute() {
    const h = (location.hash || '#/home').replace(/^#\/?/, '');
    if (h === '' || h === 'home') return 'home';
    if (h === 'agent') return 'agent';
    if (h === 'm/07/travel') return '07';
    if (/^m\/08\/travel\/travel_[a-f0-9]{12}\/\d+$/.test(h)) return '08';
    const m = h.match(/^m\/(\d{2})$/);
    if (m) return LP.pages[m[1]] ? m[1] : 'home';
    return 'home';
  }

  function cleanupPage() {
    pageToken += 1;
    cleanups.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
    cleanups = [];
    LP.Charts.hideTip();
    // 断开该页面创建的所有 canvas 尺寸监听
    $$('#view canvas').forEach((c) => { if (c.__ro) { try { c.__ro.disconnect(); } catch (e) { /* ignore */ } } if (c.__raf) cancelAnimationFrame(c.__raf); });
  }

  async function router() {
    cleanupPage();
    const id = parseRoute();
    currentPageId = id;
    const view = $('#view');
    const meta = LP.state.meta || {};
    const modMap = Object.fromEntries((meta.modules || []).map((m) => [m.id, m]));
    document.body.classList.toggle('on-agent', id === 'agent');
    setActiveNav(id);
    closeDrawer();
    // 顶部栏
    const titleEl = $('#page-title'), bcEl = $('#breadcrumb');
    if (id === 'home') {
      titleEl.textContent = '工作台'; document.title = '工作台 · 直播智控台 LivePilot';
      bcEl.innerHTML = `<span>直播智控台</span><span class="bc-sep">/</span><span class="bc-cur">工作台</span>`;
    } else if (id === 'agent') {
      titleEl.textContent = '小微 · AI 智能体'; document.title = 'AI 智能体 · 直播智控台 LivePilot';
      bcEl.innerHTML = `<a href="#/home">直播智控台</a><span class="bc-sep">/</span><span>AI 大脑</span><span class="bc-sep">/</span><span class="bc-cur">智能体</span>`;
    } else {
      const m = modMap[id];
      const groups = meta.groups || [];
      let groupLabel = '';
      for (const g of groups) if (g.items.includes(id)) groupLabel = g.label;
      titleEl.textContent = m ? m.name : '页面'; document.title = `${m ? m.name : ''} · 直播智控台 LivePilot`;
      bcEl.innerHTML = `<a href="#/home">直播智控台</a><span class="bc-sep">/</span><span>${esc(groupLabel.replace(/^[一二三四五]、/, ''))}</span><span class="bc-sep">/</span><span class="bc-cur">${esc(m ? m.name : '')}</span>`;
    }
    // 渲染
    view.classList.remove('page-enter');
    view.innerHTML = '';
    view.scrollTop = 0;
    const token = pageToken;
    const ctx = {
      mod: id, meta, root: view,
      travel: location.hash.split('/').slice(3),
      get: LP.api.get, post: LP.api.post,
      call: (action, params) => LP.api.call(id, action, params),
      go: (hash) => { if (location.hash === hash) router(); else location.hash = hash; },
      onCleanup: (fn) => cleanups.push(fn),
      err: (e) => { if (e && e.cancelled) return; LP.toast((e && e.message) || '操作失败', 'error'); },
      isDead: () => token !== pageToken
    };
    if (id === 'agent') {
      renderAgentPage(view, ctx);
    } else {
      const page = LP.pages[id];
      if (!page) { view.innerHTML = `<div class="banner banner-warn">${icon('alert', 15)}<span>页面不存在</span></div>`; return; }
      // 强制重启动画
      void view.offsetWidth;
      view.classList.add('page-enter');
      try { await page.render(view, ctx); } catch (e) { console.error(e); if (token === pageToken) view.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>页面渲染失败：${esc(e.message)}</span></div>`; }
    }
    setTimeout(() => view.focus({ preventScroll: true }), 30);
  }

  /* ================================================================ 智能体页面 */
  function renderAgentPage(view, ctx) {
    view.classList.remove('page-enter');
    view.style.padding = '20px 26px 24px';
    view.innerHTML = `<div class="agent-page">
      <div class="glass agent-page-main"><div id="agent-chat-full" style="height:100%"></div></div>
      <div class="agent-page-side">
        <div class="glass side-panel spot">
          <div class="sp-title"><span class="sp-ico">${icon('zap', 15)}</span>快捷指令</div>
          <div id="ap-quick" style="display:flex;flex-direction:column;gap:2px"></div>
        </div>
        <div class="glass side-panel spot">
          <div class="sp-title"><span class="sp-ico">${icon('clock', 15)}</span>最近执行 <span class="tiny faint" style="font-weight:400;margin-left:auto">调用记录</span><button class="icon-btn" id="ap-refresh-runs" title="刷新" style="width:26px;height:26px">${icon('refresh', 14)}</button></div>
          <div id="ap-runs"><div class="loading-row" style="padding:12px 0"><span class="spinner sm"></span><span>加载中…</span></div></div>
        </div>
        <div class="glass side-panel spot">
          <div class="sp-title"><span class="sp-ico">${icon('shield', 15)}</span>能力与安全</div>
          <div class="cap-list"><ul>
            <li><span class="cl-ico">${icon('check', 13)}</span><span>可调度 <strong>01–22 号模块</strong>，一句话完成跨模块任务。</span></li>
            <li><span class="cl-ico">${icon('check', 13)}</span><span>信息不足时<strong>最多反问 3 个问题</strong>，选项优先，可跳过用默认值。</span></li>
            <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>改数据 / 发消息 / 设提醒 / 删话术 / 改授权</strong>前必须二次确认。</span></li>
            <li><span class="cl-ico">${icon('check', 13)}</span><span>生成内容命中违禁词或你的禁忌词时<strong>自动改写</strong>并提示。</span></li>
            <li><span class="cl-ico">${icon('check', 13)}</span><span>每次执行记录<strong>调用模块、参数摘要、结果与耗时</strong>，可随时追溯。</span></li>
          </ul></div>
        </div>
      </div>
    </div>`;
    const quick = $('#ap-quick');
    quick.innerHTML = LP.agent.quickPrompts.map((q) => `<button class="list-item clickable" data-prompt="${esc(q.prompt)}" style="padding:8px 8px;width:100%;text-align:left"><span class="li-ico" style="width:28px;height:28px;flex-basis:28px">${icon(q.icon, 14)}</span><span class="li-main"><span class="li-title" style="font-size:12.5px">${esc(q.title)}</span><span class="li-desc" style="font-size:11px;display:block">${esc(q.desc)}</span></span></button>`).join('');
    quick.querySelectorAll('[data-prompt]').forEach((b) => b.addEventListener('click', () => LP.agent.send(b.dataset.prompt)));
    $('#ap-refresh-runs').addEventListener('click', loadRuns);
    loadRuns();
    agentPageChat = LP.agent.mount($('#agent-chat-full'), { compact: false });
    // 每轮任务进入空闲（完成 / 中断 / 待确认 / 待回答）时刷新“最近执行”
    LP.agent.store.onIdle = loadRuns;
    ctx.onCleanup(() => {
      if (LP.agent.store.onIdle === loadRuns) LP.agent.store.onIdle = null;
      LP.agent.store.views.delete(agentPageChat);
      agentPageChat = null;
      view.style.padding = '';
    });
    // 从其他页面带指令跳转
    if (LP.pendingPrompt) {
      const p = LP.pendingPrompt; LP.pendingPrompt = null;
      setTimeout(() => LP.agent.send(p), 260);
    }
  }

  async function loadRuns() {
    const holder = $('#ap-runs'); if (!holder) return;
    try {
      const res = await LP.api.listRuns();
      const items = (res.items || []).slice(0, 8);
      if (!holder.isConnected) return;
      holder.innerHTML = items.length ? items.map((r) => `<button class="rec-run" data-run-id="${esc(r.id)}">
          <div class="rr-text">${esc(r.userText)}</div>
          <div class="rr-meta"><span class="pill ${r.status === 'done' ? 'pill-ok' : r.status === 'error' ? 'pill-danger' : 'pill-warn'}" style="height:18px;font-size:10px">${r.status === 'done' ? '已完成' : r.status === 'error' ? '失败' : r.status === 'awaiting_confirm' ? '待确认' : r.status === 'awaiting_question' ? '待回答' : '已中断'}</span><span>${esc(r.intentLabel)}</span><span>· ${(r.plan || []).length} 步</span><span>· ${LP.timeAgo(r.time)}</span></div>
        </button>`).join('') : '<div class="tiny faint" style="padding:8px 4px">还没有执行记录，试着让小微准备一场直播吧。</div>';
      holder.querySelectorAll('[data-run-id]').forEach((b) => b.addEventListener('click', () => LP.openRunTrace(b.dataset.runId)));
    } catch (e) { holder.innerHTML = `<div class="tiny faint">加载失败：${esc(e.message)}</div>`; }
  }

  /* ================================================================ 抽屉 / 悬浮入口 */
  function openDrawer() {
    const drawer = $('#agent-drawer');
    if (LP.state.currentPage === 'agent' || currentPageId === 'agent') { const input = $('#agent-chat-full .chat-input'); if (input) input.focus(); return; }
    if (!drawerView) drawerView = LP.agent.mount($('#drawer-chat'), { compact: true });
    drawer.classList.add('open'); $('#agent-drawer-mask').classList.add('show'); drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    setTimeout(() => { const input = $('#drawer-chat .chat-input'); if (input) input.focus(); }, 380);
  }
  function closeDrawer() {
    const drawer = $('#agent-drawer'); if (!drawer) return;
    drawer.classList.remove('open'); $('#agent-drawer-mask').classList.remove('show'); drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
  }

  LP.goAgent = function (prompt) {
    closeDrawer();
    if (currentPageId === 'agent') { if (prompt) LP.agent.send(prompt); return; }
    if (prompt) LP.pendingPrompt = prompt;
    if (location.hash === '#/agent') router(); else location.hash = '#/agent';
  };

  /* ================================================================ 调用记录弹窗 */
  LP.openRunTrace = async function (runId) {
    let run;
    try { run = await LP.api.getRun(runId); } catch (e) { LP.toast(e.message || '加载调用记录失败', 'error'); return; }
    const statusText = { done: '已完成', error: '执行失败', cancelled: '已中断', awaiting_confirm: '等待确认', awaiting_question: '等待回答', running: '执行中', expired: '已过期' };
    const plan = (run.plan || []).map((s, i) => `<div class="trace-step">
        <span class="ts-idx">${i + 1}</span>
        <div class="ts-main"><div class="row" style="gap:6px"><strong style="font-size:12.5px">${esc(s.title)}</strong><span class="step-mod">${esc(s.module)} ${esc(s.moduleName)}</span>${s.risk ? LP.riskBadge(s.risk) : ''}</div><div class="ts-sum">${esc(s.summary || '未执行')}</div></div>
        <span class="pill ${s.status === 'done' ? 'pill-ok' : s.status === 'error' ? 'pill-danger' : s.status === 'skipped' ? 'pill-warn' : 'pill-muted'}" style="height:20px;font-size:10.5px">${s.status === 'done' ? '完成' : s.status === 'error' ? '失败' : s.status === 'skipped' ? '跳过' : s.status === 'waiting' ? '待确认' : '未执行'}</span>
        <span class="tiny mono faint">${s.durationMs ? (s.durationMs + 'ms') : ''}</span>
      </div>`).join('');
    const calls = (run.calls || []).map((c) => `<tr><td><span class="step-mod">${esc(c.module)} ${esc(c.moduleName || '')}</span></td><td class="mono" style="font-size:11.5px">${esc(c.action)}</td><td style="max-width:220px"><div class="rc-mono-pre" style="padding:5px 7px;font-size:10.5px;max-height:64px;overflow:auto">${esc(JSON.stringify(c.params || {}))}</div></td><td><span class="pill ${c.status === 'ok' ? 'pill-ok' : 'pill-danger'}" style="height:20px;font-size:10.5px">${c.status === 'ok' ? '成功' : '失败'}</span></td><td class="mono tiny">${c.durationMs}ms</td></tr>`).join('');
    const corr = (run.corrections || []).map((c) => `<div class="extra-line extra-correct" style="margin-bottom:6px"><span class="ex-ico">${icon('shield', 13)}</span><div>步骤 ${esc(c.stepId || '')} 自动改写：${(c.changes || []).map((x) => `<span class="extra-change"><span class="from">${esc(x.from)}</span>→<span class="to">${esc(x.to)}</span></span>`).join(' ')}</div></div>`).join('');
    const body = document.createElement('div');
    body.innerHTML = `<div class="stack" style="gap:14px">
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <span class="pill pill-brand">${esc(run.intentLabel || '智能任务')}</span>
        <span class="pill ${run.status === 'done' ? 'pill-ok' : run.status === 'error' ? 'pill-danger' : 'pill-warn'}">${esc(statusText[run.status] || run.status)}</span>
        <span class="tiny faint">${LP.fmtTime(run.time, true)} · 耗时 ${((run.durationMs || 0) / 1000).toFixed(1)}s</span>
        <span class="tiny faint mono" style="margin-left:auto">${esc(run.id || '')}</span>
      </div>
      <div class="rc-mono-pre" style="color:#e9ecff">${esc(run.userText || '')}</div>
      ${corr ? `<div><div class="section-title"><span class="st-bar"></span>自我修正记录</div>${corr}</div>` : ''}
      <div><div class="section-title"><span class="st-bar"></span>任务拆解与步骤</div><div class="trace-plan">${plan || '<div class="tiny faint">该任务没有拆解出步骤</div>'}</div></div>
      <div><div class="section-title"><span class="st-bar"></span>模块接口调用（${(run.calls || []).length} 次）</div>
        ${calls ? `<div class="table-wrap"><table class="table table-compact"><thead><tr><th>模块</th><th>接口</th><th>参数摘要</th><th>结果</th><th>耗时</th></tr></thead><tbody>${calls}</tbody></table></div>` : '<div class="tiny faint">暂无接口调用记录</div>'}
      </div>
      <div class="tiny faint">记录已持久化到本机 data/db.json（最新 60 条），同时在调用审计中留痕；参数中的敏感字段已自动脱敏。</div>
    </div>`;
    LP.modal({
      title: icon('list', 18) + ' 调用记录', bodyEl: body, size: 'wide',
      actions: [{ label: '复制记录 JSON', variant: 'ghost', onClick: (close) => { LP.copyText(JSON.stringify(run, null, 2)); } }, { label: '关闭', variant: 'primary' }]
    });
  };

  /* ================================================================ 命令面板 */
  function paletteItems() {
    const meta = LP.state.meta || {};
    const mods = (meta.modules || []).map((m) => ({ kind: '模块', ico: m.icon, title: `${m.id === '00' ? '' : m.id + ' '}${m.name}`, desc: m.desc || '', act: () => { location.hash = m.id === '00' ? '#/agent' : `#/m/${m.id}`; } }));
    const prompts = LP.agent.quickPrompts.map((q) => ({ kind: '指令', ico: q.icon, title: q.title, desc: q.prompt, act: () => LP.goAgent(q.prompt) }));
    return [mods[0], ...prompts.slice(0, 3), ...mods.slice(1)];
  }
  function openPalette() {
    paletteState.open = true; paletteState.sel = 0;
    const el = $('#palette'); el.hidden = false;
    const input = $('#palette-input'); input.value = ''; renderPalette('');
    setTimeout(() => input.focus(), 40);
  }
  function closePalette() { paletteState.open = false; $('#palette').hidden = true; }
  function renderPalette(q) {
    const query = q.trim().toLowerCase();
    const base = paletteItems();
    let items = base.filter((it) => !query || it.title.toLowerCase().includes(query) || it.desc.toLowerCase().includes(query));
    if (query) items.push({ kind: '问小微', ico: 'sparkles', title: `让小微执行：${q.trim()}`, desc: '发送给 AI 智能体处理', act: () => LP.goAgent(q.trim()) });
    if (!paletteState.open && !query) paletteState.open = true;
    paletteState.items = items.slice(0, 12); paletteState.sel = 0;
    const list = $('#palette-list');
    list.innerHTML = paletteState.items.length ? paletteState.items.map((it, i) => `<div class="palette-item${i === 0 ? ' sel' : ''}" data-idx="${i}"><span class="pi-ico">${icon(it.ico, 15)}</span><span class="pi-main"><span class="pi-title" style="display:block">${esc(it.title)}</span><span class="pi-desc" style="display:block">${esc(it.desc)}</span></span><span class="pi-kind">${esc(it.kind)}</span></div>`).join('') : '<div class="palette-empty">没有匹配的模块或指令，按 Enter 直接交给小微处理</div>';
    list.querySelectorAll('.palette-item').forEach((el) => {
      el.addEventListener('mousemove', () => { if (+el.dataset.idx !== paletteState.sel) { paletteState.sel = +el.dataset.idx; highlightPalette(); } });
      el.addEventListener('click', () => runPalette(+el.dataset.idx));
    });
  }
  function highlightPalette() {
    $$('#palette-list .palette-item').forEach((el) => el.classList.toggle('sel', +el.dataset.idx === paletteState.sel));
    const sel = $('#palette-list .palette-item.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
  function runPalette(idx) {
    const it = paletteState.items[idx]; if (!it) {
      const q = $('#palette-input').value.trim(); if (q) { closePalette(); LP.goAgent(q); }
      return;
    }
    closePalette(); it.act();
  }
  function bindPalette() {
    const input = $('#palette-input');
    input.addEventListener('input', () => renderPalette(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteState.sel = Math.min(paletteState.items.length - 1, paletteState.sel + 1); highlightPalette(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); paletteState.sel = Math.max(0, paletteState.sel - 1); highlightPalette(); }
      else if (e.key === 'Enter') { e.preventDefault(); runPalette(paletteState.sel); }
      else if (e.key === 'Escape') { closePalette(); }
    });
    $('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') closePalette(); });
  }

  /* ================================================================ 全局绑定 */
  function bindChrome() {
    // 侧栏移动端
    const sidebar = $('#sidebar'), mask = $('#sidebar-mask');
    const closeSide = () => { sidebar.classList.remove('open'); mask.classList.remove('show'); };
    $('#menu-toggle').innerHTML = icon('menu', 20);
    $('#menu-toggle').addEventListener('click', () => { sidebar.classList.toggle('open'); mask.classList.toggle('show'); });
    mask.addEventListener('click', closeSide);
    $('#nav').addEventListener('click', (e) => { if (e.target.closest('.nav-item')) closeSide(); });
    // 顶栏图标
    $('#palette-btn .ts-icon').innerHTML = icon('search', 15);
    $('#palette-btn').addEventListener('click', openPalette);
    $('#fab-agent .fab-icon').innerHTML = icon('sparkles', 19);
    $('#fab-agent').addEventListener('click', openDrawer);
    $('#drawer-close').innerHTML = icon('x', 18);
    $('#drawer-expand').innerHTML = icon('maximize', 16);
    $('#drawer-new').innerHTML = icon('plus', 16);
    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#agent-drawer-mask').addEventListener('click', closeDrawer);
    $('#drawer-expand').addEventListener('click', () => { closeDrawer(); if (currentPageId !== 'agent') location.hash = '#/agent'; else { const i = $('#agent-chat-full .chat-input'); if (i) i.focus(); } });
    $('#drawer-new').addEventListener('click', () => { LP.agent.reset(); LP.toast('已开始新对话', 'info'); });
    $('#account-chip').addEventListener('click', () => { LP.toast('当前为本机单用户模式：美妆研究所 · 主账号', 'info'); });
    bindPalette();
    // 全局键盘
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (paletteState.open) closePalette(); else openPalette(); }
      else if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); if (currentPageId === 'agent') { const i = $('#agent-chat-full .chat-input'); if (i) i.focus(); } else openDrawer(); }
      else if (e.key === 'Escape') { if (paletteState.open) closePalette(); else if ($('#agent-drawer').classList.contains('open')) closeDrawer(); }
    });
  }

  /* ================================================================ 背景粒子 */
  function initParticles() {
    const canvas = $('#bg-particles'); if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1, parts = [], raf = 0;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const COLORS = ['129,140,248', '167,139,250', '34,211,238', '244,114,182'];
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(18, Math.min(46, Math.round((w * h) / 46000)));
      parts = Array.from({ length: count }).map(() => ({
        x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.22, vy: (Math.random() - 0.5) * 0.22,
        r: 0.8 + Math.random() * 1.7, c: COLORS[Math.floor(Math.random() * COLORS.length)], a: 0.3 + Math.random() * 0.5
      }));
      if (reduced) draw();
    }
    function draw() {
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.c},${p.a})`; ctx.fill();
        for (let j = i + 1; j < parts.length; j++) {
          const q = parts[j]; const dx = p.x - q.x, dy = p.y - q.y; const d2 = dx * dx + dy * dy;
          if (d2 < 120 * 120) {
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(129,140,248,${0.1 * (1 - Math.sqrt(d2) / 120)})`; ctx.lineWidth = 0.7; ctx.stroke();
          }
        }
      }
    }
    function tick() {
      if (!document.hidden) {
        for (const p of parts) {
          p.x += p.vx; p.y += p.vy;
          if (p.x < -10) p.x = w + 10; if (p.x > w + 10) p.x = -10;
          if (p.y < -10) p.y = h + 10; if (p.y > h + 10) p.y = -10;
        }
        draw();
      }
      raf = requestAnimationFrame(tick);
    }
    resize();
    window.addEventListener('resize', LP.debounce(resize, 200));
    if (!reduced) raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduced && !raf) raf = requestAnimationFrame(tick); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
