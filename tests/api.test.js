/* Run with: node tests/api.test.js
   Tests the server functions with stand-ins for every outside service. Nothing here touches the internet. */
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
delete process.env.GITHUB_TOKEN; delete process.env.GITHUB_SCAN_TOKEN; delete process.env.GITHUB_REPO;
const box = fs.mkdtempSync(path.join(os.tmpdir(), 'apto-')); fs.mkdirSync(path.join(box, 'audits')); process.chdir(box); // a folder of published audits just for this test

let bad = 0, n = 0;
const check = (name, ok, extra) => { n++; if (!ok) { bad++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const A = '0x' + 'a1'.repeat(20), IMPL = '0x' + 'b2'.repeat(20), OWNER = '0x' + 'c3'.repeat(20), POOL = '0x' + 'd4'.repeat(20);
const w = h => String(h).replace(/^0x/, '').padStart(64, '0'), hex = v => w(BigInt(v).toString(16)), str = t => '0x' + w('20') + w(t.length.toString(16)) + Buffer.from(t).toString('hex').padEnd(64, '0');
let world, calls;
const reply = (body, status) => new Response(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), { status: status || 200 });
global.fetch = async (url, o) => { url = String(url); calls.push({ url, o }); const r = await world(url, o && o.body ? JSON.parse(o.body) : null, o); if (r instanceof Error) throw r; return r; };
console.error = () => {};
let ip = 0, cookie = '';
async function run(file, req) {
  calls = []; req = req || {}; const out = { status: 0, headers: {}, body: null };
  const res = { setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; }, status: s => { out.status = s; return res; }, json: b => { out.body = b; return res; }, send: b => { out.body = b; return res; }, end: b => { if (b) out.body = b; if (out.sent) { out.status = res.statusCode; out.body = JSON.parse(out.sent + b); } return res; }, write: t => { out.sent = (out.sent || '') + t; return true; } };
  await require('../api/' + file)({ method: 'GET', query: {}, ...req, headers: { host: 'site.test', 'x-forwarded-for': req.ip || '10.0.' + (++ip >> 8) + '.' + (ip & 255), ...(req.out ? {} : { cookie }), ...(req.headers || {}) } }, res);
  return out;
}
const post = (body, more) => ({ method: 'POST', body, ...(more || {}), headers: { origin: 'https://site.test', ...((more && more.headers) || {}) } });
const look = (what, q, more) => run('lookup.js', { query: { what, ...q }, ...(more || {}) });
const never = () => new Error('must not be called');

/* A small pretend token that answers like a real contract would */
function token(o) {
  o = { has: { [OWNER]: 1000n }, ...o }; const no = why => ({ error: { code: 3, message: 'execution reverted', data: '0x08c379a0' + w('20') + w(why.length.toString(16)) + Buffer.from(why).toString('hex').padEnd(64, '0') } }), yes = { result: '0x' + hex(1) };
  return t => {
    const d = t.data || '0x', s = d.slice(2, 10), arg = i => d.slice(10 + i * 64, 74 + i * 64), who = i => '0x' + arg(i).slice(24), num = i => BigInt('0x' + (arg(i) || '0'));
    if (o.odd && o.odd(s, t)) return o.odd(s, t);
    if (d === '0x') return o.takesCoins ? { result: '0x' } : no('');
    const bal = a => o.has[a.toLowerCase()] || 0n, zero = a => /^0x0{40}$/.test(a);
    switch (s) {
      case '06fdde03': return { result: str('My Token') }; case '95d89b41': return { result: str('MTK') }; case '313ce567': return { result: '0x' + hex(18) }; case '18160ddd': return { result: '0x' + hex(1000n * 10n ** 18n) };
      case '8da5cb5b': return { result: '0x' + w(o.owner || OWNER) }; case '5c975abb': return { result: '0x' + hex(0) }; case '70a08231': return { result: '0x' + hex(bal(who(0))) };
      case 'a9059cbb': return zero(who(0)) ? no('zero address') : bal(t.from) < num(1) ? no('balance too low') : yes;
      case '23b872dd': return no('no approval'); case '095ea7b3': return zero(who(0)) ? no('zero address') : yes;
      case '40c10f19': case '8456cb59': return t.from === OWNER ? yes : no('owner only');
      default: return no('');
    }
  };
}
const CODE = '0x6080' + '6340c10f19' + '638456cb59' + '00';
const chain = o => { o = o || {}; const t = token(o); return (u, b) => {
  if (u.includes('dexscreener')) return reply({ pairs: o.noPair ? [] : [{ chainId: 'bsc', pairAddress: POOL, baseToken: { address: A.toUpperCase().replace('0X', '0x') }, liquidity: { usd: 5000 }, volume: { h24: 12 }, priceUsd: '0.5', pairCreatedAt: 1700000000000, url: 'https://dexscreener.com/bsc/0x1' }, { chainId: 'ethereum', pairAddress: POOL, baseToken: { address: A }, liquidity: { usd: 9e9 } }, { chainId: 'bsc', pairAddress: POOL, baseToken: { address: IMPL }, liquidity: { usd: 9e9 } }] });
  if (u.includes('sourcify')) return reply({ match: 'match', deployment: { deployer: OWNER } });
  if (b.method === 'eth_getBlockByNumber') return reply({ result: { number: '0x64', timestamp: '0x65000000', hash: '0x' + 'ee'.repeat(32) } });
  if (b.method === 'eth_getCode') return reply({ result: b.params[0] === IMPL ? '0x63a9059cbb' + '63f9f92be4' : o.code || CODE });
  if (b.method === 'eth_getStorageAt') return reply({ result: o.slot || '0x' + w('0') });
  return reply(t(b.params[0]));
}; };

