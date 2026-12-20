'use strict';
const { ApiError, uid, now, round, sum, truncate } = require('../core/util');
const V = require('../core/validate');
const text = require('../engine/text');
const metrics = require('../engine/metrics');
const guard = require('../engine/guard');
const { SEGMENTS } = text;
const { plannedSession, endedSession, scheduleProducts, snapshotProduct } = require('./pre');

function ensureEndedSession(db, sessionId) {
  const s = endedSession(db, sessionId);
  if (!s) throw new ApiError('SESSION_NOT_FOUND', '暂无可用的已结束场次', 404);
  return s;
}

function sessionBriefList(db) {
  return db.sessions.map((s) => ({ id: s.id, title: s.title, date: s.date, startTime: s.startTime, status: s.status }));
}

/* ---------------- 08 提词器 ---------------- */
const prompter08 = {
  get_talk_track(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const products = scheduleProducts(db, session);
    let product;
    if (p.productId) {
      product = db.products.find((x) => x.id === p.productId);
      if (!product) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    } else {
      product = products[0] || db.products[0];
    }
    const segFilter = V.str(p.segment, 'segment', { max: 10 });
    let items = db.talkLibrary.filter((t) => t.productId === product.id || t.productId === '');
    if (segFilter) items = items.filter((t) => t.segment === segFilter);
    const segRank = { '开场': 0, '留人': 1, '讲解': 2, '逼单': 3, '答疑': 4, '过渡': 5, '收尾': 6 };
    items = [...items].sort((a, b) => (Number(b.favorite) - Number(a.favorite)) || ((segRank[a.segment] || 9) - (segRank[b.segment] || 9)) || (b.usage - a.usage));
    const segments = SEGMENTS.map((name) => ({ name, count: db.talkLibrary.filter((t) => t.segment === name && (t.productId === product.id || t.productId === '')).length }));
    return {
      sessionId: session.id, sessionTitle: session.title,
      product: snapshotProduct(product),
      products: products.map((x) => ({ id: x.id, name: x.name, price: x.price })),
      items, segments, count: items.length,
      defaultIndex: 0
    };
  },

  suggest_next_line(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const products = scheduleProducts(db, session);
    const product = p.productId ? db.products.find((x) => x.id === p.productId) : (products[0] || db.products[0]);
    if (!product) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    const lastSegment = V.str(p.lastSegment, 'lastSegment', { max: 10 });
    const order = ['开场', '留人', '讲解', '逼单', '答疑', '过渡', '收尾'];
    const nextMap = { '开场': '留人', '留人': '讲解', '讲解': '逼单', '逼单': '答疑', '答疑': '过渡', '过渡': '讲解', '收尾': '开场' };
    const nextSegment = nextMap[lastSegment] || '讲解';
    const style = ctx.prefs.talkStyle || '亲切自然';
    const libHit = db.talkLibrary.find((t) => t.segment === nextSegment && t.productId === product.id)
      || db.talkLibrary.find((t) => t.segment === nextSegment && t.productId === '');
    let line; let source;
    if (libHit) {
      line = { segment: libHit.segment, content: libHit.content, style: libHit.style, id: libHit.id };
      source = '话术库';
    } else {
      const gen = text.generateTalkTrack({ product, segment: nextSegment, style, count: 1 })[0];
      line = { segment: gen.segment, content: gen.content, style: gen.style, id: '' };
      source = '智能生成';
    }
    const queue = [nextSegment, nextMap[nextSegment], nextMap[nextMap[nextSegment]]].map((seg) => ({
      segment: seg,
      exists: db.talkLibrary.some((t) => t.segment === seg && (t.productId === product.id || t.productId === ''))
    }));
    const reason = lastSegment
      ? `上一段是「${lastSegment}」，按直播节奏下一句建议进入「${nextSegment}」环节。`
      : `当前主推「${text.shortName(product)}」，建议从「${nextSegment}」开始。`;
    return { productId: product.id, productName: product.name, line, source, reason, queue, generatedAt: now() };
  },

  set_pace_reminder(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const enabled = V.bool(p.enabled, true);
    const intervalMin = V.num(p.intervalMin, 'intervalMin', { min: 1, max: 120, int: true, fallback: 10 });
    const message = V.str(p.message, 'message', { max: 120, fallback: '该上福利 / 过渡话术了，注意拉回在线人数。' });
    db.paceReminder = { sessionId: session.id, sessionTitle: session.title, enabled, intervalMin, message, updatedAt: now() };
    ctx.save();
    return {
      paceReminder: db.paceReminder,
      summary: enabled ? `已为「${session.title}」开启节奏提醒：每 ${intervalMin} 分钟提醒一次。` : '已关闭节奏提醒。'
    };
  },

  get_pace_reminder(ctx) {
    return { paceReminder: ctx.db.paceReminder || null };
  }
};

