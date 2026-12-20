'use strict';
const { ApiError, uid, now, round, sum, truncate } = require('../core/util');
const V = require('../core/validate');
const text = require('../engine/text');
const metrics = require('../engine/metrics');
const { SEGMENTS, STYLES, PLATFORMS } = text;
const { endedSession, saveTalkItems, snapshotProduct } = require('./pre');
const { sessionBriefList, ensureEndedSession, fmtTime } = require('./live');

function pushRecord(db, { platform, target, content, source, note }) {
  if (!db.pushes) db.pushes = [];
  const push = {
    id: uid('push'), platform, target, content, status: 'sent', mode: 'local-simulated',
    time: now(), source: source || 'manual', note: note || ''
  };
  db.pushes.unshift(push);
  if (db.pushes.length > 100) db.pushes.length = 100;
  return push;
}

/* ---------------- 13 复盘报告 ---------------- */
function reviewToMarkdown(r) {
  const m = r.metrics;
  const lines = [];
  lines.push(`# ${r.title} · 复盘报告`, '');
  lines.push(`> 生成时间：${new Date(r.generatedAt).toLocaleString('zh-CN')}　场次时段：${r.period}`, '');
  lines.push('## 一、核心结论', '', r.summary, '');
  lines.push('## 二、核心指标', '', '| 指标 | 数值 |', '|---|---|');
  lines.push(`| GMV | ¥${m.gmv.toLocaleString()}（目标 ¥${m.gmvTarget.toLocaleString()}，完成率 ${m.completion}%） |`);
  lines.push(`| 成交订单 | ${m.orders.toLocaleString()} 单 |`);
  lines.push(`| 客单价 | ¥${m.avgOrder} |`);
  lines.push(`| 峰值在线 / 平均在线 | ${m.peakOnline} / ${m.avgOnline} |`);
  lines.push(`| 观看人数 | ${m.viewers.toLocaleString()} |`);
  lines.push(`| 成交转化率 | ${m.conversion}% |`);
  lines.push(`| 涨粉数 | ${m.newFans} |`, '');
  lines.push('## 三、转化漏斗', '', '| 环节 | 人数 | 转化率 |', '|---|---|---|');
  for (const f of r.funnel) lines.push(`| ${f.label} | ${f.value.toLocaleString()} | ${f.rate}% |`);
  lines.push('', '## 四、掉量时段分析', '');
  if (r.dropWindows.length) {
    for (const d of r.dropWindows) lines.push(`- **第 ${d.start}–${d.end} 分钟**：在线下降 ${d.drop}%（${d.from} → ${d.to} 人）。原因：${d.reason}`);
  } else lines.push('- 本场未检测到明显掉量窗口。');
  lines.push('', '## 五、话术效果', '');
  lines.push('**优秀话术**');
  for (const t of r.goodTalks) lines.push(`- ${t.verdict}（留人 ${t.retention > 0 ? '+' : ''}${t.retention}%）：${t.content}`);
  if (!r.goodTalks.length) lines.push('- 暂无');
  lines.push('', '**流失话术**');
  for (const t of r.badTalks) lines.push(`- ${t.verdict}（留人 ${t.retention}%）：${t.content}`);
  if (!r.badTalks.length) lines.push('- 暂无');
  lines.push('', '## 六、改进建议', '');
  r.suggestions.forEach((s, i) => lines.push(`${i + 1}. **${s.title}**：${s.desc}`));
  lines.push('', '---', '由 直播智控台 LivePilot 自动生成');
  return lines.join('\n');
}

