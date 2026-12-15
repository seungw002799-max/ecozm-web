/* 지형 3D 보기 (Exploded View 방식): 지형 분석으로 만든 격자 표고를 등고선 층으로 쌓아 보여 줌.
 * 층을 벌리고, 높이를 과장하고, 돌려 보고, 사진(PNG)으로 저장. 보고서용 2D 분석과는 별개인 '보기용' 기능 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = v => (App.esc ? App.esc(v) : String(v == null ? '' : v));
  const LIB = {
    three: ['vendor/three.min.js', 'https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js'],
    d3a: ['vendor/d3-array.min.js', 'https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js'],
    d3c: ['vendor/d3-contour.min.js', 'https://cdn.jsdelivr.net/npm/d3-contour@4.0.2/dist/d3-contour.min.js'],
    orbit: ['vendor/OrbitControls.js', 'https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/controls/OrbitControls.js'],
  };
  async function loadThree() {
    if (!window.THREE) await window.loadLibScript(LIB.three);
    if (!window.d3 || !d3.contours) { await window.loadLibScript(LIB.d3a); await window.loadLibScript(LIB.d3c); }
    if (!THREE.OrbitControls) await window.loadLibScript(LIB.orbit);
  }
  const opt = { step: 0, exag: 0, gap: 0.5, color: 'paper', bg: 'slate' };   // step·exag 0 = 자동
  let V = null;   // 열려 있는 보기

  // 격자 줄이기 (블록 평균). 칸 수를 maxN 이하로
  function resample(st, maxN) {
    const f = Math.max(1, Math.ceil(Math.sqrt(st.nx * st.ny / maxN)));
    const nx = Math.floor(st.nx / f), ny = Math.floor(st.ny / f), z = new Float32Array(nx * ny).fill(NaN), site = new Uint8Array(nx * ny);
    const cov = Object.values(st.cats || {}).map(c => c.cov);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let s = 0, n = 0, inS = 0;
      for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) {
        const k = (j * f + b) * st.nx + (i * f + a), v = st.dem[k];
        if (!isNaN(v)) { s += v; n++; }
        if (!inS) for (const c of cov) if (c[k] > 0) { inS = 1; break; }
      }
      if (n) z[j * nx + i] = s / n;
      site[j * nx + i] = inS;
    }
    return { nx, ny, cs: st.cs * f, z, site, x0: st.bb[0], y1: st.bb[3] };
  }
  const niceStep = r => { const c = [1, 2, 5, 10, 20, 25, 50, 100, 200]; const want = r / 12; return c.find(v => v >= want) || 200; };

  function stats(st) {
    let ws = 0, w = 0;
    Object.values(st.cats || {}).forEach(c => { for (let k = 0; k < c.cov.length; k++) { const a = c.cov[k]; if (a > 0 && !isNaN(st.slope[k])) { ws += st.slope[k] * a; w += a; } } });
    return { lo: st.lo, hi: st.hi, slope: w ? ws / w : NaN };
  }

  // ------------------------------------------------------------ 모델 만들기
  function buildModel(G, prm) {
    const { nx, ny, cs, z } = G;
    let zmin = Infinity, zmax = -Infinity;
    for (let k = 0; k < z.length; k++) { const v = z[k]; if (!isNaN(v)) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; } }
    const step = prm.step, base = Math.floor(zmin / step) * step, K = Math.max(1, Math.floor((zmax - base) / step) + 1);
    const e = prm.exag, thk = step * e, gap = prm.gap;
    const W = nx * cs, H = ny * cs, ox = -W / 2, oz = -H / 2;
    const lev = new Int16Array(nx * ny).fill(-1);
    for (let k = 0; k < z.length; k++) if (!isNaN(z[k])) lev[k] = Math.floor((z[k] - base) / step);
    const top = k => k * step * e + k * gap;   // 층 윗면 높이
    const ramp = t => {   // 표고 색: 초록 → 노랑 → 갈색 → 흰색
      const st = [[0, [0.36, 0.6, 0.36]], [0.35, [0.78, 0.8, 0.45]], [0.65, [0.78, 0.6, 0.4]], [1, [0.95, 0.94, 0.92]]];
      for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const a = st[i - 1], b = st[i], f = (t - a[0]) / (b[0] - a[0]); return a[1].map((v, j) => v + (b[1][j] - v) * f); }
      return st[st.length - 1][1];
    };
    // 층마다 등고선 다각형(d3-contour, 부드러운 경계)을 두께만큼 밀어 올린 판
    const vals = new Float64Array(nx * ny); for (let k = 0; k < z.length; k++) vals[k] = isNaN(z[k]) ? -1e9 : z[k];
    const ths = []; for (let L = 0; L < K; L++) ths.push(base + L * step + (L === 0 ? -1e-6 : 0));
    const cons = d3.contours().size([nx, ny]).smooth(true).thresholds(ths)(vals);
    const mesh = new THREE.Group();
    const ringArea = r => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
    const minA = 4;   // 칸 4개보다 작은 조각은 생략
    const toV = p => new THREE.Vector2(ox + p[0] * cs, -(oz + p[1] * cs));
    const thin = r => { const out = [r[0]]; for (let i = 1; i < r.length - 1; i++) { const a = out[out.length - 1], b = r[i]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.7) out.push(b); } return out; };
    const bt = Math.min(thk * 0.12, 1.2), bs = Math.min(cs * 0.35, 1.5);
    cons.forEach((c, L) => {
      const t = K > 1 ? L / (K - 1) : 1, col = new THREE.Color();
      if (prm.color === 'elev') { const v = ramp(t); col.setRGB(v[0], v[1], v[2]); } else col.setRGB(0.80 + 0.14 * t, 0.79 + 0.14 * t, 0.77 + 0.14 * t);
      const shapes = [];
      c.coordinates.forEach(poly => {
        if (ringArea(poly[0]) < minA) return;
        const sh = new THREE.Shape(thin(poly[0]).map(toV));
        poly.slice(1).forEach(h => { if (ringArea(h) >= minA) sh.holes.push(new THREE.Path(thin(h).map(toV))); });
        shapes.push(sh);
      });
      if (!shapes.length) return;
      const g = new THREE.ExtrudeGeometry(shapes, { depth: Math.max(0.1, thk - 2 * bt), bevelEnabled: true, bevelThickness: bt, bevelSize: bs, bevelSegments: 1, curveSegments: 1, steps: 1 });
      g.rotateX(-Math.PI / 2); g.translate(0, top(L) - thk + bt, 0);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, metalness: 0 }));
      m.castShadow = true; m.receiveShadow = true; mesh.add(m);
    });
    // 사업지구 경계: 지형 위 빨간 띠
    const fence = new THREE.Group(), fh = Math.max(2, thk * 0.35);
    const hAt = (X, Y) => { const i = Math.floor((X - G.x0) / cs), j = Math.floor((G.y1 - Y) / cs); if (i < 0 || j < 0 || i >= nx || j >= ny) return null; const L = lev[j * nx + i]; return L < 0 ? null : top(L); };
    const fp = [];
    App.sites.filter(s => s.geometry).forEach(s => {
      const rings = []; const gm = s.geometry;
      if (gm.type === 'Polygon') rings.push(...gm.coordinates); else if (gm.type === 'MultiPolygon') gm.coordinates.forEach(p => rings.push(...p));
      rings.forEach(r => {
        for (let a = 0; a < r.length - 1; a++) {
          const [X0, Y0] = r[a], [X1, Y1] = r[a + 1], d = Math.hypot(X1 - X0, Y1 - Y0), n = Math.max(1, Math.ceil(d / (cs / 2)));
          for (let q = 0; q < n; q++) {
            const xa = X0 + (X1 - X0) * q / n, ya = Y0 + (Y1 - Y0) * q / n, xb = X0 + (X1 - X0) * (q + 1) / n, yb = Y0 + (Y1 - Y0) * (q + 1) / n;
            const ha = hAt(xa, ya), hb = hAt(xb, yb); if (ha == null || hb == null) continue;
            const ax = xa - G.x0 + ox, az = (G.y1 - ya) + oz, bx = xb - G.x0 + ox, bz = (G.y1 - yb) + oz, hh = Math.max(ha, hb) + 0.2;
            fp.push(ax, hh, az, bx, hh, bz, bx, hh + fh, bz, ax, hh, az, bx, hh + fh, bz, ax, hh + fh, az);
          }
        }
      });
    });
    if (fp.length) {
      const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.computeVertexNormals();
      fence.add(new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xe5352b, side: THREE.DoubleSide })));
    }
    // 받침판
    const span = Math.max(W, H);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(W + span * 0.08, span * 0.012, H + span * 0.08), new THREE.MeshStandardMaterial({ color: 0xece8e1, roughness: 1 }));
    plate.position.y = -thk - span * 0.006 - Math.max(1, gap * 0.5); plate.receiveShadow = true;
    // 최고·최저점 (사업지구 안)
    let hiK = -1, loK = -1;
    for (let k = 0; k < z.length; k++) if (G.site[k] && !isNaN(z[k])) { if (hiK < 0 || z[k] > z[hiK]) hiK = k; if (loK < 0 || z[k] < z[loK]) loK = k; }
    const ptOf = k => { const i = k % nx, j = Math.floor(k / nx); return new THREE.Vector3(ox + (i + 0.5) * cs, top(lev[k]) + fh, oz + (j + 0.5) * cs); };
    const marks = [];
    if (hiK >= 0) marks.push({ p: ptOf(hiK), t: '사업지구 최고', v: z[hiK] });
    if (loK >= 0 && loK !== hiK) marks.push({ p: ptOf(loK), t: '사업지구 최저', v: z[loK] });
    return { mesh, fence, plate, span, W, H, topMax: top(K - 1), marks, step, base, K, exag: e };
  }

  // ------------------------------------------------------------ 화면
  function close() {
    if (!V) return;
    cancelAnimationFrame(V.raf); V.ro && V.ro.disconnect();
    V.renderer.dispose(); V.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    V.el.remove(); V = null;
  }
  function rebuild() {
    if (!V) return;
    const st = V.st, G = V.G;
    let zmin = Infinity, zmax = -Infinity; for (const v of G.z) if (!isNaN(v)) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
    const relief = Math.max(1, zmax - zmin), ext = Math.max(G.nx, G.ny) * G.cs;
    const step = opt.step || niceStep(relief);
    const exag = opt.exag || Math.min(4, Math.max(1, (ext * 0.18) / relief));
    const gap = opt.gap * step * exag;   // 층 벌리기: 층 두께의 배수
    if (V.model) { [V.model.mesh, V.model.fence, V.model.plate].forEach(o => { V.scene.remove(o); o.traverse && o.traverse(x => { x.geometry && x.geometry.dispose(); x.material && x.material.dispose(); }); }); }
    const m = buildModel(G, { step, exag, gap, color: opt.color });
    V.model = m; V.scene.add(m.mesh, m.fence, m.plate);
    // 그림자 범위
    const L = V.sun, s = m.span * 0.75; L.shadow.camera.left = -s; L.shadow.camera.right = s; L.shadow.camera.top = s; L.shadow.camera.bottom = -s;
    L.shadow.camera.near = 1; L.shadow.camera.far = m.span * 4; L.position.set(-m.span * 0.6, m.span * 1.1, -m.span * 0.35); L.shadow.camera.updateProjectionMatrix();
    if (!V.placed) {
      V.placed = true;
      V.controls.target.set(0, m.topMax * 0.35, 0);
      V.camera.position.set(m.span * 0.75, m.span * 0.62, m.span * 1.1);
      V.camera.near = m.span / 500; V.camera.far = m.span * 20; V.camera.updateProjectionMatrix();
    }
    const info = V.el.querySelector('[data-t3="info"]');
    info.querySelector('[data-t3v="step"]').textContent = step;
    info.querySelector('[data-t3v="exag"]').textContent = exag.toFixed(1);
    V.el.querySelector('[data-t3="exag"]').value = exag.toFixed(1);
    V.el.querySelector('[data-t3="step"]').value = String(opt.step || 0);
    V.labels.innerHTML = m.marks.map((k, i) => `<div class="t3-tag" data-tag="${i}"><b>${esc(k.t)}</b><span>${k.v.toFixed(1)} m</span></div>`).join('');
  }
  function setBg() { if (!V) return; V.el.classList.toggle('t3-white', opt.bg === 'white'); }

  async function open() {
    const st = App.terrainState && App.terrainState();
    if (!st) return App.toast('먼저 "표고·경사 분석"을 실행하세요.', 'warn');
    const btn = $('#btnTer3d'); if (btn) btn.disabled = true;
    try { await loadThree(); } catch (e) { App.toast('3D 라이브러리를 불러오지 못했습니다: ' + e.message, 'error'); if (btn) btn.disabled = false; return; }
    if (btn) btn.disabled = false;
    close();
    const stage = $('#stage');
    const el = document.createElement('div'); el.className = 't3-wrap';
    const s = stats(st), nm = (localStorage.getItem('ecoProjName') || (App.sites[0] && App.sites[0].name) || '사업지구').replace(/\.[^.]+$/, '');
    el.innerHTML = `
      <div class="t3-card" data-t3="info">
        <div class="t3-kicker">지형 3D · 등고선 층</div>
        <div class="t3-title">${esc(nm)}</div>
        <div class="t3-sub">수치지형도 등고선으로 만든 ${st.cs}m 격자 표고</div>
        <div class="t3-stats">
          <div><span>표고</span><b>${s.lo.toFixed(0)}–${s.hi.toFixed(0)}<small>m</small></b></div>
          <div><span>고저차</span><b>${(s.hi - s.lo).toFixed(0)}<small>m</small></b></div>
          <div><span>평균 경사</span><b>${isNaN(s.slope) ? '-' : s.slope.toFixed(1)}<small>°</small></b></div>
        </div>
        <div class="t3-foot">층 간격 <b data-t3v="step"></b>m · 높이 과장 <b data-t3v="exag"></b>배 · 빨간 띠: 사업지구 경계</div>
      </div>
      <div class="t3-labels"></div>
      <div class="t3-bar">
        <label>층 벌리기<input type="range" data-t3="gap" min="0" max="3" step="0.1" value="${opt.gap}"></label>
        <label>높이 과장<input type="range" data-t3="exag" min="1" max="6" step="0.1"></label>
        <label>층 간격<select data-t3="step"><option value="0">자동</option><option value="2">2m</option><option value="5">5m</option><option value="10">10m</option><option value="20">20m</option><option value="25">25m</option><option value="50">50m</option></select></label>
        <div class="seg"><button type="button" data-t3c="paper" class="${opt.color === 'paper' ? 'on' : ''}">흰색</button><button type="button" data-t3c="elev" class="${opt.color === 'elev' ? 'on' : ''}">표고 색</button></div>
        <div class="seg"><button type="button" data-t3b="slate" class="${opt.bg === 'slate' ? 'on' : ''}">회청 배경</button><button type="button" data-t3b="white" class="${opt.bg === 'white' ? 'on' : ''}">흰 배경</button></div>
        <button type="button" class="btn primary small" data-t3="png">사진 저장</button>
        <button type="button" class="btn small" data-t3="close">닫기</button>
      </div>
      <div class="t3-top"><span class="t3-hint">끌어서 돌리기 · 휠로 확대 · 오른쪽 끌기로 이동</span><button type="button" class="t3-x" data-t3="close" title="닫기 (Esc)">3D 닫기 ✕</button></div>`;
    stage.appendChild(el);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
    el.prepend(renderer.domElement); renderer.domElement.className = 't3-canvas';
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 100000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a93a3, 0.55));
    const sun = new THREE.DirectionalLight(0xfff6ea, 0.85); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; scene.add(sun);
    const controls = new THREE.OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI * 0.49;
    V = { el, st, G: resample(st, 400 * 400), renderer, scene, camera, controls, sun, labels: el.querySelector('.t3-labels'), placed: false };
    setBg(); rebuild();
    const fit = () => { const r = el.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); };
    V.ro = new ResizeObserver(fit); V.ro.observe(el); fit();
    const tmp = new THREE.Vector3();
    const loop = () => {
      if (!V) return;
      controls.update(); renderer.render(scene, camera);
      const r = el.getBoundingClientRect();
      (V.model.marks || []).forEach((k, i) => { const d = V.labels.querySelector(`[data-tag="${i}"]`); if (!d) return; tmp.copy(k.p).project(camera); d.style.transform = `translate(${(tmp.x + 1) / 2 * r.width}px, ${(1 - tmp.y) / 2 * r.height}px) translate(-50%, -100%)`; d.hidden = tmp.z > 1; });
      V.raf = requestAnimationFrame(loop);
    };
    loop();
    let tm = null; const later = () => { clearTimeout(tm); tm = setTimeout(rebuild, 120); };
    el.addEventListener('input', e => {
      const k = e.target.dataset.t3;
      if (k === 'gap') { opt.gap = Number(e.target.value); later(); }
      else if (k === 'exag') { opt.exag = Number(e.target.value); later(); }
      else if (k === 'step') { opt.step = Number(e.target.value); later(); }
    });
    el.addEventListener('click', e => {
      const c = e.target.closest('[data-t3c]'); if (c) { opt.color = c.dataset.t3c; el.querySelectorAll('[data-t3c]').forEach(b => b.classList.toggle('on', b === c)); rebuild(); return; }
      const b = e.target.closest('[data-t3b]'); if (b) { opt.bg = b.dataset.t3b; el.querySelectorAll('[data-t3b]').forEach(x => x.classList.toggle('on', x === b)); setBg(); return; }
      const a = e.target.closest('[data-t3]'); if (!a) return;
      if (a.dataset.t3 === 'close') close();
      else if (a.dataset.t3 === 'png') savePng();
    });
  }

  // 사진 저장: 배경 + 3D + 정보 카드·표시 글씨를 한 장으로
  async function savePng() {
    if (!V) return;
    const r = V.el.getBoundingClientRect(), S = 2, W = Math.round(r.width), H = Math.round(r.height);
    V.renderer.setPixelRatio(S); V.renderer.setSize(W, H, false); V.renderer.render(V.scene, V.camera);
    const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S; const g = cv.getContext('2d');
    if (opt.bg === 'white') { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
    else { const gr = g.createLinearGradient(0, 0, 0, cv.height); gr.addColorStop(0, '#4a5366'); gr.addColorStop(1, '#717b8f'); g.fillStyle = gr; g.fillRect(0, 0, cv.width, cv.height); }
    g.drawImage(V.renderer.domElement, 0, 0, cv.width, cv.height);
    g.scale(S, S);
    const F = '"Pretendard Variable", Pretendard, "Malgun Gothic", sans-serif';
    // 정보 카드
    const card = V.el.querySelector('[data-t3="info"]'), cr = card.getBoundingClientRect(), x = cr.left - r.left, y = cr.top - r.top;
    g.save(); g.shadowColor = 'rgba(0,0,0,.18)'; g.shadowBlur = 18; g.shadowOffsetY = 4; g.fillStyle = 'rgba(255,255,255,.96)';
    const rr = (X, Y, w, h, q) => { g.beginPath(); g.moveTo(X + q, Y); g.arcTo(X + w, Y, X + w, Y + h, q); g.arcTo(X + w, Y + h, X, Y + h, q); g.arcTo(X, Y + h, X, Y, q); g.arcTo(X, Y, X + w, Y, q); g.closePath(); };
    rr(x, y, cr.width, cr.height, 14); g.fill(); g.restore();
    const txt = (sel, f, c) => { const n = card.querySelector(sel); if (!n) return; const b = n.getBoundingClientRect(); g.font = f; g.fillStyle = c; g.textBaseline = 'top'; g.fillText(n.innerText.replace(/\s+/g, ' ').trim(), b.left - r.left, b.top - r.top + 1, cr.width - 24); };
    txt('.t3-kicker', `700 10.5px ${F}`, '#6b7684'); txt('.t3-title', `800 22px ${F}`, '#17212b'); txt('.t3-sub', `500 12px ${F}`, '#6b7684'); txt('.t3-foot', `500 11px ${F}`, '#4b5563');
    card.querySelectorAll('.t3-stats > div').forEach(d => { const b = d.getBoundingClientRect(); g.textBaseline = 'top'; g.font = `700 10.5px ${F}`; g.fillStyle = '#6b7684'; g.fillText(d.querySelector('span').innerText, b.left - r.left, b.top - r.top); g.font = `800 20px ${F}`; g.fillStyle = '#17212b'; g.fillText(d.querySelector('b').innerText.replace(/\s+/g, ''), b.left - r.left, b.top - r.top + 16); });
    // 표시 글씨
    V.labels.querySelectorAll('.t3-tag').forEach(d => { if (d.hidden) return; const b = d.getBoundingClientRect(); g.save(); g.fillStyle = 'rgba(255,255,255,.95)'; g.shadowColor = 'rgba(0,0,0,.2)'; g.shadowBlur = 8; rr(b.left - r.left, b.top - r.top, b.width, b.height, 8); g.fill(); g.restore(); g.textBaseline = 'middle'; g.font = `700 12px ${F}`; g.fillStyle = '#17212b'; g.fillText(d.innerText.replace(/\s+/g, ' ').trim(), b.left - r.left + 10, b.top - r.top + b.height / 2); });
    V.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); V.renderer.setSize(W, H, false);
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '지형_3D.png'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function init() { const b = $('#btnTer3d'); if (b) b.addEventListener('click', open);
    // 3D 밖의 버튼·탭·레이어 등 다른 것을 누르면 3D 닫기
    document.addEventListener('click', e => { if (V && !V.el.contains(e.target) && !e.target.closest('#btnTer3d') && e.target.closest('button, a, input, select, label, .tab, [data-tab], [data-view]')) close(); }, true); document.addEventListener('keydown', e => { if (e.key === 'Escape' && V) close(); }); }
  App.terrain3d = { open, close, _v: () => V };
  const oi = App.init;
  if (oi) App.init = async function () { let r; try { r = await oi.apply(this, arguments); } catch (e) { console.error(e); } try { init(); } catch (e) { console.error(e); } return r; };
})();
