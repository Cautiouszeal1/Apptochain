/* Run with: node tests/api.test.js
   Tests the server functions with stand-ins for every outside service. Nothing here touches the internet. */
let bad = 0, n = 0;
const check = (name, ok, extra) => { n++; if (!ok) { bad++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };
const A = '0x' + 'a1'.repeat(20), IMPL = '0x' + 'b2'.repeat(20), OWNER = '0x' + 'c3'.repeat(20);
const w = h => h.replace(/^0x/, '').padStart(64, '0'), str = t => '0x' + w('20') + w(t.length.toString(16)) + Buffer.from(t).toString('hex').padEnd(64, '0');
let world, calls;
const reply = (body, status) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: status || 200 });
global.fetch = async (url, o) => { url = String(url); calls.push({ url, o }); const r = await world(url, o && o.body ? JSON.parse(o.body) : null); if (r instanceof Error) throw r; return r; };
console.error = () => {};
let ip = 0;
async function run(file, req) {
  calls = []; const out = { status: 0, headers: {}, body: null };
  const res = { setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; }, status: s => { out.status = s; return res; }, json: b => { out.body = b; return res; } };
  await require('../api/' + file)({ method: 'GET', query: {}, ...req, headers: { host: 'site.test', 'x-forwarded-for': req.ip || '10.0.0.' + (++ip), ...(req.headers || {}) } }, res);
  return out;
}
const post = (body, headers, from) => ({ method: 'POST', body, headers: { origin: 'https://site.test', ...(headers || {}) }, ip: from });

