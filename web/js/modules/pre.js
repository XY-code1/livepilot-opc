/* 模块 01–07：直播前准备 */
(function () {
  'use strict';
  const LP = window.LP;
  const esc = LP.esc, icon = LP.icon;
  const PAGES = LP.pages = LP.pages || {};
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const talkTypes = ['引流', '利润', '福利'];
  const SEG_DESC = { '开场': '暖场聚人气', '留人': '拉升停留', '讲解': '讲清卖点', '逼单': '促进成交', '答疑': '回应顾虑', '过渡': '切换衔接', '收尾': '收尾预告' };

  /* ================================================================
     01 直播脚本
     ================================================================ */
  PAGES['01'] = {
    title: '直播脚本',
    async render(root, ctx) {
      const state = { sessions: [], products: [], scripts: [], templates: [], sessionId: '', style: (LP.state.meta && LP.state.meta.preferences && LP.state.meta.preferences.talkStyle) || '亲切自然', templateId: '', draft: null, busy: false, lastPitch: null };
      root.innerHTML = LP.ui.pageHead({
        icon: 'script', title: '直播脚本',
        desc: '按环节（开场 / 留人 / 讲解 / 逼单 / 收尾）生成整场脚本，支持按商品生成讲解词、在线编辑、版本保存与模板复用。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微写脚本</button>`
      }) + `<div id="m01">${LP.ui.skeleton(3)}</div>`;
      const box = root.querySelector('#m01');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('帮我准备明天晚8点的美妆专场'));
      try {
        const [ref, list, prod] = await Promise.all([ctx.get('/api/ref/sessions'), ctx.call('list_scripts', {}), ctx.get('/api/ref/products')]);
        state.sessions = ref.sessions; state.scripts = list.scripts; state.templates = list.scripts.filter((s) => s.template); state.products = prod.products;
        const p = state.sessions.find((s) => s.status === 'planned') || state.sessions[0];
        state.sessionId = p ? p.id : '';
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      function totalDur() { return (state.draft ? state.draft.sections : []).reduce((a, s) => a + (Number(s.duration) || 0), 0); }

      function editorHTML() {
        const d = state.draft;
        if (!d) return `<div class="glass card">${LP.emptyHTML({ icon: 'script', title: '还没有正在编辑的脚本', desc: '在右侧选择直播场次与话术风格，点击「生成整场脚本」；也可以先选一个模板，快速生成后再逐段微调。', action: '立即生成整场脚本', actionIcon: 'sparkles' })}</div>`;
        const secs = d.sections.map((s, i) => `<div class="script-sec" data-idx="${i}">
          <div class="script-sec-head"><span class="script-sec-idx">${i + 1}</span><span class="script-sec-name">${esc(s.name)}</span><span class="script-sec-dur">${esc(s.duration)} 分钟</span>${s.productName ? `<span class="pill pill-muted">${esc(s.productName)}</span>` : ''}
            <div class="script-sec-actions">
              ${['open', 'retain', 'explain', 'close', 'end'].includes(s.key) ? `<button class="btn btn-ghost btn-xs" data-rewrite="${i}" title="按该环节重新生成">${icon('refresh', 12)}重写</button>` : ''}
              <button class="btn btn-ghost btn-xs btn-icon" data-del-sec="${i}" title="删除环节">${icon('trash', 13)}</button>
            </div>
          </div>
          <textarea data-sec-text="${i}" rows="3" placeholder="输入这一环节的脚本内容…">${esc(s.content)}</textarea>
        </div>`).join('');
        return `<div class="glass card spot">
          ${LP.ui.cardHead(d.title || '未命名脚本', { icon: 'edit', actions: `${d.style ? `<span class="pill pill-purple">${esc(d.style)}</span>` : ''}<span class="pill pill-cyan">约 ${totalDur()} 分钟</span>${d.id ? `<span class="pill pill-ok">v${esc(d.version || 1)} 已保存</span>` : '<span class="pill pill-warn">草稿未保存</span>'}` })}
          <div class="script-meta-row" style="margin-bottom:12px">
            <div class="field" style="flex:1.6"><label class="field-label">脚本标题</label><input class="input" id="ed-title" maxlength="80" value="${esc(d.title || '')}"></div>
            <div class="field" style="flex:1"><label class="field-label">适用场次</label><select class="select" id="ed-session">${LP.ui.sessionOptions(state.sessions, d.sessionId)}</select></div>
          </div>
          <div class="script-timeline" id="ed-timeline">${d.sections.map((s, i) => `<div class="tl-seg" data-sec="${i}" style="flex:${Math.max(1, Number(s.duration) || 1)}" title="${esc(s.name)} · ${esc(s.duration)} 分钟"></div>`).join('')}</div>
          <div class="script-editor" id="ed-sections">${secs}</div>
          <div class="row-between" style="margin-top:14px">
            <button class="btn btn-ghost btn-sm" id="add-sec">${icon('plus', 14)}添加环节</button>
            <div class="row">
              <label class="row tiny muted" style="gap:6px;cursor:pointer"><input type="checkbox" id="as-template" ${d.template ? 'checked' : ''}> 同时存为模板</label>
              <button class="btn btn-ghost btn-sm" id="copy-script">${icon('copy', 14)}复制全文</button>
              <button class="btn btn-primary btn-sm" id="save-script">${icon('save', 14)}保存脚本</button>
            </div>
          </div>
        </div>`;
      }

      function bodyHTML() {
        const d = state.draft;
        return `<div class="script-layout">
          <div id="ed-col">${editorHTML()}</div>
          <div class="stack">
            <div class="glass card spot">
              ${LP.ui.cardHead('生成设置', { icon: 'wand' })}
              <div class="stack" style="gap:11px">
                <div class="field"><label class="field-label">直播场次</label><select class="select" id="gen-session">${LP.ui.sessionOptions(state.sessions, state.sessionId)}</select></div>
                <div class="field"><label class="field-label">话术风格</label><select class="select" id="gen-style">${LP.ui.options((LP.state.meta || {}).styles || [], state.style)}</select></div>
                <div class="field"><label class="field-label">复用模板（可选）</label><select class="select" id="gen-template"><option value="">不使用模板</option>${state.templates.map((t) => `<option value="${esc(t.id)}">${esc(t.title)}（v${esc(t.version)}）</option>`).join('')}</select></div>
                <button class="btn btn-primary btn-block" id="gen-script">${icon('sparkles', 15)}生成整场脚本</button>
                <div class="tiny faint">按场次排品顺序生成「开场 → 留人 → 讲解 → 逼单 → 收尾」，保存前可自由编辑。</div>
              </div>
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('按商品生成讲解词', { icon: 'message' })}
              <div class="field"><label class="field-label">选择商品</label><select class="select" id="pitch-product">${LP.ui.options(state.products.map((p) => ({ value: p.id, label: `${p.name}（¥${p.price}）` })), '')}</select></div>
              <button class="btn btn-soft btn-block" id="gen-pitch" style="margin-top:10px">${icon('zap', 14)}生成讲解 + 逼单话术</button>
              <div id="pitch-result"></div>
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('已保存脚本', { icon: 'library', sub: `共 ${state.scripts.length} 个` })}
              ${state.scripts.length ? state.scripts.map((s) => `<button class="saved-item ${d && d.id === s.id ? 'active' : ''}" data-load-script="${esc(s.id)}">
                  <span class="si-ico">${icon(s.template ? 'library' : 'script', 15)}</span>
                  <span class="si-main"><span class="si-title" style="display:block">${esc(s.title)}</span><span class="si-sub" style="display:block">${esc(s.style)} · ${s.sections.length} 环节 · v${esc(s.version)}${s.template ? ' · 模板' : ''}</span></span>
                </button>`).join('') : '<div class="tiny faint">还没有保存的脚本，生成后点击「保存脚本」即可沉淀。</div>'}
            </div>
          </div>
        </div>`;
      }

      function bindEditor() {
        const d = state.draft;
        if (!d) return;
        box.querySelector('#ed-title').addEventListener('input', (e) => { d.title = e.target.value; });
        box.querySelector('#ed-session').addEventListener('change', (e) => { d.sessionId = e.target.value; });
        box.querySelectorAll('[data-sec-text]').forEach((ta) => ta.addEventListener('input', () => { d.sections[+ta.dataset.secText].content = ta.value; }));
        box.querySelectorAll('[data-sec-text]').forEach((ta) => {
          ta.addEventListener('input', () => {
            ta.style.height = 'auto'; ta.style.height = Math.max(74, ta.scrollHeight) + 'px';
          });
        });
        box.querySelectorAll('.tl-seg').forEach((seg) => seg.addEventListener('click', () => {
          const target = box.querySelector(`.script-sec[data-idx="${seg.dataset.sec}"]`);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }));
        box.querySelectorAll('[data-del-sec]').forEach((b) => b.addEventListener('click', () => {
          if (d.sections.length <= 1) { LP.toast('脚本至少需要保留一个环节', 'warn'); return; }
          d.sections.splice(+b.dataset.delSec, 1); renderBody();
        }));
        box.querySelectorAll('[data-rewrite]').forEach((b) => b.addEventListener('click', async () => {
          const i = +b.dataset.rewrite; const sec = d.sections[i];
          b.disabled = true; b.innerHTML = '<span class="spinner sm"></span>生成中';
          try {
            const res = await ctx.call('generate_script_section', { sectionKey: sec.key, productId: sec.productId || undefined, style: d.style, sessionId: d.sessionId });
            sec.content = res.content; LP.toast(`已重写「${sec.name}」环节`, 'success'); renderBody();
          } catch (e) { ctx.err(e); b.disabled = false; b.innerHTML = icon('refresh', 12) + '重写'; }
        }));
        const addBtn = box.querySelector('#add-sec');
        if (addBtn) addBtn.addEventListener('click', () => {
          d.sections.push({ key: 'custom', name: '自定义环节', duration: 5, productId: '', productName: '', content: '' });
          renderBody();
          const last = box.querySelector('.script-sec:last-child textarea'); if (last) { last.focus(); }
        });
        const copyBtn = box.querySelector('#copy-script');
        if (copyBtn) copyBtn.addEventListener('click', () => {
          const text = `${d.title}\n\n` + d.sections.map((s) => `【${s.name}｜${s.duration}分钟】${s.productName ? '（' + s.productName + '）' : ''}\n${s.content}`).join('\n\n');
          LP.copyText(text, copyBtn);
        });
        const saveBtn = box.querySelector('#save-script');
        if (saveBtn) saveBtn.addEventListener('click', async () => {
          if (!d.title.trim()) { LP.toast('请先填写脚本标题', 'warn'); return; }
          if (d.sections.some((s) => !String(s.content || '').trim())) { LP.toast('有环节内容为空，请补充完整后再保存', 'warn'); return; }
          saveBtn.disabled = true; saveBtn.innerHTML = '<span class="spinner sm"></span>保存中';
          try {
            const tpl = box.querySelector('#as-template').checked;
            const res = await ctx.call('save_script', { id: d.id || undefined, title: d.title.trim(), sessionId: d.sessionId, style: d.style, sections: d.sections.map((s) => ({ key: s.key, name: s.name, duration: s.duration, productId: s.productId || '', productName: s.productName || '', content: s.content })), template: tpl });
            LP.toast(res.overwritten ? `已覆盖保存《${res.script.title}》为 v${res.script.version}` : `脚本已保存为 v${res.script.version}`, 'success');
            state.draft = Object.assign(clone(res.script), { sections: clone(res.script.sections) });
            const list = await ctx.call('list_scripts', {});
            state.scripts = list.scripts; state.templates = list.scripts.filter((s) => s.template);
            renderBody();
          } catch (e) { ctx.err(e); saveBtn.disabled = false; saveBtn.innerHTML = icon('save', 14) + '保存脚本'; }
        });
      }

      function bindPitch() {
        const btn = box.querySelector('#gen-pitch');
        if (!btn) return;
        btn.addEventListener('click', async () => {
          const productId = box.querySelector('#pitch-product').value;
          const style = box.querySelector('#gen-style') ? box.querySelector('#gen-style').value : state.style;
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>生成中';
          try {
            const res = await ctx.call('generate_product_pitch', { productId, style });
            state.lastPitch = res;
            const holder = box.querySelector('#pitch-result');
            holder.innerHTML = `<div style="margin-top:12px" class="stack">
              <div class="rc-talk"><div class="rc-talk-meta"><span class="pill pill-brand">讲解</span><button class="btn btn-ghost btn-xs" data-copy-pitch="0" style="margin-left:auto">${icon('copy', 12)}复制</button></div><div class="rc-talk-text">${esc(res.explain)}</div></div>
              <div class="rc-talk"><div class="rc-talk-meta"><span class="pill pill-cyan">逼单</span><button class="btn btn-ghost btn-xs" data-copy-pitch="1" style="margin-left:auto">${icon('copy', 12)}复制</button></div><div class="rc-talk-text">${esc(res.close)}</div></div>
              <button class="btn btn-ghost btn-sm" id="pitch-append">${icon('plus', 14)}追加到脚本末尾（保存前）</button>
            </div>`;
            holder.querySelectorAll('[data-copy-pitch]').forEach((b) => b.addEventListener('click', () => LP.copyText(b.dataset.copyPitch === '0' ? res.explain : res.close, b)));
            holder.querySelector('#pitch-append').addEventListener('click', () => {
              if (!state.draft) { LP.toast('请先生成或打开一个脚本草稿', 'warn'); return; }
              const pname = res.product.name;
              state.draft.sections.push({ key: 'explain', name: '讲解', duration: 15, productId: res.product.id, productName: pname, content: res.explain });
              state.draft.sections.push({ key: 'close', name: '逼单', duration: 10, productId: res.product.id, productName: pname, content: res.close });
              renderBody(); LP.toast('已将讲解 + 逼单话术追加到脚本', 'success');
            });
          } catch (e) { ctx.err(e); }
          btn.disabled = false; btn.innerHTML = icon('zap', 14) + '生成讲解 + 逼单话术';
        });
      }

      function bindBody() {
        const genBtn = box.querySelector('#gen-script');
        if (genBtn) genBtn.addEventListener('click', async () => {
          state.sessionId = box.querySelector('#gen-session').value;
          state.style = box.querySelector('#gen-style').value;
          state.templateId = box.querySelector('#gen-template').value;
          genBtn.disabled = true; genBtn.innerHTML = '<span class="spinner sm"></span>生成中…';
          try {
            const res = await ctx.call('generate_live_script', state.templateId ? { templateId: state.templateId, sessionId: state.sessionId, style: state.style } : { sessionId: state.sessionId, style: state.style });
            const d = res.draft;
            state.draft = { id: null, title: d.title, sessionId: state.sessionId, style: d.style, sections: clone(d.sections), template: false, version: 0 };
            LP.toast(res.fromTemplate ? `已基于模板「${res.fromTemplate}」生成脚本` : `已生成 ${d.sections.length} 个环节、约 ${d.totalDuration} 分钟的脚本`, 'success');
            if (res.guard && res.guard.total > 0) LP.toast(`检测到 ${res.guard.total} 个风险词，可在 11 号模块检测并替换`, 'warn');
            renderBody();
            box.querySelector('#ed-col').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } catch (e) { ctx.err(e); genBtn.disabled = false; genBtn.innerHTML = icon('sparkles', 15) + '生成整场脚本'; }
        });
        const emptyBtn = box.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => box.querySelector('#gen-script').click());
        box.querySelectorAll('[data-load-script]').forEach((b) => b.addEventListener('click', () => {
          const s = state.scripts.find((x) => x.id === b.dataset.loadScript);
          if (!s) return;
          state.draft = Object.assign(clone(s), { sections: clone(s.sections), _savedAt: s.updatedAt });
          LP.toast(`已载入《${s.title}》v${s.version}`, 'info');
          renderBody();
        }));
        box.querySelector('#gen-session').addEventListener('change', (e) => { state.sessionId = e.target.value; });
        box.querySelector('#gen-style').addEventListener('change', (e) => { state.style = e.target.value; });
        box.querySelector('#gen-template').addEventListener('change', (e) => { state.templateId = e.target.value; });
        bindEditor(); bindPitch();
      }

      function renderBody() {
        box.innerHTML = bodyHTML();
        bindBody();
        const d = state.draft;
        if (d) {
          const first = box.querySelector('.script-sec textarea');
          if (first && first.scrollHeight > 74) { first.style.height = 'auto'; first.style.height = first.scrollHeight + 'px'; }
        }
      }
    }
  };

  /* ================================================================
     02 排品与选品
     ================================================================ */
  PAGES['02'] = {
    title: '排品与选品',
    async render(root, ctx) {
      const state = { sessions: [], products: [], sessionId: '', draft: null, filter: '', typeFilter: '', dirty: false, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'layers', title: '排品与选品',
        desc: '确定直播商品顺序与策略：商品分类（引流 / 利润 / 福利）、目标 GMV 拆解、库存校验、拖拽排序，保存前会二次确认。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微生成排品</button>`
      }) + `<div id="m02">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m02');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('帮我准备明天晚8点的美妆专场'));
      try {
        const [ref, prod] = await Promise.all([ctx.get('/api/ref/sessions'), ctx.get('/api/ref/products')]);
        state.sessions = ref.sessions; state.products = prod.products;
        const p = state.sessions.find((s) => s.status === 'planned') || state.sessions[0];
        state.sessionId = p ? p.id : '';
        await loadSession(state.sessionId);
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      async function loadSession(sessionId) {
        state.sessionId = sessionId;
        const res = await ctx.call('get_schedule', { sessionId });
        const session = state.sessions.find((s) => s.id === sessionId);
        if (res.schedule) {
          state.draft = clone(res.schedule);
          state.draft.items.forEach((it) => { const p = state.products.find((x) => x.id === it.productId); if (p) { it.stock = p.stock; it.marginRate = p.marginRate; } });
        } else {
          state.draft = { id: null, sessionId, targetGmv: (session && session.gmvTarget) || 100000, items: [], version: 0 };
        }
        state.dirty = false;
      }

      function recalc() {
        const d = state.draft;
        d.items.forEach((it, i) => {
          it.order = i + 1;
          it.price = Math.max(0.01, Number(it.price) || 0);
          it.targetGmv = Math.max(0, Number(it.targetGmv) || 0);
          it.units = it.price > 0 ? Math.ceil(it.targetGmv / it.price) : 0;
          const p = state.products.find((x) => x.id === it.productId);
          if (p) { it.stock = p.stock; it.marginRate = p.marginRate; }
        });
      }

      function summaryHTML() {
        const d = state.draft; recalc();
        const total = d.items.reduce((a, b) => a + b.targetGmv, 0);
        const units = d.items.reduce((a, b) => a + b.units, 0);
        const wMargin = total > 0 ? Math.round(d.items.reduce((a, b) => a + b.targetGmv * (b.marginRate || 0), 0) / total) : 0;
        const diff = Math.round(total - d.targetGmv);
        const warn = [];
        d.items.forEach((it) => { if (it.units > it.stock) warn.push(`「${it.name}」预计销量 ${it.units} 件，当前库存 ${it.stock} 件，缺口 ${it.units - it.stock} 件`); });
        return {
          tiles: `<div class="info-tiles">
            <div class="info-tile"><div class="it-label">方案总目标</div><div class="it-val">¥${LP.fmtCompact(total)}</div><div class="it-sub">${d.items.length} 款商品</div></div>
            <div class="info-tile"><div class="it-label">与场次目标差额</div><div class="it-val" style="color:${diff === 0 ? '#6ee7b7' : diff < 0 ? '#fde68a' : '#c7d2fe'}">${diff > 0 ? '+' : ''}¥${LP.fmtCompact(diff)}</div><div class="it-sub">场次目标 ¥${LP.fmtCompact(d.targetGmv)}</div></div>
            <div class="info-tile"><div class="it-label">预计总销量</div><div class="it-val">${LP.fmtNum(units)}<span style="font-size:11px;color:var(--text-3)"> 件</span></div><div class="it-sub">按当前价格测算</div></div>
            <div class="info-tile"><div class="it-label">加权毛利率</div><div class="it-val">${wMargin}%</div><div class="it-sub">按目标 GMV 加权</div></div>
          </div>`,
          warn: warn.length ? `<div class="banner banner-warn">${icon('alert', 15)}<span>${warn.map(esc).join('；')}</span></div>` : (d.items.length ? `<div class="banner banner-ok">${icon('check', 15)}<span>库存校验通过：当前排品预计销量均在库存范围内。</span></div>` : '')
        };
      }

      function itemsHTML() {
        const d = state.draft;
        if (!d.items.length) return LP.emptyHTML({ icon: 'layers', title: '排品表还是空的', desc: '点击「智能生成排品」按场次品类自动排品，或从右侧商品库手动加入商品。', action: '智能生成排品', actionIcon: 'sparkles' });
        return d.items.map((it, i) => `<div class="sched-row" draggable="true" data-idx="${i}">
          <span class="sched-handle" title="拖拽排序">${icon('grip', 16)}</span>
          <span class="sched-order">${i + 1}</span>
          <div class="sched-main"><div class="sched-name">${esc(it.name)}</div><div class="sched-sub">库存 ${it.stock} · 毛利 ${it.marginRate}% · 预计 ${it.units} 件${it.note ? ' · ' + esc(it.note) : ''}</div></div>
          <div class="sched-inputs">
            <select class="select" data-f="type" title="商品类型">${talkTypes.map((t) => `<option${t === it.type ? ' selected' : ''}>${t}</option>`).join('')}</select>
            <input class="input" data-f="price" type="number" min="0.01" step="1" value="${it.price}" title="直播间价格（元）">
            <input class="input" data-f="targetGmv" type="number" min="0" step="500" value="${it.targetGmv}" title="目标 GMV（元）">
          </div>
          <div class="sched-row-actions">
            <button class="icon-btn" data-move="-1" title="上移">${icon('arrowUp', 14)}</button>
            <button class="icon-btn" data-move="1" title="下移">${icon('arrowDown', 14)}</button>
            <button class="icon-btn" data-del title="移除">${icon('x', 15)}</button>
          </div>
        </div>`).join('');
      }

      function productsHTML() {
        const list = state.products.filter((p) => {
          if (state.typeFilter && p.type !== state.typeFilter) return false;
          if (state.filter && !(p.name.toLowerCase().includes(state.filter) || p.sku.toLowerCase().includes(state.filter))) return false;
          return true;
        });
        if (!list.length) return `<div class="tiny faint" style="padding:14px 4px">没有匹配的商品</div>`;
        return list.map((p) => `<div class="glass product-card spot">
          <div class="pc-top"><span class="pill ${p.type === '利润' ? 'pill-purple' : p.type === '引流' ? 'pill-cyan' : 'pill-warn'}">${esc(p.type)}</span><span class="pill ${p.stockStatus === '充足' ? 'pill-ok' : p.stockStatus === '紧张' ? 'pill-warn' : 'pill-danger'}">库存 ${p.stockStatus} · ${p.stock}</span><span class="tiny faint mono" style="margin-left:auto">${esc(p.sku)}</span></div>
          <div class="product-name">${esc(p.name)}</div>
          <div class="product-meta">${esc(p.category)} · ${esc(p.spec)}</div>
          <div class="row-between" style="margin-top:8px"><span class="product-price">¥${esc(p.price)}<small>成本 ¥${esc(p.cost)} · 毛利 ${esc(p.marginRate)}%</small></span><button class="btn btn-soft btn-xs" data-add-prod="${esc(p.id)}">${icon('plus', 12)}加入</button></div>
        </div>`).join('');
      }

      function bodyHTML() {
        const d = state.draft;
        return `<div class="two-col">
          <div class="glass card spot">
            ${LP.ui.cardHead('排品方案', { icon: 'layers', sub: d.id ? `已保存 v${d.version}${state.dirty ? ' · 有未保存修改' : ''}` : '未保存草稿', actions: `<button class="btn btn-soft btn-sm" id="gen-sched">${icon('sparkles', 14)}智能生成排品</button><button class="btn btn-primary btn-sm" id="save-sched">${icon('save', 14)}保存排品</button>` })}
            <div class="inline-fields" style="margin-bottom:10px">
              <div class="field" style="flex:1.4"><label class="field-label">直播场次</label><select class="select" id="sch-session">${LP.ui.sessionOptions(state.sessions, state.sessionId)}</select></div>
              <div class="field w-sm"><label class="field-label">目标 GMV（元）</label><input class="input mono" id="sch-target" type="number" min="1000" step="1000" value="${d.targetGmv}"></div>
            </div>
            <div id="sched-items">${itemsHTML()}</div>
            <div class="inline-fields" style="margin-top:12px">
              <div class="field"><label class="field-label">从商品库加入排品</label><select class="select" id="add-prod-sel"></select></div>
              <button class="btn btn-ghost btn-sm" id="add-prod-btn" style="height:39px">${icon('plus', 14)}加入排品</button>
            </div>
            <div class="divider"></div>
            <div id="sched-summary"></div>
            <div id="sched-warn" style="margin-top:10px"></div>
            ${state.dirty ? `<div class="banner banner-warn" style="margin-top:10px">${icon('info', 15)}<span>排品有未保存的修改，点击右上角「保存排品」后生效（高风险操作会二次确认）。</span></div>` : ''}
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('商品库与库存', { icon: 'gem', sub: `${state.products.length} 款`, actions: `<button class="btn btn-ghost btn-sm" id="new-prod">${icon('plus', 14)}新增商品</button>` })}
            <div class="input-affix" style="margin-bottom:10px"><span class="affix">${icon('search', 15)}</span><input class="input" id="prod-search" placeholder="搜索商品名称 / SKU" value="${esc(state.filter)}"></div>
            <div class="chip-row" id="prod-type-chips" style="margin-bottom:11px">${['', ...talkTypes].map((t) => `<button class="chip chip-sm${state.typeFilter === t ? ' active' : ''}" data-type="${esc(t)}">${t || '全部'}</button>`).join('')}</div>
            <div class="product-grid" id="prod-list">${productsHTML()}</div>
          </div>
        </div>`;
      }

      function updateAddSelect() {
        const sel = box.querySelector('#add-prod-sel'); if (!sel) return;
        const inDraft = new Set(state.draft.items.map((x) => x.productId));
        const avail = state.products.filter((p) => !inDraft.has(p.id));
        sel.innerHTML = avail.length ? avail.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}（¥${p.price} · ${p.type}）</option>`).join('') : '<option value="">— 商品已全部加入 —</option>';
      }

      function refreshSummary() {
        const s = summaryHTML();
        box.querySelector('#sched-summary').innerHTML = s.tiles;
        box.querySelector('#sched-warn').innerHTML = s.warn;
      }

      function refreshItems() {
        const holder = box.querySelector('#sched-items');
        holder.innerHTML = itemsHTML();
        bindItems();
        updateAddSelect();
        refreshSummary();
      }

      function bindItems() {
        const holder = box.querySelector('#sched-items');
        const d = state.draft;
        const emptyBtn = holder.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => box.querySelector('#gen-sched').click());
        let dragIdx = null;
        holder.querySelectorAll('.sched-row').forEach((row) => {
          const idx = +row.dataset.idx;
          row.addEventListener('dragstart', (e) => { dragIdx = idx; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(idx)); } catch (err) { /* ignore */ } });
          row.addEventListener('dragend', () => { row.classList.remove('dragging'); holder.querySelectorAll('.drag-over').forEach((r) => r.classList.remove('drag-over')); });
          row.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; row.classList.add('drag-over'); });
          row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
          row.addEventListener('drop', (e) => {
            e.preventDefault(); row.classList.remove('drag-over');
            const to = +row.dataset.idx;
            if (dragIdx === null || dragIdx === to) return;
            const [m] = d.items.splice(dragIdx, 1); d.items.splice(to, 0, m);
            dragIdx = null; state.dirty = true; refreshItems();
          });
          row.querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener('change', () => {
            const f = inp.dataset.f;
            if (f === 'type') d.items[idx].type = inp.value;
            else d.items[idx][f] = Number(inp.value) || 0;
            state.dirty = true; refreshItems();
          }));
          row.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => {
            const to = idx + Number(b.dataset.move);
            if (to < 0 || to >= d.items.length) return;
            const [m] = d.items.splice(idx, 1); d.items.splice(to, 0, m);
            state.dirty = true; refreshItems();
          }));
          const del = row.querySelector('[data-del]');
          if (del) del.addEventListener('click', () => { d.items.splice(idx, 1); state.dirty = true; refreshItems(); });
        });
      }

      function renderBody() {
        box.innerHTML = bodyHTML();
        bindItems(); updateAddSelect(); refreshSummary();
        const d = state.draft;
        // 场次
        box.querySelector('#sch-session').addEventListener('change', async (e) => {
          try { await loadSession(e.target.value); renderBody(); } catch (err) { ctx.err(err); }
        });
        box.querySelector('#sch-target').addEventListener('change', (e) => {
          d.targetGmv = Math.max(0, Number(e.target.value) || 0); state.dirty = true; refreshSummary();
        });
        // 生成
        box.querySelector('#gen-sched').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>生成中';
          try {
            const targetGmv = Math.max(1000, Number(box.querySelector('#sch-target').value) || d.targetGmv);
            const res = await ctx.call('generate_product_schedule', { sessionId: state.sessionId, targetGmv });
            const g = res.draft;
            state.draft = { id: d.id, sessionId: state.sessionId, targetGmv: g.targetGmv, version: d.version || 0, items: g.items.map((it) => ({ productId: it.productId, name: it.name, type: it.type, price: it.price, targetGmv: it.targetGmv, order: it.order, note: it.note })) };
            state.dirty = true;
            renderBody();
            LP.toast(`已按「${g.sessionTitle}」生成 ${g.items.length} 款商品的排品方案，保存后生效`, 'success');
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('sparkles', 14) + '智能生成排品'; }
        });
        // 保存
        box.querySelector('#save-sched').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          if (!d.items.length) { LP.toast('排品表为空，请先添加商品', 'warn'); return; }
          if (d.items.some((it) => !it.productId)) { LP.toast('存在无效商品，请移除后重试', 'warn'); return; }
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
          try {
            recalc();
            const res = await ctx.call('save_schedule', {
              id: d.id || undefined, sessionId: state.sessionId, targetGmv: Math.max(1000, Number(d.targetGmv) || 0),
              items: d.items.map((it) => ({ productId: it.productId, type: it.type, price: it.price, targetGmv: it.targetGmv, note: it.note || '' }))
            });
            LP.toast(res.summary, 'success');
            await loadSession(state.sessionId);
            renderBody();
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('save', 14) + '保存排品'; }
        });
        // 加入排品
        box.querySelector('#add-prod-btn').addEventListener('click', () => {
          const pid = box.querySelector('#add-prod-sel').value;
          const p = state.products.find((x) => x.id === pid);
          if (!p) return;
          if (d.items.some((x) => x.productId === pid)) { LP.toast('该商品已在排品表中', 'info'); return; }
          d.items.push({ productId: p.id, name: p.name, type: p.type, price: p.price, targetGmv: Math.max(1000, Math.round((d.targetGmv * 0.15) / 100) * 100), order: d.items.length + 1, note: '' });
          state.dirty = true; refreshItems(); LP.toast(`已加入「${p.name}」`, 'success');
        });
        // 商品库
        const searchInput = box.querySelector('#prod-search');
        searchInput.addEventListener('input', LP.debounce(() => { state.filter = searchInput.value.trim().toLowerCase(); box.querySelector('#prod-list').innerHTML = productsHTML(); bindProdCards(); }, 180));
        box.querySelectorAll('#prod-type-chips [data-type]').forEach((b) => b.addEventListener('click', () => {
          state.typeFilter = b.dataset.type;
          box.querySelectorAll('#prod-type-chips [data-type]').forEach((x) => x.classList.toggle('active', x === b));
          box.querySelector('#prod-list').innerHTML = productsHTML(); bindProdCards();
        }));
        bindProdCards();
        box.querySelector('#new-prod').addEventListener('click', openNewProduct);
      }

      function bindProdCards() {
        box.querySelectorAll('[data-add-prod]').forEach((b) => b.addEventListener('click', () => {
          const p = state.products.find((x) => x.id === b.dataset.addProd);
          const d = state.draft;
          if (!p || d.items.some((x) => x.productId === p.id)) { LP.toast('该商品已在排品表中', 'info'); return; }
          d.items.push({ productId: p.id, name: p.name, type: p.type, price: p.price, targetGmv: Math.max(1000, Math.round((d.targetGmv * 0.15) / 100) * 100), order: d.items.length + 1, note: '' });
          state.dirty = true; refreshItems(); LP.toast(`已加入「${p.name}」`, 'success');
        }));
      }

      function openNewProduct() {
        const body = document.createElement('div');
        body.innerHTML = `<div class="form-grid">
          <div class="field full"><label class="field-label">商品名称 <span class="req">*</span></label><input class="input" id="np-name" maxlength="60" placeholder="如：玻尿酸修护精华水"></div>
          <div class="field"><label class="field-label">品类 <span class="req">*</span></label><select class="select" id="np-cat">${LP.ui.options((LP.state.meta || {}).categories || [], '美妆护肤')}</select></div>
          <div class="field"><label class="field-label">商品类型</label><select class="select" id="np-type">${LP.ui.options(talkTypes, '利润')}</select></div>
          <div class="field"><label class="field-label">直播间售价（元） <span class="req">*</span></label><input class="input" id="np-price" type="number" min="0.01" step="0.01" placeholder="99"></div>
          <div class="field"><label class="field-label">成本（元）</label><input class="input" id="np-cost" type="number" min="0" step="0.01" placeholder="默认按售价 35% 估算"></div>
          <div class="field"><label class="field-label">库存</label><input class="input" id="np-stock" type="number" min="0" step="1" value="500"></div>
          <div class="field"><label class="field-label">规格</label><input class="input" id="np-spec" maxlength="40" placeholder="如：100ml/瓶"></div>
        </div>`;
        LP.modal({
          title: icon('plus', 18) + ' 新增商品', bodyEl: body,
          actions: [
            { label: '取消', variant: 'ghost' },
            { label: '保存商品', variant: 'primary', close: false, onClick: async (close, btn) => {
                const name = body.querySelector('#np-name').value.trim();
                const price = Number(body.querySelector('#np-price').value);
                if (!name) { LP.toast('请填写商品名称', 'warn'); return false; }
                if (!(price > 0)) { LP.toast('请填写有效的售价', 'warn'); return false; }
                btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
                try {
                  const cost = body.querySelector('#np-cost').value;
                  const res = await ctx.call('create_product', { name, category: body.querySelector('#np-cat').value, type: body.querySelector('#np-type').value, price, cost: cost === '' ? undefined : Number(cost), stock: Number(body.querySelector('#np-stock').value) || 0, spec: body.querySelector('#np-spec').value.trim() || undefined });
                  LP.toast(`已新增商品「${res.product.name}」`, 'success');
                  close(); await reloadProducts(); renderBody();
                  return true;
                } catch (e) { ctx.err(e); btn.disabled = false; btn.innerHTML = '保存商品'; return false; }
              } }
          ]
        });
      }

      async function reloadProducts() {
        const prod = await ctx.get('/api/ref/products');
        state.products = prod.products;
      }
    }
  };

  /* ================================================================
     03 话术生成
     ================================================================ */
  PAGES['03'] = {
    title: '话术生成',
    async render(root, ctx) {
      const state = { products: [], results: [], savedIds: new Set(), config: { productId: '', segment: '逼单', style: (LP.state.meta && LP.state.meta.preferences && LP.state.meta.preferences.talkStyle) || '亲切自然', count: 3, faq: '' }, busy: false };
      const SEGMENTS = (LP.state.meta || {}).segments || ['开场', '留人', '讲解', '逼单', '答疑', '过渡', '收尾'];
      root.innerHTML = LP.ui.pageHead({
        icon: 'message', title: '话术生成',
        desc: '按环节（开场 / 留人 / 逼单 / 答疑 / 过渡）与风格生成可直接使用的话术，支持批量生成、违禁词提示与一键入库。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微生成话术</button>`
      }) + `<div id="m03">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m03');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('生成一套逼单话术'));
      try { const prod = await ctx.get('/api/ref/products'); state.products = prod.products; } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      function configHTML() {
        const c = state.config;
        return `<div class="glass card spot">
          ${LP.ui.cardHead('生成配置', { icon: 'settings' })}
          <div class="stack">
            <div class="field"><label class="field-label">主推商品</label><select class="select" id="tk-product"><option value="">通用话术（不绑定商品）</option>${LP.ui.options(state.products.map((p) => ({ value: p.id, label: `${p.name} · ¥${p.price}` })), c.productId)}</select></div>
            <div class="field"><label class="field-label">话术环节</label><div class="chip-row" id="tk-segments">${SEGMENTS.map((s) => `<button class="chip chip-sm${c.segment === s ? ' active' : ''}" data-seg="${esc(s)}" title="${esc(SEG_DESC[s] || '')}">${esc(s)}</button>`).join('')}</div></div>
            <div class="field" id="tk-faq-wrap" style="${c.segment === '答疑' ? '' : 'display:none'}"><label class="field-label">用户问题（答疑环节）</label><input class="input" id="tk-faq" maxlength="80" placeholder="如：敏感肌能用吗" value="${esc(c.faq)}"></div>
            <div class="row" style="gap:10px;align-items:flex-end">
              <div class="field grow"><label class="field-label">话术风格</label><select class="select" id="tk-style">${LP.ui.options((LP.state.meta || {}).styles || [], c.style)}</select></div>
              <div class="field" style="flex:0 0 92px"><label class="field-label">条数</label><select class="select" id="tk-count">${[1, 2, 3, 4, 5, 6].map((n) => `<option${n === c.count ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
            </div>
            <button class="btn btn-primary btn-block" id="tk-gen">${icon('sparkles', 15)}生成话术</button>
            <button class="btn btn-ghost btn-block" id="tk-batch">${icon('list', 15)}批量生成（开场 · 留人 · 逼单）</button>
            <div class="banner banner-info">${icon('shield', 15)}<span>生成内容会自动标注违禁词 / 你的禁忌词，入库前可先到「违禁词预警」一键替换。</span></div>
          </div>
        </div>`;
      }

      function resultsHTML() {
        if (!state.results.length) {
          return `<div class="glass card">${LP.emptyHTML({ icon: 'message', title: '还没有生成话术', desc: '在左侧选择商品、环节与风格，点击「生成话术」；也可以让小微根据你的偏好自动生成并完成违禁词自查。', action: '让小微生成一套', actionIcon: 'sparkles' })}</div>`;
        }
        const list = state.results.map((it, i) => `<div class="talk-result" data-idx="${i}">
          <div class="tr-head"><span class="pill pill-brand">${esc(it.segment)}</span><span class="pill pill-purple">${esc(it.style)}</span>${it.productName ? `<span class="pill pill-muted">${esc(it.productName)}</span>` : '<span class="pill pill-muted">通用</span>'}${(it.banned || []).length ? `<span class="pill pill-danger">${icon('alert', 11)}风险词：${esc(it.banned.join('、'))}</span>` : `<span class="pill pill-ok">${icon('check', 11)}无违禁词</span>`}</div>
          <div class="tr-text">${esc(it.content)}</div>
          <div class="tr-foot"><span class="tiny faint">${it.wordCount || it.content.length} 字</span><div class="tr-actions"><button class="btn btn-ghost btn-xs" data-copy="${i}">${icon('copy', 12)}复制</button><button class="btn btn-soft btn-xs" data-save="${i}"${state.savedIds.has(i) ? ' disabled' : ''}>${icon('library', 12)}${state.savedIds.has(i) ? '已入库' : '入库'}</button></div></div>
        </div>`).join('');
        return `${list}`;
      }

      function bodyHTML() {
        return `<div class="two-col">
          <div>${configHTML()}</div>
          <div class="glass card spot">
            ${LP.ui.cardHead('生成结果', { icon: 'message', sub: state.results.length ? `${state.results.length} 条` : '', actions: state.results.length ? `<button class="btn btn-soft btn-sm" id="tk-save-all">${icon('library', 14)}全部入库</button><button class="btn btn-ghost btn-sm" id="tk-clear">清空</button>` : '' })}
            <div id="tk-results">${resultsHTML()}</div>
          </div>
        </div>`;
      }

      function refreshResults() {
        box.querySelector('#tk-results').innerHTML = resultsHTML();
        bindResults();
        const head = box.querySelector('.two-col > div:last-child .card-head');
        if (head) {
          const sub = head.querySelector('.card-sub'); if (sub) sub.textContent = state.results.length ? `${state.results.length} 条` : '';
          const actions = head.querySelector('.card-actions');
          if (state.results.length && !actions) {
            const div = document.createElement('div'); div.className = 'card-actions';
            div.innerHTML = `<button class="btn btn-soft btn-sm" id="tk-save-all">${icon('library', 14)}全部入库</button><button class="btn btn-ghost btn-sm" id="tk-clear">清空</button>`;
            head.appendChild(div);
          }
          if (!state.results.length && actions) actions.remove();
        }
      }

      function bindResults() {
        const holder = box.querySelector('#tk-results');
        holder.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => { const it = state.results[+b.dataset.copy]; if (it) LP.copyText(it.content, b); }));
        holder.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', async () => {
          const i = +b.dataset.save; const it = state.results[i];
          b.disabled = true; b.innerHTML = '<span class="spinner sm"></span>';
          try {
            const res = await ctx.call('save_talk_track_to_library', { content: it.content, segment: it.segment, style: it.style, productId: it.productId || '', productName: it.productName || '', tags: it.tags, source: '手动创建' });
            state.savedIds.add(i);
            LP.toast(res.saved.length ? '已存入话术库' : (res.skipped[0] ? res.skipped[0].reason : '已存在相同话术'), res.saved.length ? 'success' : 'info');
            refreshResults();
          } catch (e) { ctx.err(e); b.disabled = false; b.innerHTML = icon('library', 12) + '入库'; }
        }));
        const saveAll = holder.querySelector('#tk-save-all');
        if (saveAll) saveAll.addEventListener('click', async () => {
          saveAll.disabled = true; saveAll.innerHTML = '<span class="spinner sm"></span>入库中';
          try {
            const items = state.results.map((it) => ({ content: it.content, segment: it.segment, style: it.style, productId: it.productId || '', productName: it.productName || '', tags: it.tags }));
            const res = await ctx.call('save_talk_track_to_library', { items, source: '手动创建' });
            state.results.forEach((_, i) => state.savedIds.add(i));
            LP.toast(res.summary, 'success'); refreshResults();
          } catch (e) { ctx.err(e); saveAll.disabled = false; saveAll.innerHTML = icon('library', 14) + '全部入库'; }
        });
        const clear = holder.querySelector('#tk-clear');
        if (clear) clear.addEventListener('click', () => { state.results = []; state.savedIds.clear(); refreshResults(); });
        const emptyBtn = holder.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => LP.goAgent('生成一套逼单话术'));
      }

      function renderBody() {
        box.innerHTML = bodyHTML();
        bindResults();
        const c = state.config;
        box.querySelector('#tk-product').addEventListener('change', (e) => { c.productId = e.target.value; });
        box.querySelector('#tk-style').addEventListener('change', (e) => { c.style = e.target.value; });
        box.querySelector('#tk-count').addEventListener('change', (e) => { c.count = Number(e.target.value); });
        box.querySelector('#tk-faq').addEventListener('input', (e) => { c.faq = e.target.value; });
        box.querySelectorAll('#tk-segments [data-seg]').forEach((b) => b.addEventListener('click', () => {
          c.segment = b.dataset.seg;
          box.querySelectorAll('#tk-segments [data-seg]').forEach((x) => x.classList.toggle('active', x === b));
          box.querySelector('#tk-faq-wrap').style.display = c.segment === '答疑' ? '' : 'none';
        }));
        box.querySelector('#tk-gen').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>生成中…';
          try {
            const res = await ctx.call('generate_talk_track', { productId: c.productId || undefined, segment: c.segment, style: c.style, count: c.count, faq: c.segment === '答疑' ? c.faq : undefined });
            state.results = res.items; state.savedIds.clear();
            refreshResults();
            if (res.guard.totalHits > 0) LP.toast(`已生成 ${res.items.length} 条话术，检出风险词 ${res.guard.words.join('、')}，可一键替换或让我改写`, 'warn');
            else LP.toast(`已生成 ${res.items.length} 条「${c.segment}」话术（${c.style}）`, 'success');
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('sparkles', 15) + '生成话术'; }
        });
        box.querySelector('#tk-batch').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>批量生成中…';
          try {
            const all = [];
            for (const seg of ['开场', '留人', '逼单']) {
              const res = await ctx.call('generate_talk_track', { productId: c.productId || undefined, segment: seg, style: c.style, count: 2 });
              all.push(...res.items);
            }
            state.results = all; state.savedIds.clear(); refreshResults();
            LP.toast(`批量生成完成：共 ${all.length} 条（开场 / 留人 / 逼单各 2 条）`, 'success');
          } catch (err) { ctx.err(err); }
          btn.disabled = false; btn.innerHTML = icon('list', 15) + '批量生成（开场 · 留人 · 逼单）';
        });
      }
    }
  };

  /* ================================================================
     04 卖点提炼
     ================================================================ */
  PAGES['04'] = {
    title: '卖点提炼',
    async render(root, ctx) {
      const state = { products: [], productId: '', info: '', result: null, talk: null, imgName: '', busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'gem', title: '卖点提炼',
        desc: '从商品信息中提炼核心卖点、用户痛点与使用场景，按 FAB 结构组织，可手动增删并写回商品资料。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微提炼卖点</button>`
      }) + `<div id="m04">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m04');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('帮我提炼一下玻尿酸深层补水面膜的卖点'));
      try { const prod = await ctx.get('/api/ref/products'); state.products = prod.products; state.productId = state.products[0] ? state.products[0].id : ''; } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      function resultHTML() {
        const r = state.result;
        if (!r) return `<div class="glass card">${LP.emptyHTML({ icon: 'gem', title: '还没有提炼结果', desc: '在左侧选择商品（可补充商品信息或上传图片），点击「提炼核心卖点」，即可得到卖点、痛点、场景与 FAB 结构。', action: '开始提炼', actionIcon: 'sparkles' })}</div>`;
        const pts = r.points.map((p, i) => `<div class="list-item" style="border:1px solid rgba(146,160,255,.1);background:rgba(5,8,22,.3);margin-bottom:7px">
          <span class="rm-idx" style="width:24px;height:24px;border-radius:8px;display:grid;place-items:center;background:rgba(99,102,241,.18);color:#c7d2fe;font-family:var(--mono);font-size:11px;flex:0 0 24px">${i + 1}</span>
          <div class="grow"><div style="font-size:13px;font-weight:600">${esc(p.feature)}</div><div class="tiny faint" style="margin-top:2px">${esc(p.benefit)}${p.proof ? ' · ' + esc(p.proof) : ''}</div></div>
          <button class="icon-btn" data-del-point="${i}" title="删除卖点">${icon('x', 15)}</button>
        </div>`).join('');
        const tags = (arr, field, color) => arr.map((t, i) => `<span class="tag" style="height:26px">${esc(t)}<button data-del-tag="${field}:${i}" title="移除">${icon('x', 11)}</button></span>`).join('');
        return `<div class="glass card spot">
          ${LP.ui.cardHead(`「${r.name}」卖点提炼`, { icon: 'gem', actions: `<span class="pill pill-purple">${esc(r.category)}</span><span class="pill pill-cyan">${r.points.length} 个卖点</span>` })}
          <div class="section-title"><span class="st-bar"></span>核心卖点<span class="st-sub">可增删，写回商品资料时保存</span></div>
          ${pts || '<div class="tiny faint" style="margin-bottom:8px">暂无卖点，可在下方添加</div>'}
          <div class="input-group" style="margin-bottom:14px"><input class="input" id="sp-new-point" placeholder="手动添加一个卖点，如：无酒精配方更温和" maxlength="40"><button class="btn btn-soft" id="sp-add-point">${icon('plus', 14)}添加</button></div>
          <div class="section-title"><span class="st-bar"></span>用户痛点</div>
          <div class="chip-row" style="margin-bottom:8px">${tags(r.painPoints, 'pain', '#fda4af') || '<span class="tiny faint">暂无痛点</span>'}</div>
          <div class="input-group" style="margin-bottom:14px"><input class="input" id="sp-new-pain" placeholder="添加用户痛点，如：换季泛红" maxlength="20"><button class="btn btn-ghost" id="sp-add-pain">${icon('plus', 14)}添加</button></div>
          <div class="section-title"><span class="st-bar"></span>使用场景</div>
          <div class="chip-row" style="margin-bottom:8px">${tags(r.scenes, 'scene', '#a5f3fc') || '<span class="tiny faint">暂无场景</span>'}</div>
          <div class="input-group" style="margin-bottom:14px"><input class="input" id="sp-new-scene" placeholder="添加使用场景，如：出差旅行" maxlength="20"><button class="btn btn-ghost" id="sp-add-scene">${icon('plus', 14)}添加</button></div>
          <div class="section-title"><span class="st-bar"></span>FAB 结构</div>
          <div class="rc-mini-list" style="margin-bottom:14px">${r.fab.map((f) => `<div class="rc-mini"><span class="rm-idx">F</span><div class="rm-main"><div class="rm-title">${esc(f.f)}</div><div class="rm-sub"><b style="color:#c7d2fe">A</b> ${esc(f.a)} → <b style="color:#a5f3fc">B</b> ${esc(f.b)}</div></div></div>`).join('')}</div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" id="sp-save">${icon('save', 14)}写回商品资料</button>
            <button class="btn btn-soft btn-sm" id="sp-gen-talk">${icon('message', 14)}用卖点生成讲解话术</button>
          </div>
          ${state.talk ? `<div class="rc-talk" style="margin-top:12px"><div class="rc-talk-meta"><span class="pill pill-brand">讲解</span><span class="pill pill-purple">${esc(state.talk.style)}</span><button class="btn btn-ghost btn-xs" id="sp-copy-talk" style="margin-left:auto">${icon('copy', 12)}复制</button></div><div class="rc-talk-text">${esc(state.talk.content)}</div></div>` : ''}
        </div>`;
      }

      function isDirty() {
        const p = state.products.find((x) => x.id === state.productId);
        if (!p || !state.result) return false;
        return JSON.stringify(p.sellingPoints) !== JSON.stringify(state.result.points.map((x) => x.feature)) || JSON.stringify(p.painPoints) !== JSON.stringify(state.result.painPoints) || JSON.stringify(p.scenes) !== JSON.stringify(state.result.scenes);
      }

      function refreshResult() {
        box.querySelector('#sp-result').innerHTML = resultHTML();
        bindResult();
      }

      function bindResult() {
        const holder = box.querySelector('#sp-result');
        const r = state.result;
        const emptyBtn = holder.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => box.querySelector('#sp-gen').click());
        if (!r) return;
        holder.querySelectorAll('[data-del-point]').forEach((b) => b.addEventListener('click', () => { r.points.splice(+b.dataset.delPoint, 1); r.fab = r.points.slice(0, 3).map((p, i) => ({ f: p.feature, a: ['核心优势之一', '体验加分项', '差异化亮点'][i % 3], b: p.benefit })); refreshResult(); }));
        holder.querySelectorAll('[data-del-tag]').forEach((b) => b.addEventListener('click', () => {
          const [field, i] = b.dataset.delTag.split(':');
          const key = field === 'pain' ? 'painPoints' : 'scenes';
          r[key].splice(+i, 1); refreshResult();
        }));
        const addVal = (inputSel, key, max) => {
          const inp = holder.querySelector(inputSel); const v = inp.value.trim();
          if (!v) { LP.toast('请输入内容', 'warn'); return; }
          if (r[key].includes(v)) { LP.toast('已存在相同内容', 'info'); return; }
          r[key].push(v.slice(0, max || 20)); refreshResult();
          const again = box.querySelector(inputSel); if (again) again.focus();
        };
        const addPoint = () => {
          const inp = holder.querySelector('#sp-new-point'); const v = inp.value.trim();
          if (!v) { LP.toast('请输入卖点', 'warn'); return; }
          r.points.push({ feature: v, benefit: '手动补充卖点', proof: '' });
          if (r.fab.length < 3) r.fab.push({ f: v, a: '手动补充', b: '手动补充卖点' });
          refreshResult();
        };
        holder.querySelector('#sp-add-point').addEventListener('click', addPoint);
        holder.querySelector('#sp-new-point').addEventListener('keydown', (e) => { if (e.key === 'Enter') addPoint(); });
        holder.querySelector('#sp-add-pain').addEventListener('click', () => addVal('#sp-new-pain', 'painPoints'));
        holder.querySelector('#sp-add-scene').addEventListener('click', () => addVal('#sp-new-scene', 'scenes'));
        holder.querySelector('#sp-save').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
          try {
            const res = await ctx.call('save_selling_points', { productId: state.productId, points: r.points.map((x) => x.feature), painPoints: r.painPoints, scenes: r.scenes });
            const idx = state.products.findIndex((x) => x.id === res.product.id);
            if (idx >= 0) state.products[idx] = Object.assign({}, state.products[idx], res.product);
            LP.toast(res.summary, 'success'); refreshResult();
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('save', 14) + '写回商品资料'; }
        });
        holder.querySelector('#sp-gen-talk').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>生成中';
          try {
            const res = await ctx.call('generate_talk_track', { productId: state.productId, segment: '讲解', count: 1 });
            state.talk = res.items[0]; refreshResult();
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('message', 14) + '用卖点生成讲解话术'; }
        });
        const copyTalk = holder.querySelector('#sp-copy-talk');
        if (copyTalk) copyTalk.addEventListener('click', () => LP.copyText(state.talk.content, copyTalk));
      }

      function bodyHTML() {
        return `<div class="two-col">
          <div class="glass card spot">
            ${LP.ui.cardHead('商品信息', { icon: 'script' })}
            <div class="stack">
              <div class="field"><label class="field-label">选择商品库商品</label><select class="select" id="sp-product">${LP.ui.options(state.products.map((p) => ({ value: p.id, label: `${p.name}（${p.category} · ¥${p.price}）` })), state.productId)}</select></div>
              <div class="field"><label class="field-label">补充商品信息（选填）</label><textarea class="textarea" id="sp-info" rows="4" placeholder="例如：核心成分、规格、工艺、适用人群、和同类产品的差异…">${esc(state.info)}</textarea><div class="field-hint">补充信息越具体，提炼出的卖点越贴合商品。</div></div>
              <div class="field"><label class="field-label">上传商品图片（本机预览）</label>
                <div class="row"><input type="file" id="sp-img" accept="image/*" class="hidden"><button class="btn btn-ghost btn-sm" id="sp-img-btn">${icon('plus', 14)}选择图片</button><span class="tiny faint" id="sp-img-name">${esc(state.imgName || '支持 JPG / PNG，仅本机预览不上传')}</span></div>
                <div id="sp-img-preview" style="margin-top:8px"></div>
              </div>
              <button class="btn btn-primary btn-block" id="sp-gen">${icon('sparkles', 15)}提炼核心卖点</button>
              <div class="banner banner-info">${icon('info', 15)}<span>提炼后可手动增删卖点、痛点、场景，再点击「写回商品资料」保存到商品库。</span></div>
            </div>
          </div>
          <div id="sp-result">${resultHTML()}</div>
        </div>`;
      }

      function renderBody() {
        box.innerHTML = bodyHTML();
        bindResult();
        box.querySelector('#sp-product').addEventListener('change', (e) => { state.productId = e.target.value; state.result = null; state.talk = null; refreshResult(); });
        box.querySelector('#sp-info').addEventListener('input', (e) => { state.info = e.target.value; });
        const imgInput = box.querySelector('#sp-img'); const imgBtn = box.querySelector('#sp-img-btn');
        imgBtn.addEventListener('click', () => imgInput.click());
        imgInput.addEventListener('change', () => {
          const f = imgInput.files && imgInput.files[0]; if (!f) return;
          if (!/^image\//.test(f.type)) { LP.toast('请选择图片文件', 'warn'); return; }
          if (f.size > 4 * 1024 * 1024) { LP.toast('图片请小于 4MB', 'warn'); return; }
          state.imgName = f.name;
          const reader = new FileReader();
          reader.onload = () => { box.querySelector('#sp-img-name').textContent = f.name; box.querySelector('#sp-img-preview').innerHTML = `<img src="${reader.result}" alt="商品图片预览" style="max-width:180px;max-height:130px;border-radius:10px;border:1px solid var(--line)">`; };
          reader.readAsDataURL(f);
        });
        box.querySelector('#sp-gen').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>提炼中…';
          try {
            const res = await ctx.call('generate_selling_points', { productId: state.productId, info: state.info || undefined });
            state.result = Object.assign({ category: (state.products.find((p) => p.id === state.productId) || {}).category || '' }, res.result);
            state.talk = null; refreshResult();
            LP.toast(res.result.summary, 'success');
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('sparkles', 15) + '提炼核心卖点'; }
        });
      }
    }
  };

  /* ================================================================
     05 预热文案
     ================================================================ */
  PAGES['05'] = {
    title: '预热文案',
    async render(root, ctx) {
      const PLATFORMS = (LP.state.meta || {}).platforms || ['抖音', '视频号', '小红书', '快手', '朋友圈', '社群'];
      const state = { sessions: [], sessionId: '', platform: '抖音', type: '预告文案', style: (LP.state.meta && LP.state.meta.preferences && LP.state.meta.preferences.talkStyle) || '亲切自然', copies: [], history: [], busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'megaphone', title: '预热文案',
        desc: '按场次与平台生成直播预告文案、短视频脚本、社群 / 朋友圈文案，多平台适配并可推送到渠道（高风险操作需确认）。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微写预热文案</button>`
      }) + `<div id="m05">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m05');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('写一条抖音预热文案'));
      try {
        const ref = await ctx.get('/api/ref/sessions');
        state.sessions = ref.sessions;
        const p = state.sessions.find((s) => s.status === 'planned') || state.sessions[0];
        state.sessionId = p ? p.id : '';
      } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody(); loadHistory();

      async function loadHistory() {
        try { const res = await ctx.call('list_promo_copy', { limit: 8 }); state.history = res.items; const h = box.querySelector('#promo-history'); if (h) h.innerHTML = historyHTML(); bindHistory(); } catch (e) { /* ignore */ }
      }
      function historyHTML() {
        if (!state.history.length) return '<div class="tiny faint">还没有生成记录</div>';
        return state.history.slice(0, 8).map((h, i) => `<div class="list-item" style="padding:8px 6px"><span class="li-ico" style="width:26px;height:26px;flex-basis:26px">${icon('megaphone', 13)}</span><div class="li-main"><div class="li-title" style="font-size:12.5px">${esc(h.title)} <span class="pill pill-cyan" style="height:18px;font-size:10px">${esc(h.platform)}</span></div><div class="li-desc" style="font-size:11px">${LP.timeAgo(h.createdAt)} · ${esc((h.content || '').slice(0, 26))}…</div></div><button class="icon-btn" data-copy-history="${i}" title="复制">${icon('copy', 14)}</button></div>`).join('');
      }
      function bindHistory() { box.querySelectorAll('[data-copy-history]').forEach((b) => b.addEventListener('click', () => { const h = state.history[+b.dataset.copyHistory]; if (h) LP.copyText(h.content, b); })); }

      function bodyHTML() {
        return `<div class="two-col">
          <div class="stack">
            <div class="glass card spot">
              ${LP.ui.cardHead('生成设置', { icon: 'settings' })}
              <div class="stack">
                <div class="field"><label class="field-label">直播场次</label><select class="select" id="pm-session">${LP.ui.sessionOptions(state.sessions, state.sessionId)}</select></div>
                <div class="field"><label class="field-label">发布平台</label><div class="chip-row" id="pm-platforms">${PLATFORMS.map((p) => `<button class="chip chip-sm${state.platform === p ? ' active' : ''}" data-pf="${esc(p)}">${esc(p)}</button>`).join('')}</div></div>
                <div class="row" style="gap:10px">
                  <div class="field grow"><label class="field-label">文案类型</label><select class="select" id="pm-type">${LP.ui.options(['预告文案', '短视频脚本', '社群文案'], state.type)}</select></div>
                  <div class="field grow"><label class="field-label">风格</label><select class="select" id="pm-style">${LP.ui.options((LP.state.meta || {}).styles || [], state.style)}</select></div>
                </div>
                <button class="btn btn-primary btn-block" id="pm-gen">${icon('sparkles', 15)}生成预热文案</button>
                <div class="tiny faint">同一平台会生成 2 个版本（如悬念版 + 福利版），可分别复制或推送。</div>
              </div>
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('最近生成', { icon: 'clock' })}
              <div id="promo-history">${historyHTML()}</div>
            </div>
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('文案结果', { icon: 'megaphone', sub: state.copies.length ? `${state.platform} · ${state.copies.length} 条` : '' })}
            <div id="pm-result">${resultHTML()}</div>
          </div>
        </div>`;
      }

      function resultHTML() {
        if (!state.copies.length) return LP.emptyHTML({ icon: 'megaphone', title: '还没有预热文案', desc: '选择场次与平台后点击「生成预热文案」，即可得到适配该平台的标题、正文、话题标签与建议发布时间。', action: '立即生成', actionIcon: 'sparkles' });
        return state.copies.map((c, i) => `<div class="promo-card">
          <div class="pr-head"><span class="pill pill-cyan">${esc(state.platform)}</span><strong style="font-size:13.5px">${esc(c.title)}</strong><span class="tiny faint mono" style="margin-left:auto">${c.wordCount || c.content.length} 字</span></div>
          <div class="pr-content">${esc(c.content)}</div>
          ${c.hashtags && c.hashtags.length ? `<div class="pr-tags">${c.hashtags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
          <div class="pr-foot"><span class="tiny faint">${icon('clock', 11)} 建议发布：${esc(c.bestTime || '—')}</span><div class="row" style="gap:6px"><button class="btn btn-ghost btn-xs" data-copy-promo="${i}">${icon('copy', 12)}复制</button><button class="btn btn-soft btn-xs" data-push="${i}">${icon('send', 12)}推送到${esc(state.platform)}</button></div></div>
        </div>`).join('');
      }

      function bindResult() {
        const holder = box.querySelector('#pm-result');
        const emptyBtn = holder.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => box.querySelector('#pm-gen').click());
        holder.querySelectorAll('[data-copy-promo]').forEach((b) => b.addEventListener('click', () => { const c = state.copies[+b.dataset.copyPromo]; if (c) LP.copyText(c.content + (c.hashtags && c.hashtags.length ? '\n' + c.hashtags.join(' ') : ''), b); }));
        holder.querySelectorAll('[data-push]').forEach((b) => b.addEventListener('click', async () => {
          const c = state.copies[+b.dataset.push];
          b.disabled = true; b.innerHTML = '<span class="spinner sm"></span>推送中';
          try {
            const res = await ctx.call('push_message', { platform: state.platform, content: c.content + (c.hashtags && c.hashtags.length ? '\n' + c.hashtags.join(' ') : ''), target: '全部粉丝' });
            LP.toast(res.summary || '已推送', 'success');
            b.innerHTML = icon('check', 12) + '已推送';
          } catch (e) { ctx.err(e); b.disabled = false; b.innerHTML = icon('send', 12) + '推送到' + esc(state.platform); }
        }));
      }

      function renderBody() {
        box.innerHTML = bodyHTML();
        bindHistory(); bindResult();
        box.querySelector('#pm-session').addEventListener('change', (e) => { state.sessionId = e.target.value; });
        box.querySelector('#pm-type').addEventListener('change', (e) => { state.type = e.target.value; });
        box.querySelector('#pm-style').addEventListener('change', (e) => { state.style = e.target.value; });
        box.querySelectorAll('#pm-platforms [data-pf]').forEach((b) => b.addEventListener('click', () => {
          state.platform = b.dataset.pf;
          box.querySelectorAll('#pm-platforms [data-pf]').forEach((x) => x.classList.toggle('active', x === b));
        }));
        box.querySelector('#pm-gen').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>生成中…';
          try {
            const res = await ctx.call('generate_promo_copy', { sessionId: state.sessionId, platform: state.platform, type: state.type, style: state.style });
            state.copies = res.result.copies;
            box.innerHTML = bodyHTML(); bindHistory(); bindResult();
            LP.toast(`已生成 ${res.result.copies.length} 条「${state.platform}」预热文案`, 'success');
            loadHistory();
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('sparkles', 15) + '生成预热文案'; }
        });
      }
    }
  };

  /* ================================================================
     06 竞品分析
     ================================================================ */
  PAGES['06'] = {
    title: '竞品分析',
    async render(root, ctx) {
      const DIMS = [['talk', '话术拆解'], ['schedule', '排品策略'], ['price', '价格策略'], ['reference', '可借鉴点']];
      const state = { account: '', category: '美妆护肤', dims: ['talk', 'schedule', 'price', 'reference'], note: '', report: null, history: [], busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'target', title: '竞品分析',
        desc: '输入对标直播间账号，从话术、排品、价格策略与可借鉴点四个维度拆解，输出可落地的借鉴建议。',
        actions: `<button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微分析竞品</button>`
      }) + `<div id="m06">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m06');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('分析一下竞品「雅漾官方旗舰店」'));
      try { const h = await ctx.call('list_competitor_reports', {}); state.history = h.items; } catch (e) { /* ignore */ }
      if (!root.isConnected) return;
      renderBody();

      function reportHTML() {
        const r = state.report;
        if (!r) return `<div class="glass card">${LP.emptyHTML({ icon: 'target', title: '还没有分析结果', desc: '在左侧输入对标账号并选择分析维度，点击「开始分析」；也可以直接让小微分析某个竞品直播间。', action: '填入示例账号', actionIcon: 'wand' })}</div>`;
        return `<div class="competitor-hero">
            <div class="score-ring">${LP.ringSVG(r.overallScore, 92, '#8b5cf6', '#22d3ee')}<div style="position:relative;z-index:1;text-align:center"><div class="sr-val">${esc(r.overallScore)}</div><div class="sr-lab">综合评分</div></div></div>
            <div class="grow" style="min-width:200px">
              <div class="row"><strong style="font-size:18px">${esc(r.account)}</strong><span class="pill pill-cyan">${esc(r.category)}</span><span class="pill pill-purple">${esc(r.benchmark.talkStyle)}</span></div>
              <div class="small muted" style="margin-top:6px;line-height:1.7">${esc(r.summary)}</div>
              <div class="chip-row" style="margin-top:9px"><span class="tag">客单价 ¥${esc(r.benchmark.avgPrice)}</span><span class="tag">周开播 ${esc(r.benchmark.sessionsPerWeek)} 场</span><span class="tag">场均 ${esc(r.benchmark.avgDuration)} 分钟</span><span class="tag">场均在线 ${LP.fmtNum(r.benchmark.avgOnline)}</span></div>
            </div>
          </div>
          <div class="grid g2" style="margin-bottom:14px">${r.dimensions.map((d) => `<div class="glass dim-card spot">
            <div class="dim-score-row"><span class="ds-label">${esc(d.label)}</span><span class="tiny mono" style="color:#c7d2fe">${esc(d.score)} 分</span></div>
            <div class="progress thin" style="margin-bottom:10px"><div class="progress-fill" data-bar-w="${d.score}" style="width:0"></div></div>
            <ul class="dim-findings">${d.findings.map((f, i) => `<li><span class="num">0${i + 1}</span><span>${esc(f)}</span></li>`).join('')}</ul>
          </div>`).join('')}</div>
          <div class="two-col even" style="margin-bottom:14px">
            <div class="glass card spot">${LP.ui.cardHead('优势亮点', { icon: 'thumbsUp' })}<div class="rc-mini-list">${r.strengths.map((s) => `<div class="rc-mini"><span class="rm-idx" style="background:rgba(52,211,153,.16);color:#6ee7b7">${icon('check', 12)}</span><div class="rm-main"><div class="rm-title">${esc(s)}</div></div></div>`).join('')}</div></div>
            <div class="glass card spot">${LP.ui.cardHead('可优化空间', { icon: 'alert' })}<div class="rc-mini-list">${r.weaknesses.map((s) => `<div class="rc-mini"><span class="rm-idx" style="background:rgba(251,191,36,.16);color:#fde68a">${icon('alert', 12)}</span><div class="rm-main"><div class="rm-title">${esc(s)}</div></div></div>`).join('')}</div></div>
          </div>
          <div class="glass card spot">${LP.ui.cardHead('可落地借鉴建议', { icon: 'zap' })}
            ${r.takeaways.map((t, i) => `<div class="sugg-item"><span class="sg-num">${i + 1}</span><div class="grow"><div class="sg-title">${esc(t.title)} <span class="pill ${t.priority === '高' ? 'pill-cyan' : 'pill-muted'}" style="height:19px;font-size:10px">${esc(t.priority)}优先</span></div><div class="sg-desc">${esc(t.desc)}</div></div></div>`).join('')}
            ${r.note ? `<div class="tiny faint" style="margin-top:8px">${esc(r.note)}</div>` : ''}
            <div class="row" style="margin-top:10px"><button class="btn btn-soft btn-sm" data-go-agent-custom="根据竞品「${esc(r.account)}」的分析，帮我生成一套开场话术">${icon('sparkles', 14)}让小微生成借鉴话术</button></div>
          </div>`;
      }

      function bodyHTML() {
        return `<div class="two-col side-left">
          <div class="stack">
            <div class="glass card spot">
              ${LP.ui.cardHead('分析设置', { icon: 'settings' })}
              <div class="stack">
                <div class="field"><label class="field-label">对标直播间 / 账号 <span class="req">*</span></label><input class="input" id="comp-account" maxlength="60" placeholder="如：雅漾官方旗舰店" value="${esc(state.account)}"></div>
                <div class="field"><label class="field-label">所属品类</label><select class="select" id="comp-cat">${LP.ui.options((LP.state.meta || {}).categories || [], state.category)}</select></div>
                <div class="field"><label class="field-label">分析维度</label><div class="chip-row" id="comp-dims">${DIMS.map(([k, l]) => `<button class="chip chip-sm${state.dims.includes(k) ? ' active' : ''}" data-dim="${k}">${esc(l)}</button>`).join('')}</div></div>
                <div class="field"><label class="field-label">补充说明（选填）</label><textarea class="textarea" id="comp-note" rows="3" placeholder="例如：重点看它的逼单节奏和高客单套装策略">${esc(state.note)}</textarea></div>
                <button class="btn btn-primary btn-block" id="comp-run">${icon('target', 15)}开始分析</button>
              </div>
            </div>
            <div class="glass card spot">
              ${LP.ui.cardHead('历史分析', { icon: 'clock', sub: state.history.length ? `${state.history.length} 条` : '' })}
              ${state.history.length ? state.history.slice(0, 6).map((h) => `<div class="list-item" style="padding:8px 6px"><span class="li-ico" style="width:26px;height:26px;flex-basis:26px">${icon('target', 13)}</span><div class="li-main"><div class="li-title" style="font-size:12.5px">${esc(h.account)} <span class="pill pill-cyan" style="height:18px;font-size:10px">${esc(h.overallScore)} 分</span></div><div class="li-desc" style="font-size:11px">${esc(h.category)} · ${LP.timeAgo(h.generatedAt)}</div></div></div>`).join('') : '<div class="tiny faint">还没有历史分析记录</div>'}
            </div>
          </div>
          <div id="comp-result">${reportHTML()}</div>
        </div>`;
      }

      function bind() {
        box.querySelector('#comp-account').addEventListener('input', (e) => { state.account = e.target.value; });
        box.querySelector('#comp-cat').addEventListener('change', (e) => { state.category = e.target.value; });
        box.querySelector('#comp-note').addEventListener('input', (e) => { state.note = e.target.value; });
        box.querySelectorAll('#comp-dims [data-dim]').forEach((b) => b.addEventListener('click', () => {
          const k = b.dataset.dim;
          if (state.dims.includes(k)) { if (state.dims.length === 1) { LP.toast('至少保留一个分析维度', 'warn'); return; } state.dims = state.dims.filter((x) => x !== k); }
          else state.dims.push(k);
          b.classList.toggle('active');
        }));
        const emptyBtn = box.querySelector('[data-empty-action]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => { state.account = '雅漾官方旗舰店'; box.querySelector('#comp-account').value = state.account; box.querySelector('#comp-run').click(); });
        box.querySelectorAll('[data-go-agent-custom]').forEach((b) => b.addEventListener('click', () => LP.goAgent(b.dataset.goAgentCustom)));
        box.querySelector('#comp-run').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          if (!state.account.trim()) { LP.toast('请输入对标账号', 'warn'); box.querySelector('#comp-account').focus(); return; }
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>分析中…';
          try {
            const res = await ctx.call('analyze_competitor_live', { account: state.account.trim(), category: state.category, dimensions: state.dims, note: state.note || undefined });
            state.report = res.report;
            try { const h = await ctx.call('list_competitor_reports', {}); state.history = h.items; } catch (err) { /* ignore */ }
            renderBody();
            LP.toast(`已完成「${res.report.account}」竞品分析（${res.report.overallScore} 分）`, 'success');
            box.querySelector('#comp-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('target', 15) + '开始分析'; }
        });
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
      }
      function renderBody() { box.innerHTML = bodyHTML(); bind(); }
    }
  };

  /* ================================================================
     07 开播清单
     ================================================================ */
  PAGES['07'] = {
    title: '开播清单',
    async render(root, ctx) {
      if (ctx.travel[0] === 'travel') return LP.renderTravelReview(root, ctx);
      const state = { data: null, reminderDraft: null, busy: false };
      root.innerHTML = LP.ui.pageHead({
        icon: 'checklist', title: '开播清单',
        desc: '开播前检查与目标设定：GMV / 在线 / 转化目标、设备 / 货品 / 优惠券 / 流程检查项，以及开播提醒（设提醒会二次确认）。',
        actions: `<a class="btn btn-primary btn-sm" href="#/m/07/travel">旅游话术核验</a><button class="btn btn-ghost btn-sm" data-go-agent>${icon('sparkles', 14)}让小微检查清单</button>`
      }) + `<div id="m07">${LP.ui.skeleton(2)}</div>`;
      const box = root.querySelector('#m07');
      root.querySelector('[data-go-agent]').addEventListener('click', () => LP.goAgent('查看开播清单'));
      try { state.data = await ctx.call('query_checklist', {}); } catch (e) { box.innerHTML = `<div class="banner banner-danger">${icon('alert', 15)}<span>${esc(e.message)}</span></div>`; return; }
      if (!root.isConnected) return;
      renderBody();

      function leftHTML() {
        const d = state.data;
        const enabled = state.reminderDraft !== null ? state.reminderDraft : d.reminder.enabled;
        const rem = d.reminder;
        return `<div class="stack">
          <div class="glass card spot">
            ${LP.ui.cardHead('目标设定', { icon: 'target' })}
            <div class="field" style="margin-bottom:12px"><label class="field-label">直播场次</label><select class="select" id="ck-session">${LP.ui.sessionOptions(d.sessions || [], d.sessionId)}</select></div>
            <div class="ring-wrap" style="margin-bottom:14px">
              <div class="ring">${LP.ringSVG(d.progress.percent, 96, '#6366f1', '#22d3ee', 8)}<div style="position:relative;z-index:1;text-align:center"><div class="ring-val" data-ring-val>${d.progress.percent}%</div><div class="ring-lab">已完成</div></div></div>
              <div class="grow"><div style="font-size:14px;font-weight:600">${esc(d.sessionTitle)}</div><div class="small muted" style="margin-top:3px">${esc(d.date)} ${esc(d.startTime)} 开播</div><div class="small muted" style="margin-top:6px">已检查 <b class="mono" style="color:#6ee7b7">${d.progress.checked}</b> / ${d.progress.total} 项，待办 <b class="mono" style="color:#fde68a">${d.progress.total - d.progress.checked}</b> 项</div></div>
            </div>
            <div class="stack" style="gap:10px">
              <div class="field"><label class="field-label">目标 GMV（元）</label><input class="input mono" type="number" id="ck-gmv" min="0" step="1000" value="${esc(d.targets.gmv)}"></div>
              <div class="row" style="gap:10px">
                <div class="field grow"><label class="field-label">目标在线（人）</label><input class="input mono" type="number" id="ck-online" min="0" step="100" value="${esc(d.targets.online)}"></div>
                <div class="field grow"><label class="field-label">目标转化率（%）</label><input class="input mono" type="number" id="ck-conv" min="0" max="100" step="0.1" value="${esc(d.targets.conversion)}"></div>
              </div>
              <button class="btn btn-primary btn-block" id="ck-save-targets">${icon('save', 14)}保存目标</button>
            </div>
          </div>
          <div class="glass card spot">
            ${LP.ui.cardHead('开播提醒', { icon: 'bell', actions: `<button class="switch${enabled ? ' on' : ''}" id="ck-rem-switch" role="switch" aria-checked="${enabled}" title="开启 / 关闭提醒"></button>` })}
            <div class="reminder-box">
              <div class="row" style="gap:10px;align-items:flex-end;margin-bottom:10px">
                <div class="field" style="flex:0 0 110px"><label class="field-label">提醒时间</label><input class="input mono" type="time" id="ck-rem-time" value="${esc(rem.time || '19:30')}"></div>
                <div class="field grow"><label class="field-label">提醒渠道</label><select class="select" id="ck-rem-channel">${LP.ui.options(['站内通知', '桌面通知', '企业微信'], rem.channel || '站内通知')}</select></div>
              </div>
              <div class="field"><label class="field-label">提醒内容</label><input class="input" id="ck-rem-text" maxlength="120" value="${esc(rem.text || '')}" placeholder="开播前提醒内容"></div>
              <button class="btn btn-soft btn-block" id="ck-save-rem" style="margin-top:11px">${icon('bell', 14)}保存开播提醒</button>
              <div class="tiny faint" style="margin-top:8px">${rem.enabled ? `当前：${esc(rem.time)} · ${esc(rem.channel)} 已开启` : '当前未开启开播提醒'} · 设置提醒会弹出二次确认</div>
            </div>
          </div>
        </div>`;
      }

      function rightHTML() {
        const d = state.data;
        const groups = d.groups.map((g) => `<div class="check-group">
          <div class="check-group-title">${esc(g.name)}<span class="cg-count">${g.checked}/${g.total}</span></div>
          <div class="progress thin" style="margin-bottom:6px"><div class="progress-fill ${g.percent >= 100 ? 'ok' : ''}" data-bar-w="${g.percent}" style="width:0"></div></div>
          ${g.items.map((it) => `<div class="check-item${it.checked ? ' checked' : ''}" data-check="${esc(it.id)}" role="checkbox" aria-checked="${it.checked}" tabindex="0"><span class="check-box">${icon('check', 13)}</span><span class="ci-label">${esc(it.label)}</span></div>`).join('')}
        </div>`).join('');
        return `<div class="glass card spot">
          ${LP.ui.cardHead('检查清单', { icon: 'checklist', sub: `${d.progress.checked}/${d.progress.total} 已完成`, actions: `<button class="btn btn-ghost btn-sm" id="ck-all-done">${icon('check', 14)}全部勾选</button>` })}
          ${groups}
          <div class="divider"></div>
          <div class="input-group"><input class="input" id="ck-add-input" maxlength="60" placeholder="添加自定义检查项，如：确认直播间封面与标题"><button class="btn btn-soft" id="ck-add-btn">${icon('plus', 14)}添加</button></div>
        </div>`;
      }

      function applyData(next) { state.data = next; state.reminderDraft = null; renderBody(); }

      function bind() {
        const d = state.data;
        box.querySelector('#ck-session').addEventListener('change', async (e) => {
          try { const res = await ctx.call('query_checklist', { sessionId: e.target.value }); applyData(res); } catch (err) { ctx.err(err); }
        });
        box.querySelector('#ck-save-targets').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const gmv = Number(box.querySelector('#ck-gmv').value); const online = Number(box.querySelector('#ck-online').value); const conversion = Number(box.querySelector('#ck-conv').value);
          if (!(gmv >= 0) || !(online >= 0) || !(conversion >= 0 && conversion <= 100)) { LP.toast('请填写有效的目标数值', 'warn'); return; }
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
          try { const res = await ctx.call('save_checklist', { sessionId: d.sessionId, targets: { gmv, online, conversion } }); applyData(res); LP.toast('目标已保存并同步到开播清单', 'success'); }
          catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('save', 14) + '保存目标'; }
        });
        const sw = box.querySelector('#ck-rem-switch');
        sw.addEventListener('click', () => {
          const cur = state.reminderDraft !== null ? state.reminderDraft : d.reminder.enabled;
          state.reminderDraft = !cur; sw.classList.toggle('on', state.reminderDraft); sw.setAttribute('aria-checked', String(state.reminderDraft));
        });
        box.querySelector('#ck-save-rem').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const enabled = state.reminderDraft !== null ? state.reminderDraft : d.reminder.enabled;
          const time = box.querySelector('#ck-rem-time').value; const channel = box.querySelector('#ck-rem-channel').value; const text = box.querySelector('#ck-rem-text').value.trim();
          if (enabled && !time) { LP.toast('请选择提醒时间', 'warn'); return; }
          btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span>保存中';
          try {
            const res = await ctx.call('set_live_reminder', { sessionId: d.sessionId, enabled, time: time || d.reminder.time || '19:30', channel, text: text || undefined });
            d.reminder = res.reminder; state.reminderDraft = null;
            renderBody(); LP.toast(res.summary, 'success');
          } catch (err) { ctx.err(err); btn.disabled = false; btn.innerHTML = icon('bell', 14) + '保存开播提醒'; }
        });
        // 检查项
        box.querySelectorAll('[data-check]').forEach((el) => {
          const toggle = async () => {
            if (state.busy) return;
            const id = el.dataset.check; const item = d.items.find((x) => x.id === id); if (!item) return;
            const nextChecked = !item.checked;
            // 乐观更新
            item.checked = nextChecked; el.classList.toggle('checked', nextChecked); el.setAttribute('aria-checked', String(nextChecked));
            state.busy = true;
            try {
              const res = await ctx.call('save_checklist', { sessionId: d.sessionId, items: [{ id, checked: nextChecked }] });
              state.busy = false;
              // 局部更新进度，不整页重绘（保持点击位置）
              updateProgress(res);
            } catch (err) { item.checked = !nextChecked; el.classList.toggle('checked', !nextChecked); state.busy = false; ctx.err(err); }
          };
          el.addEventListener('click', toggle);
          el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
        });
        const allBtn = box.querySelector('#ck-all-done');
        if (allBtn) allBtn.addEventListener('click', async () => {
          if (d.progress.checked === d.progress.total) { LP.toast('所有检查项都已完成', 'info'); return; }
          allBtn.disabled = true;
          try {
            const items = d.items.filter((x) => !x.checked).map((x) => ({ id: x.id, checked: true }));
            const res = await ctx.call('save_checklist', { sessionId: d.sessionId, items });
            applyData(res); LP.toast('已全部勾选，开播前请再快速核对一遍', 'success');
          } catch (err) { ctx.err(err); allBtn.disabled = false; }
        });
        const addInput = box.querySelector('#ck-add-input');
        const addItem = async () => {
          const v = addInput.value.trim(); if (!v) { LP.toast('请输入检查项内容', 'warn'); return; }
          addInput.value = '';
          try { const res = await ctx.call('save_checklist', { sessionId: d.sessionId, addItems: [{ group: '自定义', label: v }] }); applyData(res); LP.toast(`已添加检查项「${v}」`, 'success'); }
          catch (err) { ctx.err(err); }
        };
        box.querySelector('#ck-add-btn').addEventListener('click', addItem);
        addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addItem(); });
        box.querySelectorAll('[data-bar-w]').forEach((el) => requestAnimationFrame(() => { el.style.width = el.dataset.barW + '%'; }));
      }

      function updateProgress(res) {
        // 用最新数据更新左栏进度与右栏分组计数，不重建整页（避免滚动与焦点丢失）
        const d = state.data;
        d.items = res.items; d.groups = res.groups; d.progress = res.progress;
        const ringVal = box.querySelector('[data-ring-val]'); if (ringVal) ringVal.textContent = res.progress.percent + '%';
        const ringCircle = box.querySelector('.ring svg circle:last-child');
        if (ringCircle) {
          const r = 42; const c = 2 * Math.PI * r;
          ringCircle.setAttribute('stroke-dashoffset', String(c * (1 - res.progress.percent / 100)));
        }
        box.querySelectorAll('.check-group').forEach((gEl, gi) => {
          const g = res.groups[gi]; if (!g) return;
          const count = gEl.querySelector('.cg-count'); if (count) count.textContent = `${g.checked}/${g.total}`;
          const bar = gEl.querySelector('[data-bar-w]'); if (bar) { bar.dataset.barW = g.percent; bar.style.width = g.percent + '%'; }
        });
        const sub = box.querySelector('.two-col .card-sub'); // 可能匹配多个，改用更精确选择
        const rightHeadSub = box.querySelector('#m07 .check-layout > div:last-child .card-sub');
        const subEl = rightHeadSub || sub; if (subEl) subEl.textContent = `${res.progress.checked}/${res.progress.total} 已完成`;
        const info = box.querySelector('.ring-wrap .grow'); if (info) info.innerHTML = `<div style="font-size:14px;font-weight:600">${esc(res.sessionTitle)}</div><div class="small muted" style="margin-top:3px">${esc(res.date)} ${esc(res.startTime)} 开播</div><div class="small muted" style="margin-top:6px">已检查 <b class="mono" style="color:#6ee7b7">${res.progress.checked}</b> / ${res.progress.total} 项，待办 <b class="mono" style="color:#fde68a">${res.progress.total - res.progress.checked}</b> 项</div>`;
      }

      function renderBody() {
        box.innerHTML = `<div class="check-layout">${leftHTML()}${rightHTML()}</div>`;
        bind();
      }
    }
  };
})();
