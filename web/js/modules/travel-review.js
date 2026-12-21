/* 07 开播清单：旅游开播前核验 */
(function () {
  'use strict';
  const LP = window.LP;
  const { esc, icon } = LP;
  const labels = { price: '价格', fee: '费用', restriction: '使用限制' };
  const statuses = {
    supported: ['pill-ok', '有依据'],
    conflict: ['pill-warn', '有冲突'],
    missing: ['pill-muted', '资料缺失']
  };

  async function readFile(file) {
    if (!file || !file.size) throw new Error('请选择两个 JSON 文件');
    if (file.size > 220 * 1024) throw new Error('每个文件须小于 220 KB');
    try { return JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
    catch { throw new Error('无法读取 JSON：' + file.name); }
  }

  LP.renderTravelReview = async function (root, ctx) {
    root.innerHTML = LP.ui.pageHead({
      icon: 'checklist', title: '旅游话术核验',
      desc: '导入旅游商品原始资料与小浣熊生成文件；人工逐句审阅价格、费用及限制，确认后才能交给提词器。',
      actions: '<a class="btn btn-ghost btn-sm" href="#/m/07">返回开播清单</a>'
    }) + '<div class="stack" id="travel-review-view">' + LP.ui.skeleton(2) + '</div>';
    const box = root.querySelector('#travel-review-view');
    let review;
    try { review = await ctx.get('/api/travel-review'); }
    catch (error) { box.textContent = error.message; return; }
    if (ctx.isDead()) return;
    let pending = false;
    let rows = [];
    let dirty = false;
    let citationDirty = false;
    let notice = '';
    let errorMessage = '';
    resetRows();
    render();

    function resetRows() {
      rows = (review?.lines || []).map((line) => ({ ...line }));
      dirty = false;
      citationDirty = false;
    }

    function evidenceHTML(line) {
      return line.sources.length ? `<ul class="stack" style="list-style:none;padding-left:0">
        ${line.sources.map((source) => {
          const doc = review.documents.find((item) => item.id === source.documentId);
          return `<li><div class="small">${esc(doc.title)} · ${esc(source.locator)} · 资料值：${esc(source.value)}</div>
            <blockquote class="small muted" style="margin:4px 0 0;white-space:pre-wrap">${esc(source.quote)}</blockquote></li>`;
        }).join('')}
        </ul>` : '<p class="small muted">原始资料中没有对应出处。请补充经过校对的资料，或移除此句。</p>';
    }

    function render() {
      const ready = review && review.confirmedVersion === review.version && !dirty;
      const hasUnresolved = rows.some((line) => line.status !== 'supported');
      const segmentNames = ctx.meta.segments || ['开场', '留人', '讲解', '逼单', '答疑', '过渡', '收尾'];
      box.innerHTML = `<div id="travel-feedback" aria-live="polite">${errorMessage ? `<div class="banner banner-danger" role="alert">${esc(errorMessage)}</div>`
        : notice ? `<div class="banner banner-ok">${esc(notice)}</div>` : ''}</div>
        <div class="glass card spot">
          ${LP.ui.cardHead('导入商品原文和生成文件', { icon: 'upload' })}
          <form class="stack" id="travel-import">
            <div class="small muted">资料 JSON 保存原文与出处；生成 JSON 保存结构化事实和话术。系统不会自动访问外部模型或校验生成者身份。</div>
            <label class="field"><span class="field-label">商品资料 JSON</span><input class="input" type="file" name="material" accept=".json,application/json" required></label>
            <label class="field"><span class="field-label">小浣熊生成 JSON（或显式标记的测试数据）</span><input class="input" type="file" name="generated" accept=".json,application/json" required></label>
            <button class="btn btn-soft" type="submit">${review ? '导入并替换当前核验草稿' : '导入核验资料'}</button>
          </form>
        </div>
        ${review ? `<div class="glass card spot">
          ${LP.ui.cardHead(review.product, { icon: 'checklist', sub: '旅游话术草稿 v' + review.version })}
          <p class="small muted">${review.provenance.generator === 'synthetic' ? '测试夹具（非小浣熊生成）' : '导入文件声明：商汤小浣熊'} · ${esc(review.provenance.label)}</p>
          <details><summary class="small">读取完整商品原文</summary>
            ${review.documents.map((doc) => `<p><strong>${esc(doc.title)}</strong></p><p class="small muted" style="white-space:pre-wrap">${esc(doc.content)}</p>`).join('')}
          </details>
          <details>
            <summary class="small">人工标注／修改资料出处</summary>
            <form id="travel-citations" class="stack">
              <p class="small muted">用与话术相同的事实字段关联出处。原文引句必须来自所选资料，且含规范事实值。如有多条出处且事实值不一致，会提示冲突。</p>
              <div class="stack" id="travel-citation-rows">${review.evidence.map(citationFields).join('')}</div>
              <div class="row" style="gap:8px">
                <button class="btn btn-ghost btn-sm" type="button" id="travel-citation-add">添加出处</button>
                <button class="btn btn-soft btn-sm" type="submit" id="travel-citation-save" disabled>保存资料出处</button>
              </div>
            </form>
          </details>
        </div>
        <form class="stack" id="travel-edit" autocomplete="off">
          ${rows.map((line, index) => {
            const state = statuses[line.status];
            return `<section class="glass card spot stack" data-travel-row="${index}">
              <div class="row">${LP.ui.cardHead('话术 ' + (index + 1) + ' · ' + labels[line.kind], { icon: 'message' })}
                <span class="pill ${state[0]}" data-travel-status>${state[1]}</span></div>
              <div>${evidenceHTML(line)}</div>
              <label class="field"><span class="field-label">环节</span><select class="select" data-field="segment">${LP.ui.options(segmentNames, line.segment)}</select></label>
              <label class="field"><span class="field-label">${labels[line.kind]}事实值（${esc(line.field)}）</span>
                <input class="input" data-field="value" maxlength="200" value="${esc(line.value)}" required></label>
              <label class="field"><span class="field-label">口播话术</span><textarea class="textarea" data-field="content" rows="3" maxlength="1200" required>${esc(line.content)}</textarea></label>
              <div><button type="button" class="btn btn-ghost btn-xs" data-remove-line="${index}"${rows.length === 1 ? ' disabled' : ''}>移除此句</button></div>
            </section>`;
          }).join('')}
          <div class="glass card spot stack">
            <p class="small muted" id="travel-version-status">${ready ? '已确认 v' + review.version : '未确认 · 请人工对照结论、话术与原文'}</p>
            <label class="row small" id="travel-operator-check"><input type="checkbox" id="travel-attest"${dirty || hasUnresolved || ready ? ' disabled' : ''}>
              我已逐句核对话术、事实值和原文，确认本版本没有超出资料的价格、费用或限制承诺</label>
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <button type="submit" class="btn btn-soft" id="travel-save"${dirty ? '' : ' disabled'}>保存修改并重新核验</button>
              <button type="button" class="btn btn-primary" id="travel-confirm" disabled>确认当前话术版本</button>
              ${ready ? `<a class="btn btn-primary" id="travel-prompter" href="#/m/08/travel/${esc(review.id)}/${review.version}">在原提词器打开 v${review.version}</a>` : ''}
            </div>
          </div>
        </form>` : ''}`;
      bind();
      if (dirty) {
        markDirty();
        box.querySelectorAll('#travel-citations input,#travel-citations select,#travel-citations textarea,#travel-citations button').forEach((item) => { item.disabled = true; });
      }
    }

    function citationFields(source) {
      return `<fieldset class="stack glass" style="padding:12px;border:0" data-citation>
        <label class="field">事实类型<select class="select" name="kind">${LP.ui.options(Object.entries(labels).map(([value, label]) => ({ value, label })), source.kind)}</select></label>
        <label class="field">事实字段<input class="input" name="field" maxlength="80" value="${esc(source.field || '')}" required></label>
        <label class="field">资料<select class="select" name="documentId">${LP.ui.options(review.documents.map(({ id, title }) => ({ value: id, label: title })), source.documentId)}</select></label>
        <label class="field">出处位置<input class="input" name="locator" maxlength="160" value="${esc(source.locator || '')}" required></label>
        <label class="field">资料事实值<input class="input" name="value" maxlength="200" value="${esc(source.value || '')}" required></label>
        <label class="field">原文引句<textarea class="textarea" name="quote" rows="2" maxlength="1000" required>${esc(source.quote || '')}</textarea></label>
        <div><button class="btn btn-ghost btn-xs" type="button" data-remove-citation>移除出处</button></div>
      </fieldset>`;
    }

    function markDirty() {
      dirty = true;
      invalidateConfirm();
      box.querySelector('#travel-save').disabled = citationDirty;
    }

    function invalidateConfirm() {
      box.querySelector('#travel-prompter')?.remove();
      box.querySelector('#travel-confirm').disabled = true;
      box.querySelector('#travel-attest').checked = false;
      box.querySelector('#travel-attest').disabled = true;
      box.querySelector('#travel-citation-save').disabled = dirty || !citationDirty;
      box.querySelector('#travel-version-status').textContent = '未保存 · 保存后重新核验，须重新确认';
      box.querySelectorAll('[data-travel-status]').forEach((item) => { item.textContent = '待重新比对'; });
    }

    async function change(run, feedback) {
      if (pending) return;
      pending = true;
      const controls = Array.from(box.querySelectorAll('input,textarea,button,select'));
      const states = controls.map((element) => element.disabled);
      controls.forEach((element) => { element.disabled = true; });
      try {
        review = await run();
        if (ctx.isDead()) return;
        notice = feedback;
        errorMessage = '';
        resetRows();
        render();
      } catch (error) {
        if (ctx.isDead()) return;
        errorMessage = error.message;
        const node = box.querySelector('#travel-feedback');
        node.innerHTML = `<div class="banner banner-danger" role="alert">${esc(errorMessage)}</div>`;
        controls.forEach((element, i) => { element.disabled = states[i]; });
      } finally { pending = false; }
    }

    function bind() {
      box.querySelector('#travel-import').addEventListener('submit', (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (review && !window.confirm('导入会替换当前旅游核验资料及确认状态。继续？')) return;
        void change(async () => {
          const [material, generated] = await Promise.all([readFile(data.get('material')), readFile(data.get('generated'))]);
          return ctx.post('/api/travel-review/import', {
            material, generated, previousId: review?.id, previousVersion: review?.version
          });
        }, '已导入，请逐句核验');
      });
      const form = box.querySelector('#travel-edit');
      if (!form) return;
      const citations = box.querySelector('#travel-citations');
      const citationRows = box.querySelector('#travel-citation-rows');
      function editCitation() {
        citationDirty = true;
        invalidateConfirm();
        box.querySelector('#travel-save').disabled = true;
        form.querySelectorAll('[data-field], [data-remove-line]').forEach((item) => { item.disabled = true; });
      }
      citations.addEventListener('input', editCitation);
      citations.addEventListener('click', (event) => {
        const remove = event.target.closest('[data-remove-citation]');
        if (!remove || pending) return;
        remove.closest('[data-citation]').remove();
        editCitation();
      });
      box.querySelector('#travel-citation-add').addEventListener('click', () => {
        if (citationRows.children.length >= 60) return;
        citationRows.insertAdjacentHTML('beforeend', citationFields({ kind: 'price', documentId: review.documents[0].id }));
        editCitation();
      });
      citations.addEventListener('submit', (event) => {
        event.preventDefault();
        if (dirty || !citationDirty) return;
        const evidence = Array.from(citationRows.children, (row) => Object.fromEntries(
          Array.from(row.querySelectorAll('[name]'), (item) => [item.name, item.value])
        ));
        void change(() => ctx.post('/api/travel-review/evidence', {
          id: review.id, version: review.version, evidence
        }), '已保存资料出处，并重新比对话术');
      });
      form.addEventListener('input', (event) => {
        const { target } = event;
        if (!target.dataset.field) return;
        const index = Number(target.closest('[data-travel-row]').dataset.travelRow);
        rows[index][target.dataset.field] = target.value;
        citations.querySelectorAll('input,select,textarea,button').forEach((item) => { item.disabled = true; });
        markDirty();
      });
      form.querySelectorAll('[data-remove-line]').forEach((button) => button.addEventListener('click', () => {
        if (pending || rows.length < 2) return;
        rows.splice(Number(button.dataset.removeLine), 1);
        dirty = true;
        render();
      }));
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!dirty) return;
        // Only persist canonical draft fields; derived verdicts never go back to the API.
        const lines = rows.map(({ kind, field, value, segment, content }) => ({ kind, field, value, segment, content }));
        void change(() => ctx.post('/api/travel-review/save', {
          id: review.id, version: review.version, lines
        }), '已保存并重新比对');
      });
      const attest = form.querySelector('#travel-attest');
      const button = form.querySelector('#travel-confirm');
      attest.addEventListener('change', () => { button.disabled = !attest.checked || dirty; });
      button.addEventListener('click', () => {
        if (!attest.checked || dirty) return;
        void change(() => ctx.post('/api/travel-review/confirm', {
          id: review.id, version: review.version
        }), '已确认，原提词器现在只会读取此版本');
      });
    }
  };
})();
