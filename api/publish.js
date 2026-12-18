// POST /api/publish   Adds a finished audit to the website, or takes one down.
// It saves the PDF and its details to the audits folder of your GitHub project; Vercel then updates the site.
// Needs two settings in Vercel: GITHUB_TOKEN (may change contents of this one project only) and GITHUB_REPO (owner/name).
const { isTeam, fromThisSite, tooMany, getJSON, readBody, text } = require('./_shared');
const LIST = 'audits/list.json';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method' }); }
  if (!isTeam(req)) return res.status(401).json({ error: 'signed_out' });
  if (!fromThisSite(req)) return res.status(403).json({ error: 'forbidden' });
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO || '';
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return res.status(503).json({ error: 'not_configured' });
  if (tooMany(req, 'publish', 20, 3600000)) return res.status(429).json({ error: 'rate_limited' });
  const b = readBody(req); if (!b) return res.status(400).json({ error: 'bad_request' });

  const gh = (method, file, body) => getJSON(`https://api.github.com/repos/${repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}`, { method, headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'apptochain', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }, 20000, 9e6);
  const readList = async () => {
    const r = await gh('GET', LIST);
    if (r.status === 404) return { items: [], sha: undefined };
    if (!r.ok || !r.body || typeof r.body.content !== 'string') throw new Error('list ' + r.status);
    const j = JSON.parse(Buffer.from(r.body.content, 'base64').toString('utf8')); if (!Array.isArray(j)) throw new Error('list is not a list');
    return { items: j, sha: r.body.sha };
  };
  // Someone else may save the list at the same moment, so read it again and retry once
  const saveList = async (change, message) => { for (let i = 0; i < 2; i++) { const { items, sha } = await readList(); const r = await gh('PUT', LIST, { message, content: Buffer.from(JSON.stringify(change(items), null, 2) + '\n').toString('base64'), ...(sha ? { sha } : {}) }); if (r.ok) return; if (r.status !== 409 && r.status !== 422) throw new Error('save ' + r.status); } throw new Error('save clash'); };

  try {
    if (b.remove) {
      const file = text(b.remove, 120); if (!/^[\w][\w .()-]*\.pdf$/i.test(file)) return res.status(400).json({ error: 'bad_request' });
      const old = await gh('GET', 'audits/' + file); if (old.status === 404) return res.status(404).json({ error: 'not_found' }); if (!old.ok) throw new Error('find ' + old.status);
      const gone = await gh('DELETE', 'audits/' + file, { message: 'Take down audit: ' + file, sha: old.body.sha }); if (!gone.ok) throw new Error('remove ' + gone.status);
      await saveList(items => items.filter(x => x.file !== file), 'Update the audit list');
      return res.status(200).json({ done: true });
    }
    const name = text(b.name, 80), date = text(b.date, 10), pdf = typeof b.pdf === 'string' ? b.pdf : '';
    if (!name || !/^20\d\d-\d\d-\d\d$/.test(date) || !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf)) return res.status(400).json({ error: 'bad_request' });
    const raw = Buffer.from(pdf, 'base64');
    if (raw.length > 3.1e6) return res.status(413).json({ error: 'too_large' });
    if (raw.subarray(0, 5).toString('latin1') !== '%PDF-') return res.status(400).json({ error: 'not_pdf' });
    const kind = text(b.kind, 60) || 'Security audit', slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50), short = /^token/i.test(kind) ? name.replace(/\s*token$/i, '') : name, file = `${slug(short) || slug(name) || 'Audit'}-${slug(kind) || 'audit'}-${date}.pdf`;
    const there = await gh('GET', 'audits/' + file), n = v => (Number.isInteger(v) && v >= 0 && v < 1000 ? v : 0), c = b.counts && typeof b.counts === 'object' ? b.counts : null;
    const put = await gh('PUT', 'audits/' + file, { message: 'Publish audit: ' + name, content: pdf, ...(there.ok && there.body ? { sha: there.body.sha } : {}) });
    if (!put.ok) throw new Error('upload ' + put.status);
    const entry = { file, name, kind, date, summary: text(b.summary, 400), network: text(b.network, 40), address: /^0x[0-9a-fA-F]{40}$/.test(b.address) ? b.address : '', reviewer: text(b.reviewer, 80), ...(c ? { counts: { critical: n(c.critical), high: n(c.high), medium: n(c.medium), low: n(c.low) } } : {}) };
    await saveList(items => [entry, ...items.filter(x => x.file !== file)], 'Update the audit list');
    return res.status(200).json({ done: true, file });
  } catch (e) { console.error('publish:', e.message); return res.status(502).json({ error: /40[13]/.test(e.message) ? 'no_access' : 'not_saved' }); }
};
