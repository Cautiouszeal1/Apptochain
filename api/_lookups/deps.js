// POST /api/lookup?what=deps with { packages: [{ name, version }] }
// Checks exact npm versions against OSV.dev, a free public database of known security problems.
const { getJSON, readBody } = require('../_shared');

module.exports = async (req, res) => {
  const b = readBody(req), list = (b && Array.isArray(b.packages) ? b.packages : []).filter(p => p && /^(@[\w.-]+\/)?[\w.-]{1,100}$/.test(p.name) && /^\d[\w.+-]{0,40}$/.test(p.version)).slice(0, 1000);
  if (!list.length) return res.status(400).json({ error: 'bad_request' });
  let r;
  try { r = await getJSON('https://api.osv.dev/v1/querybatch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: list.map(p => ({ package: { name: p.name, ecosystem: 'npm' }, version: p.version })) }) }, 20000); } catch (e) { return res.status(502).json({ error: 'lookup_failed' }); }
  if (!r.ok || !r.body || !Array.isArray(r.body.results)) return res.status(502).json({ error: 'lookup_failed' });
  const hits = r.body.results.map((x, i) => ({ ...list[i], ids: ((x && x.vulns) || []).map(v => String(v.id)).filter(v => /^[\w-]{4,40}$/.test(v)).slice(0, 20) })).filter(x => x.ids.length);
  const ids = [...new Set(hits.flatMap(h => h.ids))].slice(0, 24), detail = {};
  await Promise.all(ids.map(async id => { try { const v = await getJSON('https://api.osv.dev/v1/vulns/' + id, null, 8000); if (v.ok && v.body) detail[id] = { summary: String(v.body.summary || '').slice(0, 160), level: String((v.body.database_specific && v.body.database_specific.severity) || '').toLowerCase() }; } catch (e) { /* the ID alone is still useful */ } }));
  return res.status(200).json({ checked: list.length, hits, detail });
};
