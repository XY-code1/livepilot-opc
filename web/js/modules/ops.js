/* 模块 18–22：账号运营与设置 */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;
  const PAGES = LP.pages = LP.pages || {};

  /* ================================================================
     18 账号诊断
     ================================================================ */
  PAGES['18'] = {
    title: '账号诊断',
    async render(root, ctx) {
      const state = { diagnosis: null, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'pulse', title: '账号诊断',
        desc: '账号健康度分析：内容力、转化力、流量力、粉丝力、稳定性五维评分，输出问题清单与增长建议。',
        actions: `<button class="btn btn-primary btn-sm" id="dg-run">${icon('pulse', 14)}开始诊断</button><button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微诊断账号</button>`
      }) + `<div id="m18">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m18');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('诊断一下账号'));
      try { const res = await ctx.call('get_account_diagnosis', {}); state.diagnosis = res.diagnosis; } catch (e) { /* ignore */ }
      if (!root.isConnected) return;
      renderBody();

      async function run() {
        if (state.busy) return; state.busy = true;
        const btn = root.querySelector('#dg-run'); btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>诊断中…';
        box.innerHTML = LP.ui.skeleton(3) + `<div class="loading-row" style="margin-top:-20px"><span class="spinner"></span><span>正在分析近 30 天直播与粉丝数据…</span></div>`;
        try {
          const res = await ctx.call('diagnose_account', {});
          state.diagnosis = res.diagnosis; state.busy = false;
          renderBody(); LP.toast(`账号诊断完成：综合健康度 ${res.diagnosis.totalScore} 分（${res.diagnosis.level}）`, 'success');
        } catch (e) { state.busy = false; ctx.err(e); renderBody(); }
        btn.disabled = false; btn.innerHTML = icon('pulse', 14) + '重新诊断';
      }

      function bodyHTML() {
        const d = state.diagnosis;
        if (!d) return `<div class="glass card">${LP.emptyHTML({ icon: 'pulse', title: '还没有诊断结果', desc: '点击右上角「开始诊断」，小微会结合近 30 天的直播数据、转化表现与粉丝结构，给出五维健康度评分与增长建议。', action: '开始诊断', actionIcon: 'pulse' })}</div>`;
        const scores = d.scores || [];
        const issues = d.issues || []; const suggestions = d.suggestions || [];
        return `<div class="diag-hero" style="margin-bottom:14px">
            <div>
              <div class="tiny faint" style="letter-spacing:.1em">综合健康度</div>
              <div class="diag-score"><span class="ds-num" data-count="${d.totalScore}">0</span><span class="ds-unit">/ 100</span></div>
              <div class="row" style="margin-top:6px"><span class="pill ${d.totalScore >= 85 ? 'pill-ok' : d.totalScore >= 75 ? 'pill-cyan' : 'pill-warn'}">${esc(d.level)}</span><span class="tiny faint">诊断于 ${LP.fmtTime(d.generatedAt, true)}</span></div>
            </div>
            <div class="grow" style="min-width:230px">
              <div class="small" style="line-height:1.85;color:var(--text-2)">${esc(d.summary)}</div>
              <div class="chip-row" style="margin-top:10px">
                <span class="tag">近 ${esc(d.metrics.recentSessions)} 场直播</span><span class="tag">平均完成率 ${esc(d.metrics.avgCompletion)}%</span><span class="tag">平均转化率 ${esc(d.metrics.avgConv)}%</span>
                <span class="tag">高价值粉丝 ${esc(d.metrics.highFans)} 位</span><span class="tag">沉睡粉丝 ${esc(d.metrics.dormant)} 位</span>
              </div>
            </div>
            <div class="radar-wrap" style="flex:0 0 250px;min-width:230px"><canvas id="dg-radar" style="width:240px;height:230px"></canvas></div>
          </div>
          <div class="two-col">
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('五维健康度', { icon: 'target' })}
                ${scores.map((s) => `<div style="margin-bottom:12px"><div class="row-between" style="margin-bottom:5px"><span class="small" style="font-weight:550">${esc(s.label)}</span><span class="mono small" style="color:#c7d2fe">${esc(s.score)} 分</span></div><div class="progress"><div class="progress-fill ${s.score >= 85 ? 'ok' : s.score < 70 ? 'warn' : ''}" data-bar-w="${s.score}" style="width:0"></div></div></div>`).join('')}
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('流量结构', { icon: 'activity', sub: d.traffic.healthy })}
                ${d.traffic.channels.map((c, i) => `<div class="rc-bar-row" style="margin-bottom:9px"><div class="rc-bar-label" style="flex-basis:88px">${esc(c.name)}</div><div class="rc-bar-track" style="height:9px"><div class="rc-bar-fill" data-bar-w="${c.value}" style="width:0;background:${['#6366f1', '#8b5cf6', '#22d3ee', '#34d399', '#fbbf24'][i % 5]}"></div></div><div class="rc-bar-val">${c.value}%</div></div>`).join('')}
              </div>
            </div>
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('问题清单', { icon: 'alert', sub: `${issues.length} 项` })}
                ${issues.map((it) => `<div class="issue-item"><span class="is-level pill ${it.level === '高' ? 'pill-danger' : it.level === '中' ? 'pill-warn' : 'pill-ok'}">${esc(it.level)}</span><div><div class="is-title">${esc(it.title)}</div><div class="is-desc">${esc(it.desc)}</div></div></div>`).join('')}
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('增长建议', { icon: 'zap', sub: `${suggestions.length} 条` })}
                ${suggestions.map((s, i) => `<div class="sugg-item"><span class="sg-num">${i + 1}</span><div><div class="sg-title">${esc(s.title)}</div><div class="sg-desc">${esc(s.desc)}${s.impact ? ` <span style="color:#6ee7b7">${esc(s.impact)}</span>` : ''}</div></div></div>`).join('')}
              </div>
            </div>
          </div>`;
      }

      function renderBody() {
        box.innerHTML = bodyHTML();
        const emptyBtn = box.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', run);
        if (!state.diagnosis) return;
        LP.ui.bindCounters(box);
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
        const radar = box.querySelector('#dg-radar');
        if (radar) LP.Charts.radar(radar, { items: state.diagnosis.scores.map((s) => ({ label: s.label, score: s.score })), height: 230 });
      }

      root.querySelector('#dg-run').addEventListener('click', run);
    }
  };

  /* ================================================================
     19 粉丝分层
     ================================================================ */
  PAGES['19'] = {
    title: '粉丝分层',
    async render(root, ctx) {
      const state = { data: null, seg: '', keyword: '', tag: '', busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'crown', title: '粉丝分层',
        desc: '粉丝价值分层：识别超级用户、高潜用户、活跃用户与沉睡用户，支持手动打标、复购提醒设置与召回。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微分析粉丝</button>`
      }) + `<div id="m19">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m19');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('看看粉丝分层'));
      try { await reload(); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function reload() {
        state.data = await ctx.call('query_fan_segments', {});
      }

      function allFans() {
        const map = new Map();
        for (const s of state.data.segments) for (const f of s.fans) map.set(f.id, f);
        return [...map.values()];
      }
      function filteredFans() {
        let list = allFans();
        if (state.seg) list = list.filter((f) => f.segment === state.seg);
        if (state.keyword) list = list.filter((f) => f.name.toLowerCase().includes(state.keyword.toLowerCase()));
        if (state.tag) list = list.filter((f) => (f.tags || []).concat(f.manualTags || []).includes(state.tag));
        const order = { '超级用户': 0, '高潜用户': 1, '活跃用户': 2, '沉睡用户': 3 };
        return list.sort((a, b) => (order[a.segment] - order[b.segment]) || b.totalSpend - a.totalSpend);
      }

      function renderBody() {
        const d = state.data; const s = d.summary; const segs = d.segments; const fans = filteredFans();
        box.innerHTML = `
          <div class="grid g4" style="margin-bottom:14px">
            ${LP.ui.statCard({ icon: 'users', label: '粉丝总数', value: s.total, unit: '位', foot: `累计消费 ¥${LP.fmtCompact(s.totalSpend)}` })}
            ${LP.ui.statCard({ icon: 'crown', label: '高价值粉丝', value: s.highValue, unit: '位', foot: '超级用户 + 高潜用户' })}
            ${LP.ui.statCard({ icon: 'clock', label: '沉睡待召回', value: s.dormant, unit: '位', foot: '超过 45 天未活跃' })}
            ${LP.ui.statCard({ icon: 'trendUp', label: '高价值占比', value: Math.round((s.highValue / Math.max(1, s.total)) * 100), unit: '%', foot: `人均消费 ¥${LP.fmtNum(Math.round(s.totalSpend / Math.max(1, s.total)))}` })}
          </div>
          <div class="seg-grid" id="fn-segs">
            ${segs.map((sg) => `<button class="seg-card${state.seg === sg.key ? ' active' : ''}" data-seg="${esc(sg.key)}" style="--seg-color:${esc(sg.color)}">
              <div class="sc-top"><span class="sc-dot"></span>${esc(sg.label)}</div>
              <div class="sc-count">${sg.count}<small>位</small></div>
              <div class="sc-desc">${esc(sg.desc)}</div>
              <div class="sc-spend">累计消费 ¥${LP.fmtCompact(sg.totalSpend)}</div>
            </button>`).join('')}
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead(`粉丝列表`, { icon: 'users', sub: `${fans.length} / ${s.total} 位`, actions: `${state.seg ? `<button class="chip chip-sm active" data-clear-seg>${esc(state.seg)} ×</button>` : ''}${state.tag ? `<button class="chip chip-sm active" data-clear-tag>标签：${esc(state.tag)} ×</button>` : ''}` })}
            <div class="row" style="gap:10px;margin-bottom:10px">
              <div class="input-affix grow" style="min-width:180px"><span class="affix">${icon('search', 15)}</span><input class="input" id="fn-search" placeholder="搜索粉丝昵称…" value="${esc(state.keyword)}"></div>
              <div class="chip-row" id="fn-tags"><button class="chip chip-sm${!state.tag ? ' active' : ''}" data-tag="">全部标签</button>${d.allTags.slice(0, 10).map((t) => `<button class="chip chip-sm${state.tag === t ? ' active' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
            </div>
            <div id="fn-list">
              ${fans.length ? fans.map((f) => {
                const tags = [...(f.tags || []), ...(f.manualTags || []).filter((t) => !(f.tags || []).includes(t))];
                return `<div class="fan-row" data-fan="${esc(f.id)}">
                  <span class="fan-avatar" style="background:linear-gradient(135deg, ${esc(f.avatarColor || '#6366f1')}, rgba(15,20,45,.9))">${esc(f.name.slice(0, 1))}</span>
                  <div class="fan-main">
                    <div class="fan-name">${esc(f.name)} <span class="pill ${f.segment === '超级用户' ? 'pill-purple' : f.segment === '高潜用户' ? 'pill-brand' : f.segment === '活跃用户' ? 'pill-cyan' : 'pill-warn'}" style="height:19px;font-size:10px">${esc(f.segment)}</span><span class="tag" style="height:19px;font-size:10px">Lv.${esc(f.level)}</span>${f.reminder && f.reminder.enabled ? `<span class="pill pill-ok" style="height:19px;font-size:10px">${icon('bell', 10)}复购提醒已开启</span>` : ''}</div>
                    <div class="fan-sub">${esc(f.channel)} · 累计 ${f.orders} 单 · ${f.lastActiveDays} 天前活跃 · 客单价 ¥${f.avgOrder}</div>
                    <div class="chip-row" style="margin-top:4px">${tags.map((t) => `<span class="tag" style="height:21px;font-size:11px">${esc(t)}<button data-untag="${esc(t)}" title="移除标签">${icon('x', 10)}</button></span>`).join('')}<button class="tag" style="height:21px;font-size:11px;color:#c7d2fe;cursor:pointer" data-addtag="${esc(f.id)}">${icon('plus', 10)}打标</button></div>
                  </div>
                  <div class="fan-right"><div class="fan-spend">¥${LP.fmtNum(f.totalSpend)}</div><div class="fan-orders">${f.orders} 单</div></div>
                  <div class="row" style="gap:5px;flex:0 0 auto;flex-direction:column;align-items:stretch">
                    <button class="btn btn-ghost btn-xs" data-tag-btn="${esc(f.id)}">${icon('tag', 12)}打标</button>
                    <button class="btn ${f.reminder && f.reminder.enabled ? 'btn-ghost' : 'btn-soft'} btn-xs" data-remind-btn="${esc(f.id)}">${icon('bell', 12)}${f.reminder && f.reminder.enabled ? '关闭提醒' : '复购提醒'}</button>
                  </div>
                </div>`;
              }).join('') : LP.emptyHTML({ icon: 'users', title: '没有匹配的粉丝', desc: '换个筛选条件或搜索关键词试试。' })}
            </div>
          </div>`;
        LP.ui.bindCounters(box);
        bind();
      }

      function bind() {
        const d = state.data;
        box.querySelectorAll('#fn-segs [data-seg]').forEach((b) => b.addEventListener('click', () => { state.seg = state.seg === b.dataset.seg ? '' : b.dataset.seg; renderBody(); }));
        box.querySelectorAll('[data-clear-seg]').forEach((b) => b.addEventListener('click', () => { state.seg = ''; renderBody(); }));
        box.querySelectorAll('[data-clear-tag]').forEach((b) => b.addEventListener('click', () => { state.tag = ''; renderBody(); }));
        box.querySelectorAll('#fn-tags [data-tag]').forEach((b) => b.addEventListener('click', () => { state.tag = b.dataset.tag; renderBody(); }));
        const search = box.querySelector('#fn-search');
        search.addEventListener('input', LP.debounce(() => { state.keyword = search.value.trim(); const pos = search.selectionStart; renderBody(); const s2 = box.querySelector('#fn-search'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } }, 260));
        box.querySelectorAll('[data-addtag], [data-tag-btn]').forEach((b) => b.addEventListener('click', () => openTagModal(b.dataset.addtag || b.dataset.tagBtn)));
        box.querySelectorAll('[data-untag]').forEach((b) => b.addEventListener('click', async (e) => {
          e.stopPropagation();
          const row = b.closest('[data-fan]'); const fanId = row.dataset.fan; const tag = b.dataset.untag;
          b.disabled = true;
          try { const res = await ctx.call('tag_fan', { fanId, tag, action: 'remove' }); LP.toast(res.summary, 'success'); await reload(); renderBody(); }
          catch (err) { ctx.err(err); b.disabled = false; }
        }));
        box.querySelectorAll('[data-remind-btn]').forEach((b) => b.addEventListener('click', async () => {
          const fanId = b.dataset.remindBtn; const fan = allFans().find((f) => f.id === fanId); if (!fan) return;
          const enabling = !(fan.reminder && fan.reminder.enabled);
          b.disabled = true;
          try {
            const res = await ctx.call('set_fan_reminder', { fanId, enabled: enabling, text: enabling ? `开播前提醒「${fan.name}」回访复购` : undefined });
            LP.toast(res.summary, 'success'); await reload(); renderBody();
          } catch (err) { ctx.err(err); b.disabled = false; }
        }));
      }

      function openTagModal(fanId) {
        const fan = allFans().find((f) => f.id === fanId); if (!fan) return;
        const body = document.createElement('div');
        body.innerHTML = `<div class="small muted" style="margin-bottom:10px">为粉丝「<b style="color:#fff">${esc(fan.name)}</b>」添加标签，标签会用于筛选与召回策略。</div>
          <div class="chip-row" id="tg-presets" style="margin-bottom:12px">${['重点维护', '高潜力', '待召回', '价格敏感', '高复购'].map((t, i) => `<button class="chip chip-sm${i === 0 ? ' active' : ''}" data-preset="${t}">${t}</button>`).join('')}</div>
          <div class="field"><label class="field-label">自定义标签</label><input class="input" id="tg-input" maxlength="12" placeholder="输入自定义标签（最多 12 字）"></div>
          <div class="banner banner-warn" style="margin-top:12px">${icon('alert', 15)}<span>打标属于数据变更操作，提交前会弹出二次确认。</span></div>`;
        let chosen = '重点维护';
        LP.modal({
          title: icon('tag', 18) + ' 粉丝打标', bodyEl: body, size: 'narrow',
          actions: [
            { label: '取消', variant: 'ghost' },
            { label: '添加标签', variant: 'primary', close: false, onClick: async (close, btn) => {
                const custom = body.querySelector('#tg-input').value.trim();
                const tag = custom || chosen;
                if (!tag) { LP.toast('请选择或输入标签', 'warn'); return false; }
                btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
                try {
                  const res = await ctx.call('tag_fan', { fanId, tag, action: 'add' });
                  LP.toast(res.summary, 'success'); close(); await reload(); renderBody(); return true;
                } catch (e) { ctx.err(e); btn.disabled = false; btn.innerHTML = '添加标签'; return false; }
              } }
          ]
        });
        body.querySelectorAll('#tg-presets [data-preset]').forEach((b) => b.addEventListener('click', () => {
          chosen = b.dataset.preset; body.querySelector('#tg-input').value = '';
          body.querySelectorAll('#tg-presets [data-preset]').forEach((x) => x.classList.toggle('active', x === b));
        }));
        body.querySelector('#tg-input').addEventListener('input', (e) => { if (e.target.value.trim()) { chosen = ''; body.querySelectorAll('#tg-presets [data-preset]').forEach((x) => x.classList.remove('active')); } });
      }
    }
  };

  /* ================================================================
     20 短视频联动
     ================================================================ */
  PAGES['20'] = {
    title: '短视频联动',
    async render(root, ctx) {
      const state = { highlights: [], sessionTitle: '', highlightId: '', topics: [], topicIndex: 0, product: null, script: null, history: [], busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'video', title: '短视频联动',
        desc: '把直播高光转成短视频：从高光提炼选题、生成 38 秒脚本与发布建议，让每一场直播的精彩都能二次传播。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微生成短视频脚本</button>`
      }) + `<div id="m20">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m20');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('把高光生成短视频脚本'));
      try {
        const pre = LP.pendingHighlightId; LP.pendingHighlightId = null;
        const hl = await ctx.get('/api/ref/highlights');
        state.highlights = hl.items || []; state.sessionTitle = hl.sessionTitle || '';
        const pick = pre && state.highlights.find((h) => h.id === pre);
        const top = [...state.highlights].sort((a, b) => (b.score || 0) - (a.score || 0))[0];
        state.highlightId = pick ? pick.id : (top ? top.id : '');
        if (state.highlightId) await loadTopics(state.highlightId);
        try { const h = await ctx.call('list_short_videos', {}); state.history = h.items || []; } catch (e) { /* ignore */ }
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function loadTopics(highlightId) {
        const res = await ctx.call('suggest_short_video_topics', { highlightId });
        state.highlightId = highlightId; state.topics = res.topics || []; state.topicIndex = 0; state.product = res.product || null; state.script = null;
      }

      function scriptHTML() {
        const s = state.script;
        if (!s) return `<div class="glass card">${LP.emptyHTML({ icon: 'video', title: '还没有生成脚本', desc: '在左侧选择一个高光时刻与选题方向，点击右上角「生成短视频脚本」，即可得到 38 秒分镜脚本与发布建议。', action: '生成短视频脚本', actionIcon: 'video' })}</div>`;
        return `<div class="glass card spot">
          ${LP.ui.cardHead('短视频脚本', { icon: 'video', actions: `<span class="pill pill-cyan">38 秒</span><span class="pill pill-purple">${esc(s.style)}</span><button class="btn btn-soft btn-sm" id="sv-copy">${icon('copy', 14)}复制脚本</button>` })}
          <div style="font-size:15px;font-weight:650;line-height:1.5;margin-bottom:4px">${esc(s.topic.title)}</div>
          <div class="tiny faint" style="margin-bottom:8px">选题角度：${esc(s.topic.angle)} · 形式：${esc(s.topic.format)} · 潜力评分 ${esc(s.topic.potential)}</div>
          <div class="rc-mono-pre" style="color:#e0e7ff;font-family:var(--font);font-size:13px;line-height:1.7"><b style="color:#a5f3fc">黄金 3 秒钩子：</b>${esc(s.hook)}</div>
          <div style="margin-top:8px">${s.script.map((row) => `<div class="sv-script-row"><div class="sv-script-time"><div class="t">${esc(row.t)}</div><div class="l">${esc(row.label)}</div></div><div class="sv-script-main"><div class="sv-script-text">${esc(row.content)}</div><div class="sv-script-visual">${icon('video', 11)} ${esc(row.visual || '')}</div></div></div>`).join('')}</div>
          <div class="divider"></div>
          <div class="section-title"><span class="st-bar"></span>拍摄与剪辑建议</div>
          <div class="chip-row" style="margin-bottom:10px">${(s.shots || []).map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>
          <div class="section-title"><span class="st-bar"></span>话题标签</div>
          <div class="chip-row" style="margin-bottom:10px">${(s.hashtags || []).map((h) => `<span class="tag" style="color:#a5f3fc">${esc(h)}</span>`).join('')}</div>
          <div class="banner banner-info">${icon('clock', 15)}<span><b>发布建议：</b>${esc(s.publishAdvice)}</span></div>
        </div>`;
      }

      function renderBody() {
        const hl = state.highlights; const cur = hl.find((h) => h.id === state.highlightId);
        box.innerHTML = `<div class="two-col">
          <div class="stack">
            <div class="glass card spot">
              ${LP.ui.cardHead('选择高光时刻', { icon: 'star', sub: state.sessionTitle, actions: `<button class="btn btn-ghost btn-sm" data-go="#/m/12">${icon('star', 14)}管理高光</button>` })}
              ${hl.length ? hl.slice().sort((a, b) => (b.score || 0) - (a.score || 0)).map((h) => `<button class="sv-topic${state.highlightId === h.id ? ' active' : ''}" data-hl="${esc(h.id)}">
                <div class="row" style="gap:8px;align-items:flex-start"><span class="hl-time">${LP.fmtSec(h.time)}</span><div class="grow"><div class="svt-title">${esc(h.title)}</div><div class="tiny faint" style="margin-top:2px">${esc(h.desc || '')}</div><div class="svt-meta"><span class="pill pill-cyan" style="height:19px;font-size:10px">${esc(h.tag || '')}</span><span class="pill pill-muted" style="height:19px;font-size:10px">${h.type === 'auto' ? '自动识别' : '手动标记'}</span><span class="pill pill-warn" style="height:19px;font-size:10px">${icon('star', 10)}${esc(h.score || 80)} 分</span></div></div></div>
              </button>`).join('') : LP.emptyHTML({ icon: 'star', title: '还没有高光时刻', desc: '先到「12 高光标记」自动识别或手动标记高光，再回来生成短视频脚本。', action: '去标记高光', actionIcon: 'star' })}
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('选题建议', { icon: 'zap', sub: cur ? `基于「${cur.title}」` : '' })}
              ${state.topics.length ? state.topics.map((t, i) => `<button class="sv-topic${state.topicIndex === i ? ' active' : ''}" data-topic="${i}">
                  <div class="svt-title">${i + 1}. ${esc(t.title)}</div>
                  <div class="tiny faint" style="margin-top:3px">${esc(t.angle)}</div>
                  <div class="svt-meta"><span class="pill pill-cyan" style="height:19px;font-size:10px">${esc(t.duration)}</span><span class="pill pill-purple" style="height:19px;font-size:10px">${esc(t.format)}</span><span class="pill pill-ok" style="height:19px;font-size:10px">潜力 ${esc(t.potential)} 分</span><span class="pill pill-muted" style="height:19px;font-size:10px">难度${esc(t.difficulty)}</span></div>
                </button>`).join('') : '<div class="tiny faint">请选择一个高光时刻</div>'}
              ${state.product ? `<div class="tiny faint" style="margin-top:6px">脚本将主推：${esc(state.product.name)}（¥${esc(state.product.price)}）</div>` : ''}
            </div>
          </div>
          <div class="stack">
            <div id="sv-script-wrap">${scriptHTML()}</div>
            <div class="glass card spot">
              ${LP.ui.cardHead('生成脚本', { icon: 'video', actions: `<button class="btn btn-primary btn-sm" id="sv-gen">${icon('sparkles', 14)}生成短视频脚本</button>` })}
              <div class="small muted" style="line-height:1.75">将按当前选中的高光与选题方向生成：<b style="color:#e0e7ff">黄金钩子</b> → 痛点共鸣 → 卖点展示 → 价格锚点 → 行动引导，共 5 段 38 秒，自动检测违禁词。</div>
              ${state.history.length ? `<div class="divider"></div><div class="tiny faint" style="margin-bottom:6px">最近生成</div>${state.history.slice(0, 4).map((h) => `<div class="list-item" style="padding:7px 4px"><span class="li-ico" style="width:26px;height:26px;flex-basis:26px">${icon('video', 13)}</span><div class="li-main"><div class="li-title" style="font-size:12.5px">${esc(h.title)}</div><div class="li-desc" style="font-size:11.5px">${esc(h.style || '')} · ${LP.timeAgo(h.createdAt)}</div></div></div>`).join('')}` : ''}
            </div>
          </div>
        </div>`;
        bind();
        const emptyBtn = box.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => ctx.go('#/m/12'));
      }

      function bind() {
        box.querySelectorAll('[data-hl]').forEach((b) => b.addEventListener('click', async () => {
          if (b.dataset.hl === state.highlightId) return;
          try { await loadTopics(b.dataset.hl); renderBody(); } catch (e) { ctx.err(e); }
        }));
        box.querySelectorAll('[data-topic]').forEach((b) => b.addEventListener('click', () => { state.topicIndex = Number(b.dataset.topic); renderBody(); }));
        box.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => ctx.go(b.dataset.go)));
        if (state.script) {
          const copy = box.querySelector('#sv-copy');
          if (copy) copy.addEventListener('click', () => {
            const s = state.script;
            const text = `《${s.topic.title}》（38 秒短视频脚本）\n钩子：${s.hook}\n\n` + s.script.map((r) => `【${r.t} ${r.label}】${r.content}（画面：${r.visual}）`).join('\n') + `\n\n话题：${s.hashtags.join(' ')}\n发布建议：${s.publishAdvice}`;
            LP.copyText(text, copy);
          });
        }
        const gen = box.querySelector('#sv-gen');
        if (gen) gen.addEventListener('click', async () => {
          if (!state.highlightId) { LP.toast('请先选择一个高光时刻', 'warn'); return; }
          gen.disabled = true; gen.innerHTML = '<span class="spinner sm"></span>生成中…';
          try {
            const style = (LP.state.meta && LP.state.meta.preferences && LP.state.meta.preferences.talkStyle) || '亲切自然';
            const res = await ctx.call('generate_short_video_script', { highlightId: state.highlightId, topicIndex: state.topicIndex, productId: state.product ? state.product.id : undefined, style });
            state.script = res.script;
            try { const h = await ctx.call('list_short_videos', {}); state.history = h.items || []; } catch (e) { /* ignore */ }
            renderBody();
            LP.toast('短视频脚本已生成，并完成违禁词自查', 'success');
            const wrap = box.querySelector('#sv-script-wrap'); if (wrap) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } catch (e) { ctx.err(e); gen.disabled = false; gen.innerHTML = icon('sparkles', 14) + '生成短视频脚本'; }
        });
      }
    }
  };

  /* ================================================================
     21 记忆与偏好
     ================================================================ */
  PAGES['21'] = {
    title: '记忆与偏好',
    async render(root, ctx) {
      const STYLES = (LP.state.meta || {}).styles || [];
      const state = { data: null, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'brain', title: '记忆与偏好',
        desc: '管理智能体记忆：话术风格、禁忌词、直播时段、提醒设置与记忆开关，所有修改都会记入记忆时间线。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微记住偏好</button>`
      }) + `<div id="m21">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m21');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('你记得我哪些偏好'));
      try { await reload(); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function reload() { state.data = await ctx.call('query_memory_timeline', {}); }

      async function apply(updates) {
        if (state.busy) return; state.busy = true;
        try {
          const res = await ctx.call('update_preference', updates);
          LP.toast(res.summary, res.timeline && res.timeline.length ? 'success' : 'info');
          await reload(); renderBody();
        } catch (e) { ctx.err(e); }
        state.busy = false;
      }

      function renderBody() {
        const d = state.data; const p = d.preferences;
        const switches = [
          ['memoryEnabled', '记忆功能', '关闭后不再根据你的偏好与历史生成内容'],
          ['reminderEnabled', '开播提醒', '允许智能体在开播前提醒你'],
          ['autoBannedCheck', '违禁词自查', '生成内容时自动检测违禁词并改写'],
          ['autoSaveAsset', '优秀话术自动入库', '话术中留人效果优秀的段落自动进入话术库']
        ];
        box.innerHTML = `<div class="two-col">
          <div class="stack">
            <div class="glass card spot">
              ${LP.ui.cardHead('话术与偏好', { icon: 'settings' })}
              <div class="section-title"><span class="st-bar"></span>默认话术风格<span class="st-sub">生成脚本 / 话术 / 文案时默认使用</span></div>
              <div class="chip-row" id="pf-styles" style="margin-bottom:14px">${STYLES.map((s) => `<button class="chip${p.talkStyle === s ? ' active' : ''}" data-style="${esc(s)}">${esc(s)}</button>`).join('')}</div>
              <div class="section-title"><span class="st-bar"></span>禁忌词<span class="st-sub">生成内容会自动规避，违禁词检测也会一并检查</span></div>
              <div class="chip-row" style="margin-bottom:9px">${(p.tabooWords || []).length ? p.tabooWords.map((w) => `<span class="tag" style="height:27px;color:#fecdd3;background:rgba(251,113,133,.09);border-color:rgba(251,113,133,.25)">${esc(w)}<button data-rm-taboo="${esc(w)}" title="移除">${icon('x', 11)}</button></span>`).join('') : '<span class="tiny faint">暂无禁忌词</span>'}</div>
              <div class="input-group" style="margin-bottom:14px"><input class="input" id="pf-taboo-input" maxlength="10" placeholder="添加禁忌词，如：秒杀 / 根治（最多 10 字）"><button class="btn btn-soft" id="pf-taboo-add">${icon('plus', 14)}添加</button></div>
              <div class="section-title"><span class="st-bar"></span>直播时段<span class="st-sub">用于开播提醒与反问默认值</span></div>
              <div class="row" style="gap:10px;align-items:flex-end">
                <div class="field" style="flex:0 0 130px"><label class="field-label">开始时间</label><input class="input mono" type="time" id="pf-slot-start" value="${esc((p.liveSlot || {}).start || '20:00')}"></div>
                <div class="field" style="flex:0 0 130px"><label class="field-label">结束时间</label><input class="input mono" type="time" id="pf-slot-end" value="${esc((p.liveSlot || {}).end || '23:00')}"></div>
                <button class="btn btn-soft btn-sm" id="pf-slot-save" style="height:39px">${icon('save', 14)}保存时段</button>
              </div>
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('记忆与提醒开关', { icon: 'zap' })}
              ${switches.map(([key, title, desc]) => `<div class="setting-row"><div class="setting-main"><div class="setting-title">${esc(title)}</div><div class="setting-desc">${esc(desc)}</div></div><button class="switch${p[key] ? ' on' : ''}" data-switch="${key}" role="switch" aria-checked="${!!p[key]}" aria-label="${esc(title)}"></button></div>`).join('')}
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('记忆机制说明', { icon: 'brain' })}
              <div class="cap-list"><ul>
                <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>短期记忆</strong>：本轮对话上下文与任务中间状态，让多轮对话连续执行。</span></li>
                <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>用户偏好</strong>：话术风格、禁忌词、直播时段，决定生成内容的风格与合规边界。</span></li>
                <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>业务数据</strong>：商品、历史场次、复盘结论，用于反问时提供默认值。</span></li>
                <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>资产记忆</strong>：话术库、脚本模板、案例，支持复用与检索。</span></li>
                <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>对话历史</strong>：关键决策记录，记住你明确提出的要求。</span></li>
              </ul></div>
            </div>
          </div>
          <div class="stack">
            <div class="glass card spot">
              ${LP.ui.cardHead('记忆概览', { icon: 'pulse' })}
              <div class="info-tiles">
                <div class="info-tile"><div class="it-label">记忆条目</div><div class="it-val">${esc(d.stats.timelineCount)}</div><div class="it-sub">条时间线记录</div></div>
                <div class="info-tile"><div class="it-label">默认风格</div><div class="it-val" style="font-size:14px;font-family:var(--font)">${esc(d.stats.talkStyle)}</div><div class="it-sub">当前生效</div></div>
                <div class="info-tile"><div class="it-label">禁忌词</div><div class="it-val">${esc(d.stats.tabooCount)}</div><div class="it-sub">个</div></div>
                <div class="info-tile"><div class="it-label">直播时段</div><div class="it-val" style="font-size:14px;font-family:var(--font)">${esc(d.stats.liveSlot.start)}–${esc(d.stats.liveSlot.end)}</div><div class="it-sub">每天</div></div>
              </div>
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('记忆时间线', { icon: 'clock', sub: `${d.timeline.length} 条` })}
              ${d.timeline.length ? `<div class="timeline">${d.timeline.slice(0, 20).map((t) => `<div class="tl-item"><div class="row" style="gap:6px"><span class="tl-time">${LP.fmtTime(t.time, true)}</span><span class="pill pill-${t.type === '偏好' ? 'purple' : t.type === '决策' ? 'cyan' : t.type === '开关' ? 'warn' : 'muted'}" style="height:18px;font-size:10px">${esc(t.type)}</span></div><div class="tl-text">${esc(t.text)}</div></div>`).join('')}</div>` : '<div class="tiny faint">暂无记忆记录</div>'}
            </div>
          </div>
        </div>`;
        bind();
      }

      function bind() {
        box.querySelectorAll('#pf-styles [data-style]').forEach((b) => b.addEventListener('click', () => { if (state.data.preferences.talkStyle !== b.dataset.style) apply({ talkStyle: b.dataset.style }); }));
        const input = box.querySelector('#pf-taboo-input');
        const add = () => {
          const v = input.value.trim();
          if (!v) { LP.toast('请输入禁忌词', 'warn'); return; }
          if (v.length > 10) { LP.toast('禁忌词最多 10 个字', 'warn'); return; }
          if ((state.data.preferences.tabooWords || []).includes(v)) { LP.toast('该禁忌词已存在', 'info'); return; }
          apply({ addTaboo: v });
        };
        box.querySelector('#pf-taboo-add').addEventListener('click', add);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
        box.querySelectorAll('[data-rm-taboo]').forEach((b) => b.addEventListener('click', () => apply({ removeTaboo: b.dataset.rmTaboo })));
        box.querySelector('#pf-slot-save').addEventListener('click', () => {
          const start = box.querySelector('#pf-slot-start').value, end = box.querySelector('#pf-slot-end').value;
          if (!start || !end) { LP.toast('请选择开始与结束时间', 'warn'); return; }
          apply({ liveSlot: { start, end } });
        });
        box.querySelectorAll('[data-switch]').forEach((b) => b.addEventListener('click', () => {
          const key = b.dataset.switch; apply({ [key]: !state.data.preferences[key] });
        }));
      }
    }
  };

  /* ================================================================
     22 账号与数据接入
     ================================================================ */
  PAGES['22'] = {
    title: '账号与数据接入',
    async render(root, ctx) {
      const state = { data: null, busy: false };
      const LOGO = { douyin: ['抖', 'linear-gradient(135deg,#111827,#22d3ee)'], wechat_channels: ['视', 'linear-gradient(135deg,#16a34a,#4ade80)'], xiaohongshu: ['红', 'linear-gradient(135deg,#e11d48,#fb7185)'], kuaishou: ['快', 'linear-gradient(135deg,#ea580c,#fbbf24)'] };
      root.innerHTML = LP.ui.pageHead({
        icon: 'plug', title: '账号与数据接入',
        desc: '绑定平台账号与数据源：授权凭证使用 AES-256-GCM 加密存储，绑定 / 解绑 / 修改数据源均属于高风险操作，需二次确认。',
        actions: `<button class="btn btn-ghost btn-sm" id="ac-refresh">${icon('refresh', 14)}刷新状态</button>`
      }) + `<div id="m22">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m22');
      root.querySelector('#ac-refresh').addEventListener('click', async () => { try { await reload(); renderBody(); LP.toast('状态已刷新', 'info'); } catch (e) { ctx.err(e); } });
      try { await reload(); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function reload() { state.data = await ctx.call('query_connection_status', {}); }

      function renderBody() {
        const d = state.data; const s = d.summary;
        box.innerHTML = `
          <div class="grid g3" style="margin-bottom:16px">
            ${LP.ui.statCard({ icon: 'plug', label: '已绑定平台', value: s.connected, unit: `/ ${s.total}`, foot: s.connected === s.total ? '全部平台已接入' : '还有平台待绑定' })}
            ${LP.ui.statCard({ icon: 'activity', label: '数据源开启', value: s.dataSourcesEnabled, unit: `/ ${s.dataSourcesTotal}`, foot: '实时看板依赖直播数据与弹幕流' })}
            <div class="glass card stat-card spot card-hover"><div class="stat-top"><span class="stat-label">授权凭证存储</span><span class="stat-ico">${icon('lock', 16)}</span></div><div class="stat-value" style="font-size:21px;padding:3px 0 1px"><span class="text-grad">AES-256-GCM</span></div><div class="stat-foot"><span>主密钥仅保存在本机 data/.master.key</span></div></div>
          </div>
          <div class="section-title"><span class="st-bar"></span>平台账号授权<span class="st-sub">绑定后可同步直播数据、商品库存与订单</span></div>
          <div class="grid g2" style="margin-bottom:18px">
            ${d.connectors.map((c) => {
              const [ch, bg] = LOGO[c.code] || ['平', 'linear-gradient(135deg,#6366f1,#22d3ee)'];
              const on = c.status === 'connected';
              return `<div class="glass connector-card spot">
                <div class="cc-top"><span class="connector-logo" style="background:${bg}">${ch}</span><div class="grow"><div class="cc-name">${esc(c.platform)} <span class="pill ${on ? 'pill-ok' : 'pill-muted'}" style="height:20px;font-size:10.5px;margin-left:4px">${on ? '已连接' : '未连接'}</span></div><div class="cc-sub">${on ? `已授权账号 ${esc(c.account)} · 绑定于 ${LP.fmtTime(c.connectedAt)}` : '尚未绑定账号，点击下方按钮完成授权'}</div></div></div>
                <div class="cc-scopes">${on ? c.scopes.map((sc) => `<span class="tag" style="height:22px;font-size:11px">${esc(sc)}</span>`).join('') : '<span class="tiny faint">未授权任何数据权限</span>'}</div>
                ${on ? `<div class="banner banner-ok" style="padding:8px 11px;font-size:12px">${icon('lock', 14)}<span>凭证尾号 ${esc(c.tokenHint || '••••')} · ${esc(c.credentialStorage)}</span></div>` : ''}
                <div class="row" style="gap:8px">
                  ${on ? `<button class="btn btn-ghost btn-sm" data-reauth="${esc(c.code)}">${icon('refresh', 14)}重新授权</button><button class="btn btn-danger btn-sm" data-disconnect="${esc(c.code)}">${icon('x', 14)}解除绑定</button>` : `<button class="btn btn-primary btn-sm" data-connect="${esc(c.code)}">${icon('plug', 14)}立即绑定</button>`}
                </div>
              </div>`;
            }).join('')}
          </div>
          <div class="section-title"><span class="st-bar"></span>数据源配置<span class="st-sub">控制各业务数据是否接入智能体与看板</span></div>
          <div class="glass card spot" style="margin-bottom:16px">
            ${d.dataSources.map((ds) => `<div class="ds-row">
              <span class="ds-ico">${icon('activity', 15)}</span>
              <div class="grow"><div class="row" style="gap:6px"><strong style="font-size:13.5px">${esc(ds.name)}</strong><span class="pill ${ds.enabled ? 'pill-cyan' : 'pill-muted'}" style="height:19px;font-size:10px">${ds.enabled ? '运行中' : '已关闭'}</span></div><div class="tiny faint" style="margin-top:2px">${esc(ds.desc)} · 最近同步 ${LP.timeAgo(ds.lastSync)}</div></div>
              <button class="switch${ds.enabled ? ' on' : ''}" data-ds="${esc(ds.id)}" data-on="${ds.enabled}" role="switch" aria-checked="${ds.enabled}" aria-label="${esc(ds.name)}"></button>
            </div>`).join('')}
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('安全说明', { icon: 'shield' })}
            <div class="cap-list"><ul>
              <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>授权信息加密存储</strong>：平台 Token 经 AES-256-GCM 加密后写入本机数据文件，接口与日志只返回尾号提示，明文永不落盘、不出现在调用记录中。</span></li>
              <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>高风险操作二次确认</strong>：绑定、重新授权、解除绑定与数据源开关均需一次性确认令牌，且写入调用审计。</span></li>
              <li><span class="cl-ico">${icon('check', 13)}</span><span><strong>单机运行</strong>：服务仅监听 127.0.0.1，不向任何外部服务器发送数据；单机环境的渠道推送为本地模拟适配器。</span></li>
            </ul></div>
          </div>`;
        LP.ui.bindCounters(box);
        bind();
      }

      function bind() {
        const d = state.data;
        box.querySelectorAll('[data-connect]').forEach((b) => b.addEventListener('click', () => openConnectModal(b.dataset.connect, false)));
        box.querySelectorAll('[data-reauth]').forEach((b) => b.addEventListener('click', () => openConnectModal(b.dataset.reauth, true)));
        box.querySelectorAll('[data-disconnect]').forEach((b) => b.addEventListener('click', async () => {
          const code = b.dataset.disconnect;
          b.disabled = true;
          try { const res = await ctx.call('disconnect_account', { platformCode: code }); LP.toast(res.summary, 'success'); await reload(); renderBody(); }
          catch (e) { ctx.err(e); b.disabled = false; }
        }));
        box.querySelectorAll('[data-ds]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.dataset.ds; const enabled = !(b.dataset.on === 'true');
          b.disabled = true;
          try { const res = await ctx.call('update_data_source', { id, enabled }); LP.toast(res.summary, 'success'); await reload(); renderBody(); }
          catch (e) { ctx.err(e); b.disabled = false; }
        }));
      }

      function openConnectModal(code, isReauth) {
        const conn = state.data.connectors.find((c) => c.code === code);
        if (!conn) return;
        const body = document.createElement('div');
        body.innerHTML = `<div class="stack" style="gap:12px">
          <div class="banner banner-info">${icon('lock', 15)}<span>授权凭证将使用 <b>AES-256-GCM</b> 加密后存储在本机，明文不会落盘；绑定后可在该平台同步直播数据、商品库存与订单数据。</span></div>
          <div class="field"><label class="field-label">平台</label><input class="input" value="${esc(conn.platform)}" disabled></div>
          <div class="field"><label class="field-label">账号名称 <span class="req">*</span></label><input class="input" id="ac-account" maxlength="40" placeholder="如：@美妆研究所" value="${isReauth ? esc(conn.account) : ''}"></div>
          <div class="field"><label class="field-label">平台授权 Token（选填）</label><input class="input" id="ac-token" type="password" maxlength="200" autocomplete="off" placeholder="留空将生成演示凭证用于本地加密演示"><div class="field-hint">单机演示环境不校验真实平台 Token；填写真实 Token 也仅在本机加密保存。</div></div>
        </div>`;
        LP.modal({
          title: icon('plug', 18) + (isReauth ? ` 重新授权「${conn.platform}」` : ` 绑定「${conn.platform}」账号`), bodyEl: body, size: 'narrow',
          actions: [
            { label: '取消', variant: 'ghost' },
            { label: isReauth ? '确认授权' : '确认绑定', variant: 'primary', close: false, onClick: async (close, btn) => {
                const account = body.querySelector('#ac-account').value.trim();
                if (account.length < 2) { LP.toast('请输入账号名称（至少 2 个字符）', 'warn'); return false; }
                const token = body.querySelector('#ac-token').value.trim();
                btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>处理中';
                try {
                  const res = await ctx.call('connect_account', { platformCode: code, account, token: token || undefined });
                  LP.toast(res.summary, 'success'); close(); await reload(); renderBody(); return true;
                } catch (e) { ctx.err(e); btn.disabled = false; btn.innerHTML = isReauth ? '确认授权' : '确认绑定'; return false; }
              } }
          ]
        });
      }
    }
  };
})();
