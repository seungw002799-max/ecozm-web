/* 지형 분석 (표고·경사): 1:5,000 수치지형도(DXF·SHP)의 등고선·표고점 -> TIN(삼각망) -> 격자 DEM -> 사업지구로 잘라 표고·경사 분석
 * QGIS 에서 하던 순서(등고선 -> TIN 보간 -> DEM -> 경사(Horn) -> 재분류 -> 구역별 면적)를 브라우저에서 그대로 함.
 * 파일은 이 PC 브라우저 안에서만 처리. 면적은 격자 칸을 사업지구 경계로 정확히 잘라 계산. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = v => App.esc(v);
  const SHP_URL = ['vendor/shp.min.js', 'https://cdn.jsdelivr.net/npm/shpjs@6.1.0/dist/shp.min.js'];
  const TW = '+towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43';
  const G0 = '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
  // 수치지형도 좌표계 후보 (도엽 좌표를 사업지구(EPSG:5186)와 가장 가까운 것으로 자동 선택)
  const CRS = [
    ['EPSG:5186', 'GRS80 중부원점 (5186)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 ' + G0],
    ['EPSG:5185', 'GRS80 서부원점 (5185)', '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 ' + G0],
    ['EPSG:5187', 'GRS80 동부원점 (5187)', '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 ' + G0],
    ['EPSG:5188', 'GRS80 동해원점 (5188)', '+proj=tmerc +lat_0=38 +lon_0=131 +k=1 +x_0=200000 +y_0=600000 ' + G0],
    ['EPSG:5179', 'UTM-K (5179)', '+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 ' + G0],
    ['EPSG:5181', 'GRS80 중부원점 가산50만 (5181)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 ' + G0],
    ['EPSG:5174', 'Bessel 중부원점 (5174)', '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs'],
    ['EPSG:5173', 'Bessel 서부원점 (5173)', '+proj=tmerc +lat_0=38 +lon_0=125.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs'],
    ['EPSG:5176', 'Bessel 동부원점 (5176)', '+proj=tmerc +lat_0=38 +lon_0=129.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs'],
  ];
  const T5186 = CRS[0][2];
  // 등고선·표고점 레이어 이름 (수치지형도 v2: F0017111 주곡선, F0017112 간곡선, F0017113 조곡선, F0017114 계곡선 / v1: 7111~7114, 표고점 7217)
  const CT_RE = /^(F00171\d\d|F0010000|711[1-4])$|등고|contour/i, PT_RE = /^(F00272\d\d|F0020000|721\d)$|표고점|spot/i, IDX_RE = /^(F0017114|7114)$|계곡/;
  const ELEV_COLS = ['#38a800', '#70c400', '#a8e000', '#d1ff73', '#ffff73', '#ffd37f', '#e6a800', '#c48a00', '#a87000', '#8a5a00', '#734c00', '#5c3d00'];
  const SLOPE_COLS = ['#1a9850', '#66bd63', '#a6d96a', '#d9ef8b', '#fee08b', '#fdae61', '#f46d43', '#d73027', '#a50026', '#7f0020'];

  const O = () => { const o = App.opts.terrain = App.opts.terrain || {};
    if (!o.cell) o.cell = 5; if (!o.method) o.method = 'exact'; if (o.margin == null) o.margin = 50; if (!o.view) o.view = 'elev'; if (o.eInt == null) o.eInt = '';
    if (!o.sBreaks) o.sBreaks = '5,10,15,20,25'; if (o.clip == null) o.clip = false; if (o.ct == null) o.ct = false; if (o.op == null) o.op = 0.85; return o; };
  let files = [];      // { id, name, crs: 'auto'|EPSG, autoCrs, layers: { name: {lines, pts, zmin, zmax, zs:Set, on} }, lines: [{layer, c: [x,y,z,...]}], pts: [{layer,x,y,z}] }
  let state = null;    // 계산 결과
  let seq = 0;
  const tick = () => new Promise(r => setTimeout(r, 0));

  // ------------------------------------------------------------ DXF 읽기 (높이 값 포함, 큰 파일도 빠르게 직접 읽음)
  function decodeText(buf) {
    const u8 = new Uint8Array(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (e) { return new TextDecoder('euc-kr').decode(u8); }
  }
  function parseDxf(text) {
    const lines = [], pts = [];
    let p = 0; const N = text.length;
    const nextLine = () => { if (p >= N) return null; let q = text.indexOf('\n', p); if (q < 0) q = N; let s = text.slice(p, q); p = q + 1; if (s.charCodeAt(s.length - 1) === 13) s = s.slice(0, -1); return s; };
    let section = null, expectSecName = false;
    let ent = null, poly = null;   // poly: POLYLINE 진행 중 (VERTEX 모음)
    const finish = () => {
      if (!ent) return;
      const t = ent.type;
      if (t === 'LWPOLYLINE') { if (ent.xy.length >= 4) { const c = []; for (let i = 0; i < ent.xy.length; i += 2) c.push(ent.xy[i], ent.xy[i + 1], ent.elev); if (ent.closed) c.push(ent.xy[0], ent.xy[1], ent.elev); lines.push({ layer: ent.layer, c }); } }
      else if (t === 'POLYLINE') { poly = { layer: ent.layer, elev: ent.z || 0, is3d: !!(ent.flags & 8), closed: !!(ent.flags & 1), c: [], mesh: !!(ent.flags & 16 || ent.flags & 64) }; }
      else if (t === 'VERTEX') { if (poly && !poly.mesh && !(ent.flags & 128)) poly.c.push(ent.x, ent.y, poly.is3d ? ent.z : (ent.z || poly.elev)); }
      else if (t === 'SEQEND') { if (poly && poly.c.length >= 6) { if (poly.closed) poly.c.push(poly.c[0], poly.c[1], poly.c[2]); lines.push({ layer: poly.layer, c: poly.c }); } poly = null; }
      else if (t === 'LINE') lines.push({ layer: ent.layer, c: [ent.x, ent.y, ent.z, ent.x2, ent.y2, ent.z2] });
      else if (t === 'POINT' || t === 'INSERT') { if (isFinite(ent.x) && isFinite(ent.y)) pts.push({ layer: ent.layer, x: ent.x, y: ent.y, z: ent.z }); }
      ent = null;
    };
    for (;;) {
      const cs = nextLine(); if (cs === null) break; const vs = nextLine(); if (vs === null) break;
      const code = parseInt(cs, 10);
      if (code === 0) {
        const v = vs.trim();
        if (section === 'ENTITIES') finish();
        if (v === 'SECTION') { expectSecName = true; continue; }
        if (v === 'ENDSEC') { section = null; continue; }
        if (v === 'EOF') break;
        if (section === 'ENTITIES') ent = { type: v, layer: '0', xy: [], elev: 0, x: NaN, y: NaN, z: 0, x2: NaN, y2: NaN, z2: 0, flags: 0, closed: false };
        continue;
      }
      if (expectSecName && code === 2) { section = vs.trim(); expectSecName = false; continue; }
      if (!ent) continue;
      switch (code) {
        case 8: ent.layer = vs.trim(); break;
        case 10: if (ent.type === 'LWPOLYLINE') ent.xy.push(parseFloat(vs)); else ent.x = parseFloat(vs); break;
        case 20: if (ent.type === 'LWPOLYLINE') ent.xy.push(parseFloat(vs)); else ent.y = parseFloat(vs); break;
        case 30: ent.z = parseFloat(vs) || 0; break;
        case 11: ent.x2 = parseFloat(vs); break;
        case 21: ent.y2 = parseFloat(vs); break;
        case 31: ent.z2 = parseFloat(vs) || 0; break;
        case 38: ent.elev = parseFloat(vs) || 0; break;
        case 70: ent.flags = parseInt(vs, 10) || 0; if (ent.type === 'LWPOLYLINE') ent.closed = !!(ent.flags & 1); break;
      }
    }
    finish();
    return { lines, pts };
  }
  // SHP: 높이 = 속성(등고수치·CONT·HEIGHT 등) 또는 Z 좌표
  function loadScript(url) { if (window.shp) return Promise.resolve(); if (window.loadLibScript) return window.loadLibScript(url); return new Promise((ok, no) => { const s = document.createElement('script'); s.src = [].concat(url)[0]; s.onload = ok; s.onerror = () => no(new Error('라이브러리를 불러오지 못했습니다')); document.head.appendChild(s); }); }
  function fromFc(fc, layer, out) {
    const feats = fc.features || [];
    const props = feats.slice(0, 200).map(f => f.properties || {});
    const keys = props.length ? Object.keys(props[0]) : [];
    const num = keys.filter(k => props.filter(p => isFinite(parseFloat(p[k]))).length > props.length * 0.8);
    let fld = num.find(k => /^(cont|등고수치|등고|높이|표고|elev|height|z|hgt|numi)/i.test(k));
    if (!fld) fld = num.find(k => new Set(props.map(p => p[k])).size > 3 && props.some(p => Number(p[k]) > 1));
    feats.forEach(f => {
      const g = f.geometry; if (!g) return;
      const zf = fld ? parseFloat((f.properties || {})[fld]) : NaN;
      const add = (t, co) => {
        if (t === 'Point') out.pts.push({ layer, x: co[0], y: co[1], z: isFinite(zf) ? zf : (co[2] || 0) });
        else if (t === 'LineString') { const c = []; co.forEach(q => c.push(q[0], q[1], isFinite(zf) ? zf : (q[2] || 0))); if (c.length >= 6) out.lines.push({ layer, c }); }
        else if (t === 'Polygon') co.forEach(r => add('LineString', r));
        else if (t.startsWith('Multi')) co.forEach(x => add(t.slice(5), x));
      };
      add(g.type, g.coordinates);
    });
    return fld || (out.lines.some(l => l.c[2]) ? 'Z 좌표' : null);
  }
  async function readFile(file) {
    const name = file.name, ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase(), buf = await file.arrayBuffer();
    let res = { lines: [], pts: [] }, fields = {};
    if (ext === '.dxf') res = parseDxf(decodeText(buf));
    else if (ext === '.zip' || ext === '.shp') {
      await loadScript(SHP_URL);
      if (ext === '.shp') fields[name] = fromFc({ features: window.shp.parseShp(buf).map(g => ({ geometry: g, properties: {} })) }, name.replace(/\.shp$/i, ''), res);
      else { const r = await window.shp(buf); (Array.isArray(r) ? r : [r]).forEach(fc => { const ln = fc.fileName || name; fields[ln] = fromFc(fc, ln, res); }); }
    } else if (ext === '.dwg') throw new Error('DWG는 아직 지원하지 않습니다. 수치지형도는 DXF나 SHP(zip)로 받아 주세요.');
    else throw new Error('지원하지 않는 형식입니다: ' + ext);
    const layers = {};
    const L = n => (layers[n] = layers[n] || { lines: 0, pts: 0, zmin: Infinity, zmax: -Infinity, zs: new Set(), zero: 0, field: fields[n] });
    const z = (l, v) => { if (!v) { l.zero++; return; } if (v < l.zmin) l.zmin = v; if (v > l.zmax) l.zmax = v; if (l.zs.size < 400) l.zs.add(v); };
    res.lines.forEach(ln => { const l = L(ln.layer); l.lines++; z(l, ln.c[2]); });
    res.pts.forEach(pt => { const l = L(pt.layer); l.pts++; z(l, pt.z); });
    Object.entries(layers).forEach(([n, l]) => { l.on = l.zs.size >= 2 && ((l.lines && CT_RE.test(n)) || (l.pts && PT_RE.test(n)) || (!!l.field && l.zs.size >= 3)); });
    // 자동 선택이 하나도 없으면 높이 값이 여러 개인 선 레이어
    if (!Object.values(layers).some(l => l.on)) Object.values(layers).forEach(l => { l.on = l.lines > 0 && l.zs.size >= 5; });
    let bb = [Infinity, Infinity, -Infinity, -Infinity];
    res.lines.forEach(ln => { for (let i = 0; i < ln.c.length; i += 3) { const x = ln.c[i], y = ln.c[i + 1]; if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y; } });
    res.pts.forEach(q => { if (q.x < bb[0]) bb[0] = q.x; if (q.y < bb[1]) bb[1] = q.y; if (q.x > bb[2]) bb[2] = q.x; if (q.y > bb[3]) bb[3] = q.y; });
    return { id: ++seq, name, crs: 'auto', layers, lines: res.lines, pts: res.pts, bb };
  }
  // 좌표계 자동: 도엽 가운데를 각 후보로 5186 변환했을 때 사업지구에 가장 가까운 것
  function siteCenter() {
    const ss = App.sites.filter(s => s.bbox); if (!ss.length) return null;
    const b = ss.reduce((a, s) => [Math.min(a[0], s.bbox[0]), Math.min(a[1], s.bbox[1]), Math.max(a[2], s.bbox[2]), Math.max(a[3], s.bbox[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  }
  function autoCrs(f) {
    if (!isFinite(f.bb[0])) return { key: 'EPSG:5186', d: NaN };
    const c = [(f.bb[0] + f.bb[2]) / 2, (f.bb[1] + f.bb[3]) / 2], sc = siteCenter();
    let best = null;
    CRS.forEach(([k, , def]) => { try { const p = k === 'EPSG:5186' ? c : proj4(def, T5186, c); const ll = proj4(T5186, 'EPSG:4326', p);
      if (!(ll[0] > 124 && ll[0] < 132.2 && ll[1] > 32.8 && ll[1] < 38.9)) return;
      const d = sc ? Math.hypot(p[0] - sc[0], p[1] - sc[1]) : (k === 'EPSG:5186' ? 0 : 1); if (!best || d < best.d - 1) best = { key: k, d }; } catch (e) { /* 무시 */ } });
    return best || { key: 'EPSG:5186', d: NaN };
  }
  const crsOf = f => (f.crs === 'auto' ? autoCrs(f).key : f.crs);

  // ------------------------------------------------------------ 파일 목록 UI
  function renderFiles() {
    const box = $('#terFiles');
    if (!files.length) { box.innerHTML = ''; return; }
    box.innerHTML = files.map(f => {
      const ac = autoCrs(f), far = isFinite(ac.d) && ac.d > 20000;
      const lys = Object.entries(f.layers).sort((a, b) => (b[1].on - a[1].on) || ((b[1].lines + b[1].pts) - (a[1].lines + a[1].pts)));
      return `<div class="site-card ter-file"><div class="ter-fh"><b title="${esc(f.name)}">${esc(f.name)}</b><button type="button" class="btn small" data-terdel="${f.id}">삭제</button></div>
        <label class="field"><span>좌표계</span><select data-tercrs="${f.id}"><option value="auto" ${f.crs === 'auto' ? 'selected' : ''}>자동: ${esc((CRS.find(c => c[0] === ac.key) || [])[1] || ac.key)}</option>${CRS.map(c => `<option value="${c[0]}" ${f.crs === c[0] ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</select></label>
        ${far ? `<div class="hint warn">사업지구와 약 ${(ac.d / 1000).toFixed(1)}km 떨어져 있습니다. 도엽이나 좌표계를 확인하세요.</div>` : ''}
        <div class="ter-layers">${lys.map(([n, l]) => `<label class="check ter-ly"><input type="checkbox" data-terly="${f.id}" data-name="${esc(n)}" ${l.on ? 'checked' : ''}> <span class="ter-ln">${esc(n)}</span>
          <small>${l.lines ? '선 ' + l.lines.toLocaleString() : ''}${l.pts ? ' 점 ' + l.pts.toLocaleString() : ''}${l.zs.size ? ' · ' + Math.round(l.zmin) + '~' + Math.round(l.zmax) + 'm' : ' · 높이 없음'}${l.field && l.field !== 'Z 좌표' ? ' (' + esc(l.field) + ')' : ''}</small></label>`).join('')}</div></div>`;
    }).join('');
  }
  async function addFiles(list) {
    const msg = $('#terMsg'); msg.hidden = false; msg.className = 'progress';
    for (const file of list) {
      msg.textContent = file.name + ' 읽는 중...'; await tick();
      try { const f = await readFile(file); files.push(f); const n = Object.values(f.layers).filter(l => l.on).length; msg.textContent = `${file.name}: 선 ${f.lines.length.toLocaleString()}개, 점 ${f.pts.length.toLocaleString()}개 · 높이 레이어 ${n}개 자동 선택`; }
      catch (e) { msg.className = 'progress err'; msg.textContent = file.name + ': ' + e.message; }
      renderFiles();
    }
  }

  // ------------------------------------------------------------ 계산
  function classesElev(lo, hi) {
    let it = Number(O().eInt);
    if (!(it > 0)) { const R = Math.max(1, hi - lo); it = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find(v => R / v <= 4) || 500; }
    // 보고서 표처럼 양 끝은 열린 구간 (예: 20m 미만 / 20~25m / … / 40m 이상)
    const b0 = Math.floor(lo / it) * it, top = Math.max(b0 + it, Math.ceil(hi / it) * it), out = [[-1e9, b0]];
    for (let v = b0; v < top - 1e-9; v += it) out.push([v, v + it]);
    out.push([top, 1e9]);
    const n = out.length;
    return out.map((r, i) => ({ lo: r[0], hi: r[1], label: i === 0 ? r[1] + 'm 미만' : i === n - 1 ? r[0] + 'm 이상' : r[0] + '~' + r[1] + 'm', color: ramp(ELEV_COLS, i, n) }));
  }
  function classesSlope() {
    const br = String(O().sBreaks).split(/[,\s]+/).map(Number).filter(v => v > 0 && v < 90).sort((a, b) => a - b).filter((v, i, a) => a.indexOf(v) === i);
    const ed = [0].concat(br), out = [];
    ed.forEach((v, i) => out.push({ lo: v, hi: i + 1 < ed.length ? ed[i + 1] : 90, label: i === 0 && ed.length > 1 ? ed[1] + '° 미만' : i + 1 < ed.length ? v + '~' + ed[i + 1] + '°' : v + '° 이상' }));
    return out.map((c, i) => Object.assign(c, { color: ramp(SLOPE_COLS, i, out.length) }));
  }
  function ramp(cols, i, n) { if (n <= 1) return cols[0]; const t = i / (n - 1) * (cols.length - 1), k = Math.min(cols.length - 2, Math.floor(t)), f = t - k;
    const a = cols[k], b = cols[k + 1], h = (s, j) => parseInt(s.slice(1 + j * 2, 3 + j * 2), 16);
    return '#' + [0, 1, 2].map(j => Math.round(h(a, j) + (h(b, j) - h(a, j)) * f).toString(16).padStart(2, '0')).join(''); }
  const clsOf = (cls, v) => { for (let i = 0; i < cls.length; i++) if (v < cls[i].hi || i === cls.length - 1) return i; return -1; };

  async function run() {
    const o = O(), msg = $('#terMsg'), btn = $('#btnTerRun');
    const sites = App.sites.filter(s => s.geometry);
    if (!sites.length) return App.toast('먼저 도면 탭에서 사업지구·노선을 올리세요.', 'warn');
    if (!files.length) return App.toast('수치지형도 파일을 먼저 올리세요.', 'warn');
    if (!window.Delaunator) return App.toast('삼각망 라이브러리를 불러오지 못했습니다. 새로 고침(Ctrl+F5) 해 보세요.', 'error');
    btn.disabled = true; msg.hidden = false; msg.className = 'progress';
    try {
      const rd = new jsts.io.GeoJSONReader(), byCat = {};
      sites.forEach(s => { const g = rd.read(s.geometry); byCat[s.category] = byCat[s.category] ? byCat[s.category].union(g) : g; });
      let all = null; Object.values(byCat).forEach(g => { all = all ? all.union(g) : g; });
      const cs = Math.max(0.5, Number(o.cell) || 5), m = Math.max(0, Number(o.margin) || 0), e = all.getEnvelopeInternal();
      const qg = o.method === 'qgis';
      // QGIS 방식: TIN 보간 '범위 = 지형 레이어' 처럼 격자 원점을 지형 레이어 범위 왼쪽 위(최소 X, 최대 Y)에 맞춤
      let gx = 0, gy = 0;
      if (qg) { let mnx = Infinity, mxy = -Infinity;
        for (const f of files) { const key = crsOf(f), def = (CRS.find(c => c[0] === key) || CRS[0])[2], cv = key === 'EPSG:5186' ? null : proj4(def, T5186);
          let fx = Infinity, fy = -Infinity;
          for (const ln of f.lines) { const ly = f.layers[ln.layer]; if (!ly || !ly.on) continue; const c = ln.c; for (let i = 0; i < c.length; i += 3) { if (!c[i + 2]) continue; if (c[i] < fx) fx = c[i]; if (c[i + 1] > fy) fy = c[i + 1]; } }
          for (const pt of f.pts) { const ly = f.layers[pt.layer]; if (!ly || !ly.on || !pt.z) continue; if (pt.x < fx) fx = pt.x; if (pt.y > fy) fy = pt.y; }
          if (!isFinite(fx)) continue; const q = cv ? cv.forward([fx, fy]) : [fx, fy]; if (q[0] < mnx) mnx = q[0]; if (q[1] > mxy) mxy = q[1]; }
        if (isFinite(mnx)) { gx = mnx; gy = mxy; } }
      const sx = v => gx + Math.floor((v - gx) / cs) * cs, cx_ = v => gx + Math.ceil((v - gx) / cs) * cs, sy = v => gy + Math.floor((v - gy) / cs) * cs, cy_ = v => gy + Math.ceil((v - gy) / cs) * cs;
      const bb = [sx(e.getMinX() - m), sy(e.getMinY() - m), cx_(e.getMaxX() + m), cy_(e.getMaxY() + m)];
      const nx = Math.round((bb[2] - bb[0]) / cs), ny = Math.round((bb[3] - bb[1]) / cs);
      if (nx * ny > 6e6) throw new Error(`격자가 너무 많습니다 (${nx}×${ny}). 격자 크기를 키우거나 주변 여유를 줄이세요.`);
      // 1) 등고선·표고점 점 모으기 (분석 범위 + 지지 범위 300m)
      msg.textContent = '등고선 점 모으는 중...'; await tick();
      const S = 300, sb = [bb[0] - S, bb[1] - S, bb[2] + S, bb[3] + S], inS = (x, y) => x >= sb[0] && x <= sb[2] && y >= sb[1] && y <= sb[3];
      const P = [], Z = [], ctLines = [], seen = new Set(); let zeroSkip = 0;
      const DB = [bb[0] - 30, bb[1] - 30, bb[2] + 30, bb[3] + 30], inD = (x, y) => x >= DB[0] && x <= DB[2] && y >= DB[1] && y <= DB[3];   // 지도에 그릴 등고선 범위
      const maxSeg = Math.max(cs * 2, 5);
      const push = (x, y, z) => { const k = Math.round(x * 20) + ',' + Math.round(y * 20); if (seen.has(k)) return; seen.add(k); P.push(x, y); Z.push(z); };
      for (const f of files) {
        const key = crsOf(f), def = (CRS.find(c => c[0] === key) || CRS[0])[2], conv = key === 'EPSG:5186' ? null : proj4(def, T5186);
        const tf = conv ? (x, y) => conv.forward([x, y]) : (x, y) => [x, y];
        for (const ln of f.lines) {
          const ly = f.layers[ln.layer]; if (!ly || !ly.on) continue;
          const c = ln.c; let prev = null, out = [];
          const flush = () => { if (out.length >= 4) ctLines.push({ layer: ln.layer, c: out, z: c[2] }); out = []; };
          const thin = Math.min(1, cs / 4); let tx = NaN, ty = NaN;   // 너무 촘촘한 꼭짓점 솎기 (약 1m 간격, 5m 격자 결과에는 영향 없음)
          for (let i = 0; i < c.length; i += 3) {
            const z = c[i + 2]; if (!z) { zeroSkip++; prev = null; continue; }
            if (i > 0 && i < c.length - 3 && Math.hypot(c[i] - tx, c[i + 1] - ty) < thin) continue;
            tx = c[i]; ty = c[i + 1];
            const q = tf(c[i], c[i + 1]);
            if (prev) { const d = Math.hypot(q[0] - prev[0], q[1] - prev[1]); if (d > maxSeg && (inS(q[0], q[1]) || inS(prev[0], prev[1]))) { const n = Math.ceil(d / maxSeg); for (let k = 1; k < n; k++) { const t = k / n, x = prev[0] + (q[0] - prev[0]) * t, y = prev[1] + (q[1] - prev[1]) * t; if (inS(x, y)) push(x, y, prev[2] + (z - prev[2]) * t); } } }
            if (inS(q[0], q[1])) push(q[0], q[1], z);
            if (inD(q[0], q[1])) out.push(q[0], q[1]); else flush();   // 표시 범위 밖에서 끊음
            prev = [q[0], q[1], z];
          }
          flush();
        }
        for (const pt of f.pts) { const ly = f.layers[pt.layer]; if (!ly || !ly.on || !pt.z) continue; const q = tf(pt.x, pt.y); if (inS(q[0], q[1])) push(q[0], q[1], pt.z); }
      }
      if (P.length < 6) throw new Error('사업지구 주변에 높이 값이 있는 등고선이 없습니다. 도엽·레이어·좌표계를 확인하세요.');
      // 사업지구가 등고선 범위 안에 드는지
      let cb = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 2) { cb[0] = Math.min(cb[0], P[i]); cb[1] = Math.min(cb[1], P[i + 1]); cb[2] = Math.max(cb[2], P[i]); cb[3] = Math.max(cb[3], P[i + 1]); }
      const cover = e.getMinX() >= cb[0] && e.getMaxX() <= cb[2] && e.getMinY() >= cb[1] && e.getMaxY() <= cb[3];
      // 2) TIN (들로네 삼각망) -> 격자 DEM (칸 가운데 높이, 삼각형 평면 보간)
      msg.textContent = `삼각망 만드는 중... (점 ${(P.length / 2).toLocaleString()}개)`; await tick();
      const dl = new Delaunator(Float64Array.from(P)), T = dl.triangles;
      msg.textContent = 'DEM(격자 표고) 만드는 중...'; await tick();
      const dem = new Float32Array(nx * ny).fill(NaN), MAXE = 400;
      for (let t = 0; t < T.length; t += 3) {
        const a = T[t], b = T[t + 1], c = T[t + 2];
        const ax = P[2 * a], ay = P[2 * a + 1], bx = P[2 * b], by = P[2 * b + 1], cx = P[2 * c], cy = P[2 * c + 1];
        if (Math.max(Math.hypot(ax - bx, ay - by), Math.hypot(bx - cx, by - cy), Math.hypot(cx - ax, cy - ay)) > MAXE) continue;   // 자료 없는 곳을 가로지르는 긴 삼각형 제외
        const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-9) continue;
        const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - bb[0]) / cs - 0.5)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - bb[0]) / cs - 0.5));
        const j0 = Math.max(0, Math.ceil((bb[3] - Math.max(ay, by, cy)) / cs - 0.5)), j1 = Math.min(ny - 1, Math.floor((bb[3] - Math.min(ay, by, cy)) / cs - 0.5));
        for (let j = j0; j <= j1; j++) { const y = bb[3] - (j + 0.5) * cs;
          for (let i = i0; i <= i1; i++) { const x = bb[0] + (i + 0.5) * cs;
            const w1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, w2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, w3 = 1 - w1 - w2;
            if (w1 < -1e-9 || w2 < -1e-9 || w3 < -1e-9) continue;
            dem[j * nx + i] = w1 * Z[a] + w2 * Z[b] + w3 * Z[c]; } }
      }
      // 3) 경사 (Horn 방식, 도). 가장자리·빈 이웃은 가운데 값으로 채움 (QGIS·GDAL 의 compute edges 와 같음)
      msg.textContent = '경사 계산 중...'; await tick();
      const slope = new Float32Array(nx * ny).fill(NaN);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const z0 = dem[j * nx + i]; if (isNaN(z0)) continue;
        const g = (di, dj) => { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) return z0; const v = dem[jj * nx + ii]; return isNaN(v) ? z0 : v; };
        const A = g(-1, -1), B = g(0, -1), C = g(1, -1), D = g(-1, 0), F = g(1, 0), G = g(-1, 1), H = g(0, 1), I = g(1, 1);
        const dx = ((C + 2 * F + I) - (A + 2 * D + G)) / (8 * cs), dy = ((G + 2 * H + I) - (A + 2 * B + C)) / (8 * cs);
        slope[j * nx + i] = Math.atan(Math.hypot(dx, dy)) * 180 / Math.PI;
      }
      // 4) 구분별로 격자 칸을 경계로 잘라 면적 (칸이 걸친 만큼)
      msg.textContent = '사업지구 경계로 자르는 중...'; await tick();
      const gf = new jsts.geom.GeometryFactory(), cats = {}, anyCov = new Uint8Array(nx * ny);
      for (const [cat, g] of Object.entries(byCat)) {
        const pg = jsts.geom.prep && jsts.geom.prep.PreparedGeometryFactory ? jsts.geom.prep.PreparedGeometryFactory.prepare(g) : null;
        const ge = g.getEnvelopeInternal(), cov = new Float32Array(nx * ny);
        const i0 = Math.max(0, Math.floor((ge.getMinX() - bb[0]) / cs)), i1 = Math.min(nx - 1, Math.floor((ge.getMaxX() - bb[0]) / cs));
        const j0 = Math.max(0, Math.floor((bb[3] - ge.getMaxY()) / cs)), j1 = Math.min(ny - 1, Math.floor((bb[3] - ge.getMinY()) / cs));
        for (let j = j0; j <= j1; j++) { for (let i = i0; i <= i1; i++) {
          const x = bb[0] + i * cs, y = bb[3] - (j + 1) * cs, cell = gf.toGeometry(new jsts.geom.Envelope(x, x + cs, y, y + cs));
          if (qg) { const pt = gf.createPoint(new jsts.geom.Coordinate(x + cs / 2, y + cs / 2)); if (pg ? pg.contains(pt) : g.contains(pt)) { cov[j * nx + i] = cs * cs; anyCov[j * nx + i] = 1; } continue; }   // QGIS 마스크 자르기: 칸 가운데가 안에 든 칸만
          if (pg ? !pg.intersects(cell) : !g.intersects(cell)) continue;
          cov[j * nx + i] = (pg ? pg.containsProperly(cell) : g.contains(cell)) ? cs * cs : g.intersection(cell).getArea(); anyCov[j * nx + i] = 1; }
          if (j % 50 === 0) { msg.textContent = `${cat} 경계로 자르는 중... ${Math.round((j - j0) / Math.max(1, j1 - j0) * 100)}%`; await tick(); } }
        cats[cat] = { cov, area: g.getArea() };
      }
      // 표고 범위 (사업지구 안) -> 구간
      let lo = Infinity, hi = -Infinity; for (let k = 0; k < nx * ny; k++) if (anyCov[k] && !isNaN(dem[k])) { if (dem[k] < lo) lo = dem[k]; if (dem[k] > hi) hi = dem[k]; }
      if (!isFinite(lo)) throw new Error('사업지구 안에 만들어진 표고가 없습니다. 등고선이 사업지구를 덮는지 확인하세요.');
      // 분석 범위 3857 다각형 (지도에서 사업지구 밖 잘라내기용)
      const fmt = new ol.format.GeoJSON(), clip3857 = fmt.readGeometry(new jsts.io.GeoJSONWriter().write(all), { dataProjection: 'EPSG:5186', featureProjection: 'EPSG:3857' });
      state = { method: qg ? 'qgis' : 'exact', bb, nx, ny, cs, dem, slope, cats, lo, hi, cover, nPts: P.length / 2, zeroSkip, clip3857, ctLines, ver: Date.now() };
      App.terrainState = () => state;
      makeCt(); compute(); render(); paint();
      msg.textContent = `완료: 점 ${state.nPts.toLocaleString()}개로 삼각망 → ${cs}m 격자 ${nx}×${ny}` + (cover ? '' : ' · 주의: 등고선이 사업지구를 다 덮지 못함');
      if (!cover) msg.className = 'progress err';
      if (App.layout && App.layout.fit && App.embedView && App.embedView.terrain === 'print') App.layout.fit();
    } catch (e) { msg.className = 'progress err'; msg.textContent = '분석 실패: ' + e.message; console.error(e); }
    finally { btn.disabled = false; }
  }
  // 표 계산 (구간 설정이 바뀌면 다시)
  function compute() {
    if (!state) return;
    const s = state, ec = classesElev(s.lo, s.hi), sc = classesSlope(); s.ec = ec; s.sc = sc;
    s.res = Object.entries(s.cats).map(([cat, c]) => {
      const ea = ec.map(() => 0), sa = sc.map(() => 0); let A = 0, nod = 0, sz = 0, ss = 0, zmin = Infinity, zmax = -Infinity, smax = 0, smin = Infinity;
      for (let k = 0; k < s.nx * s.ny; k++) { const w = c.cov[k]; if (!w) continue;
        const z = s.dem[k], sl = s.slope[k]; if (isNaN(z)) { nod += w; continue; }
        A += w; sz += z * w; ss += sl * w; if (z < zmin) zmin = z; if (z > zmax) zmax = z; if (sl > smax) smax = sl; if (sl < smin) smin = sl;
        const ei = clsOf(ec, z), si = clsOf(sc, sl); if (ei >= 0) ea[ei] += w; if (si >= 0) sa[si] += w; }
      if (s.method === 'qgis' && A + nod > 0) { const f = c.area / (A + nod); for (let i = 0; i < ea.length; i++) ea[i] *= f; for (let i = 0; i < sa.length; i++) sa[i] *= f; A *= f; nod *= f; }   // 칸 개수 면적을 구역면적에 맞게 비례 배분
      return { cat, area: c.area, A, nod, zmin, zmax, zmean: A ? sz / A : NaN, smean: A ? ss / A : NaN, smax, smin, ea, sa };
    });
  }
  const f2 = v => (Number(v) || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f1 = v => (Number(v) || 0).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // 보고서 표 모양: 구분 | 합계 | 구간… | 최고 | 최저 | 평균, 행 = 면적(㎡)·구성비(%)
  const f1n = v => (Number(v) || 0).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function model() {
    if (!state || !state.res) return null;
    return state.res.map(r => {
      const blk = (name, cls, arr, mx, mn, av, u) => ({ name, cols: cls.map(c => c.label), area: arr.map(v => (v >= 0.05 ? f1n(v) : '-')), pct: arr.map(v => (v >= 0.05 ? f1n(v / r.area * 100) : '-')),
        total: f1n(r.area), mx: f1n(mx) + u, mn: f1n(mn) + u, av: f1n(av) + u });
      return { cat: r.cat, nod: r.nod, blocks: [blk('표고', state.ec, r.ea, r.zmax, r.zmin, r.zmean, 'm'), blk('경사', state.sc, r.sa, r.smax, r.smin, r.smean, '°')] };
    });
  }
  function render() {
    const box = $('#terResult'), m = model(); if (!m) { box.innerHTML = ''; $('#terResultSec').hidden = true; return; }
    $('#terResultSec').hidden = false;
    box.innerHTML = m.map(t => `<div class="ter-cat">${m.length > 1 ? '<div class="lc-rate">' + esc(t.cat) + '</div>' : ''}<table class="ter-rep">` + t.blocks.map(b =>
      `<tr class="h"><th colspan="2">구분</th><th>합계</th>${b.cols.map(c => '<th>' + esc(c) + '</th>').join('')}<th>최고</th><th>최저</th><th>평균</th></tr>
       <tr><th rowspan="2" class="v">${b.name}</th><th>면적(㎡)</th><td>${b.total}</td>${b.area.map(v => '<td>' + v + '</td>').join('')}<td rowspan="2">${b.mx}</td><td rowspan="2">${b.mn}</td><td rowspan="2">${b.av}</td></tr>
       <tr><th>구성비(%)</th><td>100.0</td>${b.pct.map(v => '<td>' + v + '</td>').join('')}</tr>`).join('') + '</table>' +
      (t.nod >= 0.05 ? `<div class="hint warn">등고선이 없는 곳 ${f1n(t.nod)}㎡는 구간 면적에서 빠졌습니다</div>` : '') + '</div>').join('') +
      '<div class="hint">주) GIS를 이용한 분석으로 면적의 오차가 있을 수 있음</div>' +
      `<ul class="bullets"><li>등고선·표고점 → 삼각망(TIN) 보간 → ${state.cs}m 격자 DEM → 경사(Horn 방식)</li>${state.method === 'qgis' ? '<li>QGIS 방식: 격자 원점을 지형 레이어 범위에 맞추고, 칸 가운데가 사업지구 안에 든 칸만 세어 구역면적에 맞게 비례 배분</li>' : '<li>면적은 격자 칸을 경계로 잘라 걸친 만큼 계산</li>'}${state.zeroSkip ? `<li>높이 값이 0인 꼭짓점 ${state.zeroSkip.toLocaleString()}개는 뺐습니다</li>` : ''}</ul>`;
  }
  function copyTable() {
    const m = model(); if (!m) return;
    const L = [];
    m.forEach(t => { if (m.length > 1) L.push(t.cat); t.blocks.forEach(b => {
      L.push(['구분', '', '합계'].concat(b.cols, ['최고', '최저', '평균']).join('\t'));
      L.push([b.name, '면적(㎡)', b.total].concat(b.area, [b.mx, b.mn, b.av]).join('\t'));
      L.push(['', '구성비(%)', '100.0'].concat(b.pct, ['', '', '']).join('\t')); }); L.push(''); });
    L.push('주) GIS를 이용한 분석으로 면적의 오차가 있을 수 있음');
    navigator.clipboard.writeText(L.join('\n')).then(() => App.toast('표를 복사했습니다. 엑셀에 붙여넣으세요.', 'ok'), () => App.toast('복사하지 못했습니다.', 'warn'));
  }
  // 표 그림(PNG, 흰 바탕): 보고서에 그대로 붙일 수 있게
  async function tablePng() {
    const m = model(); if (!m) return;
    try { await document.fonts.load('12px EcoFont'); } catch (e) { /* 대체 글꼴 */ }
    const S = 2, FONT = '"EcoFont","KoPub돋움체 Bold","Malgun Gothic",sans-serif', fs = 13, rh = 30, pad = 8;
    const cv = document.createElement('canvas'), x = cv.getContext('2d');
    const tw = t => { x.font = fs + 'px ' + FONT; return x.measureText(t).width; };
    // 열 너비: 블록마다 같은 위치의 칸 중 가장 넓은 값
    const blocks = []; m.forEach(t => t.blocks.forEach(b => blocks.push(Object.assign({ cat: m.length > 1 ? t.cat : '' }, b))));
    const ncol = Math.max(...blocks.map(b => b.cols.length)) + 6, W0 = [];
    blocks.forEach(b => { const rows = [['구분', '', '합계'].concat(b.cols, ['최고', '최저', '평균']), [b.name, '면적(㎡)', b.total].concat(b.area, [b.mx, b.mn, b.av]), ['', '구성비(%)', '100.0'].concat(b.pct)];
      rows.forEach(r => r.forEach((c, i) => { W0[i] = Math.max(W0[i] || 0, tw(String(c)) + pad * 2, i === 0 ? 34 : 56); })); });
    W0[0] = 34; const widths = []; for (let i = 0; i < ncol; i++) widths.push(W0[i] || 56);
    const totW = widths.reduce((a, b) => a + b, 0) + 2, totH = blocks.length * rh * 3 + blocks.filter(b => b.cat).length * rh + rh + 4;
    cv.width = totW * S; cv.height = totH * S; x.scale(S, S); x.fillStyle = '#fff'; x.fillRect(0, 0, totW, totH);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = fs + 'px ' + FONT; x.strokeStyle = '#000';
    let y = 1;
    const cell = (cx, cy, w, h, t, head) => { if (head) { x.fillStyle = '#f2f2f2'; x.fillRect(cx, cy, w, h); } x.lineWidth = 0.8; x.strokeRect(cx, cy, w, h); x.fillStyle = '#000'; x.fillText(String(t), cx + w / 2, cy + h / 2 + 1); };
    blocks.forEach(b => {
      if (b.cat) { x.textAlign = 'left'; x.fillText(b.cat, 2, y + rh / 2); x.textAlign = 'center'; y += rh; }
      const n = b.cols.length; let cx = 1; const X = [cx]; widths.forEach(w => { cx += w; X.push(cx); });
      // 구간 칸 수가 표마다 달라도 오른쪽 끝을 맞추도록 마지막 구간 칸을 넓힘
      const nmax = ncol - 6, xr = k => X[3 + nmax + k];   // 최고·최저·평균 시작
      const span = xr(0) - X[3], colX = i => X[3] + span * (i - 3) / n, cw = () => span / n;   // 구간 칸은 표마다 같은 너비로 나눔
      cell(X[0], y, X[2] - X[0], rh, '구분', true); cell(X[2], y, X[3] - X[2], rh, '합계', true);
      b.cols.forEach((c, i) => cell(colX(3 + i), y, cw(), rh, c, true));
      ['최고', '최저', '평균'].forEach((c, k) => cell(xr(k), y, xr(k + 1) - xr(k), rh, c, true)); y += rh;
      cell(X[0], y, X[1] - X[0], rh * 2, b.name, true); cell(X[1], y, X[2] - X[1], rh, '면적(㎡)', true); cell(X[1], y + rh, X[2] - X[1], rh, '구성비(%)', true);
      cell(X[2], y, X[3] - X[2], rh, b.total); cell(X[2], y + rh, X[3] - X[2], rh, '100.0');
      b.area.forEach((v, i) => cell(colX(3 + i), y, cw(), rh, v));
      b.pct.forEach((v, i) => cell(colX(3 + i), y + rh, cw(), rh, v));
      [b.mx, b.mn, b.av].forEach((v, k) => cell(xr(k), y, xr(k + 1) - xr(k), rh * 2, v)); y += rh * 2;
    });
    x.textAlign = 'left'; x.font = (fs - 1) + 'px ' + FONT; x.fillText('주) GIS를 이용한 분석으로 면적의 오차가 있을 수 있음', 2, y + rh / 2 + 2);
    cv.toBlob(bl => App.downloadBlob(bl, '표고경사분석_표.png'), 'image/png');
  }
  // 표고분석도·경사분석도를 지금 출력 설정(용지 크기·축척·요소)으로 각각 그려 좌우로 붙여 한 장으로
  async function exportPair() {
    if (!state) return App.toast('먼저 분석을 실행하세요.', 'warn');
    if (!App.layout || !App.layout.renderCanvas) return;
    const o = O(), prev = o.view, btn = $('#btnTerPair'), msg = $('#terPairMsg'); btn.disabled = true; msg.hidden = false; msg.className = 'progress';
    try {
      const out = [];
      for (const v of ['elev', 'slope']) { o.view = v; paint(); await new Promise(r => setTimeout(r, 400)); msg.textContent = (v === 'elev' ? '표고분석도' : '경사분석도') + ' 그리는 중...'; out.push(await App.layout.renderCanvas()); }
      const dpi = out[0].width / ((App.layout.getL().pw || 297) / 25.4), gap = Math.round(dpi / 25.4 * (Number(o.gap) || 4));
      const cv = document.createElement('canvas'); cv.width = out[0].width * 2 + gap; cv.height = out[0].height; const x = cv.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(out[0], 0, 0); x.drawImage(out[1], out[0].width + gap, 0);
      const bl = await new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('JPEG 생성 실패'))), 'image/jpeg', 0.95));
      App.downloadBlob(bl, '표고경사분석도.jpg'); msg.textContent = '저장했습니다 (' + cv.width + '×' + cv.height + 'px)';
    } catch (e) { msg.className = 'progress err'; msg.textContent = '저장 실패: ' + e.message; }
    finally { o.view = prev; paint(); document.querySelectorAll('[data-terview]').forEach(b => b.classList.toggle('on', b.dataset.terview === o.view)); btn.disabled = false; }
  }
  // ------------------------------------------------------------ 지도 (분석도 그림 + 등고선)
  let imgSrc = null, imgKey = '';
  function paint() {
    imgSrc = null; imgKey = '';
    App.liveSets.forEach(x => x.refresh && x.refresh()); App.emit && App.emit();
    if (App.layout && App.layout.redraw) App.layout.redraw();
  }
  function makeImg() {
    const s = state, o = O(), cls = o.view === 'slope' ? s.sc : s.ec, arr = o.view === 'slope' ? s.slope : s.dem;
    const cv = document.createElement('canvas'); cv.width = s.nx; cv.height = s.ny; const x = cv.getContext('2d'), im = x.createImageData(s.nx, s.ny);
    const rgb = cls.map(c => [parseInt(c.color.slice(1, 3), 16), parseInt(c.color.slice(3, 5), 16), parseInt(c.color.slice(5, 7), 16)]);
    for (let k = 0; k < s.nx * s.ny; k++) { const v = arr[k]; if (isNaN(v)) continue; const i = clsOf(cls, v); if (i < 0) continue; im.data.set(rgb[i], k * 4); im.data[k * 4 + 3] = 255; }
    x.putImageData(im, 0, 0);
    return new ol.source.ImageStatic({ url: cv.toDataURL(), imageExtent: s.bb, projection: 'EPSG:5186', interpolate: false });
  }
  const ctSrc = new ol.source.Vector();
  function makeCt() {
    ctSrc.clear(); if (!state) return;
    const s = state, b = s.bb, fmt = new ol.format.GeoJSON(), feats = [];
    s.ctLines.forEach(l => { const c = []; for (let i = 0; i < l.c.length; i += 2) c.push([l.c[i], l.c[i + 1]]); if (c.length < 2) return;
      if (!c.some(q => q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3])) return;
      const f = fmt.readFeature({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: {} }, { dataProjection: 'EPSG:5186', featureProjection: 'EPSG:3857' });
      f.setGeometry(f.getGeometry().simplify(0.4));   // 그리기용으로 점 줄이기 (약 0.3m)
      f.set('idx', IDX_RE.test(l.layer) || (l.z % 25 === 0)); feats.push(f); });
    // 표시 범위(분석 범위)로 자르기
    const ext = ol.proj.transformExtent(b, 'EPSG:5186', 'EPSG:3857');
    ctSrc.addFeatures(feats); ctSrc.__ext = ext;
  }
  const ctStyle = (getScale) => (f) => { const sc = getScale ? getScale() : 1, idx = f.get('idx');
    return new ol.style.Style({ stroke: new ol.style.Stroke({ color: idx ? 'rgba(90,70,50,0.9)' : 'rgba(120,100,80,0.65)', width: (idx ? 0.9 : 0.45) * sc }) }); };
  // 레이어 세트에 지형 레이어 붙이기 (app.js createLayerSet 에서 부름)
  // app.js 가 먼저 만든 레이어(set.terrain: Image, set.terrainCt: Vector)에 그림·잘라내기를 붙임. 이 파일보다 먼저 만들어진 지도는 대기 목록에서 처리
  App.terrainHook = function (set, getScale) {
    if (set.__ter) return; set.__ter = true;
    set.terrainCt.setSource(ctSrc); set.terrainCt.setStyle(ctStyle(getScale));
    const clipOn = e => { if (!state || !O().clip || !state.clip3857) return; const ctx = e.context, t = e.frameState.coordinateToPixelTransform; ctx.save(); ctx.beginPath();
      const polys = state.clip3857.getType() === 'Polygon' ? [state.clip3857.getCoordinates()] : state.clip3857.getCoordinates();
      polys.forEach(rings => rings.forEach(r => r.forEach((c, i) => { const px = ol.render.getRenderPixel(e, [t[0] * c[0] + t[2] * c[1] + t[4], t[1] * c[0] + t[3] * c[1] + t[5]]); if (i) ctx.lineTo(px[0], px[1]); else ctx.moveTo(px[0], px[1]); })));
      ctx.clip('evenodd'); };
    set.terrain.on('prerender', clipOn); set.terrain.on('postrender', e => { if (state && O().clip) e.context.restore(); });
  };
  App.terrainRefresh = function (set) {
    if (!set.terrain || !set.__ter) return;
    const on = App.theme === 'terrain' && !!state, o = O();
    if (on) { const key = state.ver + '|' + o.view + '|' + (state.ec || []).map(c => c.lo).join(',') + '|' + o.sBreaks; if (key !== imgKey || !imgSrc) { imgSrc = makeImg(); imgKey = key; } if (set.terrain.getSource() !== imgSrc) set.terrain.setSource(imgSrc); }
    set.terrain.setVisible(on); set.terrain.setOpacity(Number(o.op) || 0.85);
    set.terrainCt.setVisible(App.theme === 'terrain' && !!state && !!o.ct); if (state) set.terrainCt.setExtent(ctSrc.__ext);
  };
  App.terrainLegend = function () {
    if (!state || !state.ec) return [];
    const o = O(), cls = o.view === 'slope' ? state.sc : state.ec;
    // 사업지구 안에 실제로 있는 구간만
    const used = cls.map((c, i) => state.res.some(r => (o.view === 'slope' ? r.sa : r.ea)[i] > 0));
    return cls.filter((c, i) => used[i]).map(c => ({ t: (o.view === 'slope' ? '경사 ' : '표고 ') + c.label, ecolor: c.color }));
  };

  // ------------------------------------------------------------ 화면
  function build() {
    const o = O(), inp = $('#terFile'); if (!inp) return;
    $('#btnTerPick').addEventListener('click', () => inp.click());
    inp.addEventListener('change', () => { addFiles([...inp.files]); inp.value = ''; });
    const drop = $('#terDrop');
    ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => addFiles([...e.dataTransfer.files]));
    $('#terFiles').addEventListener('change', e => {
      const t = e.target, f = files.find(x => String(x.id) === (t.dataset.tercrs || t.dataset.terly)); if (!f) return;
      if (t.dataset.tercrs) { f.crs = t.value; renderFiles(); } else if (t.dataset.terly) f.layers[t.dataset.name].on = t.checked;
    });
    $('#terFiles').addEventListener('click', e => { const b = e.target.closest('[data-terdel]'); if (!b) return; files = files.filter(x => String(x.id) !== b.dataset.terdel); renderFiles(); });
    $('#terCell').value = String(o.cell); $('#terMargin').value = o.margin; $('#terEInt').value = o.eInt; $('#terSBr').value = o.sBreaks;
    $('#terCell').addEventListener('change', e => { o.cell = Number(e.target.value) || 5; App.saveOpts(); });
    const mt = $('#terMethod'); if (mt) { mt.value = o.method; mt.addEventListener('change', e => { o.method = e.target.value; if (o.method === 'qgis' && o.cell !== 10) { o.cell = 10; $('#terCell').value = '10'; App.toast('QGIS 방식은 블로그 설정대로 격자 10m로 맞췄습니다. 필요하면 바꾸세요.'); } App.saveOpts(); }); }
    $('#terMargin').addEventListener('change', e => { o.margin = Math.max(0, Number(e.target.value) || 0); App.saveOpts(); });
    const recls = () => { App.saveOpts(); if (state) { compute(); render(); paint(); } };
    $('#terEInt').addEventListener('change', e => { o.eInt = e.target.value === '' ? '' : Math.max(0, Number(e.target.value) || 0) || ''; recls(); });
    $('#terSBr').addEventListener('change', e => { o.sBreaks = e.target.value; recls(); });
    $('#btnTerRun').addEventListener('click', run);
    $('#btnTerCopy').addEventListener('click', copyTable);
    $('#btnTerPng').addEventListener('click', tablePng);
    $('#btnTerPair').addEventListener('click', exportPair);
    const vb = () => document.querySelectorAll('[data-terview]').forEach(b => b.classList.toggle('on', b.dataset.terview === o.view));
    document.querySelectorAll('[data-terview]').forEach(b => b.addEventListener('click', () => { o.view = b.dataset.terview; vb(); App.saveOpts(); paint(); }));
    vb();
    $('#terClip').checked = !!o.clip; $('#terCt').checked = !!o.ct; $('#terOp').value = Math.round((Number(o.op) || 0.85) * 100);
    $('#terClip').addEventListener('change', e => { o.clip = e.target.checked; App.saveOpts(); paint(); });
    $('#terCt').addEventListener('change', e => { o.ct = e.target.checked; App.saveOpts(); paint(); });
    $('#terOp').addEventListener('input', e => { o.op = Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100; App.saveOpts(); paint(); });
    $('#terResultSec').hidden = true;
    window.addEventListener('ecozm-sites', () => renderFiles());
  }
  App.terrainState = () => state;
  (App._terPending || []).forEach(([s, g]) => App.terrainHook(s, g)); App._terPending = [];
  const origInit = App.init;
  App.init = async function () { let r; try { r = await origInit.apply(this, arguments); } catch (e) { console.error(e); } try { build(); } catch (e) { console.error(e); } return r; };
})();
