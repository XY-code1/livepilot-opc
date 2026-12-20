'use strict';
const { ApiError, uid, now, round, sum, truncate } = require('../core/util');
const V = require('../core/validate');
const text = require('../engine/text');
const guard = require('../engine/guard');
const { SEGMENTS, STYLES, PLATFORMS } = text;
const { PRODUCT_TYPES, CATEGORIES } = require('./meta');

/* ---------------- 公共辅助 ---------------- */
function plannedSession(db, sessionId) {
  if (sessionId) {
    const s = db.sessions.find((x) => x.id === sessionId);
    if (!s) throw new ApiError('SESSION_NOT_FOUND', '未找到指定直播场次', 404);
    return s;
  }
  const planned = db.sessions.filter((s) => s.status === 'planned').sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  if (planned.length) return planned[0];
  return db.sessions.find((s) => s.status === 'ended') || db.sessions[0];
}

function endedSession(db, sessionId) {
  if (sessionId) {
    const s = db.sessions.find((x) => x.id === sessionId);
    if (!s) throw new ApiError('SESSION_NOT_FOUND', '未找到指定直播场次', 404);
    return s;
  }
  const ended = db.sessions.filter((s) => s.status === 'ended').sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
  return ended[0] || null;
}

function snapshotProduct(p) {
  return {
    id: p.id, name: p.name, sku: p.sku, category: p.category, spec: p.spec,
    price: p.price, cost: p.cost, stock: p.stock, type: p.type,
    sellingPoints: p.sellingPoints || [], painPoints: p.painPoints || [], scenes: p.scenes || []
  };
}

function scheduleProducts(db, session) {
  if (!session) return [];
  const sch = db.schedules.find((s) => s.sessionId === session.id);
  if (sch) {
    const list = [...sch.items].sort((a, b) => a.order - b.order).map((it) => db.products.find((p) => p.id === it.productId)).filter(Boolean);
    if (list.length) return list;
  }
  const byCat = db.products.filter((p) => p.category === session.category);
  return byCat.length ? byCat : db.products;
}

function defaultChecklist(session) {
  const groups = [
    ['设备检查', ['摄像头 / 直播画面清晰度', '麦克风收音与备用麦克风', '网络上行带宽 ≥ 20Mbps', '补光灯与背景布置']],
    ['货品检查', ['主推商品库存与样品核对', '福利款 / 秒杀款备货', '价格标签与手卡']],
    ['优惠券检查', ['满减券 / 新人券配置', '福袋与限时秒杀设置']],
    ['流程检查', ['助播 / 场控到位确认', '提词器与话术库测试', '断流 / 违规应急预案']]
  ];
  const items = [];
  let i = 1;
  for (const [group, labels] of groups) for (const label of labels) items.push({ id: 'ck' + i++, group, label, checked: false });
  return {
    targets: { gmv: session.gmvTarget || 100000, online: 3000, conversion: 4.5 },
    items,
    reminder: { enabled: false, time: '19:30', channel: '站内通知', text: '' },
    updatedAt: now()
  };
}

function ensureChecklist(db, session) {
  if (!db.checklists[session.id]) db.checklists[session.id] = defaultChecklist(session);
  const ck = db.checklists[session.id];
  // 补齐新增检查项（若模板升级）
  const base = defaultChecklist(session);
  for (const it of base.items) if (!ck.items.some((x) => x.id === it.id)) ck.items.push(it);
  return ck;
}

function checklistView(session, ck) {
  const groupsMap = {};
  for (const it of ck.items) {
    if (!groupsMap[it.group]) groupsMap[it.group] = { name: it.group, items: [], checked: 0 };
    groupsMap[it.group].items.push(it);
    if (it.checked) groupsMap[it.group].checked++;
  }
  const groups = Object.values(groupsMap).map((g) => ({ ...g, total: g.items.length, percent: Math.round((g.checked / g.items.length) * 100) }));
  const checked = ck.items.filter((i) => i.checked).length;
  return {
    sessionId: session.id, sessionTitle: session.title, date: session.date, startTime: session.startTime,
    targets: ck.targets, items: ck.items, reminder: ck.reminder,
    progress: { total: ck.items.length, checked, percent: Math.round((checked / ck.items.length) * 100) },
    groups, updatedAt: ck.updatedAt
  };
}

