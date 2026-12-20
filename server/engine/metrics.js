'use strict';
/**
 * 直播数据引擎：基于场次基础数据 + 确定性伪随机，生成稳定可复现的
 * 在线曲线、弹幕流、情绪分析、话术效果、观众画像与复盘结论。
 * 同一场次任意时刻读取结果一致（实时看板按时间推进游标）。
 */
const { mulberry32, hashSeed, round, clamp, sum, pick, uid, now } = require('../core/util');

/* ---------- 场次 ---------- */
function findSession(db, sessionId) {
  if (!sessionId) return null;
  return db.sessions.find((s) => s.id === sessionId) || null;
}

function sessionLabel(s) {
  return `${s.title}（${s.date} ${s.startTime}）`;
}

/* ---------- 在线曲线 ---------- */
const DIP = { s1: [44, 60, 0.44], s2: [78, 94, 0.58], s3: [56, 76, 0.52], s5: null };

function onlineShape(session, minute) {
  const D = session.duration;
  const dip = DIP[session.id];
  let kp;
  if (dip) {
    const [a, b, f] = dip;
    kp = [
      [0, 0.36], [D * 0.03, 0.66], [D * 0.08, 0.84], [a * 0.55, 0.92], [a, 1.04],
      [a + 3, 0.94 * f + 0.08], [a + 6, f * 0.78], [b, f * 0.92], [b + D * 0.06, 0.72],
      [D * 0.56, 0.96], [D * 0.64, 1.18], [D * 0.72, 1.3], [D * 0.8, 1.12],
      [D * 0.9, 0.9], [D, 0.5]
    ];
  } else {
    kp = [
      [0, 0.4], [D * 0.05, 0.7], [D * 0.15, 0.88], [D * 0.3, 0.96], [D * 0.48, 1.12],
      [D * 0.6, 1.06], [D * 0.72, 1.18], [D * 0.82, 1.04], [D * 0.92, 0.9], [D, 0.52]
    ];
  }
  for (let i = 0; i < kp.length - 1; i++) {
    const [x1, y1] = kp[i]; const [x2, y2] = kp[i + 1];
    if (minute >= x1 && minute <= x2) {
      const t = (minute - x1) / (x2 - x1 || 1);
      const smooth = t * t * (3 - 2 * t);
      // 平台化：中间段更饱满
      return y1 + (y2 - y1) * (0.35 * t + 0.65 * smooth);
    }
  }
  return kp[kp.length - 1][1];
}

function getCurve(session, stepMin = 2) {
  if (!session || session.status === 'planned' || !session.gmv) return [];
  const rand = mulberry32(hashSeed(session.id + ':curve'));
  const D = session.duration;
  const pts = [];
  for (let m = 0; m <= D; m += stepMin) {
    const base = onlineShape(session, m);
    const noise = 0.92 + rand() * 0.16;
    const wave = 1 + 0.035 * Math.sin(m / 9 + rand() * 0.3);
    pts.push({ minute: m, raw: Math.max(0.1, base * noise * wave) });
  }
  // 归一化：均值 = avgOnline
  const meanRaw = sum(pts, (p) => p.raw) / pts.length;
  const scale = session.avgOnline / meanRaw;
  let ordersLeft = session.orders;
  let gmvLeft = session.gmv;
  let commentsLeft = Math.round(session.viewers * 0.18 + session.orders * 2);
  let likesLeft = Math.round(session.viewers * 1.55);
  const weights = pts.map((p) => p.raw * (0.75 + rand() * 0.5));
  const wsum = sum(weights);

  pts.forEach((p, i) => {
    const online = Math.round(clamp(p.raw * scale, 50, Math.max(session.peakOnline, 100) * 1.08));
    const last = i === pts.length - 1;
    const w = weights[i] / wsum;
    const orders = last ? ordersLeft : Math.round(session.orders * w);
    const gmv = last ? gmvLeft : Math.round(session.gmv * w);
    let comments = last ? commentsLeft : Math.round((session.viewers * 0.18 + session.orders * 2) * w);
    let likes = last ? likesLeft : Math.round((session.viewers * 1.55) * w);
    ordersLeft -= orders; gmvLeft -= gmv; commentsLeft -= comments; likesLeft -= likes;
    p.online = online;
    p.orders = orders;
    p.gmv = gmv;
    p.comments = comments;
    p.likes = likes;
    const deepViewers = Math.max(1, online * 0.33 * stepMin);
    p.conversion = round(clamp((orders / deepViewers) * 100, 0.5, 18), 2);
    delete p.raw;
  });
  // 修正取整误差，保证累计准确
  const diffGmv = session.gmv - sum(pts, (p) => p.gmv);
  if (pts.length) pts[pts.length - 1].gmv += diffGmv;
  const diffOrders = session.orders - sum(pts, (p) => p.orders);
  if (pts.length) pts[pts.length - 1].orders += diffOrders;
  return pts;
}

