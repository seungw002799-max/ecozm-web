/* 생태자연도 도구 - 브라우저 백엔드
 * 로컬 Python 서버(server.py)가 하던 /api/* 를 브라우저 안에서 처리한다 (fetch 가로채기).
 * 도면 파일은 서버로 올라가지 않고 이 PC 브라우저 안에서만 처리된다.
 * 필요: proj4, jsts, ExcelJS(엑셀 저장 시 지연 로드), CAD(cad.js) */
(function () {
  'use strict';
  const EXCELJS = ['vendor/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'];

  // ---------------------------------------------------------------- 좌표계 후보 (server.py 와 동일)
  const TW = '+towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43';
  const CRS = [
    ['EPSG:5186', 'EPSG:5186 GRS80 중부원점 (가산 60만)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 1],
    ['EPSG:5187', 'EPSG:5187 GRS80 동부원점 (가산 60만)', '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 2],
    ['EPSG:5185', 'EPSG:5185 GRS80 서부원점 (가산 60만)', '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 2],
    ['EPSG:5188', 'EPSG:5188 GRS80 동해원점 (가산 60만)', '+proj=tmerc +lat_0=38 +lon_0=131 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 3],
    ['EPSG:5174', 'EPSG:5174 Bessel 중부원점 (구좌표, 가산 50만)', '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs', 4],
    ['EPSG:5176', 'EPSG:5176 Bessel 동부원점 (구좌표, 가산 50만)', '+proj=tmerc +lat_0=38 +lon_0=129.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs', 5],
    ['EPSG:5173', 'EPSG:5173 Bessel 서부원점 (구좌표, 가산 50만)', '+proj=tmerc +lat_0=38 +lon_0=125.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs', 5],
    ['EPSG:5175', 'EPSG:5175 Bessel 제주 (구좌표, 가산 55만)', '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=550000 +ellps=bessel ' + TW + ' +units=m +no_defs', 6],
    ['EPSG:5181', 'EPSG:5181 GRS80 중부원점 (가산 50만)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 6],
    ['EPSG:2097', 'EPSG:2097 Bessel 중부원점 (경도 보정 없음)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel ' + TW + ' +units=m +no_defs', 7],
    ['EPSG:5179', 'EPSG:5179 UTM-K (GRS80)', '+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 3],
    ['EPSG:32652', 'EPSG:32652 WGS84 UTM 52N', '+proj=utm +zone=52 +datum=WGS84 +units=m +no_defs', 8],
    ['EPSG:4326', 'EPSG:4326 경위도 (WGS84)', '+proj=longlat +datum=WGS84 +no_defs', 8],
  ];
  const CRS_BY = Object.fromEntries(CRS.map(c => [c[0], c]));
  const TARGET = CRS_BY['EPSG:5186'][2], WGS = '+proj=longlat +datum=WGS84 +no_defs';
  // 주의: proj4js 는 한쪽에 측지계 정보가 없으면 측지계 변환을 생략하므로 GRS80 정의에 +towgs84=0 을 넣어 둠
  const tcache = {};
  const tr = (a, b) => (tcache[a + '|' + b] = tcache[a + '|' + b] || proj4(a, b));
  const inKorea = (lon, lat) => lon >= 124 && lon <= 132.2 && lat >= 32.8 && lat <= 38.9;

  // ---------------------------------------------------------------- JSTS 도우미
  let J = null;
  function jst() {
    if (J) return J;
    const g = jsts;
    J = {
      fac: new g.geom.GeometryFactory(),
      reader: new g.io.GeoJSONReader(), writer: new g.io.GeoJSONWriter(),
    };
    J.fix = (geom) => {
      try { if (g.geom.util.GeometryFixer) return g.geom.util.GeometryFixer.fix(geom); } catch (e) { /* 아래로 */ }
      return geom.isValid() ? geom : geom.buffer(0);
    };
    J.union = (arr) => {
      if (!arr.length) return J.fac.createPolygon();
      try { return g.operation.union.UnaryUnionOp.union(J.fac.createGeometryCollection(arr)); }
      catch (e) { return arr.reduce((a, b) => a.union(b)); }
    };
    J.read = gj => J.reader.read(gj);
    J.write = geom => J.writer.write(geom);
    return J;
  }
  function polys(geom) {         // Polygon 들로 분해
    const out = [];
    const walk = gm => {
      if (!gm || gm.isEmpty()) return;
      const t = gm.getGeometryType();
      if (t === 'Polygon') { if (gm.getArea() > 0) out.push(gm); }
      else if (t === 'MultiPolygon' || t === 'GeometryCollection') for (let i = 0; i < gm.getNumGeometries(); i++) walk(gm.getGeometryN(i));
    };
    walk(geom);
    return out;
  }
  const polyOnly = gm => { const J0 = jst(), p = polys(gm); return p.length === 1 ? p[0] : J0.fac.createMultiPolygon(p); };
  function mapCoords(gj, fn) {   // GeoJSON 좌표 변환
    const m = c => (typeof c[0] === 'number') ? fn(c) : c.map(m);
    return Object.assign({}, gj, { coordinates: m(gj.coordinates) });
  }
  const toGJ = it => ({ type: it.type, coordinates: it.coords });

  // ---------------------------------------------------------------- 업로드 / 사이트
  const UP = {};
  async function upload(name, file) {
    const r = await CAD.read(file);
    if (!r.items.length) throw new Error('도면에서 도형을 찾지 못했습니다.');
    const fid = Math.random().toString(16).slice(2, 14);
    UP[fid] = { name, items: r.items, converter: r.converter };
    const layers = {};
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    const ext = p => { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; };
    r.items.forEach(it => {
      const L = layers[it.layer] = layers[it.layer] || { name: it.layer, count: 0, types: {}, closed: 0 };
      L.count++; L.types[it.type] = (L.types[it.type] || 0) + 1;
      if (it.type === 'Polygon') { L.closed++; it.coords[0].forEach(ext); }
      else if (it.type === 'LineString') {
        const c = it.coords; c.forEach(ext);
        if (c.length >= 4 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1]) L.closed++;
      } else ext(it.coords);
    });
    return { fileId: fid, name, converter: r.converter,
      layers: Object.values(layers).sort((a, z) => (z.closed - a.closed) || a.name.localeCompare(z.name)), bounds: b };
  }

  // 선택 레이어 -> 폴리곤 (닫힌 선, 면, 흩어진 선 polygonize) 후 합치기. 좌표는 원본 * scale
  // 외곽선 모드: 선택한 모든 선·면을 gap 만큼 부풀려 합치고, 구멍을 메운 뒤 다시 gap 만큼 줄여 가장 바깥 윤곽만 남김
  const OUTC = new Map();
  function outlineGeom(sel, gap, key) {
    if (key && OUTC.has(key)) return OUTC.get(key);
    const r = outlineGeom0(sel, gap); if (key) { OUTC.clear(); OUTC.set(key, r); } return r;
  }
  function outlineGeom0(sel, gap) {
    const J0 = jst(), gs = [];
    sel.forEach(it => {
      if (it.type === 'Point') return;
      try { gs.push(J0.read(toGJ(it))); } catch (e) { /* 무시 */ }
    });
    if (!gs.length) throw new Error('선택한 레이어에 선이나 면이 없습니다.');
    const bp = new jsts.operation.buffer.BufferParameters(); bp.setQuadrantSegments(4);
    // 빠르게: 선마다 단순화(틈 메우기 값의 1/4) -> 따로 부풀림 -> 단계적으로 합침. 한 번에 부풀리면 선이 수천 개일 때 몇 분 걸림
    const DP = jsts.simplify.DouglasPeuckerSimplifier, bp2 = new jsts.operation.buffer.BufferParameters(); bp2.setQuadrantSegments(2);
    const bufs = [];
    for (const g of gs) { let s = g; try { s = DP.simplify(g, gap / 4); } catch (e) { /* 그대로 */ } if (s.isEmpty()) s = g; try { bufs.push(jsts.operation.buffer.BufferOp.bufferOp(s, gap, bp2)); } catch (e) { /* 무시 */ } }
    const grown = J0.union(bufs);
    const shells = polys(grown).map(p => J0.fac.createPolygon(p.getExteriorRing().getCoordinates()));
    const out = jsts.operation.buffer.BufferOp.bufferOp(J0.union(shells), -gap, bp);
    const parts = polys(out);
    if (!parts.length) throw new Error('외곽선을 만들지 못했습니다. 틈 메우기 값을 늘려 보세요.');
    const maxA = Math.max(...parts.map(p => p.getArea()));
    const keep = parts.filter(p => p.getArea() >= maxA * 0.01);       // 가장 큰 조각의 1% 미만 잔조각은 제외
    return { geom: J0.union(keep.map(p => J0.fac.createPolygon(p.getExteriorRing().getCoordinates()))), parts: keep.length, dropped: parts.length - keep.length };
  }

  // ---------------------------------------------------------------- 끊긴 선 자동 연결 (2026-12-18)
  // 열린 선들을 (1) 거의 붙은 끝점 모으기 (2) 부풀려 닫은 외곽을 따라 큰 틈 잇기 (3) 짧은 틈부터 끝점-끝점 / 연장 / 선에 붙임 순으로 잇기
  // 한 뒤 면으로 만든다. 그래도 못 닫힌 구간은 그 주변만 틈 메우기(부풀렸다 줄이기)로 채운다.
  // u = 1m 에 해당하는 도면 단위 (m 도면 1, mm 도면 1000)
  function joinOpenLines(openCoords, u, opt) {
    const fac = new jsts.geom.GeometryFactory(), C = (x, y) => new jsts.geom.Coordinate(x, y);
    const mkLine = cs => fac.createLineString(cs.map(p => C(p[0], p[1])));
    const U = a => jsts.operation.union.UnaryUnionOp.union(fac.createGeometryCollection(a));
    const maxGap = (Number(opt.joinMax) || 100) * u, snap = 0.05 * u, G = (Number(opt.joinGuide) || 20) * u, thr = 5 * u;
    const steps = [0.01, 0.1, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].map(v => v * u).filter(v => v < maxGap).concat([maxGap]);
    let cur = openCoords.filter(c => c.length >= 2).map(c => c.slice());
    let snapped = 0;
    { // (1) snap 안의 끝점은 한 점으로
      const cell = new Map();
      cur.forEach(c => [0, c.length - 1].forEach(k => {
        const p = c[k], gx = Math.floor(p[0] / snap), gy = Math.floor(p[1] / snap); let hit = null;
        for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) { const L = cell.get((gx + dx) + ',' + (gy + dy)); if (L) hit = L.find(q => Math.hypot(q[0] - p[0], q[1] - p[1]) <= snap) || null; }
        if (hit) { if (hit !== p) { c[k] = hit; snapped++; } } else { const kk = gx + ',' + gy; if (!cell.has(kk)) cell.set(kk, []); cell.get(kk).push(p); }
      }));
      cur = cur.map(c => c.filter((p, k) => k === 0 || p[0] !== c[k - 1][0] || p[1] !== c[k - 1][1])).filter(c => c.length >= 2);
    }
    const joins = [];
    const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); const q = [a[0] + t * dx, a[1] + t * dy]; return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q }; };
    const ray = (p, v, a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], den = v[0] * ey - v[1] * ex; if (Math.abs(den) < 1e-12) return null; const wx = a[0] - p[0], wy = a[1] - p[1]; const t = (wx * ey - wy * ex) / den, s = (wx * v[1] - wy * v[0]) / den; return (t > 0 && s >= 0 && s <= 1) ? { d: t, q: [p[0] + t * v[0], p[1] + t * v[1]] } : null; };
    const elen = e => { let s = 0; for (let k = 1; k < e.length; k++) s += Math.hypot(e[k][0] - e[k - 1][0], e[k][1] - e[k - 1][1]); return s; };
    let edges = [], dangles = [], grid = null, CS = 1;
    const analyse = () => {
      const noded = U(cur.map(mkLine));
      edges = [];
      for (let i = 0; i < noded.getNumGeometries(); i++) { const cs = noded.getGeometryN(i).getCoordinates().map(c => [c.x, c.y]); if (cs.length >= 2) edges.push(cs); }
      const key = p => p[0] + ',' + p[1], deg = new Map();
      edges.forEach(e => [e[0], e[e.length - 1]].forEach(p => deg.set(key(p), (deg.get(key(p)) || 0) + 1)));
      dangles = [];
      edges.forEach((e, ei) => [[e[0], e[1]], [e[e.length - 1], e[e.length - 2]]].forEach(([p, q]) => {
        if (deg.get(key(p)) !== 1) return;
        const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; dangles.push({ p, u: [(p[0] - q[0]) / L, (p[1] - q[1]) / L], ei, used: false });
      }));
      // 선분 격자 (가까운 선분만 찾기)
      CS = Math.max(maxGap / 4, 1e-6); grid = new Map();
      edges.forEach((e, ei) => { for (let k = 1; k < e.length; k++) { const a = e[k - 1], b = e[k]; const x0 = Math.floor(Math.min(a[0], b[0]) / CS), x1 = Math.floor(Math.max(a[0], b[0]) / CS), y0 = Math.floor(Math.min(a[1], b[1]) / CS), y1 = Math.floor(Math.max(a[1], b[1]) / CS);
        for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) { const kk = gx + ',' + gy; if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(ei * 1e6 + k); } } });
    };
    const nearSegs = (p, r) => { const out = new Set(), n = Math.ceil(r / CS), gx = Math.floor(p[0] / CS), gy = Math.floor(p[1] / CS); for (let dx = -n; dx <= n; dx++) for (let dy = -n; dy <= n; dy++) { const L = grid.get((gx + dx) + ',' + (gy + dy)); if (L) L.forEach(v => out.add(v)); } return out; };
    // 자기 선을 거꾸로 따라가는 연결은 뺌
    const okDir = (A, q, any) => { const vx = q[0] - A.p[0], vy = q[1] - A.p[1], L = Math.hypot(vx, vy); if (!L) return false; if (!any && (vx * A.u[0] + vy * A.u[1]) / L < -0.3) return false; const e = edges[A.ei]; for (let k = 1; k < e.length; k++) if (segD(q, e[k - 1], e[k]).d < Math.max(1e-6, L * 1e-3)) return false; return true; };

    // (2) 큰 틈: 부풀려 닫은 외곽 테두리가 선에서 떨어져 지나가는 구간의 양 끝 끝점끼리 잇기
    let guide = null;
    try {
      const bp = new jsts.operation.buffer.BufferParameters(); bp.setQuadrantSegments(2);
      const grown = U(cur.map(c => jsts.operation.buffer.BufferOp.bufferOp(jsts.simplify.DouglasPeuckerSimplifier.simplify(mkLine(c), G / 4), G, bp)));
      const sh = []; for (let i = 0; i < grown.getNumGeometries(); i++) sh.push(fac.createPolygon(grown.getGeometryN(i).getExteriorRing().getCoordinates()));
      guide = jsts.operation.buffer.BufferOp.bufferOp(U(sh), -G, bp);
    } catch (e) { guide = null; }
    if (guide && !guide.isEmpty()) {
      analyse();
      const lineG = fac.createMultiLineString(edges.map(mkLine)), used = new Set();
      for (let gi = 0; gi < guide.getNumGeometries(); gi++) {
        const gp = guide.getGeometryN(gi); if (!gp.getExteriorRing) continue;
        const ring = gp.getExteriorRing().getCoordinates().map(c => [c.x, c.y]), pts = [];
        for (let k = 1; k < ring.length; k++) { const a = ring[k - 1], b = ring[k], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (thr / 2))); for (let t = 0; t < n; t++) pts.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]); }
        const far = pts.map(p => lineG.distance(fac.createPoint(C(p[0], p[1]))) > thr), N = pts.length;
        if (far.indexOf(false) < 0) continue;
        for (let k = 0; k < N; k++) {
          if (!far[k] || far[(k - 1 + N) % N]) continue;
          let e = k; while (far[(e + 1) % N] && e - k < N) e++;
          const pa = pts[(k - 1 + N) % N], pb = pts[(e + 1) % N];
          const pick = (p, not) => { let best = null, bd = Infinity; dangles.forEach((D, di) => { if (used.has(di) || di === not) return; const d = Math.hypot(D.p[0] - p[0], D.p[1] - p[1]); if (d < bd) { bd = d; best = di; } }); return bd <= thr * 3 ? best : null; };
          const da = pick(pa, -1), db = da === null ? null : pick(pb, da);
          if (da === null || db === null) continue;
          const A = dangles[da], B = dangles[db], L = Math.hypot(A.p[0] - B.p[0], A.p[1] - B.p[1]);
          if (L > maxGap) continue;
          used.add(da); used.add(db); cur.push([A.p, B.p]); joins.push({ a: A.p, b: B.p, len: L, kind: '외곽 따라 잇기' });
        }
      }
    }
    // (3) 짧은 틈부터 차례로
    for (const lim of steps) {
      for (let pass = 0; pass < 3; pass++) {
        analyse();
        if (!dangles.length) break;
        const cand = [];
        dangles.forEach((A, ai) => {
          dangles.forEach((B, bi) => { if (bi <= ai) return; const d = Math.hypot(A.p[0] - B.p[0], A.p[1] - B.p[1]); if (d > 0 && d <= lim && okDir(A, B.p, true) && okDir(B, A.p, true) && !(A.ei === B.ei && edges[A.ei].length <= 3 && d * 3 > elen(edges[A.ei]))) cand.push({ d, a: ai, b: bi, q: B.p, kind: '끝점끼리' }); });
          nearSegs(A.p, lim).forEach(v => {
            const ei = Math.floor(v / 1e6), k = v % 1e6, e = edges[ei];
            if (ei === A.ei && (k <= 1 || k >= e.length - 1)) return;
            const r = ray(A.p, A.u, e[k - 1], e[k]); if (r && r.d > 1e-6 && r.d <= lim && okDir(A, r.q)) cand.push({ d: r.d, a: ai, b: -1, q: r.q, kind: '늘여 잇기', ei, k });
            const s = segD(A.p, e[k - 1], e[k]); if (s.d > 1e-6 && s.d <= lim && okDir(A, s.q)) cand.push({ d: s.d * 1.5, a: ai, b: -1, q: s.q, kind: '선에 붙이기', real: s.d, ei, k });
          });
        });
        // 다른 끝점이 가까이(붙일 거리의 3배 안) 있으면 선에 붙이지 않고 끝점끼리 잇기를 기다림 (도로 끝 마감 등)
        const mate = dangles.map((A, ai) => { let m = Infinity; dangles.forEach((B, bi) => { if (bi === ai) return; const d = Math.hypot(A.p[0] - B.p[0], A.p[1] - B.p[1]); if (d > 0 && d < m && okDir(A, B.p, true)) m = d; }); return m; });
        for (let i = cand.length - 1; i >= 0; i--) { const c = cand[i]; if (c.b < 0 && mate[c.a] <= Math.min(maxGap, (c.real || c.d) * 3)) cand.splice(i, 1); }
        if (!cand.length) continue;
        cand.sort((x, y) => x.d - y.d);
        let n = 0; const ins = new Map(), adds = [];
        cand.forEach(c => { const A = dangles[c.a]; if (A.used) return; if (c.b >= 0 && dangles[c.b].used) return; if (c.b < 0 && (ins.get(c.ei) || []).some(x => x.k === c.k)) return; A.used = true; if (c.b >= 0) dangles[c.b].used = true; else { if (!ins.has(c.ei)) ins.set(c.ei, []); ins.get(c.ei).push({ k: c.k, q: c.q }); } adds.push([A.p, c.q]); joins.push({ a: A.p, b: c.q, len: c.real || c.d, kind: c.kind }); n++; });
        // 선에 붙인 점은 그 선에 꼭짓점으로 넣어서 정확히 만나게 함
        cur = edges.map((e, ei) => { const L = ins.get(ei); if (!L) return e; const o = e.slice(); L.sort((x, y) => y.k - x.k).forEach(x => o.splice(x.k, 0, x.q)); return o; }).concat(adds);
        if (!n) break;
      }
    }
    // 면 만들기
    const noded = U(cur.map(mkLine));
    const pz = new jsts.operation.polygonize.Polygonizer(); pz.add(noded);
    const faces = pz.getPolygons().toArray(), cut = pz.getCutEdges().toArray();
    let F = faces.length ? U(faces) : null, fill = null;
    // (4) 그래도 못 닫힌 선(양쪽이 같은 바깥인 선) 주변만 틈 메우기로 채움
    if (cut.length) {
      try {
        const bp = new jsts.operation.buffer.BufferParameters(); bp.setQuadrantSegments(8);
        const cutG = U(cut), near = jsts.operation.buffer.BufferOp.bufferOp(cutG, G * 3, bp);
        const base = [noded.intersection(near)]; if (F) base.push(F.intersection(near));
        const grown = jsts.operation.buffer.BufferOp.bufferOp(U(base), G, bp);
        const sh = []; for (let i = 0; i < grown.getNumGeometries(); i++) { const g = grown.getGeometryN(i); if (g.getExteriorRing) sh.push(fac.createPolygon(g.getExteriorRing().getCoordinates())); }
        const closed = jsts.operation.buffer.BufferOp.bufferOp(U(sh), -G, bp);
        fill = (F ? closed.difference(F) : closed).intersection(jsts.operation.buffer.BufferOp.bufferOp(cutG, G, bp));
        if (fill.isEmpty() || fill.getArea() <= 0) fill = null; else F = F ? U([F, fill]) : fill;
      } catch (e) { fill = null; }
    }
    return { faces: F, fill, joins, snapped, cutLen: cut.reduce((s, g) => s + g.getLength(), 0) };
  }

  const JOINC = new Map();
  function siteGeom(fid, layers, scale, opt) {
    const up = UP[fid];
    if (!up) throw new Error('업로드 정보가 없습니다. 파일을 다시 올려 주세요.');
    const J0 = jst();
    let sel = up.items.filter(it => !layers || !layers.length || layers.includes(it.layer));
    if (!sel.length) throw new Error('선택한 레이어에 도형이 없습니다.');
    // 본 도형 무리에서 멀리 떨어진 것(원점 근처 표·도곽, 반대편 사본 등)은 뺌: 도형 가운데의 중앙값에서 50km(도면 단위) 넘게 떨어진 것
    if (sel.length >= 20) {
      const cen = it => { const cs = it.type === 'Polygon' ? it.coords[0] : (it.type === 'Point' ? [it.coords] : it.coords); let x = 0, y = 0; cs.forEach(p => { x += p[0]; y += p[1]; }); return [x / cs.length, y / cs.length]; };
      const C = sel.map(cen), med = a => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };
      const mx = med(C.map(c => c[0])), my = med(C.map(c => c[1]));
      const R = (Math.abs(mx) > 2e6 || Math.abs(my) > 5e6) ? 5e7 : 5e4;   // mm 단위 도면이면 50km = 5천만
      const keep = sel.filter((it, i) => Math.hypot(C[i][0] - mx, C[i][1] - my) <= R);
      if (keep.length >= sel.length * 0.5 && keep.length < sel.length) { up.strayDropped = sel.length - keep.length; sel = keep; } else up.strayDropped = 0;
    }
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    sel.forEach(it => { const cs = it.type === 'Polygon' ? it.coords[0] : (it.type === 'Point' ? [it.coords] : it.coords); cs.forEach(p => { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); });
    const tol = Math.max(Math.max(b[2] - b[0], b[3] - b[1]) * 1e-7, 1e-6);
    if (opt && opt.outline) {
      const gapOrig = Math.max(0.01, Number(opt.gap) || 5) / (scale || 1);   // m -> 도면 단위
      const o = outlineGeom(sel, gapOrig, fid + '|' + (layers || []).join('\u0001') + '|' + gapOrig);
      let gj0 = J0.write(o.geom);
      if (scale !== 1) gj0 = mapCoords(gj0, p => [p[0] * scale, p[1] * scale]);
      return { gj: gj0, nOpen: 0, outline: { parts: o.parts, dropped: o.dropped } };
    }
    const parts = [], open = [];
    sel.forEach(it => {
      if (it.type === 'Polygon') { try { parts.push(...polys(J0.fix(J0.read(toGJ(it))))); } catch (e) { /* 무시 */ } }
      else if (it.type === 'LineString') {
        const c = it.coords.slice();
        if (c.length >= 4 && Math.hypot(c[0][0] - c[c.length - 1][0], c[0][1] - c[c.length - 1][1]) <= tol) {
          c[c.length - 1] = c[0];
          try { parts.push(...polys(J0.fix(J0.read({ type: 'Polygon', coordinates: [c] })))); } catch (e) { /* 무시 */ }
        } else if (c.length >= 2) open.push(J0.read({ type: 'LineString', coordinates: c }));
      }
    });
    let nOpen = 0, join = null;
    const segN = open.reduce((s, l) => s + l.getNumPoints() - 1, 0), bigJoin = open.length > 2000 || segN > 40000;   // 너무 큰 도면은 자동 연결 생략 (느림)
    if (open.length && !(opt && opt.join === false) && !bigJoin) {
      // 끊긴 선 자동 연결 (끝점 모으기 -> 큰 틈 -> 짧은 틈 -> 그래도 남으면 그 주변만 틈 메우기)
      const jk = fid + '|' + (layers || []).join('\u0001') + '|' + (scale || 1) + '|' + ((opt && opt.joinMax) || '');   // 같은 조건이면 다시 계산하지 않음 (좌표계 판정·도형 만들기에서 두 번 부름)
      let jr = JOINC.get(jk); if (!jr) { jr = joinOpenLines(open.map(l => l.getCoordinates().map(c => [c.x, c.y])), 1 / (scale || 1), opt || {}); JOINC.clear(); JOINC.set(jk, jr); }
      if (jr.faces) { const sq = (scale || 1) * (scale || 1), fs2 = polys(jr.faces).filter(p => p.getArea() * sq > 0.5); nOpen = fs2.length; fs2.forEach(f => parts.push(f)); }
      const sc = scale || 1, s2 = p => [p[0] * sc, p[1] * sc];
      join = { n: jr.joins.length, snapped: jr.snapped,
        lines: { type: 'MultiLineString', coordinates: jr.joins.map(x => [s2(x.a), s2(x.b)]) },
        lens: jr.joins.map(x => x.len * sc), kinds: jr.joins.map(x => x.kind),
        fill: jr.fill ? mapCoords(J0.write(polyOnly(jr.fill)), s2) : null, fillArea: jr.fill ? jr.fill.getArea() * sc * sc : 0 };
    } else if (open.length) {
      if (bigJoin && !(opt && opt.join === false)) join = { skipped: true, lines: null, fill: null, n: 0, lens: [], kinds: [], fillArea: 0 };
      const noded = J0.union(open);                       // 교차점에서 선 분할
      const pz = new jsts.operation.polygonize.Polygonizer();
      pz.add(noded);
      const faces = pz.getPolygons().toArray();
      nOpen = faces.length;
      faces.forEach(f => parts.push(f));
    }
    if (!parts.length) throw new Error('선택한 레이어에서 닫힌 영역(폴리곤)을 만들 수 없습니다. 경계선 레이어를 선택했는지 확인해 주세요.');
    let g = J0.union(parts);
    let gj = J0.write(g);
    if (scale !== 1) gj = mapCoords(gj, p => [p[0] * scale, p[1] * scale]);
    return { gj, nOpen, join };
  }

  function crsCandidates(fid, layers, opt) {
    const J0 = jst();
    const { gj } = siteGeom(fid, layers, 1, opt);
    const pt = J0.read(gj).getInteriorPoint().getCoordinate();
    const x = pt.x, y = pt.y, out = [];
    const scales = [1]; if (Math.abs(x) > 2e6 || Math.abs(y) > 5e6) scales.push(0.001);   // mm 단위 도면
    scales.forEach(s => CRS.forEach(([key, label, def, prio]) => {
      try {
        const [lon, lat] = tr(def, WGS).forward([x * s, y * s]);
        if (!isFinite(lon) || !isFinite(lat) || !inKorea(lon, lat)) return;
        const g5 = mapCoords(gj, p => def === TARGET ? [p[0] * s, p[1] * s] : tr(def, TARGET).forward([p[0] * s, p[1] * s]));
        const e = J0.read(g5).getEnvelopeInternal();
        out.push({ key, scale: s, label: label + (s !== 1 ? ' ×0.001 (mm 도면)' : ''), priority: prio + (s !== 1 ? 10 : 0), lon, lat,
          bbox5186: [e.getMinX(), e.getMinY(), e.getMaxX(), e.getMaxY()] });
      } catch (e) { /* 무시 */ }
    }));
    out.sort((a, z) => a.priority - z.priority);
    return { candidates: out, rawCenter: [x, y] };
  }

  function buildSite(fid, layers, key, scale, opt) {
    const J0 = jst();
    const { gj, nOpen, outline, join } = siteGeom(fid, layers, scale, opt);
    const def = CRS_BY[key][2];
    const g5 = def === TARGET ? gj : mapCoords(gj, p => tr(def, TARGET).forward(p));
    const g = polyOnly(J0.union(polys(J0.fix(J0.read(g5)))));
    const e = g.getEnvelopeInternal();
    const tf5 = gj2 => gj2 && (def === TARGET ? gj2 : mapCoords(gj2, p => tr(def, TARGET).forward(p)));
    const joinOut = join ? Object.assign({}, join, { lines: tf5(join.lines), fill: tf5(join.fill) }) : null;
    return { geometry: J0.write(g), area: g.getArea(), bbox: [e.getMinX(), e.getMinY(), e.getMaxX(), e.getMaxY()], polygonizedFromLines: nOpen, outline: outline || null, join: joinOut };
  }

  // ---------------------------------------------------------------- 면적 산정 (server.py compute_area 와 같은 규칙)
  // 별도관리지역(9)은 생태자연도 등급과 별개 → 면적 배정에서 빼고 도면 표시만 (중첩 시 1 > 2 > 3 순)
  const GRADE_ORDER = ['1', '2', '3'];
  const GRADE_LABEL = { '1': '1등급', '2': '2등급', '3': '3등급', '9': '별도관리지역' };
  const gkey = v => { if (v == null) return '기타'; const s = String(v).trim(); const n = Number(s); return isFinite(n) && s !== '' ? String(Math.trunc(n)) : s; };

  function computeArea(sites, eczm) {
    const J0 = jst();
    const byGrade = {}, seen = new Set();
    (eczm.features || []).forEach(f => {
      if (seen.has(f.id)) return; seen.add(f.id);
      let g; try { g = J0.fix(J0.read(f.geometry)); } catch (e) { return; }
      const k = gkey((f.properties || {}).eczm_grad);
      (byGrade[k] = byGrade[k] || []).push(g);
    });
    const keys = GRADE_ORDER.filter(k => byGrade[k]).concat(Object.keys(byGrade).filter(k => !GRADE_ORDER.includes(k) && k !== '9').sort());
    const tree = new jsts.index.strtree.STRtree();
    keys.forEach(k => byGrade[k].forEach(g => tree.insert(g.getEnvelopeInternal(), { g, k })));
    const cats = {};
    sites.forEach(s => { (cats[s.category] = cats[s.category] || []).push(J0.fix(J0.read(s.geometry))); });
    const rows = [], clipped = [];
    Object.entries(cats).forEach(([cat, gs]) => {
      const site = J0.union(gs), total = site.getArea();
      let assigned = null; const areas = {}; let overlap = 0;
      const per = {};
      tree.query(site.getEnvelopeInternal()).toArray().forEach(o => { if (o.g.intersects(site)) (per[o.k] = per[o.k] || []).push(o.g); });
      keys.forEach(k => {
        if (!per[k]) return;
        const inter = J0.fix(site.intersection(J0.union(per[k])));
        const raw = inter.getArea();
        const part = assigned ? J0.fix(inter.difference(assigned)) : inter;
        overlap += raw - part.getArea();
        if (part.getArea() <= 0) return;
        areas[k] = part.getArea();
        assigned = assigned ? J0.union([assigned, part]) : part;
        polys(part).forEach(p => clipped.push({ type: 'Feature', geometry: J0.write(p), properties: { category: cat, grade: k, area: p.getArea() } }));
      });
      const sum = Object.values(areas).reduce((a, b) => a + b, 0);
      const rest = assigned ? J0.fix(site.difference(assigned)) : site;
      polys(rest).forEach(p => { if (p.getArea() > 0.01) clipped.push({ type: 'Feature', geometry: J0.write(p), properties: { category: cat, grade: 'rest', area: p.getArea() } }); });
      // 별도관리지역: 면적에는 넣지 않고 도면에만 위에 겹쳐 표시
      if (byGrade['9']) { try { const g9 = byGrade['9'].filter(g => g.intersects(site)); if (g9.length) polys(J0.fix(site.intersection(J0.union(g9)))).forEach(p => { if (p.getArea() > 0.01) clipped.push({ type: 'Feature', geometry: J0.write(p), properties: { category: cat, grade: '9', area: p.getArea(), displayOnly: true } }); }); } catch (e) { /* 표시 생략 */ } }
      rows.push({ category: cat, total, areas, noData: Math.max(total - sum, 0), overlapRemoved: overlap });
    });
    return { rows, has9: !!byGrade['9'], gradeKeys: keys, gradeLabels: Object.fromEntries(keys.map(k => [k, GRADE_LABEL[k] || ('코드 ' + k)])),
      clipped: { type: 'FeatureCollection', features: clipped }, eczmCount: seen.size };
  }

  // ---------------------------------------------------------------- 엑셀 (ExcelJS)
  let excelP = null;
  function loadExcel() {
    if (window.ExcelJS) return Promise.resolve();
    if (!excelP) excelP = (window.loadLibScript ? window.loadLibScript(EXCELJS) : Promise.reject(new Error('x'))).catch(e => { excelP = null; throw new Error('엑셀 라이브러리를 불러오지 못했습니다.'); });
    return excelP;
  }
  window.loadExcelLib = loadExcel;
  async function makeXlsx(p) {
    await loadExcel();
    const as3 = !!p.remainderAs3, order = { '1': 0, '2': 1, '3': 2 };
    let gks = p.gradeKeys.filter(k => k !== '9'); const labels = Object.assign({}, p.gradeLabels);
    ['1', '2', '3'].forEach(k => { if (!gks.includes(k)) { gks.push(k); labels[k] = labels[k] || GRADE_LABEL[k]; } });   // 등급 4개 항상 표시
    gks.sort((a, b) => (order[a] ?? 9) - (order[b] ?? 9));
    let rows = p.rows;
    if (as3) rows = rows.map(r => Object.assign({}, r, { areas: Object.assign({}, r.areas, { '3': (r.areas['3'] || 0) + r.noData }), noData: 0 }));
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('생태자연도 등급별 면적');
    const thin = { style: 'thin', color: { argb: 'FF000000' } }, bd = { top: thin, left: thin, bottom: thin, right: thin };
    ws.getCell('A1').value = p.title || '생태자연도 등급별 면적 현황'; ws.getCell('A1').font = { bold: true, size: 13 };
    const cols = gks.map(k => labels[k]).concat(as3 ? [] : ['등급 없음(자료 외)'], ['계']);
    let r = 3;
    ws.getCell(r, 1).value = '구분'; ws.mergeCells(r, 1, r + 1, 1);
    let c = 2;
    cols.forEach(n => { ws.getCell(r, c).value = n; ws.mergeCells(r, c, r, c + 1); ws.getCell(r + 1, c).value = '면적(㎡)'; ws.getCell(r + 1, c + 1).value = '비율(%)'; c += 2; });
    for (const rr of [r, r + 1]) for (let cc = 1; cc < c; cc++) {
      const cell = ws.getCell(rr, cc); cell.font = { bold: true }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } }; cell.border = bd;
    }
    r += 2;
    rows.forEach(row => {
      const t = row.total || 0;
      const vals = gks.map(k => row.areas[k] || 0).concat(as3 ? [] : [row.noData], [t]);
      const c1 = ws.getCell(r, 1); c1.value = row.category; c1.alignment = { horizontal: 'center' }; c1.border = bd;
      let cc = 2;
      vals.forEach(v => {
        const a = ws.getCell(r, cc), q = ws.getCell(r, cc + 1);
        a.value = Math.round(v * 100) / 100; a.numFmt = '#,##0.00';
        q.value = t ? Math.round(v / t * 10000) / 100 : 0; q.numFmt = '0.00';
        [a, q].forEach(x => { x.alignment = { horizontal: 'right' }; x.border = bd; });
        cc += 2;
      });
      r++;
    });
    r++;
    const notes = ['※ 면적은 EPSG:5186(GRS80 중부원점) 평면좌표 기준으로 산정', '※ 생태자연도 출처: 국립생태원 생태자연도 서비스(공공데이터포털 15057288)'];
    if (as3) notes.push('※ 1·2등급 외 지역은 3등급으로 산정(자연환경보전법 제34조)');
    notes.push('※ 별도관리지역은 생태자연도 등급과 별개로, 면적에 넣지 않고 도면에만 표시');
    Object.entries(p.meta || {}).forEach(([k, v]) => notes.push('※ ' + k + ': ' + v));
    notes.forEach(n => { const x = ws.getCell(r++, 1); x.value = n; x.font = { size: 9, color: { argb: 'FF555555' } }; });
    ws.getColumn(1).width = 16;
    for (let i = 2; i < 2 + cols.length * 2; i++) ws.getColumn(i).width = 13;
    return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ---------------------------------------------------------------- 설정 저장 (브라우저 localStorage)
  const ls = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const DEFAULT_CFG = (window.ECO_DEFAULT_CONFIG || {});
  // 키 정리: 복사·붙여넣기 때 섞인 공백/줄바꿈/따옴표 제거, 브이월드 키는 대문자(소문자면 '등록되지 않은 인증키' 오류)
  const normKeys = c => {
    if (c.vworldKey) c.vworldKey = String(c.vworldKey).replace(/[^0-9A-Za-z-]/g, '').toUpperCase();
    if (c.dataGoKrKey) c.dataGoKrKey = String(c.dataGoKrKey).replace(/[\s"'<>]/g, '');
    return c;
  };
  // 팀 설정 링크: 주소 끝 #d=공공데이터키&v=브이월드키 로 열면 키를 이 브라우저에 저장하고 주소에서 지운다
  // (# 뒤 내용은 서버로 전송되지 않으며, 저장소에도 키가 남지 않음)
  try {
    const hp = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    const d = hp.get('d'), v = hp.get('v');
    if (d || v) {
      const c = ls('ecoCfg', {});
      if (d) c.dataGoKrKey = d;
      if (v) c.vworldKey = v;
      localStorage.setItem('ecoCfg', JSON.stringify(normKeys(c)));
      history.replaceState(null, '', location.pathname + location.search);
      window.ECO_KEYS_FROM_LINK = true;
    }
  } catch (e) { /* 무시 */ }
  // 사이트를 연 상태에서 팀 링크를 붙여넣은 경우에도 적용되도록 새로고침
  window.addEventListener('hashchange', () => { if (/(^|[#&])(d|v)=/.test(location.hash)) location.reload(); });

  // ---------------------------------------------------------------- fetch 가로채기
  const realFetch = window.fetch.bind(window);
  const json = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async function (url, opts) {
    const u = typeof url === 'string' ? url : (url && url.url) || '';
    const path = u.replace(location.origin, '');
    if (!path.startsWith('/api/')) return realFetch(url, opts);
    opts = opts || {};
    try {
      const body = typeof opts.body === 'string' ? JSON.parse(opts.body || '{}') : null;
      const post = (opts.method || 'GET').toUpperCase() === 'POST';
      switch (path) {
        case '/api/config':
          if (post) { const c = normKeys(Object.assign(ls('ecoCfg', {}), body)); localStorage.setItem('ecoCfg', JSON.stringify(c)); return json(c); }
          { const c = normKeys(ls('ecoCfg', {})); localStorage.setItem('ecoCfg', JSON.stringify(c)); return json(Object.assign({}, DEFAULT_CFG, c)); }
        case '/api/state':
          if (post) { localStorage.setItem('ecoState', JSON.stringify(body)); return json({ ok: true }); }
          return json(ls('ecoState', {}));
        case '/api/health': return json({ ok: true, browser: true });
        case '/api/upload': {
          const h = opts.headers || {}, name = decodeURIComponent(h['X-Filename'] || h['x-filename'] || (opts.body && opts.body.name) || 'upload.dxf');
          const f = opts.body instanceof File ? opts.body : new File([opts.body], name);
          return json(await upload(name, f));
        }
        case '/api/crs': return json(crsCandidates(body.fileId, body.layers, body));
        case '/api/site': return json(buildSite(body.fileId, body.layers, body.crs, Number(body.scale || 1), body));
        case '/api/area': return json(computeArea(body.sites, body.eczm));
        case '/api/xlsx': return new Response(await makeXlsx(body), { status: 200 });
      }
      return json({ error: 'unknown api' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: e.message || String(e) }, 400);
    }
  };
  window.EcoBackend = { computeArea, crsCandidates, buildSite, upload, UP };
})();