/* ---------------- 01 直播脚本 ---------------- */
const script01 = {
  list_scripts(ctx) {
    const scripts = [...ctx.db.scripts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      scripts, total: scripts.length,
      templates: scripts.filter((s) => s.template).length
    };
  },

  generate_live_script(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    if (p.templateId) {
      const tpl = db.scripts.find((s) => s.id === p.templateId);
      if (!tpl) throw new ApiError('TEMPLATE_NOT_FOUND', '未找到指定脚本模板', 404);
      const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
      const draft = {
        title: `${session.title} · 直播脚本`,
        sessionId: session.id, style, targetGmv: session.gmvTarget, template: false,
        totalDuration: sum(tpl.sections, (s) => s.duration),
        sections: tpl.sections.map((s) => ({ ...s })),
        summary: `基于模板「${tpl.title}」生成，共 ${tpl.sections.length} 个环节。`
      };
      return { draft, fromTemplate: tpl.title, session };
    }
    let products;
    if (Array.isArray(p.productIds) && p.productIds.length) {
      products = p.productIds.map((id) => db.products.find((x) => x.id === id)).filter(Boolean);
      if (!products.length) throw new ApiError('PRODUCT_NOT_FOUND', '所选商品不存在', 404);
    } else {
      products = scheduleProducts(db, session);
    }
    const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const draft = text.generateLiveScript({ session, products, style, prefs: ctx.prefs, targetGmv: session.gmvTarget });
    const bill = guard.checkBannedWords(draft.sections.map((s) => s.content).join('\n'), ctx.prefs.tabooWords);
    return { draft, session, productCount: products.length, guard: { riskLevel: bill.riskLevel, total: bill.total, hits: bill.hits } };
  },

  generate_script_section(ctx, p) {
    const db = ctx.db;
    const key = V.oneOf(p.sectionKey, 'sectionKey', ['open', 'retain', 'explain', 'close', 'end'], { required: true });
    const map = { open: '开场', retain: '留人', explain: '讲解', close: '逼单', end: '收尾' };
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    let product = null;
    if (p.productId) {
      product = db.products.find((x) => x.id === p.productId) || null;
      if (!product) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    }
    const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const category = session.category || (product && product.category) || '好物';
    const items = text.generateTalkTrack({ product, segment: map[key], style, count: 1, category });
    return { sectionKey: key, name: map[key], content: items[0].content, style, productId: product ? product.id : '' };
  },

  generate_product_pitch(ctx, p) {
    const db = ctx.db;
    const product = db.products.find((x) => x.id === V.str(p.productId, 'productId', { required: true, max: 40 }));
    if (!product) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const explain = text.generateTalkTrack({ product, segment: '讲解', style, count: 1 })[0];
    const close = text.generateTalkTrack({ product, segment: '逼单', style, count: 1 })[0];
    return { product: snapshotProduct(product), style, explain: explain.content, close: close.content };
  },

  save_script(ctx, p) {
    const db = ctx.db;
    V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const title = V.str(p.title, 'title', { required: true, max: 80 });
    const rawSections = V.arr(p.sections, 'sections', { required: true, max: 30 });
    if (!rawSections.length) throw new ApiError('VALIDATION_ERROR', '脚本至少需要包含一个环节', 400);
    const sections = rawSections.map((s, i) => {
      if (!s || typeof s !== 'object') throw new ApiError('VALIDATION_ERROR', `第 ${i + 1} 个环节格式不正确`, 400);
      return {
        key: V.oneOf(s.key, 'sections[].key', ['open', 'retain', 'explain', 'close', 'end', 'custom'], { fallback: 'explain' }),
        name: V.str(s.name, 'sections[].name', { required: true, max: 20 }),
        duration: V.num(s.duration, 'sections[].duration', { min: 1, max: 180, int: true, fallback: 10 }),
        productId: V.str(s.productId, 'sections[].productId', { max: 40 }),
        productName: V.str(s.productName, 'sections[].productName', { max: 80 }),
        content: V.str(s.content, 'sections[].content', { required: true, max: 1500 })
      };
    });
    const sessionId = V.str(p.sessionId, 'sessionId', { max: 40 });
    if (sessionId && !db.sessions.some((s) => s.id === sessionId)) throw new ApiError('SESSION_NOT_FOUND', '直播场次不存在', 404);
    const id = V.str(p.id, 'id', { max: 40 });
    let existing = id ? db.scripts.find((s) => s.id === id) : null;
    if (id && !existing) throw new ApiError('SCRIPT_NOT_FOUND', '要覆盖的脚本不存在', 404);
    const stamp = now();
    let script;
    if (existing) {
      existing.title = title;
      existing.sessionId = sessionId;
      existing.style = V.oneOf(p.style, 'style', STYLES, { fallback: existing.style });
      existing.sections = sections;
      existing.template = V.bool(p.template, existing.template);
      existing.version = (existing.version || 1) + 1;
      existing.updatedAt = stamp;
      script = existing;
    } else {
      script = {
        id: uid('sc'), title, sessionId, style: V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle }),
        sections, template: V.bool(p.template, false), version: 1, createdAt: stamp, updatedAt: stamp
      };
      db.scripts.push(script);
    }
    ctx.save();
    return { script, overwritten: Boolean(existing), total: db.scripts.length };
  }
};