const review13 = {
  query_live_data(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const curve = metrics.getCurve(session);
    const funnel = metrics.getFunnel(session);
    return {
      session: { id: session.id, title: session.title, date: session.date, startTime: session.startTime, endTime: session.endTime, category: session.category, gmvTarget: session.gmvTarget },
      metrics: {
        gmv: session.gmv, gmvTarget: session.gmvTarget, completion: round((session.gmv / session.gmvTarget) * 100, 1),
        orders: session.orders, viewers: session.viewers, conversion: metrics.conversionRate(session),
        peakOnline: Math.max(...curve.map((c) => c.online)), avgOnline: session.avgOnline,
        avgOrder: round(session.gmv / session.orders, 1)
      },
      funnel,
      curve: curve.map((c) => ({ minute: c.minute, online: c.online, gmv: c.gmv })),
      hasReport: db.reviewReports.some((r) => r.sessionId === session.id),
      sessions: sessionBriefList(db).filter((s) => s.status === 'ended')
    };
  },

  generate_review_report(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const report = metrics.buildReviewReport(db, session);
    if (!report) throw new ApiError('NO_DATA', '该场次暂无数据，无法生成复盘', 400);
    const idx = db.reviewReports.findIndex((r) => r.sessionId === session.id);
    if (idx >= 0) db.reviewReports[idx] = report; else db.reviewReports.unshift(report);
    if (db.reviewReports.length > 30) db.reviewReports.length = 30;
    ctx.save();
    return { report, session: { id: session.id, title: session.title, date: session.date }, generated: true };
  },

  list_review_reports(ctx) {
    return { items: ctx.db.reviewReports.map((r) => ({ id: r.id, sessionId: r.sessionId, title: r.title, generatedAt: r.generatedAt, summary: r.summary, gmv: r.metrics.gmv })) };
  },

  export_review_report(ctx, p) {
    const db = ctx.db;
    const r = db.reviewReports.find((x) => x.id === V.str(p.id, 'id', { required: true, max: 40 }));
    if (!r) throw new ApiError('REPORT_NOT_FOUND', '复盘报告不存在，请先生成', 404);
    const format = V.oneOf(p.format, 'format', ['md', 'json'], { fallback: 'md' });
    if (format === 'json') {
      return { filename: `review_${r.sessionId}.json`, mime: 'application/json', content: JSON.stringify(r, null, 2) };
    }
    return { filename: `review_${r.sessionId}.md`, mime: 'text/markdown', content: reviewToMarkdown(r) };
  }
};

/* ---------------- 14 话术复盘 ---------------- */
const effect14 = {
  analyze_talk_track_effect(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const items = metrics.getTalkEffect(db, session);
    const best = items.filter((t) => t.retention >= 10).sort((a, b) => b.retention - a.retention).slice(0, 3);
    const worst = items.filter((t) => t.retention < 0).sort((a, b) => a.retention - b.retention);
    return {
      sessionId: session.id, sessionTitle: session.title, date: session.date,
      items, best, worst, total: items.length,
      summary: items.length
        ? `共分析 ${items.length} 段话术：优秀话术 ${best.length} 段，流失话术 ${worst.length} 段${worst.length ? `；流失最严重的是「${worst[0].segment}」环节（留人 ${worst[0].retention}%）` : ''}。`
        : '该场次暂无话术效果数据。',
      sessions: sessionBriefList(db).filter((s) => s.status === 'ended')
    };
  },

  save_talk_track_to_library(ctx, p) {
    const entries = Array.isArray(p.items) && p.items.length ? p.items.slice(0, 20) : [{
      content: p.content, segment: p.segment, style: p.style, productId: p.productId, productName: p.productName, tags: p.tags
    }];
    const res = saveTalkItems(ctx, entries, V.str(p.source, 'source', { max: 20, fallback: '话术复盘入库' }));
    return { ...res, summary: `已入库 ${res.saved.length} 条话术${res.skipped.length ? '，跳过重复 ' + res.skipped.length + ' 条' : ''}。` };
  }
};

/* ---------------- 15 观众画像 ---------------- */
const audience15 = {
  query_audience_profile(ctx, p) {
    const db = ctx.db;
    const sid = V.str(p.sessionId, 'sessionId', { max: 40 });
    let session = sid ? db.sessions.find((s) => s.id === sid) : endedSession(db);
    if (sid && !session) throw new ApiError('SESSION_NOT_FOUND', '直播场次不存在', 404);
    if (!session) throw new ApiError('NO_DATA', '暂无场次数据', 404);
    if (session.status === 'planned' || !session.gmv) {
      return { profile: null, session: { id: session.id, title: session.title, date: session.date, status: session.status }, message: '该场次尚未开播，暂无观众画像数据，请选择已结束的场次。', sessions: sessionBriefList(db).filter((s) => s.status === 'ended') };
    }
    const profile = metrics.getAudienceProfile(session);
    return { profile, session: { id: session.id, title: session.title, date: session.date, status: session.status }, sessions: sessionBriefList(db).filter((s) => s.status === 'ended') };
  }
};

