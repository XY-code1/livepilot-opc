'use strict';
const { ApiError, uid, now, cleanText } = require('../core/util');
const V = require('../core/validate');
const text = require('../engine/text');
const security = require('../core/security');

const { STYLES } = text;

function addTimeline(ctx, type, textMsg) {
  const item = { id: uid('m'), time: now(), type, text: textMsg };
  ctx.db.memoryTimeline.unshift(item);
  if (ctx.db.memoryTimeline.length > 200) ctx.db.memoryTimeline.length = 200;
  return item;
}

const memory21 = {
  query_memory_timeline(ctx) {
    const db = ctx.db;
    const timeline = [...db.memoryTimeline].sort((a, b) => b.time.localeCompare(a.time));
    return {
      preferences: db.preferences,
      timeline,
      stats: {
        timelineCount: timeline.length,
        talkStyle: db.preferences.talkStyle,
        tabooCount: (db.preferences.tabooWords || []).length,
        liveSlot: db.preferences.liveSlot,
        memoryEnabled: db.preferences.memoryEnabled
      }
    };
  },

  update_preference(ctx, p) {
    const db = ctx.db;
    const prefs = db.preferences;
    const logs = [];
    if (p.talkStyle !== undefined) {
      const style = V.oneOf(p.talkStyle, 'talkStyle', STYLES, { required: true });
      if (prefs.talkStyle !== style) { prefs.talkStyle = style; logs.push(addTimeline(ctx, '偏好', `将默认话术风格设为「${style}」`)); }
    }
    if (p.tabooWords !== undefined) {
      const words = V.arr(p.tabooWords, 'tabooWords', { max: 50 }).map((w) => V.str(w, 'tabooWords[]', { max: 10 })).filter(Boolean);
      prefs.tabooWords = [...new Set(words)];
      logs.push(addTimeline(ctx, '偏好', `更新禁忌词列表（共 ${prefs.tabooWords.length} 个）`));
    }
    if (p.addTaboo !== undefined) {
      const adds = (Array.isArray(p.addTaboo) ? p.addTaboo : [p.addTaboo]).map((w) => V.str(w, 'addTaboo', { max: 10 })).filter(Boolean);
      prefs.tabooWords = prefs.tabooWords || [];
      for (const w of adds) {
        if (!prefs.tabooWords.includes(w)) { prefs.tabooWords.push(w); logs.push(addTimeline(ctx, '偏好', `添加禁忌词「${w}」`)); }
      }
      prefs.tabooWords = prefs.tabooWords.slice(0, 50);
    }
    if (p.removeTaboo !== undefined) {
      const rm = (Array.isArray(p.removeTaboo) ? p.removeTaboo : [p.removeTaboo]).map((w) => String(w));
      const before = (prefs.tabooWords || []).length;
      prefs.tabooWords = (prefs.tabooWords || []).filter((w) => !rm.includes(w));
      if (prefs.tabooWords.length !== before) logs.push(addTimeline(ctx, '偏好', `移除禁忌词「${rm.join('、')}」`));
    }
    if (p.liveSlot !== undefined) {
      const slot = p.liveSlot || {};
      const start = V.timeHM(slot.start, 'liveSlot.start', { required: true });
      const end = V.timeHM(slot.end, 'liveSlot.end', { required: true });
      prefs.liveSlot = { start, end };
      logs.push(addTimeline(ctx, '偏好', `记住直播时段：每天 ${start}–${end}`));
    }
    const flagMap = { reminderEnabled: '开播提醒', memoryEnabled: '记忆功能', autoBannedCheck: '违禁词自查', autoSaveAsset: '优秀话术自动入库' };
    for (const [k, label] of Object.entries(flagMap)) {
      if (p[k] !== undefined) {
        const v = Boolean(p[k]);
        if (prefs[k] !== v) { prefs[k] = v; logs.push(addTimeline(ctx, '开关', `${v ? '开启' : '关闭'}「${label}」`)); }
      }
    }
    if (p.logText !== undefined) {
      const t = V.str(p.logText, 'logText', { max: 120 });
      if (t) logs.push(addTimeline(ctx, V.str(p.logType, 'logType', { max: 6, fallback: '决策' }), t));
    }
    ctx.save();
    return {
      preferences: prefs, timeline: logs, timelineCount: db.memoryTimeline.length,
      summary: logs.length ? `已记住你的偏好：${logs.map((l) => l.text).join('；')}。` : '偏好没有变化。'
    };
  }
};

/* ---------------- 22 账号与数据接入 ---------------- */
const DEFAULT_SCOPES = {
  douyin: ['直播数据', '商品库存', '订单数据'],
  wechat_channels: ['直播数据', '弹幕流'],
  xiaohongshu: ['直播数据', '笔记数据'],
  kuaishou: ['直播数据', '商品库存']
};

