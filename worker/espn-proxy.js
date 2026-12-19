// Cloudflare Worker: forwards one ESPN league read, with the caller's cookies, and returns ESPN's JSON.
// Stateless. Nothing is logged or stored: no console calls, no KV, no cache. The cookies exist only in this request.
// Only GETs to ESPN's league read endpoint are made, so the Worker can't be used to reach anything else.
//
// Deploy: Cloudflare dashboard -> Workers -> Create -> paste this file. Set ALLOWED_ORIGIN (a Worker variable) to the
// site's origin, e.g. https://calverrd.github.io, so only the site's pages can call it from a browser. Without it, the
// Worker refuses everything.

const ESPN = 'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons';
const OK_VIEWS = new Set(['mSettings', 'mTeam', 'mRoster', 'mMatchup', 'mDraftDetail', 'mMatchupScore', 'mScoreboard']);

export default {
  async fetch(request, env) {
    const origin = (env && env.ALLOWED_ORIGIN) || '';
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'vary': 'origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return new Response('POST only', { status: 405, headers: cors });
    // fails closed: with ALLOWED_ORIGIN unset, every request is refused (a forgotten setting can't make an open proxy)
    if (!origin || request.headers.get('origin') !== origin) return new Response('origin not allowed', { status: 403, headers: cors });

    let b;
    try { b = await request.json(); } catch { return new Response('bad JSON', { status: 400, headers: cors }); }
    const leagueId = String(b.leagueId || ''), season = String(b.season || '');
    const views = (Array.isArray(b.views) ? b.views : []).filter(v => OK_VIEWS.has(v));
    if (!/^\d{1,12}$/.test(leagueId) || !/^20\d\d$/.test(season) || !views.length) return new Response('bad request', { status: 400, headers: cors });

    // optional: one scoring week (a past week's lineups), 1-25
    const sp = b.scoringPeriodId == null ? '' : String(b.scoringPeriodId);
    if (sp && !/^([1-9]|1\d|2[0-5])$/.test(sp)) return new Response('bad request', { status: 400, headers: cors });
    const url = `${ESPN}/${season}/segments/0/leagues/${leagueId}?` + views.map(v => `view=${v}`).join('&') + (sp ? `&scoringPeriodId=${sp}` : '');
    const headers = { accept: 'application/json' };
    const s2 = typeof b.espn_s2 === 'string' ? b.espn_s2 : '', swid = typeof b.swid === 'string' ? b.swid : '';
    // cookie values can't carry ; or line breaks into the header
    if (s2 || swid) {
      if (/[;\r\n]/.test(s2 + swid)) return new Response('bad cookie', { status: 400, headers: cors });
      headers.cookie = `espn_s2=${s2}; SWID=${swid}`;
    }
    const r = await fetch(url, { headers, redirect: 'manual', cf: { cacheTtl: 0, cacheEverything: false } });
    if (r.status >= 300 && r.status < 400) return new Response('ESPN asked for a sign-in: check the cookies', { status: 401, headers: cors });
    return new Response(r.body, { status: r.status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
};
