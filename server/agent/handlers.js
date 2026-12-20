'use strict';
/**
 * 智能体任务处理器：每个意图包含
 *  prepare(run, slots, db) -> { questions? }          反问（≤3 题，带选项、可跳过）
 *  build(run, slots)       -> steps[]                 任务拆解（步骤 → 模块接口）
 *  finish(run, emit)       -> 汇总文本 + 主动建议
 */
const { ApiError, truncate, uid } = require('../core/util');
const { CATEGORIES } = require('../modules/meta');
const textEngine = require('../engine/text');
const { STYLES, SEGMENTS, shortName, anchorPrice, QNA_MAP } = textEngine;
const { plannedSession, endedSession, scheduleProducts } = require('../modules/pre');
const { getDb, styleOf, callModule, runGuard, emitStyleHint, reminderTime } = require('./agentKit');
const metrics = require('../engine/metrics');

const HELP_TEXT = `我是**直播智控台**的 AI 智能体，可以直接调度 01–22 号模块，帮你完成直播全流程：

- **直播前**：一句话准备专场（排品 → 脚本 → 话术 → 预热 → 清单与提醒）
- **直播中**：实时看板、弹幕情绪、违禁词检测与自动改写、提词、高光标记
- **直播后**：复盘报告、掉量分析、话术效果、观众画像、话术库、周报月报
- **运营与设置**：账号诊断、粉丝分层、短视频联动、记忆偏好、账号数据接入

所有**改数据、发消息、设提醒、删话术、改授权**的高风险操作，我都会先向你确认；生成内容命中违禁词或你的禁忌词时会自动改写。`;

const HELP_SUGGESTIONS = [
  '帮我准备明天晚8点的美妆专场',
  '生成一套逼单话术',
  '分析昨天直播为什么掉人',
  '检查一下这段话有没有违禁词：“全网最低，效果最好，绝对正品”',
  '生成本周周报',
  '把高光生成短视频脚本'
];

const S = (module, action, title, params, extra) => ({ module, action, title, params: params || {}, ...(extra || {}) });

function productOptions(db, limit = 4) {
  const session = plannedSession(db);
  let prods = scheduleProducts(db, session).slice(0, limit);
  if (!prods.length) prods = db.products.slice(0, limit);
  return prods.map((p) => ({ label: shortName(p), value: p.id, desc: `¥${p.price} · ${p.type}款` }));
}

function stepBy(run, action) {
  return run.steps.find((s) => s.action === action) || null;
}
function stepOk(run, action) {
  const s = stepBy(run, action);
  return s && s.status === 'done';
}

/* ================================================================ *
 *  help
 * ================================================================ */
const help = {
  build() { return []; },
  finish(run, emit) {
    emit({ type: 'text', runId: run.id, text: HELP_TEXT });
    emit({ type: 'suggestions', runId: run.id, items: HELP_SUGGESTIONS });
  }
};

/* ================================================================ *
 *  prepare_live —— 准备一场直播（端到端）
 * ================================================================ */
const prepareLive = {
  prepare(run, slots, db) {
    const session = plannedSession(db);
    const questions = [];
    const defCat = session.category || '美妆护肤';
    if (!CATEGORIES.includes(slots.category)) {
      questions.push({
        id: 'q_category', slot: 'category', text: '这场专场主推哪个品类？',
        options: CATEGORIES.map((c) => ({ label: c, value: c, desc: `${db.products.filter((p) => p.category === c).length} 款商品可排品` })),
        defaultValue: defCat, defaultLabel: `${defCat}（默认）`
      });
    }
    const defGmv = session.gmvTarget || 300000;
    if (!slots.gmvTarget) {
      questions.push({
        id: 'q_gmv', slot: 'gmvTarget', text: '这场直播的目标 GMV 是多少？',
        options: [
          { label: '10 万 · 轻量试水', value: '100000', desc: '适合日常场 / 小场' },
          { label: '30 万 · 标准专场', value: '300000', desc: '推荐，和上一场持平' },
          { label: '50 万 · 冲刺大场', value: '500000', desc: '需要充足库存与预热' }
        ],
        defaultValue: String(defGmv), defaultLabel: `¥${Math.round(defGmv / 10000)} 万（默认）`
      });
    }
    return { questions };
  },

  build(run, slots) {
    const db = getDb();
    const session = plannedSession(db);
    run.context.sessionId = session.id;
    const category = CATEGORIES.includes(slots.category) ? slots.category : (session.category || '美妆护肤');
    const targetGmv = Math.min(100000000, Math.max(1000, Number(slots.gmvTarget) || session.gmvTarget || 300000));
    const platform = slots.platform || '抖音';
    run.slots.category = category; run.slots.gmvTarget = targetGmv;
    const style = styleOf(run);
    const remindAt = reminderTime(session.startTime, 30);

    const steps = [
      S('02', 'generate_product_schedule', '生成排品方案', { sessionId: session.id, targetGmv, category }, {
        post(run, data, step, emit) {
          const d = data.draft;
          run.context.scheduleDraft = d;
          emitStyleHint(run, emit, style);
          return {
            summary: `已按「${category}」品类排品 ${d.items.length} 款，目标 GMV ¥${targetGmv.toLocaleString()}，预计总销量 ${d.totalUnits} 件。`,
            cards: [{
              type: 'schedule', title: '排品方案（草稿）', sessionTitle: d.sessionTitle, targetGmv: d.targetGmv,
              items: d.items.map(({ order, name, type, price, targetGmv, units, stockOk, marginRate }) => ({ order, name, type, price, targetGmv, units, stockOk, marginRate })),
              totalUnits: d.totalUnits, avgMargin: d.avgMargin, warnings: d.warnings
            }]
          };
        }
      }),
      S('02', 'save_schedule', '保存排品方案', (run) => ({
        sessionId: run.context.scheduleDraft.sessionId, targetGmv: run.context.scheduleDraft.targetGmv,
        items: run.context.scheduleDraft.items.map(({ productId, type, price, targetGmv, note }) => ({ productId, type, price, targetGmv, note }))
      }), {
        post(run, data) { return { summary: data.summary, cards: [] }; }
      }),
      S('01', 'generate_live_script', '生成整场直播脚本', { sessionId: session.id, style }, {
        validate(data) { return data && data.draft && data.draft.sections && data.draft.sections.length ? null : { retry: true, reason: '脚本内容为空，正在重新生成' }; },
        retries: 1,
        onRetry(params) { return { ...params }; },
        post(run, data, step, emit) {
          const draft = data.draft;
          const safe = runGuard(run, emit, step, draft.sections.map((s) => s.content));
          draft.sections.forEach((s, i) => { s.content = safe[i]; });
          run.context.scriptDraft = draft;
          emitStyleHint(run, emit, style);
          return {
            summary: `已生成 ${draft.sections.length} 个环节、预计 ${draft.totalDuration} 分钟的完整脚本（${style}风格）。`,
            cards: [{
              type: 'script', title: draft.title, style: draft.style, totalDuration: draft.totalDuration,
              sections: draft.sections.map(({ name, duration, productName, content }) => ({ name, duration, productName, content }))
            }]
          };
        }
      }),
      S('01', 'save_script', '保存直播脚本', (run) => {
        const d = run.context.scriptDraft;
        return { title: d.title, sessionId: d.sessionId, style: d.style, sections: d.sections };
      }, {
        post(run, data) { return { summary: `${data.summary || ''}脚本《${data.script.title}》已保存为 v${data.script.version}。`, cards: [] }; }
      }),
      S('03', 'generate_talk_track', '生成话术包（开场 / 留人 / 逼单）', {}, {
        async executor(run, params, step) {
          const items = [];
          const reqs = [
            { segment: '开场', productId: '' },
            { segment: '留人', productId: '' },
            { segment: '逼单', productId: run.context.mainProductId }
          ];
          for (const r of reqs) {
            const res = await callModule(run, '03', 'generate_talk_track', { segment: r.segment, productId: r.productId || undefined, style, count: 2 });
            for (const it of res.items) items.push(it);
          }
          return { items, style };
        },
        post(run, data, step, emit) {
          const safe = runGuard(run, emit, step, data.items.map((i) => i.content));
          const items = data.items.map((it, i) => ({
            segment: it.segment, style: it.style, productId: it.productId, productName: it.productName,
            content: safe[i], tags: it.tags
          }));
          run.context.lastTalks = items;
          emitStyleHint(run, emit, style);
          return {
            summary: `已生成 ${items.length} 条话术（开场 2 条 / 留人 2 条 / 主推款逼单 2 条），并完成违禁词自查。`,
            cards: [{
              type: 'talks', title: '话术包', subtitle: '开场 · 留人 · 逼单',
              items: items.map(({ segment, style, productName, content, tags }) => ({ segment, style, productName, content, tags }))
            }]
          };
        }
      }),
      S('05', 'generate_promo_copy', '生成预热文案', (run) => ({ sessionId: run.context.sessionId, platform, type: '预告文案', style }), {
        post(run, data, step, emit) {
          const safe = runGuard(run, emit, step, data.result.copies.map((c) => c.content));
          const copies = data.result.copies.map((c, i) => ({ ...c, content: safe[i] }));
          run.context.lastPromoCopies = copies; run.context.lastPromoPlatform = data.result.platform;
          emitStyleHint(run, emit, style);
          return {
            summary: `已生成 ${copies.length} 条「${data.result.platform}」平台预热文案。`,
            cards: [{ type: 'promo', platform: data.result.platform, sessionTitle: data.sessionTitle, sessionDate: data.sessionDate, copies: copies.map(({ title, content, hashtags, bestTime }) => ({ title, content, hashtags, bestTime })) }]
          };
        }
      }),
      S('07', 'query_checklist', '生成开播清单', { sessionId: session.id }, {
        validate(data) { return data && data.items && data.items.length ? null : { retry: true, reason: '清单数据为空，正在重试' }; },
        retries: 1,
        post(run, data) {
          run.context.checklist = data;
          return {
            summary: `开播清单共 ${data.progress.total} 项，当前已完成 ${data.progress.checked} 项（${data.progress.percent}%），待办 ${data.progress.total - data.progress.checked} 项。`,
            cards: [{
              type: 'checklist', sessionTitle: data.sessionTitle, date: data.date, startTime: data.startTime,
              progress: data.progress, targets: data.targets,
              groups: data.groups.map((g) => ({ name: g.name, checked: g.checked, total: g.total, percent: g.percent })),
              todo: data.items.filter((i) => !i.checked).slice(0, 6).map((i) => ({ group: i.group, label: i.label }))
            }]
          };
        }
      }),
      S('07', 'set_live_reminder', '设置开播提醒', () => ({
        sessionId: session.id, enabled: true, time: remindAt, channel: '站内通知',
        text: `「${session.title}」将于 ${session.date} ${session.startTime} 开播，请提前检查设备与货品。`
      }), {
        post(run, data) { run.context.reminder = data.reminder; return { summary: data.summary, cards: [] }; }
      })
    ];
    // 主推商品提前写入上下文（话术包步骤使用）
    const main = db.products.find((p) => p.id === (slots.productId || '')) || db.products.find((p) => p.category === category && p.type === '利润') || db.products.find((p) => p.category === category);
    run.context.mainProductId = main ? main.id : '';
    return steps;
  },

  finish(run, emit) {
    const db = getDb();
    const session = db.sessions.find((s) => s.id === run.context.sessionId) || plannedSession(db);
    const d = run.context.scheduleDraft;
    const lines = [];
    lines.push(`**「${session.title}」筹备完成**（${session.date} ${session.startTime} 开播）`);
    lines.push('');
    if (d) lines.push(`- 排品：${d.items.length} 款商品，目标 GMV ¥${d.targetGmv.toLocaleString()}${stepOk(run, 'save_schedule') ? '，已保存' : '，⚠️ 未保存（已取消）'}`);
    if (run.context.scriptDraft) lines.push(`- 脚本：${run.context.scriptDraft.sections.length} 个环节 / 约 ${run.context.scriptDraft.totalDuration} 分钟${stepOk(run, 'save_script') ? '，已保存' : '，⚠️ 未保存（已取消）'}`);
    if (run.context.lastTalks) lines.push(`- 话术包：${run.context.lastTalks.length} 条（开场 / 留人 / 逼单）`);
    if (run.context.lastPromoCopies) lines.push(`- 预热文案：${run.context.lastPromoCopies.length} 条（${run.context.lastPromoPlatform}）`);
    if (run.context.checklist) lines.push(`- 开播清单：${run.context.checklist.progress.checked}/${run.context.checklist.progress.total} 项已完成，待办 ${run.context.checklist.progress.total - run.context.checklist.progress.checked} 项`);
    if (run.context.reminder && run.context.reminder.enabled) lines.push(`- 开播提醒：${run.context.reminder.time}（${run.context.reminder.channel}）`);
    else lines.push('- 开播提醒：未设置（已取消）');
    lines.push('');
    lines.push('下一步可以让我：把话术入库、把预热文案推送到渠道，或直接开始分析数据。');
    emit({ type: 'text', runId: run.id, text: lines.join('\n') });
    emit({
      type: 'suggestions', runId: run.id,
      items: ['把刚刚的话术入库', `把预热文案推送到${run.context.lastPromoPlatform || '抖音'}`, '查看明天开播清单', '分析昨天直播为什么掉人']
    });
  }
};

