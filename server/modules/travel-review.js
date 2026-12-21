'use strict';

const { ApiError, uid, now } = require('../core/util');
const { SEGMENTS } = require('../engine/text');
const KINDS = ['price', 'fee', 'restriction'];

function bad(message) { throw new ApiError('INVALID_TRAVEL_REVIEW', message); }
function object(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad(name + '必须是对象');
  return value;
}
function text(value, label, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    bad(label + '不能为空或超过 ' + limit + ' 字');
  }
  return value.trim();
}
function list(value, label, max, min = 0) {
  if (!Array.isArray(value) || value.length < min || value.length > max) bad(label + '数量不符合要求');
  return value;
}
function kind(value) {
  if (!KINDS.includes(value)) bad('核验类型须为 price、fee 或 restriction');
  return value;
}

function draft(input) {
  const rows = list(input, '话术', 30, 1).map((raw) => {
    const line = object(raw, '话术条目');
    const segment = text(line.segment, '话术环节', 30);
    if (!SEGMENTS.includes(segment)) bad('使用上游提词器已有的环节名称');
    return {
      segment, kind: kind(line.kind), field: text(line.field, '事实字段', 80),
      value: text(line.value, '事实值', 200), content: text(line.content, '话术内容', 1200)
    };
  });
  return rows;
}

function importPackage(body) {
  const material = object(body.material, '原始资料');
  const generated = object(body.generated, '生成文件');
  if (material.schema !== 1 || generated.schema !== 1) bad('只支持 schema: 1');
  if (!['sensetime-raccoon', 'synthetic'].includes(generated.generator)) bad('请选择真实的小浣熊导出或显式标记为测试数据');
  const product = text(material.product, '商品名称', 120);
  if (text(generated.product, '生成文件商品名称', 120) !== product) bad('资料和话术所属商品不一致');
  const documents = list(material.documents, '资料', 8, 1).map((raw) => {
    const doc = object(raw, '资料条目');
    return {
      id: text(doc.id, '资料 ID', 64), title: text(doc.title, '资料名称', 160),
      content: text(doc.content, '资料原文', 18000)
    };
  });
  const evidence = parseEvidence(material.evidence, documents);
  return {
    id: uid('travel'), product, documents, evidence,
    provenance: { generator: generated.generator, label: text(generated.label, '生成记录名称', 200) },
    lines: draft(generated.lines), version: 1, confirmedVersion: null, updatedAt: now()
  };
}

function parseEvidence(input, documents) {
  const docMap = new Map(documents.map((doc) => [doc.id, doc]));
  if (docMap.size !== documents.length) bad('资料 ID 重复');
  return list(input, '资料出处', 60).map((raw) => {
    const src = object(raw, '出处条目');
    const id = text(src.documentId, '资料 ID', 64);
    const doc = docMap.get(id);
    if (!doc) bad('出处指向不存在的资料');
    const quote = text(src.quote, '原文引句', 1000);
    const value = text(src.value, '资料事实值', 200);
    if (!doc.content.includes(quote) || !quote.includes(value)) bad('出处引句必须在原文中，且包含资料事实值');
    return {
      kind: kind(src.kind), field: text(src.field, '事实字段', 80), value,
      documentId: id, locator: text(src.locator, '出处位置', 160), quote
    };
  });
}

function assess(review) {
  return review.lines.map((line, index) => {
    const sources = review.evidence.filter((src) => src.kind === line.kind && src.field === line.field);
    const status = !sources.length ? 'missing'
      : sources.every((src) => src.value === line.value) && line.content.includes(line.value) ? 'supported' : 'conflict';
    return { ...line, index, status, sources };
  });
}

function view(review) {
  return review ? { ...review, lines: assess(review) } : null;
}

function current(db, body) {
  const review = db.travelReview;
  if (!review) throw new ApiError('TRAVEL_REVIEW_EMPTY', '请先导入旅游资料和话术', 404);
  if (review.id !== body.id || review.version !== body.version) {
    throw new ApiError('TRAVEL_REVIEW_CHANGED', '版本已变化，请刷新后重新核验', 409);
  }
  return review;
}

function handle(db, action, body, save) {
  if (action === 'import') {
    if ((db.travelReview?.id ?? null) !== (body.previousId ?? null)
        || (db.travelReview?.version ?? null) !== (body.previousVersion ?? null)) {
      throw new ApiError('TRAVEL_REVIEW_CHANGED', '当前资料已变化，请刷新后再导入', 409);
    }
    db.travelReview = importPackage(body);
  } else {
    const review = current(db, body);
    if (action === 'save') {
      const next = draft(body.lines);
      if (JSON.stringify(review.lines) !== JSON.stringify(next)) {
        db.travelReview = { ...review, lines: next, version: review.version + 1, confirmedVersion: null, updatedAt: now() };
      }
    } else if (action === 'evidence') {
      const evidence = parseEvidence(body.evidence, review.documents);
      if (JSON.stringify(review.evidence) !== JSON.stringify(evidence)) {
        db.travelReview = { ...review, evidence, version: review.version + 1, confirmedVersion: null, updatedAt: now() };
      }
    } else if (action === 'confirm') {
      if (assess(review).some((line) => line.status !== 'supported')) {
        throw new ApiError('TRAVEL_REVIEW_UNRESOLVED', '请修正或移除所有冲突、缺少资料的话术，再确认', 409);
      }
      db.travelReview = { ...review, confirmedVersion: review.version, updatedAt: now() };
    }
  }
  save();
  return view(db.travelReview);
}

function prompter(review, id, version) {
  if (!review || review.id !== id || String(review.version) !== version || review.confirmedVersion !== review.version) {
    throw new ApiError('TRAVEL_REVIEW_UNCONFIRMED', '此版本未确认或已失效，请返回旅游核验页', 409);
  }
  const product = { id: review.id, name: review.product };
  const items = review.lines.map((line, index) => ({
    id: review.id + ':' + review.version + ':' + index,
    productId: product.id, productName: product.name, segment: line.segment,
    style: '已确认 v' + review.version, content: line.content
  }));
  const segments = SEGMENTS.map((name) => ({ name, count: items.filter((line) => line.segment === name).length }))
    .filter((item) => item.count);
  return { product, products: [product], items, segments, version: review.version };
}

module.exports = { handle, view, prompter };
