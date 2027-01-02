// /api/lookup?what=...   Lookups for the team's private tool. Every call needs a signed-in team member.
const { CHAINS, isAddress, isTeam, fromThisSite, tooMany } = require('./_shared');
const CHAIN = { source: require('./_lookups/source'), token: require('./_lookups/token'), live: require('./_lookups/live'), holders: require('./_lookups/holders'), nft: require('./_lookups/nft') };
const OTHER = { repo: require('./_lookups/repo'), deps: require('./_lookups/deps') };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const what = String(req.query.what || '');
  if (!isTeam(req)) return res.status(404).json({ error: 'not_found' }); // strangers are not told this exists
  if (req.method !== (what === 'deps' ? 'POST' : 'GET')) return res.status(405).json({ error: 'method' });
  if (req.method === 'POST' && !fromThisSite(req)) return res.status(403).json({ error: 'forbidden' });
  if (tooMany(req, 'lookup', 90, 600000)) return res.status(429).json({ error: 'rate_limited' });
  try {
    if (Object.hasOwn(OTHER, what)) return await OTHER[what](req, res);
    if (!Object.hasOwn(CHAIN, what)) return res.status(404).json({ error: 'not_found' });
    const chain = String(req.query.chain || ''), address = String(req.query.address || '');
    if (!Object.hasOwn(CHAINS, chain) || !isAddress(address)) return res.status(400).json({ error: 'bad_request' });
    return await CHAIN[what](req, res, { chain, address });
  } catch (e) { console.error('lookup', what, e.message); return res.status(502).json({ error: 'lookup_failed' }); }
};
