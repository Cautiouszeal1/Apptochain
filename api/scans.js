// /api/scans   Scan history for the team, kept in Upstash Redis.
//   GET  /api/scans               newest scans (summaries)
//   GET  /api/scans?id=SCN-…      one scan in full
//   POST /api/scans  { scan }     save a scan; answers { id }
//   POST /api/scans  { remove }   delete a scan
// Strangers get 404, as for every team route. Nothing here is shown to visitors.
const { isTeam, fromThisSite, tooMany, readBody, text } = require('./_shared');
const store = require('./_store');

const SEV = ['critical', 'high', 'medium', 'low', 'info'], KINDS = ['contract', 'token', 'website', 'app', 'full'], STATES = ['passed', 'failed', 'skipped', 'error'];
const ID = /^SCN-\d{8}-[0-9A-F]{8}$/;
const whole = (v, max) => Math.max(0, Math.min(max || 1e9, Math.floor(Number(v) || 0)));

// Keeps only known fields, with limits, so one bad request can't fill the database.
function clean(s) {
  if (!s || typeof s !== 'object' || !KINDS.includes(s.kind)) return null;
  const counts = {}; SEV.forEach(k => { counts[k] = whole((s.counts || {})[k], 100000); });
  const findings = (Array.isArray(s.findings) ? s.findings : []).slice(0, 400).map(f => ({ id: text(f.id, 40), title: text(f.title, 200), sev: SEV.includes(f.sev) ? f.sev : 'info', state: text(f.state, 30), where: text(f.where, 200), lines: (Array.isArray(f.lines) ? f.lines : []).slice(0, 30).map(n => whole(n, 1e6)), by: text(f.by, 40), evidence: text(f.evidence, 1200), reason: text(f.reason, 600) }));
  const stages = (Array.isArray(s.stages) ? s.stages : []).slice(0, 200).map(x => ({ name: text(x.name, 120), state: STATES.includes(x.state) ? x.state : 'skipped', detail: text(x.detail, 400), ms: whole(x.ms, 6e5) }));
  const files = (Array.isArray(s.files) ? s.files : []).slice(0, 400).map(f => ({ name: text(f.name, 200), sha: /^[0-9a-f]{64}$/.test(f.sha || '') ? f.sha : '', lines: whole(f.lines, 1e7) }));
  return {
    kind: s.kind, name: text(s.name, 80) || 'Scan', target: text(s.target, 200), network: text(s.network, 40), createdAt: whole(s.createdAt) || Date.now(), finishedAt: whole(s.finishedAt), ms: whole(s.ms, 36e5),
    config: { scanner: text(s.config && s.config.scanner, 40), checks: whole(s.config && s.config.checks, 1000), compiler: text(s.config && s.config.compiler, 80), source: text(s.config && s.config.source, 120) },
    fingerprint: /^[0-9a-f]{64}$/.test(s.fingerprint || '') ? s.fingerprint : '', score: s.score === null ? null : whole(s.score, 100), counts, findings, stages, files,
    report: s.report && typeof s.report === 'object' ? { file: text(s.report.file, 160), sha: /^[0-9a-f]{64}$/.test(s.report.sha || '') ? s.report.sha : '', pages: whole(s.report.pages, 1000) } : null
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isTeam(req)) return res.status(404).json({ error: 'not_found' });
  if (req.method === 'POST' && !fromThisSite(req)) return res.status(403).json({ error: 'forbidden' });
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (tooMany(req, 'scans', 240, 600000)) return res.status(429).json({ error: 'rate_limited' });
  if (!store.configured()) return res.status(503).json({ error: 'not_configured' });
  try {
    if (req.method === 'GET') {
      const id = String(req.query.id || '');
      if (!id) return res.status(200).json({ scans: await store.listScans(100) });
      if (!ID.test(id)) return res.status(400).json({ error: 'bad_request' });
      const s = await store.getScan(id); return s ? res.status(200).json({ scan: s }) : res.status(404).json({ error: 'no_such_scan' });
    }
    const b = readBody(req); if (!b) return res.status(400).json({ error: 'bad_request' });
    if (typeof b.remove === 'string') { if (!ID.test(b.remove)) return res.status(400).json({ error: 'bad_request' }); return res.status(200).json({ removed: await store.removeScan(b.remove) }); }
    if (JSON.stringify(b).length > 900000) return res.status(413).json({ error: 'too_large' });
    const s = clean(b.scan); if (!s) return res.status(400).json({ error: 'bad_request' });
    if (typeof b.scan.id === 'string' && ID.test(b.scan.id)) s.id = b.scan.id;
    return res.status(200).json(await store.saveScan(s));
  } catch (e) { console.error('scans', e.message); return res.status(502).json({ error: e.message === 'store_refused' ? 'store_refused' : 'store_failed' }); }
};
module.exports.clean = clean;