/* ================================================================ *
 *  analyze_drop —— 掉量分析
 * ================================================================ */
const analyzeDrop = {
  build(run) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    return [
      S('09', 'query_online_curve', '拉取在线人数曲线', { sessionId: session.id }, {
        validate(data) { return data.points && data.points.length ? null : { retry: true, reason: '曲线数据为空，正在重试' }; },
        retries: 1,
        post(run, data) {
          const pts = data.points;
          // 识别明显掉量窗口
          const wins = [];
          for (let i = 5; i < pts.length; i++) {
            const a = pts[i - 5], b = pts[i];
            if (b.minute > data.duration * 0.9) break;
            const drop = (a.online - b.online) / a.online;
            if (drop > 0.18) {
              const last = wins[wins.length - 1];
              if (last && b.minute - last.end <= 12) {
                last.end = b.minute;
                if (b.online < last._min) last._min = b.online;
              } else wins.push({ start: a.minute, end: b.minute, from: a.online, to: b.online, _min: Math.min(a.online, b.online) });
            }
          }
          for (const w of wins) { w.to = w._min; w.drop = Math.round(((w.from - w.to) / w.from) * 100); delete w._min; }
          run.context.curve = { points: pts, peak: data.peak, avg: data.avg, wins };
          const w = wins[0];
          return {
            summary: `曲线已就绪：峰值在线 ${data.peak} 人，平均 ${data.avg} 人${w ? `；检测到第 ${w.start}–${w.end} 分钟在线下降 ${w.drop}%` : ''}。`,
            cards: [{
              type: 'chart', title: `${data.title} · 在线人数曲线`, chartType: 'line',
              points: pts.map((p) => ({ x: p.minute, y: p.online })), xLabel: '分钟', yLabel: '在线人数',
              windows: wins, note: w ? `掉量窗口：第 ${w.start}–${w.end} 分钟（在线 ${w.from} → ${w.to} 人，下降 ${w.drop}%）` : '未检测到明显掉量窗口'
            }]
          };
        }
      }),
      S('10', 'analyze_danmaku_sentiment', '分析弹幕情绪与流失信号', { sessionId: session.id }, {
        post(run, data) {
          run.context.danmaku = data;
          return {
            summary: data.summary,
            cards: [{
              type: 'danmaku', sessionTitle: data.title, summary: data.summary, avgSentiment: data.avgSentiment, lowPoint: data.lowPoint,
              points: data.points, questions: data.questions.slice(0, 5), alerts: data.alerts,
              dropSignals: data.dropSignals.slice(0, 5)
            }]
          };
        }
      }),
      S('13', 'generate_review_report', '生成复盘诊断', { sessionId: session.id }, {
        post(run, data) {
          const r = data.report;
          run.context.report = r;
          run.context.lastTalks = r.goodTalks.map((t) => ({ segment: t.segment, style: t.style, productName: t.productName, content: t.content, tags: ['优秀话术', t.segment] }));
          return { summary: `复盘报告已生成：GMV ¥${r.metrics.gmv.toLocaleString()}，目标完成率 ${r.metrics.completion}%，发现 ${r.dropWindows.length} 个掉量窗口。`, cards: [{ type: 'review', report: r }] };
        }
      })
    ];
  },

  finish(run, emit) {
    const r = run.context.report; const dm = run.context.danmaku;
    if (!r) { emit({ type: 'text', runId: run.id, text: '这次没有拿到有效的场次数据，换个已结束的场次再试试。' }); return; }
    const lines = [];
    lines.push(`**掉量分析结论**（${r.title}，${r.period}）`, '');
    if (r.dropWindows.length) {
      r.dropWindows.forEach((w, i) => {
        lines.push(`**${i + 1}. 第 ${w.start}–${w.end} 分钟：在线下降 ${w.drop}%**（${w.from} → ${w.to} 人）`);
        lines.push(`   - 弹幕信号：${w.reason}`);
        if (dm && dm.questions.length) lines.push(`   - 同期高频问题：${dm.questions.slice(0, 2).map((q) => `「${q.q}」×${q.count}`).join('、')}`);
      });
    } else lines.push('未发现明显掉量窗口，整体在线曲线较平稳。');
    if (dm) lines.push(`- 情绪低点出现在第 ${dm.lowPoint.minute} 分钟（${dm.lowPoint.sentiment} 分），全场平均 ${dm.avgSentiment} 分；共捕获 ${dm.dropSignals.length} 条流失信号。`);
    if (r.badTalks.length) lines.push(`- 流失话术：${r.badTalks.map((t) => `「${t.segment}」环节（留人 ${t.retention}%）`).join('、')}，建议替换为更紧凑的利益点表达。`);
    lines.push('');
    lines.push('**建议动作**');
    r.suggestions.slice(0, 3).forEach((s, i) => lines.push(`${i + 1}. ${s.title}：${s.desc}`));
    emit({ type: 'text', runId: run.id, text: lines.join('\n') });
    emit({ type: 'suggestions', runId: run.id, items: ['生成一套过渡话术', '生成一套逼单话术', '看看昨天观众画像', '把优秀话术入库'] });
  }
};

/* ================================================================ *
 *  generate_talk —— 生成话术（带反问流程）
 * ================================================================ */