function conversionRate(session) {
  if (!session || !session.viewers) return 0;
  return round((session.orders / (session.viewers * 0.33)) * 100, 2);
}

/* ---------- 实时看板（无直播场次时按时间推进的模拟实时流） ---------- */
function getRealtime(db, sessionId) {
  const requested = sessionId ? findSession(db, sessionId) : null;
  let s = requested;
  let fallback = false;
  if (!s || s.status === 'planned' || !s.gmv) {
    s = db.sessions
      .filter((x) => x.status === 'ended' && x.gmv)
      .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))[0];
    fallback = Boolean(sessionId);
  }
  if (!s) return null;
  const curve = getCurve(s);
  if (!curve.length) return null;
  // 以 12 秒为一个节拍，游标循环推进，模拟直播进行中的实时数据
  const cursorIdx = Math.floor((Date.now() / 1000) / 6) % curve.length;
  const cur = curve[cursorIdx];
  const prev = curve[(cursorIdx - 1 + curve.length) % curve.length];
  const jitter = mulberry32(hashSeed(s.id + ':' + Math.floor(Date.now() / 6000)));
  const j = (n, amp) => Math.round(n * (1 + (jitter() - 0.5) * amp));
  const recent = curve.slice(Math.max(0, cursorIdx - 9), cursorIdx + 1);
  const gmvSoFar = sum(curve.slice(0, cursorIdx + 1), (p) => p.gmv);
  const ordersSoFar = sum(curve.slice(0, cursorIdx + 1), (p) => p.orders);
  const commentsSoFar = sum(curve.slice(0, cursorIdx + 1), (p) => p.comments);
  const likesSoFar = sum(curve.slice(0, cursorIdx + 1), (p) => p.likes);
  const online = Math.max(1, j(cur.online, 0.035));
  return {
    sessionId: s.id,
    sessionTitle: s.title,
    requestedSessionId: sessionId || s.id,
    fallback,
    status: 'simulated',
    minute: cur.minute,
    totalMinutes: s.duration,
    online,
    onlineDelta: online - prev.online,
    likes: likesSoFar,
    likesDelta: cur.likes,
    comments: commentsSoFar,
    commentsDelta: cur.comments,
    gmv: gmvSoFar,
    gmvTarget: s.gmvTarget || 0,
    orders: ordersSoFar,
    ordersDelta: cur.orders,
    conversion: cur.conversion,
    avgOnline: Math.round(sum(recent, (p) => p.online) / recent.length),
    updatedAt: new Date().toISOString(),
    series: recent.map((p) => ({ minute: p.minute, online: p.online, gmv: p.gmv, conversion: p.conversion }))
  };
}