(async () => {
  let r;
  // Status never leaks a key
  process.env.ANTHROPIC_API_KEY = 'secret-key'; r = await run('status.js', {});
  check('AI stays off until it is switched on', r.body.ai === false && r.body.live === true); check('status shows no key', !JSON.stringify(r.body).includes('secret'));
  process.env.AI_REVIEW = 'on'; r = await run('status.js', {}); check('AI can be switched on', r.body.ai === true); check('inbox is off by default', r.body.inbox === false);

  // Source lookup
  const src = { match: 'exact_match', sources: { 'A.sol': { content: 'contract A {}' } }, compilation: { name: 'A', compilerVersion: '0.8.24' } };
  world = () => reply(src); r = await run('source.js', { query: { chain: '56', address: A } });
  check('source is returned', r.status === 200 && r.body.files[0].text === 'contract A {}' && r.body.name === 'A', r.body); check('asks the documented address', calls[0].url.startsWith('https://sourcify.dev/server/v2/contract/56/' + A + '?fields='), calls[0].url);
  for (const q of [{ chain: '999', address: A }, { chain: '56', address: '0x12' }, { chain: '56', address: A + '/../x' }, { chain: '__proto__', address: A }, {}]) { world = () => new Error('must not be called'); r = await run('source.js', { query: q }); check('bad input is refused ' + JSON.stringify(q).slice(0, 40), r.status === 400 && !calls.length, r); }
  world = () => reply({ match: null }, 404); r = await run('source.js', { query: { chain: '1', address: A } }); check('unpublished source', r.status === 404 && r.body.error === 'not_verified');
  world = () => new Error('down'); r = await run('source.js', { query: { chain: '1', address: A } }); check('service down is not called unpublished', r.status === 502 && r.body.error === 'lookup_failed');
  world = u => reply(u.includes(IMPL) ? { ...src, compilation: { name: 'Logic' } } : { ...src, proxyResolution: { isProxy: true, implementations: [{ address: IMPL }] } }); r = await run('source.js', { query: { chain: '1', address: A } }); check('a proxy leads to the real code', r.body.name === 'Logic' && r.body.proxy === IMPL && r.body.usedImplementation, r.body);
  process.env.ETHERSCAN_API_KEY = 'k'; world = u => (u.includes('sourcify') ? reply({}, 404) : reply({ result: [{ SourceCode: '{{"sources":{"B.sol":{"content":"contract B {}"}}}}', ContractName: 'B' }] })); r = await run('source.js', { query: { chain: '1', address: A } }); check('explorer fallback', r.body.from === 'Etherscan' && r.body.files[0].name === 'B.sol', r.body); delete process.env.ETHERSCAN_API_KEY;
  world = () => reply(src); let last; for (let i = 0; i < 31; i++) last = await run('source.js', { query: { chain: '56', address: A }, ip: '9.9.9.9' }); check('lookups are limited', last.status === 429);

  // Token facts
  const code = '0x6080' + '6340c10f19' + '638456cb59' + '00'; let owner = OWNER, slot = '0x' + w('0');
  const chain = (u, b) => {
    if (u.includes('dexscreener')) return reply({ pairs: [{ chainId: 'bsc', baseToken: { address: A.toUpperCase().replace('0X', '0x') }, liquidity: { usd: 5000 }, volume: { h24: 12 }, priceUsd: '0.5', pairCreatedAt: 1700000000000, url: 'https://dexscreener.com/bsc/x' }, { chainId: 'ethereum', baseToken: { address: A }, liquidity: { usd: 9e9 } }, { chainId: 'bsc', baseToken: { address: IMPL }, liquidity: { usd: 9e9 } }] });
    if (u.includes('sourcify')) return reply({ match: 'match' });
    if (b.method === 'eth_getCode') return reply({ result: b.params[0] === IMPL ? '0x63a9059cbb' + '63f9f92be4' : code });
    if (b.method === 'eth_getStorageAt') return reply({ result: slot });
    const m = { '0x06fdde03': str('My Token'), '0x95d89b41': str('MTK'), '0x313ce567': '0x' + w('12'), '0x18160ddd': '0x' + w((1000n * 10n ** 18n).toString(16)), '0x8da5cb5b': '0x' + w(owner), '0x5c975abb': '0x' + w('0') }[b.params[0].data];
    return reply(m ? { result: m } : { error: { message: 'execution reverted' } });
  };
  world = chain; r = await run('token.js', { query: { chain: '56', address: A } });
  check('token facts', r.body.name === 'My Token' && r.body.symbol === 'MTK' && r.body.supply === '1000' && r.body.decimals === 18, r.body); check('owner is read', r.body.owner === OWNER && !r.body.renounced, r.body.owner); check('powers are read from the code', r.body.powers.mint && r.body.powers.pause && !r.body.powers.fees, r.body.powers);
  check('only its own pairs on this chain count', r.body.market.liquidity === 5000 && r.body.market.pairs === 1, r.body.market); check('not paused', r.body.paused === false); check('published', r.body.verified === true); check('no proxy', r.body.proxy === null);
  owner = '0x' + '0'.repeat(40); r = await run('token.js', { query: { chain: '56', address: A } }); check('given-up ownership', r.body.renounced === true, r.body);
  slot = '0x' + w(IMPL); r = await run('token.js', { query: { chain: '56', address: A } }); check('upgradeable proxy', r.body.proxy.kind === 'upgradeable' && r.body.proxy.address === IMPL && r.body.powers.blocklist && !r.body.powers.mint, r.body); slot = '0x' + w('0');
  world = (u, b) => (b && b.method === 'eth_getCode' ? reply({ result: '0x' }) : chain(u, b)); r = await run('token.js', { query: { chain: '56', address: A } }); check('a wallet is not a contract', r.body.isContract === false);
  world = u => new Error('down'); r = await run('token.js', { query: { chain: '56', address: A } }); check('node down', r.status === 502);
  world = (u, b) => (u.includes('publicnode') ? reply('busy', 503) : chain(u, b)); r = await run('token.js', { query: { chain: '56', address: A } }); check('second node is tried', r.body.name === 'My Token', r);
  world = (u, b) => (u.includes('dexscreener') || u.includes('sourcify') ? new Error('down') : chain(u, b)); r = await run('token.js', { query: { chain: '56', address: A } }); check('market trouble does not break the check', r.status === 200 && r.body.market === null && r.body.verified === null, r.body);
  world = (u, b) => (b && b.method === 'eth_call' ? reply({ result: '0x' + 'ff'.repeat(96) }) : chain(u, b)); r = await run('token.js', { query: { chain: '56', address: A } }); check('nonsense answers are survived', r.status === 200 && r.body.name === '', r.body);

  // Requests
  const ok = { project: 'P', contact: 'me@x.test', notes: 'hello' };
  r = await run('request.js', post(ok)); check('needs setting up first', r.status === 503);
  process.env.TELEGRAM_BOT_TOKEN = 'T'; process.env.TELEGRAM_CHAT_ID = '5'; world = () => reply({ ok: true });
  r = await run('request.js', post(ok)); const sent = JSON.parse(calls[0].o.body); check('request is delivered', r.body.sent && sent.chat_id === '5' && /Project: P\nReply to: me@x.test/.test(sent.text) && sent.parse_mode === undefined, sent);
  r = await run('request.js', post(JSON.stringify(ok))); check('text bodies work', r.body.sent);
  r = await run('request.js', post({ project: 'P' })); check('contact is required', r.status === 400 && !calls.length);
  r = await run('request.js', post({ ...ok, website: 'spam' })); check('robots are dropped quietly', r.status === 200 && !calls.length);
  r = await run('request.js', post(ok, { origin: 'https://evil.test' })); check('other websites are refused', r.status === 403 && !calls.length);
  r = await run('request.js', { method: 'GET' }); check('only POST', r.status === 405);
  r = await run('request.js', post({ ...ok, notes: 'x'.repeat(90000) })); check('long notes are cut', JSON.parse(calls[0].o.body).text.length <= 4000);
  r = await run('request.js', post({ project: {}, contact: [] })); check('odd types are refused', r.status === 400);
  world = () => reply({ ok: false, description: 'chat not found' }, 400); r = await run('request.js', post(ok)); check('a failed delivery is admitted', r.status === 502 && r.body.error === 'not_sent');
  world = () => reply({ ok: true }); for (let i = 0; i < 6; i++) last = await run('request.js', post(ok, {}, '8.8.8.8')); check('requests are limited', last.status === 429);

  // AI review
  const good = { summary: 'S', findings: [{ severity: 'high', title: 'T', place: 'A.f', why: 'W', fix: 'F' }, { severity: 'weird', title: 5 }] };
  const say = (t, s) => reply({ content: [{ type: 'text', text: t }], stop_reason: s || 'end_turn' });
  world = () => say(JSON.stringify(good)); r = await run('review.js', post({ code: 'contract A {}', known: ['x'] })); const sentAI = JSON.parse(calls[0].o.body);
  check('review works', r.status === 200 && r.body.findings.length === 2 && r.body.findings[1].severity === 'medium', r.body); check('review request shape', sentAI.model === 'claude-sonnet-5-5' && sentAI.output_config.format.type === 'json_schema' && calls[0].o.headers['anthropic-version'] === '2026-10-21'); check('the key stays on the server', !JSON.stringify(r.body).includes('secret'));
  r = await run('review.js', post({ code: 'hello' })); check('review needs a contract', r.status === 400 && !calls.length);
  r = await run('review.js', post({ code: 'contract A {' + 'x'.repeat(70000) })); check('review has a size limit', r.status === 413 && !calls.length);
  r = await run('review.js', post({ code: 'contract A {}' }, { origin: 'https://evil.test' })); check('review refuses other websites', r.status === 403 && !calls.length);
  world = () => say('{"summary": "cut', 'max_tokens'); r = await run('review.js', post({ code: 'contract A {}' })); check('a cut-off answer is an error', r.status === 502);
  world = () => reply({ error: { type: 'overloaded_error' } }, 529); r = await run('review.js', post({ code: 'contract A {}' })); check('an AI error is passed on', r.status === 502);
  world = () => say(JSON.stringify(good)); for (let i = 0; i < 6; i++) last = await run('review.js', post({ code: 'contract A {}' }, {}, '7.7.7.7')); check('reviews are limited', last.status === 429);
  process.env.AI_REVIEW = 'off'; r = await run('review.js', post({ code: 'contract A {}' })); check('review can be switched off', r.status === 503);

  console.log((n - bad) + ' of ' + n + ' server tests passed'); process.exit(bad ? 1 : 0);
})();