/* ---------------- 09 实时看板 ---------------- */
const board09 = {
  query_realtime_metrics(ctx, p) {
    const db = ctx.db;
    const sessionId = V.str(p.sessionId, 'sessionId', { max: 40 });
    const data = metrics.getRealtime(db, sessionId || null);
    if (!data) throw new ApiError('NO_DATA', '暂无直播数据', 404);
    return { ...data, sessions: sessionBriefList(db) };
  },

  query_online_curve(ctx, p) {
    const db = ctx.db;
    let session;
    const sid = V.str(p.sessionId, 'sessionId', { max: 40 });
    if (sid) {
      session = db.sessions.find((s) => s.id === sid);
      if (!session) throw new ApiError('SESSION_NOT_FOUND', '直播场次不存在', 404);
    } else {
      session = endedSession(db);
    }
    if (!session) throw new ApiError('NO_DATA', '暂无可分析场次', 404);
    if (session.status === 'planned' || !session.gmv) {
      return { sessionId: session.id, title: session.title, date: session.date, status: 'planned', points: [], peak: 0, avg: 0, duration: session.duration, sessions: sessionBriefList(db) };
    }
    const curve = metrics.getCurve(session);
    const peak = Math.max(...curve.map((x) => x.online));
    const avg = Math.round(sum(curve, (x) => x.online) / curve.length);
    return {
      sessionId: session.id, title: session.title, date: session.date, status: 'ended',
      points: curve.map((x) => ({ minute: x.minute, online: x.online, gmv: x.gmv, orders: x.orders, conversion: x.conversion })),
      peak, avg, duration: session.duration, sessions: sessionBriefList(db)
    };
  }
};

/* ---------------- 10 弹幕分析 ---------------- */
const danmaku10 = {
  analyze_danmaku_sentiment(ctx, p) {
    const db = ctx.db;
    const sid = V.str(p.sessionId, 'sessionId', { max: 40 });
    const session = ensureEndedSession(db, sid && db.sessions.some((s) => s.id === sid && s.status === 'ended') ? sid : undefined);
    const analysis = metrics.analyzeDanmaku(session);
    return { ...analysis, date: session.date, fallback: Boolean(sid && sid !== session.id), sessions: sessionBriefList(db).filter((s) => s.status === 'ended') };
  },

  query_danmaku(ctx, p) {
    const db = ctx.db;
    const sid = V.str(p.sessionId, 'sessionId', { max: 40 });
    const session = ensureEndedSession(db, sid && db.sessions.some((s) => s.id === sid && s.status === 'ended') ? sid : undefined);
    const limit = V.num(p.limit, 'limit', { min: 1, max: 200, int: true, fallback: 40 });
    const type = V.str(p.type, 'type', { max: 10 });
    let list = metrics.getDanmaku(session);
    if (type) list = list.filter((d) => d.type === type);
    return {
      sessionId: session.id, title: session.title, total: list.length,
      items: list.slice(-limit).reverse(), types: ['question', 'positive', 'drop', 'normal']
    };
  }
};