/* ---------------- 16 话术库 ---------------- */
const lib16 = {
  search_talk_library(ctx, p) {
    const db = ctx.db;
    const keyword = V.str(p.keyword, 'keyword', { max: 40 }).toLowerCase();
    const segment = V.str(p.segment, 'segment', { max: 10 });
    const style = V.str(p.style, 'style', { max: 12 });
    const tag = V.str(p.tag, 'tag', { max: 12 });
    const favorite = V.bool(p.favorite, false);
    const sort = V.oneOf(p.sort, 'sort', ['recent', 'usage', 'favorite'], { fallback: 'recent' });
    let items = [...db.talkLibrary];
    if (keyword) items = items.filter((t) => t.content.toLowerCase().includes(keyword) || (t.productName || '').toLowerCase().includes(keyword) || (t.tags || []).some((x) => x.toLowerCase().includes(keyword)));
    if (segment) items = items.filter((t) => t.segment === segment);
    if (style) items = items.filter((t) => t.style === style);
    if (tag) items = items.filter((t) => (t.tags || []).includes(tag));
    if (favorite) items = items.filter((t) => t.favorite);
    if (sort === 'usage') items.sort((a, b) => b.usage - a.usage);
    else if (sort === 'favorite') items.sort((a, b) => (Number(b.favorite) - Number(a.favorite)) || b.updatedAt.localeCompare(a.updatedAt));
    else items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const segCounts = {}; const tagSet = new Set();
    for (const t of db.talkLibrary) {
      segCounts[t.category || t.segment] = (segCounts[t.category || t.segment] || 0) + 1;
      for (const tg of t.tags || []) tagSet.add(tg);
    }
    const stylesCount = {};
    for (const t of db.talkLibrary) stylesCount[t.style] = (stylesCount[t.style] || 0) + 1;
    return {
      items, total: items.length, totalAll: db.talkLibrary.length,
      categories: Object.entries(segCounts).map(([name, count]) => ({ name, count })),
      tags: [...tagSet], styles: Object.entries(stylesCount).map(([name, count]) => ({ name, count })),
      stats: { favorites: db.talkLibrary.filter((t) => t.favorite).length, usageTotal: sum(db.talkLibrary, (t) => t.usage) }
    };
  },

  save_talk_track_to_library(ctx, p) {
    const entries = Array.isArray(p.items) && p.items.length ? p.items.slice(0, 20) : [{
      content: p.content, segment: p.segment, style: p.style, productId: p.productId, productName: p.productName,
      tags: p.tags, category: p.category
    }];
    const res = saveTalkItems(ctx, entries, p.source === 'agent' ? '智能体生成' : V.str(p.source, 'source', { max: 20, fallback: '手动创建' }), V.oneOf(p.category, 'category', SEGMENTS, { fallback: undefined }));
    return { ...res, summary: `已入库 ${res.saved.length} 条话术${res.skipped.length ? '，跳过重复 ' + res.skipped.length + ' 条' : ''}。` };
  },

  update_talk_track(ctx, p) {
    const db = ctx.db;
    const item = db.talkLibrary.find((t) => t.id === V.str(p.id, 'id', { required: true, max: 40 }));
    if (!item) throw new ApiError('TALK_NOT_FOUND', '话术不存在或已被删除', 404);
    if (p.content !== undefined) item.content = V.str(p.content, 'content', { required: true, max: 1200 });
    if (p.category !== undefined) item.category = V.oneOf(p.category, 'category', SEGMENTS, { required: true });
    if (p.segment !== undefined) item.segment = V.oneOf(p.segment, 'segment', SEGMENTS, { required: true });
    if (p.style !== undefined) item.style = V.oneOf(p.style, 'style', STYLES, { required: true });
    if (p.tags !== undefined) item.tags = V.arr(p.tags, 'tags', { max: 8 }).map((t) => V.str(t, 'tags[]', { max: 12 })).filter(Boolean);
    if (p.favorite !== undefined) item.favorite = Boolean(p.favorite);
    item.source = item.source || '手动创建';
    if (p.content !== undefined) item.source = '手动编辑';
    item.updatedAt = now();
    ctx.save();
    return { item, summary: `已更新话术「${truncate(item.content, 24)}」。` };
  },

  delete_talk_track(ctx, p) {
    const db = ctx.db;
    const id = V.str(p.id, 'id', { required: true, max: 40 });
    const idx = db.talkLibrary.findIndex((t) => t.id === id);
    if (idx < 0) throw new ApiError('TALK_NOT_FOUND', '话术不存在或已被删除', 404);
    const [removed] = db.talkLibrary.splice(idx, 1);
    ctx.save();
    return { deleted: true, id, removed: { id: removed.id, content: truncate(removed.content, 40) }, total: db.talkLibrary.length, summary: `已删除话术「${truncate(removed.content, 20)}」。` };
  }
};

