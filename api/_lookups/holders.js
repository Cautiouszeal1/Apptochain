// /api/lookup?what=holders&chain=56&address=0x...
// The largest holders of a token, from GoPlus, a public token data service. No key is needed.
const { getJSON, text } = require('../_shared');

module.exports = async (req, res, { chain, address }) => {
  const r = await getJSON(`https://api.gopluslabs.io/api/v1/token_security/${chain}?contract_addresses=${address}`, null, 10000);
  const t = r.ok && r.body && r.body.result && (r.body.result[address.toLowerCase()] || r.body.result[address]);
  if (!t || !Array.isArray(t.holders) || !t.holders.length) return res.status(404).json({ error: 'no_holders' });
  const list = t.holders.slice(0, 10).filter(h => h && /^0x[0-9a-fA-F]{40}$/.test(h.address)).map(h => {
    const p = Number(h.percent);
    return { address: h.address, share: Number.isFinite(p) && p >= 0 && p <= 1 ? p : 0, contract: Number(h.is_contract) === 1, locked: Number(h.is_locked) === 1, tag: text(h.tag, 60) };
  });
  return res.status(200).json({ by: 'GoPlus', at: Date.now(), count: /^\d{1,12}$/.test(String(t.holder_count)) ? Number(t.holder_count) : null, list });
};