/* ---------- 弹幕 ---------- */
const USERS = ['林小满', 'Vivian_周', '奶油泡芙', '一杯冰美式', '苏打水不加糖', '小鹿乱撞', '橘子汽水', '晚风', 'Mia', '阿柴',
  '今天也想暴富', '半夏', '小桃子', 'Ann', '北巷', '不吃香菜', '大橙子', '七月', '南风知我意', '芝士奶盖'];

const QUESTION_BANK = [
  { q: '敏感肌能用吗', kws: ['敏感肌', '过敏', '泛红'] },
  { q: '什么时候发货', kws: ['发货', '物流', '多久到', '快递'] },
  { q: '有赠品吗', kws: ['赠品', '小样', '送什么', '有送'] },
  { q: '怎么领券', kws: ['领券', '优惠券', '满减', '券'] },
  { q: '油皮适合吗', kws: ['油皮', '混油', '清爽'] },
  { q: '孕妇可以用吗', kws: ['孕妇', '怀孕', '备孕'] },
  { q: '还能便宜吗', kws: ['便宜', '降价', '再优惠', '最低'] },
  { q: '具体怎么用', kws: ['怎么用', '用法', '步骤', '顺序'] }
];

const POSITIVE_TEMPLATES = [
  '已拍！期待发货', '这个价格真的可以', '上次买的很好用，回购了', '主播讲得好详细', '精华质地看起来很清爽',
  '支持主播，冲了', '刚好想买这个，蹲到了', '两盒面膜囤起来', '福利太香了', '这个成分很安心', '室友推荐我来的',
  '讲解很专业，听懂了', '买给妈妈用', '包装好精致', '蹲到福利价了', '已下单，坐等收货', '这个套装很划算'
];
const NORMAL_TEMPLATES = [
  '来了来了', '刚下班进来看看', '主播晚上好', '先点个关注', '看看今天有什么', '路过看看', '有没有面膜',
  '想买眼霜', '蹲一个福利', '价格多少呀', '库存还有吗', '链接在哪', '有没有优惠', '第一次来，怎么买'
];
const DROP_TEMPLATES = [
  '怎么人少了这么多', '主播是不是卡了', '没抢到，走了', '这个价格有点贵了', '刚才那款链接下架了吗', '再讲一遍卖点吧',
  '没意思，等等再来', '节奏有点慢', '上一个没听明白', '为什么突然没声音', '留不住人啊'
];

function getDanmaku(session) {
  if (!session || session.status === 'planned' || !session.gmv) return [];
  const rand = mulberry32(hashSeed(session.id + ':danmaku'));
  const D = session.duration;
  const dip = DIP[session.id];
  const list = [];
  const total = 96;
  for (let i = 0; i < total; i++) {
    let minute;
    let type;
    let content;
    let sentiment;
    // 约 40% 的消息分布在掉量窗口，用于展示流失信号
    const nearDip = dip && rand() < 0.42;
    if (nearDip) {
      const [a, b] = dip;
      minute = a - 2 + rand() * (b - a + 8);
      minute = clamp(minute, 0, D);
    } else {
      minute = rand() * D;
    }
    const inDipWindow = dip && minute >= dip[0] && minute <= dip[1] + 4;
    const r = rand();
    if (inDipWindow && r < 0.34) {
      type = 'drop';
      content = pick(DROP_TEMPLATES, rand);
      sentiment = Math.round(18 + rand() * 22);
    } else if (r < 0.5) {
      type = 'question';
      const q = pick(QUESTION_BANK, rand);
      content = q.kws[0] + '？' + pick(['求解答', '主播说说', '在线等', ''], rand);
      sentiment = Math.round(48 + rand() * 20);
    } else if (r < 0.84) {
      type = 'positive';
      content = pick(POSITIVE_TEMPLATES, rand);
      sentiment = Math.round(74 + rand() * 24);
    } else {
      type = 'normal';
      content = pick(NORMAL_TEMPLATES, rand);
      sentiment = Math.round(46 + rand() * 22);
    }
    const flags = [];
    for (const qb of QUESTION_BANK) if (qb.kws.some((k) => content.includes(k))) flags.push(qb.q);
    list.push({
      id: 'dm_' + session.id + '_' + i,
      user: pick(USERS, rand),
      minute: Math.round(minute * 10) / 10,
      time: Math.floor(minute * 60),
      content,
      type,
      sentiment,
      flags
    });
  }
  list.sort((a, b) => a.minute - b.minute);
  return list;
}

