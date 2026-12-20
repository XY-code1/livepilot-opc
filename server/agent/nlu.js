'use strict';
/**
 * 智能体意图识别与槽位抽取（本地规则引擎，无外部模型依赖）
 */
const { STYLES, SEGMENTS, PLATFORMS } = require('../engine/text');
const { CATEGORIES } = require('../modules/meta');
const { formatDate } = require('../core/util');

const INTENT_LABELS = {
  help: '使用帮助', prepare_live: '准备一场直播', analyze_drop: '掉量分析', generate_talk: '生成话术',
  save_talk: '话术入库', search_library: '搜索话术库', selling_points: '卖点提炼', promo_copy: '生成预热文案',
  push_promo: '推送预热文案', competitor: '竞品分析', checklist: '开播清单', live_reminder: '设置开播提醒',
  talk_effect: '话术复盘', realtime: '实时数据', danmaku: '弹幕分析', banned_check: '违禁词检测',
  replace_banned: '一键替换违禁词', highlights: '查看高光', auto_highlight: '自动识别高光', mark_highlight: '标记高光',
  review_report: '复盘报告', audience: '观众画像', periodic: '周期报告', send_periodic: '发送周期报告',
  account_diag: '账号诊断', fan_segments: '粉丝分层', tag_fan: '粉丝打标', fan_reminder: '复购提醒',
  short_video: '短视频联动', preference: '更新偏好', memory_query: '查看记忆', connect_account: '绑定账号',
  connection_status: '数据接入状态'
};

const PRODUCT_HINTS = [
  ['面膜', 'p1'], ['补水', 'p1'], ['精华', 'p2'], ['烟酰胺', 'p2'], ['眼霜', 'p3'], ['洁面', 'p4'], ['洗面奶', 'p4'],
  ['早c晚a', 'p5'], ['焕肤套装', 'p5'], ['套装', 'p5'], ['坚果', 'p6'], ['鸡胸', 'p7'], ['肉丸', 'p7'],
  ['榨汁杯', 'p8'], ['果汁杯', 'p8'], ['护颈枕', 'p9'], ['乳胶枕', 'p9'], ['枕头', 'p9'], ['加湿器', 'p10'], ['香薰', 'p10']
];

