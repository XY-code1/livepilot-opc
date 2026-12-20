/* 工作台（首页总览） */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;
  LP.pages = LP.pages || {};

  const QUICK_MODULES = [
    ['01', 'script', '生成直播脚本', '按环节一键成稿'], ['02', 'layers', '排品与选品', '拖拽排品 · 目标拆解'],
    ['03', 'message', '生成话术', '逼单 / 留人 / 开场'], ['08', 'teleprompter', '提词器', '直播中实时提词'],
    ['09', 'activity', '实时看板', '在线 / GMV / 转化'], ['13', 'report', '复盘报告', '漏斗 · 掉量 · 建议'],
    ['16', 'library', '话术库', '沉淀与复用资产'], ['18', 'pulse', '账号诊断', '健康度与增长建议']
  ];

  function greeting() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 11) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  LP.pages.home = {
    title: '工作台',
    async render(root, ctx) {
      root.innerHTML = `<div class="page-head"><div class="page-head-main"><div class="page-head-title"><span class="ph-icon">${icon('home', 20)}</span><span>工作台</span></div><div class="page-head-desc">加载中…</div></div></div>` + LP.ui.skeleton(4);
      let data;
      try { data = await ctx.get('/api/ref/overview'); }
      catch (e) { root.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      const w = data.weekly || { current: {}, delta: {}, sessions: [] };
      const cur = w.current || {}; const delta = w.delta || {};
      const st = data.stats || {};
      const planned = data.planned;
      const now = new Date();
      const dateStr = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日`;

      const horizon = planned
        ? `下一场「<strong>${esc(planned.title)}</strong>」将于 ${esc(planned.date)} ${esc(planned.startTime)} 开播${planned.checklist ? `，开播清单已完成 ${planned.checklist.checked}/${planned.checklist.total} 项` : ''}。`
        : '当前没有待开播的场次，可以让我帮你准备下一场直播。';

      const html = `
      <div class="home-hero">
        <div class="hero-inner">
          <div class="hero-greet">
            <div class="hg-hello">${icon('sparkles', 14)} ${greeting()}，小凡 · ${esc(dateStr)}</div>
            <h2>把一场直播，从筹备到复盘<br>交给 <span class="text-grad">小微</span></h2>
            <p>${horizon} 排品、脚本、话术、预热、提醒，一句话就能调度 22 个模块完成；改数据、发消息之前都会先向你确认。</p>
            <div class="hero-actions">
              <button class="btn btn-primary btn-lg" data-action="agent-prepare">${icon('sparkles', 17)}一句话准备下一场</button>
              <button class="btn btn-ghost" data-go="#/agent">${icon('message', 15)}打开智能体</button>
              <button class="btn btn-ghost" data-go="#/m/09">${icon('activity', 15)}实时看板</button>
            </div>
          </div>
          <div class="hero-side">
            <div class="hero-chip"><div class="hc-label">${icon('trendUp', 12)} 本周 GMV</div><div class="hc-val">¥${LP.fmtCompact(cur.gmv || 0)}<small>${delta.gmv === null || delta.gmv === undefined ? '' : (delta.gmv >= 0 ? '↑ ' : '↓ ') + Math.abs(delta.gmv) + '%'}</small></div></div>
            <div class="hero-chip"><div class="hc-label">${icon('calendar', 12)} 本周开播</div><div class="hc-val">${cur.sessions || 0}<small>场</small></div></div>
            <div class="hero-chip"><div class="hc-label">${icon('checklist', 12)} 开播待办</div><div class="hc-val">${st.pendingTodos || 0}<small>项</small></div></div>
            <div class="hero-chip"><div class="hc-label">${icon('crown', 12)} 高价值粉丝</div><div class="hc-val">${st.fanHighValue || 0}<small>位</small></div></div>
          </div>
        </div>
      </div>

      <div class="grid g4" style="margin-top:16px">
        ${LP.ui.statCard({ icon: 'trendUp', label: '本周累计 GMV', value: cur.gmv || 0, money: true, delta: delta.gmv, foot: `累计 ${cur.orders || 0} 单` })}
        ${LP.ui.statCard({ icon: 'target', label: '平均成交转化率', value: cur.conversion || 0, unit: '%', decimals: 2, delta: delta.conversion, foot: '订单 / 深度观看人数' })}
        ${LP.ui.statCard({ icon: 'activity', label: '本周观看人数', value: cur.viewers || 0, delta: delta.viewers, foot: `场均 ${cur.sessions ? LP.fmtCompact(Math.round((cur.viewers || 0) / cur.sessions)) : 0} 人` })}
        ${LP.ui.statCard({ icon: 'library', label: '话术库资产', value: st.talkCount || 0, unit: '条', foot: `${st.productCount || 0} 款商品 · ${st.agentRuns || 0} 次智能体执行` })}
      </div>

      <div class="two-col" style="margin-top:16px">
        <div class="stack">
          <div class="glass card spot">
            ${LP.ui.cardHead('即将开播', { icon: 'calendar', sub: planned ? `${planned.date} ${planned.startTime}` : '', actions: planned ? `<button class="btn btn-ghost btn-sm" data-go="#/m/07">${icon('checklist', 14)}开播清单</button><button class="btn btn-soft btn-sm" data-go="#/m/01">${icon('script', 14)}去准备脚本</button>` : '' })}
            ${planned ? `
              <div class="row" style="align-items:flex-start;gap:16px">
                <div class="grow" style="min-width:220px">
                  <div style="font-size:17px;font-weight:650">${esc(planned.title)}</div>
                  <div class="small muted" style="margin-top:4px">${esc(planned.category || '')} · 目标 GMV ¥${LP.fmtNum(planned.gmvTarget)} · ${esc(planned.startTime)}–${esc(planned.endTime)}</div>
                  <div class="chip-row" style="margin-top:10px">
                    <span class="pill ${planned.hasSchedule ? 'pill-ok' : 'pill-muted'}">${icon(planned.hasSchedule ? 'check' : 'clock', 11)} 排品方案</span>
                    <span class="pill ${planned.scriptCount ? 'pill-ok' : 'pill-muted'}">${icon(planned.scriptCount ? 'check' : 'clock', 11)} 直播脚本${planned.scriptCount ? ' ×' + planned.scriptCount : ''}</span>
                    <span class="pill ${planned.promoCount ? 'pill-ok' : 'pill-muted'}">${icon(planned.promoCount ? 'check' : 'clock', 11)} 预热文案${planned.promoCount ? ' ×' + planned.promoCount : ''}</span>
                  </div>
                </div>
                <div style="min-width:180px;flex:0 0 200px">
                  <div class="row-between small"><span class="muted">开播清单进度</span><span class="mono">${planned.checklist ? planned.checklist.checked + '/' + planned.checklist.total : '—'}</span></div>
                  <div class="progress" style="margin-top:7px"><div class="progress-fill" data-bar-w="${planned.checklist ? Math.round((planned.checklist.checked / planned.checklist.total) * 100) : 0}" style="width:0"></div></div>
                  <button class="btn btn-soft btn-sm btn-block" style="margin-top:12px" data-action="agent-prepare">${icon('wand', 14)}让小微补齐筹备</button>
                </div>
              </div>` : `<div class="empty" style="padding:26px 10px"><div class="empty-orb">${icon('calendar', 24)}</div><div class="empty-title">暂无待开播场次</div><div class="empty-desc">告诉小微开播时间与品类，就能一键完成整场筹备。</div><button class="btn btn-primary btn-sm" data-action="agent-prepare">${icon('sparkles', 14)}让小微准备一场直播</button></div>`}
          </div>

          <div class="glass card spot">
            ${LP.ui.cardHead('近期场次 GMV 趋势', { icon: 'trendUp', sub: data.trend && data.trend.length ? `近 ${data.trend.length} 场` : '' })}
            ${data.trend && data.trend.length ? `<canvas id="home-trend" class="rc-canvas"></canvas><div class="rc-note">柱状为各场 GMV，悬停可查看目标对比；累计 ${LP.fmtMoney(data.trend.reduce((a, b) => a + b.gmv, 0))}</div>` : LP.emptyHTML({ icon: 'trendUp', title: '暂无已结束场次', desc: '完成一场直播后，这里会展示 GMV 趋势。' })}
          </div>
        </div>

        <div class="stack">
          <div class="glass card spot">
            ${LP.ui.cardHead('最近智能体执行', { icon: 'brain', actions: `<button class="btn btn-ghost btn-sm" data-go="#/agent">${icon('arrowRight', 14)}进入智能体</button>` })}
            ${(data.recentRuns || []).length ? data.recentRuns.map((r) => `<button class="list-item clickable" data-run-id="${esc(r.id)}" style="width:100%;text-align:left">
                <span class="li-ico">${icon('sparkles', 15)}</span>
                <span class="li-main"><span class="li-title">${esc(r.userText)} <span class="pill ${r.status === 'done' ? 'pill-ok' : r.status === 'error' ? 'pill-danger' : 'pill-warn'}" style="height:19px;font-size:10px">${r.status === 'done' ? '已完成' : r.status === 'error' ? '失败' : '待确认'}</span></span>
                <span class="li-desc">${esc(r.intentLabel)} · ${r.steps} 个步骤 · ${LP.timeAgo(r.time)}</span></span>
              </button>`).join('') : LP.emptyHTML({ icon: 'sparkles', title: '还没有执行记录', desc: '点击右下角「问智能体」，一句话就能调起 22 个模块。', action: '让小微准备一场直播', actionIcon: 'wand' })}
          </div>

          ${data.lastSession ? `<div class="glass card spot">
            ${LP.ui.cardHead('上一场复盘摘要', { icon: 'report', sub: data.lastSession.date, actions: `<button class="btn btn-ghost btn-sm" data-go="#/m/13">${icon('arrowRight', 14)}完整报告</button>` })}
            <div style="font-size:14px;font-weight:600">${esc(data.lastSession.title)}</div>
            <div class="info-tiles" style="margin-top:10px">
              <div class="info-tile"><div class="it-label">GMV</div><div class="it-val">¥${LP.fmtCompact(data.lastSession.gmv)}</div><div class="it-sub">完成率 ${data.lastSession.completion}%</div></div>
              <div class="info-tile"><div class="it-label">峰值在线</div><div class="it-val">${LP.fmtNum(data.lastSession.peakOnline)}</div><div class="it-sub">转化率 ${data.lastSession.conversion}%</div></div>
              <div class="info-tile"><div class="it-label">成交订单</div><div class="it-val">${LP.fmtNum(data.lastSession.orders)}</div><div class="it-sub">${(data.lastSession.dropWindows || []).length ? '存在掉量窗口' : '曲线平稳'}</div></div>
            </div>
            ${(data.lastSession.dropWindows || []).length ? `<div class="banner banner-warn" style="margin-top:11px">${icon('alert', 15)}<span>掉量窗口：第 ${data.lastSession.dropWindows.map((d) => `${d.start}–${d.end} 分钟（↓${d.drop}%）`).join('、')}。<button class="btn btn-ghost btn-xs" data-suggest-agent="分析昨天直播为什么掉人" style="margin-left:6px">${icon('sparkles', 12)}让小微分析原因</button></span></div>` : ''}
          </div>` : ''}
        </div>
      </div>

      <div class="quick-section">
        <div class="section-title"><span class="st-bar"></span>快捷入口<span class="st-sub">22 个模块覆盖直播全流程</span></div>
        <div class="qm-grid">
          ${QUICK_MODULES.map(([id, ico, title, desc]) => `<button class="glass qm-card spot card-hover" data-go="#/m/${id}"><span class="qm-icon">${icon(ico, 18)}</span><span class="qm-main"><span class="qm-title"><span class="qm-num">${id}</span>${esc(title)}</span><span class="qm-desc" style="display:block">${esc(desc)}</span></span></button>`).join('')}
        </div>
      </div>`;
      root.innerHTML = html;
      LP.ui.bindCounters(root);
      root.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));

      if (data.trend && data.trend.length) {
        const canvas = root.querySelector('#home-trend');
        if (canvas) LP.Charts.bar(canvas, {
          height: 210,
          items: data.trend.map((s) => ({ label: s.date.slice(5), value: s.gmv, tipTitle: `${s.title}（目标 ¥${LP.fmtCompact(s.target)}）` })),
          valueFormat: (v) => 'GMV ¥' + LP.fmtNum(v)
        });
      }
      root.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => ctx.go(el.dataset.go)));
      root.querySelectorAll('[data-action="agent-prepare"]').forEach((el) => el.addEventListener('click', () => LP.goAgent('帮我准备明天晚8点的美妆专场')));
      root.querySelectorAll('[data-suggest-agent]').forEach((el) => el.addEventListener('click', () => LP.goAgent(el.dataset.suggestAgent)));
      root.querySelectorAll('[data-run-id]').forEach((el) => el.addEventListener('click', () => LP.openRunTrace(el.dataset.runId)));
      const emptyAction = root.querySelector('[data-empty-action]');
      if (emptyAction) emptyAction.addEventListener('click', () => LP.goAgent('帮我准备明天晚8点的美妆专场'));
    }
  };
})();
