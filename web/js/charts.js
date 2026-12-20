/* 轻量 Canvas 图表库：折线 / 柱状 / 环形 / 雷达 / 迷你趋势，带入场动画与悬浮提示 */
(function () {
  'use strict';
  const LP = window.LP;
  const tip = () => document.getElementById('tooltip');
  function showTip(html, x, y) {
    const t = tip(); if (!t) return;
    t.innerHTML = html; t.classList.add('show');
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y - h - 10;
    if (left + w > window.innerWidth - 10) left = x - w - 14;
    if (top < 8) top = y + 16;
    t.style.left = left + 'px'; t.style.top = top + 'px';
  }
  function hideTip() { const t = tip(); if (t) t.classList.remove('show'); }
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function niceMax(v) {
    if (v <= 0) return 10;
    const exp = Math.floor(Math.log10(v));
    const f = v / Math.pow(10, exp);
    const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nf * Math.pow(10, exp);
  }
  function setup(canvas, opts) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    let w = rect.width || (canvas.parentElement ? canvas.parentElement.clientWidth : 0);
    if (!w) w = opts.width || 520;
    const h = opts.height || 220;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = '100%';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function animate(canvas, opts, drawFn) {
    if (canvas.__raf) cancelAnimationFrame(canvas.__raf);
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      drawFn(canvas, opts, 1, canvas.__hover === undefined ? -1 : canvas.__hover);
      return;
    }
    const start = performance.now(); const dur = opts.duration || 760;
    function frame(now) {
      const p = Math.min(1, (now - start) / dur);
      drawFn(canvas, opts, easeOut(p), canvas.__hover === undefined ? -1 : canvas.__hover);
      if (p < 1) canvas.__raf = requestAnimationFrame(frame);
    }
    canvas.__raf = requestAnimationFrame(frame);
  }

  function redraw(canvas) {
    if (!canvas.__cfg || !canvas.isConnected) return;
    const { opts, drawFn } = canvas.__cfg;
    const size = setup(canvas, opts);
    drawFn(canvas, opts, 1, canvas.__hover === undefined ? -1 : canvas.__hover, size);
  }
  function register(canvas, opts, drawFn) {
    canvas.__cfg = { opts, drawFn };
    const size = setup(canvas, opts);
    if (!canvas.__bound) {
      canvas.__bound = true;
      canvas.addEventListener('mouseleave', () => { canvas.__hover = -1; hideTip(); redraw(canvas); });
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => {
          if (!canvas.isConnected) { ro.disconnect(); return; }
          redraw(canvas);
        });
        ro.observe(canvas.parentElement || canvas);
        canvas.__ro = ro;
      }
    }
    animate(canvas, opts, drawFn);
    return size;
  }

  /* ================= 折线 / 面积图 ================= */
  function drawLine(canvas, opts, progress, hoverIdx, pre) {
    const size = pre || setup(canvas, opts);
    const { ctx, w, h } = size;
    ctx.clearRect(0, 0, w, h);
    const pts = opts.points || [];
    if (!pts.length) return;
    const pad = { l: opts.padL === undefined ? 46 : opts.padL, r: 14, t: 16, b: 26 };
    const pw = Math.max(10, w - pad.l - pad.r), ph = Math.max(10, h - pad.t - pad.b);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const maxY = niceMax(Math.max(...ys) * 1.08);
    const minY = opts.minY !== undefined ? opts.minY : 0;
    const X = (v) => pad.l + ((v - minX) / (maxX - minX || 1)) * pw;
    const Y = (v) => pad.t + ph - ((v - minY) / (maxY - minY || 1)) * ph;
    const c1 = opts.color || '#818cf8', c2 = opts.color2 || '#22d3ee';
    const xFmt = opts.xFormat || ((v) => v + (opts.xUnit || ''));
    const yFmt = opts.yFormat || ((v) => LP.fmtCompact(v));
    // 网格 & Y 轴
    ctx.font = '10.5px ' + getComputedStyle(document.body).fontFamily;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const v = minY + (maxY - minY) * (i / 4);
      const y = Y(v);
      ctx.strokeStyle = 'rgba(146,160,255,0.1)'; ctx.lineWidth = 1;
      ctx.setLineDash(i === 0 ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(150,160,196,0.82)';
      ctx.fillText(yFmt(v), pad.l - 7, y);
    }
    // 高亮窗口
    (opts.windows || []).forEach((win) => {
      const x1 = X(win.start), x2 = X(win.end);
      const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
      g.addColorStop(0, 'rgba(251,113,133,0.16)'); g.addColorStop(1, 'rgba(251,113,133,0.02)');
      ctx.fillStyle = g; ctx.fillRect(x1, pad.t, Math.max(2, x2 - x1), ph);
      ctx.strokeStyle = 'rgba(251,113,133,0.34)'; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x1, pad.t); ctx.lineTo(x1, pad.t + ph); ctx.moveTo(x2, pad.t); ctx.lineTo(x2, pad.t + ph); ctx.stroke(); ctx.setLineDash([]);
      if (win.label && x2 - x1 > 40) {
        ctx.fillStyle = 'rgba(253,164,175,0.95)'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.font = '600 10.5px ' + getComputedStyle(document.body).fontFamily;
        ctx.fillText(win.label, (x1 + x2) / 2, pad.t + 3);
      }
    });
    // X 轴标签
    ctx.fillStyle = 'rgba(150,160,196,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = '10.5px ' + getComputedStyle(document.body).fontFamily;
    const tickCount = Math.min(6, pts.length);
    for (let i = 0; i < tickCount; i++) {
      const idx = Math.round((pts.length - 1) * (i / Math.max(1, tickCount - 1)));
      ctx.fillText(xFmt(pts[idx].x), X(pts[idx].x), h - pad.b + 8);
    }
    // 裁剪动画
    const shown = Math.max(1, Math.floor(pts.length * progress));
    const vis = pts.slice(0, shown);
    ctx.save();
    ctx.beginPath(); ctx.rect(pad.l - 1, pad.t - 4, pw * Math.min(1, progress) + 6, ph + 8); ctx.clip();
    // 面积
    if (opts.area !== false) {
      const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
      grad.addColorStop(0, hexA(c1, 0.36)); grad.addColorStop(0.6, hexA(c2, 0.1)); grad.addColorStop(1, hexA(c2, 0));
      ctx.beginPath();
      ctx.moveTo(X(vis[0].x), pad.t + ph);
      vis.forEach((p) => ctx.lineTo(X(p.x), Y(p.y)));
      ctx.lineTo(X(vis[vis.length - 1].x), pad.t + ph); ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();
    }
    // 折线
    const lg = ctx.createLinearGradient(pad.l, 0, w - pad.r, 0);
    lg.addColorStop(0, c1); lg.addColorStop(1, c2);
    ctx.beginPath();
    vis.forEach((p, i) => (i === 0 ? ctx.moveTo(X(p.x), Y(p.y)) : ctx.lineTo(X(p.x), Y(p.y))));
    ctx.strokeStyle = lg; ctx.lineWidth = 2.3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.shadowColor = hexA(c1, 0.55); ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();
    // 末端光点
    if (progress >= 1 && vis.length) {
      const last = vis[vis.length - 1];
      const lx = X(last.x), ly = Y(last.y);
      ctx.beginPath(); ctx.arc(lx, ly, 6, 0, Math.PI * 2); ctx.fillStyle = hexA(c2, 0.22); ctx.fill();
      ctx.beginPath(); ctx.arc(lx, ly, 3, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    }
    // 悬浮
    if (hoverIdx >= 0 && hoverIdx < pts.length && progress >= 1) {
      const p = pts[hoverIdx]; const hx = X(p.x), hy = Y(p.y);
      ctx.strokeStyle = 'rgba(199,210,254,0.4)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, pad.t + ph); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(hx, hy, 5.5, 0, Math.PI * 2); ctx.fillStyle = '#0b1026'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = c2; ctx.stroke();
    }
    canvas.__geom = { pts, X, Y, pad, pw, ph, w, h };
  }
  function line(canvas, opts) {
    const o = Object.assign({ height: 220, type: 'line' }, opts);
    register(canvas, o, drawLine);
    canvas.onmousemove = (e) => {
      const g = canvas.__geom; if (!g) return;
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left;
      if (mx < g.pad.l - 6 || mx > g.w - g.pad.r + 6) { canvas.__hover = -1; hideTip(); redraw(canvas); return; }
      let best = 0; let bd = Infinity;
      g.pts.forEach((p, i) => { const d = Math.abs(g.X(p.x) - mx); if (d < bd) { bd = d; best = i; } });
      canvas.__hover = best;
      redraw(canvas);
      const p = g.pts[best]; const tipHtml = o.tooltip ? o.tooltip(p) : `<div class="tt-title">${LP.esc((o.xFormat || ((v) => v + (o.xUnit || '')))(p.x))}</div><div class="tt-row"><span class="tt-dot" style="background:${o.color2 || '#22d3ee'}"></span>${LP.esc((o.yFormat || ((v) => LP.fmtNum(Math.round(v))))(p.y))}</div>`;
      showTip(tipHtml, e.clientX, e.clientY);
    };
  }

  /* ================= 柱状图 ================= */
  function drawBar(canvas, opts, progress, hoverIdx, pre) {
    const size = pre || setup(canvas, opts);
    const { ctx, w, h } = size;
    ctx.clearRect(0, 0, w, h);
    const items = opts.items || [];
    if (!items.length) return;
    const pad = { l: 46, r: 12, t: 18, b: 28 };
    const pw = Math.max(10, w - pad.l - pad.r), ph = Math.max(10, h - pad.t - pad.b);
    const maxY = niceMax(Math.max(...items.map((i) => i.value)) * 1.08);
    const yFmt = opts.yFormat || ((v) => LP.fmtCompact(v));
    const font = getComputedStyle(document.body).fontFamily;
    ctx.font = '10.5px ' + font; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const v = maxY * (i / 4); const y = pad.t + ph - ph * (i / 4);
      ctx.strokeStyle = 'rgba(146,160,255,0.1)'; ctx.lineWidth = 1; ctx.setLineDash(i === 0 ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(150,160,196,0.8)'; ctx.fillText(yFmt(v), pad.l - 7, y);
    }
    const n = items.length; const slot = pw / n; const bw = Math.min(opts.barWidth || 30, slot * 0.56);
    items.forEach((it, i) => {
      const cx = pad.l + slot * i + slot / 2;
      const bh = (it.value / maxY) * ph * progress;
      const x = cx - bw / 2, y = pad.t + ph - bh;
      const hover = hoverIdx === i;
      const grad = ctx.createLinearGradient(0, y, 0, pad.t + ph);
      if (it.color) { grad.addColorStop(0, it.color); grad.addColorStop(1, hexA(it.color, 0.25)); }
      else { grad.addColorStop(0, hover ? '#a5b4fc' : '#818cf8'); grad.addColorStop(1, 'rgba(34,211,238,0.28)'); }
      ctx.beginPath();
      const rr = Math.min(6, bw / 2, bh / 2);
      ctx.moveTo(x, pad.t + ph); ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.lineTo(x + bw - rr, y); ctx.quadraticCurveTo(x + bw, y, x + bw, y + rr); ctx.lineTo(x + bw, pad.t + ph); ctx.closePath();
      ctx.fillStyle = grad;
      if (hover) { ctx.shadowColor = 'rgba(129,140,248,0.6)'; ctx.shadowBlur = 14; }
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = hover ? '#fff' : 'rgba(160,170,205,0.9)'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(it.label, cx, h - pad.b + 8);
    });
    canvas.__geom = { items, slot, pad, pw, ph, w, h };
  }
  function bar(canvas, opts) {
    const o = Object.assign({ height: 220, type: 'bar' }, opts);
    register(canvas, o, drawBar);
    canvas.onmousemove = (e) => {
      const g = canvas.__geom; if (!g) return;
      const r = canvas.getBoundingClientRect(); const mx = e.clientX - r.left;
      const idx = Math.floor((mx - g.pad.l) / g.slot);
      if (idx < 0 || idx >= g.items.length) { canvas.__hover = -1; hideTip(); redraw(canvas); return; }
      canvas.__hover = idx; redraw(canvas);
      const it = g.items[idx];
      const val = (opts.valueFormat || ((v) => LP.fmtNum(v)))(it.value);
      showTip(`<div class="tt-title">${LP.esc(it.tipTitle || it.label)}</div><div class="tt-row"><span class="tt-dot" style="background:${it.color || '#818cf8'}"></span>${LP.esc(val)}</div>`, e.clientX, e.clientY);
    };
  }

  /* ================= 环形图 ================= */
  function drawDonut(canvas, opts, progress, _hover, pre) {
    const size = pre || setup(canvas, opts);
    const { ctx, w, h } = size;
    ctx.clearRect(0, 0, w, h);
    const items = opts.items || [];
    const total = items.reduce((a, b) => a + b.value, 0) || 1;
    const cx = w / 2, cy = h / 2;
    const thickness = opts.thickness || Math.max(12, Math.min(w, h) * 0.14);
    const r = Math.min(w, h) / 2 - thickness / 2 - 4;
    let start = -Math.PI / 2;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(146,160,255,0.08)'; ctx.lineWidth = thickness; ctx.stroke();
    items.forEach((it) => {
      const ang = (it.value / total) * Math.PI * 2 * progress;
      if (ang <= 0) return;
      ctx.beginPath(); ctx.arc(cx, cy, r, start, start + ang);
      ctx.strokeStyle = it.color; ctx.lineWidth = thickness; ctx.lineCap = 'round';
      ctx.shadowColor = hexA(it.color, 0.5); ctx.shadowBlur = 10;
      ctx.stroke(); ctx.shadowBlur = 0;
      start += ang;
    });
    if (opts.centerValue !== undefined) {
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.round(Math.min(w, h) * 0.16) + 'px ' + getComputedStyle(document.body).fontFamily;
      ctx.fillText(String(opts.centerValue), cx, cy - (opts.centerLabel ? 6 : 0));
      if (opts.centerLabel) {
        ctx.fillStyle = 'rgba(160,170,205,0.9)'; ctx.font = '11px ' + getComputedStyle(document.body).fontFamily;
        ctx.fillText(opts.centerLabel, cx, cy + Math.round(Math.min(w, h) * 0.12));
      }
    }
  }
  function donut(canvas, opts) {
    const o = Object.assign({ height: 170, type: 'donut' }, opts);
    register(canvas, o, drawDonut);
  }

  /* ================= 雷达图 ================= */
  function drawRadar(canvas, opts, progress, _hover, pre) {
    const size = pre || setup(canvas, opts);
    const { ctx, w, h } = size;
    ctx.clearRect(0, 0, w, h);
    const items = opts.items || []; const n = items.length; if (!n) return;
    const cx = w / 2, cy = h / 2 + 2; const R = Math.min(w, h) / 2 - 42;
    const ang = (i) => -Math.PI / 2 + (Math.PI * 2 * i) / n;
    const font = getComputedStyle(document.body).fontFamily;
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const rr = R * ring / 4; const x = cx + Math.cos(ang(i)) * rr, y = cy + Math.sin(ang(i)) * rr; i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      ctx.closePath(); ctx.strokeStyle = 'rgba(146,160,255,0.16)'; ctx.lineWidth = 1; ctx.stroke();
    }
    for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang(i)) * R, cy + Math.sin(ang(i)) * R); ctx.strokeStyle = 'rgba(146,160,255,0.13)'; ctx.stroke(); }
    const c1 = opts.color || '#8b5cf6', c2 = opts.color2 || '#22d3ee';
    ctx.beginPath();
    items.forEach((it, i) => {
      const rr = R * Math.min(1, (it.score || 0) / 100) * progress;
      const x = cx + Math.cos(ang(i)) * rr, y = cy + Math.sin(ang(i)) * rr;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.closePath();
    const grad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    grad.addColorStop(0, hexA(c1, 0.42)); grad.addColorStop(1, hexA(c2, 0.3));
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = c2; ctx.lineWidth = 2; ctx.shadowColor = hexA(c2, 0.6); ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
    items.forEach((it, i) => {
      const rr = R * Math.min(1, (it.score || 0) / 100) * progress;
      const x = cx + Math.cos(ang(i)) * rr, y = cy + Math.sin(ang(i)) * rr;
      ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      const lx = cx + Math.cos(ang(i)) * (R + 22), ly = cy + Math.sin(ang(i)) * (R + 18);
      ctx.textAlign = Math.abs(Math.cos(ang(i))) < 0.25 ? 'center' : (Math.cos(ang(i)) > 0 ? 'left' : 'right');
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#c7d2fe'; ctx.font = '600 11.5px ' + font;
      ctx.fillText(it.label, lx, ly - 6);
      ctx.fillStyle = 'rgba(160,170,205,0.9)'; ctx.font = '10.5px ' + font;
      ctx.fillText((it.score || 0) + ' 分', lx, ly + 8);
    });
  }
  function radar(canvas, opts) {
    const o = Object.assign({ height: 250, type: 'radar' }, opts);
    register(canvas, o, drawRadar);
  }

  /* ================= 迷你趋势（无坐标） ================= */
  function drawSpark(canvas, opts, progress, _hover, pre) {
    const size = pre || setup(canvas, opts);
    const { ctx, w, h } = size; ctx.clearRect(0, 0, w, h);
    const vals = (opts.values || []).filter((v) => typeof v === 'number');
    if (vals.length < 2) return;
    const min = Math.min(...vals), max = Math.max(...vals); const span = max - min || 1;
    const pad = 4;
    const X = (i) => pad + (i / (vals.length - 1)) * (w - pad * 2);
    const Y = (v) => pad + (1 - (v - min) / span) * (h - pad * 2);
    const shown = Math.max(2, Math.floor(vals.length * progress));
    const color = opts.color || '#22d3ee';
    ctx.beginPath(); ctx.moveTo(X(0), h);
    for (let i = 0; i < shown; i++) ctx.lineTo(X(i), Y(vals[i]));
    ctx.lineTo(X(shown - 1), h); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, hexA(color, 0.3)); g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < shown; i++) { const x = X(i), y = Y(vals[i]); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }
  function sparkline(canvas, values, opts) {
    const o = Object.assign({ height: 40, values, type: 'spark', duration: 550 }, opts);
    register(canvas, o, drawSpark);
  }

  LP.Charts = { line, bar, donut, radar, sparkline, redraw, hideTip };
})();