/* ---------------- 11 违禁词预警 ---------------- */
const banned11 = {
  check_banned_words(ctx, p) {
    const src = V.str(p.text, 'text', { required: true, max: 4000 });
    const result = guard.checkBannedWords(src, ctx.prefs.tabooWords);
    const out = { ...result, checkedAt: now() };
    if (V.bool(p.includeRules, false)) out.rules = guard.BANNED_RULES;
    out.summary = result.total ? `检测到 ${result.total} 类违禁 / 风险词，共出现 ${result.hitCount} 次，风险等级：${result.riskLevel}。` : '未检测到违禁词，内容安全。';
    return out;
  },

  suggest_replacement(ctx, p) {
    const src = V.str(p.text, 'text', { required: true, max: 4000 });
    const rw = guard.rewriteText(src, ctx.prefs.tabooWords);
    return {
      original: src, rewritten: rw.text, changes: rw.changes, corrected: rw.corrected,
      summary: rw.corrected ? `已将 ${rw.changes.length} 类风险词替换为安全表达。` : '没有需要替换的内容。'
    };
  },

  list_banned_rules(ctx) {
    return { rules: guard.BANNED_RULES, tabooWords: ctx.prefs.tabooWords || [], total: guard.BANNED_RULES.length };
  }
};

/* ---------------- 12 高光标记 ---------------- */
function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return `${h > 0 ? h + ':' : ''}${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

const hl12 = {
  list_highlights(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const items = db.highlights.filter((h) => h.sessionId === session.id).sort((a, b) => a.time - b.time);
    return { sessionId: session.id, sessionTitle: session.title, date: session.date, duration: session.duration * 60, items, sessions: sessionBriefList(db).filter((s) => s.status === 'ended') };
  },

  mark_highlight(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const time = V.num(p.time, 'time', { required: true, min: 0, max: session.duration * 60 });
    const title = V.str(p.title, 'title', { required: true, max: 40 });
    const desc = V.str(p.desc, 'desc', { max: 120 });
    const tag = V.str(p.tag, 'tag', { max: 12, fallback: '手动标记' });
    const h = { id: uid('h'), sessionId: session.id, time: Math.round(time), title, desc, type: 'manual', tag, score: 80, createdAt: now() };
    db.highlights.push(h);
    ctx.save();
    return { highlight: { ...h, timeText: fmtTime(h.time) }, summary: `已在 ${fmtTime(h.time)} 标记高光「${title}」。` };
  },

  update_highlight(ctx, p) {
    const db = ctx.db;
    const h = db.highlights.find((x) => x.id === V.str(p.id, 'id', { required: true, max: 40 }));
    if (!h) throw new ApiError('HIGHLIGHT_NOT_FOUND', '高光标记不存在', 404);
    if (p.time !== undefined) {
      const session = db.sessions.find((s) => s.id === h.sessionId);
      const maxT = session ? session.duration * 60 : 86400;
      h.time = Math.round(V.num(p.time, 'time', { required: true, min: 0, max: maxT }));
    }
    if (p.title !== undefined) h.title = V.str(p.title, 'title', { required: true, max: 40 });
    if (p.desc !== undefined) h.desc = V.str(p.desc, 'desc', { max: 120 });
    if (p.tag !== undefined) h.tag = V.str(p.tag, 'tag', { max: 12 });
    ctx.save();
    return { highlight: { ...h, timeText: fmtTime(h.time) }, summary: `已更新高光「${h.title}」。` };
  },

  detect_highlights(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const curve = metrics.getCurve(session);
    const existing = db.highlights.filter((h) => h.sessionId === session.id);
    const candidates = [];
    // 在线人数峰值
    const peak = curve.reduce((a, b) => (b.online > a.online ? b : a), curve[0]);
    candidates.push({ time: peak.minute * 60, title: '在线人数峰值时刻', desc: `在线人数达到 ${peak.online} 人，为本场最高点`, tag: '流量高光', score: 94 });
    // GMV 单点爆发
    const gmvTop = curve.reduce((a, b) => (b.gmv > a.gmv ? b : a), curve[0]);
    candidates.push({ time: gmvTop.minute * 60, title: '成交爆发时刻', desc: `单时段成交 ¥${gmvTop.gmv.toLocaleString()}，订单 ${gmvTop.orders} 单`, tag: '成交高光', score: 90 });
    // 转化率峰值（排除低在线）
    const convTop = curve.filter((c) => c.online > session.avgOnline * 0.6).reduce((a, b) => (b.conversion > a.conversion ? b : a), curve[0]);
    candidates.push({ time: convTop.minute * 60, title: '转化率峰值时刻', desc: `转化率达到 ${convTop.conversion}%，说明此时话术与货品匹配度高`, tag: '转化高光', score: 86 });
    const added = [];
    for (const c of candidates) {
      if (existing.some((h) => Math.abs(h.time - c.time) <= 180) || added.some((h) => Math.abs(h.time - c.time) <= 180)) continue;
      const h = { id: uid('h'), sessionId: session.id, ...c, type: 'auto', createdAt: now() };
      db.highlights.push(h);
      added.push({ ...h, timeText: fmtTime(h.time) });
    }
    if (added.length) ctx.save();
    return { added, count: added.length, summary: added.length ? `自动识别并添加了 ${added.length} 个高光时刻。` : '当前场次暂无新的可识别高光（已存在相近时间点的标记）。' };
  },

  export_highlights(ctx, p) {
    const db = ctx.db;
    const session = ensureEndedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }) || undefined);
    const format = V.oneOf(p.format, 'format', ['md', 'csv', 'json'], { fallback: 'md' });
    const items = db.highlights.filter((h) => h.sessionId === session.id).sort((a, b) => a.time - b.time);
    const withTime = items.map((h) => ({ ...h, timeText: fmtTime(h.time) }));
    let content; let filename; let mime;
    if (format === 'json') {
      mime = 'application/json'; filename = `highlights_${session.id}.json`;
      content = JSON.stringify({ session: { id: session.id, title: session.title, date: session.date }, count: items.length, highlights: withTime }, null, 2);
    } else if (format === 'csv') {
      mime = 'text/csv'; filename = `highlights_${session.id}.csv`;
      const esc = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
      content = '\uFEFF时间,标题,类型,标签,评分,说明\n' + withTime.map((h) => [h.timeText, h.title, h.type === 'auto' ? '自动识别' : '手动标记', h.tag, h.score, h.desc].map(esc).join(',')).join('\n');
    } else {
      mime = 'text/markdown'; filename = `highlights_${session.id}.md`;
      content = `# 高光时刻 · ${session.title}\n\n> 场次日期：${session.date}　共 ${items.length} 个高光\n\n` +
        withTime.map((h, i) => `## ${i + 1}. ${h.timeText}　${h.title}\n- 类型：${h.type === 'auto' ? '自动识别' : '手动标记'}　标签：${h.tag}　评分：${h.score}\n- 说明：${h.desc || '—'}\n`).join('\n');
    }
    return { filename, mime, content, count: items.length };
  }
};