function extractProducts(t, db) {
  const ids = [];
  const lower = t.toLowerCase();
  for (const p of db.products) {
    const short = p.name.replace(/\s+\d.*$/, '');
    if (t.includes(p.name) || t.includes(short)) ids.push(p.id);
  }
  if (!ids.length) {
    for (const [k, id] of PRODUCT_HINTS) {
      if (lower.includes(k) && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

function extractProduct(t, db) {
  // 取文本中最先出现的商品
  const ids = extractProducts(t, db);
  if (!ids.length) return '';
  let best = ids[0]; let pos = Infinity;
  for (const id of ids) {
    const p = db.products.find((x) => x.id === id);
    const short = p.name.replace(/\s+\d.*$/, '');
    const i1 = t.indexOf(short); const i2 = t.indexOf(p.name);
    const i = Math.min(i1 === -1 ? Infinity : i1, i2 === -1 ? Infinity : i2);
    if (i < pos) { pos = i; best = id; }
  }
  return best;
}

function parseHM(str, isPM) {
  const m = String(str).match(/(\d{1,2})(?:\s*[:：点]\s*(\d{1,2}))?/);
  if (!m) return null;
  let h = Number(m[1]); const mi = m[2] ? Number(m[2]) : 0;
  if (h > 23 || mi > 59) return null;
  if (isPM && h < 12) h += 12;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

function extractDateTime(t) {
  let dayOffset = null;
  if (/明天|明晚|明日/.test(t)) dayOffset = 1;
  else if (/后天/.test(t)) dayOffset = 2;
  else if (/今天|今晚|今日/.test(t)) dayOffset = 0;
  let time = null;
  const pm = /(晚|下午|晚上|今晚|明晚|傍晚)/.test(t);
  const m = t.match(/(\d{1,2})\s*[:：点]\s*(\d{1,2})?/);
  if (m) {
    // 仅接受看起来像时间的数字（避免把 "3 个问题" 当作时间）
    if (/[:：点]/.test(m[0]) || /(晚|早|上午|中午|下午|晚上)\s*\d{1,2}\s*点/.test(t)) {
      time = parseHM(m[0], pm && Number(m[1]) < 12);
    }
  }
  if (!time && dayOffset !== null && pm) time = '20:00';
  let date = null;
  if (dayOffset !== null) {
    const d = new Date(); d.setDate(d.getDate() + dayOffset);
    date = formatDate(d);
  }
  return { dayOffset, date, time };
}

function extractHM(t) {
  const pm = /(晚|下午|晚上|傍晚)/.test(t);
  const m = t.match(/(\d{1,2})\s*[:：点]\s*(\d{0,2})\s*(半)?/);
  if (!m) return null;
  let h = Number(m[1]); let mi = m[2] ? Number(m[2]) : (m[3] ? 30 : 0);
  if (pm && h < 12) h += 12;
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

function extractGmv(t) {
  let m = t.match(/(\d+(?:\.\d+)?)\s*万/);
  if (m) return Math.round(Number(m[1]) * 10000);
  m = t.match(/(?:目标|GMV|gmv|销售额|冲)\s*[:：]?\s*(\d{4,9})/);
  if (m) return Number(m[1]);
  return null;
}

function extractPeriod(t) {
  if (/上周/.test(t)) return 'last_week';
  if (/上个月|上月/.test(t)) return 'last_month';
  if (/本周|这周|这个星期/.test(t)) return 'week';
  if (/本月|这个月/.test(t)) return 'month';
  if (/近\s*7\s*天|最近\s*7\s*天|近一周|最近一周/.test(t)) return 'last7';
  if (/近\s*30\s*天|最近\s*30\s*天|近一个月|最近一个月/.test(t)) return 'last30';
  return null;
}

function extractTimeText(t) {
  // "1:02:30" 或 "1小时02分30秒" 或 "第 45 分钟"
  let m = t.match(/(\d{1,2})[:：](\d{2})[:：](\d{2})/);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  m = t.match(/(\d{1,2})[:：](\d{2})(?!\d)/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(/第?\s*(\d{1,3})\s*分钟/);
  if (m) return Number(m[1]) * 60;
  return null;
}

function extractQuoted(t) {
  const m = t.match(/[“"「《](.+?)[”"」》]/);
  if (m) return m[1].trim();
  const i = t.search(/[：:]/);
  if (i >= 0) return t.slice(i + 1).trim();
  return '';
}

function cnNum(s) {
  const raw = String(s || '').trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  const map = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  if (raw.length === 1) return map[raw] || null;
  if (/^十[一二三四五六七八九]$/.test(raw)) return 10 + map[raw[1]];
  if (/^[二三四五六七八九]十$/.test(raw)) return map[raw[0]] * 10;
  return null;
}

function extractCount(t) {
  const m = t.match(/([一二两三四五六七八九十\d]+)\s*[条句个套]/);
  if (!m) return null;
  const n = cnNum(m[1]);
  if (!n) return null;
  return Math.max(1, Math.min(6, n));
}

function classify(raw, db) {
  const t = String(raw || '').trim();
  const lower = t.toLowerCase();
  const productIds = extractProducts(t, db);
  const dt = extractDateTime(t);
  const slots = {
    productId: extractProduct(t, db),
    productIds,
    segment: SEGMENTS.find((s) => t.includes(s)) || '',
    style: STYLES.find((s) => t.includes(s)) || (/温柔/.test(t) ? '亲切自然' : /搞笑|风趣/.test(t) ? '幽默风趣' : /高端|高级|质感/.test(t) ? '高端质感' : ''),
    platform: PLATFORMS.find((s) => t.includes(s)) || '',
    category: CATEGORIES.find((c) => t.includes(c) || t.includes(c.slice(0, 2))) || '',
    period: extractPeriod(t),
    count: extractCount(t),
    gmvTarget: extractGmv(t),
    date: dt.date, time: dt.time, timeHM: extractHM(t) || dt.time,
    highlightTime: extractTimeText(t),
    quoted: extractQuoted(t),
    fanId: '',
    highlightId: '',
    keyword: ''
  };
  for (const f of db.fans) if (t.includes(f.name)) { slots.fanId = f.id; break; }
  for (const h of db.highlights) if (t.includes(h.title)) { slots.highlightId = h.id; break; }
  if (/精华液价格揭晓/.test(t)) slots.highlightId = 'h1';

  const pick = (intent, extra = {}) => ({ intent, slots: { ...slots, ...extra } });

  if (/^(你好|您好|hi|hello|hey|嗨|在吗|早上好|晚上好|下午好)[!！。.\s]*$/i.test(t)) return pick('help');
  if (/(你能做什么|能干什么|怎么用|使用帮助|^帮助$|有什么功能|功能列表|帮助)/.test(t)) return pick('help');
  if (/^(一键替换|替换掉|帮我替换|替换为安全|改写一下|自动改写|替换违禁词)/.test(t)) return pick('replace_banned');
  if (/违禁词|敏感词|违规词|极限词/.test(t)) {
    if (/(替换|改写|修改)/.test(t) && !/(检查|检测|查一下|看看)/.test(t)) return pick('replace_banned');
    return pick('banned_check');
  }
  if (/(周报|月报|周期报告|数据汇总)/.test(t)) {
    if (/(发送|推送|转发|发到|发给)/.test(t) && !/(生成|做一份|出一份)/.test(t)) return pick('send_periodic');
    return pick('periodic');
  }
  if (/(发送|推送|群发|发到).{0,10}(周报|月报|周期报告)/.test(t)) return pick('send_periodic');
  if (/(绑定|连接|授权|解绑|解除绑定|解除授权|取消绑定)/.test(t) && /(账号|抖音|视频号|小红书|快手|数据源|接入|绑定|授权)/.test(t)) {
    return pick('connect_account', { connectAction: /解绑|解除|取消/.test(t) ? 'disconnect' : 'connect' });
  }
  if (/(接入状态|授权状态|数据源|连接状态|绑定状态|数据接入)/.test(t)) return pick('connection_status');
  if (/竞品|对标|竞争对手/.test(t)) return pick('competitor');
  if (/标记/.test(t) && slots.highlightTime !== null && /(高光|时刻|直播|分钟|:\d{2})/.test(t)) return pick('mark_highlight');
  // 粉丝相关优先于提醒 / 话术规则（避免“设复购提醒”“打标签”被误判）
  if (slots.fanId && /(打标|打上?|加上?|添加|标签)/.test(t) && !/(提醒|召回)/.test(t)) {
    return pick('tag_fan', { tagAction: /移除|删掉|去掉|取消/.test(t) ? 'remove' : 'add' });
  }
  if (/(粉丝|召回|复购)/.test(t) && /(提醒|召回)/.test(t)) return pick('fan_reminder');
  if (/(掉人|掉量|掉在线|在线下滑|为什么.*(掉|少)|流失)/.test(t) && /(分析|为什么|原因|查|看看|诊断)/.test(t)) return pick('analyze_drop');
  if (/(话术复盘|哪段话术|哪句.*(留人|效果)|话术.{0,6}(留人效果|效果分析|效果怎么样)|留人效果)/.test(t)) return pick('talk_effect');
  if (/(观众画像|用户画像|粉丝画像|人群画像|观众结构|观众来源|用户结构)/.test(t)) return pick('audience');
  if (/(账号诊断|诊断.{0,4}账号|账号.{0,4}(诊断|健康度|体检)|给账号.{0,4}诊断)/.test(t)) return pick('account_diag');
  if (/(短视频|切片)/.test(t) && /(脚本|选题|生成|做一条|拍|高光)/.test(t)) return pick('short_video');
  if (/高光|精彩时刻/.test(t)) {
    if (/(自动识别|识别高光|识别一下|找高光|挖掘)/.test(t)) return pick('auto_highlight');
    if (/标记/.test(t) && slots.highlightTime !== null) return pick('mark_highlight');
    return pick('highlights');
  }
  if (/(开播提醒|设.{0,4}提醒|设置.{0,6}提醒|提醒我|提醒设置)/.test(t) && !/(清单|检查|复购|粉丝|召回|报告|周报|月报)/.test(t)) return pick('live_reminder');
  if (/(开播清单|检查清单|开播前.{0,6}(检查|准备什么|要检查)|查.{0,3}清单|清单)/.test(t)) return pick('checklist');
  if (/(实时看板|实时数据|当前在线|现在在线|在线人数|现在.{0,4}(GMV|gmv|转化|点赞)|看看实时|实时.{0,4}(情况|数据|在线))/.test(t)) return pick('realtime');
  if (/弹幕|评论情绪|情绪曲线|观众情绪|弹幕情绪/.test(t)) return pick('danmaku');
  if (/(复盘报告|直播复盘|生成.{0,6}复盘|整体复盘|场次复盘)/.test(t)) return pick('review_report');
  if (/卖点|痛点提炼|提炼.{0,6}(卖点|痛点)|提炼一下/.test(t)) return pick('selling_points');
  if (/(推送|发送|群发|发到)/.test(t) && /(预热|文案|消息)/.test(t)) return pick('push_promo');
  if (/(预热|预告|朋友圈|社群|种草)/.test(t) && /(文案|内容|写|生成|一条|预热|预告|种草)/.test(t)) return pick('promo_copy');
  if (/(准备|筹备|策划|安排).{0,10}(直播|专场|场次)|准备一场|帮我准备/.test(t)) return pick('prepare_live');
  if (/(搜索|搜一下|找一下|找找|查一下|看看|推荐|有没有|列一下|来几条).{0,10}话术|话术库/.test(t) && !/(生成|写一|来一套|做一套|出一套)/.test(t)) return pick('search_library');
  if (/(入库|存到话术库|保存到话术库|存进话术库|收藏)/.test(t) && /(话术|这条|这些|刚才|优秀)/.test(t)) return pick('save_talk');
  if (/(生成|写|来|出|给我|帮我|做).{0,10}(话术|开场白|逼单|留人|讲解|答疑|过渡|收尾)|(逼单|开场|留人|讲解|答疑|过渡|收尾)话术/.test(t)) return pick('generate_talk');
  if (/(粉丝分层|粉丝.{0,4}(分层|价值|打标|标签)|高价值粉丝|沉睡粉丝|召回|复购提醒|给粉丝|分层的粉丝|打标)/.test(t)) {
    if (/提醒|召回/.test(t) && !/看看|查看/.test(t)) return pick('fan_reminder');
    if (/(打标|标签|标记)/.test(t) && slots.fanId) return pick('tag_fan', { tagAction: /移除|删掉|去掉|取消/.test(t) ? 'remove' : 'add' });
    return pick('fan_segments');
  }
  if (/(以后|往后|今后|默认)/.test(t) && /(风格|话术|禁忌|不要说|别用|时段)/.test(t)) return pick('preference');
  if (/(记住|记一下|添加禁忌词|禁忌词|不要说|别用)/.test(t)) return pick('preference');
  if (/(你记得|记得我|记忆时间线|查看.{0,4}偏好|我的偏好|记忆|偏好)/.test(t)) return pick('memory_query');
  return pick('help');
}

module.exports = { classify, INTENT_LABELS, extractQuoted, parseHM };