(async () => {
  let r, last;
  /* ---------- The private area ---------- */
  process.env.TEAM_PATH = 'TestGateAddress1234567890'; const G = process.env.TEAM_PATH, gate = (q, more) => run('gate.js', { ...(more || {}), query: { slug: G, ...(q || {}) } }), gpost = (body, more) => gate(null, post(body, more));
  for (const s of ['team', 'admin', 'TestGateAddress123456789X', 'TestGateAddress1234567890/', '', 'x'.repeat(41)]) { r = await run('gate.js', { query: { slug: s } }); check('a wrong address looks like a missing page: ' + s.slice(0, 20), r.status === 404 && /Page not found/.test(r.body) && !/sign-in|TEAM_PASSWORD|password/i.test(r.body), r.status); }
  r = await run('gate.js', post({ password: 'x' }, { query: { slug: 'team' } })); check('a wrong address takes no sign-in', r.status === 404 && !r.headers['set-cookie']);
  delete process.env.TEAM_PATH; r = await run('gate.js', { query: { slug: 'TestGateAddress1234567890' } }); check('without TEAM_PATH only the built-in secret address opens', r.status === 404); process.env.TEAM_PATH = G;
  delete process.env.TEAM_PASSWORD; r = await gate(); check('closed until a password is set', r.status === 503 && /TEAM_PASSWORD/.test(r.body) && !/engine\.js/.test(r.body));
  r = await gpost({ password: '' }); check('no password set, no sign-in', r.status === 503 && !r.headers['set-cookie']);
  process.env.TEAM_PASSWORD = 'short'; r = await gpost({ password: 'short' }); check('a short password does not open it', r.status === 503 && !r.headers['set-cookie']);
  process.env.TEAM_PASSWORD = 'a-long-team-password'; r = await gate(); check('visitors see only the sign-in page', r.status === 401 && /Team sign-in/.test(r.body) && !/Scanner|Dashboard/.test(r.body) && r.body.includes('action="/' + G + '"')); check('the area is not indexed or stored', /noindex/.test(r.headers['x-robots-tag']) && /no-store/.test(r.headers['cache-control']));
  for (const f of ['app.js', 'engine.js', 'library.js', 'report.js', 'tool.css', 'dash.js', 'dash.css', 'tool.html', 'status']) { r = await gate({ file: f }); check('visitors can’t open ' + f, r.status === 404 && !/javascript|json/.test(r.headers['content-type'] || ''), r.status); }
  r = await gpost({ password: 'wrong-password' }); check('a wrong password is refused', r.status === 401 && !r.headers['set-cookie'] && /isn’t right/.test(r.body));
  r = await gpost({ password: 'a-long-team-password' }, { headers: { origin: 'https://evil.test' } }); check('other websites can’t sign in', r.status === 403 && !r.headers['set-cookie']);
  r = await gpost('password=a-long-team-password'); check('the form signs in', r.status === 303 && r.headers.location === '/' + G && /HttpOnly; Secure; SameSite=Strict/.test(r.headers['set-cookie']), r); const good = r.headers['set-cookie'].split(';')[0];
  check('the cookie does not hold the password', !/a-long-team/.test(good));
  cookie = good; r = await gate(); check('the team gets the dashboard', r.status === 200 && /Dashboard/.test(r.body) && r.body.includes('src="/' + G + '/dash.js"') && r.body.includes('href="/' + G + '/dash.css"') && !/__BASE__/.test(r.body) && r.body.includes('action="/' + G + '"'));
  r = await gate({ view: 'tool' }); check('the team gets the tool', r.status === 200 && r.body.includes('src="/' + G + '/app.js"') && r.body.includes('href="/' + G + '/tool.css"') && !/src="app\.js"/.test(r.body) && !/action="\/team"/.test(r.body));
  for (const f of ['app.js', 'engine.js', 'library.js', 'appscan.js', 'applibrary.js', 'examples.js', 'pdf.js', 'report.js', 'tool.css', 'dash.js', 'dash.css']) { r = await gate({ file: f }); check('the team can load ' + f, r.status === 200 && r.body.length > 500 && /javascript|css/.test(r.headers['content-type']), r.status); }
  for (const f of ['../_shared.js', '..%2f_shared.js', 'tool.html', 'dash.html', 'constructor', '__proto__', 'publish.js']) { r = await gate({ file: f }); check('nothing else is served: ' + f, r.status === 404, r.status); }
  r = await run('gate.js', { query: { file: 'status' } }); check('status says what is set up', r.body.live === true && r.body.ai === false && r.body.publish === false);
  const [end, sig] = good.slice(9).split('.');
  for (const c of ['apt_team=' + (Number(end) + 1000) + '.' + sig, 'apt_team=' + end + '.' + '0'.repeat(64), 'apt_team=9999999999999.' + sig, 'apt_team=', 'xapt_team=' + good.slice(9), '']) { r = await gate(null, { headers: { cookie: c } }); check('a changed cookie is refused: ' + c.slice(0, 30), r.status === 401, r.status); }
  const clock = Date.now; Date.now = () => clock() + 13 * 3600000; r = await gate(); check('a session ends after 12 hours', r.status === 401); Date.now = clock;
  process.env.TEAM_PASSWORD = 'another-long-password'; r = await gate(); check('a new password signs everyone out', r.status === 401); process.env.TEAM_PASSWORD = 'a-long-team-password';
  r = await gpost('leave=1'); check('sign out clears the cookie', r.status === 303 && /apt_team=;.*Max-Age=0/.test(r.headers['set-cookie']));
  for (let i = 0; i < 9; i++) last = await gpost({ password: 'guess' + i }, { ip: '6.6.6.6' }); check('guessing is limited', last.status === 429); last = await gpost({ password: 'a-long-team-password' }, { ip: '6.6.6.6' }); check('even the right password waits after too many tries', last.status === 429);
  for (let i = 0; i < 12; i++) last = await gpost({ password: 'a-long-team-password' }, { ip: '6.6.6.7' }); check('signing in correctly never locks you out', last.status === 303);

  /* ---------- Lookups need a signed-in team member ---------- */
  world = never;
  for (const what of ['source', 'token', 'live', 'repo', 'deps']) { r = await run('lookup.js', { query: { what, chain: '56', address: A, repo: 'a/b' }, method: what === 'deps' ? 'POST' : 'GET', out: true }); check('visitors can’t look up, and are not told it exists: ' + what, r.status === 404 && !calls.length); }
  r = await run('review.js', { ...post({ code: 'contract A {}' }), out: true }); check('visitors can’t use the AI review', r.status !== 200 && !calls.length);
  for (const what of ['nothing', '__proto__', '']) { r = await look(what, { chain: '56', address: A }); check('unknown lookup: ' + what, r.status === 404 && !calls.length); }
  for (const q of [{ chain: '999', address: A }, { chain: '56', address: '0x12' }, { chain: '56', address: A + '/../x' }, { chain: '__proto__', address: A }, {}]) { r = await look('source', q); check('bad lookup is refused ' + JSON.stringify(q), r.status === 400 && !calls.length, r); }

  // Source code
  const src = { match: 'exact_match', creationMatch: 'exact_match', runtimeMatch: 'match', verifiedAt: '2026-01-01T00:00:00Z', sources: { 'A.sol': { content: 'contract A {}' } }, compilation: { name: 'A', compilerVersion: '0.8.24', compilerSettings: { optimizer: { enabled: true, runs: 200 } } }, deployment: { transactionHash: '0x' + 'ab'.repeat(32), blockNumber: '77', deployer: OWNER } };
  world = () => reply(src); r = await look('source', { chain: '56', address: A });
  check('source is returned', r.status === 200 && r.body.files[0].text === 'contract A {}' && r.body.name === 'A', r.body); check('asks the documented address', calls[0].url.startsWith('https://sourcify.dev/server/v2/contract/56/' + A + '?fields='), calls[0].url);
  check('proof of the match is kept', r.body.proof.runtime === 'match' && r.body.proof.creation === 'exact_match' && r.body.proof.optimizer === 'On, 200 runs' && r.body.proof.deployer === OWNER && r.body.proof.block === '77', r.body.proof);
  world = () => reply({ match: null }, 404); r = await look('source', { chain: '1', address: A }); check('unpublished source', r.status === 404 && r.body.error === 'not_verified');
  world = () => new Error('down'); r = await look('source', { chain: '1', address: A }); check('service down is not called unpublished', r.status === 502 && r.body.error === 'lookup_failed');
  world = u => reply(u.includes(IMPL) ? { ...src, compilation: { name: 'Logic' } } : { ...src, proxyResolution: { isProxy: true, implementations: [{ address: IMPL }] } }); r = await look('source', { chain: '1', address: A }); check('a proxy leads to the real code', r.body.usedImplementation && r.body.name === 'Logic' && r.body.proxy === IMPL, r.body);
  process.env.ETHERSCAN_API_KEY = 'k'; world = u => (u.includes('sourcify') ? reply({}, 404) : reply({ result: [{ SourceCode: '{{"sources":{"B.sol":{"content":"contract B {}"}}}}', ContractName: 'B' }] })); r = await look('source', { chain: '1', address: A }); check('Etherscan is the backup', r.body.from === 'Etherscan' && r.body.files[0].name === 'B.sol' && r.body.proof === null, r.body); delete process.env.ETHERSCAN_API_KEY;
  world = () => reply(src); for (let i = 0; i < 91; i++) last = await look('source', { chain: '56', address: A }, { ip: '9.9.9.9' }); check('lookups are limited', last.status === 429);

  // Token facts
  world = chain(); r = await look('token', { chain: '56', address: A });
  check('token facts', r.body.name === 'My Token' && r.body.symbol === 'MTK' && r.body.supply === '1000' && r.body.decimals === 18 && r.body.block.number === 100 && r.body.chainId === 56, r.body); check('owner is read', r.body.owner === OWNER && !r.body.renounced); check('powers are read from the code', r.body.powers.mint && r.body.powers.pause && !r.body.powers.blocklist, r.body.powers);
  check('only its own pairs on this chain count', r.body.market.liquidity === 5000 && r.body.market.pairs === 1, r.body.market); check('not paused', r.body.paused === false); check('published', r.body.verified === true); check('no proxy', r.body.proxy === null);
  world = chain({ owner: '0x' + '0'.repeat(40) }); r = await look('token', { chain: '56', address: A }); check('given-up ownership', r.body.renounced === true);
  world = chain({ slot: '0x' + w(IMPL) }); r = await look('token', { chain: '56', address: A }); check('upgradeable proxy', r.body.proxy.kind === 'upgradeable' && r.body.proxy.address === IMPL && r.body.powers.blocklist && !r.body.powers.mint, r.body);
  world = chain({ code: '0x' }); r = await look('token', { chain: '56', address: A }); check('a wallet is not a contract', r.body.isContract === false);
  world = () => new Error('down'); r = await look('token', { chain: '56', address: A }); check('node down', r.status === 502);
  const well = chain(); world = (u, b) => (u.includes('publicnode') ? reply('busy', 503) : well(u, b)); r = await look('token', { chain: '56', address: A }); check('second node is tried', r.body.name === 'My Token', r);
  world = (u, b) => (u.includes('dexscreener') || u.includes('sourcify') ? new Error('down') : well(u, b)); r = await look('token', { chain: '56', address: A }); check('market trouble does not break the check', r.status === 200 && r.body.market === null && r.body.verified === null, r.body);
  world = (u, b) => (b && b.method === 'eth_call' ? reply({ result: '0x' + 'ff'.repeat(96) }) : well(u, b)); r = await look('token', { chain: '56', address: A }); check('nonsense answers are survived', r.status === 200 && r.body.name === '', r.body);

  // Safe tests against a live token
  const result = (body, like) => (body.tests.find(t => t.name.includes(like)) || {}).result;
  world = chain(); r = await look('live', { chain: '56', address: A }); check('a healthy token passes every test', r.body.tests.length === 10 && r.body.tests.every(t => t.result === 'Passed'), r.body.tests); check('every call reads one fixed block', calls.filter(c => /eth_call/.test((c.o || {}).body || '')).every(c => JSON.parse(c.o.body).params[1] === '0x64')); check('it only ever reads', calls.every(c => !/eth_send|personal_|eth_sign/.test((c.o || {}).body || '')));
  check('the holder used is named', r.body.holder.address === OWNER && /deployed/.test(r.body.holder.kind), r.body.holder); check('running code is fingerprinted', /^[0-9a-f]{64}$/.test(r.body.codeHash) && r.body.codeSize === (CODE.length - 2) / 2);
  const ok = { result: '0x' + hex(1) };
  world = chain({ odd: s => s === '23b872dd' && ok }); r = await look('live', { chain: '56', address: A }); check('a token that lets strangers take is failed', result(r.body, 'without approval') === 'Failed' && result(r.body, 'A holder can send') === 'Passed', r.body.tests);
  world = chain({ odd: (s, t) => s === 'a9059cbb' && t.from === OWNER && { error: { code: 3, message: 'execution reverted' } } }); r = await look('live', { chain: '56', address: A }); check('a token that can’t be sent is failed', result(r.body, 'A holder can send') === 'Failed', r.body.tests);
  world = chain({ odd: s => s === '40c10f19' && ok }); r = await look('live', { chain: '56', address: A }); check('open owner functions are failed and named', result(r.body, 'owner functions') === 'Failed' && /mint/.test(r.body.tests.find(t => /owner functions/.test(t.name)).detail), r.body.tests);
  world = chain({ odd: s => s === 'a9059cbb' && ok }); r = await look('live', { chain: '56', address: A }); check('sending more than you hold must be refused', result(r.body, 'more than you hold') === 'Failed');
  world = chain({ takesCoins: true }); r = await look('live', { chain: '56', address: A }); check('accepting stray coins is reported', result(r.body, 'Coins sent by mistake') === 'Failed');
  world = chain({ has: {} }); r = await look('live', { chain: '56', address: A }); check('with no holder, tests are marked not run', r.body.holder === null && r.body.tests.filter(t => t.result === 'Not run').length === 3, r.body.tests);
  world = chain({ code: '0x6080600000' }); r = await look('live', { chain: '56', address: A }); check('no owner functions is not a pass', result(r.body, 'owner functions') === 'Not needed');
  world = (u, b) => (b && b.method === 'eth_call' ? reply({ error: { code: -32005, message: 'limit exceeded' } }) : well(u, b)); r = await look('live', { chain: '56', address: A }); check('a node that won’t answer never counts as a pass', r.body.tests.every(t => t.result === 'Not run' || t.result === 'Not needed'), r.body.tests);
  world = chain({ code: '0x' }); r = await look('live', { chain: '56', address: A }); check('a wallet can’t be tested', r.body.isContract === false);

  // A GitHub project, packed the way GitHub packs it
  const entry = (name, data, type) => { const h = Buffer.alloc(512); h.write(name, 0, 100); h.write('0000644\0', 100); h.write(data.length.toString(8).padStart(11, '0') + '\0', 124); h.write(type || '0', 156); h.write('ustar\0', 257); return Buffer.concat([h, data, Buffer.alloc((512 - data.length % 512) % 512)]); };
  const note = k => { const s = ' ' + k + '\n'; let l = s.length + 2; l = s.length + String(l).length; return Buffer.from(l + s); }, long = 'p-1/src/' + 'deep/'.repeat(24) + 'Long.sol';
  const pack = list => zlib.gzipSync(Buffer.concat([entry('pax_global_header', note('comment=' + 'ab'.repeat(20)), 'g'), ...list, Buffer.alloc(1024)]));
  const F = (name, t) => entry(name, Buffer.from(t));
  const tar = pack([entry('p-1/', Buffer.alloc(0), '5'), F('p-1/contracts/A.sol', 'contract A {}'), F('p-1/node_modules/x/B.sol', 'contract B {}'), F('p-1/test/C.t.sol', 'contract C {}'), F('p-1/logo.png', 'x'), F('p-1/api/a.js', 'module.exports = 1'), entry('x', note('path=' + long), 'x'), F('short', 'contract Long {}'), F('p-1/input.json', JSON.stringify({ language: 'Solidity', sources: { 'P.sol': { content: 'contract P {}' } } })), F('p-1/data.json', '{"a":1}')]);
  world = () => reply(tar); r = await look('repo', { repo: 'https://github.com/owner/name.git' }); const names = r.body.files.map(f => f.name);
  check('a project is read', r.status === 200 && r.body.repo === 'owner/name' && r.body.commit === 'ab'.repeat(20) && names.join() === 'contracts/A.sol,api/a.js,' + long.slice(4) + ',input.json:P.sol', [names, r.body.commit]); check('only GitHub is asked', calls.length === 1 && calls[0].url === 'https://codeload.github.com/owner/name/tar.gz/HEAD', calls[0]);
  const state = k => r.body.inventory.find(i => i.name === k).state; check('every file is accounted for', /outside|tools/.test(state('node_modules/x/B.sol')) && /tests/.test(state('test/C.t.sol')) && state('logo.png') === 'Listed only' && state('data.json') === 'Listed only' && state('input.json') === 'Read', r.body.inventory);
  for (const repo of ['', 'https://evil.test/a/b', 'a', '../../x', 'a/..', 'a/b c', 'https://github.com@evil.test/a/b']) { world = never; r = await look('repo', { repo }); check('not a project: ' + repo, r.status === 400 && !calls.length, r); }
  world = u => reply(tar); r = await look('repo', { repo: 'https://github.com/owner/name/tree/release/v2' }); check('a branch is downloaded', r.status === 200 && calls[0].url === 'https://codeload.github.com/owner/name/tar.gz/release/v2', calls[0] && calls[0].url);
  r = await look('repo', { repo: 'owner/name@abc123' }); check('a commit can be chosen', calls[0].url.endsWith('/tar.gz/abc123'));
  for (const bad of ['owner/name/tree/../../x', 'owner/name@..', 'owner/name@-x']) { world = never; r = await look('repo', { repo: bad }); check('a bad branch name is refused: ' + bad, r.status === 400 && !calls.length, r.status); }
  process.env.GITHUB_SCAN_TOKEN = 'scan-key'; world = (u, b, o) => (u.startsWith('https://codeload') ? reply('', 404) : o.headers && o.headers.authorization === 'Bearer scan-key' ? reply(tar) : reply('', 404));
  r = await look('repo', { repo: 'owner/private' }); check('a private project opens with the key', r.status === 200 && calls[1].url === 'https://api.github.com/repos/owner/private/tarball', calls.map(c => c.url));
  check('the key is never sent to the public download', !calls[0].o.headers || !calls[0].o.headers.authorization);
  world = () => reply('', 404); r = await look('repo', { repo: 'owner/none' }); check('a project the key can’t open is explained', r.status === 404 && r.body.error === 'no_repo_key'); delete process.env.GITHUB_SCAN_TOKEN;
  world = () => reply('', 404); r = await look('repo', { repo: 'a/b' }); check('missing project', r.status === 404 && r.body.error === 'no_repo', r.body);
  world = () => reply(pack([F('p-1/a.png', 'x')])); r = await look('repo', { repo: 'a/b' }); check('a project without code', r.status === 422);
  world = () => reply(Buffer.from('not a package')); r = await look('repo', { repo: 'a/b' }); check('a broken download is survived', r.status === 413);

  // Known package problems
  const deps = (list, more) => run('lookup.js', { ...post({ packages: list }, more), query: { what: 'deps' } });
  world = (u, b) => (u.endsWith('querybatch') ? reply({ results: b.queries.map(q => (q.package.name === 'bad' ? { vulns: [{ id: 'GHSA-aaaa-bbbb-cccc' }] } : {})) }) : reply({ summary: 'It leaks', database_specific: { severity: 'HIGH' } }));
  r = await deps([{ name: 'good', version: '1.0.0' }, { name: 'bad', version: '2.0.0' }, { name: '@a/b', version: '1.2.3-beta.1' }, { name: '../x', version: '1' }, { name: 'ranged', version: '^1.0.0' }]); check('packages are compared', r.body.checked === 3 && r.body.hits.length === 1 && r.body.hits[0].name === 'bad' && r.body.detail['GHSA-aaaa-bbbb-cccc'].level === 'high', r.body);
  r = await deps([]); check('no packages', r.status === 400); r = await deps([{ name: 'good', version: '1.0.0' }], { headers: { origin: 'https://evil.test' } }); check('package check refuses other websites', r.status === 403 && !calls.length);
  world = () => reply({}, 500); r = await deps([{ name: 'good', version: '1.0.0' }]); check('a failed comparison is not "none found"', r.status === 502);

  /* ---------- Publishing ---------- */
  const PDF = Buffer.from('%PDF-1.7 test').toString('base64'), audit = { name: 'Čool Token', kind: 'Token audit', date: '2026-12-18', summary: 'Fine', network: 'BNB Chain', address: A, reviewer: 'R', counts: { critical: 0, high: 0, medium: 1, low: 'x' }, pdf: PDF };
  world = never; r = await run('publish.js', { ...post(audit), out: true }); check('visitors can’t publish, and are not told it exists', r.status === 404 && !calls.length);
  r = await run('publish.js', post(audit, { headers: { origin: 'https://evil.test' } })); check('other websites can’t publish', r.status === 403 && !calls.length);
  r = await run('publish.js', post(audit)); check('publishing needs setting up', r.status === 503 && !calls.length);
  process.env.GITHUB_TOKEN = 'gh-secret'; process.env.GITHUB_REPO = 'me/site'; r = await run('gate.js', { query: { file: 'status' } }); check('status shows no secrets', r.body.publish === true && !JSON.stringify(r.body).includes('gh-secret'));
  const repo = {}; let clash = 0, sha = 1;
  const github = (u, b, o) => {
    const m = /^https:\/\/api\.github\.com\/repos\/me\/site\/contents\/(.+)$/.exec(u); if (!m || o.headers.authorization !== 'Bearer gh-secret') return reply({}, 400); const f = decodeURIComponent(m[1]), old = repo[f];
    if (o.method === 'GET') return old ? reply({ sha: old.sha, content: old.content.replace(/(.{60})/g, '$1\n') }) : reply({}, 404);
    if (clash && f.endsWith('list.json')) { clash--; return reply({}, 409); } if (old ? b.sha !== old.sha : b.sha) return reply({}, 409);
    if (o.method === 'DELETE') { delete repo[f]; return reply({}); } repo[f] = { sha: 's' + sha++, content: b.content }; return reply({});
  };
  const list = () => JSON.parse(Buffer.from(repo['audits/list.json'].content, 'base64').toString('utf8'));
  world = github; r = await run('publish.js', post(audit)); const file = 'Cool-Token-audit-2026-12-18.pdf'; check('an audit is published', r.status === 200 && r.body.file === file && repo['audits/' + file].content === PDF, r); check('its details are listed', list().length === 1 && list()[0].name === 'Čool Token' && list()[0].network === 'BNB Chain' && list()[0].address === A, list()); check('results and reviewers never reach the public list', Object.keys(list()[0]).join() === 'file,name,kind,date,network,address' && !/Fine|reviewer|counts/.test(JSON.stringify(list())), list());
  clash = 1; r = await run('publish.js', post({ ...audit, name: 'Second' })); check('a clash is retried', r.status === 200 && list().length === 2, r); r = await run('publish.js', post({ ...audit, network: 'Base' })); check('publishing again replaces it', r.status === 200 && list().length === 2 && list()[0].network === 'Base', list());
  for (const [k, v] of [['pdf', 'bm90IGEgcGRm'], ['pdf', '<svg>'], ['pdf', ''], ['name', ''], ['date', '18/12/2026'], ['date', '']]) { world = never; r = await run('publish.js', post({ ...audit, [k]: v })); check('refused: ' + k + ' ' + v, r.status === 400 && !calls.length, r); }
  r = await run('publish.js', post({ ...audit, pdf: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(3.2e6)]).toString('base64') })); check('a huge file is refused', r.status === 413 && !calls.length);
  world = github; r = await run('publish.js', post({ ...audit, name: '../../api/team', address: '<script>' })); check('a name can’t leave the audits folder', /^[\w-]+\.pdf$/.test(r.body.file) && Object.keys(repo).every(k => /^audits\/[^/]+$/.test(k)) && list()[0].address === '', [r.body, Object.keys(repo)]);
  for (const f of ['list.json', '../index.html', 'a/b.pdf', '']) { world = never; r = await run('publish.js', post({ remove: f || 'x' })); check('only an audit can be taken down: ' + f, r.status === 400 && !calls.length, r); }
  { const fix = Buffer.concat([Buffer.from('%PDF-1.7 fixed'), Buffer.alloc(50)]).toString('base64'), before = list().length;
    world = github; r = await run('publish.js', post({ update: file, name: 'Cool Token v2', kind: 'Token audit', date: '2026-12-19', network: 'Base', address: A, pdf: fix })); check('a corrected PDF replaces the old one at the same address', r.status === 200 && repo['audits/' + file].content === fix && list().length === before && list().find(x => x.file === file).name === 'Cool Token v2' && list().find(x => x.file === file).network === 'Base', r);
    r = await run('publish.js', post({ update: file, name: 'Cool Token', kind: 'Token audit', date: '2026-12-18', network: 'BNB Chain' })); check('details can change without a new PDF', r.status === 200 && repo['audits/' + file].content === fix && list().find(x => x.file === file).date === '2026-12-18', r);
    for (const u of ['../index.html', 'list.json', 'a/b.pdf']) { world = never; r = await run('publish.js', post({ update: u, name: 'x', date: '2026-12-18' })); check('only an audit can be corrected: ' + u, r.status === 400 && !calls.length, r); }
    world = github; r = await run('publish.js', post({ update: 'Missing.pdf', name: 'x', date: '2026-12-18' })); check('correcting what isn’t there', r.status === 404);
    r = await run('publish.js', post({ update: file, name: 'x', date: '2026-12-18', pdf: 'bm90IGEgcGRm' })); check('a corrected file must be a PDF', r.status === 400 && repo['audits/' + file].content === fix);
    r = await run('publish.js', { ...post({ update: file, name: 'x', date: '2026-12-18' }), out: true }); check('strangers can’t correct audits', r.status === 404); }
  world = github; r = await run('publish.js', post({ remove: file })); check('an audit is taken down', r.status === 200 && !repo['audits/' + file] && !list().some(x => x.file === file), r); r = await run('publish.js', post({ remove: 'Nothing.pdf' })); check('taking down what isn’t there', r.status === 404);
  world = () => reply({ message: 'Bad credentials' }, 401); r = await run('publish.js', post(audit)); check('a refused key is explained', r.status === 502 && r.body.error === 'no_access', r.body);
  world = (u, b, o) => (u.endsWith('list.json') && o.method === 'GET' ? reply({ sha: 'x', content: Buffer.from('{broken').toString('base64') }) : github(u, b, o)); r = await run('publish.js', post(audit)); check('a damaged list is never overwritten', r.status === 502, r);

  /* ---------- The public list ---------- */
  world = never; r = await run('audits.js', { out: true }); check('no audits yet', r.status === 200 && r.body.audits.length === 0);
  for (const f of ['Alpha-Token-2026-11-02.pdf', 'Beta.pdf', 'list.json', 'notes.txt', '.hidden.pdf']) fs.writeFileSync(path.join(box, 'audits', f), '%PDF-');
  fs.writeFileSync(path.join(box, 'audits', 'list.json'), JSON.stringify([{ file: 'Beta.pdf', name: 'Beta \u202eFinance', kind: 'Security audit', date: '2026-12-01', summary: 'Not independent', reviewer: 'A Person', address: 'javascript:alert(1)', counts: { critical: -1, high: 2, medium: '<b>' } }, { file: 'gone.pdf', name: 'Gone' }, null, 5]));
  r = await run('audits.js', { out: true }); check('only PDFs that exist are listed, newest first', r.body.audits.map(a => a.file).join() === 'Beta.pdf,Alpha-Token-2026-11-02.pdf', r.body); check('an uploaded PDF explains itself', r.body.audits[1].name === 'Alpha Token' && r.body.audits[1].date === '2026-11-02', r.body.audits[1]);
  check('details are cleaned', r.body.audits[0].name === 'Beta Finance' && r.body.audits[0].address === '', r.body.audits[0]); check('the website is only told which audit it is', r.body.audits.every(a => Object.keys(a).join() === 'file,name,kind,date,network,address'), r.body);
  fs.writeFileSync(path.join(box, 'audits', 'list.json'), '{oops'); r = await run('audits.js', { out: true }); check('a broken list still shows the PDFs', r.body.audits.length === 2);

  /* ---------- AI review ---------- */
  const stream = (t, stop) => reply(['message_start|{"type":"message_start","message":{"usage":{"input_tokens":1000}}}', ...t.match(/[\s\S]{1,7}/g).map(x => 'content_block_delta|' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: x } })), 'message_delta|' + JSON.stringify({ type: 'message_delta', delta: { stop_reason: stop || 'end_turn' }, usage: { output_tokens: 50 } })].map(x => { const k = x.indexOf('|'); return 'event: ' + x.slice(0, k) + '\ndata: ' + x.slice(k + 1) + '\n\n'; }).join(''));
  const found = { findings: [{ severity: 'high', title: 'Anyone can “take” money', part: 'A, f', file: 'A.sol', line: 'function f()', topic: 'Who can call it', saw: 'S', why: 'W', fix: 'F' }, { severity: 'weird', title: 'T2', file: 5 }, { title: '' }] }, one = { step: 'read', files: [{ name: 'A.sol', text: 'contract A { function f() external {} }' }], others: ['B.sol'], known: ['x'] };
  delete process.env.ANTHROPIC_API_KEY; world = never; r = await run('review.js', post(one)); check('AI stays off without a key', r.status === 503 && !calls.length); process.env.ANTHROPIC_API_KEY = 'secret-key';
  process.env.AI_REVIEW = 'off'; r = await run('review.js', post(one)); check('AI can be switched off', r.status === 503 && !calls.length); delete process.env.AI_REVIEW;
  world = () => stream(JSON.stringify(found)); r = await run('review.js', post(one)); let sent = JSON.parse(calls[0].o.body); check('reading works, with streamed text put back together', r.status === 200 && r.body.findings.length === 2 && r.body.findings[0].title === 'Anyone can “take” money' && r.body.findings[1].sev === 'medium' && r.body.usage.in === 1000 && r.body.usage.out === 50 && r.body.model === 'Claude Opus 5.5', r.body);
  check('reading request shape', sent.model === 'claude-opus-5-5' && sent.stream === true && sent.output_config.format.type === 'json_schema' && !('temperature' in sent) && !('thinking' in sent) && sent.messages[0].content.includes('contract A') && sent.messages[0].content.includes('B.sol')); check('the key is never sent back', !JSON.stringify(r).includes('secret-key'));
  const judged = { verdicts: [{ number: 1, keep: false, severity: 'low', reason: 'R' }, { number: 9, keep: true, severity: 'low', reason: 'R' }], scanner: [{ number: 1, problem: false, reason: 'Q' }], about: 'About', summary: ['One.', 'Two.'] };
  world = () => stream(JSON.stringify(judged)); r = await run('review.js', post({ step: 'check', files: one.files, findings: [{ sev: 'high', title: 'T' }], scanner: ['S'] })); check('the second reading works', r.status === 200 && r.body.verdicts.length === 1 && r.body.verdicts[0].i === 0 && !r.body.verdicts[0].keep && !r.body.scanner[0].problem && r.body.summary.length === 2, r.body);
  r = await run('review.js', { ...post(one), out: true }); check('reading needs a sign-in', r.status === 404 && !calls.length); r = await run('review.js', post({ step: 'read', files: [] })); check('reading needs files', r.status === 400 && !calls.length); r = await run('review.js', post({ step: 'read', files: [{ name: 'a', text: 'x'.repeat(270000) }] })); check('reading has a size limit', r.status === 413 && !calls.length);
  r = await run('review.js', post(one, { headers: { origin: 'https://evil.test' } })); check('reading refuses other websites', r.status === 403 && !calls.length);
  for (const [name, w2, want] of [['a cut-off answer', () => stream('{"findings": [', 'max_tokens'), 'too_long'], ['a declined request', () => stream('x', 'refusal'), 'declined'], ['a broken answer', () => stream('{"fin'), 'review_failed'], ['a wrong key', () => reply({ error: { type: 'authentication_error' } }, 401), 'bad_key'], ['no credit', () => reply({ error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }, 400), 'no_credit'], ['a busy service', () => reply({ error: { type: 'overloaded_error' } }, 529), 'busy'], ['a lost connection', () => new Error('x'), 'review_failed']]) { world = w2; r = await run('review.js', post(one)); check(name + ' is explained', r.body.error === want, r.body); }
  process.env.AI_PER_HOUR = '5'; world = () => stream(JSON.stringify(found)); for (let i = 0; i < 6; i++) last = await run('review.js', post(one, { ip: '7.7.7.7' })); check('readings are limited', last.status === 429);

  /* ---------- Holders ---------- */
  const people = { code: 1, result: { [A.toLowerCase()]: { holder_count: '10230', holders: [{ address: OWNER, percent: '0.6', is_contract: 0, is_locked: 0, tag: '' }, { address: POOL, percent: '0.2', is_contract: 1, is_locked: 1, tag: 'Lock\u202e' }, { address: 'junk', percent: '9' }] } } };
  world = () => reply(people); r = await look('holders', { chain: '56', address: A }); check('holders are read', r.status === 200 && r.body.list.length === 2 && r.body.list[0].share === .6 && r.body.list[1].locked && r.body.list[1].tag === 'Lock' && r.body.count === 10230, r.body);
  world = () => reply({ code: 1, result: {} }); r = await look('holders', { chain: '56', address: A }); check('no holder list is not an error page', r.status === 404);

  fs.rmSync(box, { recursive: true, force: true }); console.log((n - bad) + ' of ' + n + ' server tests passed'); process.exit(bad ? 1 : 0);
})();
