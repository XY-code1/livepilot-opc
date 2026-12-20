/* 模块 13–17：直播后复盘 */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;
  const PAGES = LP.pages = LP.pages || {};

  /* ================================================================
     13 复盘报告
     ================================================================ */
  PAGES['13'] = {
    title: '复盘报告',
    async render(root, ctx) {
      const state = { sessions: [], sessionId: '', report: null, loading: true, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'report', title: '复盘报告',
        desc: '生成单场直播复盘：GMV、峰值在线、转化漏斗、掉量时段、话术效果与改进建议，支持导出 Markdown / JSON。',
        actions: `<button class="btn btn-ghost btn-sm" id="rv-export-md">${icon('download', 14)}导出 Markdown</button><button class="btn btn-ghost btn-sm" id="rv-export-json">${icon('download', 14)}导出 JSON</button><button class="btn btn-primary btn-sm" id="rv-regen">${icon('refresh', 14)}重新生成</button>`
      }) + `<div id="m13">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m13');
      try {
        const ref = await ctx.get('/api/ref/sessions');
        state.sessions = ref.sessions.filter((s) => s.status === 'ended').sort((a, b) => b.date.localeCompare(a.date));
        state.sessionId = state.sessions[0] ? state.sessions[0].id : '';
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;

      async function generate(regenerate) {
        if (!state.sessionId) { box.innerHTML = LP.emptyHTML({ icon: 'report', title: '暂无已结束的场次', desc: '完成一场直播后，这里会自动生成复盘报告。' }); return; }
        state.loading = true;
        box.innerHTML = toolbarHTML() + LP.ui.skeleton(3) + `<div class="loading-row" style="margin-top:-20px"><span class="spinner"></span><span>正在生成复盘报告…</span></div>`;
        try {
          const res = await ctx.call('generate_review_report', { sessionId: state.sessionId });
          state.report = res.report; state.loading = false;
          renderBody();
          if (regenerate) LP.toast('复盘报告已重新生成', 'success');
        } catch (e) { state.loading = false; ctx.err(e); box.innerHTML = toolbarHTML() + `<div class="glass card">${LP.emptyHTML({ icon: 'alert', title: '生成失败', desc: e.message, action: '重试', actionIcon: 'refresh' })}</div>`; bindToolbar(); const b = box.querySelector('[data-empty-action]'); if (b) b.addEventListener('click', () => generate(true)); }
      }

      function toolbarHTML() {
        return `<div class="glass card spot" style="padding:13px 16px;margin-bottom:14px"><div class="row" style="gap:10px">
          <span class="small muted">选择场次</span>
          <select class="select" id="rv-session" style="width:auto;min-width:260px;height:36px;padding:5px 32px 5px 11px;font-size:13px">${LP.ui.sessionOptions(state.sessions, state.sessionId, true)}</select>
          ${state.report ? `<span class="pill pill-cyan">${icon('check', 11)}已生成</span><span class="tiny faint" style="margin-left:auto">生成于 ${LP.fmtTime(state.report.generatedAt, true)}</span>` : ''}
        </div></div>`;
      }
      function bindToolbar() {
        const sel = box.querySelector('#rv-session');
        if (sel) sel.addEventListener('change', (e) => { state.sessionId = e.target.value; generate(false); });
      }

      function bodyHTML() {
        const r = state.report; const m = r.metrics;
        const funnel = r.funnel.map((f) => `<div class="fb-row"><div class="fb-label">${esc(f.label)}</div><div class="fb-track"><div class="fb-bar" data-bar-w="${Math.max(24, Math.round((f.value / (r.funnel[0].value || 1)) * 100))}" style="width:0"><span>${LP.fmtCompact(f.value)}</span><span>${esc(f.value.toLocaleString())}</span></div></div><div class="fb-rate">${f.rate}%</div></div>`).join('');
        const drops = (r.dropWindows || []).length ? r.dropWindows.map((d) => `<div class="drop-win"><span class="dw-time">第 ${d.start}–${d.end} 分钟</span><span class="pill pill-danger">↓ ${d.drop}%</span><span class="dw-desc">${esc(d.reason)}</span><span class="tiny mono faint">${d.from} → ${d.to} 人</span></div>`).join('') : `<div class="banner banner-ok">${icon('check', 15)}<span>本场未检测到明显掉量窗口，在线曲线整体平稳。</span></div>`;
        const talk = (arr, kind) => arr.length ? arr.map((t) => `<div class="list-item" style="padding:9px 4px"><span class="li-ico" style="width:28px;height:28px;flex-basis:28px;color:${kind === 'good' ? '#6ee7b7' : '#fda4af'}">${icon(kind === 'good' ? 'thumbsUp' : 'trendDown', 14)}</span><div class="li-main"><div class="li-title" style="font-size:12.5px">${esc(t.segment)}环节 <span class="pill ${kind === 'good' ? 'pill-ok' : 'pill-danger'}" style="height:19px;font-size:10px">留人 ${t.retention > 0 ? '+' : ''}${t.retention}%</span><span class="tiny faint mono">评分 ${t.score}</span></div><div class="li-desc" style="font-size:12px">${esc(t.content)}</div></div></div>`).join('') : '<div class="tiny faint">暂无数据</div>';
        return `${toolbarHTML()}
          <div class="grid g3" style="margin-bottom:14px">
            ${LP.ui.statCard({ icon: 'trendUp', label: 'GMV', value: m.gmv, money: true, foot: `目标 ¥${LP.fmtNum(m.gmvTarget)} · 完成率 ${m.completion}%` })}
            ${LP.ui.statCard({ icon: 'checklist', label: '成交订单', value: m.orders, unit: '单', foot: `客单价 ¥${m.avgOrder}` })}
            ${LP.ui.statCard({ icon: 'activity', label: '峰值在线', value: m.peakOnline, unit: '人', foot: `平均在线 ${LP.fmtNum(m.avgOnline)} 人` })}
            ${LP.ui.statCard({ icon: 'target', label: '成交转化率', value: m.conversion, unit: '%', decimals: 2, foot: `观看人数 ${LP.fmtNum(m.viewers)}` })}
            ${LP.ui.statCard({ icon: 'users', label: '新增粉丝', value: m.newFans, unit: '人', foot: '按成交用户估算' })}
            ${LP.ui.statCard({ icon: 'star', label: '高光时刻', value: (r.highlights || []).length, unit: '个', foot: (r.highlights || [])[0] ? `最高分：${r.highlights[0].title}` : '暂无高光' })}
          </div>
          <div class="two-col">
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('在线人数曲线与掉量区间', { icon: 'activity', sub: r.period, actions: `<span class="pill pill-muted">峰值 ${LP.fmtNum(m.peakOnline)} 人</span>` })}
                <canvas id="rv-chart" class="rc-canvas"></canvas>
                <div class="rc-note">阴影区间为检测到的掉量窗口；鼠标悬浮可查看任意时刻在线人数。</div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('转化漏斗', { icon: 'filter', sub: '曝光 → 进入 → 停留 → 互动 → 成交' })}
                <div class="funnel-big">${funnel}</div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('掉量时段分析', { icon: 'trendDown', sub: `${(r.dropWindows || []).length} 个窗口` })}
                ${drops}
              </div>
            </div>
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('改进建议', { icon: 'zap', sub: `${r.suggestions.length} 条` })}
                ${r.suggestions.map((s, i) => `<div class="sugg-item"><span class="sg-num">${i + 1}</span><div><div class="sg-title">${esc(s.title)}</div><div class="sg-desc">${esc(s.desc)}</div></div></div>`).join('')}
                <div class="row" style="margin-top:6px"><button class="btn btn-soft btn-sm" data-go-agent-cur="分析昨天直播为什么掉人">${icon('sparkles', 14)}让小微做掉量诊断</button></div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('话术效果', { icon: 'rewind', actions: `<button class="btn btn-ghost btn-sm" data-go="#/m/14">${icon('arrowRight', 14)}话术复盘</button>` })}
                <div class="section-title" style="margin-bottom:4px"><span class="st-bar" style="background:linear-gradient(180deg,#34d399,#10b981)"></span>优秀话术</div>
                ${talk(r.goodTalks || [], 'good')}
                <div class="section-title" style="margin:10px 0 4px"><span class="st-bar" style="background:linear-gradient(180deg,#fb7185,#f43f5e)"></span>流失话术</div>
                ${talk(r.badTalks || [], 'bad')}
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('本场高光', { icon: 'star' })}
                ${(r.highlights || []).length ? r.highlights.map((h) => `<div class="list-item" style="padding:8px 4px"><span class="hl-time">${LP.fmtSec(h.time)}</span><div class="li-main"><div class="li-title" style="font-size:12.5px">${esc(h.title)} <span class="pill pill-muted" style="height:18px;font-size:10px">${esc(h.tag)}</span></div><div class="li-desc" style="font-size:12px">${esc(h.desc)}</div></div></div>`).join('') : '<div class="tiny faint">暂无高光标记</div>'}
              </div>
            </div>
          </div>`;
      }

      function renderBody() {
        const r = state.report;
        box.innerHTML = bodyHTML();
        bindToolbar();
        root.querySelector('#rv-regen').disabled = false;
        LP.ui.bindCounters(box);
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
        box.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => ctx.go(el.dataset.go)));
        box.querySelectorAll('[data-go-agent-cur]').forEach((el) => el.addEventListener('click', () => LP.goAgent(el.dataset.goAgentCur)));
        const canvas = box.querySelector('#rv-chart');
        if (canvas) LP.Charts.line(canvas, {
          points: r.curve.map((p) => ({ x: p.minute, y: p.online })), height: 260,
          windows: (r.dropWindows || []).map((d) => ({ start: d.start, end: d.end, label: `↓${d.drop}%` })),
          tooltip: (p) => { const pt = r.curve.find((c) => c.minute === p.x) || {}; return `<div class="tt-title">第 ${p.x} 分钟</div><div class="tt-row"><span class="tt-dot" style="background:#22d3ee"></span>在线 ${LP.fmtNum(p.y)} 人</div>${pt.gmv !== undefined ? `<div class="tt-row" style="color:#a6afd4">本时段 GMV ¥${LP.fmtNum(pt.gmv)}</div>` : ''}`; }
        });
      }

      root.querySelector('#rv-regen').addEventListener('click', (e) => { if (state.loading) return; e.currentTarget.disabled = true; generate(true); });
      root.querySelector('#rv-export-md').addEventListener('click', async (e) => {
        if (!state.report) { LP.toast('请先生成复盘报告', 'info'); return; }
        const btn = e.currentTarget; btn.disabled = true;
        try { const res = await ctx.call('export_review_report', { id: state.report.id, format: 'md' }); LP.download(res.filename, res.content, res.mime); LP.toast(`已导出 ${res.filename}`, 'success'); }
        catch (err) { ctx.err(err); } btn.disabled = false;
      });
      root.querySelector('#rv-export-json').addEventListener('click', async (e) => {
        if (!state.report) { LP.toast('请先生成复盘报告', 'info'); return; }
        const btn = e.currentTarget; btn.disabled = true;
        try { const res = await ctx.call('export_review_report', { id: state.report.id, format: 'json' }); LP.download(res.filename, res.content, res.mime); LP.toast(`已导出 ${res.filename}`, 'success'); }
        catch (err) { ctx.err(err); } btn.disabled = false;
      });

      await generate(false);
    }
  };

  /* ================================================================
     14 话术复盘
     ================================================================ */
  PAGES['14'] = {
    title: '话术复盘',
    async render(root, ctx) {
      const state = { sessions: [], sessionId: '', data: null, filter: 'all', sortRetention: false, savedIds: new Set() };
      root.innerHTML = LP.ui.pageHead({
        icon: 'rewind', title: '话术复盘',
        desc: '对照直播回放时间轴分析每段话术的留人效果：优秀话术一键入库，流失话术可用更紧凑的表达替换。',
        actions: `<button class="btn btn-ghost btn-sm" id="te-save-best">${icon('library', 14)}优秀话术一键入库</button><button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微分析话术</button>`
      }) + `<div id="m14">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m14');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('看看昨天的话术复盘'));
      try { await load(''); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function load(sessionId) {
        const d = await ctx.call('analyze_talk_track_effect', { sessionId: sessionId || undefined });
        state.data = d; state.sessionId = d.sessionId; state.sessions = d.sessions || []; state.filter = 'all'; state.savedIds = new Set();
      }

      function filtered() {
        const items = state.data.items || [];
        let list = items;
        if (state.filter === 'good') list = items.filter((t) => t.retention >= 10);
        else if (state.filter === 'bad') list = items.filter((t) => t.retention < 0);
        if (state.sortRetention) list = [...list].sort((a, b) => b.retention - a.retention);
        return list;
      }

      function renderBody() {
        const d = state.data; const items = d.items || [];
        const list = filtered();
        const best = d.best || []; const worst = d.worst || [];
        const maxRet = items.reduce((a, b) => Math.max(a, b.retention), 0);
        box.innerHTML = `
          <div class="glass card spot" style="padding:13px 16px;margin-bottom:14px"><div class="row" style="gap:10px">
            <span class="small muted">场次</span>
            <select class="select" id="te-session" style="width:auto;min-width:250px;height:36px;padding:5px 32px 5px 11px;font-size:13px">${LP.ui.sessionOptions(state.sessions, state.sessionId, true)}</select>
            <span class="pill pill-ok">${icon('thumbsUp', 11)}优秀话术 ${best.length} 段</span>
            <span class="pill pill-danger">${icon('trendDown', 11)}流失话术 ${worst.length} 段</span>
            <span class="pill pill-muted">共 ${items.length} 段</span>
          </div></div>
          <div class="grid g4" style="margin-bottom:14px">
            ${LP.ui.statCard({ icon: 'rewind', label: '分析话术段数', value: items.length, unit: '段', foot: `场次 ${d.date}` })}
            ${LP.ui.statCard({ icon: 'thumbsUp', label: '优秀话术', value: best.length, unit: '段', foot: '留人提升 ≥ 10%' })}
            ${LP.ui.statCard({ icon: 'trendDown', label: '流失话术', value: worst.length, unit: '段', foot: '留人效果为负' })}
            ${LP.ui.statCard({ icon: 'trendUp', label: '最高留人提升', value: maxRet, unit: '%', foot: items.length ? `出现在「${[...items].sort((a, b) => b.retention - a.retention)[0].segment}」环节` : '—' })}
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('回放时间轴 · 话术效果', { icon: 'play', sub: d.sessionTitle, actions: `<div class="tabs"><button class="tab${state.filter === 'all' ? ' active' : ''}" data-filter="all">全部</button><button class="tab${state.filter === 'good' ? ' active' : ''}" data-filter="good">优秀话术</button><button class="tab${state.filter === 'bad' ? ' active' : ''}" data-filter="bad">流失话术</button></div><button class="chip chip-sm${state.sortRetention ? ' active' : ''}" id="te-sort">留人效果排序</button>` })}
            ${list.length ? list.map((t) => `<div class="eff-item${t.retention >= 10 ? ' top' : ''}${t.retention < 0 ? ' bad' : ''}">
              <span class="hl-time">${LP.fmtSec(t.time)}</span>
              <div class="eff-main">
                <div class="row" style="gap:6px"><span class="pill pill-brand">${esc(t.segment)}</span><span class="pill pill-purple">${esc(t.style)}</span><span class="pill ${t.retention >= 10 ? 'pill-ok' : t.retention < 0 ? 'pill-danger' : 'pill-muted'}">${esc(t.verdict)}</span><span class="tiny faint">${esc(t.productName)}</span></div>
                <div class="eff-text">${esc(t.content)}</div>
                <div class="tiny faint" style="margin-top:3px">${esc(t.reason)} · 流失率 ${t.dropRate}%</div>
              </div>
              <div class="eff-metrics"><span class="eff-ret ${t.retention >= 0 ? 'pos' : 'neg'}">${t.retention > 0 ? '+' : ''}${t.retention}%</span><span class="eff-score">评分 ${t.score}</span></div>
              <div class="row" style="gap:5px;flex:0 0 auto">
                ${t.retention >= 10 ? `<button class="btn btn-soft btn-xs" data-save-eff="${esc(t.id)}"${state.savedIds.has(t.id) ? ' disabled' : ''}>${icon('library', 12)}${state.savedIds.has(t.id) ? '已入库' : '入库'}</button>` : ''}
                ${t.retention < 0 ? `<button class="btn btn-ghost btn-xs" data-fix-eff="${esc(t.id)}">${icon('sparkles', 12)}生成替换话术</button>` : ''}
              </div>
            </div>`).join('') : LP.emptyHTML({ icon: 'rewind', title: '该筛选下暂无数据', desc: '切换其他筛选条件，或选择另一场已结束的直播。' })}
          </div>`;
        LP.ui.bindCounters(box);
        box.querySelector('#te-session').addEventListener('change', async (e) => { try { await load(e.target.value); renderBody(); } catch (err) { ctx.err(err); } });
        box.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { state.filter = b.dataset.filter; renderBody(); }));
        box.querySelector('#te-sort').addEventListener('click', () => { state.sortRetention = !state.sortRetention; renderBody(); });
        box.querySelectorAll('[data-save-eff]').forEach((b) => b.addEventListener('click', async () => {
          const t = items.find((x) => x.id === b.dataset.saveEff); if (!t) return;
          b.disabled = true; b.innerHTML = '<span class="spinner sm"></span>';
          try {
            const res = await ctx.call('save_talk_track_to_library', { content: t.content, segment: t.segment, style: t.style, productName: t.productName === '通用' ? '' : t.productName, tags: ['优秀话术', t.segment], source: '话术复盘入库' });
            state.savedIds.add(t.id);
            LP.toast(res.saved.length ? '优秀话术已入库' : (res.skipped[0] ? res.skipped[0].reason : '已存在'), res.saved.length ? 'success' : 'info');
            renderBody();
          } catch (err) { ctx.err(err); b.disabled = false; b.innerHTML = icon('library', 12) + '入库'; }
        }));
        box.querySelectorAll('[data-fix-eff]').forEach((b) => b.addEventListener('click', () => { const t = items.find((x) => x.id === b.dataset.fixEff); if (t) LP.goAgent(`生成一套${t.segment}话术`); }));
      }

      root.querySelector('#te-save-best').addEventListener('click', async (e) => {
        const btn = e.currentTarget; const best = (state.data && state.data.best) || [];
        if (!best.length) { LP.toast('本场没有留人效果达到优秀线的话术', 'info'); return; }
        btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>入库中';
        try {
          const res = await ctx.call('save_talk_track_to_library', { items: best.map((t) => ({ content: t.content, segment: t.segment, style: t.style, productName: t.productName === '通用' ? '' : t.productName, tags: ['优秀话术', t.segment] })), source: '话术复盘入库' });
          best.forEach((t) => state.savedIds.add(t.id));
          LP.toast(res.summary, 'success'); renderBody();
        } catch (err) { ctx.err(err); }
        btn.disabled = false; btn.innerHTML = icon('library', 14) + '优秀话术一键入库';
      });
    }
  };

  /* ================================================================
     15 观众画像
     ================================================================ */
  PAGES['15'] = {
    title: '观众画像',
    async render(root, ctx) {
      const state = { sessions: [], sessionId: '', profile: null, busy: false };
      const COLORS = ['#6366f1', '#8b5cf6', '#22d3ee', '#34d399', '#fbbf24', '#f472b6'];
      root.innerHTML = LP.ui.pageHead({
        icon: 'users', title: '观众画像',
        desc: '观众结构分析：来源渠道、性别年龄、兴趣标签、新老观众占比与地域分布，按场次切换查看。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微解读观众</button>`
      }) + `<div id="m15">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m15');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('看看昨天观众画像'));
      try { await load(''); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function load(sessionId) {
        const res = await ctx.call('query_audience_profile', { sessionId: sessionId || undefined });
        state.sessions = res.sessions || []; state.sessionId = res.session ? res.session.id : ''; state.profile = res.profile; state.message = res.message || '';
      }

      function legend(arr) {
        return `<div class="legend">${arr.map((it, i) => `<div class="legend-item"><span class="lg-dot" style="background:${COLORS[i % COLORS.length]}"></span><span class="lg-name">${esc(it.name)}</span><span class="lg-val">${it.value}%</span></div>`).join('')}</div>`;
      }
      function bars(arr, color) {
        const max = Math.max(...arr.map((x) => x.value), 1);
        return `<div class="rc-bars">${arr.map((x, i) => `<div class="rc-bar-row"><div class="rc-bar-label" style="flex-basis:82px">${esc(x.name)}</div><div class="rc-bar-track" style="height:9px"><div class="rc-bar-fill" data-bar-w="${Math.round((x.value / max) * 100)}" style="width:0;background:${color || 'var(--grad-brand)'}"></div></div><div class="rc-bar-val">${x.value}%</div></div>`).join('')}</div>`;
      }

      function renderBody() {
        const p = state.profile;
        const toolbar = `<div class="glass card spot" style="padding:13px 16px;margin-bottom:14px"><div class="row" style="gap:10px"><span class="small muted">选择场次</span><select class="select" id="ap-session" style="width:auto;min-width:250px;height:36px;padding:5px 32px 5px 11px;font-size:13px">${LP.ui.sessionOptions(state.sessions, state.sessionId, true)}</select>${p ? `<span class="tiny faint" style="margin-left:auto">${esc(p.title)} · 观看 ${LP.fmtNum(p.viewers)} 人</span>` : ''}</div></div>`;
        if (!p) {
          box.innerHTML = toolbar + `<div class="glass card">${LP.emptyHTML({ icon: 'users', title: '暂无观众画像数据', desc: state.message || '该场次尚未开播或暂无数据，请选择已结束的场次。' })}</div>`;
          bindToolbar(); return;
        }
        box.innerHTML = `${toolbar}
          <div class="grid g4" style="margin-bottom:14px">
            ${LP.ui.statCard({ icon: 'eye', label: '观看人数', value: p.viewers, foot: `峰值在线 ${LP.fmtNum(p.peakOnline)} 人` })}
            ${LP.ui.statCard({ icon: 'users', label: '女性观众占比', value: p.gender[0].value, unit: '%', foot: `男性 ${p.gender[1].value}%` })}
            ${LP.ui.statCard({ icon: 'zap', label: '新观众占比', value: p.newVsOld[0].value, unit: '%', foot: `回访观众 ${p.newVsOld[1].value}%` })}
            ${LP.ui.statCard({ icon: 'target', label: '核心年龄段', value: [...p.age].sort((a, b) => b.value - a.value)[0].value, unit: '%', decimals: 0, foot: [...p.age].sort((a, b) => b.value - a.value)[0].name })}
          </div>
          <div class="two-col">
            <div class="stack">
              <div class="two-col even">
                <div class="glass card spot">
                  ${LP.ui.cardHead('来源渠道', { icon: 'activity' })}
                  <div class="donut-wrap"><canvas id="ap-channels" style="width:180px;height:180px;flex:0 0 180px"></canvas>${legend(p.channels)}</div>
                </div>
                <div class="glass card spot">
                  ${LP.ui.cardHead('性别分布', { icon: 'users' })}
                  <div class="donut-wrap"><canvas id="ap-gender" style="width:180px;height:180px;flex:0 0 180px"></canvas>${legend(p.gender.map((g, i) => ({ ...g, name: g.name })))}</div>
                </div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('年龄分布', { icon: 'calendar' })}
                <canvas id="ap-age" class="rc-canvas"></canvas>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('地域分布 TOP', { icon: 'target' })}
                ${bars(p.regions, 'linear-gradient(90deg,#8b5cf6,#22d3ee)')}
              </div>
            </div>
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('兴趣标签', { icon: 'tag' })}
                ${bars(p.interests, 'linear-gradient(90deg,#ec4899,#f472b6)')}
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('新老观众占比', { icon: 'refresh' })}
                <div class="donut-wrap" style="justify-content:center"><canvas id="ap-newold" style="width:170px;height:170px;flex:0 0 170px"></canvas>${legend(p.newVsOld)}</div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('运营提示', { icon: 'info' })}
                <div class="tiny" style="color:var(--text-2);line-height:1.8">
                  · 女性观众占 <b style="color:#e0e7ff">${p.gender[0].value}%</b>，${[...p.age].sort((a, b) => b.value - a.value)[0].name} 是核心人群，讲解话术可优先贴合该人群的痛点与场景。<br>
                  · 「${esc(p.channels[0].name)}」仍是第一流量来源，建议保持短视频预热与直播切片联动。<br>
                  · 兴趣标签集中在 ${p.interests.slice(0, 3).map((i) => '「' + esc(i.name) + '」').join('、')}，选品与卖点提炼可围绕这些方向。
                </div>
                <div class="row" style="margin-top:10px"><button class="btn btn-soft btn-sm" data-go-agent-cur="诊断一下账号">${icon('sparkles', 14)}让小微做账号诊断</button></div>
              </div>
            </div>
          </div>`;
        bindToolbar();
        LP.ui.bindCounters(box);
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
        box.querySelectorAll('[data-go-agent-cur]').forEach((el) => el.addEventListener('click', () => LP.goAgent(el.dataset.goAgentCur)));
        const donut = (id, items, centerValue, centerLabel, size) => {
          const c = box.querySelector('#' + id); if (!c) return;
          LP.Charts.donut(c, { items: items.map((it, i) => ({ name: it.name, value: it.value, color: COLORS[i % COLORS.length] })), height: size, thickness: size * 0.15, centerValue, centerLabel });
        };
        donut('ap-channels', p.channels, p.channels[0].value + '%', p.channels[0].name, 180);
        donut('ap-gender', p.gender, p.gender[0].value + '%', '女性', 180);
        donut('ap-newold', p.newVsOld, p.newVsOld[0].value + '%', '新观众', 170);
        const ageCanvas = box.querySelector('#ap-age');
        if (ageCanvas) LP.Charts.bar(ageCanvas, { items: p.age.map((a, i) => ({ label: a.name.replace('岁', ''), value: a.value, color: COLORS[i % COLORS.length] })), height: 210, valueFormat: (v) => v + '%' });
      }
      function bindToolbar() {
        const sel = box.querySelector('#ap-session'); if (!sel) return;
        sel.addEventListener('change', async (e) => { try { await load(e.target.value); renderBody(); } catch (err) { ctx.err(err); } });
      }
    }
  };

  /* ================================================================
     16 话术库
     ================================================================ */
  PAGES['16'] = {
    title: '话术库',
    async render(root, ctx) {
      const SEGMENTS = (LP.state.meta || {}).segments || ['开场', '留人', '讲解', '逼单', '答疑', '过渡', '收尾'];
      const STYLES = (LP.state.meta || {}).styles || [];
      const state = { filters: { keyword: '', segment: '', style: '', favorite: false, sort: 'recent' }, data: null, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'library', title: '话术库',
        desc: '话术资产管理：按分类、风格、标签筛选与搜索话术，支持新建、编辑、收藏、复制与删除（删除需二次确认）。',
        actions: `<button class="btn btn-primary btn-sm" id="lib-new">${icon('plus', 14)}新建话术</button><button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微找话术</button>`
      }) + `<div id="m16">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m16');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('搜索一下逼单话术'));
      root.querySelector('#lib-new').addEventListener('click', () => openEditor(null));
      try { await reload(); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function reload() {
        const f = state.filters;
        state.data = await ctx.call('search_talk_library', { keyword: f.keyword || undefined, segment: f.segment || undefined, style: f.style || undefined, favorite: f.favorite || undefined, sort: f.sort });
      }

      function listHTML() {
        const d = state.data;
        if (!d.items.length) return `<div class="glass card">${LP.emptyHTML({ icon: 'library', title: d.totalAll ? '没有匹配的话术' : '话术库还是空的', desc: d.totalAll ? '换个关键词或筛选条件试试；也可以新建话术，或让小微生成后入库。' : '在「话术生成」生成话术后点击入库，或让小微直接帮你生成一套。', action: '让小微生成逼单话术', actionIcon: 'sparkles' })}</div>`;
        return d.items.map((t) => `<div class="talk-lib-card" data-id="${esc(t.id)}">
          <div class="tlc-head"><span class="pill pill-brand">${esc(t.category || t.segment)}</span><span class="pill pill-purple">${esc(t.style)}</span>${t.productName ? `<span class="pill pill-muted">${esc(t.productName)}</span>` : '<span class="pill pill-muted">通用</span>'}<span class="pill pill-muted" style="margin-left:auto">${esc(t.source || '手动创建')}</span><button class="fav-btn${t.favorite ? ' on' : ''}" data-fav="${esc(t.id)}" title="${t.favorite ? '取消收藏' : '收藏'}">${icon('star', 16)}</button></div>
          <div class="tlc-text">${esc(t.content)}</div>
          <div class="tlc-foot">
            ${(t.tags || []).map((tg) => `<span class="tag" style="height:21px;font-size:11px">${esc(tg)}</span>`).join('')}
            <span class="tiny faint" style="margin-left:4px">使用 ${t.usage || 0} 次 · ${LP.fmtTime(t.updatedAt || t.createdAt)}</span>
            <div class="tlc-actions"><button class="btn btn-ghost btn-xs" data-copy-lib="${esc(t.id)}">${icon('copy', 12)}复制</button><button class="btn btn-ghost btn-xs" data-edit-lib="${esc(t.id)}">${icon('edit', 12)}编辑</button><button class="btn btn-ghost btn-xs" data-del-lib="${esc(t.id)}" style="color:#fda4af">${icon('trash', 12)}删除</button></div>
          </div>
        </div>`).join('');
      }

      function refreshListOnly() {
        const wrap = box.querySelector('#lib-list-wrap');
        if (wrap) { wrap.innerHTML = listHTML(); bindList(); }
      }

      function renderBody() {
        const d = state.data; const f = state.filters;
        box.innerHTML = `<div class="lib-layout">
          <div class="stack">
            <div class="glass card spot" style="padding:13px">
              <div class="tiny faint" style="padding:2px 8px 8px;letter-spacing:.08em">分类</div>
              <div class="lib-cats" id="lib-cats">
                <button class="lib-cat${!f.segment ? ' active' : ''}" data-cat=""><span>${icon('library', 14)}</span><span>全部话术</span><span class="lc-count">${d.totalAll}</span></button>
                ${d.categories.map((c) => `<button class="lib-cat${f.segment === c.name ? ' active' : ''}" data-cat="${esc(c.name)}"><span>${icon('tag', 14)}</span><span>${esc(c.name)}</span><span class="lc-count">${c.count}</span></button>`).join('')}
              </div>
              <div class="divider" style="margin:10px 0"></div>
              <button class="lib-cat${f.favorite ? ' active' : ''}" id="lib-fav-filter"><span>${icon('star', 14)}</span><span>只看收藏</span><span class="lc-count">${d.stats.favorites}</span></button>
              <div class="field" style="margin-top:10px"><label class="field-label">排序</label><select class="select" id="lib-sort" style="height:34px;font-size:12.5px"><option value="recent"${f.sort === 'recent' ? ' selected' : ''}>最近更新</option><option value="usage"${f.sort === 'usage' ? ' selected' : ''}>使用最多</option><option value="favorite"${f.sort === 'favorite' ? ' selected' : ''}>收藏优先</option></select></div>
              <div class="tiny faint" style="margin-top:10px;line-height:1.7">累计被使用 <b class="mono" style="color:#c7d2fe">${d.stats.usageTotal}</b> 次<br>${d.tags.length} 个标签可检索</div>
            </div>
          </div>
          <div>
            <div class="glass card spot" style="padding:13px 15px;margin-bottom:12px">
              <div class="row" style="gap:10px">
                <div class="input-affix grow" style="min-width:180px"><span class="affix">${icon('search', 15)}</span><input class="input" id="lib-search" placeholder="搜索话术内容、商品名或标签…" value="${esc(f.keyword)}"></div>
                <div class="chip-row" id="lib-styles"><button class="chip chip-sm${!f.style ? ' active' : ''}" data-style="">全部风格</button>${(d.styles || []).map((s) => `<button class="chip chip-sm${f.style === s.name ? ' active' : ''}" data-style="${esc(s.name)}">${esc(s.name)} <span class="mono faint">${s.count}</span></button>`).join('')}</div>
              </div>
            </div>
            <div class="row-between" style="margin-bottom:10px;padding:0 2px"><span class="small muted">共找到 <b style="color:#e0e7ff" class="mono">${d.total}</b> 条${f.keyword ? `（关键词「${esc(f.keyword)}」）` : ''}</span><span class="tiny faint">点击星标可收藏 · 删除需二次确认</span></div>
            <div id="lib-list-wrap">${listHTML()}</div>
          </div>
        </div>`;
        bind();
      }

      function bind() {
        box.querySelectorAll('#lib-cats [data-cat]').forEach((b) => b.addEventListener('click', async () => { state.filters.segment = b.dataset.cat; await reload(); renderBody(); }));
        box.querySelector('#lib-fav-filter').addEventListener('click', async () => { state.filters.favorite = !state.filters.favorite; await reload(); renderBody(); });
        box.querySelector('#lib-sort').addEventListener('change', async (e) => { state.filters.sort = e.target.value; await reload(); renderBody(); });
        box.querySelectorAll('#lib-styles [data-style]').forEach((b) => b.addEventListener('click', async () => { state.filters.style = b.dataset.style; await reload(); renderBody(); }));
        const search = box.querySelector('#lib-search');
        search.addEventListener('input', LP.debounce(async () => {
          state.filters.keyword = search.value.trim();
          try { await reload(); refreshListOnly(); } catch (e) { ctx.err(e); }
        }, 220));
        bindList();
      }

      function bindList() {
        const wrap = box.querySelector('#lib-list-wrap'); if (!wrap) return;
        const items = state.data.items;
        wrap.querySelectorAll('[data-fav]').forEach((b) => b.addEventListener('click', async () => {
          const t = items.find((x) => x.id === b.dataset.fav); if (!t) return;
          try { await ctx.call('update_talk_track', { id: t.id, favorite: !t.favorite }); await reload(); refreshListOnly(); }
          catch (e) { ctx.err(e); }
        }));
        wrap.querySelectorAll('[data-copy-lib]').forEach((b) => b.addEventListener('click', () => { const t = items.find((x) => x.id === b.dataset.copyLib); if (t) LP.copyText(t.content, b); }));
        wrap.querySelectorAll('[data-edit-lib]').forEach((b) => b.addEventListener('click', () => openEditor(items.find((x) => x.id === b.dataset.editLib))));
        wrap.querySelectorAll('[data-del-lib]').forEach((b) => b.addEventListener('click', async () => {
          const t = items.find((x) => x.id === b.dataset.delLib); if (!t) return;
          b.disabled = true; b.innerHTML = '<span class="spinner sm"></span>';
          try {
            const res = await ctx.call('delete_talk_track', { id: t.id });
            LP.toast(res.summary, 'success'); await reload(); renderBody();
          } catch (e) { ctx.err(e); b.disabled = false; b.innerHTML = icon('trash', 12) + '删除'; }
        }));
        const emptyBtn = wrap.querySelector('[data-empty-action]'); if (emptyBtn) emptyBtn.addEventListener('click', () => LP.goAgent('生成一套逼单话术'));
      }

      function openEditor(item) {
        const body = document.createElement('div');
        body.innerHTML = `<div class="stack" style="gap:12px">
          <div class="field"><label class="field-label">话术内容 <span class="req">*</span></label><textarea class="textarea" id="libf-content" rows="5" maxlength="1200" placeholder="输入话术内容…">${item ? esc(item.content) : ''}</textarea></div>
          <div class="row" style="gap:10px">
            <div class="field grow"><label class="field-label">分类 / 环节</label><select class="select" id="libf-seg">${LP.ui.options(SEGMENTS, item ? item.segment : '逼单')}</select></div>
            <div class="field grow"><label class="field-label">话术风格</label><select class="select" id="libf-style">${LP.ui.options(STYLES, item ? item.style : '亲切自然')}</select></div>
          </div>
          <div class="field"><label class="field-label">标签（用逗号分隔）</label><input class="input" id="libf-tags" maxlength="80" placeholder="如：逼单, 通用, 倒计时" value="${item ? esc((item.tags || []).join('，')) : ''}"></div>
          <label class="row small muted" style="gap:7px;cursor:pointer"><input type="checkbox" id="libf-fav" ${item && item.favorite ? 'checked' : ''}> 收藏为常用话术</label>
        </div>`;
        LP.modal({
          title: icon(item ? 'edit' : 'plus', 18) + (item ? ' 编辑话术' : ' 新建话术'), bodyEl: body, size: 'narrow',
          actions: [
            { label: '取消', variant: 'ghost' },
            { label: item ? '保存修改' : '保存话术', variant: 'primary', close: false, onClick: async (close, btn) => {
                const content = body.querySelector('#libf-content').value.trim();
                if (content.length < 4) { LP.toast('话术内容至少 4 个字', 'warn'); return false; }
                const seg = body.querySelector('#libf-seg').value, style = body.querySelector('#libf-style').value;
                const tags = body.querySelector('#libf-tags').value.split(/[，,、\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
                const favorite = body.querySelector('#libf-fav').checked;
                btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
                try {
                  if (item) await ctx.call('update_talk_track', { id: item.id, content, category: seg, segment: seg, style, tags, favorite });
                  else {
                    const r = await ctx.call('save_talk_track_to_library', { content, segment: seg, category: seg, style, tags, source: '手动创建' });
                    if (favorite && r.saved && r.saved[0]) await ctx.call('update_talk_track', { id: r.saved[0].id, favorite: true });
                  }
                  LP.toast(item ? '话术已更新' : '话术已保存到话术库', 'success');
                  close(); await reload(); renderBody();
                  return true;
                } catch (e) { ctx.err(e); btn.disabled = false; btn.innerHTML = item ? '保存修改' : '保存话术'; return false; }
              } }
          ]
        });
      }
    }
  };

  /* ================================================================
     17 周报月报
     ================================================================ */
  PAGES['17'] = {
    title: '周报月报',
    async render(root, ctx) {
      const PERIODS = [['week', '本周'], ['last_week', '上周'], ['month', '本月'], ['last_month', '上月'], ['last7', '近 7 天'], ['last30', '近 30 天']];
      const state = { period: 'week', report: null, channel: '企业微信', target: '运营团队群', history: [], busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'calendar', title: '周报月报',
        desc: '周期数据汇总：GMV、订单、观看、客单价与转化率的汇总与环比对比，可导出报告或推送到外部渠道（需二次确认）。',
        actions: `<button class="btn btn-ghost btn-sm" id="wr-export">${icon('download', 14)}导出 Markdown</button><button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微生成周报</button>`
      }) + `<div id="m17">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m17');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('生成本周周报'));
      root.querySelector('#wr-export').addEventListener('click', () => {
        if (!state.report) { LP.toast('请先生成报告', 'info'); return; }
        const r = state.report; const c = r.current;
        const lines = [`# ${r.label}经营报告（${r.range.start} ~ ${r.range.end}）`, '', r.summary, '', '## 核心指标', '', '| 指标 | 数值 | 环比 |', '|---|---|---|',
          `| 累计 GMV | ¥${c.gmv.toLocaleString()} | ${r.delta.gmv === null ? '—' : (r.delta.gmv >= 0 ? '+' : '') + r.delta.gmv + '%'} |`,
          `| 成交订单 | ${c.orders} 单 | ${r.delta.orders === null ? '—' : (r.delta.orders >= 0 ? '+' : '') + r.delta.orders + '%'} |`,
          `| 观看人数 | ${c.viewers.toLocaleString()} | ${r.delta.viewers === null ? '—' : (r.delta.viewers >= 0 ? '+' : '') + r.delta.viewers + '%'} |`,
          `| 客单价 | ¥${c.avgOrder} | ${r.delta.avgOrder === null ? '—' : (r.delta.avgOrder >= 0 ? '+' : '') + r.delta.avgOrder + '%'} |`,
          `| 成交转化率 | ${c.conversion}% | ${r.delta.conversion === null ? '—' : (r.delta.conversion >= 0 ? '+' : '') + r.delta.conversion + '%'} |`, '', '## 场次明细', ''];
        r.sessions.forEach((s) => lines.push(`- ${s.date} ${s.title}：GMV ¥${s.gmv.toLocaleString()}（完成率 ${s.completion}%），${s.orders} 单，峰值在线 ${s.peakOnline} 人`));
        lines.push('', '---', '由 直播智控台 LivePilot 生成');
        LP.download(`periodic_${r.period}_${r.range.start}.md`, lines.join('\n'), 'text/markdown');
        LP.toast('已导出 Markdown 报告', 'success');
      });
      await generate('week', false);

      async function generate(period, toastIt) {
        state.period = period; state.busy = true;
        box.innerHTML = tabsHTML() + LP.ui.skeleton(2) + `<div class="loading-row" style="margin-top:-20px"><span class="spinner"></span><span>正在汇总周期数据…</span></div>`;
        try {
          const res = await ctx.call('generate_periodic_report', { period });
          state.report = res.report;
          try { const h = await ctx.call('list_periodic_reports', {}); state.history = h.items; } catch (e) { /* ignore */ }
          state.busy = false; renderBody();
          if (toastIt) LP.toast(`已生成${res.report.label}经营报告`, 'success');
        } catch (e) { state.busy = false; ctx.err(e); box.innerHTML = tabsHTML() + `<div class="glass card">${LP.emptyHTML({ icon: 'alert', title: '生成失败', desc: e.message })}</div>`; bindTabs(); }
      }
      function tabsHTML() {
        return `<div class="row" style="justify-content:space-between;margin-bottom:14px;gap:10px"><div class="tabs" id="wr-tabs">${PERIODS.map(([k, l]) => `<button class="tab${state.period === k ? ' active' : ''}" data-period="${k}">${l}</button>`).join('')}</div>${state.report ? `<span class="tiny faint">周期：${esc(state.report.range.start)} ~ ${esc(state.report.range.end)} · 生成于 ${LP.fmtTime(state.report.generatedAt, true)}</span>` : ''}</div>`;
      }
      function bindTabs() { box.querySelectorAll('#wr-tabs [data-period]').forEach((b) => b.addEventListener('click', () => { if (!state.busy) generate(b.dataset.period, false); })); }

      function renderBody() {
        const r = state.report; const c = r.current; const delta = r.delta;
        const maxGmv = Math.max(...r.sessions.map((s) => s.gmv), 1);
        const catBars = r.categories.length ? r.categories.map((cat) => `<div class="rc-bar-row" style="margin-bottom:9px"><div class="rc-bar-label" style="flex-basis:84px">${esc(cat.name)}</div><div class="rc-bar-track" style="height:9px"><div class="rc-bar-fill" data-bar-w="${Math.round((cat.gmv / Math.max(...r.categories.map((x) => x.gmv), 1)) * 100)}" style="width:0"></div></div><div class="rc-bar-val" style="flex-basis:56px">¥${LP.fmtCompact(cat.gmv)}</div></div>`).join('') : '<div class="tiny faint">暂无数据</div>';
        const hasData = c.sessions > 0;
        box.innerHTML = `${tabsHTML()}
          ${hasData ? `<div class="period-big">
            <div class="pb-main"><div class="pb-label">${esc(r.label)}累计 GMV</div><div class="pb-val">¥${LP.fmtNum(c.gmv)}</div></div>
            <div class="row" style="gap:8px">${delta.gmv !== null ? `<span class="delta ${delta.gmv >= 0 ? 'up' : 'down'}">${delta.gmv >= 0 ? '▲' : '▼'} ${Math.abs(delta.gmv)}% 环比</span>` : '<span class="delta flat">无上期对比</span>'}<span class="tiny faint">共 ${c.sessions} 场直播 · ${c.hours} 小时</span></div>
          </div>
          <div class="grid g4" style="margin-bottom:14px">
            ${LP.ui.statCard({ icon: 'trendUp', label: '累计 GMV', value: c.gmv, money: true, delta: delta.gmv })}
            ${LP.ui.statCard({ icon: 'checklist', label: '成交订单', value: c.orders, unit: '单', delta: delta.orders, foot: `场均 ${LP.fmtNum(Math.round(c.orders / c.sessions))} 单` })}
            ${LP.ui.statCard({ icon: 'users', label: '观看人数', value: c.viewers, delta: delta.viewers, foot: `场均 ${LP.fmtCompact(Math.round(c.viewers / c.sessions))} 人` })}
            ${LP.ui.statCard({ icon: 'target', label: '成交转化率', value: c.conversion, unit: '%', decimals: 2, delta: delta.conversion, foot: `客单价 ¥${c.avgOrder} · 场均 GMV ¥${LP.fmtCompact(Math.round(c.gmv / c.sessions))}` })}
          </div>
          <div class="two-col">
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('各场 GMV 表现', { icon: 'activity', sub: `${c.sessions} 场` })}
                <canvas id="wr-chart" class="rc-canvas"></canvas>
                <div class="rc-note">柱状为各场 GMV，悬停可查看完成率与目标。</div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('场次明细', { icon: 'list' })}
                <div class="table-wrap"><table class="table table-compact"><thead><tr><th>日期</th><th>场次</th><th class="right">GMV</th><th class="right">完成率</th><th class="right">订单</th><th class="right">峰值在线</th></tr></thead><tbody>
                  ${r.sessions.map((s) => `<tr><td class="mono">${esc(s.date.slice(5))}</td><td>${esc(s.title)}</td><td class="right num">¥${LP.fmtNum(s.gmv)}</td><td class="right"><span class="pill ${s.completion >= 100 ? 'pill-ok' : 'pill-warn'}">${s.completion}%</span></td><td class="right num">${LP.fmtNum(s.orders)}</td><td class="right num">${LP.fmtNum(s.peakOnline)}</td></tr>`).join('')}
                </tbody></table></div>
              </div>
            </div>
            <div class="stack">
              <div class="glass card spot">
                ${LP.ui.cardHead('品类 GMV 结构', { icon: 'layers' })}
                ${catBars}
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('推送报告到渠道', { icon: 'send', sub: '高风险操作需确认' })}
                <div class="row" style="gap:10px;align-items:flex-end;margin-bottom:10px">
                  <div class="field" style="flex:0 0 120px"><label class="field-label">渠道</label><select class="select" id="wr-channel">${LP.ui.options(['企业微信', '邮件', '钉钉'], state.channel)}</select></div>
                  <div class="field grow"><label class="field-label">接收对象</label><input class="input" id="wr-target" maxlength="60" value="${esc(state.target)}"></div>
                </div>
                <button class="btn btn-soft btn-block" id="wr-send">${icon('send', 14)}发送${esc(r.label)}报告</button>
                <div class="tiny faint" style="margin-top:8px">单机环境通过本地渠道模拟发送并写入调用记录；发送前会弹出二次确认。</div>
              </div>
              <div class="glass card spot">
                ${LP.ui.cardHead('历史报告', { icon: 'clock', sub: `${state.history.length} 份` })}
                ${state.history.length ? state.history.slice(0, 6).map((h) => `<div class="list-item" style="padding:8px 4px"><span class="li-ico" style="width:26px;height:26px;flex-basis:26px">${icon('calendar', 13)}</span><div class="li-main"><div class="li-title" style="font-size:12.5px">${esc(h.label)} <span class="tiny faint mono" style="font-weight:400">${esc(h.range.start)} ~ ${esc(h.range.end)}</span></div><div class="li-desc" style="font-size:11.5px">${LP.timeAgo(h.generatedAt)} 生成</div></div></div>`).join('') : '<div class="tiny faint">暂无历史报告</div>'}
              </div>
            </div>
          </div>` : `<div class="glass card">${LP.emptyHTML({ icon: 'calendar', title: `${esc(r.label)}内暂无已结束的直播场次`, desc: '换一个周期试试，例如「本周」或「近 7 天」。', action: '查看本周报告', actionIcon: 'refresh' })}</div>`}`;
        bindTabs();
        LP.ui.bindCounters(box);
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
        if (!hasData) { const b = box.querySelector('[data-empty-action]'); if (b) b.addEventListener('click', () => generate('week', false)); return; }
        const canvas = box.querySelector('#wr-chart');
        if (canvas) LP.Charts.bar(canvas, {
          height: 230, items: r.sessions.map((s) => ({ label: s.date.slice(5), value: s.gmv, tipTitle: `${s.title} · 完成率 ${s.completion}%` })), valueFormat: (v) => 'GMV ¥' + LP.fmtNum(v)
        });
        box.querySelector('#wr-channel').addEventListener('change', (e) => { state.channel = e.target.value; });
        box.querySelector('#wr-target').addEventListener('input', (e) => { state.target = e.target.value; });
        box.querySelector('#wr-send').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>发送中';
          try {
            const res = await ctx.call('send_periodic_report', { reportId: r.id, channel: state.channel, target: state.target || '运营团队群' });
            LP.toast(res.summary, 'success');
          } catch (err) { ctx.err(err); }
          btn.disabled = false; btn.innerHTML = icon('send', 14) + `发送${r.label}报告`;
        });
      }
    }
  };
})();
