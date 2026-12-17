// Cloudflare Pages 전용 문지기 + 중계 서버
// - 허용한 IP(회사 네트워크)에서만 사이트 파일과 중계(/px)를 내준다.
// - 허용 IP 는 Cloudflare Pages 설정 > 변수 ALLOW_IPS 에 쉼표로 적는다 (예: 221.149.123.124, 1.2.3.*).
// GitHub Pages 에서는 이 파일이 쓰이지 않는다.
const ALLOW_HOSTS = ['www.kdpa.kr', 'www.eiass.go.kr', 'api.mcee.go.kr', 'eiagissv.eiass.go.kr', 'ecvam.neins.go.kr', 'eiaresearch.kei.re.kr', 'www.river.go.kr'];

function denied(ip) {
  const safe = ip.replace(/[^0-9a-fA-F:.]/g, '');
  const html = '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>접속 제한</title>'
    + '<body style="font-family:sans-serif;background:#fff;color:#222;padding:40px;line-height:1.7">'
    + '<h2>접속이 허용되지 않은 네트워크입니다</h2><p>회사 네트워크에서 접속해 주세요.</p>'
    + '<p style="color:#666">지금 접속한 주소: <b>' + safe + '</b><br>회사에서 접속했는데 이 화면이 보이면 위 주소를 관리자에게 알려 주세요.</p></body>';
  return new Response(html, { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

async function names(req, env, u) {
  const H = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (!env.NAMES) return new Response('{}', { headers: H });
  const l = (u.searchParams.get('l') || 'water').replace(/[^a-z0-9_]/g, '').slice(0, 20);
  const cur = JSON.parse((await env.NAMES.get('names:' + l)) || '{}');
  if (req.method === 'POST') {
    let b = {}; try { b = JSON.parse(await req.text()); } catch (e) { return new Response('bad body', { status: 400, headers: H }); }
    const nm = String(b.name || '').trim().slice(0, 80);
    (Array.isArray(b.uids) ? b.uids : []).slice(0, 300).forEach(k => { k = String(k).slice(0, 80); if (!k) return; if (nm) cur[k] = { n: nm, t: Date.now() }; else delete cur[k]; });
    await env.NAMES.put('names:' + l, JSON.stringify(cur));
  }
  return new Response(JSON.stringify(cur), { headers: H });
}

async function relay(req, ctx, u) {
  if (req.method !== 'GET') return new Response('method not allowed', { status: 405 });
  const target = u.searchParams.get('url');
  if (!target) return new Response('ecozm proxy ok');
  let t; try { t = new URL(target); } catch (e) { return new Response('bad url', { status: 400 }); }
  if (!ALLOW_HOSTS.includes(t.hostname)) return new Response('host not allowed', { status: 403 });
  const cache = caches.default, key = new Request(t.toString() + (t.search ? '&' : '?') + '_cv=2');
  let res = await cache.match(key);
  if (!res) {
    let up, buf;
    for (let a = 0; a < 3; a++) {   // 빈 응답은 최대 3번 다시 요청, 캐시하지 않음
      up = await fetch(t.toString(), { headers: { 'User-Agent': 'ecozm-proxy' } });
      buf = await up.arrayBuffer();
      if (up.ok && buf.byteLength > 0) break;
      await new Promise(r => setTimeout(r, 400 * (a + 1)));
    }
    if (!(up.ok && buf.byteLength > 0)) return new Response('empty upstream', { status: 502 });
    res = new Response(buf, up);
    res.headers.set('Cache-Control', 'public, max-age=86400');
    ctx.waitUntil(cache.put(key, res.clone()));
  }
  return new Response(res.body, res);
}

export default {
  async fetch(request, env, ctx) {
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const allow = String(env.ALLOW_IPS || '').split(/[\s,]+/).filter(Boolean);
    const ok = allow.some(a => (a.endsWith('*') ? ip.startsWith(a.slice(0, -1)) : a === ip));
    if (!ok) return denied(ip);
    const u = new URL(request.url);
    if (u.pathname === '/px/names') return names(request, env, u);
    if (u.pathname === '/px' || u.pathname === '/px/') return relay(request, ctx, u);
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  },
};