function analyzeDanmaku(session) {
  const danmaku = getDanmaku(session);
  const buckets = [];
  const D = session.duration;
  for (let m = 0; m <= D; m += 5) {
    const inBucket = danmaku.filter((d) => d.minute >= m && d.minute < m + 5);
    const volume = inBucket.length;
    const sentiment = inBucket.length
      ? Math.round(sum(inBucket, (d) => d.sentiment) / inBucket.length)
      : null;
    buckets.push({ minute: m, volume, sentiment });
  }
  // 补齐空桶（线性插值）
  for (let i = 0; i < buckets.length; i++) {
    if (buckets[i].sentiment === null) {
      let prev = i - 1; while (prev >= 0 && buckets[prev].sentiment === null) prev--;
      let next = i + 1; while (next < buckets.length && buckets[next].sentiment === null) next++;
      const a = prev >= 0 ? buckets[prev].sentiment : (next < buckets.length ? buckets[next].sentiment : 60);
      const b = next < buckets.length ? buckets[next].sentiment : a;
      buckets[i].sentiment = prev >= 0 && next < buckets.length
        ? Math.round(a + (b - a) * ((i - prev) / (next - prev)))
        : a;
    }
  }
  // 高频问题
  const qCounts = {};
  for (const d of danmaku) {
    for (const f of d.flags) qCounts[f] = (qCounts[f] || 0) + 1;
  }
  const questions = Object.entries(qCounts).map(([q, count]) => ({ q, count }))
    .sort((a, b) => b.count - a.count);
  // 关键词告警
  const alertWords = ['发货', '敏感肌', '便宜', '赠品', '领券', '下架', '没声音', '卡了', '走了', '没抢到'];
  const alerts = [];
  for (const w of alertWords) {
    const hit = danmaku.filter((d) => d.content.includes(w));
    if (hit.length >= 2) {
      alerts.push({
        keyword: w,
        count: hit.length,
        level: ['没声音', '卡了', '下架', '走了'].includes(w) ? 'danger' : 'warn',
        sample: hit[0].content,
        minute: hit[0].minute
      });
    }
  }
  alerts.sort((a, b) => (a.level === b.level ? b.count - a.count : a.level === 'danger' ? -1 : 1));
  // 流失信号
  const dropSignals = danmaku.filter((d) => d.type === 'drop').map((d) => ({
    minute: d.minute, content: d.content, user: d.user
  }));
  const avgSentiment = Math.round(sum(buckets, (b) => b.sentiment) / buckets.length);
  const lowPoint = buckets.reduce((a, b) => (b.sentiment < a.sentiment ? b : a), buckets[0]);
  return {
    sessionId: session.id,
    title: session.title,
    summary: `全场平均情绪 ${avgSentiment} 分，情绪低点出现在第 ${lowPoint.minute} 分钟（${lowPoint.sentiment} 分）；共识别 ${dropping(dropSignals)} 条流失信号、${questions.length} 类高频问题。`,
    avgSentiment,
    lowPoint,
    points: buckets,
    questions,
    alerts: alerts.slice(0, 6),
    dropSignals,
    total: danmaku.length
  };
}
function dropping(arr) { return arr.length; }

