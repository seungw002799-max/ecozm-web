/* 산사태위험지도 (산림청, 1~5등급, 10m 격자)
 * 위치·등급: 한국에스리 공개 이미지 서비스(LandslideHazard ImageServer, 원자료 산림청 산림공간정보서비스)를 실시간으로 사용
 * - 지도: 등급별 색으로 겹쳐 표시 (레이어 모음 주제에서)
 * - 계산: 사업지구·검토 반경 안의 등급별 면적 (computeHistograms, 10m 격자) */
(function () {
  const URL = 'https://portal.esrikr.com/arcgis/rest/services/LandslideHazard/ImageServer';
  const GR = [[1, '1등급', '#D7191C'], [2, '2등급', '#FDAE61'], [3, '3등급', '#FFFFBF'], [4, '4등급', '#A6D96A'], [5, '5등급', '#1A9641']];
  const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const RULE = JSON.stringify({ rasterFunction: 'Colormap', rasterFunctionArguments: { Colormap: GR.map(g => [g[0]].concat(rgb(g[2]))) }, variableName: 'Raster' });
  const $ = s => document.querySelector(s);
  App.SLIDE_GRADES = GR;
  // 이 서버는 변수 이름 대소문자를 가려서(bbox 등 소문자만 인식) 요청 주소의 변수 이름을 소문자로 바꿔 보냄
  App.slideMakeSource = () => new ol.source.ImageArcGISRest({ url: URL, crossOrigin: 'anonymous', ratio: 1, params: { renderingRule: RULE, interpolation: 'RSP_NearestNeighbor' },
    imageLoadFunction: (img, src) => { img.getImage().src = src.replace(/([?&])([A-Za-z]+)=/g, (m, s, k) => s + (k === 'renderingRule' ? k : k.toLowerCase()) + '=').replace('format=PNG32', 'format=png32'); } });
  App.slideLegend = () => (App.opts.slideShow ? GR.map(g => ({ t: '산사태위험 ' + g[1], ecolor: g[2] })) : []);

  // jsts 도형(EPSG:5186) → Esri 다각형 (바깥 고리 시계 방향, 구멍 반시계)
  function esriPoly(g) {
    const rings = [];
    const area = r => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; };   // + 반시계
    const add = (cs, outer) => { let r = cs.map(c => [Math.round(c.x * 100) / 100, Math.round(c.y * 100) / 100]); const a = area(r); if ((outer && a > 0) || (!outer && a < 0)) r = r.reverse(); rings.push(r); };
    for (let i = 0; i < g.getNumGeometries(); i++) { const p = g.getGeometryN(i); if (!p.getExteriorRing) continue; add(p.getExteriorRing().getCoordinates(), true); for (let k = 0; k < p.getNumInteriorRing(); k++) add(p.getInteriorRingN(k).getCoordinates(), false); }
    return { rings, spatialReference: { wkid: 5186 } };
  }
  async function hist(g) {
    const simp = jsts.simplify.DouglasPeuckerSimplifier.simplify(g, 2);
    const body = new URLSearchParams({ f: 'json', geometryType: 'esriGeometryPolygon', geometry: JSON.stringify(esriPoly(simp)), pixelSize: JSON.stringify({ x: 10, y: 10, spatialReference: { wkid: 5181 } }) });
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 60000);
    try {
      const r = await fetch(URL + '/computeHistograms', { method: 'POST', body, signal: ac.signal });
      const j = await r.json(); if (j.error) throw new Error(j.error.message || '서버 오류');
      const h = (j.histograms || [])[0]; const cnt = [0, 0, 0, 0, 0];
      if (h) h.counts.forEach((c, i) => { if (!c) return; const v = h.min + i * (h.max - h.min) / Math.max(1, h.size - 1); const k = Math.min(5, Math.max(1, Math.round(v))); cnt[k - 1] += c; });
      return cnt;
    } catch (e) { throw new Error(e.name === 'AbortError' ? '서버가 응답하지 않습니다 (시간 초과)' : e.message); } finally { clearTimeout(tm); }
  }
  const fmtA = a => (a >= 1e6 ? (a / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '㎢' : Math.round(a).toLocaleString('ko-KR') + '㎡');
  const pct = (a, b) => (b > 0 ? (a / b * 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '%' : '-');
  async function run() {
    const msg = $('#slideMsg'), out = $('#slideResult'), btn = $('#btnSlide');
    const rd = new jsts.io.GeoJSONReader(); const gs = App.sites.filter(s => s.geometry).map(s => rd.read(s.geometry));
    if (!gs.length) { App.toast && App.toast('먼저 도면 탭에서 사업지구를 올리세요.', 'warn'); return; }
    let site = gs[0]; for (let i = 1; i < gs.length; i++) site = site.union(gs[i]);
    const km = Math.max(0, Number(($('#protRadius') || {}).value) || App.opts.protRadius || 0);
    btn.disabled = true; msg.hidden = false; msg.className = 'progress'; msg.textContent = '사업지구 안 등급을 계산하는 중...';
    try {
      const A = site.getArea(), c1 = await hist(site);
      let c2 = null, ringA = 0;
      if (km > 0) { msg.textContent = '검토 반경 ' + km + 'km 안 등급을 계산하는 중...'; const buf = site.buffer(km * 1000, 16); ringA = buf.getArea(); c2 = await hist(buf); }
      const cellA = 100, sum1 = c1.reduce((a, b) => a + b, 0) * cellA, sum2 = c2 ? c2.reduce((a, b) => a + b, 0) * cellA : 0;
      const row = (lbl, col, a1, a2) => '<tr><td>' + (col ? '<span class="sl-sw" style="background:' + col + '"></span>' : '') + lbl + '</td><td class="num">' + fmtA(a1) + '</td><td class="num">' + pct(a1, A) + '</td>' + (c2 ? '<td class="num">' + fmtA(a2) + '</td><td class="num">' + pct(a2, ringA) + '</td>' : '') + '</tr>';
      const top = c1.findIndex(v => v > 0);
      out.innerHTML = '<div class="sl-sum">사업지구 안 가장 높은 위험등급: <b>' + (top < 0 ? '자료 없음 (산림 아님 또는 접경지역)' : GR[top][1]) + '</b></div>' +
        '<table class="sl-tbl"><thead><tr><th>등급</th><th colspan="2">사업지구 안</th>' + (c2 ? '<th colspan="2">반경 ' + km + 'km 안</th>' : '') + '</tr></thead><tbody>' +
        GR.map((g, i) => row(g[1], g[2], c1[i] * cellA, c2 ? c2[i] * cellA : 0)).join('') +
        row('자료 없음 (비산림 등)', '', Math.max(0, A - sum1), c2 ? Math.max(0, ringA - sum2) : 0) +
        '</tbody></table><ul class="bullets"><li>면적은 10m 격자 수 × 100㎡ (경계 부근은 격자 단위 오차)</li><li>1·2등급은 산사태 발생 위험이 상대적으로 큰 지역</li></ul>';
      msg.textContent = '완료';
    } catch (e) { msg.className = 'progress err'; msg.textContent = '계산 실패: ' + e.message; }
    finally { btn.disabled = false; }
  }
  function init() {
    const chk = $('#slideShow'), op = $('#slideOp'); if (!chk) return;
    chk.checked = !!App.opts.slideShow; op.value = Math.round((App.opts.slideOp == null ? 0.7 : App.opts.slideOp) * 100);
    const apply = () => { App.saveOpts(); App.liveSets.forEach(s => s.refresh && s.refresh()); if (App.layout && App.layout.redraw) App.layout.redraw(); App.emit && App.emit(); };
    chk.addEventListener('change', () => { App.opts.slideShow = chk.checked; apply(); });
    op.addEventListener('input', () => { App.opts.slideOp = Math.max(0, Math.min(100, Number(op.value) || 0)) / 100; apply(); });
    $('#btnSlide').addEventListener('click', run);
  }
  const oi = App.init; App.init = async function () { const r = await oi.apply(this, arguments); try { init(); } catch (e) { console.error(e); } return r; };
})();
