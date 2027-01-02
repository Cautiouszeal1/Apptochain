// Tests for the live website checks, the proof step and the scan history. Everything runs against fakes: no real site, DNS or database is used.
const assert = require('assert');
const dns = require('dns').promises;
const W = require('../api/_web');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } };

// A fake internet: hosts map to IPs, and URLs map to answers.
function fakeNet(sites, ips) {
  const lookup = async h => { const ip = ips[h]; if (!ip) { const e = new Error('ENOTFOUND'); throw e; } return [{ address: ip, family: ip.includes(':') ? 6 : 4 }]; };
  const seen = [];
  const fetchFn = async (url, o) => {
    seen.push({ url, o });
    if (url.startsWith('https://cloudflare-dns.com/')) { const name = decodeURIComponent(/name=([^&]+)/.exec(url)[1]); const v = sites['dns:' + name]; return { json: async () => ({ Answer: v ? [{ data: '"' + v + '"' }] : [] }) }; }
    const a = sites[url] || sites['*' + new URL(url).hostname] || { status: 404, body: 'not found', headers: { 'content-type': 'text/html' } };
    const h = new Map(Object.entries(a.headers || {}));
    return { status: a.status, headers: { forEach: f => h.forEach((v, k) => f(v, k)), get: k => h.get(k), getSetCookie: () => a.cookies || [] }, body: (async function* () { yield Buffer.from(a.body || ''); })() };
  };
  return { lookup, fetch: fetchFn, seen };
}
const GOOD_HEADERS = { 'content-type': 'text/html', 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'self'; script-src 'self'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()', server: 'nginx' };

(async () => {
  await t('host cleaning accepts real names and refuses IPs, ports and private names', () => {
    assert.equal(W.cleanHost('https://Example.org/path?x'), 'example.org');
    assert.equal(W.cleanHost('sub.shop.co.uk'), 'sub.shop.co.uk');
    for (const bad of ['127.0.0.1', '10.0.0.1', 'localhost', 'printer.local', '[::1]', 'a', 'x.internal', 'site.test', 'exa mple.com', '', 'http://169.254.169.254/', 'example.com:8080x']) assert.equal(W.cleanHost(bad), '', bad);
  });
  await t('private and special addresses are recognised', () => {
    for (const ip of ['10.1.2.3', '127.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '224.0.0.1']) assert.ok(W.isPrivate(ip), ip);
    for (const ip of ['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700::1111']) assert.ok(!W.isPrivate(ip), ip);
  });
  await t('the proof value depends on the host and the secret', () => {
    assert.notEqual(W.proofValue('a.com', 's1'), W.proofValue('b.com', 's1'));
    assert.notEqual(W.proofValue('a.com', 's1'), W.proofValue('a.com', 's2'));
    assert.match(W.proofValue('a.com', 's1'), /^apptochain-verify=[0-9a-f]{32}$/);
  });
  const secret = 'team-secret-123456', host = 'good.example.org', proof = W.proofValue(host, secret);
  await t('proof by file is accepted, a wrong value is refused', async () => {
    const n = fakeNet({ ['https://' + host + W.PROOF_FILE]: { status: 200, body: 'hello\n' + proof + '\n' } }, { [host]: '93.184.216.34' });
    assert.equal((await W.make(n).checkProof(host, secret)).method, 'file');
    const n2 = fakeNet({ ['https://' + host + W.PROOF_FILE]: { status: 200, body: W.proofValue('other.org', secret) } }, { [host]: '93.184.216.34' });
    assert.equal((await W.make(n2).checkProof(host, secret)).ok, false);
  });
  await t('proof by DNS TXT is accepted', async () => {
    const n = fakeNet({ ['dns:_apptochain.' + host]: proof }, { [host]: '93.184.216.34' });
    assert.equal((await W.make(n).checkProof(host, secret)).method, 'dns');
  });
  await t('a well-configured site passes the header checks and nothing is reported as exposed', async () => {
    const n = fakeNet({ ['https://' + host + '/']: { status: 200, headers: GOOD_HEADERS, body: '<html><script src="/app.js"></script></html>' }, ['http://' + host + '/']: { status: 308, headers: { location: 'https://' + host + '/' } }, ['https://' + host + '/.well-known/security.txt']: { status: 200, body: 'Contact: mailto:sec@good.example.org' } }, { [host]: '93.184.216.34' });
    const r = await W.make(n).run(host), by = Object.fromEntries(r.checks.map(c => [c.id, c]));
    for (const id of ['https', 'redirect', 'hsts', 'csp', 'nosniff', 'frames', 'referrer', 'permissions', 'banner', 'cors', 'scripts', 'files', 'securitytxt']) assert.equal(by[id].state, 'passed', id + ': ' + by[id].evidence);
    assert.equal(by.cookies.state, 'skipped'); assert.equal(by.tls.state, 'skipped');
    assert.ok(n.seen.every(s => !s.o || !s.o.method || s.o.method === 'GET'), 'only GET requests');
  });
  await t('a weak site fails with evidence: no headers, open .env, echoed CORS with credentials, unpinned scripts, weak cookies', async () => {
    const bad = 'weak.example.org', n = fakeNet({
      ['https://' + bad + '/']: { status: 200, headers: { 'content-type': 'text/html', server: 'Apache/2.4.1', 'access-control-allow-origin': 'https://cors-check.apptochain.invalid', 'access-control-allow-credentials': 'true' }, cookies: ['sid=abc; Path=/'], body: '<script src="https://cdn.other.net/x.js"></script>' },
      ['http://' + bad + '/']: { status: 200, headers: {} }, ['https://' + bad + '/.env']: { status: 200, body: 'DB_PASSWORD=hunter2\n' }, ['https://' + bad + '/.git/HEAD']: { status: 200, body: 'ref: refs/heads/main\n' }
    }, { [bad]: '93.184.216.35' });
    const r = await W.make(n).run(bad), by = Object.fromEntries(r.checks.map(c => [c.id, c]));
    assert.equal(by.files.state, 'failed'); assert.equal(by.files.sev, 'critical'); assert.match(by.files.evidence, /\.env/); assert.match(by.files.evidence, /\.git/);
    assert.equal(by.cors.sev, 'high'); assert.equal(by.redirect.state, 'failed'); assert.equal(by.hsts.state, 'failed'); assert.equal(by.csp.state, 'failed');
    assert.equal(by.cookies.state, 'failed'); assert.equal(by.scripts.state, 'failed'); assert.equal(by.banner.state, 'failed');
  });
  await t('a catch-all page that answers 200 everywhere is not reported as an exposed file', async () => {
    const h = 'spa.example.org', n = fakeNet({ ['*' + h]: { status: 200, headers: { 'content-type': 'text/html' }, body: '<!doctype html><title>App</title>' } }, { [h]: '93.184.216.36' });
    const r = await W.make(n).run(h); assert.equal(r.checks.find(c => c.id === 'files').state, 'passed');
  });
  await t('a redirect to a private address is refused, not followed', async () => {
    const h = 'sneaky.example.org', n = fakeNet({ ['https://' + h + '/']: { status: 302, headers: { location: 'https://www.sneaky.example.org/' } } }, { [h]: '93.184.216.37', 'www.sneaky.example.org': '10.0.0.5' });
    const r = await W.make(n).run(h); assert.equal(r.checks.find(c => c.id === 'https').state, 'failed');
    assert.ok(!n.seen.some(s => s.url.startsWith('https://www.sneaky')), 'no request reached the private host');
  });
  await t('a host that resolves to a private address is refused before any request', async () => {
    const n = fakeNet({}, { 'internal.example.org': '192.168.0.10' });
    await assert.rejects(W.make(n).get('https://internal.example.org/'), /private_address/); assert.equal(n.seen.length, 0);
  });
  await t('a redirect to another site is reported, not followed', async () => {
    const h = 'moved.example.org', n = fakeNet({ ['https://' + h + '/']: { status: 301, headers: { location: 'https://elsewhere.net/' } } }, { [h]: '93.184.216.38', 'elsewhere.net': '93.184.216.39' });
    const r = await W.make(n).run(h); assert.equal(r.checks.find(c => c.id === 'https').state, 'skipped'); assert.ok(!n.seen.some(s => s.url.includes('elsewhere.net')));
  });
  await t('the request budget stops runaway checks', async () => {
    const n = fakeNet({}, { 'x.example.org': '93.184.216.40' }), w = W.make(n);
    for (let i = 0; i < 30; i++) await w.get('https://x.example.org/' + i).catch(() => {});
    await assert.rejects(w.get('https://x.example.org/more'), /request_budget/);
  });

  // ----- the /api/site handler -----
  process.env.TEAM_PASSWORD = 'a-long-team-password';
  const S = require('../api/_shared'), site = require('../api/site');
  const team = 'apt_team=' + S.session();
  const call = (h, method, query, body, cookie = team, headers = {}) => new Promise(done => { const res = { code: 200, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { done({ code: this.code, body: b }); } }; h({ method, query: query || {}, body, headers: { cookie, host: 'www.apptochain.online', origin: 'https://www.apptochain.online', ...headers } }, res); });
  await t('strangers get 404 from /api/site', async () => { const r = await call(site, 'GET', { host: 'a.com' }, null, ''); assert.equal(r.code, 404); });
  await t('/api/site refuses bad hosts and gives the proof value for good ones', async () => {
    assert.equal((await call(site, 'GET', { host: '127.0.0.1' })).code, 400);
    const r = await call(site, 'GET', { host: 'Example.org' }); assert.equal(r.code, 200); assert.equal(r.body.value, W.proofValue('example.org', process.env.TEAM_PASSWORD));
  });
  await t('/api/site refuses to run without proof, and runs with it', async () => {
    const realFetch = global.fetch, realLookup = dns.lookup, h = 'owned.example.org', pv = W.proofValue(h, process.env.TEAM_PASSWORD);
    const n = fakeNet({ ['https://' + h + '/']: { status: 200, headers: GOOD_HEADERS, body: '<html></html>' } }, { [h]: '93.184.216.41' });
    global.fetch = n.fetch; dns.lookup = n.lookup;
    try {
      const no = await call(site, 'POST', {}, { host: h }); assert.equal(no.code, 403); assert.equal(no.body.error, 'no_proof');
      const n2 = fakeNet({ ['https://' + h + W.PROOF_FILE]: { status: 200, body: pv }, ['https://' + h + '/']: { status: 200, headers: GOOD_HEADERS, body: '<html></html>' } }, { [h]: '93.184.216.41' });
      global.fetch = n2.fetch; dns.lookup = n2.lookup;
      const yes = await call(site, 'POST', {}, { host: h }); assert.equal(yes.code, 200); assert.equal(yes.body.proof, 'file'); assert.ok(yes.body.checks.length >= 14);
      const other = await call(site, 'POST', {}, { host: h }, team, { origin: 'https://evil.example' }); assert.equal(other.code, 403);
    } finally { global.fetch = realFetch; dns.lookup = realLookup; }
  });

  // ----- scan history against a fake Upstash -----
  const scans = require('../api/scans');
  await t('/api/scans says it is not configured when there are no Upstash keys', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN;
    const r = await call(scans, 'GET', {}); assert.equal(r.code, 503); assert.equal(r.body.error, 'not_configured');
    assert.equal((await call(scans, 'GET', {}, null, '')).code, 404);
  });
  await t('/api/scans saves, lists, opens and deletes scans', async () => {
    process.env.KV_REST_API_URL = 'https://fake-upstash.example.io'; process.env.KV_REST_API_TOKEN = 'x'.repeat(30);
    const db = { kv: {}, h: {}, z: {} }, realFetch = global.fetch;
    const run = c => { const [cmd, ...a] = c; switch (cmd) {
      case 'SET': db.kv[a[0]] = a[1]; return 'OK'; case 'GET': return db.kv[a[0]] ?? null; case 'DEL': { let n = 0; a.forEach(k => { if (k in db.kv) { delete db.kv[k]; n++; } }); return n; }
      case 'HSET': (db.h[a[0]] = db.h[a[0]] || {})[a[1]] = a[2]; return 1; case 'HMGET': return a.slice(1).map(k => (db.h[a[0]] || {})[k] ?? null); case 'HDEL': a.slice(1).forEach(k => delete (db.h[a[0]] || {})[k]); return 1;
      case 'ZADD': (db.z[a[0]] = db.z[a[0]] || {})[a[2]] = Number(a[1]); return 1; case 'ZREM': a.slice(1).forEach(k => delete (db.z[a[0]] || {})[k]); return 1;
      case 'ZRANGE': case 'ZREVRANGE': { const s = Object.entries(db.z[a[0]] || {}).sort((x, y) => x[1] - y[1]).map(x => x[0]); if (cmd === 'ZREVRANGE') s.reverse(); const st = Number(a[1]), en = Number(a[2]); return s.slice(st < 0 ? Math.max(0, s.length + st) : st, en < 0 ? s.length + en + 1 : en + 1); }
      default: throw new Error('unknown ' + cmd); } };
    global.fetch = async (url, o) => { assert.equal(url, 'https://fake-upstash.example.io/pipeline'); assert.match(o.headers.authorization, /^Bearer x+$/); const body = JSON.parse(o.body).map(c => ({ result: run(c) })); return { ok: true, status: 200, headers: { get: () => null }, body: (async function* () { yield Buffer.from(JSON.stringify(body)); })() }; };
    try {
      const save = await call(scans, 'POST', {}, { scan: { kind: 'website', name: 'Good site', target: 'good.example.org', createdAt: 1000, score: 91, counts: { low: 2 }, stages: [{ name: 'Headers', state: 'passed' }, { name: 'TLS', state: 'skipped', detail: 'not visible' }], findings: [{ id: 'WEB-01', title: 'No HSTS', sev: 'low', state: 'Open', evidence: 'none' }], config: { scanner: W.VERSION }, junk: 'dropped' } });
      assert.equal(save.code, 200); assert.match(save.body.id, /^SCN-\d{8}-[0-9A-F]{8}$/);
      const list = await call(scans, 'GET', {}); assert.equal(list.body.scans.length, 1); assert.equal(list.body.scans[0].stages.skipped, 1);
      const one = await call(scans, 'GET', { id: save.body.id }); assert.equal(one.body.scan.findings[0].title, 'No HSTS'); assert.ok(!('junk' in one.body.scan));
      assert.equal((await call(scans, 'GET', { id: 'SCN-../etc' })).code, 400);
      assert.equal((await call(scans, 'POST', {}, { scan: { kind: 'virus' } })).code, 400);
      assert.equal((await call(scans, 'POST', {}, { remove: save.body.id })).body.removed, true);
      assert.equal((await call(scans, 'GET', {})).body.scans.length, 0);
    } finally { global.fetch = realFetch; }
  });

  // ----- NFT lookup against a fake blockchain node -----
  await t('the NFT lookup reads the standard, name, supply, owner, royalty and metadata storage', async () => {
    const realFetch = global.fetch, nft = require('../api/_lookups/nft'), { CHAINS } = require('../api/_shared');
    const encStr = s => { const b = Buffer.from(s, 'utf8').toString('hex'); return '0x' + '20'.padStart(64, '0') + (b.length / 2).toString(16).padStart(64, '0') + b.padEnd(Math.max(64, Math.ceil(b.length / 64) * 64), '0'); };
    const w = x => BigInt(x).toString(16).padStart(64, '0');
    const answers = { '0x06fdde03': encStr('Test Apes'), '0x95d89b41': encStr('TAPE'), '0x18160ddd': '0x' + w(4321), '0x8da5cb5b': '0x' + '0'.repeat(24) + '1111111111111111111111111111111111111111', '0xe8a3d485': null };
    global.fetch = async (url, o) => {
      const body = o && o.body ? JSON.parse(o.body) : null; let result = null, error = null;
      if (url.includes('gopluslabs')) return { ok: true, status: 200, headers: { get: () => null }, body: (async function* () { yield Buffer.from(JSON.stringify({ result: { '0x00000000000000000000000000000000000000aa': { nft_owner_number: '1200', nft_items: '4321', privileged_minting: { value: 1 }, nft_open_source: 1 } } })); })() };
      if (body.method === 'eth_getBlockByNumber') result = { number: '0x10', hash: '0xabc', timestamp: '0x5' };
      else if (body.method === 'eth_getCode') result = '0x6080';
      else if (body.method === 'eth_getStorageAt') result = '0x' + '0'.repeat(64);
      else if (body.method === 'eth_call') {
        const d = body.params[0].data;
        if (d.startsWith('0x01ffc9a7')) result = '0x' + w(['80ac58cd', '5b5e139f', '2a55205a'].includes(d.slice(10, 18)) ? 1 : 0);
        else if (d.startsWith('0xc87b56dd')) result = BigInt('0x' + d.slice(10)) === 1n ? encStr('https://api.testapes.io/meta/1') : null;
        else if (d.startsWith('0x2a55205a')) result = '0x' + '0'.repeat(24) + '2222222222222222222222222222222222222222' + w(750);
        else if (d in answers) result = answers[d]; else result = null;
        if (result === null) error = { code: 3, message: 'execution reverted' };
      }
      const payload = error ? { jsonrpc: '2.0', id: 1, error } : { jsonrpc: '2.0', id: 1, result };
      return { ok: true, status: 200, headers: { get: () => null }, body: (async function* () { yield Buffer.from(JSON.stringify(payload)); })() };
    };
    try {
      const out = await new Promise(done => nft({}, { status(c) { this.c = c; return this; }, json(b) { done({ c: this.c, b }); } }, { chain: '56', address: '0x00000000000000000000000000000000000000aa' }));
      assert.equal(out.c, 200); const b = out.b;
      assert.equal(b.standard, 'ERC-721'); assert.equal(b.name, 'Test Apes'); assert.equal(b.symbol, 'TAPE'); assert.equal(b.totalMinted, '4321');
      assert.equal(b.owner, '0x1111111111111111111111111111111111111111'); assert.equal(b.royalty.bps, 750); assert.equal(b.sampleId, 1);
      assert.equal(b.storage.kind, 'web'); assert.equal(b.goplus.owners, 1200); assert.equal(b.goplus.privilegedMint, true);
      assert.ok(b.missing.some(m => /contractURI/.test(m)), 'a refused call is listed, not hidden');
    } finally { global.fetch = realFetch; }
  });
  console.log(`${pass} of ${pass + fail} scanner tests passed`); if (fail) process.exit(1);
})();