/* ---------- 转化漏斗 ---------- */
function getFunnel(session) {
  if (!session || !session.viewers) return [];
  const exposure = Math.round(session.viewers * 1.38);
  const enter = session.viewers;
  const stay = Math.round(enter * 0.33);
  const interact = Math.round(stay * 0.36);
  const order = session.orders;
  return [
    { key: 'exposure', label: '曝光人数', value: exposure, rate: 100 },
    { key: 'enter', label: '进入直播间', value: enter, rate: round((enter / exposure) * 100, 1) },
    { key: 'stay', label: '停留 ≥ 1 分钟', value: stay, rate: round((stay / enter) * 100, 1) },
    { key: 'interact', label: '互动 / 点击商品', value: interact, rate: round((interact / stay) * 100, 1) },
    { key: 'order', label: '成交订单', value: order, rate: round((order / interact) * 100, 1) }
  ];
}

/* ---------- 话术效果 ---------- */
const TALK_SLOT_PLAN = [
  { start: 2, segment: '开场', retention: 12 },
  { start: 14, segment: '留人', retention: 9 },
  { start: 26, segment: '讲解', retention: 15 },
  { start: 38, segment: '逼单', retention: 22 },
  { start: 47, segment: '过渡', retention: -18 },
  { start: 54, segment: '讲解', retention: -21 },
  { start: 68, segment: '留人', retention: 6 },
  { start: 86, segment: '逼单', retention: 26 },
  { start: 118, segment: '讲解', retention: 11 },
  { start: 142, segment: '逼单', retention: 19 },
  { start: 164, segment: '收尾', retention: -4 }
];

function getTalkEffect(db, session) {
  if (!session || session.status === 'planned') return [];
  const rand = mulberry32(hashSeed(session.id + ':talk'));
  const pool = db.talkLibrary;
  const dip = DIP[session.id];
  return TALK_SLOT_PLAN.map((slot, i) => {
    const candidates = pool.filter((t) => t.segment === slot.segment);
    const t = candidates.length ? candidates[i % candidates.length] : pool[i % pool.length];
    let retention = slot.retention + Math.round((rand() - 0.5) * 8);
    if (dip && slot.start >= dip[0] - 3 && slot.start <= dip[1]) retention = -Math.round(14 + rand() * 14);
    const dropRate = round(clamp(-retention * 0.55 + 6 + rand() * 3, 1, 28), 1);
    const score = clamp(Math.round(70 + retention * 1.1 + (t.favorite ? 4 : 0)), 32, 99);
    const verdict = retention >= 15 ? '优秀话术' : retention >= 5 ? '有效留人' : retention >= -5 ? '表现平稳' : '流失话术';
    return {
      id: 'te_' + session.id + '_' + i,
      libraryId: t.id,
      time: slot.start * 60,
      minute: slot.start,
      segment: slot.segment,
      style: t.style,
      productName: t.productName || '通用',
      content: t.content,
      retention,
      dropRate,
      score,
      verdict,
      reason: retention >= 15
        ? '利益点前置 + 明确行动指令，留人效果显著'
        : retention <= -5
          ? '节奏偏慢、卖点重复，与在线下滑时段重合'
          : '信息密度适中，效果中规中矩'
    };
  }).sort((a, b) => a.minute - b.minute);
}

