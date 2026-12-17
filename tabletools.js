/* 결과 표 저장 도구 (모든 탭 공용): 표 복사 / 엑셀 / 표 그림(흰 바탕 PNG)
 * App.tableTools.mount(anchor, { name, get, only }) : anchor 바로 뒤에 버튼 줄을 붙인다.
 *   get() -> 행 배열 [[{ t, cs, rs, th }...]...] (없으면 null) / fromTable(table) 로 HTML 표에서 만들 수 있음 */
(function () {
  'use strict';
  const FONT = '"EcoFont","KoPub돋움체 Bold","Malgun Gothic",sans-serif';

  function cellText(c) { return (c.innerText || c.textContent || '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim(); }
  // HTML 표 → 행 배열 (숨은 행은 뺌)
  function fromTable(tb) {
    if (!tb || !tb.rows || !tb.rows.length || tb.closest('[hidden]')) return null;
    const out = [...tb.rows].filter(r => !r.hidden && r.style.display !== 'none').map(r => [...r.cells].map(c => ({ t: cellText(c), cs: c.colSpan || 1, rs: c.rowSpan || 1, th: c.tagName === 'TH' })));
    return out.length ? out : null;
  }
  // 여러 표를 빈 줄 하나 사이에 두고 이어 붙임
  function joinTables(list) {
    const out = [];
    list.filter(Boolean).forEach((rows, i) => { if (i) out.push([{ t: '', cs: 1, rs: 1 }]); out.push(...rows); });
    return out.length ? out : null;
  }
  // 칸 펼치기: M[r][c] = { c: 셀, own: 시작칸 여부 }
  function grid(rows) {
    const M = [];
    rows.forEach((r, ri) => {
      M[ri] = M[ri] || [];
      let ci = 0;
      r.forEach(c => {
        while (M[ri][ci]) ci++;
        const cs = c.cs = Math.max(1, c.cs || 1), rs = c.rs = Math.max(1, c.rs || 1);
        for (let a = 0; a < rs; a++) for (let b = 0; b < cs; b++) { M[ri + a] = M[ri + a] || []; M[ri + a][ci + b] = { c, own: a === 0 && b === 0, r0: ri, c0: ci }; }
        ci += cs;
      });
    });
    const nc = Math.max(...M.map(r => r.length));
    M.forEach(r => { for (let i = 0; i < nc; i++) if (!r[i]) r[i] = null; });
    return { M, nc };
  }
  const escH = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const isNum = t => /^-?[\d,]+(\.\d+)?$/.test(t) && /\d/.test(t);

  async function copy(rows) {
    const { M } = grid(rows);
    const tsv = M.map(r => r.map(x => x && x.own ? x.c.t : '').join('\t')).join('\n');
    const html = '<table border="1" style="border-collapse:collapse">' + rows.map(r => '<tr>' + r.map(c => {
      const tg = c.th ? 'th' : 'td';
      return `<${tg}${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}>${escH(c.t)}</${tg}>`;
    }).join('') + '</tr>').join('') + '</table>';
    try {
      if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([tsv], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      else await navigator.clipboard.writeText(tsv);
    } catch (e) { await navigator.clipboard.writeText(tsv); }
    App.toast('표를 복사했습니다. 엑셀·한글에 붙여넣으세요.', 'ok');
  }

  async function xlsx(rows, name) {
    if (!window.loadExcelLib) throw new Error('엑셀 기능을 불러오지 못했습니다');
    await window.loadExcelLib();
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet((name || '표').slice(0, 28).replace(/[\\/?*[\]:]/g, ' '));
    const { M, nc } = grid(rows);
    const thin = { style: 'thin', color: { argb: 'FF000000' } }, border = { top: thin, left: thin, bottom: thin, right: thin };
    const blank = r => r.every(x => !x || !x.c.t);
    M.forEach((r, ri) => {
      if (blank(r) && r.filter(Boolean).length <= 1) return;   // 표 사이 빈 줄
      r.forEach((x, ci) => {
        if (!x) return;
        const cell = ws.getCell(ri + 1, ci + 1);
        if (x.own) { const t = x.c.t; cell.value = isNum(t) && !x.c.th ? Number(t.replace(/,/g, '')) : t; if (isNum(t) && !x.c.th && /\./.test(t)) cell.numFmt = '#,##0.' + '0'.repeat(t.split('.')[1].length); else if (isNum(t) && !x.c.th) cell.numFmt = '#,##0'; }
        cell.border = border;
        cell.font = { name: '맑은 고딕', size: 10, bold: !!x.c.th };
        cell.alignment = { vertical: 'middle', horizontal: x.c.th || !isNum(x.c.t) ? 'center' : 'right', wrapText: true };
        if (x.c.th) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
      });
    });
    M.forEach((r, ri) => r.forEach((x, ci) => { if (x && x.own && (x.c.cs > 1 || x.c.rs > 1)) { try { ws.mergeCells(ri + 1, ci + 1, ri + x.c.rs, ci + x.c.cs); } catch (e) { /* 겹침 무시 */ } } }));
    for (let ci = 0; ci < nc; ci++) {
      let w = 6; M.forEach(r => { const x = r[ci]; if (x && x.own && x.c.cs === 1) w = Math.max(w, [...x.c.t].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0) + 2); });
      ws.getColumn(ci + 1).width = Math.min(50, w);
    }
    const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    save(blob, (name || '표') + '.xlsx');
  }

  async function png(rows, name) {
    try { await document.fonts.load('13px EcoFont'); } catch (e) { /* 대체 글꼴 */ }
    const S = 2, fs = 13, rh = 30, pad = 10;
    const { M, nc } = grid(rows);
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    const fontOf = th => `${th ? 'bold ' : ''}${fs}px ${FONT}`;
    const tw = (t, th) => { g.font = fontOf(th); return g.measureText(t).width; };
    const cw = new Array(nc).fill(40);
    M.forEach(r => r.forEach((x, ci) => { if (x && x.own && x.c.cs === 1) cw[ci] = Math.max(cw[ci], Math.min(360, tw(x.c.t, x.c.th) + pad * 2)); }));
    M.forEach(r => r.forEach((x, ci) => {   // 합친 칸이 넓으면 나눠서 늘림
      if (!x || !x.own || x.c.cs === 1) return;
      const need = tw(x.c.t, x.c.th) + pad * 2, have = cw.slice(ci, ci + x.c.cs).reduce((a, b) => a + b, 0);
      if (need > have) for (let k = 0; k < x.c.cs; k++) cw[ci + k] += (need - have) / x.c.cs;
    }));
    const xs = [0]; cw.forEach(w => xs.push(xs[xs.length - 1] + w));
    const W = Math.ceil(xs[nc]) + 2, H = M.length * rh + 2;
    cv.width = W * S; cv.height = H * S; g.scale(S, S);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.translate(1, 1); g.textBaseline = 'middle';
    const blankRow = r => r.every(x => !x || !x.c.t) && r.filter(Boolean).length <= 1;
    M.forEach((r, ri) => r.forEach((x, ci) => {
      if (!x || !x.own || blankRow(r)) return;
      const x0 = xs[ci], x1 = xs[ci + x.c.cs], y0 = ri * rh, y1 = (ri + x.c.rs) * rh;
      if (x.c.th) { g.fillStyle = '#f2f2f2'; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
      g.strokeStyle = '#000'; g.lineWidth = 0.8; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      g.fillStyle = '#000'; g.font = fontOf(x.c.th);
      const num = isNum(x.c.t) && !x.c.th;
      g.textAlign = num ? 'right' : 'center';
      g.fillText(x.c.t, num ? x1 - pad : (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0 - 4);
    }));
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
    save(blob, (name || '표') + '.png');
  }

  function save(blob, fname) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  // anchor 뒤에 버튼 줄. only: ['copy','xlsx','png'] 중 일부만
  function mount(anchor, opt) {
    if (typeof anchor === 'string') anchor = document.querySelector(anchor);
    if (!anchor) return null;
    const kinds = opt.only || ['copy', 'xlsx', 'png'];
    const LBL = { copy: '표 복사', xlsx: '엑셀 저장', png: '표 그림 저장' };
    const bar = document.createElement('div');
    bar.className = 'row tbl-tools';
    bar.innerHTML = kinds.map(k => `<button type="button" class="btn small" data-tt="${k}">${LBL[k]}</button>`).join('');
    anchor.insertAdjacentElement(opt.inside ? 'beforeend' : 'afterend', bar);
    const name = () => (typeof opt.name === 'function' ? opt.name() : opt.name) || '표';
    bar.addEventListener('click', async e => {
      const b = e.target.closest('[data-tt]'); if (!b) return;
      let rows = null; try { rows = opt.get(); } catch (er) { console.error(er); }
      if (!rows || !rows.length) { App.toast('저장할 표가 없습니다. 먼저 계산·조회하세요.', 'warn'); return; }
      b.disabled = true;
      try { if (b.dataset.tt === 'copy') await copy(rows); else if (b.dataset.tt === 'xlsx') await xlsx(rows, name()); else await png(rows, name()); }
      catch (er) { App.toast((LBL[b.dataset.tt] || '') + ' 실패: ' + er.message, 'error'); }
      finally { b.disabled = false; }
    });
    // 표가 있을 때만 버튼 보이기
    const upd = () => { let rows = null; try { rows = opt.get(); } catch (er) { /* 무시 */ } bar.hidden = !(rows && rows.length); };
    const watch = opt.watch ? [].concat(opt.watch).map(s => typeof s === 'string' ? document.querySelector(s) : s).filter(Boolean) : [anchor];
    const mo = new MutationObserver(() => { clearTimeout(mo._t); mo._t = setTimeout(upd, 100); });
    watch.forEach(w => mo.observe(w, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }));
    upd();
    return bar;
  }

  window.App = window.App || {};
  App.tableTools = { mount, fromTable, joinTables, copy, xlsx, png };

  // 탭별 결과 표에 버튼 붙이기
  function mountAll() {
    const $ = s => document.querySelector(s), T = s => fromTable($(s));
    const rowOf = s => { const b = $(s); return b && b.closest('.row, .eia-head'); };
    if (rowOf('#btnCopy')) mount(rowOf('#btnCopy'), { inside: true, only: ['png'], name: '생태자연도_등급별면적', get: () => T('#areaTable'), watch: '#areaTable' });
    if (rowOf('#btnLcCopy')) mount(rowOf('#btnLcCopy'), { inside: true, only: ['xlsx', 'png'], name: '토지피복_생태면적률', get: () => T('#lcWTable'), watch: '#lcResult' });
    if (rowOf('#btnZoneCopy')) mount(rowOf('#btnZoneCopy'), { inside: true, only: ['xlsx', 'png'], name: '용도지역_면적', get: () => joinTables([...document.querySelectorAll('#zoneTables table')].map(fromTable)), watch: '#zoneResult' });
    if (rowOf('#btnTerCopy')) mount(rowOf('#btnTerCopy'), { inside: true, only: ['xlsx'], name: '지형분석_표고경사', get: () => joinTables([...document.querySelectorAll('#terResult table')].map(fromTable)), watch: '#terResult' });
    if (rowOf('#btnEiaCsv')) mount(rowOf('#btnEiaCsv'), { inside: true, only: ['copy', 'xlsx'], name: '주변_평가사업', get: () => T('#eiaTable'), watch: '#eiaResult' });
    if ($('#protTable')) mount('#protTable', { name: '레이어모음_조회결과', get: () => App.protTableRows && App.protTableRows(), watch: '#protTable' });
    if ($('#ecvamTable')) mount($('#ecvamTable').closest('.table-wrap') || '#ecvamTable', { name: '국토환경성평가_등급별면적', get: () => T('#ecvamTable'), watch: '#ecvamTable' });
    if ($('#slideResult')) mount('#slideResult', { name: '산사태위험지도_등급별면적', get: () => T('#slideResult table'), watch: '#slideResult' });
  }
  const oi = App.init;
  if (oi) App.init = async function () { let r; try { r = await oi.apply(this, arguments); } catch (e) { console.error(e); } try { mountAll(); } catch (e) { console.error(e); } return r; };
  else document.addEventListener('DOMContentLoaded', mountAll);
})();
