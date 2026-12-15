/* 대상지역 설정도: 올린 도면(사업지구·노선)에서 거리별 범위(예: 150·300·500m)를 그리고,
 * 범위별 조사항목 표(평가대상지역)와 주변 하천(국가·지방·소하천)을 함께 표시. prot.js 다음에 로드. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const DEF = {
    rows: [
      { d: 150, items: '동·식물상 (식물상 및 식생, 양서·파충류, 육상곤충류)' },
      { d: 300, items: '동·식물상 (포유류, 조류)' },
      { d: 500, items: '대기질, 소음·진동' },
    ],
    around: '육수생물상, 기상, 수질, 수리·수문, 친환경적 자원순환, 토지이용, 토양, 지형·지질, 경관',
    aroundHead: '사업지구 주변지역(수계)',
    title: '평 가 대 상 지 역',
    head: '사업지구',
    ringColor: '#222222',
    ringW: 1.8,
    ringBuf: 0.25,
    ringShow: true,
    fontPct: 100,
    river: { river_nat: true, river_loc: true, river_small: true },
  };
  const RIVER = [
    { id: 'river_nat', cls: '국가하천', color: '#1E4FD8' },
    { id: 'river_loc', cls: '지방하천', color: '#1E4FD8' },
    { id: 'river_small', cls: '소하천', color: '#2F80ED' },
  ];
  const T = () => {
    const o = App.opts.tgt = App.opts.tgt || {};
    Object.keys(DEF).forEach(k => { if (o[k] == null) o[k] = JSON.parse(JSON.stringify(DEF[k])); });
    return o;
  };
  const dists = () => T().rows.map(r => Number(r.d)).filter(v => v > 0);
  const fmtM = m => m >= 1000 ? (Math.round(m / 100) / 10) + 'km' : Math.round(m) + 'm';
  const refreshMaps = () => { App.liveSets.forEach(s => s.changed && s.changed()); };

  // ------------------------------------------------------------ 지도 그림
  const ringStroke = c => {
    const n = parseInt((c || '#ffffff').slice(1), 16), lum = ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11;
    return lum > 140 ? 'rgba(40,40,40,0.85)' : 'rgba(255,255,255,0.95)';   // 밝은 선은 어두운 테두리, 어두운 선은 흰 테두리
  };
  // 자동: 항공사진이면 흰색, 그 밖에는 검정
  const ringCol = () => (String(T().ringColor).toLowerCase() === '#ffffff' ? '#ffffff' : '#222222');   // 검정 / 하양
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
  // 거리 상자 위치: 도면 가운데를 지나는 세로선과 범위선이 만나는 가장 위쪽 점 (모든 상자가 한 줄로 가운데 정렬)
  function ringTops(f, set) {
    const ext = set && set.viewExtent, se = App.sitesExtent && App.sitesExtent();
    const ek = (ext ? ext.map(v => Math.round(v)).join(',') : '-') + '|' + (se ? se.map(v => Math.round(v)).join(',') : ''), k = '__rt_' + (set ? set.id : 0);
    if (f[k + 'key'] === ek) return f[k];
    const g = f.getGeometry(), polys = g.getType() === 'MultiPolygon' ? g.getPolygons() : [g], out = [];
    const cx = se ? (se[0] + se[2]) / 2 : null;
    polys.forEach(p => {
      const ring = p.getLinearRing(0).getCoordinates(), pe = ol.extent.boundingExtent(ring);
      const x = cx != null && cx > pe[0] && cx < pe[2] ? cx : (pe[0] + pe[2]) / 2;
      let best = null;
      for (let i = 0; i < ring.length - 1; i++) { const a = ring[i], b = ring[i + 1]; if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) { const y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); if (!best || y > best[1]) best = [x, y]; } }
      if (best && ext && !(best[0] > ext[0] && best[0] < ext[2] && best[1] > ext[1] && best[1] < ext[3])) best = null;   // 화면 밖이면 생략
      if (best) out.push(best);
    });
    f[k + 'key'] = ek; f[k] = out; return out;
  }
  // ------------------------------------------------------------ 이름표(배지): 캔버스로 직접 그려 글자를 상자 정가운데에 맞춤
  // spec: { rows: [{ t, fg, bg }], border, font(px), anchor: 'center'|'above'|'below'|'left'|'right', gap(px) }
  const BCACHE = new Map();
  const FONT_FAMILY = '"EcoFont","KoPub돋움체 Bold","Malgun Gothic",sans-serif';
  let fontReady = !document.fonts || document.fonts.check('bold 12px EcoFont');
  if (!fontReady && document.fonts) document.fonts.load('bold 12px EcoFont').then(() => { fontReady = true; BCACHE.clear(); App.liveSets.forEach(x => x.changed && x.changed()); }).catch(() => {});
  App.badge = function (spec, s) {
    const key = JSON.stringify(spec) + '|' + s.toFixed(3);
    let ic = BCACHE.get(key); if (ic) return ic;
    const K = 2, sc = s * K;   // 2배로 그려서 선명하게
    const fpx = (spec.font || 11) * sc, padX = 5 * sc, rowH = fpx * 1.42, rad = 3 * sc, lw = Math.max(0.5, (spec.borderW == null ? 1.1 : Number(spec.borderW)) * sc), m = 4 * sc;   // 테두리 두께: 스타일 편집기
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    ctx.font = `bold ${fpx}px ${FONT_FAMILY}`;
    const W = Math.ceil(Math.max(...spec.rows.map(r => ctx.measureText(r.t).width)) + padX * 2), H = Math.ceil(rowH * spec.rows.length);
    cv.width = W + m * 2; cv.height = H + m * 2;
    const c2 = cv.getContext('2d');
    const rr = (x, y, w, h, r) => { c2.beginPath(); c2.moveTo(x + r, y); c2.arcTo(x + w, y, x + w, y + h, r); c2.arcTo(x + w, y + h, x, y + h, r); c2.arcTo(x, y + h, x, y, r); c2.arcTo(x, y, x + w, y, r); c2.closePath(); };
    // 그림자 + 바탕
    c2.save(); c2.shadowColor = 'rgba(0,0,0,0.35)'; c2.shadowBlur = 3 * sc; c2.shadowOffsetY = 1 * sc;
    rr(m, m, W, H, rad); c2.fillStyle = '#fff'; c2.fill(); c2.restore();
    // 줄마다 바탕색
    c2.save(); rr(m, m, W, H, rad); c2.clip();
    spec.rows.forEach((r, i) => { c2.fillStyle = r.bg || '#fff'; c2.fillRect(m, m + i * rowH, W, rowH + 0.5); });
    c2.strokeStyle = spec.border || '#111'; c2.lineWidth = Math.max(0.6, 0.6 * sc);
    for (let i = 1; i < spec.rows.length; i++) { if ((spec.rows[i].bg || '#fff') !== (spec.rows[i - 1].bg || '#fff')) continue; c2.globalAlpha = 0.45; c2.beginPath(); c2.moveTo(m + padX * 0.6, m + i * rowH); c2.lineTo(m + W - padX * 0.6, m + i * rowH); c2.stroke(); c2.globalAlpha = 1; }
    c2.restore();
    rr(m + lw / 2, m + lw / 2, W - lw, H - lw, rad); c2.strokeStyle = spec.border || '#111'; c2.lineWidth = lw; c2.stroke();
    // 글자: 가로·세로 정가운데
    c2.font = `bold ${fpx}px ${FONT_FAMILY}`; c2.textAlign = 'center'; c2.textBaseline = 'alphabetic';
    spec.rows.forEach((r, i) => {
      const mt = c2.measureText(r.t), asc = mt.actualBoundingBoxAscent || fpx * 0.8, desc = mt.actualBoundingBoxDescent || fpx * 0.1;
      c2.fillStyle = r.fg || '#111'; c2.fillText(r.t, m + W / 2, m + i * rowH + rowH / 2 + (asc - desc) / 2);
    });
    const g = (spec.gap || 0) * sc, a = spec.anchor || 'center';
    const anc = a === 'above' ? [m + W / 2, m + H + g] : a === 'below' ? [m + W / 2, m - g] : a === 'left' ? [m + W + g, m + H / 2] : a === 'right' ? [m - g, m + H / 2] : [m + W / 2, m + H / 2];
    ic = new ol.style.Icon({ img: cv, imgSize: [cv.width, cv.height], anchor: anc, anchorXUnits: 'pixels', anchorYUnits: 'pixels', scale: 1 / K });
    if (fontReady) { if (BCACHE.size > 400) BCACHE.clear(); BCACHE.set(key, ic); }
    return ic;
  };
  App.targetStyle = function (f, s, set) {
    if (App.theme !== 'target' && !(App.theme === 'meas' && f.get('tk') === 'river')) return null;   // 측정지점 위치도에서는 하천만
    const o = T(), k = f.get('tk'), fsc = (Number(o.fontPct) || 100) / 100;
    if (k === 'ring') {
      if (o.ringShow === false) return null;
      const sg = (k, d) => App.styGet('tg:ring', k, d), rw = Number(o.ringW || 1.8) * s, dd = sg('dash', 'solid');
      const out = [
        ...(Number(o.ringBuf) > 0 ? [new ol.style.Style({ stroke: new ol.style.Stroke({ color: sg('halo', '') || ringStroke(ringCol()), width: (Number(o.ringW || 1.8) + 2 * Number(o.ringBuf) * App.PX_PER_MM96) * s }) })] : []),
        new ol.style.Style({ stroke: new ol.style.Stroke({ color: ringCol(), width: rw, lineDash: dd === 'dashed' ? [rw * 3.5, rw * 2.2] : dd === 'dotted' ? [rw * 0.6, rw * 1.8] : undefined }) }),
      ];
      if (sg('lshow', true) === false) return out;
      const ic = App.badge({ rows: [{ t: f.get('label'), fg: sg('lcolor', '#111111'), bg: '#fff' }], border: sg('lhalo', '#111111'), borderW: sg('lhaloW', 1.1), font: 11 * fsc * (Number(sg('lsize', 100)) || 100) / 100, anchor: 'center' }, s);
      ringTops(f, set).forEach(p => out.push(new ol.style.Style({ geometry: new ol.geom.Point(p), image: ic, zIndex: 10 })));
      return out;
    }
    if (k === 'river') {
      const r = RIVER.find(x => x.id === f.get('rid')); if (!r || !o.river[r.id]) return null;
      const rg = (k, d) => App.styGet('tg:' + r.id, k, d), rc = rg('color', r.color), rhw = Number(rg('haloW', 0)) || 0;
      const st = [...(rhw > 0 ? [new ol.style.Style({ stroke: new ol.style.Stroke({ color: rg('halo', '#ffffff'), width: (Number(rg('width', 1.2)) + 2 * rhw * App.PX_PER_MM96) * s }) })] : []), new ol.style.Style({ fill: new ol.style.Fill({ color: hexA(rc, 0.45) }), stroke: new ol.style.Stroke({ color: rc, width: Number(rg('width', 1.2)) * s }) })];
      const lp = (set && set.viewExtent && App.protLabelPoint) ? (App.protLabelPoint(f, set) || f.get('lp')) : f.get('lp');
      const nm = f.get('name'), named = nm && nm !== r.cls && !/구역$/.test(nm);
      if (lp && f.get('labelMe') && rg('lshow', true) !== false) {
        const nb = rg('lauto', true) === false ? rg('lcolor', rc) : rc;
        const rows = named ? [{ t: nm, fg: '#fff', bg: nb }, { t: r.cls, fg: '#111', bg: '#fff' }] : [{ t: r.cls, fg: '#111', bg: '#fff' }];
        st.push(new ol.style.Style({ geometry: new ol.geom.Point(lp), image: App.badge({ rows, border: rg('lhalo', rc), borderW: rg('lhaloW', 1), font: 10.5 * fsc * (Number(rg('lsize', 100)) || 100) / 100, anchor: 'center' }, s), zIndex: 9 }));
      }
      return st;
    }
    return null;
  };
  // 범례: 표시 중인 하천 구분
  App.targetLegend = function () {
    const o = T(), have = new Set(App.src.target.getFeatures().filter(f => f.get('tk') === 'river').map(f => f.get('rid')));
    return RIVER.filter(r => o.river[r.id] && have.has(r.id)).map(r => ({ t: r.cls, color: r.color }));
  };

  // ------------------------------------------------------------ 거리 범위 (도면 전체를 합쳐 버퍼)
  let sig = null;
  function siteUnion() {
    const rd = new jsts.io.GeoJSONReader();
    const gs = App.sites.filter(s => s.geometry).map(s => rd.read(s.geometry));
    if (!gs.length) return null;
    let u = gs[0]; for (let i = 1; i < gs.length; i++) { try { u = u.union(gs[i]); } catch (e) { /* 건너뜀 */ } }
    return u;
  }
  const fmt3857 = new ol.format.GeoJSON();
  const to3857 = g => fmt3857.readGeometry(new jsts.io.GeoJSONWriter().write(g), { dataProjection: 'EPSG:5186', featureProjection: 'EPSG:3857' });
  function drawRings(force) {
    const s = App.sites.filter(x => x.geometry).map(x => x.id + ':' + (x.bbox || []).map(v => Math.round(v)).join(',')).join('|') + '#' + dists().join(',');
    if (!force && s === sig) return;
    sig = s;
    App.src.target.getFeatures().filter(f => f.get('tk') === 'ring').forEach(f => App.src.target.removeFeature(f));
    const u = siteUnion(); if (!u) { refreshMaps(); return; }
    dists().forEach(d => {
      let b; try { b = u.buffer(d, 24); } catch (e) { return; }
      const g = densify(to3857(b), d / 3);
      const polys = g.getType() === 'MultiPolygon' ? g.getPolygons() : [g];
      const tops = polys.map(p => { let best = null; p.getLinearRing(0).getCoordinates().forEach(c => { if (!best || c[1] > best[1]) best = c; }); return best; });
      const f = new ol.Feature(g); f.set('tk', 'ring'); f.set('d', d); f.set('label', fmtM(d)); f.set('tops', tops);
      App.src.target.addFeature(f);
    });
    refreshMaps();
  }
  function densify(g, stepM) {   // 직선 구간에도 점을 넣어 거리 상자가 화면 안에 놓이도록
    const st = stepM * 1.25;   // 대략 3857 배율 보정
    const dr = ring => { const out = []; for (let i = 0; i < ring.length - 1; i++) { const a = ring[i], b = ring[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / st)); for (let j = 0; j < n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]); } out.push(ring[ring.length - 1]); return out; };
    if (g.getType() === 'Polygon') return new ol.geom.Polygon(g.getCoordinates().map(dr));
    if (g.getType() === 'MultiPolygon') return new ol.geom.MultiPolygon(g.getCoordinates().map(p => p.map(dr)));
    return g;
  }
  App.targetRefresh = () => drawRings(false);
  App.targetLoadRivers = loadRivers;

  // ------------------------------------------------------------ 하천
  // b5Opt: 범위를 직접 줄 때 (측정지점 위치도) [minX,minY,maxX,maxY] EPSG:5186
  async function loadRivers(b5Opt, msgOpt, btnOpt) {
    const msg = msgOpt || $('#tgtMsg'), btn = btnOpt || $('#btnTgtRiver');
    let b5, ext;
    if (Array.isArray(b5Opt)) { b5 = b5Opt; ext = Math.min(b5[2] - b5[0], b5[3] - b5[1]) * 0.3; }
    else {
      const u = siteUnion();
      if (!u) { App.toast('먼저 도면을 올리세요.', 'warn'); return; }
      ext = 1500 + Math.max(...dists(), 500);
      const env = u.getEnvelopeInternal();
      b5 = [env.getMinX() - ext, env.getMinY() - ext, env.getMaxX() + ext, env.getMaxY() + ext];
    }
    const ll = [[b5[0], b5[1]], [b5[2], b5[1]], [b5[0], b5[3]], [b5[2], b5[3]]].map(p => proj4('EPSG:5186', 'EPSG:4326', p));
    const b4 = [Math.min(...ll.map(p => p[0])), Math.min(...ll.map(p => p[1])), Math.max(...ll.map(p => p[0])), Math.max(...ll.map(p => p[1]))];
    btn.disabled = true; msg.hidden = false; msg.textContent = '하천 받는 중...';
    App.src.target.getFeatures().filter(f => f.get('tk') === 'river').forEach(f => App.src.target.removeFeature(f));
    const rd = new jsts.io.GeoJSONReader(), gf = new jsts.geom.GeometryFactory();
    const clip = gf.toGeometry(new jsts.geom.Envelope(b5[0], b5[2], b5[1], b5[3]));
    const view = gf.toGeometry(new jsts.geom.Envelope(b5[0] + ext * 0.35, b5[2] - ext * 0.35, b5[1] + ext * 0.35, b5[3] - ext * 0.35));
    const errs = []; let n = 0;
    for (const r of RIVER) {
      try {
        const fc = await App.protFetchLayer(r.id, b4);
        const byName = new Map(), pieces = [];
        (fc.features || []).forEach(f => {
          let g; try { g = rd.read(fc5186(f.geometry)); if (!g.isValid()) g = g.buffer(0); g = g.intersection(clip); } catch (e) { return; }
          if (g.isEmpty()) return;
          const nm = (f.properties && f.properties.name) || r.cls;
          const of = new ol.Feature(to3857(g)); of.set('tk', 'river'); of.set('rid', r.id); of.set('name', nm);
          // 명칭 위치: 화면 가운데 쪽(검토 범위 안) 가장 큰 조각의 안쪽 점
          let part = g; try { const v = g.intersection(view); if (!v.isEmpty()) part = v; } catch (e) { /* 전체 사용 */ }
          let big = part, ba = -1; for (let i = 0; i < part.getNumGeometries(); i++) { const q = part.getGeometryN(i); if (q.getArea() > ba) { ba = q.getArea(); big = q; } }
          const c = big.getInteriorPoint().getCoordinate();
          of.set('lp', ol.proj.transform(proj4('EPSG:5186', 'EPSG:4326', [c.x, c.y]), 'EPSG:4326', 'EPSG:3857'));
          of.set('size', ba);
          pieces.push({ of, g, ba, nm });
          App.src.target.addFeature(of); n++;
        });
        // 같은 하천은 명칭 한 번만. 이름이 없는 자료(소하천 등)는 서로 이어진 조각끼리만 같은 하천으로 보고, 떨어진 하천마다 따로 명칭
        const grp = new Array(pieces.length).fill(-1); let ng = 0;
        pieces.forEach((p, i) => {
          if (grp[i] >= 0) return;
          const unnamed = x => x === r.cls || /구역$/.test(x || '');
          if (!unnamed(p.nm)) { const same = pieces.findIndex((q, j) => j < i && q.nm === p.nm); grp[i] = same >= 0 ? grp[same] : ng++; return; }
          grp[i] = ng; const stack = [i];
          while (stack.length) { const a = stack.pop(); pieces.forEach((q, j) => { if (grp[j] >= 0 || !unnamed(q.nm)) return; try { if (pieces[a].g.distance(q.g) < 5) { grp[j] = ng; stack.push(j); } } catch (e) { /* 건너뜀 */ } }); }
          ng++;
        });
        pieces.forEach((p, i) => { const prev = byName.get(grp[i]); if (!prev || prev.ba < p.ba) byName.set(grp[i], p); });
        byName.forEach(p => p.of.set('labelMe', true));
      } catch (e) { errs.push(r.cls + ': ' + e.message); }
    }
    btn.disabled = false;
    msg.textContent = `하천 ${n}개 조각 표시` + (errs.length ? ` (오류: ${errs.join(' / ')})` : '');
    refreshMaps(); App.emit();
  }
  function fc5186(g) {   // EPSG:4326 GeoJSON 도형 → EPSG:5186
    const tr = c => (typeof c[0] === 'number' ? proj4('EPSG:4326', 'EPSG:5186', c) : c.map(tr));
    return { type: g.type, coordinates: tr(g.coordinates) };
  }

  // ------------------------------------------------------------ 표 (도면 출력 요소)
  App.targetTable = function () {
    const o = T();
    return { title: o.title, head: o.head, aroundHead: o.aroundHead,
      cols: o.rows.filter(r => Number(r.d) > 0).map(r => ({ h: `${o.head}\n~${fmtM(Number(r.d))}`, items: String(r.items || '').split(/[,\n]+(?![^(]*\))/).map(t => t.trim()).filter(Boolean) })),
      around: String(o.around || '').split(/[,\n]+(?![^(]*\))/).map(t => t.trim()).filter(Boolean) };
  };

  // ------------------------------------------------------------ 탭 UI
  const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  function renderRows() {
    const o = T();
    $('#tgtRows').innerHTML = o.rows.map((r, i) => `<div class="tgt-row">
      <label class="unit-input"><span class="lbl">~</span><input type="number" min="1" step="10" data-tr="${i}" data-tf="d" value="${esc(r.d)}"><span class="unit">m</span></label>
      <textarea rows="2" data-tr="${i}" data-tf="items" placeholder="조사항목 (쉼표로 구분)">${esc(r.items)}</textarea>
      <button type="button" class="btn small" data-tdel="${i}" title="이 범위 빼기">빼기</button></div>`).join('');
  }
  function changed(rings) { App.saveOpts(); if (rings) drawRings(true); else refreshMaps(); if (App.layout && App.layout.redraw) App.layout.redraw(); App.emit(); }
  function build() {
    const o = T();
    renderRows();
    $('#tgtAround').value = o.around; $('#tgtTitle').value = o.title; $('#tgtHead').value = o.head;
    $('#tgtRingShow').checked = o.ringShow !== false; $('#tgtFontPct').value = o.fontPct || 100; if (String(o.ringColor).toLowerCase() !== '#ffffff') o.ringColor = '#222222'; if (o.ringW == null) o.ringW = 1.8; if (o.ringBuf == null) o.ringBuf = 0.9; $('#tgtRingColor').value = o.ringColor; $('#tgtRingW').value = o.ringW; $('#tgtRingBuf').value = o.ringBuf;
    $('#tgtRingW').addEventListener('input', e => { o.ringW = Math.max(0.5, Number(e.target.value) || 1.8); changed(); });
    $('#tgtRingBuf').addEventListener('input', e => { o.ringBuf = Math.max(0, Number(e.target.value) || 0); changed(); });
    RIVER.forEach(r => { const c = document.querySelector(`[data-triv="${r.id}"]`); if (c) c.checked = o.river[r.id] !== false; });
    $('#tgtRows').addEventListener('input', e => {
      const t = e.target, i = t.dataset.tr; if (i == null) return;
      o.rows[+i][t.dataset.tf] = t.dataset.tf === 'd' ? Number(t.value) : t.value;
      changed(t.dataset.tf === 'd');
    });
    $('#tgtRows').addEventListener('click', e => { const b = e.target.closest('[data-tdel]'); if (!b) return; o.rows.splice(+b.dataset.tdel, 1); renderRows(); changed(true); });
    $('#btnTgtAdd').addEventListener('click', () => { const last = o.rows.length ? Number(o.rows[o.rows.length - 1].d) || 0 : 0; o.rows.push({ d: last ? last + 500 : 150, items: '' }); renderRows(); changed(true); });
    $('#btnTgtReset').addEventListener('click', () => { Object.assign(o, JSON.parse(JSON.stringify({ rows: DEF.rows, around: DEF.around, title: DEF.title, head: DEF.head }))); build2(); changed(true); });
    const build2 = () => { renderRows(); $('#tgtAround').value = o.around; $('#tgtTitle').value = o.title; $('#tgtHead').value = o.head; };
    $('#tgtAround').addEventListener('input', e => { o.around = e.target.value; changed(); });
    $('#tgtTitle').addEventListener('input', e => { o.title = e.target.value; changed(); });
    $('#tgtHead').addEventListener('input', e => { o.head = e.target.value; changed(); });
    $('#tgtFontPct').addEventListener('input', e => { o.fontPct = Math.max(30, Number(e.target.value) || 100); changed(); });
    $('#tgtRingShow').addEventListener('change', e => { o.ringShow = e.target.checked; changed(); });
    $('#tgtRingColor').addEventListener('change', e => { o.ringColor = e.target.value; changed(); });
    document.querySelectorAll('[data-triv]').forEach(c => c.addEventListener('change', e => { o.river[e.target.dataset.triv] = e.target.checked; changed(); }));
    $('#btnTgtRiver').addEventListener('click', () => loadRivers());
    App.listeners.push(() => { if (App.theme === 'target') drawRings(false); });
  }
  const origInit = App.init;
  App.init = async function () { try { await origInit.apply(this, arguments); } catch (e) { console.error(e); } try { build(); } catch (e) { console.error(e); } };
})();
