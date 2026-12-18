/* Apptochain audit tool: the team's screens for scanning, token checks, PDF reports and publishing. */
(function () {
  'use strict';
  const E = window.ApptoEngine, L = window.ApptoLibrary, A = window.ApptoAppScan, AL = window.ApptoAppLibrary, EXAMPLES = window.ApptoReports, R = window.ApptoReport;
  const $ = id => document.getElementById(id);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const ALL = [...L, ...AL], LIB = {}; ALL.forEach(x => { LIB[x.id] = x; });
  const COUNTS = { contract: L.length, app: AL.length };
  const SEV = ['critical', 'high', 'medium', 'low', 'info'], NAME = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Note' };
  const CHAINS = { 56: 'BNB Chain', 1: 'Ethereum', 8453: 'Base' };
  const INDEPENDENCE = ['Not stated', 'The reviewer has no connection to the project', 'The reviewer is connected to the project', 'Not independent. Apptochain and the project share an owner'];
  const sev = s => `<span class="sev ${s}">${NAME[s]}</span>`;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const day = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const inClaude = typeof window.claude !== 'undefined'; // the copy on claude.ai has no server behind it
  let features = { live: false, ai: false, publish: false }, lastReport = null;

  /* ---------- Saved data ---------- */
  const KEY = 'apptochain.team.1', S = { scans: [], draft: {} };
  // Saved data and backups can be edited by hand, so rebuild every record from checked parts
  const whole = n => (Number.isFinite(+n) && +n >= 0 ? Math.floor(+n) : 0), words = (t, n) => (typeof t === 'string' ? t.slice(0, n) : '');
  const cleanDetails = d => { d = d && typeof d === 'object' ? d : {}; const out = {}; ['project', 'client', 'reviewer', 'about', 'version', 'symbol', 'network'].forEach(k => { const v = words(d[k], k === 'about' ? 1200 : 80).trim(); if (v) out[k] = v; }); out.independence = INDEPENDENCE.includes(d.independence) ? d.independence : INDEPENDENCE[0]; out.findings = (Array.isArray(d.findings) ? d.findings : []).filter(f => f && typeof f === 'object' && f.title).slice(0, 100).map(f => ({ sev: SEV.includes(f.sev) ? f.sev : 'medium', title: words(f.title, 160), where: words(f.where, 160), why: words(f.why, 1500), fix: words(f.fix, 1500), state: ['Open', 'Fixed', 'Accepted'].includes(f.state) ? f.state : 'Open' })); out.tests = (Array.isArray(d.tests) ? d.tests : []).filter(t => t && typeof t === 'object' && t.name).slice(0, 200).map(t => ({ name: words(t.name, 200), result: ['Passed', 'Failed', 'Not run'].includes(t.result) ? t.result : 'Not run', note: words(t.note, 300) })); return out; };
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
    const why = j && j.error, err = new Error(r.status === 401 ? 'You’ve been signed out. Reload the page and sign in again.' : r.status === 429 ? 'Too many lookups just now. Wait a few minutes and try again.' : {
      not_verified: 'The owner hasn’t published this contract’s source code where we can read it. Treat that as a warning sign.', too_large: 'That’s too large to scan here.', lookup_failed: 'The service didn’t answer. Try again in a minute.',
      bad_repo: 'That isn’t a GitHub project. Use a link such as github.com/owner/project.', no_repo: 'No public project was found there. It may be private, or the name may be wrong.', no_code: 'That project has no code we can read.'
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
    <div data-pane="repo" hidden><div class="where"><div><label for="scan-repo">Public GitHub project</label><input id="scan-repo" placeholder="github.com/owner/project" autocapitalize="off" spellcheck="false"></div><p class="hint">Contracts, pages and server code are scanned. Tests and downloaded libraries are left out.</p></div></div>
    <div data-pane="address" hidden><div class="where"><div><label for="scan-chain">Network</label><select id="scan-chain">${[56, 1, 8453].map(k => `<option value="${k}">${CHAINS[k]}</option>`).join('')}</select></div><div><label for="scan-address">Contract address</label><input id="scan-address" placeholder="0x…" autocomplete="off" autocapitalize="off" spellcheck="false"></div></div></div>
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
    cur = { files, result, states: {}, name: meta.name || (main ? main.name : 'Project'), where: meta.where || '', place: meta.place || null, source: meta.source || null, repo: meta.repo || null, info: meta.info || '', tab: 'problems', sev: '', fp: '', ai: null, savedId: '', details, token: meta.token || null, live: meta.live || null, deps: null };
    if (files.length === 1 && !cur.where) { code.value = files[0].text; keep('code', files[0].text); show('paste'); }
    if (location.hash !== '#scan') location.hash = 'scan';
    draw(); follow(cur); setTimeout(() => $('result').scrollIntoView(), 60);
  }
  // Things that arrive a little later: fingerprint, live facts, live tests and known package problems
  async function follow(c) {
    const still = () => cur === c;
    R.fingerprint(c.files).then(fp => { c.fp = fp; if (still()) { const x = $('result').querySelector('[data-fp]'); if (x) x.textContent = fp.slice(0, 16); } }).catch(() => {});
    if (c.place && !c.token && !inClaude) { c.waiting = true; if (still()) draw(); const q = at(c.place.chain, c.place.address), [t, l] = await Promise.all([ask('token', q).catch(() => null), ask('live', q).catch(() => null)]); c.token = t && t.isContract ? t : null; c.live = l && l.isContract ? l : null; c.waiting = false; if (c.token && c.token.name && c.name === (c.source && c.source.name)) c.name = c.token.name; if (still()) draw(); }
    const list = c.result.app.facts.packages.filter(p => p.exact && /^\d[\w.+-]*$/.test(p.version)).slice(0, 1000);
    if (list.length && !inClaude) { const d = await ask('deps', '', { packages: list.map(p => ({ name: p.name, version: p.version })) }).catch(() => null); if (d) { c.deps = d; if (d.hits.length) addPackages(c, d); if (still()) draw(); } }
  }
  function addPackages(c, d) {
    const level = h => h.ids.map(i => (d.detail[i] || {}).level).reduce((w, l) => { const s = { critical: 'high', high: 'high', moderate: 'medium', medium: 'medium', low: 'low' }[l] || 'medium'; return E.RANK[s] < E.RANK[w] ? s : w; }, 'low'), worst = d.hits.map(level).reduce((a, b) => (E.RANK[a] < E.RANK[b] ? a : b)), file = (c.files.find(f => /package-lock\.json$/i.test(f.name)) || c.files.find(f => /package\.json$/i.test(f.name)) || { name: 'package.json' }).name;
    c.result.findings = c.result.findings.filter(f => f.id !== 'app-known-bug').concat({ id: 'app-known-bug', sev: worst, title: LIB['app-known-bug'].title, file, line: 1, lines: [1], contract: '', fn: '', note: plural(d.hits.length, 'package') + ' affected: ' + d.hits.slice(0, 8).map(h => h.name + ' ' + h.version).join(', ') + (d.hits.length > 8 ? ' and more' : '') + '.', key: 'app-known-bug|' + file, app: true }).sort((a, b) => E.RANK[a.sev] - E.RANK[b.sev]);
  }

  /* ---------- Results ---------- */
  const mark = c => c.result.findings.map(f => ({ ...f, state: c.states[f.key] || '' }));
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
    return `<details class="item${off ? ' done' : ''}" data-key="${esc(f.key)}"${opened ? ' open' : ''}><summary>${sev(f.sev)}<div><strong>${esc(x.title)}</strong><span class="at">${esc(placeOf(f))}${f.state === 'fixed' ? '. Marked fixed' : f.state === 'dismissed' ? '. Marked not a problem' : ''}</span></div></summary><div class="more">${f.note ? `<p><strong>${esc(f.note)}</strong></p>` : ''}${excerpt(files, f)}<h4>What can go wrong</h4><p>${esc(x.why)}</p><h4>How to fix it</h4><p>${esc(x.fix)}</p>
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
  function aiHTML(a) {
    if (a.busy) return '<p class="lead">Reading the code. This can take up to a minute.</p>'; if (a.error) return `<p class="lead">${esc(a.error)}</p>`;
    return `<p class="lead">${esc(a.summary)}</p><p class="note">Written by AI. It can be wrong. Check each point, then add the real ones to your review.</p>${a.findings.map((f, i) => `<details class="item"><summary>${sev(f.severity)}<div><strong>${esc(f.title)}</strong><span class="at">${esc(f.place)}</span></div></summary><div class="more"><h4>What can go wrong</h4><p>${esc(f.why)}</p><h4>How to fix it</h4><p>${esc(f.fix)}</p><div class="acts"><button class="btn line small" type="button" data-adopt="${i}">I’ve checked it. Add to my review</button></div></div></details>`).join('') || '<div class="empty"><h3>Nothing to add</h3><p>The AI review found no further problems. That doesn’t mean there are none.</p></div>'}`;
  }
  function reviewHTML(c) {
    const d = c.details, field = (k, label, ph, max) => `<div><label for="d-${k}">${label}</label><input id="d-${k}" data-d="${k}" maxlength="${max || 80}" value="${esc(d[k] || '')}" placeholder="${ph || ''}"></div>`;
    return `<p class="lead">This goes into the PDF. Leave the reviewer empty and the report says it was made by software only.</p><form class="sheet" id="details">
      ${field('project', 'Project name', esc(c.name))}${field('client', 'Prepared for', 'Client’s name')}${field('reviewer', 'Reviewed by', 'Your name or team', 60)}<div><label for="d-independence">Independence</label><select id="d-independence" data-d="independence">${INDEPENDENCE.map(x => `<option${x === d.independence ? ' selected' : ''}>${x}</option>`).join('')}</select></div>${field('version', 'Report version', '1.0', 10)}${field('symbol', 'Token symbol', 'If it’s a token', 12)}
      <div class="full"><label for="d-about">About the project</label><textarea id="d-about" data-d="about" rows="3" maxlength="1200" placeholder="What it does, in two or three sentences">${esc(d.about || '')}</textarea></div></form>
      <h3 class="sub">Problems you found by reading</h3>${d.findings.map((f, i) => `<div class="power"><strong>${esc(f.title)}</strong>${sev(f.sev)}<p>${esc([f.where, f.state].filter(Boolean).join('. '))}<br>${f.state === 'Open' ? `<button class="link" type="button" data-mfix="${i}">Mark fixed</button>` : `<button class="link" type="button" data-mopen="${i}">Reopen</button>`}<button class="link" type="button" data-mdrop="${i}">Remove</button></p></div>`).join('') || '<p class="note">None yet.</p>'}
      <details class="add"><summary>Add a problem</summary><form class="sheet" id="add-finding"><div class="full"><label for="m-title">What’s the problem?</label><input id="m-title" maxlength="160"></div><div><label for="m-sev">Harm</label><select id="m-sev">${SEV.map(s => `<option value="${s}"${s === 'medium' ? ' selected' : ''}>${NAME[s]}</option>`).join('')}</select></div><div><label for="m-where">Where is it?</label><input id="m-where" maxlength="160" placeholder="Contract and function, or file and line"></div><div class="full"><label for="m-why">What can go wrong?</label><textarea id="m-why" rows="3" maxlength="1500"></textarea></div><div class="full"><label for="m-fix">How should it be fixed?</label><textarea id="m-fix" rows="2" maxlength="1500"></textarea></div><div class="full"><button class="btn" data-madd>Add problem</button></div></form></details>
      <h3 class="sub">Tests you ran</h3>${d.tests.map((t, i) => `<div class="power"><strong>${esc(t.name)}</strong><span class="sev ${t.result === 'Passed' ? 'ok' : t.result === 'Failed' ? 'critical' : 'info'}">${esc(t.result)}</span><p>${esc(t.note)} <button class="link" type="button" data-tdrop="${i}">Remove</button></p></div>`).join('') || '<p class="note">None yet. Record only tests you really ran.</p>'}
      <details class="add"><summary>Add a test</summary><form class="sheet" id="add-test"><div class="full"><label for="t-name">What did you test?</label><input id="t-name" maxlength="200"></div><div><label for="t-result">Result</label><select id="t-result"><option>Passed</option><option>Failed</option><option>Not run</option></select></div><div><label for="t-note">Note</label><input id="t-note" maxlength="300" placeholder="Optional"></div><div class="full"><button class="btn" data-tadd>Add test</button></div></form></details>`;
  }

  const isToken = c => { const m = R.mainOf(c.result.contracts); return !!(m && m.traits.token) || !!(c.token && c.token.supply); };
  function draw() {
    const out = $('result'); if (!cur) { out.innerHTML = ''; return; }
    const c = cur, r = c.result, n = countOf(c), score = scoreOf(c), list = mark(c), powers = r.contracts.reduce((x, k) => x + k.powers.length, 0), [a, b] = verdict(n), sol = r.contracts.length > 0;
    const tabs = [['problems', 'Problems (' + r.findings.length + ')'], ['review', 'Your review']]; if (c.live) tabs.push(['tests', 'Live tests']); if (sol) tabs.push(['powers', 'Powers (' + powers + ')'], ['functions', 'Functions']); tabs.push(['code', 'Code']); if (c.ai) tabs.push(['ai', 'AI review']);
    if (!tabs.some(t => t[0] === c.tab)) c.tab = 'problems';
    const shown = list.filter(f => !c.sev || f.sev === c.sev), got = s => r.findings.filter(f => f.sev === s).length, missing = r.imports.length && c.files.filter(isSol).length === 1;
    const panes = {
      problems: () => (r.findings.length ? `<div class="chips" role="group" aria-label="Severity"><button type="button" data-sev="" aria-pressed="${!c.sev}">All</button>${SEV.filter(got).map(s => `<button type="button" data-sev="${s}" aria-pressed="${c.sev === s}">${NAME[s]} (${got(s)})</button>`).join('')}</div>` + shown.map((f, i) => card(f, c.files, c.openKey ? c.openKey === f.key : i === 0 && !c.sev)).join('') : '<div class="empty"><h3>None of the known problems were found</h3><p>That’s a good sign, but not proof. Read the rules yourself before you sign the report.</p></div>'),
      review: () => reviewHTML(c), tests: () => testsHTML(c.live), powers: () => powersHTML(r.contracts), functions: () => functionsHTML(r.contracts), code: () => codeHTML(c), ai: () => aiHTML(c.ai)
    };
    out.innerHTML = `${c.info ? `<p class="note">${esc(c.info)}</p>` : ''}<div class="score">${dial(score)}<div><h2>${a}</h2><p class="lead">${b}</p></div>${bars(n)}</div>
      <dl class="meta"><div><dt>Project</dt><dd>${esc(c.details.project || c.name)}</dd></div>${c.where ? `<div><dt>From</dt><dd>${esc(c.where)}</dd></div>` : ''}<div><dt>Files</dt><dd>${c.files.length}</dd></div><div><dt>Lines of code</dt><dd>${(r.lines + r.app.lines).toLocaleString('en-US')}</dd></div>${r.compiler ? `<div><dt>Compiler</dt><dd>${esc(r.compiler)}</dd></div>` : ''}<div><dt>Fingerprint</dt><dd class="mono" data-fp>${c.fp ? c.fp.slice(0, 16) : 'Working…'}</dd></div></dl>
      ${missing ? `<p class="note">This file imports ${plural(r.imports.length, 'other file')} we can’t see. Add them too for a fuller result.</p>` : ''}${c.waiting ? '<p class="note">Reading live facts and running the safe tests…</p>' : ''}
      <div class="acts">${isToken(c) ? '<button class="btn gold" type="button" data-pdf="token">Token audit (PDF)</button>' : ''}<button class="btn ${isToken(c) ? 'line' : 'gold'}" type="button" data-pdf="full">Full audit (PDF)</button><button class="btn line" type="button" data-do="save">${c.savedId ? 'Update saved scan' : 'Save'}</button>${features.ai ? `<button class="btn line" type="button" data-do="ai"${c.ai && c.ai.busy ? ' disabled' : ''}>AI second look</button>` : ''}</div>
      <p class="note" id="result-say" role="status">${c.details.reviewer ? 'The PDF will say it was reviewed by ' + esc(c.details.reviewer) + '.' : 'The PDF will say “Automated report” until you add a reviewer under Your review.'}</p>
      <div class="tablist" role="tablist" aria-label="Results">${tabs.map(t => `<button type="button" role="tab" data-tab="${t[0]}" aria-selected="${c.tab === t[0]}">${t[1]}</button>`).join('')}</div><div role="tabpanel">${panes[c.tab]()}</div>`;
  }

  /* ---------- PDF reports ---------- */
  async function makePDF(c, kind) {
    const s = c.source, r = await R.build({
      kind, name: c.details.project || c.name, files: c.files, result: { ...c.result, findings: mark(c) }, app: c.result.app, deps: c.deps, library: LIB, counts: COUNTS, score: E.score,
      token: c.token, live: c.live, proof: s && s.proof && s.proof.runtime ? s.proof : null, compiler: s ? s.compiler : '', from: s ? s.from : '', proxy: s && s.usedImplementation ? s.proxy : '', repo: c.repo,
      details: { ...c.details, reviewDate: Date.now(), network: c.details.network || (c.place ? CHAINS[c.place.chain] : '') }
    });
    lastReport = { name: c.details.project || (c.token && c.token.name) || c.name, kind: kind === 'token' ? 'Token audit' : 'Security audit', bytes: r.bytes, filename: r.filename, counts: r.open, reviewer: c.details.reviewer || '', network: c.place ? CHAINS[c.place.chain] : '', address: c.place ? c.place.address : '' };
    return r;
  }
  async function pdf(c, kind, btn, out) {
    const was = btn.textContent; btn.disabled = true; btn.textContent = 'Making the PDF…'; await new Promise(r => setTimeout(r, 30));
    try { const r = await makePDF(c, kind); await giveFile(r.filename, r.bytes); out(`${r.pages}-page report ready: ${r.filename}`); } catch (e) { console.error(e); out(e.message || 'The PDF couldn’t be made.'); }
    btn.disabled = false; btn.textContent = was;
  }

  $('result').addEventListener('click', e => {
    if (!cur) return; const b = e.target.closest('button,a'); if (!b) return; const c = cur, d = c.details, note = t => { const x = $('result-say'); if (x) x.textContent = t; }, redo = () => { const y = scrollY; draw(); scrollTo(0, y); if (c.savedId) store(); };
    if (b.dataset.tab) { c.tab = b.dataset.tab; draw(); $('result').querySelector(`[data-tab="${c.tab}"]`).focus({ preventScroll: true }); }
    else if (b.dataset.pdf) pdf(c, b.dataset.pdf, b, note);
    else if (b.dataset.sev !== undefined) { c.sev = b.dataset.sev; c.openKey = ''; draw(); }
    else if (b.dataset.state !== undefined) { const k = b.closest('.item').dataset.key; if (b.dataset.state) c.states[k] = b.dataset.state; else delete c.states[k]; c.openKey = k; redo(); }
    else if (b.dataset.do === 'save') { const ok = store(); draw(); $('result-say').innerHTML = ok ? 'Saved. Find it under <a href="#saved">Saved</a>.' : 'This browser isn’t letting us save. Download the PDF instead.'; }
    else if (b.dataset.do === 'ai') review();
    else if (b.dataset.mfix || b.dataset.mopen) { const i = +(b.dataset.mfix || b.dataset.mopen); d.findings[i].state = b.dataset.mfix ? 'Fixed' : 'Open'; redo(); }
    else if (b.dataset.mdrop) { d.findings.splice(+b.dataset.mdrop, 1); redo(); }
    else if (b.dataset.tdrop) { d.tests.splice(+b.dataset.tdrop, 1); redo(); }
    else if (b.dataset.adopt) { const f = c.ai.findings[+b.dataset.adopt]; d.findings.push({ sev: f.severity, title: f.title, where: f.place, why: f.why, fix: f.fix, state: 'Open' }); b.disabled = true; b.textContent = 'Added'; if (c.savedId) store(); }
  });
  // Adding a problem or a test, with the button or the Enter key
  $('result').addEventListener('submit', e => {
    e.preventDefault(); if (!cur) return; const d = cur.details, v = k => $(k).value.trim();
    if (e.target.id === 'add-finding') { if (!v('m-title')) { $('m-title').focus(); return; } d.findings.push({ sev: v('m-sev'), title: v('m-title'), where: v('m-where'), why: v('m-why'), fix: v('m-fix'), state: 'Open' }); }
    else if (e.target.id === 'add-test') { if (!v('t-name')) { $('t-name').focus(); return; } d.tests.push({ name: v('t-name'), result: v('t-result'), note: v('t-note') }); }
    else return;
    const y = scrollY; draw(); scrollTo(0, y); if (cur.savedId) store();
  });
  $('result').addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.d; if (k && cur) { cur.details[k] = e.target.value; if (cur.savedId) { clearTimeout(draftTimer); draftTimer = setTimeout(store, 500); } if (k === 'reviewer') $('result-say').textContent = e.target.value.trim() ? 'The PDF will say it was reviewed by ' + e.target.value.trim() + '.' : 'The PDF will say “Automated report” until you add a reviewer under Your review.'; } });
  $('result').addEventListener('change', e => { if (e.target.id === 'file-pick') { cur.file = +e.target.value; draw(); } });

  async function review() {
    const c = cur, text = c.files.filter(isSol).map(f => '// File: ' + f.name + '\n' + f.text).join('\n\n'); c.tab = 'ai';
    if (!text || text.length > 60000) { c.ai = { error: text ? 'This code is too long for the AI review. Try the main contract on its own.' : 'The AI review reads contracts only.' }; draw(); return; }
    c.ai = { busy: true }; draw();
    try { const r = await fetch('/api/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: text, known: c.result.findings.map(f => f.title + ' (' + f.fn + ')') }) }), j = await r.json().catch(() => null); c.ai = r.ok && j && Array.isArray(j.findings) ? j : { error: r.status === 401 ? 'You’ve been signed out. Reload the page and sign in again.' : r.status === 429 ? 'The AI review has reached its limit for now. Try again later.' : 'The AI review couldn’t finish. Try again in a minute.' }; } catch (e) { c.ai = { error: 'We couldn’t connect. Check your internet and try again.' }; }
    if (cur === c) draw();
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
    try { const [t, l] = await Promise.all([ask('token', at(chain, address)), ask('live', at(chain, address)).catch(() => null)]); drawToken(t, l && l.isContract ? l : null, chain); } catch (x) { out.innerHTML = `<p class="error">${esc(x.message)}</p>`; }
    b.disabled = false;
  };
  function drawToken(t, live, chain) {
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
      <div class="acts"><button class="btn gold" type="button" data-t="pdf">Token audit (PDF)</button><button class="btn line" type="button" data-t="scan">Open in the scanner</button><a class="btn line" href="${esc(t.explorer)}/token/${esc(t.address)}" target="_blank" rel="noopener">Open in explorer</a>${m && m.url ? `<a class="btn line" href="${esc(m.url)}" target="_blank" rel="noopener">See the market</a>` : ''}</div><p class="note" id="token-say" role="status">To add your own findings and name, open it in the scanner first.</p>
      <h3 class="sub">Live facts</h3>${rows.map(r => `<div class="power"><strong>${esc(r[1])}</strong><span class="sev ${r[0]}">${tag[r[0]]}</span><p><b>${esc(r[2])}</b>${r[3] ? '<br>' + esc(r[3]) : ''}</p></div>`).join('')}<h3 class="sub">Safe tests</h3>${live ? testsHTML(live) : '<p class="note">The tests couldn’t run just now. Try again in a minute.</p>'}
      <p class="note">This doesn’t test whether holders can sell on an exchange, show who holds the most tokens, or prove that the token is honest.${m ? ' Market data comes from DexScreener.' : ''}</p>`;
    const note = x => { $('token-say').textContent = x; }, empty = { findings: [], contracts: [], imports: [], lines: 0, compiler: '' };
    out.querySelectorAll('[data-t]').forEach(b => { b.onclick = async () => {
      b.disabled = true; note('Finding the published source code…'); let s = null; try { s = await ask('source', at(chain, t.address)); } catch (x) { if (x.why !== 'not_verified') { note(x.message); b.disabled = false; return; } }
      b.disabled = false;
      if (b.dataset.t === 'scan') { if (!s) { note('The source code isn’t published, so there’s nothing to open in the scanner. You can still make the PDF from the live facts.'); return; } open(s.files, { name: t.name || s.name, where: t.chain + ' ' + t.address, place: { chain, address: t.address }, source: s, token: t, live, info: s.usedImplementation ? 'This address is a proxy. The scan covers the code it currently points to, at ' + s.proxy + '.' : '' }, note); return; }
      const files = s ? s.files : [], c = { files, result: s ? examine(files) : { ...empty, app: A.scan([], AL) }, states: {}, name: t.name || (s && s.name) || 'Token', place: { chain, address: t.address }, source: s, token: t, live, deps: null, repo: null, details: cleanDetails({ symbol: t.symbol, network: t.chain }) };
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
  $('p-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 3.1e6) { pick(null); $('p-picked').textContent = 'That PDF is over 3 MB. Upload it to the audits folder on GitHub instead.'; return; } const bytes = new Uint8Array(await f.arrayBuffer()); if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') { pick(null); $('p-picked').textContent = 'That file isn’t a PDF.'; return; } pick({ filename: f.name, bytes, counts: null }); };
  $('p-last').onclick = () => { if (!lastReport) return; pick(lastReport); $('p-name').value = lastReport.name; $('p-kind').value = lastReport.kind; $('p-network').value = lastReport.network; $('p-address').value = lastReport.address; };
  function drawSite() {
    $('p-last').hidden = !lastReport; if (!$('p-date').value) $('p-date').value = today(); $('publish-form').hidden = !features.publish;
    $('site-how').textContent = features.publish ? 'Publishing saves the PDF to your GitHub project. Vercel then updates the site, which usually takes about a minute.' : inClaude ? 'Publishing works in the team area of your live website. Until then, upload finished PDFs to the audits folder of your GitHub project and they appear by themselves.' : 'To publish from here, add GITHUB_TOKEN and GITHUB_REPO in Vercel, as the README explains. Until then, upload finished PDFs to the audits folder of your GitHub project and they appear by themselves.';
    const list = $('site-list'); if (inClaude) { list.innerHTML = '<p class="note">The list shows on your live website.</p>'; return; }
    list.innerHTML = '<p class="note">Loading…</p>';
    fetch('/api/audits').then(r => r.json()).then(j => { list.innerHTML = j.audits.length ? j.audits.map(x => `<div class="power" data-file="${esc(x.file)}"><strong>${esc(x.name)}</strong><span class="sev ok">On the website</span><p>${esc([x.kind, x.date && day(x.date)].filter(Boolean).join(', '))}<br><a class="link" href="/audits/${encodeURIComponent(x.file)}" target="_blank" rel="noopener">Open the PDF</a>${features.publish ? '<button class="link" type="button" data-down>Take down</button>' : ''}</p></div>`).join('') : '<div class="empty"><h3>No audits published yet</h3><p>Your first one will appear here and on the website.</p></div>'; }).catch(() => { list.innerHTML = '<p class="note">The list couldn’t be loaded. Try again in a minute.</p>'; });
  }
  async function publish(body) { let r; try { r = await fetch('/api/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { throw new Error('We couldn’t connect. Check your internet and try again.'); } const j = await r.json().catch(() => null); if (r.ok) return j; throw new Error(r.status === 401 ? 'You’ve been signed out. Reload the page and sign in again.' : r.status === 413 ? 'That PDF is too large to publish from here.' : j && j.error === 'no_access' ? 'GitHub refused the key. Check that GITHUB_TOKEN can change contents in this project.' : 'It couldn’t be published. Try again in a minute.'); }
  $('publish-form').onsubmit = async e => {
    e.preventDefault(); const err = $('p-error'), b = $('p-go'), v = k => $('p-' + k).value.trim(), fail = (t, f) => { err.textContent = t; err.hidden = false; if (f) $(f).focus(); }; err.hidden = true;
    if (!chosen) return fail('Choose the audit’s PDF first.'); if (!v('name')) return fail('Add the project’s name.', 'p-name'); if (!v('date')) return fail('Add the date.', 'p-date'); if (v('address') && !/^0x[0-9a-fA-F]{40}$/.test(v('address'))) return fail('That isn’t a full contract address.', 'p-address'); if (!$('p-ok').checked) return fail('Confirm that a person reviewed it and the client agrees.', 'p-ok');
    b.disabled = true; b.textContent = 'Publishing…'; let bin = ''; for (let i = 0; i < chosen.bytes.length; i += 8192) bin += String.fromCharCode(...chosen.bytes.subarray(i, i + 8192));
    try { await publish({ name: v('name'), kind: v('kind'), date: v('date'), network: v('network'), address: v('address'), summary: v('summary'), reviewer: chosen.reviewer || '', counts: chosen.counts, pdf: btoa(bin) }); $('p-say').textContent = 'Published. It will show on the website in about a minute.'; pick(null); ['name', 'network', 'address', 'summary'].forEach(k => { $('p-' + k).value = ''; }); $('p-ok').checked = false; } catch (x) { fail(x.message); }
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
    $('lib-list').innerHTML = list.map(x => `<details class="item" id="check-${x.id}"${x.id === openId ? ' open' : ''}><summary>${sev(x.sev)}<div><strong>${esc(x.title)}</strong><span class="at">${x.app ? 'Website and server: ' : 'Contracts: '}${x.cat}${x.swc ? ', SWC-' + x.swc : x.cwe ? ', CWE-' + x.cwe : ''}</span></div></summary><div class="more"><h4>What can go wrong</h4><p>${esc(x.why)}</p><h4>How to fix it</h4><p>${esc(x.fix)}</p><div class="two">${plain(x.bad, 'Risky')}${plain(x.good, 'Safer')}</div></div></details>`).join('') || '<div class="empty"><h3>No match</h3><p>Try a shorter word, or choose all topics.</p></div>';
  }
  $('lib-search').oninput = () => drawLibrary(); $('lib-cat').onchange = () => drawLibrary(); $('lib-sev').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { libSev = b.dataset.s; drawLibrary(); } };

  /* ---------- Moving between screens ---------- */
  function move(ev) {
    const id = location.hash.slice(1); let el = null, view;
    if (/^check-/.test(id) && LIB[id.slice(6)]) { $('lib-search').value = ''; $('lib-cat').value = ''; libSev = ''; drawLibrary(id.slice(6)); view = $('library'); el = $(id); } else { view = (id && document.querySelector('.view#' + CSS.escape(id))) || $('scan'); }
    if (view.id === 'saved') drawWork(); if (view.id === 'website') drawSite(); if (view.id === 'library' && !el) drawLibrary();
    document.querySelectorAll('.view').forEach(v => { v.hidden = v !== view; });
    document.querySelectorAll('.top nav a,.tabs a').forEach(a => { if (a.hash === '#' + view.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (el) el.scrollIntoView(); else if (ev) { scrollTo(0, 0); const h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
  }
  addEventListener('hashchange', move); move();
  if (!inClaude && /^https?:$/.test(location.protocol)) fetch('/api/team?file=status').then(r => (r.ok ? r.json() : null)).then(j => { if (j && j.live) { features = { live: true, ai: !!j.ai, publish: !!j.publish }; $('leave').hidden = false; if (cur) draw(); if (location.hash === '#website') drawSite(); } }).catch(() => {});
})();
