// GET /api/audits   The list behind "Published audits" on the website.
// Any PDF placed in the audits folder appears by itself. Details come from audits/list.json when it has them.
const fs = require('fs'), path = require('path');
const DIR = path.join(process.cwd(), 'audits');

const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, n) : '');
const whole = v => (Number.isInteger(v) && v >= 0 && v < 1000 ? v : 0);

module.exports = (req, res) => {
  let files = [], list = [];
  try { files = fs.readdirSync(DIR).filter(f => /^[\w][\w .()-]*\.pdf$/i.test(f)); } catch (e) { /* none yet */ }
  try { const j = JSON.parse(fs.readFileSync(path.join(DIR, 'list.json'), 'utf8')); if (Array.isArray(j)) list = j.filter(x => x && typeof x === 'object'); } catch (e) { /* no details yet */ }
  const out = files.map(file => {
    const x = list.find(y => y.file === file) || {}, day = /(20\d\d)-?(\d\d)-?(\d\d)/.exec(file), bare = file.replace(/\.pdf$/i, '').replace(/[_-]*20\d\d-?\d\d-?\d\d[_-]*/, ' ').replace(/[_-]+/g, ' ').trim();
    const n = x.counts && typeof x.counts === 'object' ? { critical: whole(x.counts.critical), high: whole(x.counts.high), medium: whole(x.counts.medium), low: whole(x.counts.low) } : null;
    return { file, name: clean(x.name, 80) || bare || 'Audit report', kind: clean(x.kind, 60), date: /^20\d\d-\d\d-\d\d$/.test(x.date) ? x.date : day ? `${day[1]}-${day[2]}-${day[3]}` : '', summary: clean(x.summary, 400), network: clean(x.network, 40), address: /^0x[0-9a-fA-F]{40}$/.test(x.address) ? x.address : '', reviewer: clean(x.reviewer, 80), open: n };
  }).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
  res.status(200).json({ audits: out });
};