function sanitizeConnector(c) {
  return {
    id: c.id, platform: c.platform, code: c.code, name: c.name, status: c.status, account: c.account,
    scopes: c.scopes || [], connectedAt: c.connectedAt || null, tokenHint: c.tokenHint || '',
    hasCredential: Boolean(c.tokenEnc), credentialStorage: c.tokenEnc ? 'AES-256-GCM 加密存储' : '未存储'
  };
}

const account22 = {
  query_connection_status(ctx) {
    const db = ctx.db;
    const connectors = db.connectors.map(sanitizeConnector);
    return {
      connectors, dataSources: db.dataSources,
      summary: {
        connected: connectors.filter((c) => c.status === 'connected').length,
        total: connectors.length,
        dataSourcesEnabled: db.dataSources.filter((d) => d.enabled).length,
        dataSourcesTotal: db.dataSources.length
      }
    };
  },

  connect_account(ctx, p) {
    const db = ctx.db;
    const code = V.oneOf(p.platformCode, 'platformCode', db.connectors.map((c) => c.code), { required: true });
    const conn = db.connectors.find((c) => c.code === code);
    const account = V.str(p.account, 'account', { required: true, min: 2, max: 40 });
    const rawToken = V.str(p.token, 'token', { max: 200 }) || `demo_${code}_${Math.random().toString(36).slice(2, 10)}`;
    const scopes = Array.isArray(p.scopes) && p.scopes.length
      ? p.scopes.map((s) => V.str(s, 'scopes[]', { max: 16 })).filter(Boolean).slice(0, 8)
      : (conn.scopes && conn.scopes.length ? conn.scopes : DEFAULT_SCOPES[code] || ['直播数据']);
    const wasConnected = conn.status === 'connected';
    conn.status = 'connected';
    conn.account = account;
    conn.scopes = scopes;
    conn.connectedAt = now();
    conn.tokenEnc = security.encryptSecret(rawToken); // 授权信息加密存储，明文不落盘
    conn.tokenHint = rawToken.slice(-4);
    ctx.save();
    return {
      connector: sanitizeConnector(conn),
      summary: `${wasConnected ? '已更新' : '已绑定'}「${conn.platform}」账号 ${account}，授权凭证已使用 AES-256-GCM 加密存储。`
    };
  },

  disconnect_account(ctx, p) {
    const db = ctx.db;
    const code = V.oneOf(p.platformCode, 'platformCode', db.connectors.map((c) => c.code), { required: true });
    const conn = db.connectors.find((c) => c.code === code);
    if (conn.status !== 'connected') throw new ApiError('NOT_CONNECTED', `「${conn.platform}」当前未绑定`, 400);
    const account = conn.account;
    conn.status = 'disconnected';
    conn.account = '';
    conn.scopes = [];
    conn.connectedAt = null;
    conn.tokenEnc = null;
    conn.tokenHint = '';
    ctx.save();
    return { connector: sanitizeConnector(conn), summary: `已解除「${conn.platform}」（${account}）的绑定，并销毁本地授权凭证。` };
  },

  update_data_source(ctx, p) {
    const db = ctx.db;
    const ds = db.dataSources.find((d) => d.id === V.str(p.id, 'id', { required: true, max: 40 }));
    if (!ds) throw new ApiError('DATASOURCE_NOT_FOUND', '数据源不存在', 404);
    ds.enabled = Boolean(p.enabled);
    ds.status = ds.enabled ? 'ok' : 'idle';
    if (ds.enabled) ds.lastSync = now();
    ctx.save();
    return { dataSource: ds, summary: `已${ds.enabled ? '开启' : '关闭'}数据源「${ds.name}」。` };
  }
};

function register(reg) {
  reg('21', {
    query_memory_timeline: { fn: memory21.query_memory_timeline, risk: '低' },
    update_preference: { fn: memory21.update_preference, risk: '低' }
  });
  reg('22', {
    query_connection_status: { fn: account22.query_connection_status, risk: '低' },
    connect_account: { fn: account22.connect_account, risk: '高', confirm: true, confirmTitle: '绑定 / 修改账号数据接入', confirmText: (p) => `将绑定「${p.platformCode || ''}」账号「${p.account || ''}」并授权数据访问，授权凭证将加密存储在本机。` },
    disconnect_account: { fn: account22.disconnect_account, risk: '高', confirm: true, confirmTitle: '解除账号绑定', confirmText: (p) => `将解除「${p.platformCode || ''}」的账号绑定并销毁本地授权凭证，相关数据接入会立即停止。` },
    update_data_source: { fn: account22.update_data_source, risk: '中', confirm: true, confirmTitle: '修改数据源接入', confirmText: (p) => `将${p.enabled ? '开启' : '关闭'}数据源 ${p.id || ''}，变更数据接入配置。` }
  });
}

module.exports = { register };
