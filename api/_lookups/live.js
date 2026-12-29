// /api/lookup?what=live&chain=56&address=0x...
// Tests a live token by asking a node "what would happen if…" at one fixed block.
// Nothing is sent or signed, and no coins are used. A test that could not run is reported as such.
const crypto = require('crypto');
const { CHAINS, isAddress, getJSON } = require('../_shared');
const { node } = require('../_chain');
const POWERS = require('../_selectors');

const STRANGER = '0x5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e', OTHER = '0xf01dab1ef01dab1ef01dab1ef01dab1ef01dab1e', ZERO = '0x' + '0'.repeat(40);
const COIN = { 56: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', 1: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', 8453: '0x4200000000000000000000000000000000000006', 42161: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', 10: '0x4200000000000000000000000000000000000006', 137: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', 43114: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7' };
const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const w = v => (typeof v === 'string' ? v.replace(/^0x/, '') : BigInt(v).toString(16)).padStart(64, '0');
const READS = /^(is|get|check)[A-Z]/; // these only read, so a stranger may call them

function input(signature) {
  const types = signature.slice(signature.indexOf('(') + 1, -1).split(',').filter(Boolean), head = [], tail = [];
  types.forEach(t => {
    if (t === 'address') head.push(w(STRANGER)); else if (t === 'bool' || /^u?int/.test(t)) head.push(w(1));
    else { head.push(w(32 * types.length + tail.join('').length / 2)); tail.push(t === 'address[]' ? w(1) + w(OTHER) : w(0)); }
  });
  return head.join('') + tail.join('');
}

module.exports = async (req, res, { chain: id, address }) => {
  const chain = CHAINS[id], ask = node(chain), tests = [];
  let block;
  try { block = (await ask('eth_getBlockByNumber', ['latest', false])).result; if (!block || !block.number) throw new Error('no block'); } catch (e) { return res.status(502).json({ error: 'lookup_failed' }); }
  const at = block.number;
  const call = (from, to, data, value) => ask('eth_call', [{ from, to, data, ...(value ? { value } : {}) }, at]).catch(e => ({ failed: true, why: e.message }));
  const token = (from, data, value) => call(from, address, data, value);
  const yes = r => !!r.result && (r.result === '0x' || BigInt(r.result.slice(0, 66)) === 1n), no = r => !!r.refused || (!!r.result && r.result.length >= 66 && BigInt(r.result.slice(0, 66)) === 0n);
  const num = r => { try { return r.result && r.result.length >= 66 ? BigInt(r.result.slice(0, 66)) : null; } catch (e) { return null; } };
  const why = r => (r.why ? 'It said: ' + r.why : '');
  const add = (name, expected, r, passed, detail) => tests.push({ name, expected, result: r && r.failed ? 'Not run' : passed ? 'Passed' : 'Failed', detail: r && r.failed ? 'The blockchain node did not answer.' : detail || '' });
  const skip = (name, expected, detail) => tests.push({ name, expected, result: 'Not run', detail });

  const codeAt = a => ask('eth_getCode', [a, at]).then(r => r.result).catch(() => '');
  const code = await codeAt(address);
  if (!code) return res.status(502).json({ error: 'lookup_failed' });
  if (code === '0x') return res.status(200).json({ isContract: false });
  let logic = code; const clone = /^0x363d3d373d3d3d363d73([0-9a-f]{40})/i.exec(code), slot = clone ? '' : await ask('eth_getStorageAt', [address, IMPLEMENTATION_SLOT, at]).then(r => r.result).catch(() => '');
  const impl = clone ? '0x' + clone[1] : slot && !/^0x0*$/.test(slot) ? '0x' + slot.slice(-40) : ''; if (impl) logic = (await codeAt(impl)) || code;

  // Basic answers
  const [name, symbol, decimals, supply] = await Promise.all(['06fdde03', '95d89b41', '313ce567', '18160ddd'].map(s => token(STRANGER, '0x' + s)));
  const lacking = [['name', name], ['symbol', symbol], ['decimals', decimals], ['total supply', supply]].filter(x => !x[1].result || x[1].result === '0x').map(x => x[0]), down = [name, symbol, decimals, supply].some(r => r.failed);
  add('Token answers basic questions', 'Name, symbol, decimals and total supply are returned', down ? { failed: true } : name, !lacking.length, lacking.length ? 'No answer for: ' + lacking.join(', ') + '.' : 'All four were returned.');

  // Someone who holds tokens, to test a real transfer
  const [market, owner, sourcify] = await Promise.all([
    getJSON('https://api.dexscreener.com/latest/dex/tokens/' + address, null, 8000).catch(() => null), token(STRANGER, '0x8da5cb5b'),
    getJSON(`https://sourcify.dev/server/v2/contract/${id}/${address}?fields=deployment`, null, 8000).catch(() => null)]);
  const pools = ((market && market.body && Array.isArray(market.body.pairs) && market.body.pairs) || []).filter(p => p && p.chainId === chain.dex && isAddress(p.pairAddress)).sort((a, b) => Number((b.liquidity || {}).usd || 0) - Number((a.liquidity || {}).usd || 0)).slice(0, 2).map(p => ['a trading pool', p.pairAddress]);
  const deployer = sourcify && sourcify.body && sourcify.body.deployment && sourcify.body.deployment.deployer, own = owner.result && owner.result.length >= 66 ? '0x' + owner.result.slice(26, 66) : '';
  let holder = null;
  for (const [kind, a] of [...pools, ...(isAddress(deployer) ? [['the wallet that deployed it', deployer]] : []), ...(isAddress(own) && own !== ZERO ? [['the owner', own]] : [])]) { const b = num(await token(STRANGER, '0x70a08231' + w(a))); if (b && b > 0n) { holder = { kind, address: a, balance: b }; break; } }

  const strangerHas = num(await token(STRANGER, '0x70a08231' + w(STRANGER))) || 0n, more = strangerHas + 1n;
  const T = (to, v) => '0xa9059cbb' + w(to) + w(v), F = (from, to, v) => '0x23b872dd' + w(from) + w(to) + w(v), A = (to, v) => '0x095ea7b3' + w(to) + w(v);
  const [zero, over, approve, approveZero] = await Promise.all([token(STRANGER, T(OTHER, 0)), token(STRANGER, T(OTHER, more)), token(STRANGER, A(OTHER, 1000)), token(STRANGER, A(ZERO, 1000))]);
  add('A transfer of zero works', 'Accepted, as the token standard asks', zero, yes(zero), yes(zero) ? '' : 'It was refused. Some exchanges and apps rely on this. ' + why(zero));
  add('Sending more than you hold is refused', 'Refused', over, no(over), no(over) ? why(over) : 'It was accepted.');
  add('A wallet can approve a spender', 'Accepted', approve, yes(approve), yes(approve) ? '' : 'It was refused. ' + why(approve));
  add('Approving the empty address is refused', 'Refused', approveZero, no(approveZero), no(approveZero) ? why(approveZero) : 'It was accepted. This is a minor difference, not a danger.');
  if (holder) {
    const some = holder.balance > 1000000n ? holder.balance / 1000000n : 1n;
    const [take, send, burn] = await Promise.all([token(STRANGER, F(holder.address, STRANGER, some)), token(holder.address, T(OTHER, some)), token(holder.address, T(ZERO, some))]);
    add('Taking tokens without approval is refused', 'Refused', take, no(take), no(take) ? why(take) : 'A stranger could take a holder’s tokens.');
    add('A holder can send tokens', 'Accepted', send, yes(send), (yes(send) ? 'Tested from ' : 'Refused when sent from ') + holder.kind + '. ' + (yes(send) ? '' : why(send)));
    add('Sending to the empty address is refused', 'Refused', burn, no(burn), no(burn) ? why(burn) : 'It was accepted, so tokens could be lost by mistake.');
  } else { ['Taking tokens without approval is refused', 'Sending to the empty address is refused'].forEach(t => skip(t, 'Refused', 'No wallet holding this token was found to test with.')); skip('A holder can send tokens', 'Accepted', 'No wallet holding this token was found to test with.'); }

  // Owner functions, tried by a stranger
  const low = logic.toLowerCase(), list = Object.entries(POWERS).filter(([k]) => k !== 'withdraw').flatMap(([k, g]) => Object.entries(g).filter(([s, f]) => low.includes('63' + s) && !READS.test(f)).map(([s, f]) => ({ k, s, f }))).slice(0, 24);
  if (list.length) {
    const tried = await Promise.all(list.map(async x => ({ ...x, r: await token(STRANGER, '0x' + x.s + input(x.f)) }))), open = tried.filter(x => x.r.result), shut = tried.filter(x => x.r.refused), lost = tried.filter(x => x.r.failed);
    const names = a => [...new Set(a.map(x => x.f.split('(')[0]))].join(', ');
    add('Strangers can’t use owner functions', 'Every attempt is refused', lost.length === tried.length ? { failed: true } : {}, !open.length, (open.length ? 'A stranger was allowed to call: ' + names(open) + '. ' : '') + (shut.length ? shut.length + ' refused: ' + names(shut) + '. ' : '') + (lost.length ? lost.length + ' could not be tested.' : ''));
  } else tests.push({ name: 'Strangers can’t use owner functions', expected: 'Every attempt is refused', result: 'Not needed', detail: 'None of the owner functions we know by name exist in this contract.' });

  const coins = await token(COIN[id], '0x', '0x1');
  add('Coins sent by mistake are refused', 'Refused', coins, !!coins.refused, coins.refused ? '' : 'The contract accepts plain ' + chain.coin + '. Check that it can be taken out again.');

  return res.status(200).json({
    isContract: true, address, chain: chain.name, block: { number: Number(BigInt(block.number)), time: Number(BigInt(block.timestamp || 0)) * 1000, hash: String(block.hash || '') },
    codeHash: crypto.createHash('sha256').update(Buffer.from(code.slice(2), 'hex')).digest('hex'), codeSize: (code.length - 2) / 2, holder: holder ? { kind: holder.kind, address: holder.address } : null, tests
  });
};