/* ---------------- 17 周报月报 ---------------- */
const PERIODS = ['week', 'last_week', 'month', 'last_month', 'last7', 'last30'];
const period17 = {
  generate_periodic_report(ctx, p) {
    const db = ctx.db;
    const period = V.oneOf(p.period, 'period', PERIODS, { fallback: 'week' });
    const report = metrics.buildPeriodicReport(db, period);
    db.periodicReports.unshift(report);
    if (db.periodicReports.length > 24) db.periodicReports.length = 24;
    ctx.save();
    return { report };
  },

  list_periodic_reports(ctx) {
    return { items: ctx.db.periodicReports.map((r) => ({ id: r.id, period: r.period, label: r.label, range: r.range, generatedAt: r.generatedAt, summary: r.summary })) };
  },

  send_periodic_report(ctx, p) {
    const db = ctx.db;
    let report;
    if (p.reportId) {
      report = db.periodicReports.find((r) => r.id === p.reportId);
      if (!report) throw new ApiError('REPORT_NOT_FOUND', '周期报告不存在，请先生成', 404);
    } else {
      const period = V.oneOf(p.period, 'period', PERIODS, { fallback: 'week' });
      report = metrics.buildPeriodicReport(db, period);
    }
    const channel = V.oneOf(p.channel, 'channel', ['企业微信', '邮件', '钉钉'], { fallback: '企业微信' });
    const target = V.str(p.target, 'target', { max: 60, fallback: '运营团队群' });
    const push = pushRecord(db, { platform: channel, target, content: report.summary, source: ctx.actor === 'agent' ? 'agent' : 'manual', note: report.label + '周期报告' });
    ctx.save();
    return { push: { id: push.id, platform: push.platform, target: push.target, status: push.status, mode: push.mode, time: push.time }, reportId: report.id, summary: `已通过「${channel}」向「${target}」推送${report.label}数据报告。` };
  }
};

/* ---------------- 18 账号诊断 ---------------- */
const diag18 = {
  diagnose_account(ctx) {
    const db = ctx.db;
    const diag = text.generateAccountDiagnosis(db);
    db.accountDiagnosis = diag;
    if (!db.accountDiagnosisHistory) db.accountDiagnosisHistory = [];
    db.accountDiagnosisHistory.unshift({ id: diag.id, time: diag.generatedAt, totalScore: diag.totalScore, level: diag.level });
    if (db.accountDiagnosisHistory.length > 12) db.accountDiagnosisHistory.length = 12;
    ctx.save();
    return { diagnosis: diag };
  },
  get_account_diagnosis(ctx) {
    return { diagnosis: ctx.db.accountDiagnosis || null };
  }
};

/* ---------------- 19 粉丝分层 ---------------- */
const SEG_DEFS = [
  { key: '超级用户', label: '超级用户', desc: '累计消费 ≥ ¥5,000，重点维护', color: '#8B5CF6', strategy: '专属客服 + 新品优先体验 + 生日礼' },
  { key: '高潜用户', label: '高潜用户', desc: '累计消费 ¥2,000–5,000，重点促复购', color: '#6366F1', strategy: '复购券 + 套装推荐 + 开播提醒' },
  { key: '活跃用户', label: '活跃用户', desc: '近 45 天内有互动，持续培育', color: '#22D3EE', strategy: '福利款引流 + 互动抽奖' },
  { key: '沉睡用户', label: '沉睡用户', desc: '超过 45 天未活跃，需要召回', color: '#FBBF24', strategy: '专属召回券 + 高价值单品推荐' }
];

function computeFan(f) {
  let segment;
  if (f.lastActiveDays >= 45) segment = '沉睡用户';
  else if (f.totalSpend >= 5000) segment = '超级用户';
  else if (f.totalSpend >= 2000) segment = '高潜用户';
  else segment = '活跃用户';
  return { ...f, segment, avgOrder: f.orders ? round(f.totalSpend / f.orders, 1) : 0 };
}

