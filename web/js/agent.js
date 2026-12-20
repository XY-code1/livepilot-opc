/* 智能体共享状态 + 对话界面（页面 / 抽屉共用） */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;

  const QUICK = [
    { icon: 'sparkles', title: '准备一场直播', desc: '排品 → 脚本 → 话术 → 预热 → 提醒', prompt: '帮我准备明天晚8点的美妆专场' },
    { icon: 'message', title: '生成逼单话术', desc: '反问商品与环节，自动查违禁词', prompt: '生成一套逼单话术' },
    { icon: 'trendDown', title: '分析掉量原因', desc: '曲线 + 弹幕 + 复盘，定位掉人时段', prompt: '分析昨天直播为什么掉人' },
    { icon: 'shield', title: '违禁词检测改写', desc: '标注极限词并一键替换', prompt: '检查一下这段话有没有违禁词：“全网最低，效果最好，绝对正品”' },
    { icon: 'calendar', title: '生成周报', desc: '周期汇总与环比对比', prompt: '生成本周周报' },
    { icon: 'video', title: '高光转短视频', desc: '选题 → 38 秒脚本 → 发布建议', prompt: '把高光生成短视频脚本' }
  ];
  const QUICK_ROW = ['帮我准备明天晚8点的美妆专场', '生成一套逼单话术', '分析昨天直播为什么掉人', '生成本周周报', '自动识别高光时刻'];

  const store = LP.agentStore = {
    messages: [],
    active: null,
    busy: false,
    views: new Set(),
    notify() { this.views.forEach((v) => v.schedule()); }
  };

  function newAssistant() {
    return {
      role: 'assistant', id: LP.uid('a'), runId: null, time: Date.now(), intentLabel: '', plan: [], steps: {}, stepOrder: [],
      extras: [], cards: [], text: '', suggestions: [], question: null, confirm: null, status: 'starting', error: null,
      durationMs: 0, streaming: true, _qsel: {}
    };
  }

  /* ---------------- 事件归约 ---------------- */
  function ensureStep(msg, ev) {
    if (!msg.steps[ev.stepId]) {
      msg.steps[ev.stepId] = { id: ev.stepId, title: ev.title || '', module: ev.module || '', moduleName: ev.moduleName || '', action: ev.action || '', risk: ev.risk || '低', status: 'pending', summary: '', durationMs: 0, confirm: false };
      if (!msg.stepOrder.includes(ev.stepId)) msg.stepOrder.push(ev.stepId);
    }
    return msg.steps[ev.stepId];
  }

  function applyEvent(msg, ev) {
    if (!ev || !ev.type) return;
    switch (ev.type) {
      case 'run_start':
        msg.runId = ev.runId; msg.intentLabel = ev.intentLabel || ''; msg.status = 'running'; msg.streaming = true;
        break;
      case 'plan':
        msg.plan = ev.steps || []; msg.stepOrder = [];
        msg.plan.forEach((s) => {
          msg.steps[s.id] = { id: s.id, title: s.title, module: s.module, moduleName: s.moduleName, action: s.action, risk: s.risk || '低', confirm: Boolean(s.confirm), status: 'pending', summary: '', durationMs: 0 };
          msg.stepOrder.push(s.id);
        });
        break;
      case 'step_start': {
        const st = ensureStep(msg, ev); st.status = 'running'; msg.activeStep = ev.stepId;
        break;
      }
      case 'step_done': {
        const st = ensureStep(msg, ev); st.status = ev.status || 'done'; st.summary = ev.summary || ''; st.durationMs = ev.durationMs || 0;
        if (msg.activeStep === ev.stepId) msg.activeStep = null;
        if (ev.status === 'skipped' && msg.confirm && msg.confirm.decision === false) { /* 已由确认卡体现 */ }
        (ev.cards || []).forEach((card, i) => { msg.cards.push(Object.assign({ _key: ev.stepId + ':' + i + ':' + msg.cards.length }, card)); });
        break;
      }
      case 'retry':
        msg.extras.push({ id: LP.uid('x'), type: 'retry', text: `第 ${ev.attempt} 次重试：${ev.reason || '结果校验未通过，正在调整条件重试'}` });
        break;
      case 'self_correct':
        msg.extras.push({ id: LP.uid('x'), type: 'correct', text: ev.message || '检测到违禁词，已自动改写', changes: ev.changes || [] });
        break;
      case 'memory_hint':
        msg.extras.push({ id: LP.uid('x'), type: 'memory', text: ev.text || '' });
        break;
      case 'question':
        msg.question = { runId: ev.runId, questions: ev.questions || [], applied: null, submitting: false, stale: false };
        msg.status = 'awaiting_question';
        break;
      case 'answers_applied':
        if (msg.question) msg.question.applied = ev.answers || [];
        msg.status = 'running';
        break;
      case 'confirm':
        msg.confirm = { runId: ev.runId, confirmId: ev.confirmId, stepId: ev.stepId, title: ev.title, summary: ev.summary, risk: ev.risk, module: ev.module, moduleName: ev.moduleName, action: ev.action, decision: null, submitting: false, stale: false };
        msg.status = 'awaiting_confirm';
        break;
      case 'confirm_result':
        if (msg.confirm) msg.confirm.decision = Boolean(ev.approved);
        msg.status = Boolean(ev.approved) ? 'running' : 'running';
        break;
      case 'text':
        msg.text = ev.text || '';
        break;
      case 'suggestions':
        msg.suggestions = ev.items || [];
        break;
      case 'error':
        msg.error = ev.message || '执行失败'; msg.status = 'error'; msg.streaming = false;
        break;
      case 'done':
        msg.status = ev.status || 'done'; msg.streaming = false; msg.durationMs = ev.durationMs || 0;
        break;
      default: break;
    }
    store.notify();
  }

  /* ---------------- 动作 ---------------- */
  function goIdle() {
    store.busy = false;
    store.notify();
    if (typeof store.onIdle === 'function') { try { store.onIdle(); } catch (e) { /* ignore */ } }
  }

  function markStale(msg) {
    if (msg && msg.question && !msg.question.applied && !msg.question.stale) {
      msg.question.stale = true;
      if (msg.runId) LP.api.stop(msg.runId).catch(() => {});
    }
    if (msg && msg.confirm && msg.confirm.decision === null && !msg.confirm.stale) {
      msg.confirm.stale = true;
      if (msg.runId) LP.api.stop(msg.runId).catch(() => {});
    }
  }

  async function send(textRaw) {
    const text = String(textRaw || '').trim();
    if (!text) return;
    if (store.busy) { LP.toast('小微正在执行任务，可先点击停止按钮', 'info'); return; }
    const prev = store.messages[store.messages.length - 1];
    if (prev && prev.role === 'assistant' && (prev.status === 'awaiting_question' || prev.status === 'awaiting_confirm')) {
      markStale(prev);
      if (prev.status === 'awaiting_question' || prev.status === 'awaiting_confirm') prev.status = 'cancelled';
    }
    store.messages.push({ role: 'user', id: LP.uid('u'), text, time: Date.now() });
    const msg = newAssistant();
    store.messages.push(msg);
    store.busy = true;
    const controller = new AbortController();
    store.active = { msg, controller };
    store.notify();
    try {
      await LP.api.stream('/api/agent/message', { text }, (ev) => applyEvent(msg, ev), controller.signal);
    } catch (e) {
      if (!e || e.name !== 'AbortError') { applyEvent(msg, { type: 'error', message: e.message || '请求失败' }); applyEvent(msg, { type: 'done', status: 'error' }); }
    }
    if (store.active && store.active.msg === msg) store.active = null;
    msg.streaming = false;
    goIdle();
  }

  async function answer(msg, answers) {
    if (store.busy) { LP.toast('小微正在执行任务，请稍候', 'info'); return; }
    const q = msg.question; if (!q || q.applied || q.stale || q.submitting) return;
    q.submitting = true; msg.status = 'running'; msg.streaming = true;
    store.busy = true; const controller = new AbortController(); store.active = { msg, controller };
    store.notify();
    try {
      await LP.api.stream('/api/agent/answer', { runId: q.runId, answers }, (ev) => applyEvent(msg, ev), controller.signal);
    } catch (e) {
      if (!e || e.name !== 'AbortError') { q.submitting = false; applyEvent(msg, { type: 'error', message: e.message || '提交回答失败' }); }
    }
    q.submitting = false;
    if (store.active && store.active.msg === msg) store.active = null;
    msg.streaming = false;
    goIdle();
  }

  async function confirmAction(msg, approved) {
    if (store.busy) { LP.toast('小微正在执行任务，请稍候', 'info'); return; }
    const c = msg.confirm; if (!c || c.decision !== null || c.stale || c.submitting) return;
    c.submitting = true; c.decision = Boolean(approved); msg.status = 'running'; msg.streaming = true;
    store.busy = true; const controller = new AbortController(); store.active = { msg, controller };
    store.notify();
    try {
      await LP.api.stream('/api/agent/confirm', { runId: c.runId, confirmId: c.confirmId, approved: Boolean(approved) }, (ev) => applyEvent(msg, ev), controller.signal);
    } catch (e) {
      if (!e || e.name !== 'AbortError') { c.decision = null; c.submitting = false; applyEvent(msg, { type: 'error', message: e.message || '确认提交失败' }); }
    }
    c.submitting = false;
    if (store.active && store.active.msg === msg) store.active = null;
    msg.streaming = false;
    goIdle();
  }

  async function stop() {
    const a = store.active;
    if (!a) return;
    const msg = a.msg;
    try { if (msg.runId) await LP.api.stop(msg.runId); } catch (e) { /* ignore */ }
    try { a.controller.abort(); } catch (e) { /* ignore */ }
    msg.status = 'cancelled'; msg.streaming = false;
    if (!msg.text) msg.text = '已中断当前任务。已完成的步骤结果会保留，你可以继续发送新指令或追加要求。';
    // 未执行的步骤标记为 skipped
    msg.stepOrder.forEach((id) => { const s = msg.steps[id]; if (s && (s.status === 'pending' || s.status === 'running' || s.status === 'waiting')) { s.status = 'skipped'; s.summary = s.summary || '因中断未执行'; } });
    if (msg.confirm && msg.confirm.decision === null) { msg.confirm.decision = false; msg.confirm.stale = true; }
    if (msg.question && !msg.question.applied) { msg.question.stale = true; }
    if (store.active && store.active.msg === msg) store.active = null;
    goIdle();
  }

  function reset() {
    if (store.busy) stop();
    store.messages.length = 0;
    store.active = null;
    store.notify();
  }

  /* ---------------- 视图 ---------------- */
  const STATUS_LABEL = { starting: '连接中', running: '执行中', done: '已完成', awaiting_question: '等待回答', awaiting_confirm: '等待确认', error: '执行失败', cancelled: '已中断' };

  function stepsHTML(msg) {
    const total = msg.stepOrder.length;
    const done = msg.stepOrder.filter((id) => msg.steps[id].status === 'done').length;
    const corrected = msg.extras.filter((e) => e.type === 'correct').length;
    const running = msg.streaming || msg.status === 'running';
    const rows = msg.stepOrder.map((id, i) => {
      const s = msg.steps[id];
      let dot;
      if (s.status === 'running') dot = '<span class="spinner"></span>';
      else if (s.status === 'done') dot = icon('check', 12);
      else if (s.status === 'error') dot = icon('x', 12);
      else if (s.status === 'skipped') dot = icon('chevronRight', 12);
      else if (s.status === 'waiting') dot = icon('clock', 12);
      else dot = `<span class="mono" style="font-size:9.5px">${i + 1}</span>`;
      return `<div class="step ${s.status}" data-step="${esc(id)}">
        <div class="step-dot">${dot}</div>
        <div class="step-main">
          <div class="step-line1"><span class="step-title">${esc(s.title)}</span><span class="step-mod">${esc(s.module)} ${esc(s.moduleName)}</span>${s.confirm ? `<span class="risk-badge risk-高">需确认</span>` : ''}${s.status === 'running' ? '<span class="pill pill-brand" style="height:18px;font-size:10px">调用中</span>' : ''}</div>
          ${s.summary ? `<div class="step-sum">${esc(s.summary)}</div>` : (s.status === 'running' ? '<div class="step-sum">正在调用模块接口…</div>' : '')}
        </div>
      </div>`;
    }).join('');
    return `<div class="steps-head"><span class="sh-ico">${icon('list', 13)}</span><span>执行计划</span><span>· ${done}/${total} 步完成${corrected ? ` · 已自动修正 ${corrected} 处` : ''}</span><span class="sh-count">${running ? '执行中' : (msg.status === 'done' ? '已完成' : msg.status === 'cancelled' ? '已中断' : msg.status === 'awaiting_confirm' ? '等待确认' : msg.status === 'awaiting_question' ? '等待回答' : msg.status === 'error' ? '异常' : '')}</span></div><div class="steps">${rows}</div>`;
  }

  function extrasHTML(msg) {
    return msg.extras.map((e) => {
      if (e.type === 'correct') {
        const ch = (e.changes || []).map((c) => `<span class="extra-change"><span class="from">${esc(c.from)}</span>→<span class="to">${esc(c.to)}</span></span>`).join('');
        return `<div class="extra-line extra-correct"><span class="ex-ico">${icon('shield', 13)}</span><div><div>${esc(e.text)}</div>${ch ? `<div class="extra-changes">${ch}</div>` : ''}</div></div>`;
      }
      if (e.type === 'memory') return `<div class="extra-line extra-memory"><span class="ex-ico">${icon('brain', 13)}</span><div>${esc(e.text)}</div></div>`;
      return `<div class="extra-line extra-retry"><span class="ex-ico">${icon('refresh', 13)}</span><div>${esc(e.text)}</div></div>`;
    }).join('');
  }

  function questionHTML(msg) {
    const q = msg.question; if (!q) return '';
    const disabled = q.submitting ? ' disabled' : '';
    const applied = q.applied;
    const qs = q.questions.map((item, qi) => {
      const sel = (msg._qsel || {})[item.id];
      const opts = item.options.map((o) => `<button class="ask-opt${String(sel) === String(o.value) ? ' sel' : ''}" data-qi="${qi}" data-val="${esc(o.value)}"${disabled}>${esc(o.label)}${o.desc ? `<span class="opt-desc">${esc(o.desc)}</span>` : ''}</button>`).join('');
      return `<div class="ask-q" data-qid="${esc(item.id)}"><div class="ask-q-text">${esc(item.text)}</div><div class="ask-q-opts">${opts}</div></div>`;
    }).join('');
    let foot;
    if (applied) foot = `<div class="ask-answered">${applied.map((a) => `<span class="pill pill-ok">${icon('check', 11)}${esc(a.label)}</span>`).join('')}</div>`;
    else if (q.stale) foot = `<div class="ask-foot"><span class="ask-tip">已发起新任务，本问题已失效</span></div>`;
    else if (q.submitting) foot = `<div class="ask-foot"><span class="ask-tip"><span class="spinner sm" style="display:inline-block;vertical-align:-2px"></span> 正在提交回答…</span></div>`;
    else foot = `<div class="ask-foot"><span class="ask-tip">最多 3 个问题 · 不选也可以，直接确认将使用默认值</span><div class="row" style="gap:6px"><button class="btn btn-ghost btn-sm ask-default">用默认值</button><button class="btn btn-primary btn-sm ask-submit">${icon('check', 14)}确认回答</button></div></div>`;
    if (applied) {
      return `<div class="ask-card" style="border-color:rgba(146,160,255,.2);background:rgba(255,255,255,.025)"><div class="ask-head" style="color:var(--text-2)">${icon('help', 14)} 已确认的信息 <span class="ask-count">${q.questions.length} 个问题</span></div>${q.questions.map((item) => `<div class="ask-q" style="margin-bottom:2px"><div class="ask-q-text" style="font-weight:500;color:var(--text-2);margin-bottom:0">${esc(item.text)}</div></div>`).join('')}${foot}</div>`;
    }
    return `<div class="ask-card"><div class="ask-head">${icon('help', 14)} 需要你确认几个信息 <span class="ask-count">${q.questions.length} 个问题</span></div>${qs}${foot}</div>`;
  }

  function confirmHTML(msg) {
    const c = msg.confirm; if (!c) return '';
    const decided = c.decision !== null;
    const disabled = decided || c.stale || c.submitting ? ' disabled' : '';
    let actions = '';
    if (!decided && !c.stale) {
      actions = `<div class="cfm-actions"><button class="btn btn-ghost btn-sm cfm-cancel"${disabled}>取消，跳过此步</button><button class="btn btn-primary btn-sm cfm-ok"${disabled}>${c.submitting ? '<span class="spinner sm"></span>' : icon('shield', 14)}确认执行</button></div>`;
    }
    const result = c.stale ? '已失效（发起了新任务）' : c.decision === true ? '已确认执行' : c.decision === false ? '已取消，该步骤已跳过' : '';
    return `<div class="cfm-card"><div class="cfm-head"><span class="cfm-ico">${icon('alert', 16)}</span><span class="cfm-title">${esc(c.title)}</span><span class="risk-badge risk-${esc(c.risk || '高')}">${esc(c.risk || '高')}风险</span><span class="pill pill-muted">模块 ${esc(c.module)} ${esc(c.moduleName || '')}</span></div>
      <div class="cfm-desc">${esc(c.summary || '')}</div>${actions}${result ? `<div class="cfm-result">${result}</div>` : ''}</div>`;
  }

  function suggestionsHTML(msg) {
    const list = msg.suggestions || [];
    if (!list.length) return '';
    const dis = store.busy ? ' disabled' : '';
    return `<div class="ag-sugg">${list.map((s) => `<button class="sugg-chip" data-suggest="${esc(s)}"${dis}>${icon('arrowRight', 13)}${esc(s)}</button>`).join('')}</div>`;
  }

  function stepTextForStatus(msg) {
    const map = { running: '执行中', done: '已完成', error: '失败', cancelled: '已中断' };
    return map[msg.status] || '';
  }

  function createView(container, opts) {
    const compact = Boolean(opts && opts.compact);
    container.innerHTML = `<div class="chat">
      <div class="chat-scroll"></div>
      <div class="chat-input-wrap">
        <div class="chat-quick-row"></div>
        <div class="chat-input-box">
          <textarea class="chat-input" rows="1" placeholder="告诉小微你想完成什么，例如：帮我准备明天晚8点的美妆专场"></textarea>
          <div class="chat-btns">
            <button class="chat-ibtn mic" title="语音输入" aria-label="语音输入">${icon('mic', 18)}</button>
            <button class="chat-send" title="发送（Enter）" aria-label="发送">${icon('send', 17)}</button>
          </div>
        </div>
        <div class="chat-hint"><span><kbd>Enter</kbd> 发送 · <kbd>Shift</kbd>+<kbd>Enter</kbd> 换行</span><span>${icon('shield', 11)} 高风险操作会先向你确认</span></div>
      </div>
    </div>`;
    const root = container.querySelector('.chat');
    const scroll = container.querySelector('.chat-scroll');
    const input = container.querySelector('.chat-input');
    const sendBtn = container.querySelector('.chat-send');
    const micBtn = container.querySelector('.chat-ibtn.mic');
    const quickRow = container.querySelector('.chat-quick-row');
    quickRow.innerHTML = QUICK_ROW.map((p) => `<button class="chip chip-sm" data-suggest="${esc(p)}">${icon('zap', 12)}${esc(p)}</button>`).join('');

    /* 空状态 */
    const emptyEl = document.createElement('div');
    emptyEl.className = 'chat-empty';
    emptyEl.innerHTML = `<span class="orb"></span>
      <h3>你好，我是小微 <span class="text-grad">你的直播运营智能体</span></h3>
      <p>一句话调度 22 个模块：准备专场、生成话术、分析掉量、复盘诊断、粉丝运营……改数据、发消息、设提醒之前，我都会先向你确认。</p>
      <div class="quick-grid">${QUICK.map((q) => `<button class="quick-card" data-suggest="${esc(q.prompt)}"><span class="qc-ico">${icon(q.icon, 15)}</span><span class="qc-main"><span class="qc-title">${esc(q.title)}</span><span class="qc-desc" style="display:block">${esc(q.desc)}</span></span></button>`).join('')}</div>`;

    const view = { container, root, scroll, input, sendBtn, compact, map: new Map(), emptyEl, atBottom: true, raf: 0 };
    view.schedule = function () {
      if (view.raf) return;
      view.raf = requestAnimationFrame(() => { view.raf = 0; sync(view); });
    };

    /* 滚动监听 */
    let scrollTick = null;
    scroll.addEventListener('scroll', () => {
      clearTimeout(scrollTick);
      scrollTick = setTimeout(() => { view.atBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 120; }, 80);
    }, { passive: true });

    /* 输入 */
    function autoGrow() { input.style.height = 'auto'; input.style.height = Math.min(128, input.scrollHeight) + 'px'; }
    function updateSendBtn() {
      if (store.busy) {
        sendBtn.classList.add('stop'); sendBtn.disabled = false; sendBtn.title = '停止任务'; sendBtn.innerHTML = icon('stop', 15);
      } else {
        sendBtn.classList.remove('stop'); sendBtn.title = '发送（Enter）'; sendBtn.innerHTML = icon('send', 17);
        sendBtn.disabled = !input.value.trim();
      }
      quickRow.querySelectorAll('button').forEach((b) => { b.disabled = store.busy; });
    }
    view.updateSendBtn = updateSendBtn;
    input.addEventListener('input', () => { autoGrow(); updateSendBtn(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (store.busy) return;
        const t = input.value.trim();
        if (!t) return;
        input.value = ''; autoGrow(); updateSendBtn();
        send(t);
      }
    });
    sendBtn.addEventListener('click', () => {
      if (store.busy) { stop(); return; }
      const t = input.value.trim();
      if (!t) return;
      input.value = ''; autoGrow(); updateSendBtn();
      send(t);
    });

    /* 语音输入 */
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null; let listening = false;
    micBtn.addEventListener('click', () => {
      if (!SR) { LP.toast('当前浏览器不支持语音输入，推荐使用 Chrome / Edge', 'info'); return; }
      if (listening) { try { rec && rec.stop(); } catch (e) { /* ignore */ } return; }
      try {
        rec = new SR(); rec.lang = 'zh-CN'; rec.interimResults = true; rec.continuous = false;
        rec.onstart = () => { listening = true; micBtn.classList.add('listening'); };
        rec.onresult = (e) => {
          let t = '';
          for (let i = e.resultIndex; i < e.results.length; i++) t += e.results[i][0].transcript;
          input.value = t; autoGrow(); updateSendBtn();
        };
        rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') LP.toast('语音识别失败：' + (e.error || '未知错误'), 'warn'); };
        rec.onend = () => { listening = false; micBtn.classList.remove('listening'); };
        rec.start();
      } catch (e) { LP.toast('无法启动语音识别', 'warn'); }
    });

    /* 事件委托 */
    view.root.addEventListener('click', (e) => {
      const sug = e.target.closest('[data-suggest]');
      if (sug) {
        if (sug.disabled) return;
        const text = sug.dataset.suggest;
        const msgEl = sug.closest('.msg');
        const msgId = msgEl && msgEl.dataset.msg;
        const asst = msgId ? store.messages.find((m) => m.id === msgId) : null;
        if (sug.closest('.ag-sugg') && asst) { markStale(asst); if (asst.status === 'awaiting_question' || asst.status === 'awaiting_confirm') asst.status = 'cancelled'; }
        // 把当前视图输入框清空并发送
        input.value = ''; autoGrow(); updateSendBtn();
        send(text);
        return;
      }
      const copyTalk = e.target.closest('[data-copy-talk]');
      if (copyTalk) {
        const talk = copyTalk.closest('.rc-talk'); const t = talk && talk.querySelector('.rc-talk-text');
        if (t) LP.copyText(t.innerText, copyTalk);
        return;
      }
      const copyPromo = e.target.closest('[data-copy-promo]');
      if (copyPromo) {
        const talk = copyPromo.closest('.rc-talk'); const t = talk && talk.querySelector('.rc-talk-text');
        if (t) LP.copyText(t.innerText, copyPromo);
        return;
      }
      const opt = e.target.closest('.ask-opt');
      if (opt && !opt.disabled) {
        const qEl = opt.closest('.ask-q'); const msgEl = opt.closest('.msg');
        const msg = msgEl && store.messages.find((m) => m.id === msgEl.dataset.msg);
        if (!msg || !msg.question) return;
        const qid = qEl.dataset.qid;
        msg._qsel = msg._qsel || {}; msg._qsel[qid] = opt.dataset.val;
        qEl.querySelectorAll('.ask-opt').forEach((b) => b.classList.toggle('sel', b === opt));
        return;
      }
      const askSubmit = e.target.closest('.ask-submit');
      const askDefault = e.target.closest('.ask-default');
      if (askSubmit || askDefault) {
        const msgEl = e.target.closest('.msg'); const msg = msgEl && store.messages.find((m) => m.id === msgEl.dataset.msg);
        if (!msg || !msg.question) return;
        if (askDefault) answer(msg, { useDefault: true });
        else {
          const ans = {};
          msg.question.questions.forEach((q) => { const v = (msg._qsel || {})[q.id]; if (v !== undefined) ans[q.id] = v; });
          answer(msg, ans);
        }
        return;
      }
      const cfmOk = e.target.closest('.cfm-ok'); const cfmCancel = e.target.closest('.cfm-cancel');
      if (cfmOk || cfmCancel) {
        const msgEl = e.target.closest('.msg'); const msg = msgEl && store.messages.find((m) => m.id === msgEl.dataset.msg);
        if (msg && msg.confirm) confirmAction(msg, Boolean(cfmOk));
        return;
      }
    });

    container.__agentView = view;
    store.views.add(view);
    // 初始同步
    sync(view);
    return view;
  }

  function updateMsgEl(view, msg) {
    let rec = view.map.get(msg.id);
    if (!rec) {
      const wrap = document.createElement('div');
      if (msg.role === 'user') {
        wrap.className = 'msg msg-user'; wrap.dataset.msg = msg.id;
        wrap.innerHTML = `<div class="msg-avatar">我</div><div class="msg-body"><div class="msg-bubble">${esc(msg.text)}</div></div>`;
        view.scroll.appendChild(wrap);
        view.map.set(msg.id, { el: wrap, role: 'user' });
        return true;
      }
      wrap.className = 'msg msg-agent'; wrap.dataset.msg = msg.id;
      wrap.innerHTML = `<div class="msg-avatar"><span class="orb orb-sm"></span></div>
        <div class="msg-body">
          <div class="msg-meta"><strong>小微</strong><span class="ag-intent"></span><span class="run-status"></span><span class="ag-dur mono"></span></div>
          <div class="ag-wrap">
            <div class="typing" style="display:none"><i></i><i></i><i></i></div>
            <div class="sec-steps"></div>
            <div class="sec-extras extras"></div>
            <div class="sec-cards"></div>
            <div class="sec-question"></div>
            <div class="sec-confirm"></div>
            <div class="sec-text ag-text"></div>
            <div class="sec-sugg"></div>
            <div class="sec-error"></div>
          </div>
        </div>`;
      view.scroll.appendChild(wrap);
      rec = { el: wrap, role: 'assistant', sig: {}, cardCount: 0 };
      view.map.set(msg.id, rec);
      // 关键：创建节点后立即同步一次。若事件流先于首帧一起到达（rAF 尚未执行），
      // 仅返回“新建”会让这条消息停留在空白骨架，直到下一次事件才有机会重绘。
      syncAssistant(rec, msg);
      return true;
    }
    if (msg.role === 'user') { const b = rec.el.querySelector('.msg-bubble'); if (b.textContent !== msg.text) b.textContent = msg.text; return false; }
    return syncAssistant(rec, msg);
  }

  function syncAssistant(rec, msg) {
    const el = rec.el;
    const sig = rec.sig;
    const q = (s) => el.querySelector(s);

    // 元信息
    const intentEl = q('.ag-intent');
    const intentText = msg.intentLabel ? `意图：${msg.intentLabel}` : '';
    if (intentEl.textContent !== intentText) intentEl.textContent = intentText;

    // 状态
    const stEl = q('.run-status');
    const stLabel = STATUS_LABEL[msg.status] || msg.status;
    const stCls = msg.status === 'starting' ? 'running' : msg.status === 'running' ? 'running' : msg.status === 'done' ? 'done' : (msg.status === 'awaiting_question' || msg.status === 'awaiting_confirm') ? 'awaiting' : 'error';
    const stSig = msg.status;
    if (sig.status !== stSig) {
      sig.status = stSig;
      stEl.className = 'run-status ' + stCls;
      stEl.innerHTML = (msg.status === 'running' || msg.status === 'starting' ? '<span class="spinner sm"></span>' : msg.status === 'done' ? icon('check', 11) : msg.status === 'awaiting_question' || msg.status === 'awaiting_confirm' ? icon('clock', 11) : icon('alert', 11)) + `<span>${esc(stLabel)}</span>`;
    }
    const durEl = q('.ag-dur');
    const durText = msg.status === 'done' && msg.durationMs ? ((msg.durationMs / 1000).toFixed(1) + 's') : '';
    if (durEl.textContent !== durText) durEl.textContent = durText;

    // typing
    const typing = q('.typing');
    const showTyping = msg.streaming && !msg.stepOrder.length && !msg.text && !msg.question && !msg.confirm && !msg.error;
    typing.style.display = showTyping ? 'inline-flex' : 'none';

    // steps
    const stepsWrap = q('.sec-steps');
    const stepsSig = msg.stepOrder.map((id) => { const s = msg.steps[id]; return `${id}:${s.status}:${s.summary}:${s.title}`; }).join('|') + `|${msg.streaming}|${msg.status}|${msg.extras.length}`;
    if (sig.steps !== stepsSig) {
      sig.steps = stepsSig;
      if (msg.stepOrder.length) { stepsWrap.innerHTML = `<div class="steps-card">${stepsHTML(msg)}</div>`; }
      else stepsWrap.innerHTML = '';
    }

    // extras
    const extrasWrap = q('.sec-extras');
    const exSig = msg.extras.map((e) => e.id).join(',');
    if (sig.extras !== exSig) {
      sig.extras = exSig;
      extrasWrap.innerHTML = extrasHTML(msg);
      extrasWrap.style.display = msg.extras.length ? 'flex' : 'none';
    }

    // cards（增量追加）
    let appended = false;
    const cardsWrap = q('.sec-cards');
    if (rec.cardCount < msg.cards.length) {
      const frag = document.createElement('div');
      frag.className = 'ag-cards';
      if (!cardsWrap.firstElementChild) cardsWrap.appendChild(frag);
      const holder = cardsWrap.firstElementChild;
      for (let i = rec.cardCount; i < msg.cards.length; i++) {
        const tmp = document.createElement('div');
        tmp.innerHTML = LP.renderCard(msg.cards[i]);
        const node = tmp.firstElementChild;
        if (node) { holder.appendChild(node); LP.mountCharts(node); }
      }
      rec.cardCount = msg.cards.length;
      appended = true;
    }
    if (msg.cards.length === 0 && cardsWrap.firstElementChild && rec.cardCount === 0) cardsWrap.innerHTML = '';
    if (msg.cards.length && !cardsWrap.firstElementChild) {
      const holder = document.createElement('div'); holder.className = 'ag-cards'; cardsWrap.appendChild(holder);
      for (let i = rec.cardCount; i < msg.cards.length; i++) { const tmp = document.createElement('div'); tmp.innerHTML = LP.renderCard(msg.cards[i]); if (tmp.firstElementChild) { holder.appendChild(tmp.firstElementChild); LP.mountCharts(tmp.firstElementChild); } }
      rec.cardCount = msg.cards.length;
    }

    // question
    const qWrap = q('.sec-question');
    const qSig = msg.question ? [msg.question.applied ? msg.question.applied.map((a) => a.id + '=' + a.label).join(',') : '', msg.question.submitting, msg.question.stale, msg.question.questions.length].join('|') : '';
    if (sig.question !== qSig) {
      sig.question = qSig;
      qWrap.innerHTML = questionHTML(msg);
    }

    // confirm
    const cWrap = q('.sec-confirm');
    const cSig = msg.confirm ? [msg.confirm.decision, msg.confirm.submitting, msg.confirm.stale, msg.confirm.confirmId].join('|') : '';
    if (sig.confirm !== cSig) { sig.confirm = cSig; cWrap.innerHTML = confirmHTML(msg); }

    // text
    const tWrap = q('.sec-text');
    if (sig.text !== msg.text) {
      sig.text = msg.text;
      tWrap.innerHTML = msg.text ? LP.mdLite(msg.text) : '';
      tWrap.style.display = msg.text ? 'block' : 'none';
    }

    // suggestions
    const sWrap = q('.sec-sugg');
    const sSig = (msg.suggestions || []).join('§') + '|' + store.busy;
    if (sig.sugg !== sSig) { sig.sugg = sSig; sWrap.innerHTML = suggestionsHTML(msg); }

    // error
    const eWrap = q('.sec-error');
    if (sig.error !== (msg.error || '')) {
      sig.error = msg.error || '';
      eWrap.innerHTML = msg.error ? `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(msg.error)}</span></div>` : '';
    }
    return appended;
  }

  function sync(view) {
    const scroll = view.scroll;
    const messages = store.messages;
    // 清空已不存在的消息
    if (!messages.length) {
      view.map.forEach((rec) => rec.el.remove()); view.map.clear();
      if (!view.emptyEl.isConnected) scroll.appendChild(view.emptyEl);
    } else if (view.emptyEl.isConnected) {
      view.emptyEl.remove();
    }
    const order = new Set(messages.map((m) => m.id));
    view.map.forEach((rec, id) => { if (!order.has(id)) { rec.el.remove(); view.map.delete(id); } });
    // 追加 / 更新（保持顺序）
    let appendedNew = false;
    for (const msg of messages) {
      const isNew = updateMsgEl(view, msg);
      if (isNew) {
        appendedNew = true;
        // 确保顺序与 messages 一致：如果新消息不在末尾位置，按顺序插入
        const shouldBe = msg;
        const currentIdx = Array.from(scroll.children).indexOf(view.map.get(msg.id).el);
        const msgIndex = messages.indexOf(shouldBe);
        if (msgIndex >= 0 && currentIdx >= 0) {
          // 简化：仅处理追加到末尾的常见情况
        }
      }
    }
    // 确保消息按序（如果发现顺序错乱，重排 DOM）
    const expected = messages.map((m) => view.map.get(m.id).el).filter(Boolean);
    const actual = Array.from(scroll.children).filter((c) => c.classList.contains('msg'));
    let inOrder = expected.length === actual.length && expected.every((n, i) => n === actual[i]);
    if (!inOrder) expected.forEach((n) => scroll.appendChild(n));

    // 控制栏状态
    view.updateSendBtn();
    view.scroll.querySelectorAll('.sec-sugg [data-suggest]').forEach((b) => { b.disabled = store.busy; });
    if (view.atBottom || appendedNew) {
      requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; });
    }
  }

  /* ---------------- 对外 API ---------------- */
  LP.agent = {
    store, send, answer, confirm: confirmAction, stop, reset,
    mount(container, opts) { return createView(container, opts || {}); },
    quickPrompts: QUICK
  };
})();