/* ---------- 观众画像 ---------- */
function getAudienceProfile(session) {
  if (!session || session.status === 'planned') return null;
  const rand = mulberry32(hashSeed(session.id + ':audience'));
  const jitter = (base, amp = 0.35) => Math.round(base * (1 + (rand() - 0.5) * amp));
  const categories = {
    '美妆护肤': { interests: ['护肤', '美妆', '成分党', '抗老', '平价好物', '母婴'] },
    '食品饮料': { interests: ['零食', '健康饮食', '健身', '办公室好物', '亲子'] },
    '家居日用': { interests: ['家居', '睡眠', '收纳', '小家电', '品质生活'] }
  };
  const inter = (categories[session.category] || categories['美妆护肤']).interests;
  const female = session.category === '家居日用' ? jitter(58) : jitter(78);
  const newRatio = jitter(68);
  return {
    sessionId: session.id,
    title: session.title,
    channels: [
      { name: '抖音推荐', value: jitter(44) }, { name: '直播广场', value: jitter(22) },
      { name: '短视频引流', value: jitter(16) }, { name: '粉丝关注', value: jitter(11) },
      { name: '其他渠道', value: jitter(7) }
    ],
    gender: [{ name: '女性', value: female }, { name: '男性', value: 100 - female }],
    age: [
      { name: '18-24岁', value: jitter(26) }, { name: '25-30岁', value: jitter(35) },
      { name: '31-40岁', value: jitter(25) }, { name: '41-50岁', value: jitter(10) },
      { name: '50岁以上', value: jitter(4) }
    ],
    interests: inter.map((name, i) => ({ name, value: jitter(60 - i * 7, 30) })),
    newVsOld: [{ name: '新观众', value: newRatio }, { name: '回访观众', value: 100 - newRatio }],
    regions: [
      { name: '广东', value: jitter(14) }, { name: '江苏', value: jitter(11) }, { name: '浙江', value: jitter(10) },
      { name: '山东', value: jitter(8) }, { name: '四川', value: jitter(7) }, { name: '其他', value: jitter(50, 10) }
    ],
    peakOnline: session.peakOnline,
    viewers: session.viewers
  };
}

