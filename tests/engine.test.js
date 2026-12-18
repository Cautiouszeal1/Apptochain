/* Run with: node tests/engine.test.js
   Every library entry must find its own "bad" example and stay quiet on its "good" one. */
const T = '../api/_tool/', E = require(T + 'engine.js'), L = require(T + 'library.js'), A = require(T + 'appscan.js'), AL = require(T + 'applibrary.js');
let bad = 0, n = 0;
const check = (name, ok, extra) => { n++; if (!ok) { bad++; console.log('FAIL', name, extra || ''); } };
const ids = r => [...new Set(r.findings.map(f => f.id))];

L.forEach(x => {
  const b = E.scan(x.bad, L), g = E.scan(x.good, L);
  check(x.id + ' finds its bad example', ids(b).includes(x.id), 'got: ' + ids(b));
  check(x.id + ' ignores its good example', !ids(g).includes(x.id), 'line ' + (g.findings.find(f => f.id === x.id) || {}).line);
  check(x.id + ' has a severity', x.sev in E.RANK);
});
check('ids are unique', new Set([...L, ...AL].map(x => x.id)).size === L.length + AL.length);
AL.forEach(x => {
  check(x.id + ' has a severity', x.sev in E.RANK);
  if (x.id === 'app-known-bug') return; // needs the OSV database
  const run = text => A.scan([{ name: x.file, text }], AL).findings.map(f => f.id);
  check(x.id + ' finds its bad example', run(x.bad).includes(x.id), 'got: ' + run(x.bad));
  check(x.id + ' ignores its good example', !run(x.good).includes(x.id), 'got: ' + run(x.good));
});
const app = (name, text) => A.scan([{ name, text }], AL).findings.map(f => f.id);
check('comments are not code', !app('api/a.js', '// const privateKey = "' + '0x' + 'ab12'.repeat(16) + '"\n/* eval(x) */').length);
check('words in quotes are not code', !app('src/a.js', 'const help = "never call eval(userInput) or innerHTML = x";').length);
check('escaped HTML is fine', !app('src/a.js', 'box.innerHTML = `<b>${esc(user.name)}</b>`;').includes('app-html'));
check('fixed HTML is fine', !app('src/a.js', "box.innerHTML = '<b>Loading</b>';").includes('app-html'));
check('a warning about seed phrases is fine', !app('a.html', '<p>Never type your seed phrase here.</p><input name="email">').includes('app-seed-prompt'));
check('a local script is fine', !app('a.html', '<script src="/a.js"></script>').includes('app-script'));
check('a pinned script is fine', !app('a.html', '<script src="https://cdn.example.com/a.js" integrity="sha384-x" crossorigin></script>').includes('app-script'));
check('placeholder keys are fine', !app('api/a.js', 'const apiSecret = "your-secret-here-123";').includes('app-secret'));
['', '<script>', '`${`${', "'", '/', '/*', 'a/b/c/d', '{"dependencies":', '<input', 'x='.repeat(5000)].forEach((t, i) => ['a.js', 'a.html', 'package.json', '.env', 'package-lock.json'].forEach(n => { try { A.scan([{ name: n, text: t }], AL); check('odd app input', true); } catch (e) { check('odd app input ' + i + ' ' + n, false, e.stack.split('\n').slice(0, 2).join(' ')); } }));

