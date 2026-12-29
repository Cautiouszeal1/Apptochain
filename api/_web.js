// Live website checks. They only read: plain GET requests, a few small files, no forms, no logins, no load.
// They run only after the site's owner has proved control with a file or a DNS record, and only against public addresses.
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');

const VERSION = 'apptochain-web 1.0';
const UA = 'Apptochain-Security-Check/1.0 (+https://www.apptochain.online; owner-approved, read-only)';
const PROOF_FILE = '/.well-known/apptochain-verify.txt', PROOF_DNS = '_apptochain';

// A hostname we are willing to look up: letters, digits, hyphens and dots, with a real-looking top-level part. No IPs, no ports.
function cleanHost(h) {
  h = String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (h.length > 253 || net.isIP(h) || !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(h)) return '';
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion)$/.test(h)) return '';
  return h;
}
// Private, shared, loopback, link-local and other non-public ranges. Requests to these are refused.
function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:')) return isPrivate(x.slice(7));
  return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff') || x.startsWith('64:ff9b') || x.startsWith('2001:db8');
}
async function publicHost(host, lookup) {
  const list = await (lookup || dns.lookup)(host, { all: true, verbatim: true });
  if (!list.length) throw new Error('no_address');
  if (list.some(a => isPrivate(a.address))) throw new Error('private_address');
  return list.map(a => a.address);
}

// The proof value is tied to the host and the team's secret, so it can't be guessed or reused for another site.
const proofValue = (host, secret) => 'apptochain-verify=' + crypto.createHmac('sha256', 'apptochain site proof|' + secret).update(host).digest('hex').slice(0, 32);