/* ---------------- 02 排品与选品 ---------------- */
function stockStatus(stock) {
  if (stock <= 0) return '缺货';
  if (stock <= 300) return '紧张';
  return '充足';
}

function productView(p) {
  return { ...snapshotProduct(p), stockStatus: stockStatus(p.stock), marginRate: round(((p.price - p.cost) / p.price) * 100, 1) };
}

const product02 = {
  list_products(ctx) {
    const products = ctx.db.products.map(productView);
    return { products, total: products.length };
  },

  query_product_stock(ctx, p) {
    const keyword = V.str(p.keyword, 'keyword', { max: 40 }).toLowerCase();
    const type = V.str(p.type, 'type', { max: 10 });
    const category = V.str(p.category, 'category', { max: 20 });
    let list = ctx.db.products.map(productView);
    if (keyword) list = list.filter((x) => x.name.toLowerCase().includes(keyword) || x.sku.toLowerCase().includes(keyword));
    if (type) list = list.filter((x) => x.type === type);
    if (category) list = list.filter((x) => x.category === category);
    return {
      products: list,
      summary: {
        total: list.length,
        lowStock: list.filter((x) => x.stock <= 300).length,
        outOfStock: list.filter((x) => x.stock <= 0).length,
        totalStockQty: sum(list, (x) => x.stock),
        totalStockCost: sum(list, (x) => x.stock * x.cost)
      }
    };
  },

  get_schedule(ctx, p) {
    const db = ctx.db;
    const sessionId = V.str(p.sessionId, 'sessionId', { required: true, max: 40 });
    const sch = db.schedules.find((s) => s.sessionId === sessionId);
    if (!sch) return { schedule: null };
    return {
      schedule: {
        ...sch,
        items: [...sch.items].sort((a, b) => a.order - b.order).map((it) => {
          const prod = db.products.find((x) => x.id === it.productId);
          return {
            ...it, name: prod ? prod.name : '已下架商品', stock: prod ? prod.stock : 0,
            marginRate: prod ? round(((it.price - prod.cost) / it.price) * 100, 1) : 0
          };
        })
      }
    };
  },

  generate_product_schedule(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const targetGmv = V.num(p.targetGmv, 'targetGmv', { min: 1000, max: 100000000, fallback: session.gmvTarget || 100000 });
    let candidates;
    if (Array.isArray(p.productIds) && p.productIds.length) {
      candidates = p.productIds.map((id) => db.products.find((x) => x.id === id)).filter(Boolean);
      if (!candidates.length) throw new ApiError('PRODUCT_NOT_FOUND', '未找到所选商品', 404);
    } else {
      const category = V.str(p.category, 'category', { max: 20 }) || session.category;
      candidates = db.products.filter((x) => category ? x.category === category : true);
      if (!candidates.length) candidates = db.products.slice(0, 5);
    }
    const typeOrder = { 福利: 0, 引流: 1, 利润: 2 };
    const sorted = [...candidates].sort((a, b) => (typeOrder[a.type] - typeOrder[b.type]) || a.price - b.price).slice(0, 6);
    const weight = { 福利: 0.14, 引流: 0.24, 利润: 0.62 };
    const profitCount = Math.max(1, sorted.filter((x) => x.type === '利润').length);
    const items = sorted.map((prod, i) => {
      const w = prod.type === '利润' ? weight.利润 / profitCount : weight[prod.type] || 0.2;
      const gmv = Math.max(100, Math.round((targetGmv * w) / 100) * 100);
      const units = Math.ceil(gmv / prod.price);
      return {
        productId: prod.id, name: prod.name, sku: prod.sku, category: prod.category,
        type: prod.type, price: prod.price, cost: prod.cost, stock: prod.stock,
        targetGmv: gmv, units, stockOk: units <= prod.stock,
        marginRate: round(((prod.price - prod.cost) / prod.price) * 100, 1),
        order: i + 1,
        note: prod.type === '福利' ? '开场福利引流款' : prod.type === '引流' ? '承接流量爆款' : '主推利润款'
      };
    });
    const estimatedGmv = sum(items, (x) => x.targetGmv);
    const warnings = [];
    for (const it of items) {
      if (!it.stockOk) warnings.push(`「${it.name}」需备货 ${it.units} 件，当前库存 ${it.stock} 件，存在缺口 ${it.units - it.stock} 件`);
      if (it.units > 10000) warnings.push(`「${it.name}」目标销量 ${it.units} 件偏高，建议调整目标 GMV 或更换高客单商品`);
    }
    if (warnings.length === 0) warnings.push('库存与目标匹配良好，未发现风险');
    return {
      draft: {
        sessionId: session.id, sessionTitle: session.title, targetGmv,
        items, totalUnits: sum(items, (x) => x.units), estimatedGmv,
        avgMargin: round(sum(items, (x) => x.marginRate) / items.length, 1),
        warnings
      }
    };
  },

  save_schedule(ctx, p) {
    const db = ctx.db;
    const sessionId = V.str(p.sessionId, 'sessionId', { required: true, max: 40 });
    const session = db.sessions.find((s) => s.id === sessionId);
    if (!session) throw new ApiError('SESSION_NOT_FOUND', '直播场次不存在', 404);
    const targetGmv = V.num(p.targetGmv, 'targetGmv', { required: true, min: 1000, max: 100000000 });
    const rawItems = V.arr(p.items, 'items', { required: true, max: 30 });
    if (!rawItems.length) throw new ApiError('VALIDATION_ERROR', '排品表至少需要一个商品', 400);
    const seen = new Set();
    const items = rawItems.map((it, i) => {
      if (!it || typeof it !== 'object') throw new ApiError('VALIDATION_ERROR', `第 ${i + 1} 行商品数据格式不正确`, 400);
      const prod = db.products.find((x) => x.id === it.productId);
      if (!prod) throw new ApiError('PRODUCT_NOT_FOUND', `第 ${i + 1} 行商品不存在`, 404);
      if (seen.has(prod.id)) throw new ApiError('VALIDATION_ERROR', `商品「${prod.name}」重复出现在排品表中`, 400);
      seen.add(prod.id);
      return {
        productId: prod.id, name: prod.name, sku: prod.sku,
        type: V.oneOf(it.type, 'items[].type', PRODUCT_TYPES, { fallback: prod.type }),
        price: V.num(it.price, 'items[].price', { required: true, min: 0.01, max: 10000000 }),
        targetGmv: V.num(it.targetGmv, 'items[].targetGmv', { min: 0, max: 100000000, fallback: 0 }),
        order: i + 1,
        note: V.str(it.note, 'items[].note', { max: 60, fallback: '' }),
        stock: prod.stock
      };
    });
    const id = V.str(p.id, 'id', { max: 40 });
    let existing = id ? db.schedules.find((s) => s.id === id) : db.schedules.find((s) => s.sessionId === sessionId);
    if (id && !existing) throw new ApiError('SCHEDULE_NOT_FOUND', '排品方案不存在', 404);
    const stamp = now();
    let schedule;
    if (existing) {
      existing.sessionId = sessionId;
      existing.targetGmv = targetGmv;
      existing.items = items;
      existing.version = (existing.version || 1) + 1;
      existing.updatedAt = stamp;
      schedule = existing;
    } else {
      schedule = { id: uid('sch'), sessionId, targetGmv, items, version: 1, updatedAt: stamp, createdAt: stamp };
      db.schedules.push(schedule);
    }
    ctx.save();
    return { schedule, overwritten: Boolean(existing), summary: `已保存「${session.title}」排品方案（v${schedule.version}），共 ${items.length} 款商品，目标 GMV ¥${targetGmv.toLocaleString()}。` };
  },

  create_product(ctx, p) {
    const db = ctx.db;
    const name = V.str(p.name, 'name', { required: true, max: 60 });
    if (db.products.some((x) => x.name === name)) throw new ApiError('VALIDATION_ERROR', '已存在同名商品', 400);
    const price = V.num(p.price, 'price', { required: true, min: 0.01, max: 1000000 });
    const cost = V.num(p.cost, 'cost', { min: 0, max: 1000000, fallback: round(price * 0.35, 2) });
    if (cost > price) throw new ApiError('VALIDATION_ERROR', '成本不能高于售价', 400);
    const cleanArr = (v, max = 8) => V.arr(v, 'list', { max }).map((x) => V.str(x, 'list[]', { max: 40 })).filter(Boolean).slice(0, max);
    const product = {
      id: uid('p'), name,
      sku: V.str(p.sku, 'sku', { max: 40, fallback: 'SKU-' + Math.random().toString(36).slice(2, 8).toUpperCase() }),
      category: V.oneOf(p.category, 'category', CATEGORIES, { required: true }),
      price, cost,
      stock: V.num(p.stock, 'stock', { min: 0, max: 10000000, int: true, fallback: 500 }),
      type: V.oneOf(p.type, 'type', PRODUCT_TYPES, { fallback: '利润' }),
      spec: V.str(p.spec, 'spec', { max: 40, fallback: '标准装' }),
      sellingPoints: cleanArr(p.sellingPoints), painPoints: cleanArr(p.painPoints), scenes: cleanArr(p.scenes)
    };
    db.products.push(product);
    ctx.save();
    return { product: productView(product), total: db.products.length };
  },

  update_product(ctx, p) {
    const db = ctx.db;
    const prod = db.products.find((x) => x.id === V.str(p.id, 'id', { required: true, max: 40 }));
    if (!prod) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    const before = { price: prod.price, stock: prod.stock, type: prod.type };
    const changed = [];
    if (p.price !== undefined) {
      const price = V.num(p.price, 'price', { required: true, min: 0.01, max: 1000000 });
      if (price !== prod.price) { prod.price = price; changed.push(`价格 ${before.price} → ${price}`); }
    }
    if (p.stock !== undefined) {
      const stock = V.num(p.stock, 'stock', { required: true, min: 0, max: 10000000, int: true });
      if (stock !== prod.stock) { prod.stock = stock; changed.push(`库存 ${before.stock} → ${stock}`); }
    }
    if (p.type !== undefined) {
      const type = V.oneOf(p.type, 'type', PRODUCT_TYPES, { required: true });
      if (type !== prod.type) { prod.type = type; changed.push(`类型 ${before.type} → ${type}`); }
    }
    if (p.name !== undefined) {
      const name = V.str(p.name, 'name', { required: true, max: 60 });
      if (name !== prod.name) { prod.name = name; changed.push('更新商品名称'); }
    }
    if (p.spec !== undefined) prod.spec = V.str(p.spec, 'spec', { max: 40 });
    if (p.cost !== undefined) {
      const cost = V.num(p.cost, 'cost', { min: 0, max: 1000000, required: true });
      if (cost > prod.price) throw new ApiError('VALIDATION_ERROR', '成本不能高于售价', 400);
      prod.cost = cost;
    }
    if (!changed.length && p.spec === undefined) changed.push('无字段变化');
    ctx.save();
    return { product: productView(prod), changed };
  }
};

