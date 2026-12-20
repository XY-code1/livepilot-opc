'use strict';
/**
 * 浏览器端冒烟测试（Playwright-core + 本机 Chromium，无头模式）
 * 用法：node tests/browser-smoke.js [baseUrl]
 */
const path = require('path');
const fs = require('fs');
const PW = process.env.PLAYWRIGHT_CORE || 'C:/Users/50667/.workbuddy/binaries/node/versions/22.22.2-6/node_modules/@playwright/cli/node_modules/playwright-core';
const { chromium } = require(PW);
const BASE = process.argv[2] || process.env.LIVEPILOT_URL || 'http://127.0.0.1:8686';
const SHOT_DIR = path.join(__dirname, 'shots');
if (!fs.existsSync(SHOT_DIR)) fs.mkdirSync(SHOT_DIR, { recursive: true });
const EXE = process.env.CHROME_PATH || 'C:/Users/50667/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';

async function main() {
  const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  const failed = [];
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.home-hero', { timeout: 10000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOT_DIR, '01-home.png'), fullPage: false });

  // 导航遍历所有 22 个模块 + agent
  const meta = await page.evaluate(() => window.LP.state.meta);
  const ids = meta.modules.filter((m) => m.id !== '00').map((m) => m.id);
  const report = [];
  for (const id of ids) {
    await page.evaluate((mid) => { location.hash = '#/m/' + mid; }, id);
    await page.waitForTimeout(750);
    const info = await page.evaluate(() => ({
      title: document.querySelector('#page-title') && document.querySelector('#page-title').textContent,
      hasBannerDanger: !!document.querySelector('#view .banner-danger'),
      dangerText: (document.querySelector('#view .banner-danger') || {}).innerText || '',
      html: (document.querySelector('#view') || {}).innerText ? document.querySelector('#view').innerText.slice(0, 80).replace(/\n/g, ' ') : '',
      pageHead: !!document.querySelector('#view .page-head-title'),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 2
    }));
    report.push({ id, ...info });
    if (id === '01' || id === '09' || id === '13' || id === '19') await page.screenshot({ path: path.join(SHOT_DIR, `mod-${id}.png`) });
  }
  // 智能体页面
  await page.evaluate(() => { location.hash = '#/agent'; });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOT_DIR, '02-agent-empty.png') });
  // 发送指令（带反问）
  await page.fill('#agent-chat-full .chat-input', '生成一套逼单话术');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#agent-chat-full .ask-card', { timeout: 8000 });
  await page.screenshot({ path: path.join(SHOT_DIR, '03-agent-question.png') });
  await page.click('#agent-chat-full .ask-default');
  await page.waitForSelector('#agent-chat-full .rc[data-rc-type="talks"]', { timeout: 10000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOT_DIR, '04-agent-talk.png') });

  // 端到端 prepare_live（含确认卡）
  await page.fill('#agent-chat-full .chat-input', '帮我准备明天晚8点的美妆专场');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#agent-chat-full .ask-card', { timeout: 8000 });
  await page.click('#agent-chat-full .ask-default:last-of-type').catch(() => {});
  // 若多个 ask-card，点击最后一个的默认按钮
  const askCount = await page.locator('#agent-chat-full .ask-card').count();
  await page.locator('#agent-chat-full .ask-card').nth(askCount - 1).locator('.ask-default').click();
  await page.waitForSelector('#agent-chat-full .cfm-card', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOT_DIR, '05-agent-confirm.png') });
  // 逐个确认（最多 4 次）
  for (let i = 0; i < 4; i++) {
    const btn = page.locator('#agent-chat-full .cfm-card .cfm-ok').last();
    if (await btn.count() && await btn.isEnabled()) { await btn.click(); await page.waitForTimeout(1200); }
    const done = await page.evaluate(() => { const s = window.LP.agent.store; return !s.busy; });
    if (done) {
      const stillWaiting = await page.evaluate(() => { const s = window.LP.agent.store; const m = s.messages[s.messages.length - 1]; return m && m.status === 'awaiting_confirm'; });
      if (!stillWaiting) break;
    }
  }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(SHOT_DIR, '06-agent-done.png') });

  console.log('=== NAV REPORT ===');
  for (const r of report) console.log(`${r.id} | ${r.title} | head:${r.pageHead} | danger:${r.hasBannerDanger}${r.dangerText ? ' ' + r.dangerText : ''} | overflowX:${r.overflowX} | ${r.html}`);
  console.log('=== ERRORS (' + errors.length + ') ===');
  errors.slice(0, 30).forEach((e) => console.log(e));
  console.log('=== FAILED REQUESTS (' + failed.length + ') ===');
  failed.slice(0, 20).forEach((e) => console.log(e));
  await browser.close();
}
main().catch((e) => { console.error('SMOKE FAILED', e); process.exit(1); });