function make(opts) {
  const fetchFn = (opts && opts.fetch) || fetch, lookup = opts && opts.lookup, budget = { left: 30 };
  // One GET, no automatic redirects, a time limit and a size limit. The host is checked again before every request.
  async function get(url, headers, maxBytes) {
    if (budget.left-- <= 0) throw new Error('request_budget');
    const u = new URL(url); if (!/^https?:$/.test(u.protocol) || u.port || u.username) throw new Error('bad_url');
    await publicHost(u.hostname, lookup);
    const c = new AbortController(), t = setTimeout(() => c.abort(), 7000), max = maxBytes || 300000, parts = [];
    try {
      const r = await fetchFn(u.href, { method: 'GET', redirect: 'manual', headers: { 'user-agent': UA, accept: '*/*', ...(headers || {}) }, signal: c.signal });
      let size = 0;
      if (r.body && typeof r.body[Symbol.asyncIterator] === 'function') { for await (const p of r.body) { size += p.length; parts.push(Buffer.from(p)); if (size >= max) break; } }
      else if (r.text) { const s = await r.text(); parts.push(Buffer.from(s.slice(0, max))); }
      const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : (h['set-cookie'] ? [h['set-cookie']] : []);
      return { status: r.status, headers: h, cookies, body: Buffer.concat(parts).toString('utf8').slice(0, max), url: u.href };
    } catch (e) { throw e.name === 'AbortError' ? new Error('timeout') : e; } finally { clearTimeout(t); }
  }
  // Follows at most three redirects, and only within the same site (the host itself or its www twin).
  async function follow(url, headers) {
    let r, at = url; const start = new URL(url).hostname.replace(/^www\./, '');
    for (let i = 0; i < 4; i++) {
      r = await get(at, headers);
      if (![301, 302, 303, 307, 308].includes(r.status) || !r.headers.location) return r;
      const next = new URL(r.headers.location, at); if (next.hostname.replace(/^www\./, '') !== start) { r.offsite = next.href; return r; }
      at = next.href;
    }
    return r;
  }

  async function checkProof(host, secret) {
    const want = proofValue(host, secret), out = { file: false, dns: false };
    try { const r = await get('https://' + host + PROOF_FILE, {}, 2000); out.file = r.status === 200 && r.body.split(/\r?\n/).some(l => l.trim() === want); } catch (e) { out.fileError = e.message; }
    if (!out.file) {
      try {
        const r = await fetchFn('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(PROOF_DNS + '.' + host) + '&type=TXT', { headers: { accept: 'application/dns-json' } });
        const j = await r.json(); out.dns = Array.isArray(j.Answer) && j.Answer.some(a => String(a.data || '').replace(/^"|"$/g, '').replace(/"\s*"/g, '') === want);
      } catch (e) { out.dnsError = e.message; }
    }
    return { ok: out.file || out.dns, method: out.file ? 'file' : out.dns ? 'dns' : '', ...out };
  }

  async function run(host) {
    const started = Date.now(), checks = [], add = (id, name, state, extra) => checks.push({ id, name, state, ...(extra || {}) });
    let home;
    try { home = await follow('https://' + host + '/'); } catch (e) { add('https', 'The site answers over HTTPS', 'failed', { sev: 'high', evidence: 'No answer over HTTPS: ' + e.message + '.', fix: 'Serve the site over HTTPS with a valid certificate.' }); }
    if (home) {
      if (home.offsite) add('https', 'The site answers over HTTPS', 'skipped', { evidence: 'The home page sends visitors to another site (' + home.offsite.slice(0, 120) + '), so the checks below were not run on it.' });
      else if (home.status >= 500) add('https', 'The site answers over HTTPS', 'failed', { sev: 'medium', evidence: 'The home page answered with status ' + home.status + '.', fix: 'Fix the server error.' });
      else add('https', 'The site answers over HTTPS', 'passed', { evidence: 'Status ' + home.status + ' at ' + home.url + '.' });
    }
    const ok = home && !home.offsite && home.status < 500, H = ok ? home.headers : {};
    // Plain HTTP should move visitors to HTTPS.
    try {
      const r = await get('http://' + host + '/');
      const loc = r.headers.location || '';
      if ([301, 302, 307, 308].includes(r.status) && /^https:\/\//i.test(loc)) add('redirect', 'Plain HTTP moves visitors to HTTPS', 'passed', { evidence: 'Status ' + r.status + ' to ' + loc.slice(0, 120) + '.' });
      else add('redirect', 'Plain HTTP moves visitors to HTTPS', 'failed', { sev: 'medium', evidence: 'http:// answered with status ' + r.status + (loc ? ' to ' + loc.slice(0, 120) : '') + '.', fix: 'Send every plain HTTP request to the HTTPS address with a 301 or 308.' });
    } catch (e) { add('redirect', 'Plain HTTP moves visitors to HTTPS', 'skipped', { evidence: 'Plain HTTP could not be reached (' + e.message + '). Many sites close port 80; that is fine.' }); }
    if (!ok) { ['hsts', 'csp', 'nosniff', 'frames', 'referrer', 'permissions', 'banner', 'cookies', 'cors', 'scripts'].forEach(id => add(id, NAMES[id], 'skipped', { evidence: 'The home page could not be read, so this was not checked.' })); }
    else {
      const hsts = H['strict-transport-security'] || '', age = Number((/max-age=(\d+)/i.exec(hsts) || [])[1] || 0);
      add('hsts', NAMES.hsts, age >= 15552000 ? 'passed' : 'failed', age >= 15552000 ? { evidence: hsts } : { sev: 'low', evidence: hsts ? 'max-age is only ' + age + ' seconds.' : 'No Strict-Transport-Security header.', fix: 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains.' });
      const csp = H['content-security-policy'] || '';
      if (!csp) add('csp', NAMES.csp, 'failed', { sev: 'low', evidence: 'No Content-Security-Policy header.', fix: 'Add a Content-Security-Policy that allows only the scripts the site needs.' });
      else { const script = (/(?:^|;)\s*script-src([^;]*)/.exec(csp) || /(?:^|;)\s*default-src([^;]*)/.exec(csp) || [])[1] || ''; const weak = /'unsafe-inline'|'unsafe-eval'|\s\*(\s|$)/.test(script) || !script; add('csp', NAMES.csp, weak ? 'failed' : 'passed', weak ? { sev: 'low', evidence: script ? 'Scripts are allowed with: ' + script.trim().slice(0, 160) + '.' : 'The policy sets no script-src or default-src.', fix: 'Remove unsafe-inline, unsafe-eval and * from script-src.' } : { evidence: csp.slice(0, 200) }); }
      add('nosniff', NAMES.nosniff, /nosniff/i.test(H['x-content-type-options'] || '') ? 'passed' : 'failed', /nosniff/i.test(H['x-content-type-options'] || '') ? { evidence: 'X-Content-Type-Options: nosniff' } : { sev: 'low', evidence: 'No X-Content-Type-Options: nosniff.', fix: 'Send X-Content-Type-Options: nosniff.' });
      const framed = /frame-ancestors/i.test(csp) || /deny|sameorigin/i.test(H['x-frame-options'] || '');
      add('frames', NAMES.frames, framed ? 'passed' : 'failed', framed ? { evidence: (H['x-frame-options'] ? 'X-Frame-Options: ' + H['x-frame-options'] : 'CSP frame-ancestors') } : { sev: 'low', evidence: 'Neither X-Frame-Options nor CSP frame-ancestors is set, so other sites can show this page in a frame.', fix: "Send X-Frame-Options: DENY or CSP frame-ancestors 'none'." });
      add('referrer', NAMES.referrer, H['referrer-policy'] ? 'passed' : 'failed', H['referrer-policy'] ? { evidence: 'Referrer-Policy: ' + H['referrer-policy'] } : { sev: 'info', evidence: 'No Referrer-Policy header.', fix: 'Send Referrer-Policy: strict-origin-when-cross-origin.' });
      add('permissions', NAMES.permissions, H['permissions-policy'] ? 'passed' : 'failed', H['permissions-policy'] ? { evidence: 'Permissions-Policy is set.' } : { sev: 'info', evidence: 'No Permissions-Policy header.', fix: 'Turn off browser features the site does not use, such as camera and microphone.' });
      const banner = [H.server, H['x-powered-by'], H['x-aspnet-version']].filter(Boolean).join(', ');
      add('banner', NAMES.banner, /\d/.test(banner) ? 'failed' : 'passed', /\d/.test(banner) ? { sev: 'info', evidence: 'The server names its software and version: ' + banner.slice(0, 120) + '.', fix: 'Hide version numbers in Server and X-Powered-By.' } : { evidence: banner ? 'Software is named without a version: ' + banner.slice(0, 80) + '.' : 'No software version is shown.' });
      if (!home.cookies.length) add('cookies', NAMES.cookies, 'skipped', { evidence: 'The home page set no cookies.' });
      else { const weak = home.cookies.filter(c => !/;\s*secure/i.test(c) || !/;\s*httponly/i.test(c) || !/;\s*samesite=/i.test(c)).map(c => c.split('=')[0].trim()); add('cookies', NAMES.cookies, weak.length ? 'failed' : 'passed', weak.length ? { sev: 'low', evidence: 'Cookies missing Secure, HttpOnly or SameSite: ' + weak.slice(0, 8).join(', ') + '. A cookie that scripts must read may need to skip HttpOnly.', fix: 'Set Secure, HttpOnly and SameSite on session cookies.' } : { evidence: home.cookies.length + ' cookie(s), all with Secure, HttpOnly and SameSite.' }); }
      try {
        const origin = 'https://cors-check.apptochain.invalid', r = await get(home.url, { origin }, 4000), allow = r.headers['access-control-allow-origin'] || '', cred = /true/i.test(r.headers['access-control-allow-credentials'] || '');
        if (allow === origin && cred) add('cors', NAMES.cors, 'failed', { sev: 'high', evidence: 'The site echoed an unknown origin and allowed credentials.', fix: 'Allow only your own origins, and never echo the Origin header when credentials are allowed.' });
        else if (allow === origin || allow === '*') add('cors', NAMES.cors, 'failed', { sev: allow === '*' ? 'info' : 'low', evidence: allow === '*' ? 'Access-Control-Allow-Origin: * on the home page (no credentials). Fine for public content.' : 'The site echoed an unknown origin.', fix: 'Allow only the origins that need access.' });
        else add('cors', NAMES.cors, 'passed', { evidence: allow ? 'Allowed origin: ' + allow.slice(0, 80) : 'No cross-origin access is granted to an unknown site.' });
      } catch (e) { add('cors', NAMES.cors, 'error', { evidence: 'The check could not run: ' + e.message + '.' }); }
      const html = /html/i.test(H['content-type'] || '') ? home.body : '';
      if (!html) add('scripts', NAMES.scripts, 'skipped', { evidence: 'The home page is not HTML.' });
      else {
        const tags = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)], outside = tags.filter(t => { try { return new URL(t[1], home.url).hostname !== new URL(home.url).hostname; } catch (e) { return false; } }), bare = outside.filter(t => !/\bintegrity\s*=/i.test(t[0])), plain = tags.filter(t => /^http:\/\//i.test(t[1]));
        if (plain.length) add('scripts', NAMES.scripts, 'failed', { sev: 'medium', evidence: 'Scripts loaded over plain HTTP: ' + plain.slice(0, 4).map(t => t[1].slice(0, 80)).join(', ') + '.', fix: 'Load every script over HTTPS.' });
        else add('scripts', NAMES.scripts, bare.length ? 'failed' : 'passed', bare.length ? { sev: 'low', evidence: bare.length + ' script(s) from other sites without an integrity check: ' + bare.slice(0, 4).map(t => t[1].slice(0, 80)).join(', ') + '. Changing scripts such as analytics can’t be pinned this way.', fix: 'Add integrity and crossorigin to fixed third-party scripts, or host them yourself.' } : { evidence: tags.length + ' script tag(s); ' + outside.length + ' from other sites, all pinned with integrity.' });
      }
    }
    // Files that should never be public. Each is only reported if its content looks like the real thing, to avoid false alarms from catch-all pages.
    const files = [['/.env', /^\s*[A-Z_][A-Z0-9_]*\s*=/m, 'critical', 'A .env file is public. It usually holds passwords and API keys.'], ['/.git/HEAD', /^ref: refs\//, 'high', 'The .git folder is public. The site’s source code and history can be downloaded.'], ['/.git/config', /\[core\]/, 'high', 'The .git folder is public.'], ['/.npmrc', /_authToken|registry=/, 'high', 'An .npmrc file is public and may hold a package token.'], ['/.DS_Store', /^\x00\x00\x00\x01Bud1/, 'low', 'A .DS_Store file is public and lists folder contents.'], ['/server-status', /Apache Server Status/i, 'medium', 'The Apache status page is public.'], ['/phpinfo.php', /<title>phpinfo\(\)/i, 'medium', 'phpinfo() is public and shows server settings.']];
    const found = [];
    await Promise.all(files.map(async ([path, looks, sev, what]) => { try { const r = await get('https://' + host + path, {}, 4096); if (r.status === 200 && looks.test(r.body)) found.push({ path, sev, what }); } catch (e) { /* unreachable is not exposure */ } }));
    const worst = found.sort((a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.sev) - ['critical', 'high', 'medium', 'low'].indexOf(b.sev));
    add('files', NAMES.files, worst.length ? 'failed' : 'passed', worst.length ? { sev: worst[0].sev, evidence: worst.map(f => f.path + ': ' + f.what).join(' '), fix: 'Remove these files from the public site and change any secret they held.' } : { evidence: 'None of ' + files.map(f => f[0]).join(', ') + ' was served with real content.' });
    try { const r = await get('https://' + host + '/.well-known/security.txt', {}, 8000); const ok2 = r.status === 200 && /^contact:/im.test(r.body); add('securitytxt', NAMES.securitytxt, ok2 ? 'passed' : 'failed', ok2 ? { evidence: 'security.txt names a contact.' } : { sev: 'info', evidence: 'No /.well-known/security.txt with a Contact line.', fix: 'Publish security.txt so people who find a weakness know whom to tell.' }); } catch (e) { add('securitytxt', NAMES.securitytxt, 'error', { evidence: 'Could not be read: ' + e.message + '.' }); }
    add('tls', 'Certificate and TLS settings', 'skipped', { evidence: 'This check can’t see certificate details or TLS versions. Use a dedicated TLS test for that.' });
    return { host, version: VERSION, startedAt: started, finishedAt: Date.now(), checks, requests: 30 - budget.left };
  }
  return { get, follow, checkProof, run };
}
const NAMES = { hsts: 'HTTPS is enforced in browsers (HSTS)', csp: 'A content security policy limits scripts', nosniff: 'Browsers are told not to guess file types', frames: 'Other sites can’t frame the page', referrer: 'A referrer policy is set', permissions: 'Unused browser features are turned off', banner: 'The server hides its software version', cookies: 'Cookies are protected', cors: 'Other sites can’t read answers with the visitor’s login', scripts: 'Scripts from other sites are pinned', files: 'Secret and internal files are not public', securitytxt: 'A security contact is published' };

module.exports = { make, cleanHost, isPrivate, publicHost, proofValue, PROOF_FILE, PROOF_DNS, VERSION, NAMES };