/* ---------- 复盘报告 ---------- */
function buildReviewReport(db, session) {
  if (!session || session.status !== 'ended') return null;
  const curve = getCurve(session);
  const danmaku = analyzeDanmaku(session);
  const funnel = getFunnel(session);
  const talks = getTalkEffect(db, session);
  const peak = Math.max(...curve.map((p) => p.online), 0);
  const avg = Math.round(sum(curve, (p) => p.online) / curve.length);
  const conv = conversionRate(session);
  const avgOrder = round(session.gmv / session.orders, 1);
  // 流失时段：10 分钟内在线跌幅超过 18% 且不在最后 10%
  const drops = [];
  for (let i = 5; i < curve.length; i++) {
    const a = curve[i - 5]; const b = curve[i];
    if (b.minute > session.duration * 0.9) break;
    const drop = (a.online - b.online) / a.online;
    if (drop > 0.18) {
      const exist = drops.find((d) => b.minute - d.end <= 8);
      if (exist) {
        exist.end = b.minute;
        if (b.online < exist.minOnline) exist.minOnline = b.online;
      } else drops.push({ start: a.minute, end: b.minute, from: a.online, to: b.online, minOnline: Math.min(a.online, b.online) });
    }
  }
  // 合并相邻窗口，并统一按区间最低点重新计算跌幅
  const merged = [];
  for (const d of drops) {
    const last = merged[merged.length - 1];
    if (last && d.start - last.end <= 12) { last.end = d.end; if (d.minOnline < last.minOnline) last.minOnline = d.minOnline; }
    else merged.push({ ...d });
  }
  for (const d of merged) {
    d.to = d.minOnline;
    d.drop = round(((d.from - d.to) / d.from) * 100, 1);
    delete d.minOnline;
  }
  const periods = merged.map((d) => ({
    ...d,
    reason: danmaku.dropSignals.filter((x) => x.minute >= d.start - 3 && x.minute <= d.end + 3).slice(0, 2).map((x) => x.content).join('；') || '话术节奏偏慢，利益点释放不及时'
  }));
  const goodTalks = talks.filter((t) => t.retention >= 10).sort((a, b) => b.retention - a.retention).slice(0, 3);
  const badTalks = talks.filter((t) => t.retention < 0).sort((a, b) => a.retention - b.retention).slice(0, 3);
  const completion = round((session.gmv / session.gmvTarget) * 100, 1);
  const highlights = db.highlights.filter((h) => h.sessionId === session.id).sort((a, b) => b.score - a.score).slice(0, 3);
  const suggestions = [];
  if (periods.length) {
    const p0 = periods[0];
    suggestions.push({
      title: `修复第 ${p0.start}–${p0.end} 分钟掉量窗口`,
      desc: `该时段在线人数下降 ${p0.drop}%，主因是节奏偏慢、互动不足。建议在此时段插入福袋或过渡话术，并提前预告下一款福利。`,
      action: 'generate_transition', actionLabel: '生成过渡话术'
    });
  }
  if (conv < 4.8) suggestions.push({ title: '提升成交转化率', desc: `本场成交转化率 ${conv}%，低于优秀线 4.8%。建议逼单话术前置利益点，并在讲解后 3 分钟内上链接。`, action: 'generate_close', actionLabel: '生成逼单话术' });
  else suggestions.push({ title: '保持逼单节奏', desc: `成交转化率 ${conv}% 表现良好，可复用高分逼单话术到话术库。`, action: 'save_best', actionLabel: '优秀话术入库' });
  suggestions.push({ title: '优化开场与中段留人', desc: `开场 10 分钟内进入率 ${funnel[1].rate}%，建议将福利款信息前置到开场 3 分钟内，并在第 30 分钟设置一次抽奖。`, action: 'generate_retain', actionLabel: '生成留人话术' });
  if (completion < 100) suggestions.push({ title: 'GMV 目标未达成', desc: `目标完成率 ${completion}%，差额 ${Math.max(0, session.gmvTarget - session.gmv)} 元。下一场建议增加 1 个高客单套装并延长返场时段 15 分钟。`, action: 'plan_next', actionLabel: '准备下一场直播' });
  const report = {
    id: uid('rev'),
    sessionId: session.id,
    title: session.title,
    generatedAt: now(),
    period: `${session.date} ${session.startTime}–${session.endTime}`,
    summary: `本场 GMV ${session.gmv.toLocaleString()} 元，目标完成率 ${completion}%；峰值在线 ${peak} 人，成交转化率 ${conv}%。主要问题集中在${periods.length ? '第 ' + periods.map((p) => `${p.start}–${p.end}`).join('、') + ' 分钟的掉量窗口' : '尾段承接'}，共 ${danmaku.dropSignals.length} 条流失信号。`,
    metrics: {
      gmv: session.gmv, gmvTarget: session.gmvTarget, completion,
      orders: session.orders, avgOrder, peakOnline: peak, avgOnline: avg,
      viewers: session.viewers, conversion: conv, newFans: Math.round(session.orders * 0.42)
    },
    funnel,
    curve: curve.map((p) => ({ minute: p.minute, online: p.online, gmv: p.gmv, conversion: p.conversion })),
    dropWindows: periods,
    danmaku: { avgSentiment: danmaku.avgSentiment, lowPoint: danmaku.lowPoint, questions: danmaku.questions.slice(0, 5), alerts: danmaku.alerts.slice(0, 4) },
    goodTalks,
    badTalks,
    highlights,
    suggestions
  };
  return report;
}

