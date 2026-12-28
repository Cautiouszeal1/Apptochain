// The private team area. It has no fixed address: it opens only at the secret address the owner was given,
// and every other address gets the site's normal "page not found". Behind it: the dashboard, then the scanner and report tool.
// Settings in Vercel: TEAM_PASSWORD (at least 10 characters). TEAM_PATH (optional) replaces the secret address with a new one.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { ready, session, isTeam, cookie, same, tooMany, fromThisSite, readBody } = require('./_shared');
// Only a fingerprint of the secret address is kept here, so reading this code does not reveal it.
const GATE = '98b4a4f49ed1c3cba148b325a74b527fedd71732a4a31071360e51755137649b';
const fp = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const isGate = slug => { slug = String(slug || ''); if (!/^[A-Za-z0-9]{20,40}$/.test(slug)) return false; const own = String(process.env.TEAM_PATH || ''); return /^[A-Za-z0-9]{20,40}$/.test(own) ? same(slug, own) : same(fp(slug), GATE); };
let missing = null;
const notFound = res => { if (missing === null) { try { missing = fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8'); } catch (e) { missing = '<!DOCTYPE html><title>Page not found</title><h1>Page not found</h1>'; } } res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.status(404).send(missing); };

const FILES = { 'dash.css': 'text/css', 'dash.js': 'text/javascript', 'edit.js': 'text/javascript', 'edit.css': 'text/css', 'editpack.js': 'text/javascript', 'tool.css': 'text/css', 'pdf.js': 'text/javascript', 'engine.js': 'text/javascript', 'library.js': 'text/javascript', 'appscan.js': 'text/javascript', 'applibrary.js': 'text/javascript', 'examples.js': 'text/javascript', 'report.js': 'text/javascript', 'reader.js': 'text/javascript', 'app.js': 'text/javascript' };
const read = f => fs.readFileSync(path.join(__dirname, '_tool', f), 'utf8');

const door = (base, message) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Apptochain team</title><style>
:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#14161a;color:#fff;font:16px/1.5 system-ui,sans-serif}main{width:min(380px,calc(100vw - 40px))}h1{margin:22px 0 6px;font-size:30px;line-height:1.1}p{margin:0 0 18px;color:#b9c0ca}label{display:block;font-weight:600;margin-bottom:6px}input{box-sizing:border-box;width:100%;min-height:48px;padding:10px 12px;border:1.5px solid #5b636f;border-radius:8px;background:#0c0d10;color:#fff;font:16px system-ui,sans-serif}button{margin-top:14px;width:100%;min-height:48px;border:0;border-radius:9px;background:#f3ba2f;color:#1a1405;font:700 16px system-ui,sans-serif;cursor:pointer}.no{color:#ffb3bd;font-weight:600}a{color:#fff}:focus-visible{outline:3px solid #fff;outline-offset:2px}</style></head><body><main>
<svg width="44" height="44" viewBox="430 218 1110 1110" aria-hidden="true"><rect x="430" y="218" width="1110" height="1110" rx="270" fill="#f3ba2f"/><path d="M1285 630V478Q1285 467 1272 466C1130 452 1045 433 975 386Q970 382 965 386C895 433 810 452 664 466Q651 467 651 480V690C651 940 800 1070 962 1159Q970 1166 978 1159C1120 1085 1220 980 1262 861" stroke="#14161a" stroke-width="46" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M935 533H1003L1128 850L1298 669L1331 692L1114 929H1101L1049 810H892L847 929H779ZM970 608L912 758H1028Z" fill="#14161a" stroke="#14161a" stroke-width="10" fill-rule="evenodd"/></svg>
<h1>Team sign-in</h1>${ready() ? `<p>For the Apptochain team only.</p><form method="post" action="${base}"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus>${message ? `<p class="no" role="alert" style="margin:12px 0 0">${message}</p>` : ''}<button>Sign in</button></form>` : '<p>This area isn’t set up yet. In Vercel, add a setting named TEAM_PASSWORD with at least 10 characters, then redeploy.</p>'}
</main></body></html>`;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const page = (status, html) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.status(status).send(html); };
  const file = String(req.query.file || ''), slug = String(req.query.slug || '');
  // Status and the tool's files need a signed-in team member. Everyone else is told the page does not exist.
  if (file === 'status') return isTeam(req) ? res.status(200).json({ live: true, ai: !!process.env.ANTHROPIC_API_KEY && process.env.AI_REVIEW !== 'off', model: process.env.AI_MODEL || 'claude-opus-5-5', publish: !!(process.env.GITHUB_TOKEN && process.env.GITHUB_REPO) }) : notFound(res);
  if (!isGate(slug)) return notFound(res);
  const base = '/' + slug;
  if (req.method === 'POST') {
    if (!ready()) return page(503, door(base));
    if (!fromThisSite(req)) return page(403, door(base, 'Please sign in from this page.'));
    const b = readBody(req) || Object.fromEntries(new URLSearchParams(typeof req.body === 'string' ? req.body : ''));
    if (b.leave) { res.setHeader('Set-Cookie', cookie('')); res.setHeader('Location', '/'); return res.status(303).end(); }
    if (tooMany(req, 'sign-in', 8, 900000, true)) return page(429, door(base, 'Too many tries. Wait 15 minutes.'));
    if (!same(String(b.password || ''), process.env.TEAM_PASSWORD)) { tooMany(req, 'sign-in', 8, 900000); await new Promise(r => setTimeout(r, 600)); return page(401, door(base, 'That password isn’t right.')); }
    res.setHeader('Set-Cookie', cookie(session())); res.setHeader('Location', base); return res.status(303).end();
  }
  if (req.method !== 'GET') return notFound(res);
  if (file) {
    if (!isTeam(req) || !Object.hasOwn(FILES, file)) return notFound(res);
    res.setHeader('Content-Type', FILES[file] + '; charset=utf-8'); return res.status(200).send(read(file));
  }
  if (!isTeam(req)) return page(ready() ? 401 : 503, door(base));
  const html = read(req.query.view === 'tool' ? 'tool.html' : req.query.view === 'edit' ? 'edit.html' : 'dash.html');
  return page(200, html.replace(/(src|href)="([a-z]+\.(?:js|css))"/g, '$1="' + base + '/$2"').replace(/action="\/team"/g, 'action="' + base + '"').replace(/__BASE__/g, base));
};