function fansView(db) {
  const fans = db.fans.map(computeFan);
  const segments = SEG_DEFS.map((def) => {
    const list = fans.filter((f) => f.segment === def.key).sort((a, b) => b.totalSpend - a.totalSpend);
    return { ...def, count: list.length, totalSpend: sum(list, (f) => f.totalSpend), fans: list };
  });
  const tagSet = new Set();
  for (const f of fans) for (const t of f.tags || []) tagSet.add(t);
  for (const f of fans) for (const t of f.manualTags || []) tagSet.add(t);
  for (const m of db.fanMarks || []) for (const t of m.tags || []) tagSet.add(t);
  return { fans, segments, allTags: [...tagSet] };
}

const fans19 = {
  query_fan_segments(ctx, p) {
    const db = ctx.db;
    const v = fansView(db);
    let fans = v.fans;
    const keyword = V.str(p.keyword, 'keyword', { max: 30 }).toLowerCase();
    const segment = V.str(p.segment, 'segment', { max: 12 });
    const tag = V.str(p.tag, 'tag', { max: 12 });
    if (keyword) fans = fans.filter((f) => f.name.toLowerCase().includes(keyword));
    if (segment) fans = fans.filter((f) => f.segment === segment);
    if (tag) fans = fans.filter((f) => (f.tags || []).concat(f.manualTags || []).includes(tag));
    const byId = Object.fromEntries(fans.map((f) => [f.id, f]));
    const segments = v.segments.map((s) => {
      const list = s.fans.map((f) => byId[f.id]).filter(Boolean);
      return { ...s, fans: list, count: list.length, totalSpend: sum(list, (f) => f.totalSpend) };
    });
    return {
      segments, allTags: v.allTags, total: v.fans.length, filtered: fans.length,
      summary: {
        total: v.fans.length, highValue: v.fans.filter((f) => f.segment === '超级用户' || f.segment === '高潜用户').length,
        dormant: v.fans.filter((f) => f.segment === '沉睡用户').length,
        totalSpend: sum(v.fans, (f) => f.totalSpend)
      }
    };
  },

  tag_fan(ctx, p) {
    const db = ctx.db;
    const fan = db.fans.find((f) => f.id === V.str(p.fanId, 'fanId', { required: true, max: 40 }));
    if (!fan) throw new ApiError('FAN_NOT_FOUND', '粉丝不存在', 404);
    const tag = V.str(p.tag, 'tag', { required: true, max: 12 });
    const action = V.oneOf(p.action, 'action', ['add', 'remove'], { fallback: 'add' });
    fan.manualTags = fan.manualTags || [];
    if (action === 'add') {
      if (!fan.manualTags.includes(tag) && !(fan.tags || []).includes(tag)) fan.manualTags.push(tag);
    } else {
      fan.manualTags = fan.manualTags.filter((t) => t !== tag);
      fan.tags = (fan.tags || []).filter((t) => t !== tag);
    }
    db.fanMarks = db.fanMarks || [];
    db.fanMarks.unshift({ id: uid('fm'), fanId: fan.id, tag, action, time: now(), actor: ctx.actor });
    if (db.fanMarks.length > 100) db.fanMarks.length = 100;
    ctx.save();
    const view = computeFan(fan);
    return { fan: { ...view, tags: [...(view.tags || []), ...(view.manualTags || [])] }, summary: action === 'add' ? `已为粉丝「${fan.name}」添加标签「${tag}」。` : `已移除粉丝「${fan.name}」的标签「${tag}」。` };
  },

  set_fan_reminder(ctx, p) {
    const db = ctx.db;
    const fan = db.fans.find((f) => f.id === V.str(p.fanId, 'fanId', { required: true, max: 40 }));
    if (!fan) throw new ApiError('FAN_NOT_FOUND', '粉丝不存在', 404);
    const enabled = V.bool(p.enabled, true);
    fan.reminder = { enabled, text: V.str(p.text, 'text', { max: 80, fallback: `开播前提醒「${fan.name}」回访复购` }), updatedAt: now() };
    ctx.save();
    return { fan: computeFan(fan), summary: enabled ? `已为粉丝「${fan.name}」开启复购提醒。` : `已关闭粉丝「${fan.name}」的复购提醒。` };
  }
};