function register(reg) {
  reg('08', {
    get_talk_track: { fn: prompter08.get_talk_track, risk: '低' },
    suggest_next_line: { fn: prompter08.suggest_next_line, risk: '低' },
    get_pace_reminder: { fn: prompter08.get_pace_reminder, risk: '低' },
    set_pace_reminder: { fn: prompter08.set_pace_reminder, risk: '高', confirm: true, confirmTitle: '设置节奏提醒', confirmText: (p) => `将开启直播节奏提醒：每 ${p.intervalMin || 10} 分钟提醒一次。` }
  });
  reg('09', {
    query_realtime_metrics: { fn: board09.query_realtime_metrics, risk: '低' },
    query_online_curve: { fn: board09.query_online_curve, risk: '低' }
  });
  reg('10', {
    analyze_danmaku_sentiment: { fn: danmaku10.analyze_danmaku_sentiment, risk: '低' },
    query_danmaku: { fn: danmaku10.query_danmaku, risk: '低' }
  });
  reg('11', {
    check_banned_words: { fn: banned11.check_banned_words, risk: '低' },
    suggest_replacement: { fn: banned11.suggest_replacement, risk: '低' },
    list_banned_rules: { fn: banned11.list_banned_rules, risk: '低' }
  });
  reg('12', {
    list_highlights: { fn: hl12.list_highlights, risk: '低' },
    mark_highlight: { fn: hl12.mark_highlight, risk: '低' },
    update_highlight: { fn: hl12.update_highlight, risk: '低' },
    detect_highlights: { fn: hl12.detect_highlights, risk: '低' },
    export_highlights: { fn: hl12.export_highlights, risk: '低' }
  });
}

module.exports = { register, ensureEndedSession, sessionBriefList, fmtTime };