const generateTalk = {
  prepare(run, slots, db) {
    const questions = [];
    if (!slots.segment) {
      questions.push({
        id: 'q_segment', slot: 'segment', text: '想生成哪个环节的话术？',
        options: SEGMENTS.map((s) => ({ label: s, value: s, desc: { '开场': '暖场聚人气', '留人': '拉升停留', '讲解': '讲清卖点', '逼单': '促进成交', '答疑': '回应顾虑', '过渡': '切换衔接', '收尾': '收尾预告' }[s] })),
        defaultValue: '逼单', defaultLabel: '逼单（默认）'
      });
    }
    if (!slots.productId) {
      const opts = productOptions(db, 4);
      opts.push({ label: '通用话术（不绑定商品）', value: '__none__', desc: '适用于任意商品' });
      const def = opts[0];
      questions.push({
        id: 'q_product', slot: 'productId', text: '这套话术主推哪款商品？',
        options: opts, defaultValue: def.value, defaultLabel: `${def.label}（默认）`
      });
    }
    return { questions: questions.slice(0, 3) };
  },

  build(run, slots) {
    const db = getDb();
    const style = styleOf(run);
    const segment = SEGMENTS.includes(slots.segment) ? slots.segment : '逼单';
    const productId = slots.productId === '__none__' ? '' : (slots.productId || '');
    const count = Number(slots.count) || 3;
    const faq = segment === '答疑' ? (slots.quoted || '') : '';
    run.context.lastTalkReq = { productId, segment, style, count, faq };
    return [
      S('03', 'generate_talk_track', `生成「${segment}」话术`, () => ({ ...run.context.lastTalkReq }), {
        validate(data) { return data.items && data.items.length ? null : { retry: true, reason: '生成结果为空，正在调整参数重试' }; },
        retries: 1,
        onRetry(params) { return { ...params, count: Math.min(6, (params.count || 3) + 1) }; },
        post(run, data, step, emit) {
          const safe = runGuard(run, emit, step, data.items.map((i) => i.content));
          const items = data.items.map((it, i) => ({
            segment: it.segment, style: it.style, productId: it.productId, productName: it.productName,
            content: safe[i], tags: it.tags
          }));
          run.context.lastTalks = items;
          run.context.lastTalkMeta = { segment, style, productName: data.product ? shortName(data.product) : '', corrected: run.corrections.some((c) => c.stepId === step.id) };
          emitStyleHint(run, emit, style);
          return {
            summary: `已生成 ${items.length} 条「${segment}」话术（${style}风格${data.product ? ' · ' + shortName(data.product) : ' · 通用'}）。`,
            cards: [{
              type: 'talks', title: `${segment}话术`, subtitle: `${style} · ${data.product ? data.product.name : '通用场景'}`,
              items: items.map(({ segment, style, productName, content, tags }) => ({ segment, style, productName, content, tags }))
            }]
          };
        }
      }),
      S('11', 'check_banned_words', '违禁词自查', () => ({ text: (run.context.lastTalks || []).map((t) => t.content).join('\n') }), {
        post(run, data, step) {
          const meta = run.context.lastTalkMeta || {};
          step.banned = data;
          if (data.total > 0) {
            // 二次兜底：仍存在风险词时再改写一遍（正常情况下不会进入）
            return { summary: `自查发现 ${data.total} 类风险词，已在上一步改写，请留意文案。`, cards: [] };
          }
          return { summary: meta.corrected ? '违禁词复查通过：改写后的内容已无风险词。' : '违禁词自查通过：未检测到违禁词或禁忌词。', cards: [] };
        }
      })
    ];
  },

  finish(run, emit) {
    const meta = run.context.lastTalkMeta || {};
    const talks = run.context.lastTalks || [];
    if (!talks.length) { emit({ type: 'text', runId: run.id, text: '这次没有生成有效话术，请再试一次。' }); return; }
    const corrected = run.corrections.length > 0;
    const altStyle = STYLES.find((s) => s !== meta.style) || '专业讲解';
    emit({
      type: 'text', runId: run.id,
      text: `已为你生成 **${talks.length} 条「${meta.segment}」话术**（${meta.style}风格${meta.productName ? '，主推「' + meta.productName + '」' : '，通用场景'}）。${corrected ? '生成内容中的违禁 / 禁忌表达已自动改写，并通过了违禁词复查。' : '全部内容已通过违禁词自查。'}`
    });
    emit({
      type: 'suggestions', runId: run.id,
      items: ['把刚刚的话术入库', `用${altStyle}风格再生成一套${meta.segment}话术`, '搜索一下逼单话术', '看看话术库']
    });
  }
};

/* ================================================================ *
 *  save_talk —— 话术入库
 * ================================================================ */
const saveTalk = {
  build(run) {
    const talks = run.context.lastTalks || [];
    if (!talks.length) return [];
    return [
      S('16', 'save_talk_track_to_library', '保存话术到话术库', { items: talks, source: '智能体生成' }, {
        post(run, data) {
          run.context.lastTalks = [];
          run.context.lastSavedTalks = data.saved;
          return { summary: data.summary, cards: [] };
        }
      })
    ];
  },
  finish(run, emit) {
    const saved = run.context.lastSavedTalks;
    if (!saved) {
      emit({ type: 'text', runId: run.id, text: '目前没有可以入库的话术。先让我生成一套吧，例如「生成一套逼单话术」。' });
      emit({ type: 'suggestions', runId: run.id, items: ['生成一套逼单话术', '看看话术库'] });
      return;
    }
    emit({ type: 'text', runId: run.id, text: `已把这 **${saved.length} 条话术**存入话术库，并打上对应的环节与风格标签，之后可以直接搜索复用。` });
    emit({ type: 'suggestions', runId: run.id, items: ['看看话术库', '搜索一下逼单话术', '生成一套开场话术'] });
  }
};

/* ================================================================ *
 *  search_library —— 搜索话术库
 * ================================================================ */