/* ---------------- 20 短视频联动 ---------------- */
const video20 = {
  suggest_short_video_topics(ctx, p) {
    const db = ctx.db;
    const h = db.highlights.find((x) => x.id === V.str(p.highlightId, 'highlightId', { required: true, max: 40 }));
    if (!h) throw new ApiError('HIGHLIGHT_NOT_FOUND', '高光标记不存在', 404);
    const session = db.sessions.find((s) => s.id === h.sessionId);
    const product = db.products.find((x) => x.category === (session && session.category) && x.type === '利润') || db.products[0];
    const topics = text.suggestShortVideoTopics(h, session);
    return { highlight: { ...h, timeText: fmtTime(h.time) }, topics, product: snapshotProduct(product), sessionTitle: session ? session.title : '' };
  },

  generate_short_video_script(ctx, p) {
    const db = ctx.db;
    const h = db.highlights.find((x) => x.id === V.str(p.highlightId, 'highlightId', { required: true, max: 40 }));
    if (!h) throw new ApiError('HIGHLIGHT_NOT_FOUND', '高光标记不存在', 404);
    const session = db.sessions.find((s) => s.id === h.sessionId);
    let product = p.productId ? db.products.find((x) => x.id === p.productId) : null;
    if (p.productId && !product) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    if (!product) product = db.products.find((x) => x.category === (session && session.category) && x.type === '利润') || db.products[0];
    const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const script = text.generateShortVideoScript({ highlight: h, session, product, topicIndex: V.num(p.topicIndex, 'topicIndex', { min: 0, max: 2, int: true, fallback: 0 }), style });
    db.shortVideos.unshift(script);
    if (db.shortVideos.length > 24) db.shortVideos.length = 24;
    ctx.save();
    return { script, product: snapshotProduct(product), summary: script.summary };
  },

  list_short_videos(ctx) {
    return { items: ctx.db.shortVideos.map((s) => ({ id: s.id, title: s.topic.title, hook: s.hook, productId: s.productId, createdAt: s.createdAt || now(), style: s.style })) };
  }
};

function register(reg) {
  reg('13', {
    query_live_data: { fn: review13.query_live_data, risk: '低' },
    generate_review_report: { fn: review13.generate_review_report, risk: '低' },
    list_review_reports: { fn: review13.list_review_reports, risk: '低' },
    export_review_report: { fn: review13.export_review_report, risk: '低' }
  });
  reg('14', {
    analyze_talk_track_effect: { fn: effect14.analyze_talk_track_effect, risk: '低' },
    save_talk_track_to_library: { fn: effect14.save_talk_track_to_library, risk: '低' }
  });
  reg('15', { query_audience_profile: { fn: audience15.query_audience_profile, risk: '低' } });
  reg('16', {
    search_talk_library: { fn: lib16.search_talk_library, risk: '低' },
    save_talk_track_to_library: { fn: lib16.save_talk_track_to_library, risk: '低' },
    update_talk_track: { fn: lib16.update_talk_track, risk: '中' },
    delete_talk_track: { fn: lib16.delete_talk_track, risk: '高', confirm: true, confirmTitle: '删除话术', confirmText: (p) => `将从话术库永久删除话术 ${p.id || ''}，删除后不可恢复。` }
  });
  reg('17', {
    generate_periodic_report: { fn: period17.generate_periodic_report, risk: '低' },
    list_periodic_reports: { fn: period17.list_periodic_reports, risk: '低' },
    send_periodic_report: { fn: period17.send_periodic_report, risk: '高', confirm: true, confirmTitle: '发送周期报告到外部渠道', confirmText: (p) => `将通过「${p.channel || '企业微信'}」向外部渠道发送周期数据报告。` }
  });
  reg('18', {
    diagnose_account: { fn: diag18.diagnose_account, risk: '低' },
    get_account_diagnosis: { fn: diag18.get_account_diagnosis, risk: '低' }
  });
  reg('19', {
    query_fan_segments: { fn: fans19.query_fan_segments, risk: '低' },
    tag_fan: { fn: fans19.tag_fan, risk: '中', confirm: true, confirmTitle: '修改粉丝标签（数据变更）', confirmText: (p) => `将${p.action === 'remove' ? '移除' : '添加'}粉丝标签「${p.tag || ''}」。` },
    set_fan_reminder: { fn: fans19.set_fan_reminder, risk: '中', confirm: true, confirmTitle: '设置粉丝复购提醒', confirmText: (p) => `将为粉丝开启复购提醒${p.text ? '：' + p.text : ''}。` }
  });
  reg('20', {
    suggest_short_video_topics: { fn: video20.suggest_short_video_topics, risk: '低' },
    generate_short_video_script: { fn: video20.generate_short_video_script, risk: '低' },
    list_short_videos: { fn: video20.list_short_videos, risk: '低' }
  });
}

module.exports = { register };
