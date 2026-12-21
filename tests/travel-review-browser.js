'use strict';
// Use the same Playwright executable configuration as upstream browser tests.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.env.LIVEPILOT_URL || 'http://127.0.0.1:8686';
const fixture = (name) => path.join(__dirname, '../docs/travel-demo', name);

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(base + '/#/m/07');
    await page.locator('#m07 [data-check]').first().waitFor();
    await page.getByRole('link', { name: '旅游话术核验' }).click();
    await page.getByLabel('商品资料 JSON').setInputFiles(fixture('material.json'));
    await page.getByLabel(/小浣熊生成 JSON/).setInputFiles(process.env.RACCOON_DRAFT || fixture('synthetic-draft.json'));
    page.on('dialog', (dialog) => dialog.accept());
    await page.locator('#travel-import button').click();
    await page.locator('[data-travel-row="2"]').waitFor();
    assert.deepEqual(await page.locator('[data-travel-status]').allTextContents(), ['有依据', '有冲突', '资料缺失']);
    assert.ok(await page.locator('#travel-confirm').isDisabled());
    assert.ok(await page.getByText(/第 1 节 · 报价 · 资料值/).isVisible());
    const fee = page.locator('[data-travel-row="1"]');
    await fee.locator('[data-field="value"]').fill('自费 120 元/人');
    await fee.locator('[data-field="content"]').fill('景区接驳车自费 120 元/人。');
    await page.locator('[data-travel-row="2"] button[data-remove-line]').click();
    await page.locator('#travel-save').click();
    await page.getByText('旅游话术草稿 v2').waitFor();
    assert.deepEqual(await page.locator('[data-travel-status]').allTextContents(), ['有依据', '有依据']);
    await page.locator('#travel-attest').check();
    await page.locator('#travel-confirm').click();
    await page.locator('#travel-prompter').click();
    const line = page.locator('.prompter-text');
    await line.waitFor();
    assert.match(await line.textContent(), /2999 元\/人/);
    assert.equal(await page.locator('#pr-suggest').count(), 0);
    await page.locator('#pr-next').click();
    assert.equal(await line.textContent(), '景区接驳车自费 120 元/人。');
    const confirmedURL = page.url();
    await page.reload();
    await line.waitFor();
    assert.match(await line.textContent(), /2999 元\/人/);
    await page.getByRole('link', { name: '返回旅游话术核验' }).click();
    await page.locator('[data-travel-row="0"] textarea').fill('现在的套餐价格为 2999 元/人。');
    assert.equal(await page.locator('#travel-prompter').count(), 0);
    await page.locator('#travel-save').click();
    await page.getByText('旅游话术草稿 v3').waitFor();
    await page.goto(confirmedURL);
    await page.getByText('此版本未确认或已失效，请返回旅游核验页').waitFor();
    assert.equal(await line.count(), 0);
    await page.getByRole('link', { name: '返回旅游话术核验' }).click();
    await page.getByText('人工标注／修改资料出处').click();
    await page.locator('[data-citation]').first().getByLabel('出处位置').fill('报价单 · 第 1 节');
    await page.getByRole('button', { name: '保存资料出处' }).click();
    await page.getByText('旅游话术草稿 v4').waitFor();
    await page.getByText(/报价单 · 第 1 节 · 资料值/).waitFor();
    assert.equal(await page.locator('#travel-prompter').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS 07 旅游核验：导入 3 种状态，纠正/移除，确认 v2，08 提词翻页，v3 编辑使 v2 链接失效');
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
