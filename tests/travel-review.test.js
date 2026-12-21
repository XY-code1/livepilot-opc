'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { handle, prompter } = require('../server/modules/travel-review');
const material = require('../docs/travel-demo/material.json');
const generated = require('../docs/travel-demo/synthetic-draft.json');
const save = () => {};

test('three evidence outcomes, exact version confirmation, and invalidation on edit', () => {
  const db = {};
  const imported = handle(db, 'import', { material, generated }, save);
  assert.deepEqual(imported.lines.map((line) => line.status), ['supported', 'conflict', 'missing']);
  assert.equal(imported.lines[0].sources[0].locator, '第 1 节 · 报价');
  assert.throws(() => handle(db, 'confirm', imported, save), { code: 'TRAVEL_REVIEW_UNRESOLVED' });
  assert.throws(() => prompter(db.travelReview, imported.id, '1'), { code: 'TRAVEL_REVIEW_UNCONFIRMED' });
  const lines = imported.lines.slice(0, 2);
  lines[1] = { ...lines[1], value: '自费 120 元/人', content: '接驳车自费 120 元/人。' };
  const revised = handle(db, 'save', { ...imported, lines }, save);
  assert.equal(revised.version, 2);
  assert.throws(() => handle(db, 'confirm', imported, save), { code: 'TRAVEL_REVIEW_CHANGED' });
  const confirmed = handle(db, 'confirm', revised, save);
  assert.equal(confirmed.confirmedVersion, 2);
  const prompt = prompter(db.travelReview, confirmed.id, '2');
  assert.deepEqual(prompt.items.map((line) => line.content), lines.map((line) => line.content));
  assert.equal(handle(db, 'save', confirmed, save).confirmedVersion, 2, 'no-op save keeps confirmation');
  const next = handle(db, 'save', {
    ...confirmed, lines: [{ ...lines[0], content: '当前报价为 2999 元/人。' }, lines[1]]
  }, save);
  assert.equal(next.version, 3);
  assert.equal(next.confirmedVersion, null);
  for (const version of ['2', '3']) {
    assert.throws(() => prompter(db.travelReview, next.id, version), { code: 'TRAVEL_REVIEW_UNCONFIRMED' });
  }
});

test('incompatible import and fabricated source are rejected without replacing saved review', () => {
  const db = {};
  const first = handle(db, 'import', { material, generated }, save);
  const args = { previousId: first.id, previousVersion: first.version };
  assert.throws(() => handle(db, 'import', { material, generated }, save), { code: 'TRAVEL_REVIEW_CHANGED' });
  assert.throws(() => handle(db, 'import', {
    ...args, material, generated: { ...generated, product: '别的商品' }
  }, save), { code: 'INVALID_TRAVEL_REVIEW' });
  const fake = structuredClone(material);
  fake.evidence[0].quote = '套餐价格为 2999 元/人，保证有空位。';
  assert.throws(() => handle(db, 'import', { ...args, material: fake, generated }, save), { code: 'INVALID_TRAVEL_REVIEW' });
  assert.equal(db.travelReview.id, first.id);
});
