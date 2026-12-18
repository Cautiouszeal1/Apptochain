// Builds two practice reports, to check how PDFs look. They are not on the website.
// Run: node tests/make-samples.js
const fs = require('fs'), path = require('path'), T = '../api/_tool/';
const E = require(T + 'engine.js'), L = require(T + 'library.js'), A = require(T + 'appscan.js'), AL = require(T + 'applibrary.js'), R = require(T + 'report.js'), X = require(T + 'examples.js');
const library = {}; [...L, ...AL].forEach(x => { library[x.id] = x; });
const now = Date.parse('2026-12-18T09:00:00Z'), out = path.join(__dirname, 'samples');

async function make(kind, id, name, file, details) {
  const files = X.find(x => x.id === id).files, app = A.scan(files.filter(f => !/\.sol$/.test(f.name)), AL), result = E.scan(files.filter(f => /\.sol$/.test(f.name)), L);
  result.findings = [...result.findings, ...app.findings];
  const r = await R.build({ kind, name, files, result, app, library, counts: { contract: L.length, app: AL.length }, score: E.score, now, details });
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, file), r.bytes);
  console.log(file, r.pages + ' pages', Math.round(r.bytes.length / 1024) + ' KB', 'score ' + r.score, JSON.stringify(r.open));
}
(async () => {
  await make('token', 'P-002', 'Taxed Token', 'Sample-Token-Audit.pdf', { client: 'Practice token', symbol: 'TAXD', about: 'A practice token that Apptochain wrote with common traps in it. It was never deployed and has no holders.' });
  await make('full', 'P-004', 'Piggy Vault', 'Sample-Full-Audit.pdf', { client: 'Practice project', about: 'A practice savings app that Apptochain wrote with mistakes in it on purpose: one contract, a web page and two server files. It was never deployed and has no users.' });
})();
