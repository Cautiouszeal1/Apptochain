// /api/lookup?what=repo&repo=owner/name
// Downloads a public GitHub project once, as GitHub packs it, and returns the files the scanners can read.
const zlib = require('zlib');
const { getBytes } = require('../_shared');

const READ = /\.(sol|m?js|cjs|jsx|tsx?|mts|html?|vue|svelte)$|(^|\/)\.env(\.[\w.-]+)?$|(^|\/)(package|package-lock|vercel|firebase)\.json$|(^|\/)(netlify\.toml|_headers)$/i;
const SKIP = [[/(^|\/)(node_modules|bower_components|\.git|\.next|dist|build|out|artifacts|cache|coverage|typechain(-types)?|broadcast)\//i, 'made or downloaded by tools'], [/(^|\/)lib\/[^/]+\//i, 'outside library'], [/(^|\/)(tests?|__tests__|mocks?|fixtures?|examples?)\//i, 'tests and examples'], [/\.(t\.sol|s\.sol|test\.\w+|spec\.\w+|min\.js|d\.ts|bundle\.js)$/i, 'tests and examples']];

function untar(buf) {
  const files = []; let i = 0, name = '', commit = ''; const str = (a, n) => { const e = buf.indexOf(0, a); return buf.toString('utf8', a, e < 0 || e > a + n ? a + n : e); };
  while (i + 512 <= buf.length) {
    if (buf[i] === 0) break;
    const size = parseInt(str(i + 124, 12).trim() || '0', 8) || 0, type = String.fromCharCode(buf[i + 156] || 48), at = i + 512, prefix = str(i + 345, 155);
    if (type === 'g' || type === 'x') { const t = buf.toString('utf8', at, at + size), c = /\d+ comment=([0-9a-f]{40})/.exec(t), p = /\d+ path=([^\n]+)\n/.exec(t); if (c) commit = c[1]; if (type === 'x' && p) name = p[1]; }
    else if (type === 'L') name = str(at, size);
    else { if (type === '0' || type === '\0') files.push({ name: name || (prefix ? prefix + '/' : '') + str(i, 100), at, size }); name = ''; }
    i = at + Math.ceil(size / 512) * 512;
  }
  return { files, commit };
}

module.exports = async (req, res) => {
  const raw = String(req.query.repo || '').trim();
  const m = /^(?:https?:\/\/(?:www\.)?github\.com\/)?([\w.-]{1,39})\/([\w.-]{1,100}?)(?:\.git)?(?:[/?#].*)?$/.exec(raw.replace(/@[\w./-]+$/, ''));
  if (!m || /^\.+$/.test(m[2])) return res.status(400).json({ error: 'bad_repo' });
  // A branch, tag or commit can be chosen: github.com/owner/project/tree/<ref>, /commit/<sha>, or owner/project@<ref>
  const pick = /\/(?:tree|commit)\/([\w./-]{1,120})/.exec(raw) || /@([\w./-]{1,120})$/.exec(raw), ref = pick ? pick[1].replace(/\/+$/, '') : '';
  if (ref && (/\.\./.test(ref) || !/^[\w][\w./-]*$/.test(ref))) return res.status(400).json({ error: 'bad_repo' });
  // Private projects open with a GitHub key set in Vercel: GITHUB_SCAN_TOKEN (read-only), or else GITHUB_TOKEN.
  const key = process.env.GITHUB_SCAN_TOKEN || process.env.GITHUB_TOKEN || '';
  const down = async withKey => withKey
    ? getBytes(`https://api.github.com/repos/${m[1]}/${m[2]}/tarball${ref ? '/' + ref.split('/').map(encodeURIComponent).join('/') : ''}`, { redirect: 'follow', headers: { authorization: 'Bearer ' + key, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'apptochain' } }, 25000, 60e6)
    : getBytes(`https://codeload.github.com/${m[1]}/${m[2]}/tar.gz/${ref ? ref.split('/').map(encodeURIComponent).join('/') : 'HEAD'}`, { redirect: 'follow' }, 25000, 60e6);
  let r;
  try { r = await down(false); if (r.status === 404 && key) r = await down(true); } catch (e) { return res.status(/large/.test(e.message) ? 413 : 502).json({ error: /large/.test(e.message) ? 'too_large' : 'lookup_failed' }); }
  if (r.status === 404 || r.status === 401 || r.status === 403) return res.status(404).json({ error: key ? 'no_repo_key' : 'no_repo' });
  if (!r.ok) return res.status(502).json({ error: 'lookup_failed' });
  let all; try { all = zlib.gunzipSync(r.data, { maxOutputLength: 250e6 }); } catch (e) { return res.status(413).json({ error: 'too_large' }); }
  const { files, commit } = untar(all), out = [], inventory = []; let total = 0;
  files.forEach(f => {
    const name = f.name.replace(/^[^/]+\//, ''); if (!name) return;
    let state = 'Read'; const skip = SKIP.find(([rx]) => rx.test(name));
    if (skip) state = 'Left out: ' + skip[1]; else if (!READ.test(name)) state = 'Listed only'; else if (f.size > 600000) state = 'Left out: too large'; else if (total + f.size > 2.6e6 || out.length >= 300) state = 'Left out: over the size limit';
    if (state === 'Listed only' && /\.json$/i.test(name) && f.size < 600000) { // Solidity packed for the compiler
      try { const j = JSON.parse(all.toString('utf8', f.at, f.at + f.size)); if (j && j.language === 'Solidity' && j.sources) { const inner = Object.entries(j.sources).filter(([, v]) => v && typeof v.content === 'string').slice(0, 200); if (inner.length && total + f.size < 2.6e6) { inner.forEach(([k, v]) => out.push({ name: name + ':' + (/\.sol$/i.test(k) ? k : k + '.sol'), text: v.content })); total += f.size; state = 'Read'; } } } catch (e) { /* ordinary JSON */ }
    } else if (state === 'Read') { const text = all.toString('utf8', f.at, f.at + f.size); if (text.includes('\0')) state = 'Listed only'; else { out.push({ name, text }); total += f.size; } }
    inventory.push({ name, size: f.size, state });
  });
  if (!out.length) return res.status(422).json({ error: 'no_code' });
  return res.status(200).json({ repo: m[1] + '/' + m[2], commit, files: out, inventory: inventory.slice(0, 1500), count: inventory.length });
};
