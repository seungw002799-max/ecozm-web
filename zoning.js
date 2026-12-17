/* 용도지역·용도지구: 브이월드 2D데이터(국토교통부 도시계획정보)로 사업지구 안 용도지역별 면적, 걸치는 용도지구·기타 구역을 계산.
 * 색과 무늬는 「도시·군관리계획수립지침」 도시·군관리계획도면 표시기준(1/5,000)을 따름. ( )는 AutoCAD 256색 번호.
 * 용도지역만 「토지이용계획확인서 확인도면 색상 기준」(국토이용정보 통합플랫폼 운영규정 별표 3) RGB로 바꿀 수 있음.
 * 세 묶음(용도지역 / 용도지구 / 기타)을 따로 켜고 끔. lc.js 와 같은 방식(탭 안 출력). */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = v => App.esc(v);
  const PX96 = 96 / 25.4;
  const fmt = n => (Number(n) || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f1 = n => (Number(n) || 0).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const refreshMaps = () => App.liveSets.forEach(s => { if (s.refresh) s.refresh(); s.changed && s.changed(); });
  const O = () => { const o = App.opts.zone = App.opts.zone || {}; if (o.margin == null) o.margin = 500; if (!o.show) o.show = { A: true, D: true, E: false }; if (!o.scheme) o.scheme = 'plan'; if (!o.target) o.target = {}; if (o.label == null) o.label = false; if (o.pat == null) o.pat = true; return o; };

  // ------------------------------------------------------------ 자료 (브이월드 2D데이터)
  const GROUPS = { A: '용도지역', D: '용도지구', E: '기타' };
  const LAYERS = [
    { g: 'A', d: 'LT_C_UQ111', n: '도시지역' }, { g: 'A', d: 'LT_C_UQ112', n: '관리지역' }, { g: 'A', d: 'LT_C_UQ113', n: '농림지역' }, { g: 'A', d: 'LT_C_UQ114', n: '자연환경보전지역' },
    { g: 'D', d: 'LT_C_UQ121', n: '경관지구' }, { g: 'D', d: 'LT_C_UQ123', n: '고도지구' }, { g: 'D', d: 'LT_C_UQ124', n: '방화지구' }, { g: 'D', d: 'LT_C_UQ125', n: '방재지구' },
    { g: 'D', d: 'LT_C_UQ126', n: '보호지구' }, { g: 'D', d: 'LT_C_UQ128', n: '취락지구' }, { g: 'D', d: 'LT_C_UQ129', n: '개발진흥지구' }, { g: 'D', d: 'LT_C_UQ130', n: '특정용도제한지구 등' },
    { g: 'E', d: 'LT_C_UD801', n: '개발제한구역' }, { g: 'E', d: 'LT_C_UQ141', n: '지구단위계획구역 등' }, { g: 'E', d: 'LT_C_UQ162', n: '도시·군계획시설' },
  ];

  // ------------------------------------------------------------ 표시기준 (AutoCAD 256색 → RGB)
  // 51 옅은 노랑 FFFFAA, 2 밝은 노랑 FFFF00, 40 진한 노랑 FFBF00, 231 분홍 FFAAD4, 191 옅은 남보라 D4AAFF, 71 연두 D4FFAA,
  // 131 연한 파랑 AAFFFF, 31 연주황 FFD4AA, 82 초록 2FBD00, 151 옅은 파랑 AAD4FF, 254 연한 회색 BEBEBE.
  // 번호 없이 '빨강·초록·파랑'으로만 적힌 선·기호색: 빨강 FF0000, 파랑 0000FF, 초록은 연두 바탕에서 보이도록 진한 초록 008C00.
  const C = { y51: '#FFFFAA', y2: '#FFFF00', y40: '#FFBF00', p231: '#FFAAD4', v191: '#D4AAFF', g71: '#D4FFAA', b131: '#AAFFFF', o31: '#FFD4AA', g82: '#2FBD00', b151: '#AAD4FF', gr254: '#BEBEBE',
    R: '#FF0000', G: '#008C00', B: '#0000FF', V: '#5E00BD' };
  const H = (c, sp) => ({ t: 'hatch', c, sp });        // 사선 45°, 간격 mm
  const L = (c, sp) => ({ t: 'hline', c, sp });        // 직선, 간격 mm
  const O_ = (c, sp, d) => ({ t: 'ring', c, sp, d });   // 원 (테두리)
  const D_ = (c, sp, d) => ({ t: 'dot', c, sp, d });    // 점·기호 (채움)
  // 용도지역: [이름, 바탕, 무늬]
  const ZA = [
    ['제1종전용주거지역', C.y51, O_(C.R, 5, 2)], ['제2종전용주거지역', C.y2, O_(C.R, 5, 2)],
    ['제1종일반주거지역', C.y51], ['제2종일반주거지역', C.y2], ['제3종일반주거지역', C.y40], ['준주거지역', C.y2, H(C.R, 3)],
    ['중심상업지역', C.p231, O_(C.R, 5, 2)], ['일반상업지역', C.p231], ['근린상업지역', C.p231, H(C.R, 3)], ['유통상업지역', C.p231],
    ['전용공업지역', C.v191, O_(C.V, 5, 2)], ['일반공업지역', C.v191], ['준공업지역', C.v191, H(C.R, 3)],
    ['보전녹지지역', C.g71, O_(C.G, 5, 2)], ['생산녹지지역', C.g71, H(C.G, 3)], ['자연녹지지역', C.g71],
    ['도시지역', C.R],
    ['계획관리지역', null, H(C.R, 3)], ['생산관리지역', C.g71, H(C.R, 3)], ['보전관리지역', C.g71, O_(C.R, 5, 2)], ['관리지역', null],
    ['농림지역', C.g71, H(C.G, 5)], ['자연환경보전지역', C.b131, O_(C.G, 5, 2)],
  ];
  // 토지이용계획확인서 확인도면 배경색 (별표 3)
  const ZB = { 제1종전용주거지역: '#FFFFDC', 제2종전용주거지역: '#FFFF96', 제1종일반주거지역: '#EBEB5F', 제2종일반주거지역: '#D2D200', 제3종일반주거지역: '#B9B900', 준주거지역: '#A0A014',
    중심상업지역: '#FF6E6E', 일반상업지역: '#FF8C8C', 근린상업지역: '#FFD2D2', 유통상업지역: '#FFBEBE', 전용공업지역: '#EBD7FA', 일반공업지역: '#E1BEFA', 준공업지역: '#D29BFA',
    보전녹지지역: '#C8FA8C', 생산녹지지역: '#82F005', 자연녹지지역: '#78DC0A', 계획관리지역: '#64C8C8', 생산관리지역: '#96DCDC', 보전관리지역: '#C8F0F0', 농림지역: '#96FA96', 자연환경보전지역: '#46FA46' };
  const ORDER_A = ZA.map(z => z[0]);
  // 용도지구·기타: [이름 규칙, 바탕, 무늬, 경계색, 경계 모양, 표시기준에 있는지]
  const ZD = [
    [/경관지구/, null, H(C.o31, 2), C.G], [/고도지구/, null, D_(C.B, 4, 0.9), C.B], [/방화지구/, null, D_(C.R, 4, 0.9), C.R], [/방재지구/, null, D_(C.G, 4, 0.9), C.G],
    [/보호지구/, null, L(C.G, 3), C.G], [/개발진흥지구/, null, L(C.R, 3), C.R], [/취락지구/, null, null, C.R], [/특정용도제한지구|복합용도지구/, null, null, C.B],
    [/미관지구/, null, H(C.G, 3), C.G],
  ];
  const ZE = [
    [/개발제한구역/, C.b131, null, null], [/시가화조정구역/, null, L(C.B, 4), C.B], [/수산자원보호구역/, null, L(C.B, 6), C.B],
    [/도시자연공원구역/, C.g82, H(C.R, 3), C.R], [/입지규제최소구역/, null, L(C.gr254, 4), C.R, 'dashdot'], [/지구단위계획구역/, null, null, C.R, 'dashdot'],
    // 도시·군계획시설
    [/공원$/, C.g82, null, C.R], [/녹지$/, C.g71, H(C.G, 1), C.R], [/유원지/, C.g71, D_(C.G, 5, 3), C.R], [/체육시설/, C.g71, D_(C.b151, 5, 3), C.R],
    [/학교/, null, H(C.B, 2.5), C.R], [/유통업무설비/, C.p231, D_(C.R, 3, 1.5), C.R],
    [/광장|공공공지|운동장|주차장|시장|공공청사|문화시설|연구시설|도서관|사회복지|하천|유수지|저수지|도로/, null, null, C.R],
  ];
  const UMB = /^(도시지역|관리지역|주거지역|상업지역|공업지역|녹지지역)$/;   // 상위 구분 (세부 용도지역이 없는 곳에만 의미)
  const NOSTD = { bg: null, pat: null, line: '#666666', dash: 'dash', std: false };   // 표시기준에 없는 것: 회색 점선 경계
  const SPEC = new Map();
  function spec(g, un) {
    const o = O(), k = g + '|' + un + '|' + (g === 'A' ? o.scheme : '');
    if (SPEC.has(k)) return SPEC.get(k);
    let s = null;
    if (g === 'A') {
      let z = ZA.find(x => x[0] === un);
      if (!z) z = /주거/.test(un) ? ZA[3] : /상업/.test(un) ? ZA[7] : /공업/.test(un) ? ZA[11] : /녹지/.test(un) ? ZA[15] : null;
      if (z) s = o.scheme === 'luc' ? { bg: ZB[z[0]] || z[1], pat: null, line: null, std: !!ZB[z[0]] } : { bg: z[1], pat: z[2] || null, line: null, std: true };
      else s = { bg: '#EEEEEE', pat: null, line: '#999999', std: false };
      if (s.bg == null && g === 'A') s.bg = '#FFFFFF';   // 무색(계획관리·관리지역): 도면 종이색(흰색)으로 채워 위성사진이 비치지 않게
    } else {
      const z = (g === 'D' ? ZD : ZE).find(x => x[0].test(un)) || (g === 'D' ? ZD.find(x => x[0].test(un.replace(/\s/g, ''))) : null);
      s = z ? { bg: z[1], pat: z[2] || null, line: z[3] || null, dash: z[4] || 'solid', std: true } : NOSTD;
    }
    SPEC.set(k, s); return s;
  }

  // ------------------------------------------------------------ 무늬 (CanvasPattern, mm 단위 → 장치 px)
  const PAT = new Map();
  function pattern(bg, p, pxmm) {
    const k = [bg, p.t, p.c, p.sp, p.d, Math.round(pxmm * 20)].join('|');
    if (PAT.has(k)) return PAT.get(k);
    const sp = Math.max(3, p.sp * pxmm), lw = Math.max(0.8, 0.13 * pxmm);
    const cv = document.createElement('canvas');
    let w = sp, h = sp;
    if (p.t === 'hatch') { w = h = Math.max(4, Math.round(sp * Math.SQRT2)); } else if (p.t === 'hline') { w = 8; h = Math.max(3, Math.round(sp)); } else { w = h = Math.max(4, Math.round(sp)); }
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    x.strokeStyle = p.c; x.fillStyle = p.c; x.lineWidth = lw; x.globalAlpha = 0.7;
    if (p.t === 'hatch') { x.beginPath(); for (let i = -1; i <= 1; i++) { x.moveTo(i * w, h); x.lineTo(i * w + w, 0); } x.stroke(); }
    else if (p.t === 'hline') { x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke(); }
    else { const r = Math.max(1, (p.d || 1) * pxmm / 2); x.beginPath(); x.arc(w / 2, h / 2, Math.min(r, w / 2 - lw), 0, Math.PI * 2); if (p.t === 'dot') x.fill(); else x.stroke(); }
    const pt = x.createPattern(cv, 'repeat');
    PAT.set(k, pt); return pt;
  }
  const DASH = { solid: null, dash: [4, 3], dashdot: [6, 2.5, 1.5, 2.5] };   // mm

  // ------------------------------------------------------------ 지도 그림
  const LP = new WeakMap(), gjf = new ol.format.GeoJSON();
  function labelPt(f, set) {
    const ex = set && set.viewExtent; if (!ex) return null;
    const k = ex.map(v => Math.round(v)).join(','), c = LP.get(f);
    if (c && c.k === k) return c.p;
    let p = null;
    try {
      const geom = f.getGeometry();
      if (ol.extent.intersects(geom.getExtent(), ex)) {
        const rd = new jsts.io.GeoJSONReader(), g = rd.read(gjf.writeGeometryObject(geom));
        const fac = new jsts.geom.GeometryFactory(), w = ex[2] - ex[0], h = ex[3] - ex[1], mx = 0.12, my = 0.06;   // 글자가 도곽 밖으로 잘리지 않게 안쪽에서만
        const box = fac.toGeometry(new jsts.geom.Envelope(ex[0] + w * mx, ex[2] - w * mx, ex[1] + h * my, ex[3] - h * my));
        let x = g.intersection(box);
        if (!x.isEmpty() && x.getArea() > w * h * 0.004) { const ip = x.getInteriorPoint(); p = new ol.geom.Point([ip.getX(), ip.getY()]); }
      }
    } catch (e) { p = null; }
    LP.set(f, { k, p }); return p;
  }
  App.zoneOn = g => App.theme === 'zone' && !!O().show[g];
  App.zoneStyle = function (f, sc, set, g, res) {
    if (App.theme !== 'zone' || f.get('g') !== g) return null;
    const s = spec(g, f.get('un')), dpr = set && set.expPr ? 1 : (window.devicePixelRatio || 1), pxmm = PX96 * (sc || 1) * dpr;
    let fill = null;
    if (s.pat && O().pat !== false) fill = new ol.style.Fill({ color: pattern(s.bg, s.pat, pxmm) });
    else if (s.bg) fill = new ol.style.Fill({ color: s.bg });
    const lwmm = g === 'A' ? 0.12 : 0.3;
    const stroke = s.line ? new ol.style.Stroke({ color: s.line, width: Math.max(0.6, lwmm * PX96 * (sc || 1)), lineDash: DASH[s.dash] ? DASH[s.dash].map(v => v * PX96 * (sc || 1)) : undefined })
      : (s.bg ? new ol.style.Stroke({ color: '#555555', width: Math.max(0.7, 0.15 * PX96 * (sc || 1)) }) : null);
    const st = new ol.style.Style({ fill, stroke, zIndex: g === 'A' ? 0 : 1 });
    if (O().label) {
      const lp = labelPt(f, set);
      if (!lp) return st;   // 보이는 범위에 안 들어오면 글자 없음
      const pt = 8, px = Math.round(pt * 0.3528 * PX96 * (sc || 1) * 10) / 10;
      const tx = new ol.style.Style({ geometry: lp, zIndex: 5, text: new ol.style.Text({ text: f.get('un'), font: `${px}px "EcoFont","Malgun Gothic",sans-serif`, overflow: true,
        fill: new ol.style.Fill({ color: g === 'A' ? '#000' : (s.line === C.B ? C.B : C.R) }), stroke: new ol.style.Stroke({ color: '#fff', width: Math.max(1.5, px * 0.22) }) }) });
      return [st, tx];
    }
    return st;
  };
  // 범례: 켜진 묶음에서 실제로 받은 항목 (용도지역 표시 순서)
  App.zoneLegend = function () {
    if (!state) return [];
    const o = O(), rows = [];
    let ext = null; try { const v = App.layout && App.layout.getView && App.layout.getView(); if (v) ext = v.calculateExtent(); } catch (e) { ext = null; }   // 출력 범위 안에 보이는 것만
    ['A', 'D', 'E'].forEach(g => {
      if (!o.show[g]) return;
      const names = [...new Set(App.src.zone.getFeatures().filter(f => f.get('g') === g && (!ext || f.getGeometry().intersectsExtent(ext))).map(f => f.get('un')))];
      if (g === 'A') names.sort((a, b) => (ORDER_A.indexOf(a) + 1 || 99) - (ORDER_A.indexOf(b) + 1 || 99));
      else names.sort((a, b) => a.localeCompare(b, 'ko'));
      names.forEach(un => { const s = spec(g, un); rows.push({ t: un, paint: (ctx, x, y, w, h) => swatch(ctx, s, x, y, w, h) }); });
    });
    return rows;
  };
  // 범례 칸 (mm 단위 ctx): 무늬는 실제 간격의 60%로 줄여 칸 안에서 보이게
  function swatch(ctx, s, x, y, w, h) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = s.bg || '#fff'; ctx.fillRect(x, y, w, h);
    const p = O().pat !== false ? s.pat : null;
    if (p) {
      const sp = Math.max(0.8, p.sp * 0.6);
      ctx.strokeStyle = p.c; ctx.fillStyle = p.c; ctx.lineWidth = 0.15;
      if (p.t === 'hatch') { ctx.beginPath(); for (let k = -h; k < w + h; k += sp * Math.SQRT2) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); } ctx.stroke(); }
      else if (p.t === 'hline') { ctx.beginPath(); for (let k = sp / 2; k < h; k += sp) { ctx.moveTo(x, y + k); ctx.lineTo(x + w, y + k); } ctx.stroke(); }
      else { const r = Math.max(0.25, Math.min((p.d || 1) * 0.3, h * 0.3)); for (let cx = x + sp / 2; cx < x + w; cx += sp) for (let cy = y + h / 2 - Math.floor(h / 2 / sp) * sp; cy < y + h; cy += sp) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); if (p.t === 'dot') ctx.fill(); else ctx.stroke(); } }
    }
    ctx.restore();
    ctx.save();
    ctx.lineWidth = s.line ? 0.3 : 0.15; ctx.strokeStyle = s.line || '#555';
    ctx.setLineDash(s.dash === 'dash' ? [0.9, 0.6] : s.dash === 'dashdot' ? [1.2, 0.5, 0.3, 0.5] : []);
    ctx.strokeRect(x, y, w, h); ctx.restore();
  }

  // ------------------------------------------------------------ 받기
  let state = null;   // { feats: [{ g, un, d, g5 }], areas: { g: { cat: { un: ㎡ } } }, near: { g: { cat: { un: m } } }, totals, errs }
  async function fetchLayer(L0, box) {
    const key = App.cfg.vworldKey, out = [];
    for (let page = 1; page <= 20; page++) {
      const u = 'https://api.vworld.kr/req/data?service=data&request=GetFeature&format=json&crs=EPSG:4326&geometry=true&attribute=true&size=1000' +
        `&page=${page}&data=${L0.d}&key=${key}&domain=${encodeURIComponent(location.origin)}&geomFilter=BOX(${box.join(',')})`;
      const j = await App.jsonp(u), r = j.response || {};
      if (r.status === 'NOT_FOUND') break;
      if (r.status !== 'OK') throw new Error((r.error && r.error.text) || r.status || '응답 없음');
      const fs = (r.result && r.result.featureCollection && r.result.featureCollection.features) || [];
      fs.forEach(f => { if (f.geometry) out.push(f); });
      const total = Number(r.record && r.record.total) || 0;
      if (out.length >= total || !fs.length) break;
    }
    return out;
  }
  async function run() {
    const o = O(), btn = $('#btnZoneRun'), msg = $('#zoneMsg');
    if (!App.cfg.vworldKey || !App.jsonp) { App.toast('브이월드 인증키가 없습니다. 설정에서 넣어 주세요.', 'warn'); return; }
    const sites = App.sites.filter(s => s.geometry);
    if (!sites.length) { App.toast('먼저 도면 탭에서 도면을 올리세요.', 'warn'); return; }
    const rd = new jsts.io.GeoJSONReader();
    const byCat = {};
    sites.forEach(s => { const g = rd.read(s.geometry); byCat[s.category] = byCat[s.category] ? byCat[s.category].union(g) : g; });
    const all = Object.values(byCat).reduce((a, g) => (a ? a.union(g) : g), null);
    const env = all.getEnvelopeInternal(), m = Math.max(0, Number(o.margin) || 0);
    const b5 = [env.getMinX() - m, env.getMinY() - m, env.getMaxX() + m, env.getMaxY() + m];
    const cs = [[b5[0], b5[1]], [b5[2], b5[1]], [b5[2], b5[3]], [b5[0], b5[3]]].map(p => proj4('EPSG:5186', 'EPSG:4326', p));
    const box = [Math.min(...cs.map(c => c[0])), Math.min(...cs.map(c => c[1])), Math.max(...cs.map(c => c[0])), Math.max(...cs.map(c => c[1]))].map(v => +v.toFixed(6));
    btn.disabled = true; msg.hidden = false;
    try {
      const raw = [], errs = [];
      let done = 0;
      msg.textContent = `용도지역·지구 받는 중... 0 / ${LAYERS.length}`;
      const work = LAYERS.slice();
      await Promise.all([0, 1, 2, 3].map(async () => {
        while (work.length) {
          const L0 = work.shift();
          try { (await fetchLayer(L0, box)).forEach(f => raw.push({ L: L0, f })); }
          catch (e) { if (!/유효한 범위/.test(e.message)) errs.push(`${L0.n}: ${e.message}`); }   // 그 레이어가 브이월드 목록에 없으면 조용히 넘어감
          msg.textContent = `용도지역·지구 받는 중... ${++done} / ${LAYERS.length}`;
        }
      }));
      if (!raw.length && errs.length) throw new Error(errs[0].replace(/^[^:]+: /, '') + (/인증키/.test(errs[0]) ? ' (브이월드 키가 이 사이트 주소로 등록됐는지 확인)' : ''));
      msg.textContent = '면적 계산 중...';
      await new Promise(r => setTimeout(r, 20));
      const tr = proj4('EPSG:4326', 'EPSG:5186');
      const mapC = c => (typeof c[0] === 'number' ? tr.forward(c) : c.map(mapC));
      let near = null; try { near = m > 0 ? all.buffer(m, 6) : all; } catch (e) { near = null; }
      const nearEnv = near ? near.getEnvelopeInternal() : null;
      const prepared = Object.entries(byCat).map(([k, g]) => ({ k, g, env: g.getEnvelopeInternal() }));
      const areas = { A: {}, D: {}, E: {} }, nearD = { D: {}, E: {} }, totals = {}, pieces = { A: {}, D: {}, E: {} };
      prepared.forEach(p => { totals[p.k] = p.g.getArea(); ['A', 'D', 'E'].forEach(g => { areas[g][p.k] = {}; pieces[g][p.k] = {}; }); nearD.D[p.k] = {}; nearD.E[p.k] = {}; });
      const fac = new jsts.geom.GeometryFactory();
      const U = arr => { if (!arr.length) return null; if (arr.length === 1) return arr[0]; try { return jsts.operation.union.UnaryUnionOp.union(fac.createGeometryCollection(arr)); } catch (e) { try { return arr.reduce((a, b) => a.union(b)); } catch (e2) { return arr[0]; } } };
      const seen = new Set(), feats = [], fmt3857 = new ol.format.GeoJSON(), olFeats = [], umb = [], detail = [];
      raw.forEach(({ L: L0, f }) => {
        const p = f.properties || {}, un = String(p.uname || L0.n).trim();
        const sk = L0.d + '|' + un + '|' + JSON.stringify(f.geometry.coordinates).slice(0, 160);
        if (seen.has(sk)) return; seen.add(sk);
        let g5;
        try { g5 = rd.read({ type: f.geometry.type, coordinates: mapC(f.geometry.coordinates) }); if (!g5.isValid()) g5 = g5.buffer(0); } catch (e) { return; }
        const ge = g5.getEnvelopeInternal();
        if (nearEnv && !ge.intersects(nearEnv)) return;
        if (near && near !== all) { try { if (!near.intersects(g5)) return; } catch (e) { /* 판정 실패: 그대로 둠 */ } }
        prepared.forEach(q => {
          let x = null;
          if (ge.intersects(q.env)) { try { x = g5.intersection(q.g); } catch (e) { try { x = g5.buffer(0).intersection(q.g); } catch (e2) { x = null; } } }
          if (x && x.getArea() > 0.005) (pieces[L0.g][q.k][un] = pieces[L0.g][q.k][un] || []).push(x);
          else if (L0.g !== 'A') { let dd = Infinity; try { dd = g5.distance(q.g); } catch (e) { /* 무시 */ } const cur = nearD[L0.g][q.k][un]; if (dd <= m && (cur == null || dd < cur)) nearD[L0.g][q.k][un] = dd; }
        });
        feats.push({ g: L0.g, un, d: L0.d, yr: p.dyear, no: p.dnum, sgg: p.sigg_name });
        const isUmb = L0.g === 'A' && UMB.test(un);
        if (L0.g === 'A') (isUmb ? umb : detail).push({ un, g5 });
        if (isUmb) return;   // 상위 구분(도시지역·관리지역 등)은 세부 용도지역이 없는 곳만 아래에서 따로 그림
        const of = fmt3857.readFeature({ type: 'Feature', geometry: f.geometry, properties: {} }, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });
        of.set('g', L0.g); of.set('un', un); olFeats.push(of);
      });
      // 같은 이름 조각은 합쳐서(겹침 한 번만) 면적 계산. 상위 구분은 세부 용도지역이 없는 부분만
      const wr = new jsts.io.GeoJSONWriter();
      // 자료 경계 어긋남으로 생긴 가는 조각(폭 5m 미만)은 버림
      const thin = gg => { if (!gg) return gg; const keep = []; for (let i = 0; i < gg.getNumGeometries(); i++) { const c = gg.getGeometryN(i); try { if (!c.buffer(-1, 2).isEmpty()) keep.push(c); } catch (e) { keep.push(c); } } return keep.length ? U(keep) : null; };   // 폭 2m 미만 조각은 경계 접함으로
      const solid = gg => { if (!gg) return gg; const keep = []; for (let i = 0; i < gg.getNumGeometries(); i++) { const c = gg.getGeometryN(i); try { if (c.getArea() >= 1 && !c.buffer(-2.5, 2).isEmpty()) keep.push(c); } catch (e) { keep.push(c); } } return keep.length ? U(keep) : null; };
      prepared.forEach(q => {
        const detU = [];
        Object.entries(pieces.A[q.k]).forEach(([un, arr]) => { if (UMB.test(un)) return; const u = U(arr); if (u) { areas.A[q.k][un] = u.getArea(); detU.push(u); } });
        const dU = U(detU);
        Object.entries(pieces.A[q.k]).forEach(([un, arr]) => { if (!UMB.test(un)) return; let u = U(arr); if (u && dU) { try { u = solid(u.difference(dU)); } catch (e) { /* 그대로 */ } } const a = u ? u.getArea() : 0; if (a > 0.005) areas.A[q.k][un] = a; });
        ['D', 'E'].forEach(g => Object.entries(pieces[g][q.k]).forEach(([un, arr]) => { const u = thin(U(arr)), a = u ? u.getArea() : 0; if (a >= 1) areas[g][q.k][un] = a; else { const cur = nearD[g][q.k][un]; nearD[g][q.k][un] = cur == null ? 0 : Math.min(cur, 0); } }));
        // 1㎡ 미만 용도지역 조각(자료 경계 어긋남)은 가장 큰 용도지역에 합침
        const ra = areas.A[q.k], big = Object.keys(ra).sort((a, b) => ra[b] - ra[a])[0];
        Object.keys(ra).forEach(un => { if (un !== big && ra[un] < 1) { ra[big] += ra[un]; delete ra[un]; } });
      });
      if (umb.length) {
        const dAll = U(detail.map(x => x.g5));
        umb.forEach(x => {
          let r = x.g5; if (dAll) { try { r = solid(r.difference(dAll)); } catch (e) { /* 그대로 */ } }
          if (!r || r.getArea() < 1) return;
          const of = fmt3857.readFeature({ type: 'Feature', geometry: wr.write(r), properties: {} }, { dataProjection: 'EPSG:5186', featureProjection: 'EPSG:3857' });
          of.set('g', 'A'); of.set('un', x.un); olFeats.push(of);
        });
      }
      // 사업지구 안에 들어온 지구는 '주변' 목록에서 뺌
      ['D', 'E'].forEach(g => Object.keys(nearD[g]).forEach(k => Object.keys(nearD[g][k]).forEach(un => { if (areas[g][k][un]) delete nearD[g][k][un]; })));
      App.src.zone.clear(); App.src.zone.addFeatures(olFeats);
      SPEC.clear();
      state = { feats, areas, near: nearD, totals, errs, at: new Date() };
      const cnt = g => feats.filter(x => x.g === g).length;
      msg.textContent = `완료: 용도지역 ${cnt('A')}개 · 용도지구 ${cnt('D')}개 · 기타 ${cnt('E')}개 구역 (주변 ${m.toLocaleString()}m 안)` + (errs.length ? ` · 받지 못함: ${errs.join(' / ')}` : '');
      render(); refreshMaps(); App.emit();
      if (App.layout && App.layout.fit && App.embedView && App.embedView.zone === 'print') App.layout.fit();
    } catch (e) { msg.textContent = '오류: ' + e.message; }
    finally { btn.disabled = false; }
  }

  // ------------------------------------------------------------ 표
  function roundTo(vals, total) {
    const c = vals.map(v => Math.floor(v * 100)), want = Math.round(total * 100);
    let left = want - c.reduce((a, b) => a + b, 0);
    vals.map((v, i) => [v * 100 - Math.floor(v * 100), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { c[i]++; left--; } });
    return c.map(v => v / 100);
  }
  function model() {
    if (!state) return null;
    const o = O();
    return Object.keys(state.totals).map(cat => {
      const tot = state.totals[cat], t = Number(o.target[cat]), k = t > 0 && tot > 0 ? t / tot : 1, T = tot * k;
      const ra = state.areas.A[cat] || {};
      const names = Object.keys(ra).sort((a, b) => (ORDER_A.indexOf(a) + 1 || 99) - (ORDER_A.indexOf(b) + 1 || 99));
      const covered = names.reduce((s, n) => s + ra[n], 0), over = covered > tot * 1.001;
      // 용도지역끼리 겹치는 자료(드묾)면 합계를 도면 면적에 맞춰 나눔
      const f = over ? tot / covered : 1; let none = Math.max(0, tot - covered * f), gap = 0;
      // 용도지역 자료 사이 작은 틈(10㎡ 미만이면서 0.05% 미만)은 가장 큰 용도지역에 넣음
      if (names.length && none > 0 && none < 10 && none < tot * 0.0005) { gap = none; none = 0; }
      const big = names.slice().sort((a, b) => ra[b] - ra[a])[0];
      const vals = names.map(n => (ra[n] * f + (n === big ? gap : 0)) * k); if (none * k >= 0.005) vals.push(none * k);
      const r = roundTo(vals, T);
      const A = names.map((n, i) => ({ name: n, area: r[i], s: spec('A', n) }));
      if (none * k >= 0.005) A.push({ name: '자료 없음', area: r[r.length - 1], s: null, none: true });
      const side = g => {
        const ar = state.areas[g][cat] || {}, nr = state.near[g][cat] || {};
        const rows = Object.keys(ar).sort((a, b) => ar[b] - ar[a]).map(n => ({ name: n, area: Math.round(ar[n] * k * 100) / 100, s: spec(g, n) }));
        const nrows = Object.keys(nr).sort((a, b) => nr[a] - nr[b]).map(n => ({ name: n, dist: nr[n], s: spec(g, n) }));
        return { rows, nrows };
      };
      return { cat, A, D: side('D'), E: side('E'), total: Math.round(T * 100) / 100, rawTotal: tot, factor: k, corrected: k !== 1, over, gap: gap * k, big };
    });
  }
  const sw = s => s ? `<span class="zone-sw" style="background:${s.bg || '#fff'};border-color:${s.line || '#888'}${s.pat ? ';background-image:' + swCss(s.pat) : ''}"></span>` : '<span class="zone-sw"></span>';
  function swCss(p) {
    if (p.t === 'hatch') return `repeating-linear-gradient(-45deg, ${p.c} 0 1px, transparent 1px 4px)`;
    if (p.t === 'hline') return `repeating-linear-gradient(0deg, ${p.c} 0 1px, transparent 1px 4px)`;
    return `radial-gradient(circle, ${p.t === 'dot' ? p.c : 'transparent'} 1.2px, ${p.c} 1.3px, ${p.c} 1.9px, transparent 2px)`;
  }
  const dist = v => v <= 0.005 ? '0m (경계 접함)' : v < 1 ? '1m 미만' : Math.round(v).toLocaleString() + 'm';
  function sentence(b) {
    const o = O(), pc = a => f1(b.total ? a / b.total * 100 : 0);
    const A = b.A.filter(r => !r.none), parts = [];
    let t = `${b.cat}(${fmt(b.total)}㎡)의 용도지역은 ` + (A.length ? A.map(r => `${r.name} ${fmt(r.area)}㎡(${pc(r.area)}%)`).join(', ') + '로 구성되어 있다' : '자료가 없다');
    const none = b.A.find(r => r.none); if (none && A.length) t += ` (용도지역 자료가 없는 부분 ${fmt(none.area)}㎡)`;
    parts.push(t + '.');
    const side = (g, label, jo) => {
      const x = b[g];
      if (x.rows.length) return `${label}${jo} ${x.rows.map(r => `${r.name} ${fmt(r.area)}㎡(${pc(r.area)}%)`).join(', ')}가 지정되어 있다.`;
      return `${b.cat} 안에 지정된 ${label}${jo} 없다` + (x.nrows.length ? `(주변: ${x.nrows.slice(0, 5).map(r => `${r.name} 약 ${dist(r.dist)}`).join(', ')}).` : '.');
    };
    if (o.show.D) parts.push(side('D', '용도지구', '는'));
    if (o.show.E) parts.push(side('E', '기타 구역·도시계획시설', '은'));
    return parts.join(' ');
  }
  function sideTable(b, g, title) {
    const x = b[g], pc = a => fmt(b.total ? a / b.total * 100 : 0);
    let h = `<table class="lc-tbl zone-tbl"><tr><th>${title}</th><th>면적(㎡)</th><th>비율(%)</th></tr>`;
    if (!x.rows.length && !x.nrows.length) h += `<tr><td class="zl">해당 없음</td><td>-</td><td>-</td></tr>`;
    x.rows.forEach(r => { h += `<tr><td class="zl">${sw(r.s)}${esc(r.name)}${r.s && r.s.std === false ? ' <small class="hint">(표시기준 없음)</small>' : ''}</td><td>${fmt(r.area)}</td><td>${pc(r.area)}</td></tr>`; });
    x.nrows.forEach(r => { h += `<tr class="zone-near"><td class="zl">${sw(r.s)}${esc(r.name)}</td><td colspan="2">주변 ${dist(r.dist)}</td></tr>`; });
    return h + '</table>';
  }
  function render() {
    const m = model(), box = $('#zoneResult');
    if (!m) { box.hidden = true; return; }
    box.hidden = false;
    const o = O();
    $('#zoneFix').innerHTML = m.map(b => `<div class="fix-row"><span class="fix-cat">${esc(b.cat)}</span><span class="fix-raw">도면 ${fmt(b.rawTotal)}㎡</span>
      <label class="unit-input"><input type="number" min="0" step="any" data-zonefix="${esc(b.cat)}" value="${o.target[b.cat] || ''}" placeholder="발주처 면적"><span class="unit">㎡</span></label></div>
      ${b.corrected ? `<div class="hint fix-note">· 보정 비율 ${(b.factor * 100).toFixed(3)}%</div>` : ''}`).join('');
    let h = '';
    m.forEach(b => {
      h += `<div class="zone-cat">${m.length > 1 ? `<div class="key-name lc-h">${esc(b.cat)}${b.corrected ? ' <span class="tag">면적 보정</span>' : ''}</div>` : (b.corrected ? '<div class="hint"><span class="tag">면적 보정</span></div>' : '')}`;
      if (o.show.A) {
        h += `<table class="lc-tbl zone-tbl"><tr><th>용도지역</th><th>면적(㎡)</th><th>비율(%)</th></tr>`;
        b.A.forEach(r => { h += `<tr><td class="zl">${sw(r.s)}${esc(r.name)}</td><td>${fmt(r.area)}</td><td>${fmt(b.total ? r.area / b.total * 100 : 0)}</td></tr>`; });
        h += `<tr class="sum"><td class="zl">계</td><td>${fmt(b.total)}</td><td>${fmt(100)}</td></tr></table>`;
        if (b.over) h += '<div class="hint">· 용도지역 자료끼리 겹치는 부분이 있어 도면 면적에 맞춰 나눴습니다.</div>';
        if (b.gap > 0) h += `<div class="hint">· 용도지역 자료 사이 틈 ${fmt(b.gap)}㎡는 ${esc(b.big)}에 넣었습니다.</div>`;
      }
      if (o.show.D) h += sideTable(b, 'D', '용도지구');
      if (o.show.E) h += sideTable(b, 'E', '기타 구역·도시계획시설');
      h += `<div class="zone-sent">${esc(sentence(b))}</div></div>`;
    });
    $('#zoneTables').innerHTML = h;
  }
  function copyTable() {
    const m = model(); if (!m) return;
    const o = O(), lines = [], pc = (b, a) => (b.total ? a / b.total * 100 : 0).toFixed(2);
    m.forEach(b => {
      lines.push(b.cat);
      if (o.show.A) { lines.push(['용도지역', '면적(㎡)', '비율(%)'].join('\t')); b.A.forEach(r => lines.push([r.name, r.area.toFixed(2), pc(b, r.area)].join('\t'))); lines.push(['계', b.total.toFixed(2), '100.00'].join('\t')); lines.push(''); }
      [['D', '용도지구'], ['E', '기타 구역·도시계획시설']].forEach(([g, t]) => {
        if (!o.show[g]) return;
        lines.push([t, '면적(㎡)', '비율(%)'].join('\t'));
        if (!b[g].rows.length && !b[g].nrows.length) lines.push(['해당 없음', '-', '-'].join('\t'));
        b[g].rows.forEach(r => lines.push([r.name, r.area.toFixed(2), pc(b, r.area)].join('\t')));
        b[g].nrows.forEach(r => lines.push([r.name, '주변 ' + dist(r.dist), ''].join('\t')));
        lines.push('');
      });
      lines.push(sentence(b)); lines.push('');
    });
    navigator.clipboard.writeText(lines.join('\n')).then(() => App.toast('표와 문장을 복사했습니다. 엑셀이나 한글에 붙여넣으세요.', 'ok'), () => App.toast('복사하지 못했습니다.', 'warn'));
  }

  // ------------------------------------------------------------ 화면
  function build() {
    const o = O();
    const SLD = (lab, k, d) => `<div class="slider" data-row="${k}"><span>${lab}</span><input type="range" min="0" max="1" step="0.05" data-opt="${k}" value="${App.opts[k] == null ? d : App.opts[k]}"> <span class="pct-box"><input type="number" min="0" max="100" step="5" data-pct="${k}" value="${Math.round((App.opts[k] == null ? d : App.opts[k]) * 100)}"><span>%</span></span></div>`;
    if (App.opts.opZone == null) App.opts.opZone = 0.75;
    if (App.opts.opZoneE == null) App.opts.opZoneE = 0.6;
    $('#zoneOpts').innerHTML = SLD('용도지역 불투명도', 'opZone', 0.75) + SLD('기타 구역 불투명도', 'opZoneE', 0.6) + SLD('도면 불투명도(경계)', 'opS', 1);
    $('#zoneMargin').value = o.margin; $('#zoneScheme').value = o.scheme; $('#zoneLabel').checked = !!o.label;
    ['A', 'D', 'E'].forEach(g => { const el = $('#zoneShow' + g); el.checked = !!o.show[g]; el.addEventListener('change', () => { o.show[g] = el.checked; App.saveOpts(); render(); refreshMaps(); App.emit(); if (App.layout && App.layout.redraw) App.layout.redraw(); }); });
    $('#zoneMargin').addEventListener('change', e => { o.margin = Math.max(0, Number(e.target.value) || 0); App.saveOpts(); });
    $('#zoneScheme').addEventListener('change', e => { o.scheme = e.target.value; SPEC.clear(); App.saveOpts(); render(); refreshMaps(); App.emit(); if (App.layout && App.layout.redraw) App.layout.redraw(); });
    $('#zoneLabel').addEventListener('change', e => { o.label = e.target.checked; App.saveOpts(); refreshMaps(); });
    $('#zonePat').checked = o.pat !== false;
    $('#zonePat').addEventListener('change', e => { o.pat = e.target.checked; App.saveOpts(); refreshMaps(); App.emit(); if (App.layout && App.layout.redraw) App.layout.redraw(); });
    $('#btnZoneRun').addEventListener('click', run);
    $('#zoneFix').addEventListener('change', e => { const c = e.target.dataset.zonefix; if (c == null) return; const v = Number(e.target.value); if (v > 0) o.target[c] = v; else delete o.target[c]; App.saveOpts(); render(); });
    $('#btnZoneCopy').addEventListener('click', copyTable);
  }
  App.zoneResult = () => model();
  const origInit = App.init;
  App.init = async function () { try { await origInit.apply(this, arguments); } catch (e) { console.error(e); } try { build(); } catch (e) { console.error(e); } };
})();
