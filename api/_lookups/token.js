// /api/lookup?what=token&chain=56&address=0x...
// Reads public facts about a token straight from the blockchain, plus its market from DexScreener.
const { CHAINS, getJSON } = require('../_shared');
const { node } = require('../_chain');
const POWERS = require('../_selectors');

const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const DEAD = /^0x0{40}$|^0x0{36}dead$/i;

const word = (hex, i) => hex.slice(2 + i * 64, 2 + (i + 1) * 64);
const asNumber = hex => (hex && hex.length >= 66 ? BigInt('0x' + word(hex, 0)) : null);
const asAddress = hex => (hex && hex.length >= 66 && /^0{24}/.test(word(hex, 0)) ? '0x' + word(hex, 0).slice(24) : '');
function asText(hex) {
  if (!hex || hex.length < 66) return '';
  let bytes;
  if (hex.length === 66) bytes = word(hex, 0);
  else { const n = Number(BigInt('0x' + word(hex, 1) || '0x0')); if (!(n > 0 && n <= 256)) return ''; bytes = hex.slice(130, 130 + n * 2); }
  return Buffer.from(bytes, 'hex').toString('utf8').replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, 80);
}
function units(n, decimals) {
  if (n === null) return '';
  const d = decimals === null ? 0 : Math.min(Number(decimals), 36), s = n.toString().padStart(d + 1, '0');
  return d ? s.slice(0, -d) : s;
}

module.exports = async (req, res, { chain: id, address }) => {
  const chain = CHAINS[id], ask = node(chain);
  let code, block;
  try { block = (await ask('eth_getBlockByNumber', ['latest', false])).result; code = (await ask('eth_getCode', [address, block.number])).result; } catch (e) { console.error('node', e.message); return res.status(502).json({ error: 'lookup_failed' }); }
  if (!code || code === '0x') return res.status(200).json({ address, chain: chain.name, explorer: chain.explorer, isContract: false });
  const call = (to, data) => ask('eth_call', [{ to, data }, block.number]).then(r => r.result || null).catch(() => null);

  // Proxies: the code that really runs lives at another address
  let implementation = '', kind = '';
  const clone = /^0x363d3d373d3d3d363d73([0-9a-f]{40})/i.exec(code);
  if (clone) { implementation = '0x' + clone[1]; kind = 'clone'; }
  else {
    const slot = await ask('eth_getStorageAt', [address, IMPLEMENTATION_SLOT, block.number]).then(r => r.result).catch(() => null), a = asAddress(slot);
    if (a && !DEAD.test(a)) { implementation = a; kind = 'upgradeable'; }
  }
  let logic = code;
  if (implementation) logic = (await ask('eth_getCode', [implementation, block.number]).then(r => r.result).catch(() => null)) || code;

  const [name, symbol, dec, supply, owner, getOwner, paused, market, verified] = await Promise.all([
    call(address, '0x06fdde03'), call(address, '0x95d89b41'), call(address, '0x313ce567'), call(address, '0x18160ddd'),
    call(address, '0x8da5cb5b'), call(address, '0x893d20e8'), call(address, '0x5c975abb'),
    getJSON('https://api.dexscreener.com/latest/dex/tokens/' + address, null, 8000).catch(() => null),
    getJSON(`https://sourcify.dev/server/v2/contract/${id}/${address}`, null, 8000).catch(() => null)
  ]);
  const decimals = asNumber(dec), holder = asAddress(owner) || asAddress(getOwner);

  const low = logic.toLowerCase(), powers = {};
  for (const [group, list] of Object.entries(POWERS)) {
    const hit = [...new Set(Object.entries(list).filter(([sel]) => low.includes('63' + sel)).map(([, fn]) => fn.split('(')[0]))];
    if (hit.length) powers[group] = hit;
  }

  let trade = null;
  if (market && market.ok && market.body) {
    const pairs = (Array.isArray(market.body.pairs) ? market.body.pairs : []).filter(p => p && p.chainId === chain.dex && p.baseToken && String(p.baseToken.address).toLowerCase() === address.toLowerCase());
    if (pairs.length) {
      const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0), sum = f => pairs.reduce((n, p) => n + num(f(p)), 0);
      const top = pairs.slice().sort((a, b) => num(b.liquidity && b.liquidity.usd) - num(a.liquidity && a.liquidity.usd))[0], born = Math.min(...pairs.map(p => num(p.pairCreatedAt)).filter(Boolean));
      trade = { pairs: pairs.length, liquidity: sum(p => p.liquidity && p.liquidity.usd), volume: sum(p => p.volume && p.volume.h24), price: num(top.priceUsd), created: Number.isFinite(born) ? born : 0, url: /^https:\/\/dexscreener\.com\//.test(top.url || '') ? top.url : '' };
    } else trade = { pairs: 0 };
  }

  return res.status(200).json({
    address, chainId: Number(id), chain: chain.name, explorer: chain.explorer, isContract: true, block: { number: Number(BigInt(block.number)), time: Number(BigInt(block.timestamp || 0)) * 1000 },
    name: asText(name), symbol: asText(symbol), decimals: decimals === null ? null : Number(decimals), supply: units(asNumber(supply), decimals),
    owner: holder, ownerKnown: owner !== null || getOwner !== null, renounced: !!holder && DEAD.test(holder),
    paused: paused === null ? null : asNumber(paused) === 1n, proxy: implementation ? { kind, address: implementation } : null,
    powers, market: trade, verified: !verified ? null : verified.ok ? !!(verified.body && verified.body.match) : verified.status === 404 ? false : null
  });
};