/* ---------------- 03 话术生成 ---------------- */
function saveTalkItems(ctx, entries, source, categoryOverride) {
  const db = ctx.db;
  const saved = []; const skipped = [];
  for (const e of entries) {
    const content = V.str(e.content, 'content', { required: true, max: 1200 });
    const dup = db.talkLibrary.find((t) => t.content === content);
    if (dup) { skipped.push({ id: dup.id, content, reason: '话术库中已存在相同内容' }); continue; }
    const segment = V.oneOf(e.segment, 'segment', SEGMENTS, { fallback: '讲解' });
    const style = V.oneOf(e.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const product = e.productId ? db.products.find((p) => p.id === e.productId) : null;
    const stamp = now();
    const item = {
      id: uid('tl'), category: categoryOverride || V.oneOf(e.category, 'category', SEGMENTS, { fallback: segment }),
      segment, style, productId: product ? product.id : '', productName: product ? product.name : V.str(e.productName, 'productName', { max: 80 }),
      content, tags: Array.isArray(e.tags) ? e.tags.map((t) => V.str(t, 'tags[]', { max: 12 })).filter(Boolean).slice(0, 6) : [segment, style],
      favorite: false, source, usage: 0, createdAt: stamp, updatedAt: stamp
    };
    db.talkLibrary.unshift(item);
    saved.push(item);
  }
  if (saved.length) ctx.save();
  return { saved, skipped, total: db.talkLibrary.length };
}

const talk03 = {
  generate_talk_track(ctx, p) {
    const db = ctx.db;
    const segment = V.oneOf(p.segment, 'segment', SEGMENTS, { required: true });
    const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    const count = V.num(p.count, 'count', { min: 1, max: 6, int: true, fallback: 3 });
    let product = null;
    if (p.productId) {
      product = db.products.find((x) => x.id === p.productId);
      if (!product) throw new ApiError('PRODUCT_NOT_FOUND', '所选商品不存在', 404);
    }
    const prevProduct = p.prevProductId ? db.products.find((x) => x.id === p.prevProductId) : null;
    const nextProduct = p.nextProductId ? db.products.find((x) => x.id === p.nextProductId) : null;
    const faq = V.str(p.faq, 'faq', { max: 80 });
    const items = text.generateTalkTrack({
      product, segment, style, count, faq,
      prev: prevProduct ? text.shortName(prevProduct) : '',
      next: nextProduct ? text.shortName(nextProduct) : '',
      category: V.str(p.category, 'category', { max: 20 })
    });
    let totalHits = 0; const hitWords = new Set();
    for (const it of items) {
      const c = guard.checkBannedWords(it.content, ctx.prefs.tabooWords);
      it.banned = c.hits.map((h) => h.word);
      totalHits += c.hitCount; c.hits.forEach((h) => hitWords.add(h.word));
    }
    return {
      items, segment, style, product: product ? snapshotProduct(product) : null,
      guard: { totalHits, words: [...hitWords], riskLevel: totalHits ? '需注意' : '安全' },
      summary: `已按「${segment}」环节生成 ${items.length} 条「${style}」风格话术${product ? '（' + text.shortName(product) + '）' : ''}。`
    };
  },

  save_talk_track_to_library(ctx, p) {
    const entries = Array.isArray(p.items) && p.items.length ? p.items.slice(0, 20) : [{
      content: p.content, segment: p.segment, style: p.style, productId: p.productId, productName: p.productName, tags: p.tags
    }];
    const res = saveTalkItems(ctx, entries, p.source === 'agent' ? '智能体生成' : V.str(p.source, 'source', { max: 20, fallback: '手动创建' }));
    return { ...res, summary: `已入库 ${res.saved.length} 条话术${res.skipped.length ? '，跳过重复 ' + res.skipped.length + ' 条' : ''}。` };
  }
};

/* ---------------- 04 卖点提炼 ---------------- */
const sp04 = {
  generate_selling_points(ctx, p) {
    const db = ctx.db;
    let product = null;
    if (p.productId) {
      product = db.products.find((x) => x.id === p.productId);
      if (!product) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    } else if (!p.name) {
      throw new ApiError('VALIDATION_ERROR', '请选择商品或填写商品名称', 400);
    }
    const input = {
      name: V.str(p.name, 'name', { max: 60 }),
      category: V.oneOf(p.category, 'category', CATEGORIES, { fallback: product ? product.category : '美妆护肤' }),
      info: V.str(p.info, 'info', { max: 800 }),
      points: V.str(p.points, 'points', { max: 400 })
    };
    const result = text.generateSellingPoints(input, product, ctx.prefs);
    return { result, product: product ? snapshotProduct(product) : null };
  },

  save_selling_points(ctx, p) {
    const db = ctx.db;
    const prod = db.products.find((x) => x.id === V.str(p.productId, 'productId', { required: true, max: 40 }));
    if (!prod) throw new ApiError('PRODUCT_NOT_FOUND', '商品不存在', 404);
    const toArr = (v, max = 10) => V.arr(v, 'list', { max }).map((x) => {
      if (x && typeof x === 'object') return V.str(x.feature || x.name, 'list[]', { max: 40 });
      return V.str(x, 'list[]', { max: 60 });
    }).filter(Boolean).slice(0, max);
    if (p.points !== undefined) prod.sellingPoints = toArr(p.points, 8);
    if (p.painPoints !== undefined) prod.painPoints = toArr(p.painPoints, 6);
    if (p.scenes !== undefined) prod.scenes = toArr(p.scenes, 6);
    ctx.save();
    return { product: snapshotProduct(prod), summary: `已保存「${prod.name}」的 ${prod.sellingPoints.length} 个卖点。` };
  }
};

/* ---------------- 05 预热文案 ---------------- */
const promo05 = {
  generate_promo_copy(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const platform = V.oneOf(p.platform, 'platform', PLATFORMS, { fallback: '抖音' });
    const type = V.str(p.type, 'type', { max: 20, fallback: '预告文案' });
    const style = V.oneOf(p.style, 'style', STYLES, { fallback: ctx.prefs.talkStyle });
    let products;
    if (Array.isArray(p.productIds) && p.productIds.length) products = p.productIds.map((id) => db.products.find((x) => x.id === id)).filter(Boolean);
    else products = scheduleProducts(db, session);
    const result = text.generatePromoCopy({ session, products, style, platform, type, prefs: ctx.prefs });
    const stamp = now();
    for (const c of result.copies) {
      db.promoCopy.unshift({ ...c, sessionId: session.id, sessionTitle: session.title, createdAt: stamp });
    }
    if (db.promoCopy.length > 120) db.promoCopy.length = 120;
    ctx.save();
    return { result, sessionId: session.id, sessionTitle: session.title, sessionDate: session.date, sessionTime: session.startTime };
  },

  list_promo_copy(ctx, p) {
    const limit = V.num(p.limit, 'limit', { min: 1, max: 100, int: true, fallback: 20 });
    let list = ctx.db.promoCopy;
    if (p.sessionId) list = list.filter((x) => x.sessionId === p.sessionId);
    return { items: list.slice(0, limit), total: list.length };
  },

  push_message(ctx, p) {
    const db = ctx.db;
    const platform = V.oneOf(p.platform, 'platform', PLATFORMS, { required: true });
    const content = V.str(p.content, 'content', { required: true, max: 2000 });
    const target = V.str(p.target, 'target', { max: 60, fallback: '全部粉丝' });
    if (!db.pushes) db.pushes = [];
    const push = {
      id: uid('push'), platform, target, content,
      status: 'sent', mode: 'local-simulated', time: now(), source: ctx.actor === 'agent' ? 'agent' : 'manual'
    };
    db.pushes.unshift(push);
    if (db.pushes.length > 100) db.pushes.length = 100;
    ctx.save();
    return { push: { ...push, content: truncate(content, 120) }, summary: `预热内容已推送到「${platform}」渠道（${target}）。` };
  }
};

/* ---------------- 06 竞品分析 ---------------- */
const comp06 = {
  analyze_competitor_live(ctx, p) {
    const db = ctx.db;
    const account = V.str(p.account, 'account', { required: true, min: 2, max: 60 });
    const category = V.oneOf(p.category, 'category', CATEGORIES, { fallback: '美妆护肤' });
    const dims = V.arr(p.dimensions, 'dimensions', { max: 4 }).filter((d) => text.COMP_DIMENSIONS.some((x) => x.key === d));
    const note = V.str(p.note, 'note', { max: 300 });
    const report = text.generateCompetitorAnalysis({ account, dimensions: dims, category, note });
    db.competitorReports.unshift(report);
    if (db.competitorReports.length > 30) db.competitorReports.length = 30;
    ctx.save();
    return { report };
  },
  list_competitor_reports(ctx) {
    return { items: ctx.db.competitorReports.map((r) => ({ id: r.id, account: r.account, category: r.category, overallScore: r.overallScore, generatedAt: r.generatedAt, summary: r.summary })) };
  }
};

/* ---------------- 07 开播清单 ---------------- */
const check07 = {
  query_checklist(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const ck = ensureChecklist(db, session);
    return { ...checklistView(session, ck), sessions: db.sessions.map((s) => ({ id: s.id, title: s.title, date: s.date, status: s.status })) };
  },

  save_checklist(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const ck = ensureChecklist(db, session);
    if (p.targets && typeof p.targets === 'object') {
      ck.targets = {
        gmv: V.num(p.targets.gmv, 'targets.gmv', { min: 0, max: 100000000, fallback: ck.targets.gmv }),
        online: V.num(p.targets.online, 'targets.online', { min: 0, max: 100000000, int: true, fallback: ck.targets.online }),
        conversion: V.num(p.targets.conversion, 'targets.conversion', { min: 0, max: 100, fallback: ck.targets.conversion })
      };
    }
    if (Array.isArray(p.items)) {
      for (const u of p.items.slice(0, 100)) {
        const it = ck.items.find((x) => x.id === u.id);
        if (it) it.checked = Boolean(u.checked);
      }
    }
    if (Array.isArray(p.addItems)) {
      for (const raw of p.addItems.slice(0, 10)) {
        const label = V.str(raw.label, 'addItems[].label', { required: true, max: 60 });
        ck.items.push({ id: uid('ck'), group: V.str(raw.group, 'addItems[].group', { max: 12, fallback: '自定义' }), label, checked: false });
      }
    }
    ck.updatedAt = now();
    ctx.save();
    return { ...checklistView(session, ck), sessions: db.sessions.map((s) => ({ id: s.id, title: s.title, date: s.date, status: s.status })) };
  },

  set_live_reminder(ctx, p) {
    const db = ctx.db;
    const session = plannedSession(db, V.str(p.sessionId, 'sessionId', { max: 40 }));
    const ck = ensureChecklist(db, session);
    const enabled = V.bool(p.enabled, true);
    const time = V.timeHM(p.time, 'time', { required: enabled, fallback: ck.reminder.time || '19:30' });
    const channel = V.oneOf(p.channel, 'channel', ['站内通知', '桌面通知', '企业微信'], { fallback: ck.reminder.channel || '站内通知' });
    const textMsg = V.str(p.text, 'text', { max: 120, fallback: ck.reminder.text || `「${session.title}」将于 ${session.date} ${session.startTime} 开播，请提前检查设备与货品。` });
    ck.reminder = { enabled, time, channel, text: textMsg };
    ck.updatedAt = now();
    ctx.save();
    return {
      reminder: ck.reminder, sessionId: session.id, sessionTitle: session.title, sessionDate: session.date, sessionTime: session.startTime,
      summary: enabled ? `已为「${session.title}」设置 ${time} 的${channel}提醒（开播时间 ${session.date} ${session.startTime}）。` : '已关闭开播提醒。'
    };
  }
};

function register(reg) {
  reg('01', {
    list_scripts: { fn: script01.list_scripts, risk: '低' },
    generate_live_script: { fn: script01.generate_live_script, risk: '低' },
    generate_script_section: { fn: script01.generate_script_section, risk: '低' },
    generate_product_pitch: { fn: script01.generate_product_pitch, risk: '低' },
    save_script: { fn: script01.save_script, risk: '高', confirm: true, confirmTitle: '保存 / 覆盖直播脚本', confirmText: (p) => `将保存脚本《${p.title || ''}》${p.id ? '并覆盖现有版本（版本号 +1）' : '为新脚本'}。` }
  });
  reg('02', {
    list_products: { fn: product02.list_products, risk: '低' },
    get_schedule: { fn: product02.get_schedule, risk: '低' },
    query_product_stock: { fn: product02.query_product_stock, risk: '低' },
    generate_product_schedule: { fn: product02.generate_product_schedule, risk: '低' },
    save_schedule: { fn: product02.save_schedule, risk: '高', confirm: true, confirmTitle: '保存排品方案（修改顺序 / 价格）', confirmText: (p) => `将保存排品方案，共 ${Array.isArray(p.items) ? p.items.length : 0} 款商品，目标 GMV ¥${Number(p.targetGmv || 0).toLocaleString()}，可能覆盖现有排品顺序与价格设置。` },
    create_product: { fn: product02.create_product, risk: '中' },
    update_product: { fn: product02.update_product, risk: '中', confirm: true, confirmTitle: '修改商品信息', confirmText: (p) => `将修改商品的价格 / 库存 / 类型等数据：${p.id || ''}。` }
  });
  reg('03', {
    generate_talk_track: { fn: talk03.generate_talk_track, risk: '低' },
    save_talk_track_to_library: { fn: talk03.save_talk_track_to_library, risk: '低' }
  });
  reg('04', {
    generate_selling_points: { fn: sp04.generate_selling_points, risk: '低' },
    save_selling_points: { fn: sp04.save_selling_points, risk: '低' }
  });
  reg('05', {
    generate_promo_copy: { fn: promo05.generate_promo_copy, risk: '低' },
    list_promo_copy: { fn: promo05.list_promo_copy, risk: '低' },
    push_message: { fn: promo05.push_message, risk: '高', confirm: true, confirmTitle: '发送消息到外部渠道', confirmText: (p) => `将向「${p.platform || ''}」渠道（${p.target || '全部粉丝'}）发送一条预热消息，发送后不可撤回。` }
  });
  reg('06', {
    analyze_competitor_live: { fn: comp06.analyze_competitor_live, risk: '低' },
    list_competitor_reports: { fn: comp06.list_competitor_reports, risk: '低' }
  });
  reg('07', {
    query_checklist: { fn: check07.query_checklist, risk: '低' },
    save_checklist: { fn: check07.save_checklist, risk: '低' },
    set_live_reminder: { fn: check07.set_live_reminder, risk: '高', confirm: true, confirmTitle: '设置开播提醒', confirmText: (p) => `将为直播场次设置 ${p.time || ''} 的${p.channel || '站内'}开播提醒。` }
  });
}

module.exports = { register, plannedSession, endedSession, scheduleProducts, snapshotProduct, ensureChecklist, checklistView, saveTalkItems, stockStatus, productView };