/* ---------- 周期汇总 ---------- */
function buildPeriodicReport(db, period) {
  const nowD = new Date();
  const endOfToday = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), 23, 59, 59);
  let start; let end = endOfToday; let label = '';
  const defs = {
    week: { label: '本周', days: (nowD.getDay() + 6) % 7 },
    last_week: { label: '上周', days: (nowD.getDay() + 6) % 7 + 7, span: 7 },
    month: { label: '本月', monthStart: true },
    last_month: { label: '上月', lastMonth: true },
    last7: { label: '近 7 天', days: 6, span: 7 },
    last30: { label: '近 30 天', days: 29, span: 30 }
  };
  const def = defs[period] || defs.week;
  label = def.label;
  if (def.monthStart) { start = new Date(nowD.getFullYear(), nowD.getMonth(), 1); }
  else if (def.lastMonth) {
    start = new Date(nowD.getFullYear(), nowD.getMonth() - 1, 1);
    end = new Date(nowD.getFullYear(), nowD.getMonth(), 0, 23, 59, 59);
  } else {
    start = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() - def.days);
    start.setHours(0, 0, 0, 0);
    if (def.span) { end = new Date(start); end.setDate(end.getDate() + def.span - 1); end.setHours(23, 59, 59); }
  }
  // 环比周期
  let prevStart; let prevEnd;
  if (def.lastMonth) {
    prevStart = new Date(start.getFullYear(), start.getMonth() - 1, 1);
    prevEnd = new Date(start.getFullYear(), start.getMonth(), 0, 23, 59, 59);
  } else if (def.monthStart) {
    prevStart = new Date(start.getFullYear(), start.getMonth() - 1, 1);
    prevEnd = new Date(start.getFullYear(), start.getMonth(), 0, 23, 59, 59);
  } else {
    const spanMs = end - start;
    prevEnd = new Date(start.getTime() - 1);
    prevStart = new Date(start.getTime() - spanMs - 1);
  }
  const inRange = (s, a, b) => {
    const t = new Date(s.date + 'T' + (s.startTime || '00:00') + ':00').getTime();
    return t >= a.getTime() && t <= b.getTime();
  };
  const ended = db.sessions.filter((s) => s.status === 'ended');
  const cur = ended.filter((s) => inRange(s, start, end)).sort((a, b) => a.date.localeCompare(b.date));
  const prev = ended.filter((s) => inRange(s, prevStart, prevEnd));
  const agg = (list) => ({
    sessions: list.length,
    gmv: sum(list, (s) => s.gmv),
    orders: sum(list, (s) => s.orders),
    viewers: sum(list, (s) => s.viewers),
    peakOnline: list.length ? Math.max(...list.map((s) => s.peakOnline)) : 0,
    avgOrder: sum(list, (s) => s.orders) ? round(sum(list, (s) => s.gmv) / sum(list, (s) => s.orders), 1) : 0,
    hours: round(sum(list, (s) => s.duration) / 60, 1),
    conversion: sum(list, (s) => s.viewers) ? round((sum(list, (s) => s.orders) / (sum(list, (s) => s.viewers) * 0.33)) * 100, 2) : 0
  });
  const c = agg(cur); const p = agg(prev);
  const delta = (a, b) => (b ? round(((a - b) / b) * 100, 1) : null);
  const byCat = {};
  for (const s of cur) byCat[s.category] = (byCat[s.category] || 0) + s.gmv;
  return {
    id: uid('prd'),
    period, label,
    range: { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) },
    generatedAt: now(),
    current: c,
    previous: p,
    delta: { gmv: delta(c.gmv, p.gmv), orders: delta(c.orders, p.orders), viewers: delta(c.viewers, p.viewers), avgOrder: delta(c.avgOrder, p.avgOrder), conversion: delta(c.conversion, p.conversion) },
    sessions: cur.map((s) => ({ id: s.id, title: s.title, date: s.date, gmv: s.gmv, orders: s.orders, viewers: s.viewers, peakOnline: s.peakOnline, completion: round((s.gmv / s.gmvTarget) * 100, 1) })),
    categories: Object.entries(byCat).map(([name, gmv]) => ({ name, gmv })),
    summary: cur.length
      ? `${label}（${start.toISOString().slice(0, 10)} 至 ${end.toISOString().slice(0, 10)}）共开播 ${c.sessions} 场，累计 GMV ${c.gmv.toLocaleString()} 元，成交订单 ${c.orders.toLocaleString()} 单，场均 GMV ${Math.round(c.gmv / c.sessions).toLocaleString()} 元。`
      : `${label}内暂无已结束的直播场次，换个周期试试。`
  };
}

module.exports = {
  findSession, sessionLabel, getCurve, conversionRate, getRealtime, getDanmaku,
  analyzeDanmaku, getFunnel, getTalkEffect, getAudienceProfile, buildReviewReport, buildPeriodicReport
};
