/* Apptochain audit tool: the team's screens for scanning, token checks, PDF reports and publishing. */
(function () {
  'use strict';
  const E = window.ApptoEngine, L = window.ApptoLibrary, A = window.ApptoAppScan, AL = window.ApptoAppLibrary, EXAMPLES = window.ApptoReports, R = window.ApptoReport;
  const $ = id => document.getElementById(id);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const ALL = [...L, ...AL], LIB = {}; ALL.forEach(x => { LIB[x.id] = x; });
  const COUNTS = { contract: L.length, app: AL.length };
  const SEV = ['critical', 'high', 'medium', 'low', 'info'], NAME = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Note' };
  const CHAINS = { 56: 'BNB Chain', 1: 'Ethereum', 8453: 'Base', 42161: 'Arbitrum One', 10: 'OP Mainnet', 137: 'Polygon', 43114: 'Avalanche C-Chain' };
  const INDEPENDENCE = ['Not stated', 'The reviewer has no connection to the project', 'The reviewer is connected to the project', 'Not independent. Apptochain and the project share an owner', 'Not independent. Apptochain is connected to the team that builds the project'];
  const sev = s => `<span class="sev ${s}">${NAME[s]}</span>`;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const day = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const inClaude = typeof window.claude !== 'undefined'; // the copy on claude.ai has no server behind it
  let features = { live: false, ai: false, publish: false, model: '' }, lastReport = null;

  /* ---------- Saved data ---------- */
  const KEY = 'apptochain.team.1', S = { scans: [], draft: {} };
  // Saved data and backups can be edited by hand, so rebuild every record from checked parts
  const whole = n => (Number.isFinite(+n) && +n >= 0 ? Math.floor(+n) : 0), words = (t, n) => (typeof t === 'string' ? t.slice(0, n) : '');
  const lineNumbers = a => (Array.isArray(a) ? a : []).filter(x => Number.isInteger(x) && x > 0).slice(0, 14), lots = (a, n, m) => (Array.isArray(a) ? a : []).slice(0, n).map(t => words(t, m)).filter(Boolean);
  function cleanDetails(d) {
    d = d && typeof d === 'object' ? d : {}; const out = {};
    ['project', 'client', 'reviewer', 'about', 'version', 'symbol', 'network'].forEach(k => { const v = words(d[k], k === 'about' ? 1200 : 80).trim(); if (v) out[k] = v; });
    out.independence = INDEPENDENCE.includes(d.independence) ? d.independence : INDEPENDENCE[0];
    out.findings = (Array.isArray(d.findings) ? d.findings : []).filter(f => f && typeof f === 'object' && f.title).slice(0, 200).map(f => {
      const x = { sev: SEV.includes(f.sev) ? f.sev : 'medium', title: words(f.title, 160), where: words(f.where, 160), why: words(f.why, 1500), fix: words(f.fix, 1500), state: ['Open', 'Fixed', 'Accepted'].includes(f.state) ? f.state : 'Open' };
      if (f.by === 'ai' || f.by === 'data') Object.assign(x, { by: f.by, tested: false, app: f.app === true, file: words(f.file, 200), lines: lineNumbers(f.lines), cat: words(f.cat, 60), note: words(f.note, 1500) }); return x;
    });
    out.tests = (Array.isArray(d.tests) ? d.tests : []).filter(t => t && typeof t === 'object' && t.name).slice(0, 200).map(t => ({ name: words(t.name, 200), result: ['Passed', 'Failed', 'Not run'].includes(t.result) ? t.result : 'Not run', note: words(t.note, 300) }));
    if (d.readBy) Object.assign(out, { readBy: words(d.readBy, 60), readOnly: true, readNote: words(d.readNote, 1200), summary: lots(d.summary, 4, 500), scopeNotes: lots(d.scopeNotes, 4, 1500) });
    if (d.reasons && typeof d.reasons === 'object') { out.reasons = {}; Object.entries(d.reasons).slice(0, 200).forEach(([k, v]) => { if (words(v, 600)) out.reasons[k.slice(0, 400)] = words(v, 600); }); }
    if (d.holdersSeen) out.holdersSeen = true;
    return out;
  }
  function cleanScan(x) {
    if (!x || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || !Array.isArray(x.files)) return null;
    const files = x.files.filter(f => f && typeof f.name === 'string' && typeof f.text === 'string').slice(0, 400).map(f => ({ name: f.name.slice(0, 200), text: f.text })), counts = {}, states = {};
    SEV.forEach(k => { counts[k] = whole((x.counts || {})[k]); });
    Object.entries(x.states || {}).forEach(([k, v]) => { if (v === 'fixed' || v === 'dismissed') states[k.slice(0, 400)] = v; });
    const at = x.place && CHAINS[x.place.chain] && /^0x[0-9a-fA-F]{40}$/.test(x.place.address) ? { chain: String(x.place.chain), address: x.place.address } : null;
    return { id: x.id, at: whole(x.at), name: words(x.name, 80) || 'Scan', where: words(x.where, 120), place: at, files, states, score: Math.min(100, whole(x.score)), counts, lines: whole(x.lines), details: cleanDetails(x.details) };
  }
  try { const x = JSON.parse(localStorage.getItem(KEY)); if (x) { if (Array.isArray(x.scans)) S.scans = x.scans.map(cleanScan).filter(Boolean); if (x.draft && typeof x.draft === 'object') S.draft = x.draft; } } catch (e) { /* nothing saved, or storage is off */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { return false; } };
  let draftTimer; const keep = (k, v) => { S.draft[k] = String(v).slice(0, 200000); clearTimeout(draftTimer); draftTimer = setTimeout(save, 400); };

  async function copyText(t, btn) {
    const was = btn.textContent;
    try { await navigator.clipboard.writeText(t); btn.textContent = 'Copied'; }
    catch (e) { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;left:-9999px'; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (x) { /* blocked */ } a.remove(); btn.textContent = ok ? 'Copied' : 'Copying is blocked here'; }
    setTimeout(() => { btn.textContent = was; }, 1800);
  }
  async function giveFile(name, bytes) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    if (inClaude) {
      const d = await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 12000))]);
      if (!d) throw new Error('This view can’t save files. Open the page in claude.ai, or use the team area on your website.');
      try { await d.save({ filename: name, data: blob }); } catch (e) { throw new Error(e && e.code === 'declined' ? 'The download was cancelled.' : e && e.code === 'host_unavailable' ? 'This app can’t save files. Open the page in a browser.' : e && e.code === 'rate_limited' ? 'A download is already waiting. Finish it, then try again.' : 'The file couldn’t be saved here.'); }
      return;
    }
    const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000);
  }

  /* ---------- Talking to the server ---------- */
  async function ask(what, query, post) {
    if (inClaude) throw new Error('This works in the team area of your live website. This preview can’t reach the internet.');
    let r; try { r = await fetch('/api/lookup?what=' + what + (query || ''), post ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(post) } : undefined); } catch (e) { throw new Error('We couldn’t connect. Check your internet and try again.'); }
    const j = await r.json().catch(() => null); if (r.ok && j) return j;
    const why = j && j.error, err = new Error(r.status === 401 || (j && j.error === 'not_found') ? 'You’ve been signed out. Reload the page and sign in again.' : r.status === 429 ? 'Too many lookups just now. Wait a few minutes and try again.' : {
      not_verified: 'The owner hasn’t published this contract’s source code where we can read it. Treat that as a warning sign.', too_large: 'That’s too large to scan here.', lookup_failed: 'The service didn’t answer. Try again in a minute.',
      bad_repo: 'That isn’t a GitHub project. Use a link such as github.com/owner/project.', no_repo_key: 'No project was found there that the GitHub key in Vercel can open. Check the name, or give GITHUB_SCAN_TOKEN read access to that project.', no_repo: 'No public project was found there. It may be private, or the name may be wrong.', no_code: 'That project has no code we can read.'
    }[why] || 'This lookup isn’t available right now. Try again later.'); err.why = why; throw err;
  }
  const at = (chain, address) => '&chain=' + chain + '&address=' + address;

  /* ---------- Code entry ---------- */
  const TYPES = '.sol,.js,.mjs,.cjs,.ts,.tsx,.jsx,.html,.htm,.vue,.svelte,.json,.toml,.env,.txt';
  function guess(text) { return /\b(contract|library|interface)\s+\w+[^;{]*\{|pragma\s+solidity/.test(text) ? 'Contract.sol' : /^\s*<(!doctype|html|head|body|script|div)/i.test(text) ? 'page.html' : /\b(const|let|function|import|export|require)\b/.test(text) ? 'code.js' : ''; }
  const box = $('console-scan');
  box.innerHTML = `<div class="modes" role="tablist" aria-label="How to add code"><button type="button" role="tab" data-mode="paste" aria-selected="true">Paste</button><button type="button" role="tab" data-mode="files" aria-selected="false">Files</button><button type="button" role="tab" data-mode="repo" aria-selected="false">GitHub</button><button type="button" role="tab" data-mode="address" aria-selected="false">Address</button></div>
    <div data-pane="paste"><label class="sr" for="scan-code">Code</label><textarea id="scan-code" class="mono" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Paste Solidity, JavaScript or HTML here"></textarea></div>
    <div data-pane="files" hidden><div class="drop"><p class="files">Choose contract, website or server files, or drop them here</p><label class="btn line file">Choose files<input type="file" id="scan-files" accept="${TYPES}" multiple></label></div></div>
    <div data-pane="repo" hidden><div class="where"><div><label for="scan-repo">GitHub project</label><input id="scan-repo" placeholder="github.com/owner/project, or …/tree/branch" autocapitalize="off" spellcheck="false"></div><p class="hint">Contracts, pages and server code are scanned. Tests and downloaded libraries are left out. Private projects open when a GitHub key with read access is set in Vercel.</p></div></div>
    <div data-pane="address" hidden><div class="where"><div><label for="scan-chain">Network</label><select id="scan-chain">${[56, 1, 8453, 42161, 10, 137, 43114].map(k => `<option value="${k}">${CHAINS[k]}</option>`).join('')}</select></div><div><label for="scan-address">Contract address</label><input id="scan-address" placeholder="0x…" autocomplete="off" autocapitalize="off" spellcheck="false"></div></div></div>
    <div class="go"><button type="button" class="btn gold" data-scan>Scan now</button><span class="try">Or try <button type="button" class="link" data-demo="P-002">a token</button><button type="button" class="link" data-demo="P-003">a clean token</button><button type="button" class="link" data-demo="P-004">a whole project</button></span></div><p class="say" role="status" hidden></p>`;
  const code = $('scan-code'), say = box.querySelector('.say'), go = box.querySelector('[data-scan]'), drop = box.querySelector('.drop'); let mode = 'paste', picked = [];
  const tell = (t, good) => { say.textContent = t || ''; say.hidden = !t; say.classList.toggle('good', !!good); };
  const show = m => { mode = m; box.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === m)); box.querySelectorAll('[data-pane]').forEach(x => { x.hidden = x.dataset.pane !== m; }); tell(''); };
  async function readFiles(list) {
    const all = [...list].filter(f => f.size < 700000 && (/\.(sol|txt|json)$/i.test(f.name) || A.reads(f.name)));
    if (!all.length) throw new Error('Choose contract, JavaScript, HTML or settings files.');
    if (all.length > 300 || all.reduce((n, f) => n + f.size, 0) > 4e6) throw new Error('That’s too much at once. Use up to 300 files and 4 MB.');
    const out = [];
    for (const f of all) {
      const name = f.webkitRelativePath || f.name, text = await f.text(); let packed = null;
      if (/\.json$/i.test(name) && !A.reads(name)) { try { const j = JSON.parse(text); if (j && j.language === 'Solidity' && j.sources) packed = Object.entries(j.sources).filter(([, v]) => v && typeof v.content === 'string'); } catch (e) { /* ordinary JSON */ } if (packed) packed.forEach(([k, v]) => out.push({ name: name + ':' + (/\.sol$/i.test(k) ? k : k + '.sol'), text: v.content })); continue; }
      out.push({ name: /\.txt$/i.test(name) ? name.replace(/\.txt$/i, guess(text).replace(/^\w+/, '') || '.txt') : name, text });
    }
    if (!out.length) throw new Error('Those files hold no code we can read.');
    return out;
  }
  const take = async list => { try { picked = await readFiles(list); box.querySelector('.files').textContent = picked.length === 1 ? picked[0].name : plural(picked.length, 'file') + ' ready'; tell(''); } catch (e) { tell(e.message); } };
  box.addEventListener('click', e => {
    const m = e.target.closest('[data-mode]'), d = e.target.closest('[data-demo]'); if (m) show(m.dataset.mode);
    if (d) { const r = EXAMPLES.find(x => x.id === d.dataset.demo); show('paste'); open(r.files, { name: r.name, about: r.intro }); }
    if (e.target.closest('[data-scan]')) start();
  });
  $('scan-files').onchange = e => { take(e.target.files); e.target.value = ''; };
  ['dragover', 'dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.toggle('over', t === 'dragover'); if (t === 'drop') take(e.dataTransfer.files); }));
  code.value = S.draft.code || ''; code.oninput = () => keep('code', code.value);
  async function start() {
    tell('');
    if (mode === 'paste') { if (!code.value.trim()) { tell('Paste some code first, or try an example.'); code.focus(); return; } const n = guess(code.value); if (!n) { tell('That doesn’t look like Solidity, JavaScript or HTML.'); return; } open([{ name: n, text: code.value }], {}, tell); return; }
    if (mode === 'files') { if (!picked.length) { tell('Choose at least one file first.'); return; } open(picked, { name: picked.length === 1 ? picked[0].name.split('/').pop().replace(/\.\w+$/, '') : '' }, tell); return; }
    go.disabled = true;
    try {
      if (mode === 'repo') { const v = $('scan-repo').value.trim(); if (!v) throw new Error('Add the project’s GitHub link first.'); tell('Downloading the project…', true); const r = await ask('repo', '&repo=' + encodeURIComponent(v)); tell(''); open(r.files, { name: r.repo.split('/')[1], where: 'github.com/' + r.repo, repo: { repo: r.repo, commit: r.commit, inventory: r.inventory, count: r.count } }, tell); }
      else { const address = $('scan-address').value.trim(), chain = $('scan-chain').value; if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('That isn’t a full contract address. It starts with 0x and has 42 characters.'); tell('Finding the published source code…', true); await byAddress(chain, address, tell); tell(''); }
    } catch (e) { tell(e.message); }
    go.disabled = false;
  }
  async function byAddress(chain, address, t) {
    const r = await ask('source', at(chain, address));
    open(r.files, { name: r.name, where: CHAINS[chain] + ' ' + address, place: { chain, address }, source: r, info: r.usedImplementation ? 'This address is a proxy. The scan covers the code it currently points to, at ' + r.proxy + '.' : '' }, t);
  }

  /* ---------- Scanning ---------- */
  let cur = null;
  const isSol = f => /\.sol$/i.test(f.name) || (/\.txt$/i.test(f.name) && /\bcontract\b/.test(f.text));
  function examine(files) {
    const sol = files.filter(isSol), r = E.scan(sol, L), app = A.scan(files.filter(f => !isSol(f)), AL);
    return { ...r, findings: [...r.findings, ...app.findings].sort((a, b) => E.RANK[a.sev] - E.RANK[b.sev]), app, empty: r.empty && !app.files.length };
  }
  function open(files, meta, t) {
    const result = examine(files);
    if (result.empty) { (t || tell)('No contract, page or server code was found in that.'); return; }
    const main = R.mainOf(result.contracts), details = cleanDetails({ about: meta.about });
    cur = { files, result, states: {}, name: meta.name || (main ? main.name : 'Project'), where: meta.where || '', place: meta.place || null, source: meta.source || null, repo: meta.repo || null, info: meta.info || '', tab: 'problems', sev: '', fp: '', ai: null, savedId: '', details, token: meta.token || null, nft: meta.nft || null, live: meta.live || null, deps: null };
    if (files.length === 1 && !cur.where) { code.value = files[0].text; keep('code', files[0].text); show('paste'); }
    if (location.hash !== '#scan') location.hash = 'scan';
    draw(); follow(cur); setTimeout(() => $('result').scrollIntoView(), 60);
  }
  // Things that arrive a little later: fingerprint, live facts, live tests and known package problems
  async function follow(c) {
    const still = () => cur === c;
    R.fingerprint(c.files).then(fp => { c.fp = fp; if (still()) { const x = $('result').querySelector('[data-fp]'); if (x) x.textContent = fp.slice(0, 16); } }).catch(() => {});
    if (c.place && !c.token && !inClaude) { c.waiting = true; if (still()) draw(); const q = at(c.place.chain, c.place.address), [t, l, h] = await Promise.all([ask('token', q).catch(() => null), ask('live', q).catch(() => null), ask('holders', q).catch(() => null)]); addHolders(c, h); c.token = t && t.isContract ? t : null; c.live = l && l.isContract ? l : null; c.waiting = false; if (c.token && c.token.name && c.name === (c.source && c.source.name)) c.name = c.token.name; if (still()) draw(); }
    const list = c.result.app.facts.packages.filter(p => p.exact && /^\d[\w.+-]*$/.test(p.version)).slice(0, 1000);
    if (list.length && !inClaude) { const d = await ask('deps', '', { packages: list.map(p => ({ name: p.name, version: p.version })) }).catch(() => null); if (d) { c.deps = d; if (d.hits.length) addPackages(c, d); if (still()) draw(); } }
  }
  // A finding from the public holder list, when most of the supply sits in ordinary wallets with no lock
  function addHolders(c, h) {
    c.holders = h; if (!h || c.details.holdersSeen) return; c.details.holdersSeen = true;
    const loose = h.list.filter(x => !x.contract && !x.locked && !x.tag && !/^0x0{36}(0000|dead)$/i.test(x.address)), sum = loose.reduce((n, x) => n + x.share, 0); if (sum < .3) return;
    const p = (Math.floor(sum * 1000) / 10) + '%', many = plural(loose.length, 'ordinary wallet');
    c.details.findings.push({ by: 'data', tested: false, app: false, sev: sum >= .75 ? 'high' : sum >= .5 ? 'medium' : 'low', title: `${p} of the supply sits in ${many}, with no lock shown`, where: 'Token holders', cat: 'What the owner can do', state: 'Open', file: '', lines: [],
      note: `Among the largest holders listed by ${h.by}, ${many} held ${p} of all tokens. None of them was a contract or marked as locked. The list doesn’t show who controls a wallet. Some may belong to an exchange.`,
      why: 'Whoever holds the keys can sell or move these tokens at any time. A large sale could make the price fall sharply.', fix: 'Say publicly who holds each large wallet and what it is for. Put team, treasury and investor tokens into a public lock contract, and keep the rest in wallets that need several people to approve.' });
  }
  function addPackages(c, d) {
    const level = h => h.ids.map(i => (d.detail[i] || {}).level).reduce((w, l) => { const s = { critical: 'high', high: 'high', moderate: 'medium', medium: 'medium', low: 'low' }[l] || 'medium'; return E.RANK[s] < E.RANK[w] ? s : w; }, 'low'), worst = d.hits.map(level).reduce((a, b) => (E.RANK[a] < E.RANK[b] ? a : b)), file = (c.files.find(f => /package-lock\.json$/i.test(f.name)) || c.files.find(f => /package\.json$/i.test(f.name)) || { name: 'package.json' }).name;
    c.result.findings = c.result.findings.filter(f => f.id !== 'app-known-bug').concat({ id: 'app-known-bug', sev: worst, title: LIB['app-known-bug'].title, file, line: 1, lines: [1], contract: '', fn: '', note: plural(d.hits.length, 'package') + ' affected: ' + d.hits.slice(0, 8).map(h => h.name + ' ' + h.version).join(', ') + (d.hits.length > 8 ? ' and more' : '') + '.', key: 'app-known-bug|' + file, app: true }).sort((a, b) => E.RANK[a.sev] - E.RANK[b.sev]);
  }

  /* ---------- Results ---------- */
  const mark = c => c.result.findings.map(f => ({ ...f, state: c.states[f.key] || '', reason: c.states[f.key] === 'dismissed' ? (c.details.reasons || {})[f.key] || '' : '' }));
  const manual = c => c.details.findings.filter(f => f.state === 'Open').map((f, i) => ({ id: 'manual' + i, sev: f.sev, state: '' }));
  function tally(list) { const n = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }; list.filter(f => f.state !== 'fixed' && f.state !== 'dismissed').forEach(f => n[f.sev]++); return n; }
  const scoreOf = c => E.score([...mark(c), ...manual(c)]), countOf = c => tally([...mark(c), ...manual(c)]);
  const tone = s => (s < 40 ? 'critical' : s < 70 ? 'high' : s < 90 ? 'medium' : 'ok');
  const verdict = n => (n.critical ? ['Don’t launch this yet', 'Someone could take money or control with what’s here now.'] : n.high ? ['Fix the high-risk problems first', 'Users could lose money if things go wrong.'] : n.medium ? ['Some problems to fix', 'Nothing here is an open door, but harm is possible.'] : n.low || n.info ? ['Only small points found', 'Read the code yourself before you sign the report.'] : ['No known problems found', 'Read the code yourself before you sign the report.']);
  const dial = s => { const r = 52, c = 2 * Math.PI * r, arc = c * .75; return `<div class="dial ${tone(s)}" role="img" aria-label="Score ${s} out of 100"><svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(135 60 60)"><circle class="bgd" cx="60" cy="60" r="${r}" stroke-dasharray="${arc} ${c}"/>${s ? `<circle class="fgd" cx="60" cy="60" r="${r}" stroke-dasharray="${arc * s / 100} ${c}"/>` : ''}</g></svg><b>${s}<small>out of 100</small></b></div>`; };
  const bars = n => { const top = Math.max(1, ...SEV.map(s => n[s])); return `<div class="bars">${SEV.map(s => `<div class="bar ${s}"><span>${NAME[s]}</span><i style="--v:${100 * n[s] / top}%"></i><b>${n[s]}</b></div>`).join('')}</div>`; };
  function excerpt(files, f) {
    const file = files.find(x => x.name === f.file); if (!file) return ''; const src = file.text.split('\n'), hot = new Set(f.lines), want = new Set(); f.lines.slice(0, 4).forEach(l => { for (let i = l - 2; i <= l + 2; i++) if (i > 0 && i <= src.length) want.add(i); });
    let last = 0, out = ''; [...want].sort((a, b) => a - b).forEach(i => { if (last && i > last + 1) out += '<div class="gap">…</div>'; out += `<div${hot.has(i) ? ' class="hot"' : ''}><i>${i}</i><span>${esc(src[i - 1].slice(0, 400).replace(/\t/g, '  ')) || ' '}</span></div>`; last = i; });
    return `<div class="code mono" tabindex="0" aria-label="Code around line ${f.line}">${out}</div>`;
  }
  const placeOf = f => [f.contract ? f.contract + (f.fn && f.fn !== f.contract ? ', ' + f.fn : '') : f.file, (f.lines.length > 1 ? 'lines ' : 'line ') + f.lines.slice(0, 5).join(', ') + (f.lines.length > 5 ? ' and more' : '')].filter(Boolean).join(', ') + (f.more ? ', and in ' + plural(f.more, 'other file') : '');
  function card(f, files, opened) {
    const x = LIB[f.id], off = f.state === 'fixed' || f.state === 'dismissed';
    return `<details class="item${off ? ' done' : ''}" data-key="${esc(f.key)}"${opened ? ' open' : ''}><summary>${sev(f.sev)}<div><strong>${esc(x.title)}</strong>${x.often && !off ? ' <span class="often">Often fine</span>' : ''}<span class="at">${esc(placeOf(f))}${f.state === 'fixed' ? '. Marked fixed' : f.state === 'dismissed' ? '. Marked not a problem' : ''}</span></div></summary><div class="more">${f.note ? `<p><strong>${esc(f.note)}</strong></p>` : ''}${excerpt(files, f)}<h4>What can go wrong</h4><p>${esc(x.why)}</p><h4>How to fix it</h4><p>${esc(x.fix)}</p>${x.fine ? `<h4>When this is usually fine</h4><p>${esc(x.fine)}</p>` : ''}${f.state === 'dismissed' ? `<div class="why-not"><label for="why-${esc(f.key)}">Why it isn’t a problem <span class="note">(goes in the PDF)</span></label><textarea id="why-${esc(f.key)}" rows="3" maxlength="600" data-reason="${esc(f.key)}">${esc(f.reason)}</textarea><div class="chips" role="group" aria-label="Common reasons">${[...(x.reasons || []), 'We checked this by hand, and it can’t be misused here.'].map((t, i) => `<button type="button" class="btn line small" data-quick="${i}">${esc(t)}</button>`).join('')}</div></div>` : ''}
      <div class="acts state">${off ? '<button class="btn line small" type="button" data-state="">Reopen</button>' : '<button class="btn line small" type="button" data-state="fixed">Mark fixed</button><button class="btn line small" type="button" data-state="dismissed">Not a problem</button>'}<a class="btn line small" href="#check-${f.id}">See the example</a></div></div></details>`;
  }
  const POWER = {
    balances: ['Rewrite wallet balances', () => 'Can wipe out or invent anyone’s holdings.', () => 'critical'], anything: ['Make the contract call anything', () => 'Can act as the contract, including with money it holds.', () => 'high'],
    mint: ['Create new tokens', c => (c ? 'Up to a limit set in the code.' : 'There’s no limit in the code.'), c => (c ? 'low' : 'medium')], fees: ['Change fees', c => (c ? 'Up to a limit set in the code.' : 'There’s no limit in the code, so fees could reach 100%.'), c => (c ? 'low' : 'high')],
    trading: ['Switch trading on or off', c => (c ? 'It can only be turned on.' : 'It can be turned off again, which would stop sales.'), c => (c ? 'info' : 'high')], blocklist: ['Block chosen wallets', () => 'A blocked holder may be unable to sell or move tokens.', () => 'medium'],
    upgrade: ['Replace the code', () => 'After an upgrade, every other rule can change.', () => 'medium'], destroy: ['Destroy the contract', () => 'Can remove the code and take the money it holds.', () => 'high'], pause: ['Pause the contract', () => 'Can stop normal use until it’s switched back on.', () => 'medium'],
    limits: ['Change trading limits', c => (c ? 'Within limits set in the code.' : 'Limits could be cut to almost nothing.'), c => (c ? 'info' : 'low')], withdraw: ['Take money the contract holds', () => 'Coins or tokens held by the contract can be moved out.', () => 'medium'], ownership: ['Hand over or give up ownership', () => 'All owner powers move with it.', () => 'info'], setting: ['Change settings', () => '', () => 'info']
  };
  function powersHTML(contracts) {
    const list = contracts.filter(c => c.powers.length); if (!list.length) return '<div class="empty"><h3>No owner powers found</h3><p>We found no function in this code that only an owner or admin can use. Powers added by files you didn’t include won’t show here.</p></div>';
    const rank = p => E.RANK[POWER[p.k][2](p.cap)];
    return list.map(c => `${list.length > 1 ? `<h3 class="sub">${esc(c.name)}</h3>` : ''}${c.powers.slice().sort((a, b) => rank(a) - rank(b)).map(p => { const [t, d, s] = POWER[p.k]; return `<div class="power"><strong>${t}</strong>${sev(s(p.cap))}<p>${p.k === 'setting' ? 'Changes ' + esc(p.what) + '. ' : d(p.cap) + ' '}Function: <code>${esc(p.fn)}</code></p></div>`; }).join('')}`).join('');
  }
  function functionsHTML(contracts) {
    const list = contracts.filter(c => c.kind !== 'interface' && c.functions.length); if (!list.length) return '<div class="empty"><h3>No contract functions found</h3></div>';
    return list.slice(0, 60).map(c => `<h3 class="sub">${esc(c.name)}</h3><table class="fns"><thead><tr><th scope="col">Function</th><th scope="col">Who can call it</th><th scope="col">Changes stored data</th><th scope="col">Sends money</th></tr></thead><tbody>${c.functions.map(f => `<tr><th scope="row">${esc(f.name)}</th><td>${f.who === 'Anyone' && f.changes ? '<strong>Anyone</strong>' : esc(f.who)}</td><td>${f.changes ? 'Changes data' : ''}</td><td>${f.pays ? 'Sends money' : ''}</td></tr>`).join('')}</tbody></table>`).join('');
  }
  function codeHTML(c) {
    const f = c.files[c.file || 0] || c.files[0], hot = {}; mark(c).forEach(x => { if (x.file === f.name) x.lines.forEach(l => { hot[l] = hot[l] || NAME[x.sev]; }); }); const src = f.text.split('\n'), max = 4000;
    return `${c.files.length > 1 ? `<label class="sub" for="file-pick">File</label><select id="file-pick">${c.files.map((x, i) => `<option value="${i}"${i === (c.file || 0) ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}<div class="all"><div class="code mono" tabindex="0" aria-label="Full code">${src.slice(0, max).map((t, i) => `<div${hot[i + 1] ? ' class="hot"' : ''}><i>${i + 1}</i><span>${esc(t.slice(0, 600).replace(/\t/g, '  ')) || ' '}${hot[i + 1] ? `<em>   ${hot[i + 1]}</em>` : ''}</span></div>`).join('')}</div></div>${src.length > max ? `<p class="note">Showing the first ${max} lines.</p>` : ''}`;
  }
  const testsHTML = l => `<p class="lead">Read-only tests at block ${l.block.number.toLocaleString('en-US')}. Nothing was sent or spent.</p>${l.tests.map(t => `<div class="power"><strong>${esc(t.name)}</strong><span class="sev ${t.result === 'Passed' ? 'ok' : t.result === 'Failed' ? 'critical' : 'info'}">${esc(t.result)}</span><p>${esc(t.detail || 'Expected: ' + t.expected + '.')}</p></div>`).join('')}`;
  const dollars = n => (n < .1 ? 'less than $0.10' : '$' + n.toFixed(2));
  function aiHTML(c) {
    const a = c.ai, p = a.plan, found = c.details.findings.filter(f => f.by === 'ai');
    if (a.busy) return `<p class="lead">${esc(a.busy)}</p><p class="note">Keep this page open and your screen on. A large project can take 10 minutes or more. What is finished stays here if it stops.</p>`;
    const go = (t, l) => `<div class="acts"><button class="btn gold" type="button" data-do="ai-go">${t}</button></div>${l ? `<p class="note">${l}</p>` : ''}`;
    if (!a.done) return `${a.error ? `<p class="error">${esc(a.error)}</p>` : ''}<p class="lead">An AI model reads ${plural(p.units.length, p.units.some(u => u.part) ? 'piece' : 'file')} of this project. It then reads the code again and tries to prove each of its findings wrong. What survives goes into the PDF, with the line of code, the harm and the fix.</p>
      ${p.skipped.length ? `<p class="note">Not read: ${esc(p.skipped.slice(0, 12).join(', '))}${p.skipped.length > 12 ? ' and more' : ''}. The PDF will say so.</p>` : ''}
      ${go(a.next ? 'Continue the AI reading' : 'Start the AI reading', inClaude ? `This uses your own Claude plan. It sends about ${plural(p.batches.length + 1, 'long message')}, so a large project can use up a lot of your limit.` : `The code is sent to Anthropic. It is charged to your own Anthropic key. Expect roughly ${dollars(p.cost)}. This is an estimate.`)}`;
    return `<p class="lead">Finished. ${found.length ? plural(found.length, 'problem') + ' from this reading ' + (found.length === 1 ? 'is' : 'are') + ' in the PDF.' : 'It found no further problems. That doesn’t mean there are none.'}</p>
      <p class="note">${[a.rejected && plural(a.rejected, 'finding') + ' did not survive the second reading', a.lost && plural(a.lost, 'finding') + ' pointed to code that isn’t there and ' + (a.lost === 1 ? 'was' : 'were') + ' thrown away', a.cleared && plural(a.cleared, 'scanner result') + ' marked as not a problem, with the reason'].filter(Boolean).map(t => t + '. ').join('')}${a.spent ? 'It cost about ' + dollars(a.spent) + '. ' : ''}AI can be wrong. Check each point before you send the report. You can remove any of them under Your review.</p>
      ${a.doubts && a.doubts.length ? `<h3 class="sub">Serious scanner results the AI disagrees with</h3><p class="note">These stay open until you decide.</p>${a.doubts.map(x => `<div class="power"><strong>${esc(x.title)}</strong>${sev(x.sev)}<p>${esc(x.reason)}</p></div>`).join('')}` : ''}
      ${found.slice().sort((x, y) => E.RANK[x.sev] - E.RANK[y.sev]).map(f => `<details class="item"><summary>${sev(f.sev)}<div><strong>${esc(f.title)}</strong><span class="at">${esc([f.where, f.file + (f.lines.length ? ', line ' + f.lines[0] : '')].filter(Boolean).join('. '))}</span></div></summary><div class="more"><p>${esc(f.note)}</p>${excerpt(c.files, { file: f.file, lines: f.lines, line: f.lines[0] })}<h4>What can go wrong</h4><p>${esc(f.why)}</p><h4>How to fix it</h4><p>${esc(f.fix)}</p></div></details>`).join('')}`;
  }
  function reviewHTML(c) {
    const d = c.details, field = (k, label, ph, max) => `<div><label for="d-${k}">${label}</label><input id="d-${k}" data-d="${k}" maxlength="${max || 80}" value="${esc(d[k] || '')}" placeholder="${ph || ''}"></div>`;
    return `<p class="lead">This goes into the PDF. Leave the reviewer empty unless a person has really read the code.</p><form class="sheet" id="details">
      ${field('project', 'Project name', esc(c.name))}${field('reviewer', 'Reviewed by', 'Your name or team', 60)}<div><label for="d-independence">Independence</label><select id="d-independence" data-d="independence">${INDEPENDENCE.map(x => `<option${x === d.independence ? ' selected' : ''}>${x}</option>`).join('')}</select></div>${field('version', 'Report version', '1.0', 10)}${field('symbol', 'Token symbol', 'If it’s a token', 12)}
      <div class="full"><label for="d-about">About the project</label><textarea id="d-about" data-d="about" rows="3" maxlength="1200" placeholder="What it does, in two or three sentences">${esc(d.about || '')}</textarea></div></form>
      <h3 class="sub">Problems found by reading</h3>${d.findings.map((f, i) => `<div class="power"><strong>${esc(f.title)}</strong>${sev(f.sev)}<p>${esc([f.where, f.by === 'ai' ? 'Found by AI' : f.by === 'data' ? 'From public data' : '', f.state].filter(Boolean).join('. '))}<br>${f.state === 'Open' ? `<button class="link" type="button" data-mfix="${i}">Mark fixed</button>` : `<button class="link" type="button" data-mopen="${i}">Reopen</button>`}<button class="link" type="button" data-mdrop="${i}">Remove</button></p></div>`).join('') || '<p class="note">None yet.</p>'}
      <details class="add"><summary>Add a problem</summary><form class="sheet" id="add-finding"><div class="full"><label for="m-title">What’s the problem?</label><input id="m-title" maxlength="160"></div><div><label for="m-sev">Harm</label><select id="m-sev">${SEV.map(s => `<option value="${s}"${s === 'medium' ? ' selected' : ''}>${NAME[s]}</option>`).join('')}</select></div><div><label for="m-where">Where is it?</label><input id="m-where" maxlength="160" placeholder="Contract and function, or file and line"></div><div class="full"><label for="m-why">What can go wrong?</label><textarea id="m-why" rows="3" maxlength="1500"></textarea></div><div class="full"><label for="m-fix">How should it be fixed?</label><textarea id="m-fix" rows="2" maxlength="1500"></textarea></div><div class="full"><button class="btn" data-madd>Add problem</button></div></form></details>
      <h3 class="sub">Tests you ran</h3>${d.tests.map((t, i) => `<div class="power"><strong>${esc(t.name)}</strong><span class="sev ${t.result === 'Passed' ? 'ok' : t.result === 'Failed' ? 'critical' : 'info'}">${esc(t.result)}</span><p>${esc(t.note)} <button class="link" type="button" data-tdrop="${i}">Remove</button></p></div>`).join('') || '<p class="note">None yet. Record only tests you really ran.</p>'}
      <details class="add"><summary>Add a test</summary><form class="sheet" id="add-test"><div class="full"><label for="t-name">What did you test?</label><input id="t-name" maxlength="200"></div><div><label for="t-result">Result</label><select id="t-result"><option>Passed</option><option>Failed</option><option>Not run</option></select></div><div><label for="t-note">Note</label><input id="t-note" maxlength="300" placeholder="Optional"></div><div class="full"><button class="btn" data-tadd>Add test</button></div></form></details>`;
  }

  const signLine = c => (c.details.readBy ? 'The PDF will say it was read and checked by the Apptochain security team.' : 'The PDF will say “Checked by the Apptochain scanner” until you run the full AI reading or add a reviewer under Your review.');
  const isToken = c => { const m = R.mainOf(c.result.contracts); return !!(m && m.traits.token) || !!(c.token && c.token.supply); };
  function draw() {
    const out = $('result'); if (!cur) { out.innerHTML = ''; return; }
    const c = cur, r = c.result, n = countOf(c), score = scoreOf(c), list = mark(c), powers = r.contracts.reduce((x, k) => x + k.powers.length, 0), [a, b] = verdict(n), sol = r.contracts.length > 0;
    const tabs = [['problems', 'Problems (' + r.findings.length + ')'], ['review', 'Your review']]; if (c.live) tabs.push(['tests', 'Live tests']); if (sol) tabs.push(['powers', 'Powers (' + powers + ')'], ['functions', 'Functions']); tabs.push(['code', 'Code']); if (c.ai) tabs.push(['ai', 'AI reading']);
    if (!tabs.some(t => t[0] === c.tab)) c.tab = 'problems';
    const shown = list.filter(f => !c.sev || f.sev === c.sev), got = s => r.findings.filter(f => f.sev === s).length, missing = r.imports.length && c.files.filter(isSol).length === 1;
    const panes = {
      problems: () => (r.findings.length ? `<div class="chips" role="group" aria-label="Severity"><button type="button" data-sev="" aria-pressed="${!c.sev}">All</button>${SEV.filter(got).map(s => `<button type="button" data-sev="${s}" aria-pressed="${c.sev === s}">${NAME[s]} (${got(s)})</button>`).join('')}</div>` + shown.map((f, i) => card(f, c.files, c.openKey ? c.openKey === f.key : i === 0 && !c.sev)).join('') : '<div class="empty"><h3>None of the known problems were found</h3><p>That’s a good sign, but not proof. Read the rules yourself before you sign the report.</p></div>'),
      review: () => reviewHTML(c), tests: () => testsHTML(c.live), powers: () => powersHTML(r.contracts), functions: () => functionsHTML(r.contracts), code: () => codeHTML(c), ai: () => aiHTML(c)
    };
    out.innerHTML = `${c.info ? `<p class="note">${esc(c.info)}</p>` : ''}<div class="score">${dial(score)}<div><h2>${a}</h2><p class="lead">${b}</p></div>${bars(n)}</div>
      <dl class="meta"><div><dt>Project</dt><dd>${esc(c.details.project || c.name)}</dd></div>${c.where ? `<div><dt>From</dt><dd>${esc(c.where)}</dd></div>` : ''}<div><dt>Files</dt><dd>${c.files.length}</dd></div><div><dt>Lines of code</dt><dd>${(r.lines + r.app.lines).toLocaleString('en-US')}</dd></div>${r.compiler ? `<div><dt>Compiler</dt><dd>${esc(r.compiler)}</dd></div>` : ''}<div><dt>Fingerprint</dt><dd class="mono" data-fp>${c.fp ? c.fp.slice(0, 16) : 'Working…'}</dd></div></dl>
      ${missing ? `<p class="note">This file imports ${plural(r.imports.length, 'other file')} we can’t see. Add them too for a fuller result.</p>` : ''}${c.waiting ? '<p class="note">Reading live facts and running the safe tests…</p>' : ''}
      <div class="acts">${isToken(c) ? '<button class="btn gold" type="button" data-pdf="token">Token audit (PDF)</button>' : ''}<button class="btn ${isToken(c) ? 'line' : 'gold'}" type="button" data-pdf="full">Full audit (PDF)</button><button class="btn line" type="button" data-do="save">${c.savedId ? 'Update saved scan' : 'Save'}</button>${features.ai ? `<button class="btn line" type="button" data-do="ai"${c.ai && c.ai.busy ? ' disabled' : ''}>Full AI reading</button>` : ''}</div>
      <p class="note" id="result-say" role="status">${c.details.reviewer ? 'The PDF will say it was reviewed by ' + esc(c.details.reviewer) + '.' : signLine(c)}</p>
      <div class="tablist" role="tablist" aria-label="Results">${tabs.map(t => `<button type="button" role="tab" data-tab="${t[0]}" aria-selected="${c.tab === t[0]}">${t[1]}</button>`).join('')}</div><div role="tabpanel">${panes[c.tab]()}</div>`;
  }

  /* ---------- PDF reports ---------- */
  async function makePDF(c, kind) {
    const s = c.source, r = await R.build({
      kind, name: c.details.project || c.name, files: c.files, result: { ...c.result, findings: mark(c) }, app: c.result.app, deps: c.deps, library: LIB, counts: COUNTS, score: E.score,
      token: c.token, live: c.live, holders: c.holders || null, nft: c.nft || null, proof: s && s.proof && s.proof.runtime ? s.proof : null, compiler: s ? s.compiler : '', from: s ? s.from : '', proxy: s && s.usedImplementation ? s.proxy : '', repo: c.repo,
      details: { ...c.details, reviewDate: Date.now(), network: c.details.network || (c.place ? CHAINS[c.place.chain] : '') }
    });
    lastReport = { name: c.details.project || (c.token && c.token.name) || (c.nft && c.nft.name) || c.name, kind: kind === 'token' ? 'Token audit' : c.nft ? 'NFT audit' : 'Security audit', bytes: r.bytes, filename: r.filename, network: c.place ? CHAINS[c.place.chain] : '', address: c.place ? c.place.address : '' };
    return r;
  }
  async function pdf(c, kind, btn, out) {
    const was = btn.textContent; btn.disabled = true; btn.textContent = 'Making the PDF…'; await new Promise(r => setTimeout(r, 30));
    try { const r = await makePDF(c, kind); await giveFile(r.filename, r.bytes); out(`${r.pages}-page report ready: ${r.filename}`); historyFromScan(c, kind, r).then(id => { if (id) out(`${r.pages}-page report ready: ${r.filename}. Saved in the team history as ${id}.`); }).catch(() => {}); } catch (e) { console.error(e); out(e.message || 'The PDF couldn’t be made.'); }
    btn.disabled = false; btn.textContent = was;
  }

  $('result').addEventListener('click', e => {
    if (!cur) return; const b = e.target.closest('button,a'); if (!b) return; const c = cur, d = c.details, note = t => { const x = $('result-say'); if (x) x.textContent = t; }, redo = () => { const y = scrollY; draw(); scrollTo(0, y); if (c.savedId) store(); };
    if (b.dataset.tab) { c.tab = b.dataset.tab; draw(); $('result').querySelector(`[data-tab="${c.tab}"]`).focus({ preventScroll: true }); }
    else if (b.dataset.pdf) pdf(c, b.dataset.pdf, b, note);
    else if (b.dataset.sev !== undefined) { c.sev = b.dataset.sev; c.openKey = ''; draw(); }
    else if (b.dataset.state !== undefined) { const k = b.closest('.item').dataset.key; if (b.dataset.state) c.states[k] = b.dataset.state; else delete c.states[k]; c.openKey = k; redo(); if (b.dataset.state === 'dismissed') { const t = $('result').querySelector(`textarea[data-reason="${CSS.escape(k)}"]`); if (t) t.focus(); } }
    else if (b.dataset.quick !== undefined) { const box = b.closest('.why-not').querySelector('textarea'), k = box.dataset.reason; box.value = b.textContent; c.details.reasons = c.details.reasons || {}; c.details.reasons[k] = box.value; if (c.savedId) store(); box.focus(); }
    else if (b.dataset.do === 'save') { const ok = store(); draw(); $('result-say').innerHTML = ok ? 'Saved. Find it under <a href="#saved">Saved</a>.' : 'This browser isn’t letting us save. Download the PDF instead.'; }
    else if (b.dataset.do === 'ai') { c.tab = 'ai'; if (!c.ai) c.ai = { plan: plan(c), next: 0, found: [], lost: 0, spent: 0 }; draw(); }
    else if (b.dataset.do === 'ai-go') reading(c);
    else if (b.dataset.mfix || b.dataset.mopen) { const i = +(b.dataset.mfix || b.dataset.mopen); d.findings[i].state = b.dataset.mfix ? 'Fixed' : 'Open'; redo(); }
    else if (b.dataset.mdrop) { d.findings.splice(+b.dataset.mdrop, 1); redo(); }
    else if (b.dataset.tdrop) { d.tests.splice(+b.dataset.tdrop, 1); redo(); }
  });
  // Adding a problem or a test, with the button or the Enter key
  $('result').addEventListener('submit', e => {
    e.preventDefault(); if (!cur) return; const d = cur.details, v = k => $(k).value.trim();
    if (e.target.id === 'add-finding') { if (!v('m-title')) { $('m-title').focus(); return; } d.findings.push({ sev: v('m-sev'), title: v('m-title'), where: v('m-where'), why: v('m-why'), fix: v('m-fix'), state: 'Open' }); }
    else if (e.target.id === 'add-test') { if (!v('t-name')) { $('t-name').focus(); return; } d.tests.push({ name: v('t-name'), result: v('t-result'), note: v('t-note') }); }
    else return;
    const y = scrollY; draw(); scrollTo(0, y); if (cur.savedId) store();
  });
  $('result').addEventListener('input', e => { const r = e.target.dataset && e.target.dataset.reason; if (r !== undefined && cur) { cur.details.reasons = cur.details.reasons || {}; cur.details.reasons[r] = e.target.value; if (cur.savedId) { clearTimeout(draftTimer); draftTimer = setTimeout(store, 500); } return; } });
  $('result').addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.d; if (k && cur) { cur.details[k] = e.target.value; if (cur.savedId) { clearTimeout(draftTimer); draftTimer = setTimeout(store, 500); } if (k === 'reviewer') $('result-say').textContent = e.target.value.trim() ? 'The PDF will say it was reviewed by ' + e.target.value.trim() + '.' : signLine(cur); } });
  $('result').addEventListener('change', e => { if (e.target.id === 'file-pick') { cur.file = +e.target.value; draw(); } });

  /* ---------- The full AI reading ---------- */
  const PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10] }; // dollars for a million tokens, read from Anthropic's price page in December 2026
  const price = (i, o) => { const p = PRICE[features.model] || PRICE['claude-opus-5-5']; return (i * p[0] + o * p[1]) / 1e6; };
  const PIECE = 120000, CHECK = inClaude ? 180000 : 240000, MOST = 1300000;
  function plan(c) {
    const facts = c.result.app.facts, rank = f => (isSol(f) ? (/(^|[/:])(@openzeppelin|node_modules|lib)\//i.test(f.name) ? 5 : 0) : (facts.handlers || []).includes(f.name) ? 1 : (facts.pages || []).includes(f.name) ? 2 : /\.(json|toml|env|txt)$/i.test(f.name) ? 4 : 3);
    const skipped = [], units = [];
    c.files.slice().sort((a, b) => rank(a) - rank(b)).forEach(f => {
      if (/(^|\/)(package-lock|npm-shrinkwrap)\.json$|\.min\.(js|css)$/i.test(f.name)) { skipped.push(f.name); return; }
      // Long runs of data, such as pictures and compiled code, hold nothing to read. The line numbers stay the same.
      const t = f.text.replace(/(?:0x)?[A-Za-z0-9+/=]{600,}/g, m => `[${m.length} characters of data left out]`); if (!t.trim()) return;
      if (t.length <= PIECE) { units.push({ name: f.name, text: t }); return; }
      let buf = [], n = 0; const push = () => { if (buf.length) units.push({ name: f.name, text: buf.join('\n'), part: true }); buf = []; n = 0; };
      t.split('\n').forEach(l => { for (let k = 0; k < l.length || !k; k += PIECE) { const x = l.slice(k, k + PIECE); if (n + x.length > PIECE) push(); buf.push(x); n += x.length + 1; } }); push();
    });
    let total = 0; const kept = units.filter(u => { if (total + u.text.length > MOST) { if (!skipped.includes(u.name)) skipped.push(u.name); return false; } total += u.text.length; return true; });
    const batches = []; kept.forEach(u => { const b = batches[batches.length - 1]; if (b && b.size + u.text.length <= PIECE) { b.units.push(u); b.size += u.text.length; } else batches.push({ units: [u], size: u.text.length }); });
    return { units: kept, batches, skipped, cost: price(total / 2.5 * 2 + 4000 * batches.length, 9000 * batches.length + 9000) };
  }
  // On claude.ai the page asks Claude directly, on the viewer's own plan, so no key is needed
  let sample = null; if (inClaude) window.claude.use('sample').then(x => { sample = x; if (x) { features.ai = true; if (cur) draw(); } }).catch(() => {});
  async function askHere(body) {
    const t = window.ApptoReader.task(body);
    try {
      const j = await sample.json(`${t.system}\n\n${t.message}\n\nReply with only one JSON object that follows this JSON Schema:\n${JSON.stringify(t.shape)}`, { modelTier: 'complex', cache: false }), out = window.ApptoReader.clean(body, j);
      if (out) return { model: 'Claude', usage: { in: 0, out: 0 }, ...out };
    } catch (e) {
      const why = { rate_limited: 'You’ve reached your Claude usage limit for now. Press Continue later.', not_granted: 'This page needs your permission to use Claude. Reload it, then choose Allow.', sampling_disabled: 'Claude isn’t available to this page on your account.', refused: 'Claude declined to read this part of the code. Try the files in smaller groups.', prompt_too_large: 'This part is too large. Try the files in smaller groups.', session_expired: 'Sign in to Claude again, then press Continue.' }[e && e.code];
      if (why) throw new Error(why);
    }
    throw new Error('The AI reading couldn’t finish this part. Press Continue to try again.');
  }
  async function askAI(body) {
    if (inClaude) return askHere(body);
    let r, j; try { r = await fetch('/api/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); j = await r.json(); } catch (e) { throw new Error('The connection dropped. Press Continue to carry on from here.'); }
    if (r.ok && j && !j.error) return j; const why = j && j.error;
    throw new Error({ signed_out: 'You’ve been signed out. Save this scan, then reload the page and sign in again.', not_found: 'You’ve been signed out. Save this scan, then reload the page and sign in again.', rate_limited: 'The AI reading has reached the limit set in Vercel. Try again later.', bad_key: 'Anthropic refused the key. Check ANTHROPIC_API_KEY in Vercel, then redeploy.', no_credit: 'Your Anthropic account has no credit left. Add some in the Claude Console, then press Continue.', busy: 'Claude is busy just now. Wait a minute, then press Continue.', declined: 'Claude declined to read this part of the code. Try the files in smaller groups.', too_long: 'This part had too much to report at once. Try the files in smaller groups.', too_slow: 'This part took too long. Press Continue to try it again.', not_configured: 'The AI reading isn’t set up. Add ANTHROPIC_API_KEY in Vercel, then redeploy.' }[why] || 'The AI reading couldn’t finish this part. Press Continue to try again.');
  }
  // Finds the quoted line. A finding that quotes code that isn't in the project is thrown away.
  function locate(c, f) {
    const flat = t => t.replace(/\s+/g, ' ').trim(), q = flat(f.quote || ''); if (q.length < 4) return null;
    const order = c.files.filter(x => x.name === f.file).concat(c.files.filter(x => x.name !== f.file));
    for (const key of [q, q.length > 60 ? q.slice(0, 60) : ''].filter(Boolean)) for (const x of order) { const lines = x.text.split(/\r?\n/), hit = lines.findIndex(l => l.includes(f.quote.trim()) || flat(l).includes(key)); if (hit >= 0 && (x.name === f.file || key.length >= 20)) return { file: x.name, line: hit + 1 }; }
    return null;
  }
  async function reading(c) {
    const a = c.ai, p = a.plan, step = t => { a.busy = t; if (cur === c) draw(); }, still = () => cur === c; a.error = ''; let awake = null;
    try { awake = await navigator.wakeLock.request('screen'); } catch (e) { /* not offered here */ }
    try {
      const known = c.result.findings.map(f => f.title + ' (' + placeOf(f) + ')');
      for (; a.next < p.batches.length; a.next++) {
        step(`Reading part ${a.next + 1} of ${p.batches.length}…`);
        const here = p.batches[a.next].units, names = new Set(here.map(u => u.name)), r = await askAI({ step: 'read', files: here.map(u => ({ name: u.name, text: u.text })), others: c.files.map(f => f.name).filter(n => !names.has(n)), known });
        a.model = r.model; a.spent += price(r.usage.in, r.usage.out);
        r.findings.forEach(f => { const x = locate(c, f); if (x) a.found.push({ ...f, file: x.file, line: x.line }); else a.lost++; });
      }
      // The second reading goes over the same code in larger groups, with the findings that belong to each
      if (!a.groups) {
        const scan = c.result.findings.filter(f => !c.states[f.key] && f.id !== 'app-known-bug'), need = new Set([...a.found.map(f => f.file), ...scan.map(f => f.file)]); a.groups = []; a.checked = 0; a.verdicts = []; a.cleared = 0; a.doubts = []; a.summary = []; a.about = '';
        let us = p.units.filter(u => need.has(u.name)); if (!us.length) us = p.units.slice(0, 1);
        us.forEach(u => { const g = a.groups[a.groups.length - 1]; if (g && (g.size + u.text.length <= CHECK)) { g.units.push(u); g.size += u.text.length; } else a.groups.push({ units: [u], size: u.text.length }); });
        const home = (file, quote) => { const i = a.groups.findIndex(g => g.units.some(u => u.name === file && (!quote || u.text.includes(quote.trim())))); return i >= 0 ? i : a.groups.findIndex(g => g.units.some(u => u.name === file)); };
        a.groups.forEach((g, i) => { g.found = a.found.filter(f => home(f.file, f.quote) === i); g.scan = scan.filter(f => home(f.file) === i); });
      }
      for (; a.checked < a.groups.length; a.checked++) {
        step(`Checking the findings against the code${a.groups.length > 1 ? ', part ' + (a.checked + 1) + ' of ' + a.groups.length : ''}…`); const g = a.groups[a.checked];
        const r = await askAI({ step: 'check', files: g.units.map(u => ({ name: u.name, text: u.text })), findings: g.found, scanner: g.scan.map(f => `${f.title}. Harm: ${f.sev}. ${placeOf(f)}${f.note ? '. ' + f.note : ''}`) });
        a.spent += price(r.usage.in, r.usage.out); if (!a.about) a.about = r.about; a.summary.push(...r.summary);
        g.found.forEach((f, i) => { const v = r.verdicts.find(x => x.i === i); f.keep = !v || v.keep; f.unsure = !v; if (v && v.sev) f.sev = v.sev; });
        r.scanner.filter(v => !v.problem && v.reason).forEach(v => { const f = g.scan[v.i]; if (!f) return; if (f.sev === 'critical' || f.sev === 'high') a.doubts.push({ title: f.title, sev: f.sev, reason: v.reason }); else { c.states[f.key] = 'dismissed'; (c.details.reasons = c.details.reasons || {})[f.key] = v.reason; a.cleared++; } });
      }
      const d = c.details, keep = a.found.filter(f => f.keep !== false), part = p.skipped.length ? ' These files were not read by the AI: ' + p.skipped.slice(0, 30).join(', ') + (p.skipped.length > 30 ? ' and ' + (p.skipped.length - 30) + ' more' : '') + '.' : '';
      a.rejected = a.found.length - keep.length;
      d.findings = d.findings.filter(f => f.by !== 'ai').concat(keep.map(f => ({ by: 'ai', tested: false, app: !c.files.some(x => x.name === f.file && isSol(x)), sev: f.sev, title: f.title, where: f.where || f.file, file: f.file, lines: [f.line], cat: f.cat, note: f.note, why: f.why, fix: f.fix, state: 'Open' })));
      Object.assign(d, { readBy: a.model, readOnly: true, summary: a.summary.slice(0, 3), readNote: `The Apptochain security team read the code to look for problems that known patterns miss, then read it again and tried to prove each finding wrong. ${a.rejected ? plural(a.rejected, 'finding') + ' did not survive. ' : ''}The code was not run and no attack was tried.`, scopeNotes: part ? [part.trim()] : [] });
      if (!d.about && a.about) d.about = a.about; a.done = true;
    } catch (e) { a.error = e.message; }
    a.busy = ''; try { if (awake) await awake.release(); } catch (e) { /* already off */ }
    if (still()) { draw(); if (c.savedId) store(); }
  }
  function store() {
    const c = cur, big = c.files.reduce((n, f) => n + f.text.length, 0) > 900000, rec = { id: c.savedId || 's' + Date.now().toString(36), at: Date.now(), name: c.details.project || c.name, where: c.where, place: c.place, files: big ? [] : c.files, states: c.states, score: scoreOf(c), counts: countOf(c), lines: c.result.lines + c.result.app.lines, details: cleanDetails(c.details) };
    const i = S.scans.findIndex(x => x.id === rec.id), before = S.scans.slice(); if (i >= 0) S.scans[i] = rec; else S.scans.unshift(rec); if (!save()) { S.scans = before; return false; } c.savedId = rec.id; return true;
  }

  /* ---------- Token check ---------- */
  const money = n => (n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + ' billion' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + ' million' : '$' + Math.round(n).toLocaleString('en-US'));
  const big = s => { const x = s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return x.length > 26 ? 'About ' + Number(s).toExponential(2).replace('e+', ' × 10^') : x; };
  $('token-form').onsubmit = async e => {
    e.preventDefault(); const out = $('token-result'), b = e.target.querySelector('.btn'), chain = $('token-chain').value, address = $('token-address').value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) { out.innerHTML = '<p class="error">That isn’t a full contract address. It starts with 0x and has 42 characters.</p>'; return; }
    b.disabled = true; out.innerHTML = '<p class="lead">Reading the blockchain and running the safe tests…</p>';
    try {
      const q = at(chain, address);
      if ($('token-type').value === 'nft') { out.innerHTML = '<p class="lead">Reading the collection from the blockchain…</p>'; const n = await ask('nft', q); drawNFT(n, chain); }
      else { const [t, l, h] = await Promise.all([ask('token', q), ask('live', q).catch(() => null), ask('holders', q).catch(() => null)]); drawToken(t, l && l.isContract ? l : null, chain, h); }
    } catch (x) { out.innerHTML = `<p class="error">${esc(x.why === 'not_a_contract' ? 'That address isn’t a contract on this network. Check the network and try again.' : x.message)}</p>`; }
    b.disabled = false;
  };

  /* ---------- NFT collection check ---------- */
  function drawNFT(n, chain) {
    const out = $('token-result'), rows = [], flag = (s, label, value, why) => rows.push([s, label, value, why]), g = n.goplus, yn = x => x === true ? 'Yes' : x === false ? 'No' : 'Not reported';
    if (!n.standard) flag('medium', 'Standard', 'Not reported', 'The contract did not say it is ERC-721 or ERC-1155. It may be a token, or an NFT contract without the standard interface check.');
    else flag('ok', 'Standard', n.standard, n.interfaces.enumerable ? 'It can also list every NFT (Enumerable).' : '');
    flag('info', 'NFTs in existence', n.totalMinted !== null ? big(n.totalMinted) : 'Not shown', n.totalMinted === null ? 'The contract has no totalSupply. Check the code for a maximum.' : '');
    if (g && g.owners !== null) flag('info', 'Holders', big(String(g.owners)), 'From GoPlus.');
    flag(n.owner ? 'medium' : 'info', 'Owner', n.owner || 'Not shown', n.owner ? 'This wallet can use owner-only functions, such as changing metadata or royalties, if the code has them.' : '');
    if (n.royalty) flag(n.royalty.bps > 1000 ? 'medium' : 'info', 'Royalty', (+(n.royalty.bps / 100).toFixed(2)) + '% of each resale', 'Paid to ' + n.royalty.receiver + '.');
    else flag('info', 'Royalty', 'No ERC-2981 royalty reported', '');
    if (n.storage) flag(n.storage.kind === 'web' ? 'high' : n.storage.kind === 'unknown' ? 'medium' : 'ok', 'Where the artwork and traits are stored', n.storage.label, n.tokenURI ? 'Token ' + n.sampleId + ': ' + n.tokenURI.slice(0, 120) : 'No metadata address could be read for token 0 or 1.');
    flag(n.proxy ? 'medium' : 'ok', 'Can the code change?', n.proxy ? 'Yes, it’s upgradeable' : 'No standard upgrade slot is set', n.proxy ? 'The code now runs from ' + n.proxy.implementation + '.' : '');
    if (g) [['privilegedMint', 'Owner can mint without limit', 'high'], ['privilegedBurn', 'Owner can burn holders’ NFTs', 'high'], ['transferWithoutApproval', 'NFTs can move without approval', 'high'], ['oversupply', 'Minting can exceed the supply', 'medium'], ['selfDestruct', 'Contract can self-destruct', 'high']].forEach(([k, label, s]) => { if (g[k] !== null) flag(g[k] ? s : 'ok', label, yn(g[k]) + ' (GoPlus)', ''); });
    const order = { high: 0, medium: 1, low: 2, ok: 3, info: 4 }, tag = { high: 'Warning', medium: 'Check', low: 'Minor', ok: 'Good', info: 'Fact' }; rows.sort((a, b) => order[a[0]] - order[b[0]]);
    out.innerHTML = `<h2>${esc(n.name || 'Unnamed collection')}${n.symbol ? ' (' + esc(n.symbol) + ')' : ''}</h2><dl class="meta"><div><dt>Network</dt><dd>${esc(n.chain)}</dd></div><div><dt>Address</dt><dd class="mono">${esc(n.address)}</dd></div>${n.block ? `<div><dt>Read at block</dt><dd>${esc(String(n.block.number))}</dd></div>` : ''}</dl>
      <div class="acts"><button class="btn gold" type="button" data-n="pdf">NFT audit (PDF)</button><button class="btn line" type="button" data-n="scan">Open in the scanner</button><a class="btn line" href="${esc(n.explorer)}/address/${esc(n.address)}" target="_blank" rel="noopener">Open in explorer</a></div><p class="note" id="token-say" role="status"></p>
      <h3 class="sub">Live facts</h3>${rows.map(r => `<div class="power"><strong>${esc(r[1])}</strong><span class="sev ${r[0]}">${tag[r[0]]}</span><p><b>${esc(r[2])}</b>${r[3] ? '<br>' + esc(r[3]) : ''}</p></div>`).join('')}
      ${n.missing.length ? `<p class="note">Could not be read: ${esc(n.missing.join('; '))}.</p>` : ''}<p class="note">Facts come from read-only calls to the blockchain${g ? ' and from GoPlus' : ''}. They don’t prove that the collection is honest. The PDF adds the code scan with ${COUNTS.contract} checks, including the NFT ones.</p>`;
    const note = x => { $('token-say').textContent = x; }, empty = { findings: [], contracts: [], imports: [], lines: 0, compiler: '' };
    out.querySelectorAll('[data-n]').forEach(b => { b.onclick = async () => {
      b.disabled = true; note('Finding the published source code…'); let s = null; try { s = await ask('source', at(chain, n.address)); } catch (x) { if (x.why !== 'not_verified') { note(x.message); b.disabled = false; return; } }
      b.disabled = false;
      if (b.dataset.n === 'scan') { if (!s) { note('The source code isn’t published, so there’s nothing to open in the scanner. You can still make the PDF from the live facts.'); return; } open(s.files, { name: n.name || s.name, where: n.chain + ' ' + n.address, place: { chain, address: n.address }, source: s, nft: n }); return; }
      const files = s ? s.files : [], c = { files, result: s ? examine(files) : { ...empty, app: A.scan([], AL) }, states: {}, name: n.name || (s && s.name) || 'NFT collection', place: { chain, address: n.address }, source: s, nft: n, live: null, deps: null, repo: null, details: cleanDetails({ symbol: n.symbol || '', network: n.chain }) };
      if (!s) note('The source code isn’t published, so the PDF covers the live facts only.');
      await pdf(c, 'full', b, note);
    }; });
  }
  function drawToken(t, live, chain, holders) {
    const out = $('token-result');
    if (!t.isContract) { out.innerHTML = `<div class="empty"><h3>That address isn’t a contract on ${esc(t.chain)}</h3><p>It may be an ordinary wallet, or a contract on another network. Check the network and try again.</p></div>`; return; }
    const p = t.powers, rows = [], flag = (s, label, value, why) => rows.push([s, label, value, why]), gone = t.renounced, on = k => p[k] && !gone, fns = k => 'Function' + (p[k].length > 1 ? 's' : '') + ': ' + p[k].join(', ');
    if (t.verified === true) flag('ok', 'Source code', 'Published', 'The audit can include a full code scan.'); else if (t.verified === false) flag('high', 'Source code', 'Not found on Sourcify', 'It may be published on the block explorer instead. If you can’t find it anywhere, be careful.');
    if (t.proxy) flag(t.proxy.kind === 'upgradeable' ? 'medium' : 'info', 'Can the code change?', t.proxy.kind === 'upgradeable' ? 'Yes, it’s upgradeable' : 'No, it’s a fixed copy of another contract', t.proxy.kind === 'upgradeable' ? 'Whoever controls upgrades can replace every rule shown here.' : 'It runs the code at ' + t.proxy.address + '.'); else flag('ok', 'Can the code change?', 'No standard upgrade slot is in use', 'Unusual upgrade designs wouldn’t show up here.');
    if (t.owner) flag(gone ? 'ok' : 'medium', 'Owner', gone ? 'Given up' : t.owner, gone ? 'The owner address is empty, so owner-only functions can’t be used. Other admin roles could still exist.' : 'This wallet can use the owner-only functions.'); else flag('info', 'Owner', 'Not shown by the contract', 'It may have no owner, or may use another system for roles.');
    if (t.paused === true) flag('high', 'Paused right now', 'Yes', 'Transfers may be stopped.');
    const KINDS = [['mint', 'Can create tokens', 'medium'], ['blocklist', 'Can block wallets', 'high'], ['trading', 'Can switch trading', 'high'], ['fees', 'Can change fees', 'medium'], ['pause', 'Can pause', 'medium'], ['limits', 'Can change limits', 'low']];
    KINDS.forEach(([k, label, s]) => { if (p[k]) flag(on(k) ? s : 'info', label, on(k) ? 'Likely' : 'The function exists, but ownership was given up', fns(k)); }); if (!KINDS.some(([k]) => p[k])) flag('info', 'Special powers', 'None of the common ones found', 'Functions with unusual names wouldn’t show up here.');
    const m = t.market; if (m && m.pairs) { flag(m.liquidity < 10000 ? 'high' : m.liquidity < 100000 ? 'medium' : 'ok', 'Liquidity', money(m.liquidity), m.liquidity < 10000 ? 'Very little. Even a small sale could move the price a lot.' : 'Across ' + plural(m.pairs, 'trading pair') + '. This doesn’t show whether it’s locked.'); flag('info', 'Traded in the last day', money(m.volume), m.created ? 'First pair opened ' + day(m.created) + '.' : ''); } else if (m) flag('high', 'Liquidity', 'No trading pair found', 'DexScreener lists no market for it on ' + t.chain + '.');
    const order = { high: 0, medium: 1, low: 2, ok: 3, info: 4 }, tag = { high: 'Warning', medium: 'Check', low: 'Minor', ok: 'Good', info: 'Fact' }; rows.sort((a, b) => order[a[0]] - order[b[0]]);
    out.innerHTML = `<h2>${esc(t.name || 'Unnamed contract')}${t.symbol ? ' (' + esc(t.symbol) + ')' : ''}</h2><dl class="meta"><div><dt>Network</dt><dd>${esc(t.chain)}</dd></div>${t.supply ? `<div><dt>Total supply</dt><dd>${esc(big(t.supply))}</dd></div>` : ''}<div><dt>Address</dt><dd class="mono">${esc(t.address)}</dd></div></dl>
      <div class="acts"><button class="btn gold" type="button" data-t="pdf">Token audit (PDF)</button><button class="btn line" type="button" data-t="scan">Open in the scanner</button><a class="btn line" href="${esc(t.explorer)}/token/${esc(t.address)}" target="_blank" rel="noopener">Open in explorer</a>${m && m.url ? `<a class="btn line" href="${esc(m.url)}" target="_blank" rel="noopener">See the market</a>` : ''}</div><p class="note" id="token-say" role="status">${features.ai ? 'For the full AI reading, or to add your own findings and name, open it in the scanner first.' : 'To add your own findings and name, open it in the scanner first.'}</p>
      <h3 class="sub">Live facts</h3>${rows.map(r => `<div class="power"><strong>${esc(r[1])}</strong><span class="sev ${r[0]}">${tag[r[0]]}</span><p><b>${esc(r[2])}</b>${r[3] ? '<br>' + esc(r[3]) : ''}</p></div>`).join('')}${holders ? `<h3 class="sub">Largest holders</h3>${holders.list.slice(0, 8).map(h => `<div class="power"><strong class="mono">${esc(h.address.slice(0, 8) + '…' + h.address.slice(-6))}</strong><span class="sev ${h.contract || h.locked || h.share < .05 ? 'info' : 'medium'}">${(h.share * 100).toFixed(1)}%</span><p>${h.contract ? 'Contract' : 'Ordinary wallet'}${h.locked ? ', marked as locked' : ''}${h.tag ? ', ' + esc(h.tag) : ''}</p></div>`).join('')}` : ''}<h3 class="sub">Safe tests</h3>${live ? testsHTML(live) : '<p class="note">The tests couldn’t run just now. Try again in a minute.</p>'}
      <p class="note">This doesn’t test whether holders can sell on an exchange, ${holders ? '' : 'show who holds the most tokens, '}or prove that the token is honest.${m ? ' Market data comes from DexScreener.' : ''}${holders ? ' Holder data comes from ' + esc(holders.by) + '.' : ''}</p>`;
    const note = x => { $('token-say').textContent = x; }, empty = { findings: [], contracts: [], imports: [], lines: 0, compiler: '' };
    out.querySelectorAll('[data-t]').forEach(b => { b.onclick = async () => {
      b.disabled = true; note('Finding the published source code…'); let s = null; try { s = await ask('source', at(chain, t.address)); } catch (x) { if (x.why !== 'not_verified') { note(x.message); b.disabled = false; return; } }
      b.disabled = false;
      if (b.dataset.t === 'scan') { if (!s) { note('The source code isn’t published, so there’s nothing to open in the scanner. You can still make the PDF from the live facts.'); return; } open(s.files, { name: t.name || s.name, where: t.chain + ' ' + t.address, place: { chain, address: t.address }, source: s, token: t, live, info: s.usedImplementation ? 'This address is a proxy. The scan covers the code it currently points to, at ' + s.proxy + '.' : '' }, note); return; }
      const files = s ? s.files : [], c = { files, result: s ? examine(files) : { ...empty, app: A.scan([], AL) }, states: {}, name: t.name || (s && s.name) || 'Token', place: { chain, address: t.address }, source: s, token: t, live, deps: null, repo: null, details: cleanDetails({ symbol: t.symbol, network: t.chain }) }; addHolders(c, holders);
      await pdf(c, 'token', b, note);
    }; });
  }

  /* ---------- Saved scans ---------- */
  function drawWork() {
    const s = S.scans;
    $('work').innerHTML = (s.length ? s.map(x => `<div class="card ${tone(x.score)}" data-id="${x.id}"><b>${x.score}</b><div><a class="name" href="#scan" data-open>${esc(x.name)}</a><p>${day(x.at)}, ${SEV.slice(0, 4).map(k => x.counts[k] + ' ' + NAME[k].toLowerCase()).join(', ')}</p>${x.where ? `<p>${esc(x.where)}</p>` : ''}</div><div class="acts"><button class="btn line small" type="button" data-remove>Delete</button></div></div>`).join('') : '<div class="empty"><h3>No saved scans yet</h3><p>Scan something, then choose Save. Your review notes are saved with it.</p><div class="acts"><a class="btn gold" href="#scan">Scan code</a></div></div>')
      + `<div class="acts">${s.length ? '<button class="btn line" type="button" data-backup>Copy a backup</button>' : ''}<button class="btn line" type="button" data-restore>Restore a backup</button></div><div id="restore" hidden><label class="sub" for="restore-text">Paste your backup</label><textarea id="restore-text" rows="4" class="mono" spellcheck="false"></textarea><div class="acts"><button class="btn" type="button" data-restore-go>Restore</button></div></div><p class="note" id="work-say" role="status"></p>`;
  }
  $('work').addEventListener('click', e => {
    const b = e.target.closest('button,a'); if (!b) return; const row = b.closest('.card'), x = row && S.scans.find(s => s.id === row.dataset.id), note = t => { $('work-say').textContent = t; };
    if (b.dataset.open !== undefined) {
      if (!x.files.length) { e.preventDefault(); note('The code was too large to keep, so only the result was saved.'); return; }
      cur = { files: x.files, result: examine(x.files), states: { ...x.states }, name: x.name, where: x.where, place: x.place, source: null, repo: null, info: '', tab: 'problems', sev: '', fp: '', ai: null, savedId: x.id, details: cleanDetails(x.details), token: null, live: null, deps: null };
      const c = cur; draw(); if (x.place && !inClaude) ask('source', at(x.place.chain, x.place.address)).then(s => { c.source = s; }).catch(() => {}); follow(c); setTimeout(() => $('result').scrollIntoView(), 60);
    } else if (b.dataset.remove !== undefined) { if (b.dataset.sure) { S.scans = S.scans.filter(s => s !== x); if (cur && cur.savedId === x.id) cur.savedId = ''; save(); drawWork(); } else { b.dataset.sure = '1'; b.textContent = 'Delete for good?'; } }
    else if (b.dataset.backup !== undefined) copyText(JSON.stringify({ app: 'apptochain', scans: S.scans }), b);
    else if (b.dataset.restore !== undefined) { $('restore').hidden = false; $('restore-text').focus(); }
    else if (b.dataset.restoreGo !== undefined) {
      let j = null; try { j = JSON.parse($('restore-text').value); } catch (x1) { /* not a backup */ } if (!j || j.app !== 'apptochain' || !Array.isArray(j.scans)) { note('That isn’t an Apptochain backup. Paste the whole text you copied.'); return; }
      const have = new Set(S.scans.map(s => s.id)), add = j.scans.map(cleanScan).filter(s => s && !have.has(s.id)), before = S.scans; S.scans = S.scans.concat(add); if (!save()) { S.scans = before; note('This browser isn’t letting us save.'); return; } drawWork(); $('work-say').textContent = add.length ? plural(add.length, 'scan') + ' restored.' : 'Those scans are already here.';
    }
  });

  /* ---------- Publishing to the website ---------- */
  let chosen = null;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function pick(p) { chosen = p; $('p-picked').textContent = p ? p.filename + ', ' + Math.max(1, Math.round(p.bytes.length / 1024)) + ' KB' : 'No file chosen'; }
  $('p-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 3.1e6) { pick(null); $('p-picked').textContent = 'That PDF is over 3 MB. Upload it to the audits folder on GitHub instead.'; return; } const bytes = new Uint8Array(await f.arrayBuffer()); if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') { pick(null); $('p-picked').textContent = 'That file isn’t a PDF.'; return; } pick({ filename: f.name, bytes }); };
  $('p-last').onclick = () => { if (!lastReport) return; pick(lastReport); $('p-name').value = lastReport.name; $('p-kind').value = lastReport.kind; $('p-network').value = lastReport.network; $('p-address').value = lastReport.address; };
  function drawSite() {
    $('p-last').hidden = !lastReport; if (!$('p-date').value) $('p-date').value = today(); $('publish-form').hidden = !features.publish;
    $('site-how').textContent = features.publish ? 'Publishing saves the PDF to your GitHub project. Vercel then updates the site, which usually takes about a minute.' : inClaude ? 'Publishing works in the team area of your live website. Until then, upload finished PDFs to the audits folder of your GitHub project and they appear by themselves.' : 'To publish from here, add GITHUB_TOKEN and GITHUB_REPO in Vercel, as the README explains. Until then, upload finished PDFs to the audits folder of your GitHub project and they appear by themselves.';
    const list = $('site-list'); if (inClaude) { list.innerHTML = '<p class="note">The list shows on your live website.</p>'; return; }
    list.innerHTML = '<p class="note">Loading…</p>';
    fetch('/api/audits').then(r => r.json()).then(j => { list.innerHTML = j.audits.length ? j.audits.map(x => `<div class="power" data-file="${esc(x.file)}"><strong>${esc(x.name)}</strong><span class="sev ok">On the website</span><p>${esc([x.kind, x.date && day(x.date)].filter(Boolean).join(', '))}<br><a class="link" href="/audits/${encodeURIComponent(x.file)}" target="_blank" rel="noopener">Open the PDF</a>${features.publish ? '<button class="link" type="button" data-down>Take down</button>' : ''}</p></div>`).join('') : '<div class="empty"><h3>No audits published yet</h3><p>Your first one will appear here and on the website.</p></div>'; }).catch(() => { list.innerHTML = '<p class="note">The list couldn’t be loaded. Try again in a minute.</p>'; });
  }
  async function publish(body) { let r; try { r = await fetch('/api/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { throw new Error('We couldn’t connect. Check your internet and try again.'); } const j = await r.json().catch(() => null); if (r.ok) return j; throw new Error(r.status === 401 || (j && j.error === 'not_found') ? 'You’ve been signed out. Reload the page and sign in again.' : r.status === 413 ? 'That PDF is too large to publish from here.' : j && j.error === 'no_access' ? 'GitHub refused the key. Check that GITHUB_TOKEN can change contents in this project.' : 'It couldn’t be published. Try again in a minute.'); }
  $('publish-form').onsubmit = async e => {
    e.preventDefault(); const err = $('p-error'), b = $('p-go'), v = k => $('p-' + k).value.trim(), fail = (t, f) => { err.textContent = t; err.hidden = false; if (f) $(f).focus(); }; err.hidden = true;
    if (!chosen) return fail('Choose the audit’s PDF first.'); if (!v('name')) return fail('Add the project’s name.', 'p-name'); if (!v('date')) return fail('Add the date.', 'p-date'); if (v('address') && !/^0x[0-9a-fA-F]{40}$/.test(v('address'))) return fail('That isn’t a full contract address.', 'p-address'); if (!$('p-ok').checked) return fail('Confirm that a person reviewed it and the client agrees.', 'p-ok');
    b.disabled = true; b.textContent = 'Publishing…'; let bin = ''; for (let i = 0; i < chosen.bytes.length; i += 8192) bin += String.fromCharCode(...chosen.bytes.subarray(i, i + 8192));
    try { await publish({ name: v('name'), kind: v('kind'), date: v('date'), network: v('network'), address: v('address'), pdf: btoa(bin) }); $('p-say').textContent = 'Published. It will show on the website in about a minute.'; pick(null); ['name', 'network', 'address'].forEach(k => { $('p-' + k).value = ''; }); $('p-ok').checked = false; } catch (x) { fail(x.message); }
    b.disabled = false; b.textContent = 'Publish to the website';
  };
  $('site-list').addEventListener('click', async e => { const b = e.target.closest('[data-down]'); if (!b) return; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Take it down for good?'; return; } b.disabled = true; try { await publish({ remove: b.closest('[data-file]').dataset.file }); $('p-say').textContent = 'Taken down. The website updates in about a minute.'; b.closest('[data-file]').remove(); } catch (x) { $('p-say').textContent = x.message; b.disabled = false; } });

  /* ---------- Library ---------- */
  const cats = [...new Set(ALL.map(x => x.cat))]; let libSev = '';
  $('lib-cat').innerHTML = '<option value="">All topics</option>' + cats.map(c => `<option>${c}</option>`).join('');
  const plain = (t, label) => `<div><h4>${label}</h4><div class="code mono" tabindex="0" aria-label="${label}">${t.split('\n').map((x, i) => `<div><i>${i + 1}</i><span>${esc(x) || ' '}</span></div>`).join('')}</div></div>`;
  function drawLibrary(openId) {
    const q = $('lib-search').value.trim().toLowerCase(), cat = $('lib-cat').value; $('lib-sev').innerHTML = `<button type="button" data-s="" aria-pressed="${!libSev}">All</button>` + SEV.map(s => `<button type="button" data-s="${s}" aria-pressed="${libSev === s}">${NAME[s]}</button>`).join('');
    const list = ALL.filter(x => (!cat || x.cat === cat) && (!libSev || x.sev === libSev) && (!q || (x.title + ' ' + x.why + ' ' + x.fix + ' ' + x.id + ' ' + x.cat + (x.swc ? ' swc-' + x.swc : '') + (x.cwe ? ' cwe-' + x.cwe : '')).toLowerCase().includes(q))).sort((a, b) => E.RANK[a.sev] - E.RANK[b.sev]);
    $('lib-count').textContent = 'Showing ' + list.length + ' of ' + ALL.length;
    $('lib-list').innerHTML = list.map(x => `<details class="item" id="check-${x.id}"${x.id === openId ? ' open' : ''}><summary>${sev(x.sev)}<div><strong>${esc(x.title)}</strong>${x.often ? ' <span class="often">Often fine</span>' : ''}<span class="at">${x.app ? 'Website and server: ' : 'Contracts: '}${x.cat}${x.swc ? ', SWC-' + x.swc : x.cwe ? ', CWE-' + x.cwe : ''}</span></div></summary><div class="more"><h4>What can go wrong</h4><p>${esc(x.why)}</p><h4>How to fix it</h4><p>${esc(x.fix)}</p>${x.fine ? `<h4>When this is usually fine</h4><p>${esc(x.fine)}</p>` : ''}${f.state === 'dismissed' ? `<div class="why-not"><label for="why-${esc(f.key)}">Why it isn’t a problem <span class="note">(goes in the PDF)</span></label><textarea id="why-${esc(f.key)}" rows="3" maxlength="600" data-reason="${esc(f.key)}">${esc(f.reason)}</textarea><div class="chips" role="group" aria-label="Common reasons">${[...(x.reasons || []), 'We checked this by hand, and it can’t be misused here.'].map((t, i) => `<button type="button" class="btn line small" data-quick="${i}">${esc(t)}</button>`).join('')}</div></div>` : ''}<div class="two">${plain(x.bad, 'Risky')}${plain(x.good, 'Safer')}</div></div></details>`).join('') || '<div class="empty"><h3>No match</h3><p>Try a shorter word, or choose all topics.</p></div>';
  }
  $('lib-search').oninput = () => drawLibrary(); $('lib-cat').onchange = () => drawLibrary(); $('lib-sev').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { libSev = b.dataset.s; drawLibrary(); } };

  /* ---------- Moving between screens ---------- */
  function move(ev) {
    const id = location.hash.slice(1); let el = null, view;
    if (/^check-/.test(id) && LIB[id.slice(6)]) { $('lib-search').value = ''; $('lib-cat').value = ''; libSev = ''; drawLibrary(id.slice(6)); view = $('library'); el = $(id); } else { view = (id && document.querySelector('.view#' + CSS.escape(id))) || $('scan'); }
    if (view.id === 'saved') { drawWork(); drawHistory(); } if (view.id === 'website') drawSite(); if (view.id === 'library' && !el) drawLibrary();
    document.querySelectorAll('.view').forEach(v => { v.hidden = v !== view; });
    document.querySelectorAll('.top nav a,.tabs a').forEach(a => { if (a.hash === '#' + view.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (el) el.scrollIntoView(); else if (ev) { scrollTo(0, 0); const h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
  }

  /* ---------- Scan history, kept on the server for the team ---------- */
  let historyOff = false;
  const hexOf = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  async function saveHistory(rec) {
    if (inClaude || historyOff) return null;
    try {
      const r = await fetch('/api/scans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scan: rec }) }), j = await r.json().catch(() => null);
      if (r.ok && j && j.id) return j.id; if (j && j.error === 'not_configured') historyOff = true;
    } catch (e) { /* offline: the PDF is still given */ }
    return null;
  }
  // What ran for a code scan, in order, with the reason when a step did not run.
  function stagesOf(c) {
    const s = c.source, n = c.files.length, st = (name, state, detail) => ({ name, state, detail });
    return [st('Read the code structure', 'passed', n + ' files, ' + (c.result.lines + c.result.app.lines) + ' lines of code'), st('Known problems', 'passed', COUNTS.contract + ' contract checks and ' + COUNTS.app + ' website and server checks'),
      c.place ? (s && s.proof && s.proof.runtime ? st('Source matches deployed code', s.proof.runtime === 'exact_match' || s.proof.runtime === 'match' ? 'passed' : 'failed', s.proof.by + ': ' + s.proof.runtime) : st('Source matches deployed code', 'skipped', 'No source check result')) : st('Source matches deployed code', 'skipped', 'No contract address was given'),
      c.place ? (c.live && c.live.tests ? st('Read-only tests on the live token', 'passed', c.live.tests.length + ' calls at one block') : st('Read-only tests on the live token', c.live === null ? 'error' : 'skipped', 'The node did not answer, or the address is not a token')) : st('Read-only tests on the live token', 'skipped', 'No contract address was given'),
      c.place ? (c.holders ? st('Holder list', 'passed', 'From ' + (c.holders.by || 'GoPlus')) : st('Holder list', 'skipped', 'No holder data was returned')) : st('Holder list', 'skipped', 'No contract address was given'),
      c.result.app.facts.packages.length ? (c.deps ? st('Package versions against OSV.dev', 'passed', c.deps.checked + ' versions checked') : st('Package versions against OSV.dev', 'skipped', 'No exact versions, or the lookup failed')) : st('Package versions against OSV.dev', 'skipped', 'No package list was supplied'),
      c.ai ? st('Reading by the team', 'passed', 'Findings checked against the code') : st('Reading by the team', 'skipped', 'Not run for this scan')];
  }
  async function historyFromScan(c, kind, r) {
    const list = mark(c), counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }; list.filter(f => !f.state).forEach(f => { counts[f.sev] = (counts[f.sev] || 0) + 1; });
    return saveHistory({ kind: kind === 'token' ? 'token' : c.result.app.files && c.result.app.files.length ? 'full' : 'contract', name: c.details.project || c.name, target: c.place ? c.place.address : c.where || c.name, network: c.place ? CHAINS[c.place.chain] : '', createdAt: Date.now(), score: r.score, counts,
      config: { scanner: 'apptochain-engine', checks: COUNTS.contract + COUNTS.app, compiler: c.source ? c.source.compiler || '' : '', source: c.source ? c.source.from || '' : c.repo ? 'GitHub' : 'Uploaded or pasted' }, fingerprint: c.fp || '',
      findings: list.map(f => ({ id: f.id, title: (LIB[f.id] || {}).title || f.id, sev: f.sev, state: f.state ? (f.state === 'dismissed' ? 'Not a problem' : 'Fixed') : 'Open', where: [f.contract, f.fn].filter(Boolean).join(', ') || f.file, lines: f.lines, by: 'Scanner', evidence: f.note || '', reason: f.reason || '' })),
      stages: stagesOf(c), report: { file: r.filename, pages: r.pages, sha: await hexOf(r.bytes) } });
  }
  async function drawHistory() {
    const box = $('history'); if (!box) return;
    if (inClaude) { box.innerHTML = ''; return; }
    box.innerHTML = '<p class="note">Loading the team history…</p>';
    let r, j; try { r = await fetch('/api/scans', { cache: 'no-store' }); j = await r.json().catch(() => null); } catch (e) { box.innerHTML = '<p class="error">The history couldn’t be loaded. Check your connection.</p>'; return; }
    if (j && j.error === 'not_configured') { historyOff = true; box.innerHTML = '<p class="note">The team history isn’t switched on yet. Add an Upstash Redis database in Vercel (Storage → Upstash → Connect). It sets KV_REST_API_URL and KV_REST_API_TOKEN. Until then, scans are kept only in this browser, below.</p>'; return; }
    if (!r.ok || !j) { box.innerHTML = '<p class="error">The history couldn’t be loaded (' + esc((j && j.error) || r.status) + ').</p>'; return; }
    const s = j.scans || [];
    box.innerHTML = s.length ? s.map(x => `<div class="card ${x.score === null ? '' : tone(x.score)}" data-sid="${esc(x.id)}"><b>${x.score === null ? '–' : x.score}</b><div><a class="name" href="#saved" data-show>${esc(x.name)}</a><p>${esc(x.id)} · ${esc(x.kind)} · ${day(x.createdAt)}${x.network ? ' · ' + esc(x.network) : ''}</p><p>${SEV.slice(0, 4).map(k => (x.counts[k] || 0) + ' ' + NAME[k].toLowerCase()).join(', ')} · steps: ${['passed', 'failed', 'skipped', 'error'].filter(k => x.stages[k]).map(k => x.stages[k] + ' ' + (k === 'error' ? 'could not run' : k)).join(', ') || 'none'}</p></div><div class="acts"><button class="btn line small" type="button" data-hdel>Delete</button></div></div><div class="hist-detail" data-for="${esc(x.id)}" hidden></div>`).join('') : '<p class="note">No scans in the team history yet. Each PDF you make is added here.</p>';
  }
  $('history') && $('history').addEventListener('click', async e => {
    const b = e.target.closest('button,a'); if (!b) return; const row = b.closest('.card'), id = row && row.dataset.sid; if (!id) return;
    if (b.dataset.show !== undefined) {
      e.preventDefault(); const box = $('history').querySelector(`.hist-detail[data-for="${CSS.escape(id)}"]`); if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false; box.innerHTML = '<p class="note">Opening…</p>';
      const j = await fetch('/api/scans?id=' + encodeURIComponent(id), { cache: 'no-store' }).then(r => r.json()).catch(() => null); const x = j && j.scan; if (!x) { box.innerHTML = '<p class="error">That scan couldn’t be opened.</p>'; return; }
      box.innerHTML = `<table class="mini"><tr><th>Step</th><th>Result</th><th>Detail</th></tr>${x.stages.map(s => `<tr><td>${esc(s.name)}</td><td class="st-${esc(s.state)}">${esc(s.state === 'error' ? 'could not run' : s.state)}</td><td>${esc(s.detail)}</td></tr>`).join('')}</table>`
        + `<table class="mini"><tr><th>Finding</th><th>Harm</th><th>Status</th><th>Where</th></tr>${x.findings.map(f => `<tr><td>${esc(f.title)}</td><td>${esc(NAME[f.sev] || f.sev)}</td><td>${esc(f.state)}</td><td>${esc(f.where)}${f.lines.length ? ', line ' + f.lines.slice(0, 5).join(', ') : ''}</td></tr>`).join('') || '<tr><td colspan="4">No findings</td></tr>'}</table>`
        + `<p class="note">Target: ${esc(x.target)}. Scanner: ${esc(x.config.scanner)}${x.config.checks ? ', ' + x.config.checks + ' checks' : ''}. ${x.fingerprint ? 'Code fingerprint ' + esc(x.fingerprint.slice(0, 16)) + '…' : ''}${x.report && x.report.sha ? ' PDF ' + esc(x.report.file) + ', SHA-256 ' + esc(x.report.sha.slice(0, 16)) + '…' : ''}</p>`;
    } else if (b.dataset.hdel !== undefined) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Delete for good?'; return; }
      const r = await fetch('/api/scans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ remove: id }) }).catch(() => null); if (r && r.ok) drawHistory(); else b.textContent = 'Couldn’t delete';
    }
  });

  /* ---------- Live website check ---------- */
  let siteRun = null;
  const siteSay = (t, bad) => { const x = $('site-say'); x.textContent = t || ''; x.classList.toggle('error', !!bad); };
  $('site-form') && ($('site-form').onsubmit = async e => {
    e.preventDefault(); siteSay(''); $('site-result').innerHTML = '';
    const host = $('site-host').value.trim(); if (!host) return siteSay('Type the website address, for example example.com.', true);
    const r = await fetch('/api/site?host=' + encodeURIComponent(host), { cache: 'no-store' }).catch(() => null), j = r && await r.json().catch(() => null);
    if (!r || !r.ok || !j) return siteSay(j && j.error === 'bad_host' ? 'That isn’t a public website address. Use a name like example.com, not an IP address or a local name.' : 'That address couldn’t be prepared. Try again.', true);
    siteRun = { host: j.host };
    $('site-proof').hidden = false;
    $('site-proof').innerHTML = `<h2 class="sub">1. Ask the owner of ${esc(j.host)} to publish this</h2><p class="lead">Live checks only run on a site whose owner has agreed. Either way below works.</p>
      <div class="code mono" id="site-value" tabindex="0">${esc(j.value)}</div><div class="acts"><button class="btn line small" type="button" data-copy="${esc(j.value)}">Copy the value</button></div>
      <p><b>As a file:</b> put the value on its own line at <span class="mono">${esc(j.file)}</span></p><p><b>Or as DNS:</b> add a TXT record named <span class="mono">${esc(j.dns)}</span> with the value.</p>
      <h2 class="sub">2. Run the checks</h2><div class="acts"><button class="btn gold" type="button" id="site-go">Check the proof and run</button></div>`;
  });
  $('site-proof') && $('site-proof').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.copy) return copyText(b.dataset.copy, b);
    if (b.id !== 'site-go' || !siteRun) return;
    const t0 = Date.now(); b.disabled = true; const tick = setInterval(() => siteSay('Checking the proof, then running read-only checks… ' + Math.round((Date.now() - t0) / 1000) + ' s'), 500);
    let r, j; try { r = await fetch('/api/site', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ host: siteRun.host }) }); j = await r.json().catch(() => null); } catch (x) { j = null; }
    clearInterval(tick); b.disabled = false;
    if (!r || !j) return siteSay('No answer from the server. Check your connection and try again.', true);
    if (j.error === 'no_proof') return siteSay('The proof wasn’t found yet. Check the file address or DNS record exactly, then try again. DNS can take a few minutes.', true);
    if (j.error) return siteSay(j.error === 'private_address' ? 'That name points to a private network address, so it can’t be checked.' : j.error === 'no_address' ? 'That name has no address on the internet.' : j.error === 'rate_limited' ? 'Too many checks in the last few minutes. Wait a little.' : 'The checks couldn’t run (' + j.error + ').', true);
    siteRun.result = j; siteSay('Finished in ' + Math.round((Date.now() - t0) / 1000) + ' s. Proof found by ' + (j.proof === 'dns' ? 'DNS record' : 'file') + '.');
    drawSite2();
  });
  function drawSite2() {
    const j = siteRun.result, n = { passed: 0, failed: 0, skipped: 0, error: 0 }; j.checks.forEach(c => { n[c.state]++; });
    $('site-result').innerHTML = `<h2 class="sub">Results for ${esc(j.host)}</h2><p class="lead">${n.passed} passed, ${n.failed} failed, ${n.skipped} skipped, ${n.error} could not run. Skipped and could-not-run checks are not passes.</p>
      <table class="mini"><tr><th>Check</th><th>Result</th><th>Harm</th><th>Evidence</th></tr>${j.checks.map(c => `<tr><td>${esc(c.name)}</td><td class="st-${esc(c.state)}">${esc(c.state === 'error' ? 'could not run' : c.state)}</td><td>${c.state === 'failed' ? esc(NAME[c.sev] || c.sev) : '–'}</td><td>${esc(c.evidence)}</td></tr>`).join('')}</table>
      <div class="acts"><button class="btn gold" type="button" id="site-pdf">Make the PDF</button></div><p class="note" id="site-pdf-say" role="status"></p>`;
  }
  $('site-result') && $('site-result').addEventListener('click', async e => {
    const b = e.target.closest('#site-pdf'); if (!b || !siteRun || !siteRun.result) return; const say = t => { $('site-pdf-say').textContent = t; };
    b.disabled = true; try {
      const j = siteRun.result, r = await R.buildWebsite({ site: j, score: E.score, details: { project: $('site-name').value.trim() || j.host } });
      await giveFile(r.filename, r.bytes); lastReport = { name: $('site-name').value.trim() || j.host, kind: 'Security audit', bytes: r.bytes, filename: r.filename, network: '', address: '' };
      const failed = j.checks.filter(c => c.state === 'failed'), counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }; failed.forEach(c => { counts[c.sev]++; });
      const id = await saveHistory({ kind: 'website', name: $('site-name').value.trim() || j.host, target: j.host, createdAt: j.startedAt, finishedAt: j.finishedAt, ms: j.finishedAt - j.startedAt, score: r.score, counts, config: { scanner: j.version, checks: j.checks.length, source: 'Live site, proof by ' + j.proof }, fingerprint: r.fingerprint,
        findings: failed.map(c => ({ id: c.id, title: c.name, sev: c.sev, state: 'Open', where: 'https://' + j.host, by: 'Scanner', evidence: c.evidence })), stages: j.checks.map(c => ({ name: c.name, state: c.state === 'error' ? 'error' : c.state, detail: c.evidence })), report: { file: r.filename, pages: r.pages, sha: await hexOf(r.bytes) } });
      say(`${r.pages}-page report ready: ${r.filename}.` + (id ? ' Saved in the team history as ' + id + '.' : historyOff ? ' The team history isn’t switched on, so it wasn’t saved there.' : ''));
    } catch (x) { console.error(x); say(x.message || 'The PDF couldn’t be made.'); }
    b.disabled = false;
  });

  addEventListener('hashchange', move); move();
  if (!inClaude && /^https?:$/.test(location.protocol)) fetch('/api/gate?file=status').then(r => (r.ok ? r.json() : null)).then(j => { if (j && j.live) { features = { live: true, ai: !!j.ai, publish: !!j.publish, model: j.model || '' }; $('leave').hidden = false; if (cur) draw(); if (location.hash === '#website') drawSite(); } }).catch(() => {});
})();
