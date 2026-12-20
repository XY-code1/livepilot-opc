'use strict';
/**
 * 浏览器端交互 E2E：逐个模块执行核心手动操作（含高风险确认弹窗），并测试智能体 / 抽屉 / 命令面板 / 移动端
 * 用法：node tests/browser-e2e.js [baseUrl]
 */
const path = require('path');
const fs = require('fs');
const PW = process.env.PLAYWRIGHT_CORE || 'C:/Users/50667/.workbuddy/binaries/node/versions/22.22.2-6/node_modules/@playwright/cli/node_modules/playwright-core';
const { chromium } = require(PW);
const BASE = process.argv[2] || process.env.LIVEPILOT_URL || 'http://127.0.0.1:8686';
const SHOT_DIR = path.join(__dirname, 'shots');
if (!fs.existsSync(SHOT_DIR)) fs.mkdirSync(SHOT_DIR, { recursive: true });
const EXE = process.env.CHROME_PATH || 'C:/Users/50667/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';

let pass = 0, fail = 0; const fails = []; const pageErrors = [];

async function main() {
  const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  let currentLabel = 'boot';
  page.on('pageerror', (e) => { pageErrors.push(`[${currentLabel}] pageerror: ${e.message}`); });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    // 高风险操作的 409（CONFIRM_REQUIRED）是预期的二次确认握手，浏览器会记录资源错误，不计入页面错误
    if (/Failed to load resource: the server responded with a status of 409/.test(t)) return;
    if (/Failed to load resource: the server responded with a status of 400/.test(t) && /验证|E2E/.test(t)) return;
    pageErrors.push(`[${currentLabel}] console: ${t}`);
  });
  const shot = async (name) => { try { await page.screenshot({ path: path.join(SHOT_DIR, name + '.png') }); } catch (e) { /* ignore */ } };

  async function goto(hash) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await page.waitForTimeout(650);
  }
  async function confirmRisk() {
    await page.waitForSelector('.modal-backdrop [data-act="ok"]', { timeout: 6000 });
    await page.click('.modal-backdrop [data-act="ok"]');
    await page.waitForTimeout(250);
  }
  async function modalPrimary() {
    await page.waitForSelector('.modal-backdrop .modal-foot .btn-primary', { timeout: 5000 });
    await page.click('.modal-backdrop .modal-foot .btn-primary');
    await page.waitForTimeout(250);
  }
  async function step(label, fn) {
    currentLabel = label;
    const before = pageErrors.length;
    try {
      await fn();
      await page.waitForTimeout(250);
      if (pageErrors.length > before) throw new Error('页面报错：' + pageErrors.slice(before).join(' | ').slice(0, 220));
      pass++; console.log('  ✓ ' + label);
    } catch (e) {
      fail++; fails.push(label + ' — ' + (e.message || e).split('\n')[0]);
      console.log('  ✗ ' + label + ' — ' + (e.message || e).split('\n')[0].slice(0, 180));
      try { await shot('fail-' + label.replace(/[^\w]/g, '_')); } catch (err) { /* ignore */ }
      // 关闭可能残留的弹窗
      for (let i = 0; i < 3; i++) { const m = await page.$('.modal-backdrop [data-act="cancel"], .modal-backdrop [data-close]'); if (m) { await m.click().catch(() => {}); await page.waitForTimeout(200); } }
    }
  }

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.home-hero', { timeout: 10000 });
  await page.waitForTimeout(800);

  await step('01 直播脚本：生成 → 编辑 → 保存（确认）', async () => {
    await goto('#/m/01'); await page.waitForSelector('#m01 #gen-script');
    await page.click('#m01 [data-empty-action]');
    await page.waitForSelector('#ed-title', { timeout: 8000 });
    await page.fill('#ed-title', 'E2E 自动化测试脚本');
    await page.click('#save-script');
    await confirmRisk();
    await page.waitForSelector('#ed-col .pill-ok', { timeout: 6000 });
    const txt = await page.textContent('#ed-col .card-sub, #ed-col .card-head');
    if (!txt.includes('已保存')) throw new Error('未显示已保存状态：' + txt);
  });

  await step('02 排品与选品：智能生成 → 保存（确认）', async () => {
    await goto('#/m/02'); await page.waitForSelector('#m02 #gen-sched');
    await page.click('#gen-sched');
    await page.waitForSelector('.sched-row', { timeout: 6000 });
    const rows = await page.locator('.sched-row').count();
    if (rows < 3) throw new Error('排品行数不足：' + rows);
    await page.click('#save-sched'); await confirmRisk();
    await page.waitForFunction(() => { const el = document.querySelector('#m02'); return el && el.innerText.includes('已保存 v'); }, null, { timeout: 6000 });
  });

  await step('03 话术生成：生成 → 单条入库', async () => {
    await goto('#/m/03'); await page.waitForSelector('#tk-gen');
    await page.click('#tk-gen');
    await page.waitForSelector('.talk-result', { timeout: 6000 });
    await page.click('[data-save="0"]');
    await page.waitForFunction(() => { const b = document.querySelector('[data-save="0"]'); return b && b.disabled && b.innerText.includes('已入库'); }, null, { timeout: 6000 });
  });

  await step('04 卖点提炼：提炼 → 添加卖点 → 写回商品资料', async () => {
    await goto('#/m/04'); await page.waitForSelector('#sp-gen');
    await page.click('#sp-gen');
    await page.waitForSelector('#sp-result .list-item', { timeout: 6000 });
    await page.fill('#sp-new-point', 'E2E 测试卖点：无酒精更温和');
    await page.click('#sp-add-point');
    await page.waitForTimeout(300);
    await page.click('#sp-save');
    await page.waitForTimeout(700);
    const t = await page.textContent('#view'); if (!t.includes('无酒精更温和')) throw new Error('卖点未出现在结果中');
  });

  await step('05 预热文案：生成 → 推送到抖音（确认）', async () => {
    await goto('#/m/05'); await page.waitForSelector('#pm-gen');
    await page.click('#pm-gen');
    await page.waitForSelector('.promo-card', { timeout: 6000 });
    await page.click('[data-push="0"]'); await confirmRisk();
    await page.waitForFunction(() => { const b = document.querySelector('[data-push="0"]'); return b && b.innerText.includes('已推送'); }, null, { timeout: 6000 });
  });

  await step('06 竞品分析：填入账号 → 开始分析', async () => {
    await goto('#/m/06'); await page.waitForSelector('#comp-account');
    await page.fill('#comp-account', '雅漾官方旗舰店');
    await page.click('#comp-run');
    await page.waitForSelector('.competitor-hero', { timeout: 6000 });
    const t = await page.textContent('.competitor-hero'); if (!t.includes('雅漾官方旗舰店')) throw new Error('竞品结果未包含账号名');
  });

  await step('07 开播清单：勾选检查项 → 保存目标 → 开启提醒（确认）', async () => {
    await goto('#/m/07'); await page.waitForSelector('#m07 .check-item');
    // 若之前的测试已把清单全部勾选，先取消一项，保证本步骤始终有可勾选项
    if ((await page.locator('#m07 .check-item:not(.checked)').count()) === 0) {
      await page.click('#m07 .check-item.checked'); await page.waitForTimeout(600);
    }
    await page.click('#m07 .check-item:not(.checked)');
    await page.waitForTimeout(500);
    await page.click('#ck-save-targets'); await page.waitForTimeout(600);
    const remOn = await page.getAttribute('#ck-rem-switch', 'aria-checked');
    if (remOn !== 'true') await page.click('#ck-rem-switch');
    await page.click('#ck-save-rem'); await confirmRisk();
    await page.waitForTimeout(700);
    const t = await page.textContent('#m07'); if (!t.includes('已开启')) throw new Error('提醒状态未更新');
  });

  await step('08 提词器：下一句建议 → 字号调节 → 下一句', async () => {
    await goto('#/m/08'); await page.waitForSelector('#pr-suggest');
    await page.click('#pr-suggest');
    await page.waitForSelector('.prompter-next', { timeout: 5000 });
    await page.click('#pr-font-inc'); await page.waitForTimeout(200);
    await page.click('#pr-next'); await page.waitForTimeout(300);
    const fs = await page.textContent('#pr-font-val'); if (!fs.includes('44')) throw new Error('字号未调节：' + fs);
  });

  await step('09 实时看板：加载图表 → 切换指标', async () => {
    await goto('#/m/09'); await page.waitForSelector('#rt-chart', { timeout: 6000 });
    await page.waitForTimeout(700);
    const online = await page.textContent('#kpi-online'); if (!online || online === '—') throw new Error('在线指标未渲染');
    await page.click('[data-metric="gmv"]'); await page.waitForTimeout(700);
    await page.click('[data-metric="conversion"]'); await page.waitForTimeout(500);
  });

  await step('10 弹幕分析：时段切换 → 流失筛选', async () => {
    await goto('#/m/10'); await page.waitForSelector('#dm-chart', { timeout: 6000 });
    await page.click('[data-range="r2"]'); await page.waitForTimeout(400);
    await page.click('[data-filter="drop"]'); await page.waitForTimeout(400);
    const rows = await page.locator('.dm-item.drop').count(); if (rows < 1) throw new Error('流失弹幕筛选为空');
  });

  await step('11 违禁词预警：示例检测 → 一键替换', async () => {
    await goto('#/m/11'); await page.waitForSelector('[data-sample="0"]');
    await page.click('[data-sample="0"]');
    await page.click('#bn-check');
    await page.waitForSelector('#bn-result .hit-row', { timeout: 6000 });
    await page.click('#bn-replace');
    await page.waitForSelector('#bn-copy', { timeout: 6000 });
    const rewritten = await page.textContent('#bn-result .rc-rewritten');
    if (/全网最低|最好|绝对|100%/.test(rewritten)) throw new Error('替换后仍含风险词：' + rewritten);
  });

  await step('12 高光标记：手动标记 → 自动识别', async () => {
    await goto('#/m/12'); await page.waitForSelector('#hl-add');
    await page.click('#hl-add');
    await page.waitForSelector('#hlf-time');
    await page.fill('#hlf-time', '42:30'); await page.fill('#hlf-title', 'E2E 测试高光'); await page.fill('#hlf-tag', '测试');
    await modalPrimary();
    await page.waitForFunction(() => document.querySelector('#hl-list') && document.querySelector('#hl-list').innerText.includes('E2E 测试高光'), null, { timeout: 6000 });
    await page.click('#hl-detect'); await page.waitForTimeout(1000);
  });

  await step('13 复盘报告：自动生成 → 重新生成', async () => {
    await goto('#/m/13'); await page.waitForSelector('#rv-chart', { timeout: 10000 });
    await page.click('#rv-regen');
    await page.waitForSelector('#rv-chart', { timeout: 10000 });
    await page.waitForTimeout(700);
    const t = await page.textContent('#m13'); if (!t.includes('转化漏斗')) throw new Error('复盘内容缺失');
  });

  await step('14 话术复盘：筛选 → 优秀话术入库', async () => {
    await goto('#/m/14'); await page.waitForSelector('.eff-item', { timeout: 6000 });
    await page.click('[data-filter="bad"]'); await page.waitForTimeout(350);
    await page.click('[data-filter="all"]'); await page.waitForTimeout(350);
    await page.click('#te-save-best'); await page.waitForTimeout(900);
  });

  await step('15 观众画像：图表渲染', async () => {
    await goto('#/m/15'); await page.waitForSelector('#ap-channels', { timeout: 6000 });
    await page.waitForTimeout(800);
    const n = await page.locator('#m15 canvas').count(); if (n < 4) throw new Error('画像图表数量不足：' + n);
  });

  await step('16 话术库：搜索 → 新建 → 删除（确认）', async () => {
    await goto('#/m/16'); await page.waitForSelector('#lib-search');
    await page.fill('#lib-search', '精华'); await page.waitForTimeout(600);
    const c1 = await page.locator('.talk-lib-card').count(); if (c1 < 1) throw new Error('搜索无结果');
    await page.fill('#lib-search', ''); await page.waitForTimeout(500);
    await page.click('#lib-new');
    await page.waitForSelector('#libf-content');
    await page.fill('#libf-content', 'E2E 测试话术：家人们先点关注，福利马上开始，今天这场绝对不容错过。');
    await page.fill('#libf-tags', '测试, E2E');
    await modalPrimary();
    await page.waitForTimeout(800);
    const card = page.locator('.talk-lib-card', { hasText: 'E2E 测试话术' }).first();
    await card.waitFor({ timeout: 6000 });
    await card.locator('[data-del-lib]').click();
    await confirmRisk();
    await page.waitForTimeout(800);
    const left = await page.locator('.talk-lib-card', { hasText: 'E2E 测试话术' }).count(); if (left !== 0) throw new Error('删除后话术仍存在');
  });

  await step('17 周报月报：切换周期 → 推送报告（确认）', async () => {
    await goto('#/m/17'); await page.waitForSelector('#wr-chart', { timeout: 8000 });
    await page.click('[data-period="last7"]'); await page.waitForTimeout(1200);
    await page.waitForSelector('#wr-chart', { timeout: 8000 });
    await page.click('#wr-send'); await confirmRisk();
    await page.waitForTimeout(700);
  });

  await step('18 账号诊断：触发诊断', async () => {
    await goto('#/m/18'); await page.waitForSelector('#dg-run');
    await page.click('#dg-run');
    await page.waitForSelector('#dg-radar', { timeout: 10000 });
    await page.waitForTimeout(700);
  });

  await step('19 粉丝分层：筛选 → 打标（确认）', async () => {
    await goto('#/m/19'); await page.waitForSelector('#fn-segs');
    await page.click('[data-seg="超级用户"]'); await page.waitForTimeout(350);
    await page.locator('#fn-list [data-tag-btn]').first().click();
    await page.waitForSelector('#tg-input'); await page.fill('#tg-input', 'E2E标签');
    await modalPrimary(); await confirmRisk();
    await page.waitForTimeout(900);
    const t = await page.textContent('#fn-list'); if (!t.includes('E2E标签')) throw new Error('标签未出现');
  });

  await step('20 短视频联动：选择高光 → 生成脚本', async () => {
    await goto('#/m/20'); await page.waitForSelector('#sv-gen');
    await page.waitForSelector('.sv-topic', { timeout: 6000 });
    await page.click('#sv-gen');
    await page.waitForSelector('#sv-copy', { timeout: 8000 });
    const rows = await page.locator('.sv-script-row').count(); if (rows !== 5) throw new Error('脚本分镜不是 5 段：' + rows);
  });

  await step('21 记忆与偏好：切换风格 → 添加禁忌词', async () => {
    await goto('#/m/21'); await page.waitForSelector('#pf-styles');
    await page.click('#pf-styles [data-style="专业讲解"]'); await page.waitForTimeout(800);
    await page.fill('#pf-taboo-input', '秒杀'); await page.click('#pf-taboo-add'); await page.waitForTimeout(800);
    const t = await page.textContent('#m21'); if (!t.includes('秒杀')) throw new Error('禁忌词未生效');
  });

  await step('22 账号与数据接入：绑定 → 解绑（确认）', async () => {
    await goto('#/m/22'); await page.waitForSelector('[data-connect="xiaohongshu"]');
    await page.click('[data-connect="xiaohongshu"]');
    await page.waitForSelector('#ac-account'); await page.fill('#ac-account', '@E2E测试账号');
    await modalPrimary(); await confirmRisk();
    await page.waitForTimeout(900);
    if (!(await page.textContent('#m22')).includes('@E2E测试账号')) throw new Error('绑定后未显示账号');
    await page.click('[data-disconnect="xiaohongshu"]'); await confirmRisk();
    await page.waitForTimeout(900);
    if ((await page.textContent('#m22')).includes('@E2E测试账号')) throw new Error('解绑后账号仍显示');
  });

  await step('智能体页面：掉量分析 → 追问建议 → 确认卡 → 调用记录', async () => {
    await goto('#/agent'); await page.waitForSelector('#agent-chat-full .chat-input');
    await page.fill('#agent-chat-full .chat-input', '分析昨天直播为什么掉人');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#agent-chat-full .rc[data-rc-type="review"]', { timeout: 15000 });
    await page.waitForTimeout(900);
    const last = page.locator('#agent-chat-full .msg-agent').last();
    const txt = await last.innerText(); if (!txt.includes('掉量分析结论')) throw new Error('未输出掉量分析结论');
    // 点击建议：生成过渡话术（反问 → 默认 → 结果）
    await last.locator('.sugg-chip').first().click();
    await page.waitForSelector('#agent-chat-full .ask-card .ask-submit', { timeout: 8000 });
    await page.locator('#agent-chat-full .ask-card .ask-default').last().click();
    await page.waitForSelector('#agent-chat-full .rc[data-rc-type="talks"]', { timeout: 12000 });
    await page.waitForTimeout(600);
    // 调用记录弹窗
    await page.click('#ap-runs [data-run-id]');
    await page.waitForSelector('.modal-backdrop .trace-step', { timeout: 5000 });
    await shot('10-trace-modal');
    await page.click('.modal-backdrop .modal-foot .btn-primary');
    await page.waitForTimeout(300);
    await shot('07-agent-page-done');
  });

  await step('抽屉智能体：悬浮入口 → 发送指令 → 周报结果', async () => {
    await goto('#/home'); await page.waitForSelector('.home-hero');
    await page.click('#fab-agent');
    await page.waitForSelector('#agent-drawer.open', { timeout: 4000 });
    await page.waitForTimeout(500);
    await page.fill('#drawer-chat .chat-input', '生成本周周报');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#drawer-chat .rc[data-rc-type="periodic"]', { timeout: 15000 });
    await page.waitForTimeout(700);
    await shot('08-drawer-agent');
    await page.click('#drawer-close'); await page.waitForTimeout(500);
  });

  await step('命令面板：Ctrl+K 搜索并跳转', async () => {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#palette:not([hidden])');
    await page.fill('#palette-input', '复盘');
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    const h = await page.evaluate(() => location.hash); if (h !== '#/m/13') throw new Error('命令面板跳转错误：' + h);
  });

  await step('移动端布局：无横向溢出 + 侧栏抽屉', async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN' });
    const p2 = await ctx2.newPage();
    const errs = []; p2.on('pageerror', (e) => errs.push(e.message));
    await p2.goto(BASE, { waitUntil: 'networkidle' });
    await p2.waitForSelector('.home-hero', { timeout: 8000 });
    await p2.waitForTimeout(700);
    let over = await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (over) throw new Error('移动端首页存在横向溢出');
    await p2.screenshot({ path: path.join(SHOT_DIR, '09-mobile-home.png') });
    await p2.click('#menu-toggle'); await p2.waitForTimeout(450);
    await p2.click('#nav [data-nav="03"]'); await p2.waitForTimeout(900);
    over = await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (over) throw new Error('移动端模块页存在横向溢出');
    await p2.screenshot({ path: path.join(SHOT_DIR, '10-mobile-module.png') });
    if (errs.length) throw new Error('移动端页面报错：' + errs.join(' | '));
    await ctx2.close();
  });

  console.log(`\nE2E 完成：通过 ${pass} 项，失败 ${fail} 项`);
  if (pageErrors.length) { console.log('页面错误汇总（' + pageErrors.length + '）：'); pageErrors.slice(0, 15).forEach((e) => console.log('  ' + e)); }
  if (fails.length) { console.log('失败明细：'); fails.forEach((f) => console.log('  - ' + f)); }
  await browser.close();
  process.exit(fail || pageErrors.length ? 1 : 0);
}
main().catch((e) => { console.error('E2E 启动失败', e); process.exit(1); });