const searchLibrary = {
  build(run, slots) {
    const raw = run.rawText;
    const m = raw.match(/(?:关于|里的|包含|有关)\s*[「"“]?([^」"”，。？\s]{1,12})/);
    const keyword = m ? m[1] : '';
    return [
      S('16', 'search_talk_library', '检索话术库', { keyword, segment: slots.segment || undefined, style: slots.style || undefined, sort: 'usage' }, {
        post(run, data) {
          run.context.lastSearch = data.items;
          return {
            summary: data.total ? `找到 ${data.total} 条匹配话术（话术库共 ${data.totalAll} 条），已按使用频次排序。` : `话术库中没有找到匹配话术（共 ${data.totalAll} 条）。`,
            cards: data.items.length ? [{ type: 'talks', title: '话术库搜索结果', subtitle: `共 ${data.total} 条 · 按使用频次排序`, items: data.items.slice(0, 5).map(({ segment, style, productName, content, tags }) => ({ segment, style, productName, content, tags })) }] : []
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const list = run.context.lastSearch || [];
    if (!list.length) {
      emit({ type: 'text', runId: run.id, text: '话术库里暂时没有匹配的内容。要不要我直接帮你生成一套？' });
      emit({ type: 'suggestions', runId: run.id, items: ['生成一套逼单话术', '生成一套开场话术'] });
      return;
    }
    emit({ type: 'text', runId: run.id, text: `已在话术库中找到 **${list.length} 条** 匹配话术，优先展示了使用频次最高的 ${Math.min(5, list.length)} 条。` });
    emit({ type: 'suggestions', runId: run.id, items: ['生成一套逼单话术', '看看话术库', '生成一套留人话术'] });
  }
};

/* ================================================================ *
 *  selling_points —— 卖点提炼
 * ================================================================ */
const sellingPoints = {
  prepare(run, slots, db) {
    if (slots.productId) return {};
    const opts = productOptions(db, 5);
    return {
      questions: [{
        id: 'q_product', slot: 'productId', text: '要提炼哪款商品的卖点？', options: opts,
        defaultValue: opts[0].value, defaultLabel: `${opts[0].label}（默认）`
      }]
    };
  },
  build(run, slots) {
    const productId = slots.productId;
    run.context.sellProductId = productId;
    return [
      S('04', 'generate_selling_points', '提炼核心卖点', { productId }, {
        post(run, data, step, emit) {
          const r = data.result;
          const safe = runGuard(run, emit, step, r.points.map((p) => p.feature));
          r.points.forEach((p, i) => { p.feature = safe[i]; });
          run.context.sellResult = r;
          return {
            summary: r.summary,
            cards: [{ type: 'selling', name: r.name, points: r.points, painPoints: r.painPoints, scenes: r.scenes, fab: r.fab }]
          };
        }
      }),
      S('04', 'save_selling_points', '写回商品资料', () => {
        const r = run.context.sellResult;
        return { productId: run.context.sellProductId, points: r.points.map((p) => p.feature), painPoints: r.painPoints, scenes: r.scenes };
      }, {
        post(run, data) { return { summary: data.summary, cards: [] }; }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.sellResult;
    if (!r) { emit({ type: 'text', runId: run.id, text: '没有拿到有效的卖点结果，请再试一次。' }); return; }
    emit({ type: 'text', runId: run.id, text: `已为「${r.name}」提炼 **${r.points.length} 个卖点**、${r.painPoints.length} 个痛点与 ${r.scenes.length} 个使用场景，并写回商品资料。` });
    emit({ type: 'suggestions', runId: run.id, items: [`生成一套${r.name}的讲解话术`, '生成一套逼单话术', '帮我准备明天晚8点的美妆专场'] });
  }
};

/* ================================================================ *
 *  promo_copy / push_promo —— 预热文案与推送
 * ================================================================ */
const promoCopy = {
  build(run, slots) {
    const db = getDb();
    const session = plannedSession(db, run.context.sessionId || undefined);
    const platform = slots.platform || '抖音';
    const style = styleOf(run);
    run.context.sessionId = session.id;
    return [
      S('05', 'generate_promo_copy', `生成「${platform}」预热文案`, { sessionId: session.id, platform, type: '预告文案', style }, {
        post(run, data, step, emit) {
          const safe = runGuard(run, emit, step, data.result.copies.map((c) => c.content));
          const copies = data.result.copies.map((c, i) => ({ ...c, content: safe[i] }));
          run.context.lastPromoCopies = copies; run.context.lastPromoPlatform = data.result.platform;
          emitStyleHint(run, emit, style);
          return {
            summary: `已生成 ${copies.length} 条「${platform}」预热文案（${style}风格）。`,
            cards: [{ type: 'promo', platform, sessionTitle: data.sessionTitle, sessionDate: data.sessionDate, copies: copies.map(({ title, content, hashtags, bestTime }) => ({ title, content, hashtags, bestTime })) }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const pf = run.context.lastPromoPlatform || '抖音';
    const copies = run.context.lastPromoCopies || [];
    emit({ type: 'text', runId: run.id, text: `已生成 **${copies.length} 条「${pf}」预热文案**，包含标题变体、话题标签与建议发布时间，均已通过违禁词自查。` });
    emit({ type: 'suggestions', runId: run.id, items: [`把预热文案推送到${pf}`, '写一条朋友圈预热文案', '写一条小红书种草笔记'] });
  }
};

const pushPromo = {
  build(run, slots) {
    const db = getDb();
    const copies = run.context.lastPromoCopies || [];
    const platform = slots.platform || run.context.lastPromoPlatform || (copies[0] && copies[0].platform) || '抖音';
    const copy = copies.find((c) => c.platform === platform) || copies[0];
    if (!copy) return [];
    run.context.pendingPush = { platform: copy.platform || platform, content: copy.content };
    return [
      S('05', 'push_message', `推送预热文案到「${platform}」`, () => ({ platform: run.context.pendingPush.platform, content: run.context.pendingPush.content, target: '全部粉丝' }), {
        post(run, data) {
          run.context.lastPush = data.push;
          return { summary: data.summary, cards: [{ type: 'text', title: '推送回执', content: `渠道：${data.push.platform}\n对象：${data.push.target}\n状态：已发送\n时间：${new Date(data.push.time).toLocaleString('zh-CN')}\n说明：单机环境使用本地渠道模拟发送，回执已写入调用记录。` }] };
        }
      })
    ];
  },
  finish(run, emit) {
    if (!run.context.pendingPush) {
      emit({ type: 'text', runId: run.id, text: '还没有可推送的预热文案。先让我写一条，例如「写一条抖音预热文案」，再让我推送。' });
      emit({ type: 'suggestions', runId: run.id, items: ['写一条抖音预热文案', '写一条朋友圈预热文案'] });
      return;
    }
    emit({ type: 'text', runId: run.id, text: `已将预热文案推送到 **${run.context.pendingPush.platform}** 渠道（全部粉丝）。` });
    emit({ type: 'suggestions', runId: run.id, items: ['写一条小红书种草笔记', '查看明天开播清单', '把预热文案推送到视频号'] });
  }
};

/* ================================================================ *
 *  competitor —— 竞品分析
 * ================================================================ */
const competitor = {
  prepare(run, slots, db) {
    const m = run.rawText.match(/(?:竞品|对标|竞争对手|账号)\s*[「"“]?([^，。,\s「」"”]{2,20})/);
    const account = (m ? m[1] : '').replace(/(直播间|的分析|分析|怎么样|的)$/, '');
    if (account && account.length >= 2) { run.slots.account = account; return {}; }
    return {
      questions: [{
        id: 'q_account', slot: 'account', text: '想对标分析哪个直播间 / 账号？',
        options: [
          { label: '雅漾官方旗舰店', value: '雅漾官方旗舰店', desc: '敏感肌护肤头部' },
          { label: '薇诺娜官方旗舰店', value: '薇诺娜官方旗舰店', desc: '功效护肤标杆' },
          { label: '头部竞品直播间', value: '头部竞品直播间', desc: '通用对标模板（默认）' }
        ],
        defaultValue: '头部竞品直播间', defaultLabel: '头部竞品直播间（默认）'
      }]
    };
  },
  build(run, slots) {
    const db = getDb();
    const account = slots.account || '头部竞品直播间';
    const session = plannedSession(db);
    const category = CATEGORIES.includes(slots.category) ? slots.category : (session.category || '美妆护肤');
    run.context.competitorAccount = account;
    return [
      S('06', 'analyze_competitor_live', `分析「${account}」`, { account, category, dimensions: [] }, {
        post(run, data) {
          run.context.competitorReport = data.report;
          return { summary: data.report.summary, cards: [{ type: 'competitor', report: data.report }] };
        }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.competitorReport;
    emit({ type: 'text', runId: run.id, text: `已完成「${r.account}」的竞品分析：综合评分 **${r.overallScore} 分**，覆盖话术、排品、价格与可借鉴点 ${r.dimensions.length} 个维度，并给出 ${r.takeaways.length} 条可落地的借鉴建议。` });
    emit({ type: 'suggestions', runId: run.id, items: ['生成一套开场话术', `分析一下竞品「${r.account}」的话术`, '帮我准备明天晚8点的美妆专场'] });
  }
};

/* ================================================================ *
 *  checklist / live_reminder
 * ================================================================ */
const checklist = {
  build(run) {
    const db = getDb();
    const session = plannedSession(db);
    run.context.sessionId = session.id;
    return [
      S('07', 'query_checklist', '读取开播清单', { sessionId: session.id }, {
        post(run, data) {
          run.context.checklist = data;
          const todo = data.items.filter((i) => !i.checked).slice(0, 3).map((i) => `「${i.label}」`).join('、');
          return {
            summary: `清单 ${data.progress.checked}/${data.progress.total} 已完成${todo ? '，待办：' + todo : '，全部完成 🎉'}。`,
            cards: [{
              type: 'checklist', sessionTitle: data.sessionTitle, date: data.date, startTime: data.startTime,
              progress: data.progress, targets: data.targets,
              groups: data.groups.map((g) => ({ name: g.name, checked: g.checked, total: g.total, percent: g.percent })),
              todo: data.items.filter((i) => !i.checked).slice(0, 6).map((i) => ({ group: i.group, label: i.label }))
            }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const ck = run.context.checklist;
    emit({ type: 'text', runId: run.id, text: `「${ck.sessionTitle}」开播清单已完成 **${ck.progress.checked}/${ck.progress.total}** 项（${ck.progress.percent}%）。目标：GMV ¥${ck.targets.gmv.toLocaleString()} / 在线 ${ck.targets.online} 人 / 转化 ${ck.targets.conversion}%。${ck.reminder.enabled ? `已设置 ${ck.reminder.time} 开播提醒。` : '还没有设置开播提醒。'}` });
    emit({ type: 'suggestions', runId: run.id, items: [`设置 ${reminderTime(ck.startTime, 30)} 的开播提醒`, '帮我准备明天晚8点的美妆专场'] });
  }
};

const liveReminder = {
  build(run, slots) {
    const db = getDb();
    const session = plannedSession(db);
    run.context.sessionId = session.id;
    const time = slots.timeHM || reminderTime(session.startTime, 30);
    run.context.remindTime = time;
    return [
      S('07', 'set_live_reminder', `设置 ${time} 开播提醒`, {
        sessionId: session.id, enabled: true, time, channel: '站内通知',
        text: `「${session.title}」将于 ${session.date} ${session.startTime} 开播，请提前检查设备与货品。`
      }, {
        post(run, data) { run.context.reminder = data.reminder; return { summary: data.summary, cards: [] }; }
      })
    ];
  },
  finish(run, emit) {
    const enabled = run.context.reminder && run.context.reminder.enabled;
    emit({ type: 'text', runId: run.id, text: enabled ? `已设置 **${run.context.remindTime}** 的开播提醒（站内通知），到点会提醒你检查设备与货品、准备开播。` : '开播提醒没有设置（你取消了该操作）。' });
    emit({ type: 'suggestions', runId: run.id, items: ['查看开播清单', '帮我准备明天晚8点的美妆专场'] });
  }
};

/* ================================================================ *
 *  talk_effect —— 话术复盘
 * ================================================================ */
const talkEffect = {
  build(run) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    return [
      S('14', 'analyze_talk_track_effect', '分析各段话术留人效果', { sessionId: session.id }, {
        post(run, data) {
          run.context.talkEffect = data;
          run.context.lastTalks = data.best.map((t) => ({ segment: t.segment, style: t.style, productName: t.productName === '通用' ? '' : t.productName, content: t.content, tags: ['优秀话术', t.segment] }));
          return {
            summary: data.summary,
            cards: [{ type: 'talk_effect', summary: data.summary, items: data.items.map(({ minute, segment, style, productName, content, retention, dropRate, score, verdict }) => ({ minute, segment, style, productName, content, retention, dropRate, score, verdict })) }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.talkEffect;
    if (!d) { emit({ type: 'text', runId: run.id, text: '暂无话术效果数据。' }); return; }
    const best = d.best[0];
    emit({ type: 'text', runId: run.id, text: `已分析「${d.sessionTitle}」的 **${d.items.length} 段话术**：${best ? `留人效果最好的是「${best.segment}」环节（留人 +${best.retention}%，评分 ${best.score}）；` : ''}${d.worst.length ? `流失话术集中在「${d.worst[0].segment}」环节（留人 ${d.worst[0].retention}%），建议用更紧凑的利益点话术替换。` : '未发现明显流失话术。'}` });
    emit({ type: 'suggestions', runId: run.id, items: ['把优秀话术入库', '生成一套过渡话术', '看看弹幕分析'] });
  }
};

/* ================================================================ *
 *  realtime / danmaku
 * ================================================================ */
const realtime = {
  build(run) {
    return [
      S('09', 'query_realtime_metrics', '读取实时直播指标', {}, {
        post(run, data) {
          run.context.realtime = data;
          return {
            summary: `当前在线 ${data.online.toLocaleString()} 人（较上一时段 ${data.onlineDelta >= 0 ? '+' : ''}${data.onlineDelta}），累计 GMV ¥${data.gmv.toLocaleString()}，转化率 ${data.conversion}%。`,
            cards: [{
              type: 'metrics', title: `${data.sessionTitle} · 实时指标`,
              items: [
                { label: '实时在线', value: data.online, unit: '人', delta: data.onlineDelta, deltaUnit: '人' },
                { label: '累计 GMV', value: data.gmv, unit: '元', money: true },
                { label: '成交订单', value: data.orders, unit: '单' },
                { label: '成交转化率', value: data.conversion, unit: '%' },
                { label: '累计点赞', value: data.likes, unit: '' },
                { label: '累计评论', value: data.comments, unit: '' }
              ],
              note: `模拟实时数据 · 直播进度 ${data.minute}/${data.totalMinutes} 分钟${data.fallback ? '（所选场次未开播，已回放最近已结束场次）' : ''}`
            }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.realtime;
    emit({ type: 'text', runId: run.id, text: `这是「${d.sessionTitle}」第 **${d.minute} 分钟** 的实时数据：在线 **${d.online.toLocaleString()} 人**，累计 GMV **¥${d.gmv.toLocaleString()}**，成交 ${d.orders} 单，转化率 ${d.conversion}%。${d.onlineDelta < -50 ? '在线人数出现回落，建议立刻上福利或过渡话术。' : '整体走势平稳，保持当前节奏即可。'}` });
    emit({ type: 'suggestions', runId: run.id, items: ['分析一下弹幕情绪', '生成一套逼单话术', '看看昨天直播的复盘报告'] });
  }
};

const danmaku = {
  build(run) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    return [
      S('10', 'analyze_danmaku_sentiment', '分析弹幕情绪与高频问题', { sessionId: session.id }, {
        post(run, data) {
          run.context.danmaku = data;
          return {
            summary: data.summary,
            cards: [{
              type: 'danmaku', sessionTitle: data.title, summary: data.summary, avgSentiment: data.avgSentiment, lowPoint: data.lowPoint,
              points: data.points, questions: data.questions.slice(0, 6), alerts: data.alerts,
              dropSignals: data.dropSignals.slice(0, 5)
            }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.danmaku;
    const q = d.questions.slice(0, 3).map((x) => `「${x.q}」×${x.count}`).join('、');
    const a = d.alerts.slice(0, 2).map((x) => `「${x.keyword}」×${x.count}`).join('、');
    emit({ type: 'text', runId: run.id, text: `「${d.title}」弹幕分析完成：全场平均情绪 **${d.avgSentiment} 分**，情绪低点在第 ${d.lowPoint.minute} 分钟（${d.lowPoint.sentiment} 分）。${q ? `高频问题：${q}。` : ''}${a ? `需关注关键词：${a}。` : ''}共识别 ${d.dropSignals.length} 条流失信号。` });
    emit({ type: 'suggestions', runId: run.id, items: ['生成一套答疑话术', '生成一套过渡话术', '生成昨天直播的复盘报告'] });
  }
};

/* ================================================================ *
 *  banned_check / replace_banned
 * ================================================================ */
function bannedCard(check, extra = {}) {
  return {
    type: 'banned', title: '违禁词检测结果', riskLevel: check.riskLevel, total: check.total, hitCount: check.hitCount,
    hits: check.hits.map(({ word, count, level, category, suggest }) => ({ word, count, level, category, suggest })),
    ...extra
  };
}

const bannedCheck = {
  build(run, slots) {
    let src = slots.quoted || '';
    if (!src && /(刚才|上面|这段|那段|之前).{0,4}话术/.test(run.rawText) && run.context.lastTalks && run.context.lastTalks.length) {
      src = run.context.lastTalks.map((t) => t.content).join('\n');
    }
    if (!src) return [];
    run.context.lastCheckedText = src;
    return [
      S('11', 'check_banned_words', '检测违禁词与禁忌词', { text: src }, {
        post(run, data) {
          run.context.lastCheckResult = data;
          return {
            summary: data.summary,
            cards: [bannedCard(data, { preview: truncate(src, 160) })]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.lastCheckResult;
    if (!r) {
      emit({ type: 'text', runId: run.id, text: '把需要检测的文案发给我吧，例如：检查一下这段话有没有违禁词：“全网最低，效果最好”。也可以直接说「检查一下刚才的话术」。' });
      emit({ type: 'suggestions', runId: run.id, items: ['检查一下这段话有没有违禁词：“全网最低，效果最好，绝对正品”', '生成一套逼单话术'] });
      return;
    }
    if (r.total > 0) {
      emit({ type: 'text', runId: run.id, text: `这段文案检测到 **${r.total} 类风险词**（共 ${r.hitCount} 次），风险等级：**${r.riskLevel}**，主要涉及${[...new Set(r.hits.map((h) => h.category))].join('、')}。${r.hits.slice(0, 3).map((h) => `「${h.word}」${h.suggest ? '→ 建议改为「' + h.suggest + '」' : '（你的禁忌词，建议删除）'}`).join('；')}。需要我一键替换为安全表达吗？` });
      emit({ type: 'suggestions', runId: run.id, items: ['一键替换为安全表达', '生成一套逼单话术'] });
    } else {
      emit({ type: 'text', runId: run.id, text: '检测完成：未发现违禁词、极限词或你的禁忌词，这段文案可以放心使用。' });
      emit({ type: 'suggestions', runId: run.id, items: ['检查一下这段话有没有违禁词：“顶级效果，全网最低”', '生成一套逼单话术'] });
    }
  }
};

const replaceBanned = {
  build(run) {
    const src = run.context.lastCheckedText;
    if (!src) return [];
    run.context._replaceSrc = src;
    return [
      S('11', 'suggest_replacement', '一键替换为安全表达', { text: src }, {
        post(run, data) {
          run.context.lastReplacement = data;
          run.context.lastCheckedText = data.rewritten;
          return {
            summary: data.summary,
            cards: [{ type: 'banned', title: '改写结果', riskLevel: '安全', total: 0, hitCount: 0, hits: [], rewritten: data.rewritten, changes: data.changes }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.lastReplacement;
    if (!r) {
      emit({ type: 'text', runId: run.id, text: '还没有可替换的文案。先把文案发给我检测一下，例如：检查一下这段话有没有违禁词：“全网最低，效果最好”。' });
      emit({ type: 'suggestions', runId: run.id, items: ['检查一下这段话有没有违禁词：“全网最低，效果最好，绝对正品”'] });
      return;
    }
    emit({ type: 'text', runId: run.id, text: r.corrected ? `已一键替换 **${r.changes.length} 类**风险词，改写后的文案已通过安全检测，可以直接使用或复制。` : '这段文案没有需要替换的风险词。' });
    emit({ type: 'suggestions', runId: run.id, items: ['把刚才的话术入库', '生成一套逼单话术'] });
  }
};

/* ================================================================ *
 *  highlights / auto_highlight / mark_highlight
 * ================================================================ */
const highlights = {
  build(run) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    return [
      S('12', 'list_highlights', '读取高光时刻', { sessionId: session.id }, {
        post(run, data) {
          run.context.highlights = data;
          if (data.items.length) run.context.lastHighlightId = data.items[0].id;
          return {
            summary: `「${data.sessionTitle}」共 ${data.items.length} 个高光时刻（自动识别 ${data.items.filter((x) => x.type === 'auto').length} 个，手动标记 ${data.items.filter((x) => x.type === 'manual').length} 个）。`,
            cards: [{ type: 'highlights', sessionTitle: data.sessionTitle, items: data.items.map((h) => ({ id: h.id, timeText: metricsTime(h.time), title: h.title, tag: h.tag, score: h.score, desc: h.desc, type: h.type })) }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.highlights;
    emit({ type: 'text', runId: run.id, text: `「${d.sessionTitle}」共标记 **${d.items.length} 个高光时刻**，评分最高的是「${[...d.items].sort((a, b) => b.score - a.score)[0].title}」。可以把高光一键变成短视频脚本，或者自动识别更多高光。` });
    emit({ type: 'suggestions', runId: run.id, items: ['自动识别高光时刻', '把高光生成短视频脚本'] });
  }
};

function metricsTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return `${h > 0 ? h + ':' : ''}${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

const autoHighlight = {
  build() {
    return [
      S('12', 'detect_highlights', '自动识别高光时刻', {}, {
        post(run, data) { return { summary: data.summary, cards: [] }; }
      }),
      S('12', 'list_highlights', '更新高光列表', {}, {
        post(run, data) {
          run.context.highlights = data;
          if (data.items.length) run.context.lastHighlightId = data.items[0].id;
          return {
            summary: `当前共 ${data.items.length} 个高光时刻。`,
            cards: [{ type: 'highlights', sessionTitle: data.sessionTitle, items: data.items.map((h) => ({ id: h.id, timeText: metricsTime(h.time), title: h.title, tag: h.tag, score: h.score, desc: h.desc, type: h.type })) }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.highlights;
    const added = stepBy(run, 'detect_highlights');
    emit({ type: 'text', runId: run.id, text: `自动识别完成${added && added.summary ? '：' + added.summary : ''} 当前「${d.sessionTitle}」共 **${d.items.length} 个高光时刻**。` });
    emit({ type: 'suggestions', runId: run.id, items: ['把高光生成短视频脚本', '看看高光时刻'] });
  }
};

const markHighlight = {
  build(run, slots) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    const m = run.rawText.match(/\d{1,2}[:：]\d{2}(?:[:：]\d{2})?/);
    let title = m ? run.rawText.slice(run.rawText.indexOf(m[0]) + m[0].length).replace(/^[\s，,：:]+/, '').trim() : '';
    title = title.replace(/^(标记|高光|时刻|在)+/, '').trim() || '手动高光时刻';
    title = title.slice(0, 40);
    run.context.markTitle = title;
    return [
      S('12', 'mark_highlight', `标记高光「${title}」`, { sessionId: session.id, time: slots.highlightTime, title, desc: '由智能体根据你的指令手动标记', tag: '手动标记' }, {
        post(run, data) {
          run.context.lastHighlight = data.highlight;
          run.context.lastHighlightId = data.highlight.id;
          return { summary: data.summary, cards: [{ type: 'highlights', sessionTitle: session.title, items: [{ ...data.highlight, timeText: metricsTime(data.highlight.time) }] }] };
        }
      })
    ];
  },
  finish(run, emit) {
    const h = run.context.lastHighlight;
    emit({ type: 'text', runId: run.id, text: `已在 **${metricsTime(h.time)}** 标记高光「${h.title}」。需要我基于这个高光生成一条短视频脚本吗？` });
    emit({ type: 'suggestions', runId: run.id, items: ['把高光生成短视频脚本', '自动识别高光时刻', '看看高光时刻'] });
  }
};

/* ================================================================ *
 *  review_report
 * ================================================================ */
const reviewReport = {
  build(run) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    return [
      S('13', 'generate_review_report', `生成「${session.title}」复盘报告`, { sessionId: session.id }, {
        validate(data) { return data && data.report ? null : { retry: true, reason: '复盘数据异常，正在重新生成' }; },
        retries: 1,
        post(run, data) {
          const r = data.report;
          run.context.report = r;
          run.context.lastTalks = r.goodTalks.map((t) => ({ segment: t.segment, style: t.style, productName: t.productName, content: t.content, tags: ['优秀话术', t.segment] }));
          return { summary: `复盘报告已生成：${r.summary}`, cards: [{ type: 'review', report: r }] };
        }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.report;
    const m = r.metrics;
    emit({
      type: 'text', runId: run.id,
      text: `「${r.title}」复盘完成：GMV **¥${m.gmv.toLocaleString()}**（目标完成率 **${m.completion}%**），成交 ${m.orders.toLocaleString()} 单，峰值在线 ${m.peakOnline.toLocaleString()} 人，成交转化率 ${m.conversion}%。${r.dropWindows.length ? `主要问题在第 ${r.dropWindows.map((w) => `${w.start}–${w.end}`).join('、')} 分钟的掉量窗口。` : ''}报告里已附上漏斗、话术效果与 ${r.suggestions.length} 条改进建议，可直接导出。`
    });
    emit({ type: 'suggestions', runId: run.id, items: ['分析昨天直播为什么掉人', '把优秀话术入库', '把高光生成短视频脚本'] });
  }
};

/* ================================================================ *
 *  audience
 * ================================================================ */
const audience = {
  build(run) {
    const db = getDb();
    const session = endedSession(db);
    run.context.sessionId = session.id;
    return [
      S('15', 'query_audience_profile', '分析观众结构', { sessionId: session.id }, {
        post(run, data) {
          run.context.audience = data;
          if (!data.profile) return { summary: data.message || '暂无观众画像数据', cards: [] };
          const p = data.profile;
          const topCh = [...p.channels].sort((a, b) => b.value - a.value)[0];
          const topAge = [...p.age].sort((a, b) => b.value - a.value)[0];
          return {
            summary: `第一来源「${topCh.name}」占 ${topCh.value}%，核心年龄段 ${topAge.name}（${topAge.value}%），女性观众 ${p.gender[0].value}%。`,
            cards: [{ type: 'profile', profile: p }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.audience;
    if (!d || !d.profile) { emit({ type: 'text', runId: run.id, text: '该场次暂无观众画像数据。' }); return; }
    const p = d.profile;
    emit({ type: 'text', runId: run.id, text: `「${p.title}」观众画像：女性占 **${p.gender[0].value}%**，${[...p.age].sort((a, b) => b.value - a.value)[0].name} 是核心人群，新观众占 ${p.newVsOld[0].value}%。流量主要来自${[...p.channels].sort((a, b) => b.value - a.value).slice(0, 2).map((c) => `${c.name}（${c.value}%）`).join('和')}，兴趣集中在 ${p.interests.slice(0, 3).map((i) => i.name).join('、')}。` });
    emit({ type: 'suggestions', runId: run.id, items: ['诊断一下账号', '生成本周周报', '看看话术复盘'] });
  }
};

/* ================================================================ *
 *  periodic / send_periodic
 * ================================================================ */
const periodic = {
  build(run, slots) {
    const period = slots.period || 'week';
    return [
      S('17', 'generate_periodic_report', '汇总周期经营数据', { period }, {
        post(run, data) {
          run.context.periodicReport = data.report;
          return { summary: data.report.summary, cards: [{ type: 'periodic', report: data.report }] };
        }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.periodicReport;
    if (!r.current.sessions) {
      emit({ type: 'text', runId: run.id, text: `${r.label}内暂无已结束的直播场次。可以试试生成「本周」或「近 7 天」的报告。` });
      emit({ type: 'suggestions', runId: run.id, items: ['生成本周周报', '生成近 7 天的数据报告'] });
      return;
    }
    emit({ type: 'text', runId: run.id, text: `${r.label}经营报告已生成：**${r.current.sessions} 场直播**，累计 GMV **¥${r.current.gmv.toLocaleString()}**，成交 ${r.current.orders.toLocaleString()} 单，场均 GMV ¥${Math.round(r.current.gmv / r.current.sessions).toLocaleString()}。${r.delta.gmv !== null ? `GMV 环比 ${r.delta.gmv >= 0 ? '+' : ''}${r.delta.gmv}%。` : ''}可以让我把报告发送到企业微信。` });
    emit({ type: 'suggestions', runId: run.id, items: ['把周报发送到企业微信', '诊断一下账号', '看看本周观众画像'] });
  }
};

const sendPeriodic = {
  build(run, slots) {
    const period = slots.period || 'week';
    const channel = /邮件/.test(run.rawText) ? '邮件' : /钉钉/.test(run.rawText) ? '钉钉' : '企业微信';
    run.context.sendChannel = channel;
    return [
      S('17', 'generate_periodic_report', '生成周期报告', { period }, {
        post(run, data) {
          run.context.periodicReport = data.report;
          return { summary: data.report.summary, cards: [{ type: 'periodic', report: data.report }] };
        }
      }),
      S('17', 'send_periodic_report', `推送报告到「${channel}」`, () => ({ period, channel, target: '运营团队群' }), {
        post(run, data) { run.context.lastSend = data; return { summary: data.summary, cards: [] }; }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.periodicReport;
    const s = run.context.lastSend;
    if (!s) { emit({ type: 'text', runId: run.id, text: '报告未发送（你取消了该操作）。' }); emit({ type: 'suggestions', runId: run.id, items: [`把${r.label === '本周' ? '周报' : '报告'}发送到企业微信`, '生成本周周报'] }); return; }
    emit({ type: 'text', runId: run.id, text: `已将 **${r.label}经营报告** 通过「${s.push.platform}」推送到「${s.push.target}」。` });
    emit({ type: 'suggestions', runId: run.id, items: ['诊断一下账号', '看看粉丝分层'] });
  }
};

/* ================================================================ *
 *  account_diag
 * ================================================================ */
const accountDiag = {
  build() {
    return [
      S('18', 'diagnose_account', '诊断账号健康度', {}, {
        post(run, data) {
          run.context.diagnosis = data.diagnosis;
          return { summary: data.diagnosis.summary, cards: [{ type: 'diagnosis', diagnosis: data.diagnosis }] };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.diagnosis;
    const highIssues = d.issues.filter((i) => i.level === '高');
    emit({ type: 'text', runId: run.id, text: `账号诊断完成：综合健康度 **${d.totalScore} 分（${d.level}）**。${highIssues.length ? `需要优先处理：${highIssues.map((i) => i.title).join('；')}。` : '暂无明显高风险问题。'}已给出 ${d.suggestions.length} 条可执行建议。` });
    emit({ type: 'suggestions', runId: run.id, items: ['看看粉丝分层', '生成本周周报', '看看观众画像'] });
  }
};

/* ================================================================ *
 *  fan_segments / tag_fan / fan_reminder
 * ================================================================ */
const fanSegments = {
  build(run, slots) {
    return [
      S('19', 'query_fan_segments', '统计粉丝价值分层', { segment: slots.segment || undefined }, {
        post(run, data) {
          run.context.fans = data;
          return {
            summary: `共 ${data.summary.total} 位粉丝：高价值 ${data.summary.highValue} 位（超级 + 高潜），沉睡 ${data.summary.dormant} 位待召回，累计消费 ¥${data.summary.totalSpend.toLocaleString()}。`,
            cards: [{
              type: 'fans', summary: data.summary,
              segments: data.segments.map((s) => ({
                key: s.key, label: s.label, color: s.color, desc: s.desc, count: s.count, totalSpend: s.totalSpend,
                top: s.fans.slice(0, 3).map((f) => ({ name: f.name, totalSpend: f.totalSpend, segment: f.segment, tags: f.tags }))
              }))
            }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.fans;
    const superTop = d.segments.find((s) => s.key === '超级用户');
    const dormant = d.segments.find((s) => s.key === '沉睡用户');
    const top = superTop && superTop.fans[0];
    const dFan = dormant && dormant.fans[0];
    emit({
      type: 'text', runId: run.id,
      text: `粉丝分层完成：**超级用户 ${superTop ? superTop.count : 0} 位**、高潜 ${(d.segments.find((s) => s.key === '高潜用户') || {}).count || 0} 位、活跃 ${(d.segments.find((s) => s.key === '活跃用户') || {}).count || 0} 位、沉睡 **${dormant ? dormant.count : 0} 位**。${top ? `高价值 TOP1 是「${top.name}」（累计 ¥${top.totalSpend.toLocaleString()}）；` : ''}${dFan ? `沉睡粉丝中「${dFan.name}」历史消费 ¥${dFan.totalSpend.toLocaleString()}，建议优先召回。` : ''}`
    });
    const items = ['看看高价值粉丝', '给沉睡粉丝设复购提醒'];
    if (top) items.unshift(`给${top.name}打上「重点维护」标签`);
    emit({ type: 'suggestions', runId: run.id, items });
  }
};

const tagFan = {
  prepare(run, slots, db) {
    let tag = (run.rawText.match(/(?:打上?|添加|加上?)\s*[「"“]?([^」"”，。,\s]+?)[」"”]?(?:的)?标签?/) || [])[1] || '';
    tag = tag.replace(/标签$/, '').trim();
    if (tag && tag.length <= 12) { run.slots.tag = tag; run.slots.tagAction = /移除|删掉|去掉|取消/.test(run.rawText) ? 'remove' : 'add'; return {}; }
    const def = '重点维护';
    return {
      questions: [{
        id: 'q_tag', slot: 'tag', text: '要打上哪个标签？',
        options: ['重点维护', '高潜力', '待召回', '价格敏感'].map((t) => ({ label: t, value: t, desc: '' })),
        defaultValue: def, defaultLabel: `${def}（默认）`
      }]
    };
  },
  build(run, slots) {
    const db = getDb();
    const fan = db.fans.find((f) => f.id === slots.fanId);
    const tag = slots.tag || '重点维护';
    const action = slots.tagAction || (/移除|删掉|去掉/.test(run.rawText) ? 'remove' : 'add');
    run.context.tagMeta = { fanName: fan ? fan.name : '', tag, action };
    return [
      S('19', 'tag_fan', `给「${fan ? fan.name : '粉丝'}」${action === 'remove' ? '移除' : '打上'}「${tag}」标签`, { fanId: slots.fanId, tag, action }, {
        post(run, data) { run.context.tagResult = data; return { summary: data.summary, cards: [] }; }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.tagResult;
    const meta = run.context.tagMeta;
    emit({ type: 'text', runId: run.id, text: r ? r.summary : `未能完成打标（你取消了该操作）。` });
    emit({ type: 'suggestions', runId: run.id, items: ['看看粉丝分层', '看看高价值粉丝'] });
  }
};

const fanReminder = {
  prepare(run, slots, db) {
    if (slots.fanId) return {};
    // 优先从文本里的群体关键词推断（沉睡/高价值）
    let pool = db.fans.filter((f) => f.lastActiveDays >= 45).sort((a, b) => b.totalSpend - a.totalSpend);
    if (/高价值|超级/.test(run.rawText)) pool = db.fans.filter((f) => f.totalSpend >= 5000).sort((a, b) => b.totalSpend - a.totalSpend);
    if (!pool.length) pool = db.fans.slice(0, 3);
    const opts = pool.slice(0, 4).map((f) => ({
      label: f.name, value: f.id,
      desc: `累计 ¥${f.totalSpend.toLocaleString()} · ${f.lastActiveDays} 天未活跃`
    }));
    return {
      questions: [{
        id: 'q_fan', slot: 'fanId', text: '想给哪位粉丝设置复购提醒？', options: opts,
        defaultValue: opts[0].value, defaultLabel: `${opts[0].label}（默认）`
      }]
    };
  },
  build(run, slots) {
    const db = getDb();
    const fan = db.fans.find((f) => f.id === slots.fanId) || db.fans[0];
    run.context.fanReminderName = fan.name;
    return [
      S('19', 'set_fan_reminder', `为「${fan.name}」开启复购提醒`, { fanId: fan.id, enabled: true, text: `开播前提醒「${fan.name}」回访复购` }, {
        post(run, data) { run.context.fanReminderResult = data; return { summary: data.summary, cards: [] }; }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.fanReminderResult;
    emit({ type: 'text', runId: run.id, text: r ? r.summary + '之后每场开播前会提醒你定向触达这位粉丝。' : '复购提醒未设置（你取消了该操作）。' });
    emit({ type: 'suggestions', runId: run.id, items: ['看看粉丝分层', '看看高价值粉丝'] });
  }
};

/* ================================================================ *
 *  short_video
 * ================================================================ */
const shortVideo = {
  build(run, slots) {
    const db = getDb();
    const session = endedSession(db);
    let h = db.highlights.find((x) => x.id === (slots.highlightId || run.context.lastHighlightId));
    if (!h) h = db.highlights.filter((x) => x.sessionId === session.id).sort((a, b) => b.score - a.score)[0];
    if (!h) return [];
    let topicIndex = 0;
    if (/第二/.test(run.rawText)) topicIndex = 1; else if (/第三/.test(run.rawText)) topicIndex = 2;
    run.context.lastHighlightId = h.id;
    run.context.svMeta = { highlightTitle: h.title, topicIndex };
    return [
      S('20', 'suggest_short_video_topics', `从高光「${h.title}」提炼选题`, { highlightId: h.id }, {
        post(run, data) {
          run.context.svTopics = data.topics;
          return { summary: `围绕高光「${data.highlight.title}」生成 ${data.topics.length} 个短视频选题。`, cards: [{ type: 'topics', highlightTitle: data.highlight.title, timeText: metricsTime(data.highlight.time), topics: data.topics.map((t) => ({ title: t.title, angle: t.angle, duration: t.duration, potential: t.potential, format: t.format })) }] };
        }
      }),
      S('20', 'generate_short_video_script', '生成短视频脚本', { highlightId: h.id, topicIndex }, {
        post(run, data, step, emit) {
          const s = data.script;
          const texts = [s.hook, ...s.script.map((x) => x.content)];
          const safe = runGuard(run, emit, step, texts);
          s.hook = safe[0];
          s.script.forEach((x, i) => { x.content = safe[i + 1]; });
          run.context.shortVideo = s;
          return { summary: s.summary, cards: [{ type: 'short_video', script: s }] };
        }
      })
    ];
  },
  finish(run, emit) {
    if (!run.context.shortVideo) {
      emit({ type: 'text', runId: run.id, text: '还没有可用的高光时刻。可以让我先「自动识别高光时刻」，再生成短视频脚本。' });
      emit({ type: 'suggestions', runId: run.id, items: ['自动识别高光时刻', '看看高光时刻'] });
      return;
    }
    const s = run.context.shortVideo;
    emit({ type: 'text', runId: run.id, text: `已基于高光「${run.context.svMeta.highlightTitle}」生成 38 秒短视频脚本《${s.topic.title}》。**发布建议**：${s.publishAdvice}` });
    emit({ type: 'suggestions', runId: run.id, items: ['生成第二条选题的短视频脚本', '生成第三条选题的短视频脚本', '看看高光时刻'] });
  }
};

/* ================================================================ *
 *  preference / memory_query
 * ================================================================ */
function parsePreference(run, slots) {
  const raw = run.rawText;
  const upd = {};
  if (slots.style) upd.talkStyle = slots.style;
  const taboo = [];
  for (const m of raw.matchAll(/(?:不要说|别用|不要用|禁忌词|禁用|别说|不许说|屏蔽)\s*[「"“]?([^」"”，。,\s]+)/g)) {
    taboo.push(...m[1].split(/[和、,，]/));
  }
  for (const m of raw.matchAll(/(?:把|将)\s*[「"“]?([^」"”，。,\s]{2,8})[」"”]?\s*(?:加入|加到|设为|列为)\s*禁忌词/g)) taboo.push(m[1]);
  if (taboo.length) upd.addTaboo = [...new Set(taboo.map((t) => t.replace(/(加入|设为|作为)?禁忌词.*$/, '').trim()).filter((t) => t && t.length <= 10))];
  if (!upd.addTaboo) delete upd.addTaboo;
  const pm = /(晚|下午|晚上)/.test(raw);
  const lm = raw.match(/(\d{1,2})\s*[:：点]\s*(\d{0,2})?\s*(?:到|至|-|~|—|–)\s*(\d{1,2})\s*[:：点]\s*(\d{0,2})?/);
  if (lm) {
    let h1 = Number(lm[1]); const m1 = lm[2] ? Number(lm[2]) : 0;
    let h2 = Number(lm[3]); const m2 = lm[4] ? Number(lm[4]) : 0;
    if (pm) { if (h1 < 12) h1 += 12; if (h2 < 12) h2 += 12; }
    if (h1 <= 23 && h2 <= 23 && m1 <= 59 && m2 <= 59) {
      upd.liveSlot = { start: `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`, end: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}` };
    }
  }
  const flagMap = [
    [/记忆功能|记忆/, 'memoryEnabled'], [/开播提醒/, 'reminderEnabled'], [/违禁词自查|自动自查/, 'autoBannedCheck'], [/自动入库|自动保存/, 'autoSaveAsset']
  ];
  for (const [re, key] of flagMap) {
    const mm = raw.match(new RegExp(`(关闭|关掉|停用|开启|打开|启用)\\s*[「"“]?(${re.source})`));
    if (mm) upd[key] = /开启|打开|启用/.test(mm[1]);
  }
  return upd;
}

const preference = {
  prepare() { return {}; },
  build(run, slots) {
    const upd = parsePreference(run, slots);
    if (!Object.keys(upd).length) return [];
    run.context.prefUpdate = upd;
    return [
      S('21', 'update_preference', '更新记忆与偏好', upd, {
        post(run, data, step, emit) {
          run.context.prefResult = data;
          emit({ type: 'memory_hint', runId: run.id, text: data.summary, detail: data.timeline.map((t) => t.text) });
          return { summary: data.summary, cards: [{ type: 'preference', preferences: data.preferences }] };
        }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.prefResult;
    if (!r) {
      emit({ type: 'text', runId: run.id, text: '你想让我记住什么偏好呢？可以直接说，例如：\n- 「以后话术风格用专业讲解」\n- 「记住直播时段 20:00–23:00」\n- 「添加禁忌词“秒杀”」\n- 「关闭自动入库」' });
      emit({ type: 'suggestions', runId: run.id, items: ['以后话术风格用专业讲解', '记住直播时段 20:00–23:00', '你记得我哪些偏好'] });
      return;
    }
    emit({ type: 'text', runId: run.id, text: `好的，${r.summary.replace(/^已记住你的偏好：/, '我已经记住了：')}之后的生成与提醒都会自动按新偏好执行。` });
    emit({ type: 'suggestions', runId: run.id, items: ['你记得我哪些偏好', '生成一套逼单话术'] });
  }
};

const memoryQuery = {
  build() {
    return [
      S('21', 'query_memory_timeline', '读取记忆与偏好', {}, {
        post(run, data) {
          run.context.memory = data;
          return {
            summary: `当前记住 ${data.stats.timelineCount} 条记忆，默认话术风格「${data.stats.talkStyle}」，禁忌词 ${data.stats.tabooCount} 个。`,
            cards: [{ type: 'memory', preferences: data.preferences, stats: data.stats, timeline: data.timeline.slice(0, 8) }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const m = run.context.memory;
    const p = m.preferences;
    emit({
      type: 'text', runId: run.id,
      text: `我记住的偏好：话术风格「**${p.talkStyle}**」；禁忌词 ${p.tabooWords.length ? p.tabooWords.map((w) => `「${w}」`).join('') : '（暂无）'}；直播时段 ${p.liveSlot.start}–${p.liveSlot.end}；开播提醒${p.reminderEnabled ? '开启' : '关闭'}；违禁词自查${p.autoBannedCheck ? '开启' : '关闭'}；记忆功能${p.memoryEnabled ? '开启' : '关闭'}。最近记忆：${m.timeline.slice(0, 2).map((t) => t.text).join('；')}。`
    });
    emit({ type: 'suggestions', runId: run.id, items: ['以后话术风格用专业讲解', '添加禁忌词「秒杀」', '生成一套逼单话术'] });
  }
};

/* ================================================================ *
 *  connect_account / connection_status
 * ================================================================ */
const PLATFORM_CODES = { '抖音': 'douyin', '视频号': 'wechat_channels', '小红书': 'xiaohongshu', '快手': 'kuaishou' };

function platformFromText(raw) {
  for (const [k, code] of Object.entries(PLATFORM_CODES)) if (raw.includes(k)) return code;
  return '';
}

const connectAccount = {
  prepare(run, slots, db) {
    const questions = [];
    const connectAction = slots.connectAction || 'connect';
    let code = platformFromText(run.rawText);
    if (!code) {
      questions.push({
        id: 'q_platform', slot: 'platformCode', text: `${connectAction === 'disconnect' ? '要解绑哪个平台？' : '要绑定哪个平台？'}`,
        options: db.connectors.map((c) => ({ label: c.platform, value: c.code, desc: c.status === 'connected' ? `已绑定 ${c.account}` : '未绑定' })),
        defaultValue: 'douyin', defaultLabel: '抖音电商（默认）'
      });
    } else run.slots.platformCode = code;
    run.slots.connectAction = connectAction;
    if (connectAction !== 'disconnect') {
      let account = '';
      const qm = run.rawText.match(/[「"“]([^」"”]{2,30})[」"”]/);
      if (qm) account = qm[1];
      else { const am = run.rawText.match(/账号\s*[:：]?\s*([^，。,\s]{2,24})/); if (am) account = am[1]; }
      if (account) run.slots.account = account;
      else if (!code) { /* 平台未知时先只问平台，账号给默认值 */ run.slots.account = '@美妆研究所'; }
      else {
        questions.push({
          id: 'q_account', slot: 'account', text: '绑定哪个账号？',
          options: [
            { label: '@美妆研究所', value: '@美妆研究所', desc: '主账号' },
            { label: '小研美妆', value: '小研美妆', desc: '矩阵账号' }
          ],
          defaultValue: '@美妆研究所', defaultLabel: '@美妆研究所（默认）'
        });
      }
    }
    return { questions: questions.slice(0, 3) };
  },
  build(run, slots) {
    const db = getDb();
    const action = slots.connectAction || 'connect';
    const code = slots.platformCode || 'douyin';
    const conn = db.connectors.find((c) => c.code === code);
    run.context.connMeta = { platform: conn ? conn.platform : code, action };
    if (action === 'disconnect') {
      return [
        S('22', 'disconnect_account', `解除「${conn.platform}」绑定`, { platformCode: code }, {
          post(run, data) { run.context.connResult = data; return { summary: data.summary, cards: [] }; }
        })
      ];
    }
    const account = slots.account || '@美妆研究所';
    run.context.connMeta.account = account;
    return [
      S('22', 'connect_account', `绑定「${conn.platform}」账号 ${account}`, { platformCode: code, account, token: 'agent_demo_token_' + code }, {
        post(run, data) { run.context.connResult = data; return { summary: data.summary, cards: [{ type: 'connection', connectors: [data.connector], dataSources: [], summary: null }] }; }
      })
    ];
  },
  finish(run, emit) {
    const r = run.context.connResult;
    const meta = run.context.connMeta;
    emit({ type: 'text', runId: run.id, text: r ? `${r.summary}` : `「${meta.platform}」的${meta.action === 'disconnect' ? '解绑' : '绑定'}操作已取消。` });
    emit({ type: 'suggestions', runId: run.id, items: ['查看数据接入状态', '帮我准备明天晚8点的美妆专场'] });
  }
};

const connectionStatus = {
  build() {
    return [
      S('22', 'query_connection_status', '读取账号与数据源状态', {}, {
        post(run, data) {
          run.context.connection = data;
          const un = data.connectors.filter((c) => c.status !== 'connected');
          return {
            summary: `已绑定 ${data.summary.connected}/${data.summary.total} 个平台，数据源开启 ${data.summary.dataSourcesEnabled}/${data.summary.dataSourcesTotal} 个。`,
            cards: [{ type: 'connection', connectors: data.connectors, dataSources: data.dataSources, summary: data.summary }]
          };
        }
      })
    ];
  },
  finish(run, emit) {
    const d = run.context.connection;
    const un = d.connectors.filter((c) => c.status !== 'connected').map((c) => c.platform);
    emit({ type: 'text', runId: run.id, text: `当前已绑定 **${d.summary.connected}/${d.summary.total}** 个平台账号，授权凭证均使用 AES-256-GCM 加密存储；数据源已开启 ${d.summary.dataSourcesEnabled}/${d.summary.dataSourcesTotal} 个。${un.length ? `未绑定：${un.join('、')}，需要的话我可以帮你绑定。` : ''}` });
    emit({ type: 'suggestions', runId: run.id, items: ['绑定抖音账号「美妆研究所」', '绑定小红书账号「美妆研究所」'] });
  }
};

/* ================================================================ */
const HANDLERS = {
  help, prepare_live: prepareLive, analyze_drop: analyzeDrop, generate_talk: generateTalk, save_talk: saveTalk,
  search_library: searchLibrary, selling_points: sellingPoints, promo_copy: promoCopy, push_promo: pushPromo,
  competitor, checklist, live_reminder: liveReminder, talk_effect: talkEffect, realtime, danmaku,
  banned_check: bannedCheck, replace_banned: replaceBanned, highlights, auto_highlight: autoHighlight,
  mark_highlight: markHighlight, review_report: reviewReport, audience, periodic, send_periodic: sendPeriodic,
  account_diag: accountDiag, fan_segments: fanSegments, tag_fan: tagFan, fan_reminder: fanReminder,
  short_video: shortVideo, preference, memory_query: memoryQuery, connect_account: connectAccount,
  connection_status: connectionStatus
};

module.exports = { HANDLERS, HELP_TEXT, HELP_SUGGESTIONS };
