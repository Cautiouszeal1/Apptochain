// /api/site   Live website checks for the team, after the site's owner has proved control.
//   GET  /api/site?host=example.com            the proof value to publish, and where to put it
//   POST /api/site { host }                    checks the proof; if it is there, runs the read-only checks
// Strangers get 404. Only public hostnames are accepted, and every request is checked against private addresses.
const { isTeam, fromThisSite, tooMany, readBody } = require('./_shared');
const W = require('./_web');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isTeam(req)) return res.status(404).json({ error: 'not_found' });
  if (req.method === 'POST' && !fromThisSite(req)) return res.status(403).json({ error: 'forbidden' });
  const secret = String(process.env.TEAM_PASSWORD || '');
  const host = W.cleanHost(req.method === 'GET' ? req.query.host : (readBody(req) || {}).host);
  if (!host) return res.status(400).json({ error: 'bad_host' });
  const proof = W.proofValue(host, secret);
  if (req.method === 'GET') return res.status(200).json({ host, value: proof, file: 'https://' + host + W.PROOF_FILE, dns: W.PROOF_DNS + '.' + host });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (tooMany(req, 'site', 12, 600000)) return res.status(429).json({ error: 'rate_limited' });
  const w = W.make();
  try { await W.publicHost(host); } catch (e) { return res.status(400).json({ error: e.message === 'private_address' ? 'private_address' : 'no_address' }); }
  const p = await w.checkProof(host, secret);
  if (!p.ok) return res.status(403).json({ error: 'no_proof', value: proof, file: 'https://' + host + W.PROOF_FILE, dns: W.PROOF_DNS + '.' + host });
  try { const r = await w.run(host); return res.status(200).json({ ...r, proof: p.method }); }
  catch (e) { console.error('site', e.message); return res.status(502).json({ error: 'check_failed' }); }
};
