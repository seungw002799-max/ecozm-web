// Cloudflare Pages 전용 문지기: 허용한 IP(회사 네트워크)에서만 사이트 파일을 내려준다.
// 허용 IP 는 Cloudflare Pages 설정 > 환경 변수 ALLOW_IPS 에 쉼표로 적는다 (예: 221.149.123.124, 1.2.3.*).
// GitHub Pages 에서는 이 파일이 쓰이지 않는다.
export default {
  async fetch(request, env) {
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const allow = String(env.ALLOW_IPS || '').split(/[\s,]+/).filter(Boolean);
    const ok = allow.some(a => (a.endsWith('*') ? ip.startsWith(a.slice(0, -1)) : a === ip));
    if (!ok) {
      const safe = ip.replace(/[^0-9a-fA-F:.]/g, '');
      const html = '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>접속 제한</title>'
        + '<body style="font-family:sans-serif;background:#fff;color:#222;padding:40px;line-height:1.7">'
        + '<h2>접속이 허용되지 않은 네트워크입니다</h2><p>회사 네트워크에서 접속해 주세요.</p>'
        + '<p style="color:#666">지금 접속한 주소: <b>' + safe + '</b><br>회사에서 접속했는데 이 화면이 보이면 위 주소를 관리자에게 알려 주세요.</p></body>';
      return new Response(html, { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  },
};
