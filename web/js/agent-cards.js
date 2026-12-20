/* 智能体结果卡渲染（纯 HTML 字符串 + 图表挂载） */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc;
  let chartSeq = 0;
  LP._charts = LP._charts || {};

  LP.registerChart = function (kind, opts) {
    const id = 'ch' + (++chartSeq);
    LP._charts[id] = { kind, opts };
    return `<canvas class="rc-canvas" data-chart-id="${id}"></canvas>`;
  };
  LP.mountCharts = function (root) {
    if (!root) return;
    root.querySelectorAll('canvas[data-chart-id]').forEach((cv) => {
      if (cv.__mounted) return;
      const cfg = LP._charts[cv.dataset.chartId];
      if (!cfg) return;
      cv.__mounted = true;
      const fn = LP.Charts[cfg.kind];
      if (fn) fn(cv, cfg.opts);
    });
    root.querySelectorAll('[data-bar-w]').forEach((el) => {
      if (el.__barDone) return; el.__barDone = true;
      requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; });
    });
  };

  function head(icon, title, badges) {
    return `<div class="rc-head"><span class="rc-ico">${LP.icon(icon, 14)}</span><div class="rc-title">${esc(title || '')}</div>${badges || ''}</div>`;
  }
  function note(t) { return t ? `<div class="rc-note">${esc(t)}</div>` : ''; }

  /* ---------------- 各类型卡片 ---------------- */
  const R = {};

  R.metrics = function (c) {
    const items = (c.items || []).map((it) => {
      const val = it.money ? '¥' + LP.fmtCompact(it.value) : (typeof it.value === 'number' ? LP.fmtNum(it.value) : esc(it.value));
      let delta = '';
      if (it.delta !== undefined && it.delta !== null) {
        const up = it.delta >= 0;
        delta = `<span class="m-delta ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${LP.fmtNum(Math.abs(it.delta))}${esc(it.deltaUnit || '')}</span>`;
      }
      return `<div class="rc-metric"><div class="m-label">${esc(it.label)}</div><div class="m-val">${val}${it.unit ? `<span class="u">${esc(it.unit)}</span>` : ''}${delta}</div></div>`;
    }).join('');
    return head(c.icon || 'activity', c.title, c.badge || '') + `<div class="rc-body"><div class="rc-metrics">${items}</div>${note(c.note)}</div>`;
  };

  R.chart = function (c) {
    const opts = {
      points: c.points || [], height: c.height || 180, windows: (c.windows || []).map((w) => ({ start: w.start, end: w.end, label: `↓${w.drop}%` })),
      xUnit: c.xUnit || ' 分', color: c.color, color2: c.color2,
      tooltip: (p) => `<div class="tt-title">第 ${p.x} 分钟</div><div class="tt-row"><span class="tt-dot" style="background:#22d3ee"></span>在线 ${LP.fmtNum(p.y)} 人</div>`
    };
    return head(c.icon || 'trendUp', c.title, c.badge || '') + `<div class="rc-body">${LP.registerChart('line', opts)}${note(c.note)}</div>`;
  };

  R.talks = function (c) {
    const items = (c.items || []).map((t, i) => `<div class="rc-talk">
      <div class="rc-talk-meta">
        ${t.segment ? `<span class="pill pill-brand">${esc(t.segment)}</span>` : ''}
        ${t.style ? `<span class="pill pill-purple">${esc(t.style)}</span>` : ''}
        ${t.productName ? `<span class="pill pill-muted">${esc(t.productName)}</span>` : ''}
        <button class="btn btn-ghost btn-xs" data-copy-talk="${i}" title="复制话术">${LP.icon('copy', 12)}复制</button>
      </div>
      <div class="rc-talk-text">${esc(t.content)}</div>
    </div>`).join('');
    return head(c.icon || 'message', c.title || '话术', c.subtitle ? `<span class="pill pill-muted">${esc(c.subtitle)}</span>` : '') +
      `<div class="rc-body" data-talks-root>${items}${c.note ? note(c.note) : ''}${c.saveHint === false ? '' : `<div class="row" style="margin-top:9px"><button class="sugg-chip" data-suggest="把刚刚的话术入库">${LP.icon('library', 13)}让小微存入话术库</button></div>`}</div>`;
  };

  R.script = function (c) {
    const secs = (c.sections || []).map((s) => `<div class="rc-script-sec">
      <div class="rc-script-head"><span class="rc-script-name">${esc(s.name)}</span><span class="rc-script-dur">${esc(s.duration)} 分钟</span>${s.productName ? `<span class="rc-script-prod">${esc(s.productName)}</span>` : ''}</div>
      <div class="rc-script-text">${esc(s.content)}</div>
    </div>`).join('');
    return head(c.icon || 'script', c.title || '直播脚本', (c.style ? `<span class="pill pill-purple">${esc(c.style)}</span>` : '') + (c.totalDuration ? `<span class="pill pill-cyan">约 ${esc(c.totalDuration)} 分钟</span>` : '')) +
      `<div class="rc-body" data-script-root>${secs}</div>`;
  };

  R.schedule = function (c) {
    const items = (c.items || []).map((it) => `<div class="rc-mini">
      <span class="rm-idx">${esc(it.order)}</span>
      <div class="rm-main"><div class="rm-title">${esc(it.name)} <span class="pill ${it.type === '利润' ? 'pill-purple' : it.type === '引流' ? 'pill-cyan' : 'pill-warn'}" style="height:19px;font-size:10px;vertical-align:1px">${esc(it.type)}</span></div>
        <div class="rm-sub">¥${esc(it.price)} · 预计 ${esc(it.units)} 件 · 毛利 ${esc(it.marginRate)}%${it.stockOk === false ? ' · <span style="color:#fda4af">库存不足</span>' : ''}</div></div>
      <div class="rm-right">¥${LP.fmtCompact(it.targetGmv)}</div>
    </div>`).join('');
    const warns = (c.warnings || []).map((w) => `<div class="rc-mini" style="border-color:rgba(251,191,36,.2);background:rgba(251,191,36,.05)"><span style="color:#fde68a">${LP.icon('alert', 13)}</span><div class="rm-main"><div class="rm-sub" style="margin:0;color:#e9d8a6">${esc(w)}</div></div></div>`).join('');
    return head(c.icon || 'layers', c.title || '排品方案', `<span class="pill pill-cyan">目标 ¥${LP.fmtCompact(c.targetGmv)}</span>`) +
      `<div class="rc-body"><div class="rc-mini-list">${items}</div>${warns ? `<div class="rc-mini-list" style="margin-top:7px">${warns}</div>` : ''}${note(c.sessionTitle ? '场次：' + c.sessionTitle + (c.avgMargin ? ' · 平均毛利 ' + c.avgMargin + '%' : '') : '')}</div>`;
  };

  R.promo = function (c) {
    const copies = (c.copies || []).map((cp, i) => `<div class="rc-talk">
      <div class="rc-talk-meta"><span class="pill pill-cyan">${esc(c.platform || '')}</span><strong style="font-size:12.5px">${esc(cp.title || '文案')}</strong>
        <button class="btn btn-ghost btn-xs" data-copy-promo="${i}" style="margin-left:auto">${LP.icon('copy', 12)}复制</button></div>
      <div class="rc-talk-text" style="white-space:pre-wrap">${esc(cp.content)}</div>
      ${cp.hashtags && cp.hashtags.length ? `<div class="row" style="margin-top:6px;gap:5px">${cp.hashtags.map((h) => `<span class="tag">${esc(h)}</span>`).join('')}</div>` : ''}
      ${cp.bestTime ? `<div class="rc-note" style="margin-top:5px">${LP.icon('clock', 11)} 建议发布：${esc(cp.bestTime)}</div>` : ''}
    </div>`).join('');
    return head(c.icon || 'megaphone', `${c.platform || ''} 预热文案`, c.sessionTitle ? `<span class="pill pill-muted">${esc(c.sessionTitle)}</span>` : '') +
      `<div class="rc-body" data-promo-root>${copies}<div class="row" style="margin-top:8px"><button class="sugg-chip" data-suggest="把预热文案推送到${esc(c.platform || '抖音')}">${LP.icon('send', 13)}推送到${esc(c.platform || '抖音')}</button></div></div>`;
  };

  R.selling = function (c) {
    const pts = (c.points || []).map((p, i) => `<div class="rc-mini"><span class="rm-idx">${i + 1}</span><div class="rm-main"><div class="rm-title">${esc(p.feature)}</div><div class="rm-sub">${esc(p.benefit)}${p.proof ? ' · ' + esc(p.proof) : ''}</div></div></div>`).join('');
    return head(c.icon || 'gem', `「${c.name}」核心卖点`, `<span class="pill pill-brand">${(c.points || []).length} 个卖点</span>`) +
      `<div class="rc-body"><div class="rc-mini-list">${pts}</div>
      <div style="margin-top:10px"><div class="tiny faint" style="margin-bottom:5px">用户痛点</div><div class="chip-row">${(c.painPoints || []).map((x) => `<span class="tag" style="color:#fecdd3;background:rgba(251,113,133,.08)">${esc(x)}</span>`).join('')}</div></div>
      <div style="margin-top:9px"><div class="tiny faint" style="margin-bottom:5px">使用场景</div><div class="chip-row">${(c.scenes || []).map((x) => `<span class="tag" style="color:#a5f3fc;background:rgba(34,211,238,.08)">${esc(x)}</span>`).join('')}</div></div></div>`;
  };

  R.competitor = function (c) {
    const r = c.report || {};
    const dims = (r.dimensions || []).map((d) => `<div style="margin-top:10px"><div class="row" style="justify-content:space-between"><strong style="font-size:12.5px">${esc(d.label)}</strong><span class="mono tiny" style="color:#c7d2fe">${esc(d.score)} 分</span></div>
      <div class="progress thin" style="margin:5px 0 7px"><div class="progress-fill" data-bar-w="${esc(d.score)}" style="width:0"></div></div>
      <ul class="dim-findings">${d.findings.map((f, i) => `<li><span class="num">0${i + 1}</span><span>${esc(f)}</span></li>`).join('')}</ul></div>`).join('');
    return head(c.icon || 'target', `竞品分析 · ${r.account || ''}`, `<span class="pill pill-cyan">综合 ${esc(r.overallScore)} 分</span>`) +
      `<div class="rc-body"><div class="row" style="gap:6px;margin-bottom:4px">${r.benchmark ? `<span class="tag">客单价 ¥${esc(r.benchmark.avgPrice)}</span><span class="tag">${esc(r.benchmark.talkStyle)}</span><span class="tag">场均 ${esc(r.benchmark.avgDuration)} 分钟</span>` : ''}</div>${dims}
      <div style="margin-top:10px"><div class="tiny faint" style="margin-bottom:5px">可落地借鉴</div><div class="rc-mini-list">${(r.takeaways || []).map((t, i) => `<div class="rc-mini"><span class="rm-idx">${i + 1}</span><div class="rm-main"><div class="rm-title">${esc(t.title)} <span class="pill ${t.priority === '高' ? 'pill-cyan' : 'pill-muted'}" style="height:18px;font-size:10px">${esc(t.priority)}优先</span></div><div class="rm-sub">${esc(t.desc)}</div></div></div>`).join('')}</div></div></div>`;
  };

  R.checklist = function (c) {
    const groups = (c.groups || []).map((g) => `<div style="margin-bottom:8px"><div class="row" style="justify-content:space-between"><span class="tiny">${esc(g.name)}</span><span class="tiny mono faint">${g.checked}/${g.total}</span></div><div class="progress thin" style="margin-top:4px"><div class="progress-fill ${g.percent >= 100 ? 'ok' : ''}" data-bar-w="${g.percent}" style="width:0"></div></div></div>`).join('');
    const todo = (c.todo || []).map((t) => `<div class="rc-mini"><span class="rm-idx" style="background:rgba(251,191,36,.16);color:#fde68a">${LP.icon('clock', 11)}</span><div class="rm-main"><div class="rm-title">${esc(t.label)}</div><div class="rm-sub">${esc(t.group)}</div></div></div>`).join('');
    return head(c.icon || 'checklist', `开播清单 · ${c.sessionTitle || ''}`, `<span class="pill pill-cyan">${c.progress ? c.progress.percent : 0}%</span>`) +
      `<div class="rc-body"><div class="row" style="gap:10px;margin-bottom:10px">${c.targets ? `<span class="tag">GMV ¥${LP.fmtCompact(c.targets.gmv)}</span><span class="tag">在线 ${esc(c.targets.online)}</span><span class="tag">转化 ${esc(c.targets.conversion)}%</span>` : ''}</div>
      ${groups}${todo ? `<div style="margin-top:8px"><div class="tiny faint" style="margin-bottom:5px">待办事项</div><div class="rc-mini-list">${todo}</div></div>` : ''}</div>`;
  };

  R.danmaku = function (c) {
    const pts = (c.points || []).map((p) => ({ x: p.minute, y: p.sentiment }));
    const qs = (c.questions || []).map((q) => `<span class="tag">${esc(q.q)} <b class="mono" style="color:#a5f3fc">×${esc(q.count)}</b></span>`).join('');
    const alerts = (c.alerts || []).slice(0, 3).map((a) => `<div class="alert-item ${a.level}"><span class="al-ico">${LP.icon(a.level === 'danger' ? 'alert' : 'info', 14)}</span><div class="al-main"><strong>${esc(a.keyword)}</strong> × ${esc(a.count)} <span class="al-sample">· ${esc(a.sample)}</span></div></div>`).join('');
    return head(c.icon || 'chat', `弹幕分析 · ${c.sessionTitle || ''}`, `<span class="pill ${c.avgSentiment >= 65 ? 'pill-ok' : 'pill-warn'}">平均情绪 ${esc(c.avgSentiment)} 分</span>`) +
      `<div class="rc-body">${LP.registerChart('line', { points: pts, height: 150, color: '#a78bfa', color2: '#22d3ee', minY: 0, xUnit: ' 分', windows: c.lowPoint ? [{ start: Math.max(0, c.lowPoint.minute - 2), end: c.lowPoint.minute + 4, label: `低点 ${c.lowPoint.sentiment}` }] : [], tooltip: (p) => `<div class="tt-title">第 ${p.x} 分钟</div><div class="tt-row"><span class="tt-dot" style="background:#a78bfa"></span>情绪 ${p.y} 分</div>` })}
      ${qs ? `<div class="chip-row" style="margin-top:9px">${qs}</div>` : ''}${alerts ? `<div style="margin-top:9px">${alerts}</div>` : ''}
      ${(c.dropSignals || []).length ? `<div class="tiny faint" style="margin-top:7px">流失信号：${c.dropSignals.slice(0, 3).map((s) => `「${esc(s.content)}」`).join('、')}</div>` : ''}</div>`;
  };

  R.review = function (c) {
    const r = c.report || {};
    const m = r.metrics || {};
    const tiles = [
      ['GMV', '¥' + LP.fmtCompact(m.gmv || 0), `完成率 ${m.completion || 0}%`],
      ['成交订单', LP.fmtNum(m.orders || 0), `客单价 ¥${m.avgOrder || 0}`],
      ['峰值在线', LP.fmtNum(m.peakOnline || 0), `平均 ${LP.fmtNum(m.avgOnline || 0)} 人`],
      ['成交转化率', (m.conversion || 0) + '%', `观看 ${LP.fmtCompact(m.viewers || 0)} 人`]
    ].map(([l, v, s]) => `<div class="rc-metric"><div class="m-label">${l}</div><div class="m-val" style="font-size:16px">${v}</div><div class="m-delta" style="color:var(--text-3);margin-left:0">${s}</div></div>`).join('');
    const funnel = (r.funnel || []).map((f, i) => {
      const w = Math.max(16, Math.round((f.value / (r.funnel[0].value || 1)) * 100));
      return `<div class="rc-funnel-row"><div class="rc-funnel-label">${esc(f.label)}</div><div class="rc-funnel-bar-wrap"><div class="rc-funnel-bar" data-bar-w="${w}" style="width:0">${LP.fmtCompact(f.value)}</div></div><div class="rc-funnel-rate">${f.rate}%</div></div>`;
    }).join('');
    const drops = (r.dropWindows || []).map((d) => `<div class="drop-win"><span class="dw-time">第 ${d.start}–${d.end} 分钟</span><span class="pill pill-danger">↓ ${d.drop}%</span><span class="dw-desc">${esc(d.reason)}</span></div>`).join('');
    const sugg = (r.suggestions || []).slice(0, 3).map((s, i) => `<div class="sugg-item" style="margin-bottom:6px"><span class="sg-num">${i + 1}</span><div><div class="sg-title">${esc(s.title)}</div><div class="sg-desc">${esc(s.desc)}</div></div></div>`).join('');
    return head(c.icon || 'report', `复盘报告 · ${r.title || ''}`, `<span class="pill ${m.completion >= 100 ? 'pill-ok' : 'pill-warn'}">目标完成 ${m.completion || 0}%</span>`) +
      `<div class="rc-body"><div class="rc-metrics" style="grid-template-columns:repeat(2,minmax(0,1fr))">${tiles}</div>
      <div style="margin-top:11px"><div class="tiny faint" style="margin-bottom:6px">转化漏斗</div><div class="rc-funnel">${funnel}</div></div>
      ${drops ? `<div style="margin-top:11px"><div class="tiny faint" style="margin-bottom:6px">掉量时段</div>${drops}</div>` : ''}
      ${sugg ? `<div style="margin-top:11px"><div class="tiny faint" style="margin-bottom:6px">改进建议</div>${sugg}</div>` : ''}</div>`;
  };

  R.talk_effect = function (c) {
    const items = (c.items || []).slice(0, 6).map((t) => `<div class="rc-mini">
      <span class="rm-idx" style="background:${t.retention >= 10 ? 'rgba(52,211,153,.16)' : t.retention < 0 ? 'rgba(251,113,133,.16)' : 'rgba(255,255,255,.06)'};color:${t.retention >= 10 ? '#6ee7b7' : t.retention < 0 ? '#fda4af' : '#a6afd4'}">${t.minute}′</span>
      <div class="rm-main"><div class="rm-title">${esc(t.segment)} <span class="pill pill-muted" style="height:18px;font-size:10px">${esc(t.verdict)}</span></div><div class="rm-sub">${esc(t.content.slice(0, 46))}${t.content.length > 46 ? '…' : ''}</div></div>
      <div class="rm-right" style="color:${t.retention >= 0 ? '#6ee7b7' : '#fda4af'}">${t.retention > 0 ? '+' : ''}${t.retention}%</div>
    </div>`).join('');
    return head(c.icon || 'rewind', '话术留人效果', `<span class="pill pill-brand">${(c.items || []).length} 段</span>`) + `<div class="rc-body"><div class="rc-mini-list">${items}</div>${note(c.summary)}</div>`;
  };

  R.profile = function (c) {
    const p = c.profile || {};
    const bars = (arr) => {
      const max = Math.max(...arr.map((x) => x.value), 1);
      return arr.map((x) => `<div class="rc-bar-row"><div class="rc-bar-label">${esc(x.name)}</div><div class="rc-bar-track"><div class="rc-bar-fill" data-bar-w="${Math.round((x.value / max) * 100)}" style="width:0"></div></div><div class="rc-bar-val">${x.value}%</div></div>`).join('');
    };
    return head(c.icon || 'users', `观众画像 · ${p.title || ''}`, `<span class="pill pill-purple">女性 ${p.gender ? p.gender[0].value : '—'}%</span>`) +
      `<div class="rc-body"><div class="tiny faint" style="margin-bottom:6px">来源渠道</div><div class="rc-bars">${bars(p.channels || [])}</div>
      <div class="rc-split" style="margin-top:11px"><div><div class="tiny faint" style="margin-bottom:6px">年龄分布</div><div class="rc-bars">${bars(p.age || [])}</div></div>
      <div><div class="tiny faint" style="margin-bottom:6px">兴趣标签</div><div class="chip-row">${(p.interests || []).map((i) => `<span class="tag">${esc(i.name)} <b class="mono" style="color:#c7d2fe">${i.value}</b></span>`).join('')}</div>
      <div class="tiny faint" style="margin:10px 0 6px">新老观众</div><div class="chip-row">${(p.newVsOld || []).map((i) => `<span class="tag">${esc(i.name)} ${i.value}%</span>`).join('')}</div></div></div></div>`;
  };

  R.periodic = function (c) {
    const r = c.report || {}; const cur = r.current || {};
    const sessions = (r.sessions || []).map((s) => `<div class="rc-mini"><span class="rm-idx">${esc((s.date || '').slice(5))}</span><div class="rm-main"><div class="rm-title">${esc(s.title)}</div><div class="rm-sub">${esc(s.orders)} 单 · 完成率 ${esc(s.completion)}% · 峰值 ${LP.fmtNum(s.peakOnline)}</div></div><div class="rm-right">¥${LP.fmtCompact(s.gmv)}</div></div>`).join('');
    return head(c.icon || 'calendar', `${r.label || ''}经营报告`, `<span class="pill pill-cyan">${esc(r.range ? r.range.start + ' ~ ' + r.range.end : '')}</span>`) +
      `<div class="rc-body"><div class="rc-metrics"><div class="rc-metric" style="grid-column:span 2"><div class="m-label">累计 GMV</div><div class="m-val" style="font-size:22px">¥${LP.fmtNum(cur.gmv || 0)} ${r.delta && r.delta.gmv !== null ? `<span class="m-delta ${r.delta.gmv >= 0 ? 'up' : 'down'}">${r.delta.gmv >= 0 ? '▲' : '▼'} ${Math.abs(r.delta.gmv)}%</span>` : ''}</div></div>
      <div class="rc-metric"><div class="m-label">开播场次</div><div class="m-val">${esc(cur.sessions || 0)}<span class="u">场</span></div></div>
      <div class="rc-metric"><div class="m-label">成交订单</div><div class="m-val">${LP.fmtNum(cur.orders || 0)}<span class="u">单</span></div></div></div>
      ${sessions ? `<div class="rc-mini-list" style="margin-top:9px">${sessions}</div>` : `<div class="rc-note">${esc(r.summary || '暂无数据')}</div>`}</div>`;
  };

  R.diagnosis = function (c) {
    const d = c.diagnosis || {};
    const radarOpts = { items: (d.scores || []).map((s) => ({ label: s.label, score: s.score })), height: 210 };
    const issues = (d.issues || []).slice(0, 2).map((i) => `<div class="issue-item"><span class="is-level pill ${i.level === '高' ? 'pill-danger' : i.level === '中' ? 'pill-warn' : 'pill-ok'}">${esc(i.level)}</span><div><div class="is-title">${esc(i.title)}</div><div class="is-desc">${esc(i.desc)}</div></div></div>`).join('');
    return head(c.icon || 'pulse', '账号健康诊断', `<span class="pill pill-cyan">${esc(d.totalScore)} 分 · ${esc(d.level)}</span>`) +
      `<div class="rc-body"><div class="rc-split" style="align-items:center"><div>${LP.registerChart('radar', radarOpts)}</div><div>${issues}${(d.suggestions || []).slice(0, 2).map((s, i) => `<div class="rc-mini" style="margin-top:6px"><span class="rm-idx">${i + 1}</span><div class="rm-main"><div class="rm-title">${esc(s.title)}</div><div class="rm-sub">${esc(s.desc)}</div></div></div>`).join('')}</div></div></div>`;
  };

  R.fans = function (c) {
    const segs = (c.segments || []).map((s) => `<div class="rc-mini"><span class="rm-idx" style="background:${s.color}33;color:${s.color}">${esc(s.count)}</span><div class="rm-main"><div class="rm-title">${esc(s.label)}</div><div class="rm-sub">${s.top.map((f) => esc(f.name)).join('、') || '暂无'}</div></div><div class="rm-right">¥${LP.fmtCompact(s.totalSpend)}</div></div>`).join('');
    return head(c.icon || 'crown', '粉丝价值分层', `<span class="pill pill-purple">高价值 ${c.summary ? c.summary.highValue : 0} 位</span>`) + `<div class="rc-body"><div class="rc-mini-list">${segs}</div>${note(c.summary ? `沉睡 ${c.summary.dormant} 位待召回 · 累计消费 ¥${LP.fmtNum(c.summary.totalSpend)}` : '')}</div>`;
  };

  R.topics = function (c) {
    const items = (c.topics || []).map((t, i) => `<div class="rc-mini"><span class="rm-idx">${i + 1}</span><div class="rm-main"><div class="rm-title">${esc(t.title)}</div><div class="rm-sub">${esc(t.angle)} · ${esc(t.duration)} · ${esc(t.format)}</div></div><div class="rm-right" style="color:#6ee7b7">${esc(t.potential)} 分</div></div>`).join('');
    return head(c.icon || 'video', `短视频选题 · ${c.highlightTitle || ''}`, c.timeText ? `<span class="pill pill-cyan">${esc(c.timeText)}</span>` : '') + `<div class="rc-body"><div class="rc-mini-list">${items}</div></div>`;
  };

  R.short_video = function (c) {
    const s = c.script || {};
    const rows = (s.script || []).map((r) => `<div class="sv-script-row"><div class="sv-script-time"><div class="t">${esc(r.t)}</div><div class="l">${esc(r.label)}</div></div><div class="sv-script-main"><div class="sv-script-text">${esc(r.content)}</div><div class="sv-script-visual">${LP.icon('video', 11)} ${esc(r.visual || '')}</div></div></div>`).join('');
    return head(c.icon || 'video', '短视频脚本', `<span class="pill pill-cyan">38 秒</span><span class="pill pill-muted">${esc((s.topic || {}).duration || '')}</span>`) +
      `<div class="rc-body"><div style="font-size:13px;font-weight:600;margin-bottom:4px">${esc((s.topic || {}).title || '')}</div>${rows}
      <div class="chip-row" style="margin-top:9px">${(s.hashtags || []).map((h) => `<span class="tag">${esc(h)}</span>`).join('')}</div>${note(s.publishAdvice)}</div>`;
  };

  R.highlights = function (c) {
    const items = (c.items || []).map((h) => `<div class="rc-mini"><span class="rm-idx" style="background:rgba(34,211,238,.14);color:#a5f3fc;width:auto;padding:0 7px;flex-basis:auto">${esc(h.timeText || LP.fmtSec(h.time))}</span><div class="rm-main"><div class="rm-title">${esc(h.title)} <span class="pill pill-muted" style="height:18px;font-size:10px">${esc(h.tag || '')}</span></div><div class="rm-sub">${esc(h.desc || '')}</div></div><div class="rm-right" style="color:#fde68a">${esc(h.score || '')}</div></div>`).join('');
    return head(c.icon || 'star', `高光时刻${c.sessionTitle ? ' · ' + c.sessionTitle : ''}`, `<span class="pill pill-cyan">${(c.items || []).length} 个</span>`) + `<div class="rc-body"><div class="rc-mini-list">${items || '<div class="rc-note">暂无高光标记</div>'}</div></div>`;
  };

  R.banned = function (c) {
    const hits = (c.hits || []).map((h) => `<div class="rc-banned-row"><span class="w">${esc(h.word)}</span><span class="arrow">→</span><span class="s">${esc(h.suggest || '建议删除')}</span><span class="pill pill-muted" style="margin-left:auto">${esc(h.category)} · ×${esc(h.count)}</span></div>`).join('');
    let body = '';
    if (hits) body += hits;
    if (c.rewritten) body += `<div class="rc-rewritten"><div class="rw-label">${LP.icon('shield', 12)} 改写后的安全文案</div>${esc(c.rewritten)}</div>`;
    if (c.changes && c.changes.length) body += `<div class="chip-row" style="margin-top:8px">${c.changes.map((ch) => `<span class="tag">${esc(ch.from)} → ${esc(ch.to)}</span>`).join('')}</div>`;
    if (!body) body = `<div class="banner banner-ok">${LP.icon('check', 15)}<span>未发现违禁词、极限词或你的禁忌词，可以放心使用。</span></div>`;
    const badge = c.riskLevel ? `<span class="pill ${c.riskLevel === '安全' ? 'pill-ok' : c.riskLevel === '高风险' ? 'pill-danger' : 'pill-warn'}">${esc(c.riskLevel)}</span>` : '';
    return head(c.icon || 'shield', c.title || '违禁词检测', badge + (c.total ? `<span class="pill pill-muted">${esc(c.total)} 类 / ${esc(c.hitCount)} 次</span>` : '')) + `<div class="rc-body">${body}${c.preview ? `<div class="rc-note">检测内容：${esc(c.preview)}</div>` : ''}</div>`;
  };

  R.memory = function (c) {
    const p = c.preferences || {};
    const rows = [
      ['默认话术风格', p.talkStyle], ['禁忌词', (p.tabooWords || []).join('、') || '暂无'], ['直播时段', (p.liveSlot || {}).start + '–' + (p.liveSlot || {}).end],
      ['记忆功能', p.memoryEnabled ? '开启' : '关闭'], ['违禁词自查', p.autoBannedCheck ? '开启' : '关闭'], ['优秀话术自动入库', p.autoSaveAsset ? '开启' : '关闭']
    ].map(([k, v]) => `<div class="rc-kv"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('');
    const tl = (c.timeline || []).slice(0, 5).map((t) => `<div class="rc-timeline-item"><span class="ti-dot"></span><div><div class="ti-time">${LP.fmtTime(t.time, true)} · ${esc(t.type)}</div><div class="ti-text">${esc(t.text)}</div></div></div>`).join('');
    return head(c.icon || 'brain', '记忆与偏好', c.stats ? `<span class="pill pill-purple">${esc(c.stats.timelineCount)} 条记忆</span>` : '') + `<div class="rc-body">${rows}${tl ? `<div style="margin-top:9px" class="timeline">${tl}</div>` : ''}</div>`;
  };

  R.preference = function (c) {
    const p = c.preferences || {};
    return head('brain', '当前偏好', '<span class="pill pill-purple">已更新</span>') + `<div class="rc-body"><div class="chip-row">
      <span class="tag">风格：${esc(p.talkStyle)}</span><span class="tag">禁忌词：${(p.tabooWords || []).length} 个</span>
      <span class="tag">直播时段：${esc((p.liveSlot || {}).start)}–${esc((p.liveSlot || {}).end)}</span>
      <span class="tag">开播提醒：${p.reminderEnabled ? '开启' : '关闭'}</span><span class="tag">记忆：${p.memoryEnabled ? '开启' : '关闭'}</span>
      <span class="tag">自动入库：${p.autoSaveAsset ? '开启' : '关闭'}</span></div></div>`;
  };

  R.connection = function (c) {
    const conns = (c.connectors || []).map((k) => `<div class="rc-mini"><span class="rm-idx" style="background:${k.status === 'connected' ? 'rgba(52,211,153,.16)' : 'rgba(255,255,255,.06)'};color:${k.status === 'connected' ? '#6ee7b7' : '#a6afd4'}">${LP.icon(k.status === 'connected' ? 'check' : 'plug', 12)}</span><div class="rm-main"><div class="rm-title">${esc(k.platform)} <span class="rm-sub" style="display:inline">${esc(k.account || '未绑定')}</span></div><div class="rm-sub">${k.status === 'connected' ? `已授权：${(k.scopes || []).join(' / ')} · 凭证${esc(k.credentialStorage || '已加密')}` : '尚未绑定账号'}</div></div><span class="pill ${k.status === 'connected' ? 'pill-ok' : 'pill-muted'}">${k.status === 'connected' ? '已连接' : '未连接'}</span></div>`).join('');
    const ds = (c.dataSources || []).map((d) => `<div class="rc-mini"><span class="rm-idx" style="background:${d.enabled ? 'rgba(34,211,238,.14)' : 'rgba(255,255,255,.06)'};color:${d.enabled ? '#a5f3fc' : '#6d769c'}">${LP.icon('activity', 12)}</span><div class="rm-main"><div class="rm-title">${esc(d.name)}</div><div class="rm-sub">${esc(d.desc)}</div></div><span class="pill ${d.enabled ? 'pill-cyan' : 'pill-muted'}">${d.enabled ? '运行中' : '已关闭'}</span></div>`).join('');
    return head(c.icon || 'plug', '账号与数据接入') + `<div class="rc-body"><div class="rc-mini-list">${conns}</div>${ds ? `<div class="tiny faint" style="margin:10px 0 6px">数据源</div><div class="rc-mini-list">${ds}</div>` : ''}</div>`;
  };

  R.text = function (c) {
    return head(c.icon || 'info', c.title || '结果') + `<div class="rc-body"><div class="rc-mono-pre">${esc(c.content || '')}</div></div>`;
  };

  LP.renderCard = function (card) {
    if (!card || !card.type) return '';
    const fn = R[card.type] || R.text;
    try { return `<div class="rc" data-rc-type="${esc(card.type)}">${fn(card)}</div>`; }
    catch (e) { return `<div class="rc"><div class="rc-body"><div class="rc-note">结果卡渲染失败：${esc(e.message)}</div></div></div>`; }
  };
})();
