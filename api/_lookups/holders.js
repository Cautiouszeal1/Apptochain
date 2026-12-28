// /api/lookup?what=holders&chain=56&address=0x...
// The largest holders of a token, from GoPlus, a public token data service. No key is needed.
const { getJSON, text } = require('../_shared');

module.exports = async (req, res, { chain, address }) => {
  const r = await getJSON(`https://api.gopluslabs.io/api/v1/token_security/${chain}?contract_addresses=${address}`, null, 10000);
  const t = r.ok && r.body && r.body.result && (r.body.result[address.toLowerCase()] || r.body.result[address]);
  if (!t) return res.status(404).json({ error: 'no_holders' });
  const num = v => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) ? n : null; };
  const creator = /^0x[0-9a-fA-F]{40}$/.test(t.creator_address || '') ? t.creator_address : '';
  // Facts GoPlus measures by trying a trade, worth knowing next to the holder list
  const market = { inDex: num(t.is_in_dex) === null ? null : num(t.is_in_dex) === 1, buyTax: num(t.buy_tax), sellTax: num(t.sell_tax), honeypot: num(t.is_honeypot) === null ? null : num(t.is_honeypot) === 1, creatorShare: num(t.creator_percent), lpLockedShare: Array.isArray(t.lp_holders) ? t.lp_holders.reduce((a, h) => a + (Number(h.is_locked) === 1 ? Number(h.percent) || 0 : 0), 0) : null };
  if (!Array.isArray(t.holders) || !t.holders.length) {
    // A brand-new token often has no holder list yet. The creator's share is still reported.
    if (!creator || market.creatorShare === null) return res.status(404).json({ error: 'no_holders' });
    return res.status(200).json({ by: 'GoPlus', at: Date.now(), count: null, list: [{ address: creator, share: Math.min(1, Math.max(0, market.creatorShare)), contract: false, locked: false, tag: 'deployer' }], partial: true, market });
  }
  const list = t.holders.slice(0, 10).filter(h => h && /^0x[0-9a-fA-F]{40}$/.test(h.address)).map(h => {
    const p = Number(h.percent);
    return { address: h.address, share: Number.isFinite(p) && p >= 0 && p <= 1 ? p : 0, contract: Number(h.is_contract) === 1, locked: Number(h.is_locked) === 1, tag: text(h.tag, 60) || (creator && h.address.toLowerCase() === creator.toLowerCase() ? 'deployer' : '') };
  });
  return res.status(200).json({ by: 'GoPlus', at: Date.now(), count: /^\d{1,12}$/.test(String(t.holder_count)) && Number(t.holder_count) > 0 ? Number(t.holder_count) : null, list, market });
};