// Cases that once went wrong
const has = (src, id) => ids(E.scan(src, L)).includes(id);
const vault = guard => `contract V { mapping(address => uint) s; ${guard[0]} function out() external ${guard[1]} { ${guard[2]} uint d = s[msg.sender]; (bool ok, ) = msg.sender.call{value: d}(""); require(ok); s[msg.sender] = 0; ${guard[3] || ''} } }`;
check('the word block is not a lock', has(vault(['', '', 'require(block.timestamp > 5);']), 'reentrancy'));
check('a nonReentrant guard is respected', !has(vault(['', 'nonReentrant', '']), 'reentrancy'));
check('a hand-written lock is respected', !has(vault(['bool locked;', '', 'require(!locked); locked = true;', 'locked = false;']), 'reentrancy'));
check('a locked-until date is not a lock', has(vault(['uint unlockTime;', '', 'require(unlockTime < block.timestamp);']), 'reentrancy'));
check('paying through a helper is seen', has('contract V { mapping(address => uint) s; function _pay(address to, uint n) internal { (bool ok, ) = to.call{value: n}(""); require(ok); } function out() external { uint d = s[msg.sender]; _pay(msg.sender, d); s[msg.sender] = 0; } }', 'reentrancy'));
check('a deny list is not permission', has('contract A { address owner; mapping(address => bool) blocked; function setOwner(address n) external { require(!blocked[msg.sender]); owner = n; } }', 'open-owner'));
check('an allow list is permission', !has('contract A { address owner; mapping(address => bool) admins; function setOwner(address n) external { require(admins[msg.sender]); owner = n; } }', 'open-owner'));
check('if-revert is permission', !has('contract A { address owner; error No(); function setOwner(address n) external { if (msg.sender != owner) revert No(); owner = n; } }', 'open-owner'));
check('accepting ownership is fine', !has('contract A { address owner; address pendingOwner; function acceptOwnership() external { require(msg.sender == pendingOwner); owner = pendingOwner; } }', 'open-owner'));
check('a base contract in another file is followed', !E.scan([{ name: 'a.sol', text: 'import "./b.sol"; contract A is B { function setOwner(address n) external mine { owner = n; } }' }, { name: 'b.sol', text: 'contract B { address owner; modifier mine() { require(owner == msg.sender); _; } }' }], L).findings.some(f => f.id === 'open-owner'));
check('comments and text are ignored', E.scan('contract A { string public x = "selfdestruct(msg.sender)"; /* tx.origin delegatecall */ }', L).score === 100);

// Lessons from real projects
const facts = (name, text) => A.scan([{ name, text }], AL).facts;
check('a site’s own prepared message is not an error leak', !app('api/a.js', "class Problem extends Error {}\nmodule.exports = async (req, res) => { try { await x(); } catch (e) { if (e instanceof Problem) return res.status(e.status).json({ error: e.message }); return res.status(500).json({ error: 'Try again' }); } };").includes('app-error'));
check('a raw error message still is', app('api/a.js', "module.exports = async (req, res) => { try { await x(); } catch (e) { if (e instanceof Error) return res.status(500).json({ error: e.message }); } };").includes('app-error'));
check('settings behind a short name are listed', Object.keys(facts('api/a.js', "const env = process.env;\nconst { OTHER_KEY, AI_MODEL = 'x' } = process.env;\nmodule.exports = (req, res) => res.json(Boolean(env.GROQ_API_KEY || env['x']));").env).sort().join() === 'AI_MODEL,GROQ_API_KEY,OTHER_KEY');
check('a web address is not a database', !facts('a.js', "const FREE = /(firebaseapp\\.com|web\\.app)$/; const url = 'https://supabase.com/docs';").stores['Firebase or Supabase'] && !!facts('a.js', "import { createClient } from '@supabase/supabase-js';").stores['Firebase or Supabase']);

// The engine must survive any input
['', '   ', 'hello world', 'contract', 'contract A', 'contract A {', 'contract A { function f(', 'function f() {}', '}}}}((((', '"unclosed', '/* unclosed', 'pragma solidity', 'contract A { mapping(address => mapping(address => uint)) x; function f() external { x[msg.sender', 'contract A is B( { }', 'struct S { uint a; } enum E { X }', 'contract A { using X for Y; error E(); event V(uint a); type T is uint; uint[] public a = [1,2]; }', '\u0000\uFFFF', 'contract A is A { }', 'contract A is B { } contract B is A { }'].forEach((s, i) => {
  try { const r = E.scan(s, L); check('odd input ' + i, r.score >= 0 && r.score <= 100); } catch (e) { check('odd input ' + i, false, JSON.stringify(s) + ' ' + e.stack.split('\n').slice(0, 2).join(' ')); }
});
const big = L.map(x => x.bad).join('\n').repeat(20), t = Date.now(); E.scan(big, L);
check('large input is quick', Date.now() - t < 8000, (Date.now() - t) + ' ms for ' + big.length + ' characters');
check('a clean contract scores 100', E.scan('pragma solidity 0.8.24;\ncontract A { uint public x; function f(uint y) external { x = y; } }', L).score === 100);
console.log((n - bad) + ' of ' + n + ' tests passed, ' + L.length + ' contract checks and ' + AL.length + ' app checks');
process.exit(bad ? 1 : 0);
