/* Apptochain screens: scanner, token check, workspace, reports, library and requests. */
(function () {
  'use strict';
  const E = window.ApptoEngine, L = window.ApptoLibrary, REPORTS = window.ApptoReports;
  const $ = id => document.getElementById(id);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const LIB = {}; L.forEach(x => { LIB[x.id] = x; });
  const SEV = ['critical', 'high', 'medium', 'low', 'info'], NAME = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Note' };
  const CHAINS = { 56: 'BNB Chain', 1: 'Ethereum', 8453: 'Base' };
  const sev = s => `<span class="sev ${s}">${NAME[s]}</span>`;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const day = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const inClaude = typeof window.claude !== 'undefined'; // the preview on claude.ai has no server behind it
  let features = { live: false, inbox: false, ai: false };

  const SERVICES = [
    ['Token contract audit', 'Supply, minting, fees, pausing, and who holds each power.', 'Ranked findings, plus a one-page table of every special power and who holds it.', 'Source code, your token plan, and a list of who holds each role.'],
    ['Protocol audit', 'Vaults, staking, marketplaces and other custom logic, read line by line.', 'Ranked findings with a repair for each, then a recheck of your fixes.', 'Your repository at one fixed version, its tests, and a short design note.'],
    ['Whole application audit', 'Contracts together with the web app, APIs and wallet requests around them.', 'One report that follows a possible attack across the app and the contract.', 'Code for the app and contracts, and a test site with test accounts.'],
    ['Second look at a report', 'We read an audit you already have and compare it with your current code.', 'A short note on what you can rely on and what you can’t.', 'The report and your current code.'],
    ['Whitepaper writing', 'A clear paper built from your design notes and conversations with your team.', 'An editable paper, and a list showing where each claim comes from.', 'Notes, diagrams and time with the people who designed it.'],
    ['Whitepaper critique', 'Comments on gaps, contradictions and claims the code doesn’t support.', 'A marked-up copy, and one page on what to fix first.', 'Your draft and, if it exists, the code it describes.'],
    ['Exchange file check', 'We check your listing materials for gaps before you send them.', 'A list of gaps, most urgent first. The exchange alone decides whether to list you.', 'Your draft application and the documents that go with it.'],
    ['Legal introduction', 'Questions about how your token is classified go to a qualified lawyer.', 'An introduction and a tidy file. The lawyer advises you directly. Apptochain doesn’t give legal opinions.', 'Your whitepaper, token plan and target countries.']
  ];
  const POWER = {
    balances: ['Rewrite wallet balances', () => 'Can wipe out or invent anyone’s holdings.', () => 'critical'],
    anything: ['Make the contract call anything', () => 'Can act as the contract, including with money it holds.', () => 'high'],
    mint: ['Create new tokens', c => (c ? 'Up to a limit set in the code.' : 'There’s no limit in the code.'), c => (c ? 'low' : 'medium')],
    fees: ['Change fees', c => (c ? 'Up to a limit set in the code.' : 'There’s no limit in the code, so fees could reach 100%.'), c => (c ? 'low' : 'high')],
    trading: ['Switch trading on or off', c => (c ? 'It can only be turned on.' : 'It can be turned off again, which would stop sales.'), c => (c ? 'info' : 'high')],
    blocklist: ['Block chosen wallets', () => 'A blocked holder may be unable to sell or move tokens.', () => 'medium'],
    upgrade: ['Replace the code', () => 'After an upgrade, every other rule can change.', () => 'medium'],
    destroy: ['Destroy the contract', () => 'Can remove the code and take the money it holds.', () => 'high'],
    pause: ['Pause the contract', () => 'Can stop normal use until it’s switched back on.', () => 'medium'],
    limits: ['Change trading limits', c => (c ? 'Within limits set in the code.' : 'Limits could be cut to almost nothing.'), c => (c ? 'info' : 'low')],
    withdraw: ['Take money the contract holds', () => 'Coins or tokens held by the contract can be moved out.', () => 'medium'],
    ownership: ['Hand over or give up ownership', () => 'All owner powers move with it.', () => 'info'],
    setting: ['Change settings', () => '', () => 'info']
  };

  /* ---------- Saved data ---------- */
  const KEY = 'apptochain.workspace.1';
  const S = { scans: [], requests: [], draft: {} };
  // Saved data and backups can be edited by hand, so rebuild every record from checked parts
  const whole = n => (Number.isFinite(+n) && +n >= 0 ? Math.floor(+n) : 0), words = (t, n) => (typeof t === 'string' ? t.slice(0, n) : '');
  function cleanScan(x) {
    if (!x || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || !Array.isArray(x.files)) return null;
    const files = x.files.filter(f => f && typeof f.name === 'string' && typeof f.text === 'string').slice(0, 400).map(f => ({ name: f.name.slice(0, 200), text: f.text }));
    const counts = {}, states = {}; SEV.forEach(k => { counts[k] = whole((x.counts || {})[k]); });
    Object.entries(x.states || {}).forEach(([k, v]) => { if (v === 'fixed' || v === 'dismissed') states[k.slice(0, 400)] = v; });
    return { id: x.id, at: whole(x.at), name: words(x.name, 80) || 'Scan', where: words(x.where, 120), files, states, score: Math.min(100, whole(x.score)), counts, lines: whole(x.lines), fp: /^[0-9a-f]{64}$/.test(x.fp) ? x.fp : '' };
  }
  const cleanRequest = r => (r && typeof r === 'object' ? { at: whole(r.at), project: words(r.project, 120), service: words(r.service, 80), sent: r.sent === true } : null);
  try { const x = JSON.parse(localStorage.getItem(KEY)); if (x) { if (Array.isArray(x.scans)) S.scans = x.scans.map(cleanScan).filter(Boolean); if (Array.isArray(x.requests)) S.requests = x.requests.map(cleanRequest).filter(Boolean); if (x.draft && typeof x.draft === 'object') S.draft = x.draft; } } catch (e) { /* nothing saved, or storage is off */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { return false; } };
  let draftTimer; const keep = (k, v) => { S.draft[k] = String(v).slice(0, 200000); clearTimeout(draftTimer); draftTimer = setTimeout(save, 400); };

  async function fingerprint(files) {
    const tidy = t => t.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
    const list = files.map(f => tidy(f.text)).filter(Boolean).sort();
    if (!list.length || !(window.crypto && crypto.subtle)) return '';
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(list.join('\n----\n')));
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function copyText(t, btn) {
    const was = btn.textContent;
    try { await navigator.clipboard.writeText(t); btn.textContent = 'Copied'; }
    catch (e) { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;left:-9999px'; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (x) { /* blocked */ } a.remove(); btn.textContent = ok ? 'Copied' : 'Copying is blocked here'; }
    setTimeout(() => { btn.textContent = was; }, 1800);
  }

  /* ---------- Code entry ---------- */
  function mountConsole(box, id) {
    const p = id + '-';
    box.innerHTML = `<div class="modes" role="tablist" aria-label="How to add code"><button type="button" role="tab" data-mode="paste" aria-selected="true">Paste code</button><button type="button" role="tab" data-mode="files" aria-selected="false">Upload</button><button type="button" role="tab" data-mode="address" aria-selected="false">Address</button></div>
      <div data-pane="paste"><label class="sr" for="${p}code">Solidity code</label><textarea id="${p}code" class="mono" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Paste your Solidity code here"></textarea></div>
      <div data-pane="files" hidden><div class="drop"><p class="files">Choose one or more .sol files, or drop them here</p><label class="btn line file">Choose files<input type="file" id="${p}files" accept=".sol,.txt" multiple></label></div></div>
      <div data-pane="address" hidden><div class="where"><div><label for="${p}chain">Network</label><select id="${p}chain">${[56, 1, 8453].map(k => `<option value="${k}">${CHAINS[k]}</option>`).join('')}</select></div><div><label for="${p}address">Contract address</label><input id="${p}address" placeholder="0x…" autocomplete="off" autocapitalize="off" spellcheck="false"></div></div></div>
      <div class="go"><button type="button" class="btn gold" data-scan>Scan now</button><span class="try">Or try <button type="button" class="link" data-demo="P-001">a vault</button><button type="button" class="link" data-demo="P-002">a token</button><button type="button" class="link" data-demo="P-003">a clean token</button></span></div>
      <p class="say" role="status" hidden></p>`;
    const code = $(p + 'code'), say = box.querySelector('.say'), go = box.querySelector('[data-scan]'), drop = box.querySelector('.drop');
    let mode = 'paste', picked = [];
    const tell = (t, good) => { say.textContent = t || ''; say.hidden = !t; say.classList.toggle('good', !!good); };
    const show = m => { mode = m; box.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === m)); box.querySelectorAll('[data-pane]').forEach(x => { x.hidden = x.dataset.pane !== m; }); tell(''); };
    const take = async list => { try { picked = await readFiles(list); box.querySelector('.files').textContent = picked.length === 1 ? picked[0].name : plural(picked.length, 'file') + ' ready'; tell(''); } catch (e) { tell(e.message); } };
    box.addEventListener('click', e => {
      const m = e.target.closest('[data-mode]'), d = e.target.closest('[data-demo]');
      if (m) show(m.dataset.mode);
      if (d) { const r = REPORTS.find(x => x.id === d.dataset.demo); show('paste'); code.value = r.files[0].text; openScan(r.files, { name: r.name }); }
      if (e.target.closest('[data-scan]')) start();
    });
    $(p + 'files').onchange = e => { take(e.target.files); e.target.value = ''; };
    ['dragover', 'dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.toggle('over', t === 'dragover'); if (t === 'drop') take(e.dataTransfer.files); }));
    if (id === 'scan') { code.value = S.draft.code || ''; code.oninput = () => keep('code', code.value); }
    async function start() {
      tell('');
      if (mode === 'paste') { if (!code.value.trim()) { tell('Paste some code first, or try an example.'); code.focus(); return; } openScan([{ name: 'Contract.sol', text: code.value }], {}, tell); return; }
      if (mode === 'files') { if (!picked.length) { tell('Choose at least one file first.'); return; } openScan(picked, { name: picked.length === 1 ? picked[0].name.replace(/\.(sol|txt)$/i, '') : '' }, tell); return; }
      const chain = $(p + 'chain').value, address = $(p + 'address').value.trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(address)) { tell('That isn’t a full contract address. It starts with 0x and has 42 characters.'); return; }
      go.disabled = true; tell('Looking for the published source code…', true);
      try { const r = await lookup(chain, address); tell(''); openScan(r.files, { name: r.name, where: CHAINS[chain] + ' ' + address, info: r.proxy && r.usedImplementation ? 'This address is a proxy. The scan covers the code it currently points to, at ' + r.proxy + '.' : '' }, tell); }
      catch (e) { tell(e.message); }
      go.disabled = false;
    }
    return { set: t => { code.value = t; show('paste'); if (id === 'scan') keep('code', t); } };
  }

  async function readFiles(list) {
    const all = [...list].filter(f => /\.(sol|txt)$/i.test(f.name));
    if (!all.length) throw new Error('Choose files that end in .sol.');
    if (all.length > 100 || all.reduce((n, f) => n + f.size, 0) > 3e6) throw new Error('That’s too much at once. Use up to 100 files and 3 MB.');
    return Promise.all(all.map(async f => ({ name: f.name, text: await f.text() })));
  }

  async function ask(path) {
    if (inClaude) throw new Error('This works on the live website. This preview can’t reach the blockchain.');
    let r; try { r = await fetch(path); } catch (e) { throw new Error('We couldn’t connect. Check your internet and try again.'); }
    const j = await r.json().catch(() => null);
    if (r.ok && j) return j;
    const why = j && j.error;
    throw new Error(r.status === 429 ? 'Too many lookups just now. Wait a few minutes and try again.' : why === 'not_verified' ? 'The owner hasn’t published this contract’s source code where we can read it, so there’s nothing to scan. Treat that as a warning sign.' : why === 'too_large' ? 'This contract’s source is too large to scan here.' : why === 'lookup_failed' ? 'The blockchain service didn’t answer. Try again in a minute.' : 'This lookup isn’t available right now. Try again later.');
  }
  const lookup = (chain, address) => ask('/api/source?chain=' + chain + '&address=' + address);

  /* ---------- Results ---------- */
  let cur = null;
  const consoles = {};

  function openScan(files, meta, tell) {
    const result = E.scan(files, L);
    if (result.empty) { (tell || (() => {}))('No contract found in that code. Paste the full Solidity source, including the word "contract".'); return; }
    const main = result.contracts.filter(c => c.kind === 'contract').pop() || result.contracts[0];
    cur = { files, result, states: {}, name: (meta && meta.name) || main.name, where: (meta && meta.where) || '', info: (meta && meta.info) || '', tab: 'problems', sev: '', fp: '', ai: null, savedId: '' };
    if (files.length === 1 && !cur.where) consoles.scan.set(files[0].text);
    if (location.hash !== '#scan') location.hash = 'scan';
    draw(); fingerprint(files).then(fp => { if (cur && cur.files === files) { cur.fp = fp; const x = $('result').querySelector('[data-fp]'); if (x) x.textContent = fp.slice(0, 16) || 'Not available'; } });
    setTimeout(() => $('result').scrollIntoView(), 60);
  }

  const live = c => c.result.findings.map(f => ({ ...f, state: c.states[f.key] || '' }));
  function tally(list) { const n = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }; list.filter(f => f.state !== 'fixed' && f.state !== 'dismissed').forEach(f => n[f.sev]++); return n; }
  const tone = s => (s < 40 ? 'critical' : s < 70 ? 'high' : s < 90 ? 'medium' : 'ok');
  function verdict(n) {
    if (n.critical) return ['Don’t launch this yet', 'Someone could take money or control with what’s here now.'];
    if (n.high) return ['Fix the high-risk problems first', 'Users could lose money if things go wrong.'];
    if (n.medium) return ['Some problems to fix', 'Nothing here is an open door, but harm is possible.'];
    if (n.low || n.info) return ['Only small points found', 'A scan finds known patterns. It can’t prove a contract is safe.'];
    return ['No known problems found', 'A scan finds known patterns. It can’t prove a contract is safe.'];
  }
  const dial = s => { const r = 52, c = 2 * Math.PI * r, arc = c * .75; return `<div class="dial ${tone(s)}" role="img" aria-label="Scan score ${s} out of 100"><svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(135 60 60)"><circle class="bgd" cx="60" cy="60" r="${r}" stroke-dasharray="${arc} ${c}"/>${s ? `<circle class="fgd" cx="60" cy="60" r="${r}" stroke-dasharray="${arc * s / 100} ${c}"/>` : ''}</g></svg><b>${s}<small>out of 100</small></b></div>`; };
  const bars = n => { const top = Math.max(1, ...SEV.map(s => n[s])); return `<div class="bars">${SEV.map(s => `<div class="bar ${s}"><span>${NAME[s]}</span><i style="--v:${100 * n[s] / top}%"></i><b>${n[s]}</b></div>`).join('')}</div>`; };
  const scoreHead = (score, n, small) => { const [a, b] = verdict(n); return `<div class="score">${dial(score)}<div><h2>${a}</h2><p class="lead">${b}</p></div>${small ? '' : bars(n)}</div>`; };

  function excerpt(files, f) {
    const file = files.find(x => x.name === f.file); if (!file) return '';
    const src = file.text.split('\n'), hot = new Set(f.lines), want = new Set();
    f.lines.slice(0, 4).forEach(l => { for (let i = l - 2; i <= l + 2; i++) if (i > 0 && i <= src.length) want.add(i); });
    let last = 0, out = '';
    [...want].sort((a, b) => a - b).forEach(i => { if (last && i > last + 1) out += '<div class="gap">…</div>'; out += `<div${hot.has(i) ? ' class="hot"' : ''}><i>${i}</i><span>${esc(src[i - 1].replace(/\t/g, '  ')) || ' '}</span></div>`; last = i; });
    return `<div class="code mono" tabindex="0" aria-label="Code around line ${f.line}">${out}</div>`;
  }
  const placeOf = f => [f.contract + (f.fn && f.fn !== f.contract ? (f.contract ? ', ' : '') + f.fn : ''), (f.lines.length > 1 ? 'lines ' : 'line ') + f.lines.slice(0, 5).join(', ') + (f.lines.length > 5 ? ' and more' : '')].filter(Boolean).join(', ') + (f.more ? ', and in ' + plural(f.more, 'other file') : '');
  function card(f, files, o) {
    const x = LIB[f.id], off = f.state === 'fixed' || f.state === 'dismissed';
    return `<details class="item${off ? ' done' : ''}" data-key="${esc(f.key)}"${o && o.open ? ' open' : ''}><summary>${sev(f.sev)}<div><strong>${esc(x.title)}</strong><span class="at">${esc(placeOf(f))}${f.state === 'fixed' ? '. Marked fixed' : f.state === 'dismissed' ? '. Marked not a problem' : ''}</span></div></summary><div class="more">
      ${f.note ? `<p><strong>${esc(f.note)}</strong></p>` : ''}${excerpt(files, f)}<h4>What can go wrong</h4><p>${esc(x.why)}</p><h4>How to fix it</h4><p>${esc(x.fix)}</p>
      ${o && o.still ? '' : `<div class="acts state">${off ? '<button class="btn line small" type="button" data-state="">Reopen</button>' : '<button class="btn line small" type="button" data-state="fixed">Mark fixed</button><button class="btn line small" type="button" data-state="dismissed">Not a problem</button>'}<a class="btn line small" href="#check-${f.id}">See the example</a></div>`}</div></details>`;
  }

  function powersHTML(contracts) {
    const list = contracts.filter(c => c.powers.length);
    if (!list.length) return '<div class="empty"><h3>No owner powers found</h3><p>We found no function in this code that only an owner or admin can use. Powers added by imported files you didn’t include won’t show here.</p></div>';
    const rank = p => E.RANK[POWER[p.k][2](p.cap)];
    return list.map(c => `${list.length > 1 ? `<h3 class="sub">${esc(c.name)}</h3>` : ''}${c.powers.slice().sort((a, b) => rank(a) - rank(b)).map(p => { const [t, d, s] = POWER[p.k]; return `<div class="power"><strong>${t}</strong>${sev(s(p.cap))}<p>${p.k === 'setting' ? 'Changes ' + esc(p.what) + '. ' : d(p.cap) + ' '}Function: <code>${esc(p.fn)}</code></p></div>`; }).join('')}`).join('');
  }
  function functionsHTML(contracts) {
    const list = contracts.filter(c => c.kind !== 'interface' && c.functions.length);
    if (!list.length) return '<div class="empty"><h3>No functions found</h3></div>';
    return list.slice(0, 60).map(c => `<h3 class="sub">${esc(c.name)}</h3><table class="fns"><thead><tr><th scope="col">Function</th><th scope="col">Who can call it</th><th scope="col">Changes stored data</th><th scope="col">Sends money</th></tr></thead><tbody>${c.functions.map(f => `<tr><th scope="row">${esc(f.name)}</th><td>${f.who === 'Anyone' && f.changes ? '<strong>Anyone</strong>' : esc(f.who)}</td><td>${f.changes ? 'Changes data' : ''}</td><td>${f.pays ? 'Sends money' : ''}</td></tr>`).join('')}</tbody></table>`).join('');
  }
  function codeHTML(c) {
    const f = c.files[c.file || 0] || c.files[0], hot = {}; live(c).forEach(x => { if (x.file === f.name) x.lines.forEach(l => { hot[l] = hot[l] || NAME[x.sev]; }); });
    const src = f.text.split('\n'), max = 4000;
    return `${c.files.length > 1 ? `<label class="sub" for="file-pick">File</label><select id="file-pick">${c.files.map((x, i) => `<option value="${i}"${i === (c.file || 0) ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}<div class="all"><div class="code mono" tabindex="0" aria-label="Full code">${src.slice(0, max).map((t, i) => `<div${hot[i + 1] ? ' class="hot"' : ''}><i>${i + 1}</i><span>${esc(t.replace(/\t/g, '  ')) || ' '}${hot[i + 1] ? `<em>   ${hot[i + 1]}</em>` : ''}</span></div>`).join('')}</div></div>${src.length > max ? `<p class="note">Showing the first ${max} lines.</p>` : ''}`;
  }
  function aiHTML(a) {
    if (a.busy) return '<p class="lead">Reading the code. This can take up to a minute.</p>';
    if (a.error) return `<p class="lead">${esc(a.error)}</p>`;
    return `<p class="lead">${esc(a.summary)}</p><p class="note">Written by AI. It can be wrong, so check each point against the code.</p>${a.findings.map(f => `<details class="item"><summary>${sev(f.severity)}<div><strong>${esc(f.title)}</strong><span class="at">${esc(f.place)}</span></div></summary><div class="more"><h4>What can go wrong</h4><p>${esc(f.why)}</p><h4>How to fix it</h4><p>${esc(f.fix)}</p></div></details>`).join('') || '<div class="empty"><h3>Nothing to add</h3><p>The AI review found no further problems. That doesn’t mean there are none.</p></div>'}`;
  }

  function draw() {
    const box = $('result'); if (!cur) { box.innerHTML = ''; return; }
    const c = cur, r = c.result, list = live(c), n = tally(list), score = E.score(list), powers = r.contracts.reduce((x, k) => x + k.powers.length, 0);
    const tabs = [['problems', 'Problems (' + r.findings.length + ')'], ['powers', 'Powers (' + powers + ')'], ['functions', 'Functions'], ['code', 'Code']]; if (c.ai) tabs.push(['ai', 'AI review']);
    const shown = list.filter(f => !c.sev || f.sev === c.sev);
    const missing = r.imports.length && c.files.length === 1;
    const panes = {
      problems: () => (r.findings.length ? `<div class="chips" role="group" aria-label="Severity"><button type="button" data-sev="" aria-pressed="${!c.sev}">All</button>${SEV.filter(s => r.counts[s]).map(s => `<button type="button" data-sev="${s}" aria-pressed="${c.sev === s}">${NAME[s]} (${r.counts[s]})</button>`).join('')}</div>` + shown.map((f, i) => card(f, c.files, { open: c.openKey ? c.openKey === f.key : i === 0 && !c.sev })).join('') : '<div class="empty"><h3>None of the 57 patterns were found</h3><p>That’s a good sign, but not proof. Ask a person to read the rules before real money depends on them.</p></div>'),
      powers: () => powersHTML(r.contracts), functions: () => functionsHTML(r.contracts), code: () => codeHTML(c), ai: () => aiHTML(c.ai)
    };
    box.innerHTML = `${c.info ? `<p class="note">${esc(c.info)}</p>` : ''}${scoreHead(score, n)}
      <dl class="meta"><div><dt>Contract</dt><dd>${esc(c.name)}</dd></div>${c.where ? `<div><dt>Found at</dt><dd>${esc(c.where)}</dd></div>` : ''}<div><dt>Lines of code</dt><dd>${r.lines}</dd></div><div><dt>Compiler</dt><dd>${esc(r.compiler) || 'Not stated'}</dd></div><div><dt>Fingerprint</dt><dd class="mono" data-fp>${c.fp ? c.fp.slice(0, 16) : 'Working…'}</dd></div></dl>
      ${missing ? `<p class="note">This file imports ${plural(r.imports.length, 'other file')} we can’t see. Upload them together for a fuller result.</p>` : ''}
      <div class="acts"><button class="btn gold" type="button" data-do="save">${c.savedId ? 'Update saved scan' : 'Save to workspace'}</button><button class="btn line" type="button" data-do="copy">Copy report</button>${inClaude ? '' : '<button class="btn line" type="button" data-do="download">Download report</button>'}${features.ai ? `<button class="btn line" type="button" data-do="ai"${c.ai && c.ai.busy ? ' disabled' : ''}>Ask AI for a second look</button>` : ''}<a class="btn line" href="#request" data-attach>Request an audit</a></div>${features.ai ? '<p class="note">The AI review sends this code to our server and to Anthropic, the company behind Claude.</p>' : ''}<p class="note" id="result-say" role="status"></p>
      <div class="tablist" role="tablist" aria-label="Results">${tabs.map(t => `<button type="button" role="tab" data-tab="${t[0]}" aria-selected="${c.tab === t[0]}">${t[1]}</button>`).join('')}</div><div role="tabpanel">${panes[c.tab]()}</div>`;
  }

  $('result').addEventListener('click', e => {
    if (!cur) return;
    const b = e.target.closest('button,a'); if (!b) return;
    const say = t => { const x = $('result-say'); if (x) x.textContent = t; };
    if (b.dataset.tab) { cur.tab = b.dataset.tab; draw(); $('result').querySelector(`[data-tab="${cur.tab}"]`).focus({ preventScroll: true }); }
    else if (b.dataset.sev !== undefined) { cur.sev = b.dataset.sev; cur.openKey = ''; draw(); }
    else if (b.dataset.state !== undefined) { const k = b.closest('.item').dataset.key, y = scrollY; if (b.dataset.state) cur.states[k] = b.dataset.state; else delete cur.states[k]; cur.openKey = k; draw(); scrollTo(0, y); if (cur.savedId) store(); }
    else if (b.dataset.do === 'save') { const ok = store(); draw(); const x = $('result-say'); x.innerHTML = ok ? 'Saved. Find it in your <a href="#workspace">workspace</a>.' : 'This browser isn’t letting us save, so copy the report instead.'; }
    else if (b.dataset.do === 'copy') copyText(reportText(cur), b);
    else if (b.dataset.do === 'download') { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([reportPage(cur)], { type: 'text/html' })); a.href = url; a.download = 'Apptochain scan ' + cur.name.replace(/[^\w -]/g, '') + '.html'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); say('Open the downloaded file to print it or save it as a PDF.'); }
    else if (b.dataset.do === 'ai') review();
  });
  $('result').addEventListener('change', e => { if (e.target.id === 'file-pick') { cur.file = +e.target.value; draw(); } });

  async function review() {
    const c = cur, code = c.files.map(f => '// File: ' + f.name + '\n' + f.text).join('\n\n');
    c.tab = 'ai';
    if (code.length > 60000) { c.ai = { error: 'This code is too long for the AI review. Try the main contract on its own.' }; draw(); return; }
    c.ai = { busy: true }; draw();
    try {
      const r = await fetch('/api/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, known: c.result.findings.map(f => f.title + ' (' + f.fn + ')') }) }), j = await r.json().catch(() => null);
      c.ai = r.ok && j && Array.isArray(j.findings) ? j : { error: r.status === 429 ? 'The AI review has reached its limit for now. Try again later.' : 'The AI review couldn’t finish. Try again in a minute.' };
    } catch (e) { c.ai = { error: 'We couldn’t connect. Check your internet and try again.' }; }
    if (cur === c) draw();
  }

  function store() {
    const list = live(cur), big = cur.files.reduce((n, f) => n + f.text.length, 0) > 400000;
    const rec = { id: cur.savedId || 's' + Date.now().toString(36), at: Date.now(), name: cur.name, where: cur.where, files: big ? [] : cur.files, states: cur.states, score: E.score(list), counts: tally(list), lines: cur.result.lines, fp: cur.fp };
    const i = S.scans.findIndex(x => x.id === rec.id), before = S.scans.slice();
    if (i >= 0) S.scans[i] = rec; else S.scans.unshift(rec);
    if (!save()) { S.scans = before; return false; }
    cur.savedId = rec.id; return true;
  }

  const summary = c => { const n = tally(live(c)); return `${c.name}: score ${E.score(live(c))} out of 100, ${SEV.slice(0, 4).map(s => n[s] + ' ' + NAME[s].toLowerCase()).join(', ')}, ${c.result.lines} lines of code`; };
  function reportText(c) {
    const list = live(c);
    return ['Apptochain automated scan', summary(c), c.where ? 'Found at: ' + c.where : '', 'Compiler: ' + (c.result.compiler || 'not stated'), 'Code fingerprint (SHA-256): ' + (c.fp || 'not available'), 'Date: ' + day(Date.now()), '', ...list.map((f, i) => `${i + 1}. ${NAME[f.sev].toUpperCase()}: ${LIB[f.id].title}${f.state === 'fixed' ? ' (marked fixed)' : f.state === 'dismissed' ? ' (marked not a problem)' : ''}\n   Where: ${placeOf(f)}\n   ${f.note ? f.note + ' ' : ''}${LIB[f.id].why}\n   Fix: ${LIB[f.id].fix}`), '', 'This is an automated scan, not an audit. It finds known patterns and can’t prove that a contract is safe.'].filter((x, i, a) => x || a[i - 1]).join('\n');
  }
  function reportPage(c) {
    const list = live(c), n = tally(list);
    return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Apptochain scan: ${esc(c.name)}</title><style>body{font:15px/1.5 system-ui,sans-serif;color:#14161a;max-width:820px;margin:32px auto;padding:0 18px}h1{margin:0;font-size:30px}h2{margin:34px 0 8px;font-size:19px}h3{margin:22px 0 2px;font-size:17px}p{margin:4px 0}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:7px 12px 7px 0;border-bottom:1px solid #d8dbe0;vertical-align:top;overflow-wrap:anywhere}pre{background:#f3f4f6;padding:10px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}.n{font-size:46px;font-weight:800}section{break-inside:avoid}</style><h1>Automated scan: ${esc(c.name)}</h1><p>Apptochain, ${day(Date.now())}</p><p class="n">${E.score(list)} <span style="font-size:17px;font-weight:400">out of 100</span></p><p>${SEV.map(s => n[s] + ' ' + NAME[s].toLowerCase()).join(', ')}</p><h2>About this code</h2><table>${[['Lines of code', c.result.lines], ['Compiler', c.result.compiler || 'Not stated'], ['Files', c.files.map(f => f.name).slice(0, 40).join(', ')], ['Found at', c.where], ['Fingerprint (SHA-256)', c.fp]].filter(x => x[1]).map(x => `<tr><th>${x[0]}</th><td>${esc(x[1])}</td></tr>`).join('')}</table><h2>Problems</h2>${list.map(f => { const file = c.files.find(x => x.name === f.file), src = file ? file.text.split('\n') : []; return `<section><h3>${NAME[f.sev]}: ${esc(LIB[f.id].title)}</h3><p>${esc(placeOf(f))}${f.state ? ', marked ' + (f.state === 'fixed' ? 'fixed' : 'not a problem') : ''}</p><pre>${esc(f.lines.slice(0, 4).map(l => l + '  ' + (src[l - 1] || '')).join('\n'))}</pre><p>${esc(f.note)} ${esc(LIB[f.id].why)}</p><p><strong>Fix:</strong> ${esc(LIB[f.id].fix)}</p></section>`; }).join('') || '<p>None of the known patterns were found.</p>'}<h2>What the owner can do</h2><table>${c.result.contracts.flatMap(k => k.powers.map(p => `<tr><th>${POWER[p.k][0]}</th><td>${p.k === 'setting' ? 'Changes ' + esc(p.what) + '.' : POWER[p.k][1](p.cap)} Function: ${esc(p.fn)}</td></tr>`)).join('') || '<tr><td>No owner powers found.</td></tr>'}</table><h2>Limits of this report</h2><p>This is an automated scan, not an audit. It finds known patterns and can’t prove that a contract is safe. It isn’t investment advice.</p></html>`;
  }

  /* ---------- Token check ---------- */
  const money = n => (n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + ' billion' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + ' million' : '$' + Math.round(n).toLocaleString('en-US'));
  const big = s => { const x = s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return x.length > 26 ? 'About ' + Number(s).toExponential(2).replace('e+', ' × 10^') : x; };
  $('token-form').onsubmit = async e => {
    e.preventDefault(); const box = $('token-result'), b = e.target.querySelector('.btn'), chain = $('token-chain').value, address = $('token-address').value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) { box.innerHTML = '<p class="error">That isn’t a full contract address. It starts with 0x and has 42 characters.</p>'; return; }
    b.disabled = true; box.innerHTML = '<p class="lead">Reading the blockchain…</p>';
    try { drawToken(await ask('/api/token?chain=' + chain + '&address=' + address), chain); } catch (x) { box.innerHTML = `<p class="error">${esc(x.message)}</p>`; }
    b.disabled = false;
  };
  function drawToken(t, chain) {
    const box = $('token-result');
    if (!t.isContract) { box.innerHTML = `<div class="empty"><h3>That address isn’t a contract on ${esc(t.chain)}</h3><p>It may be an ordinary wallet, or a contract on another network. Check the network and try again.</p></div>`; return; }
    const p = t.powers, rows = [], flag = (s, label, value, why) => rows.push([s, label, value, why]);
    const noOwner = t.renounced, live = k => p[k] && !noOwner, fnList = k => 'Function' + (p[k].length > 1 ? 's' : '') + ': ' + p[k].join(', ');
    if (t.verified === true) flag('ok', 'Source code', 'Published', 'Anyone can read it. Scan it below.');
    else if (t.verified === false) flag('high', 'Source code', 'Not found on Sourcify', 'It may be published on the block explorer instead. If you can’t find it anywhere, be careful.');
    if (t.proxy) flag(t.proxy.kind === 'upgradeable' ? 'medium' : 'info', 'Can the code change?', t.proxy.kind === 'upgradeable' ? 'Yes, it’s upgradeable' : 'No, it’s a fixed copy of another contract', t.proxy.kind === 'upgradeable' ? 'Whoever controls upgrades can replace every rule shown here.' : 'It runs the code at ' + t.proxy.address + '.');
    else flag('ok', 'Can the code change?', 'No standard upgrade slot is in use', 'Unusual upgrade designs wouldn’t show up here.');
    if (t.owner) flag(noOwner ? 'ok' : 'medium', 'Owner', noOwner ? 'Given up' : t.owner, noOwner ? 'The owner address is empty, so owner-only functions can’t be used. Other admin roles could still exist.' : 'This wallet can use the owner-only functions.');
    else flag('info', 'Owner', 'Not shown by the contract', 'It may have no owner, or may use another system for roles.');
    if (t.paused === true) flag('high', 'Paused right now', 'Yes', 'Transfers may be stopped.');
    [['mint', 'Can create tokens', 'medium'], ['blocklist', 'Can block wallets', 'high'], ['trading', 'Can switch trading', 'high'], ['fees', 'Can change fees', 'medium'], ['pause', 'Can pause', 'medium'], ['limits', 'Can change limits', 'low']].forEach(([k, label, s]) => { if (p[k]) flag(live(k) ? s : 'info', label, live(k) ? 'Likely' : 'The function exists, but ownership was given up', fnList(k)); });
    if (!['mint', 'blocklist', 'trading', 'fees', 'pause', 'limits'].some(k => p[k])) flag('info', 'Special powers', 'None of the common ones found', 'Functions with unusual names wouldn’t show up here.');
    const m = t.market;
    if (m && m.pairs) { flag(m.liquidity < 10000 ? 'high' : m.liquidity < 100000 ? 'medium' : 'ok', 'Liquidity', money(m.liquidity), m.liquidity < 10000 ? 'Very little. Even a small sale could move the price a lot.' : 'Across ' + plural(m.pairs, 'trading pair') + '. This doesn’t show whether it’s locked.'); flag('info', 'Traded in the last day', money(m.volume), m.created ? 'First pair opened ' + day(m.created) + '.' : ''); }
    else if (m) flag('high', 'Liquidity', 'No trading pair found', 'DexScreener lists no market for it on ' + t.chain + '.');
    const order = { high: 0, medium: 1, low: 2, ok: 3, info: 4 }, tag = { high: 'Warning', medium: 'Check', low: 'Minor', ok: 'Good', info: 'Fact' };
    rows.sort((a, b) => order[a[0]] - order[b[0]]);
    box.innerHTML = `<h2>${esc(t.name || 'Unnamed contract')}${t.symbol ? ' (' + esc(t.symbol) + ')' : ''}</h2><dl class="meta"><div><dt>Network</dt><dd>${esc(t.chain)}</dd></div>${t.supply ? `<div><dt>Total supply</dt><dd>${esc(big(t.supply))}</dd></div>` : ''}<div><dt>Address</dt><dd class="mono">${esc(t.address)}</dd></div></dl>
      <div>${rows.map(r => `<div class="power"><strong>${esc(r[1])}</strong><span class="sev ${r[0]}">${tag[r[0]]}</span><p><b>${esc(r[2])}</b>${r[3] ? '<br>' + esc(r[3]) : ''}</p></div>`).join('')}</div>
      <div class="acts">${t.verified ? '<button class="btn gold" type="button" data-scan-token>Scan its source code</button>' : ''}<a class="btn line" href="${esc(t.explorer)}/token/${esc(t.address)}" target="_blank" rel="noopener">Open in explorer</a>${m && m.url ? `<a class="btn line" href="${esc(m.url)}" target="_blank" rel="noopener">See the market</a>` : ''}</div><p class="note" id="token-say" role="status"></p>
      <p class="note">This check reads public facts. It doesn’t test whether you can sell, show who holds the most tokens, or prove that the token is honest. It isn’t advice to buy.${m ? ' Market data comes from DexScreener.' : ''}</p>`;
    const go = box.querySelector('[data-scan-token]');
    if (go) go.onclick = async () => { const say = $('token-say'); go.disabled = true; say.textContent = 'Fetching the code…'; try { const r = await lookup(chain, t.address); say.textContent = ''; openScan(r.files, { name: t.name || r.name, where: t.chain + ' ' + t.address, info: r.usedImplementation ? 'This address is a proxy. The scan covers the code it currently points to, at ' + r.proxy + '.' : '' }, x => { say.textContent = x; }); } catch (x) { say.textContent = x.message; } go.disabled = false; };
  }
  document.querySelectorAll('[data-try]').forEach(b => { b.onclick = () => { const [c, a] = b.dataset.try.split(':'); $('token-chain').value = c; $('token-address').value = a; $('token-form').requestSubmit(); }; });

  /* ---------- Workspace ---------- */
  function drawWork() {
    const box = $('work'), s = S.scans;
    const open = s.reduce((n, x) => n + ((x.counts || {}).critical || 0) + ((x.counts || {}).high || 0), 0);
    box.innerHTML = (s.length ? `<dl class="meta"><div><dt>Saved scans</dt><dd>${s.length}</dd></div><div><dt>Open critical and high problems</dt><dd>${open}</dd></div></dl><h2 class="sub">Scans</h2>${s.map(x => `<div class="card ${tone(+x.score || 0)}" data-id="${esc(x.id)}"><b>${+x.score || 0}</b><div><a class="name" href="#scan" data-open>${esc(x.name)}</a><p>${day(x.at)}, ${SEV.slice(0, 4).map(k => ((x.counts || {})[k] || 0) + ' ' + NAME[k].toLowerCase()).join(', ')}</p>${x.where ? `<p>${esc(x.where)}</p>` : ''}</div><div class="acts"><button class="btn line small" type="button" data-rename>Rename</button><button class="btn line small" type="button" data-remove>Delete</button></div></div>`).join('')}` : '<div class="empty"><h3>No saved scans yet</h3><p>Scan a contract, then choose “Save to workspace”. Your notes on what’s fixed are saved with it.</p><div class="acts"><a class="btn gold" href="#scan">Scan a contract</a></div></div>')
      + (S.requests.length ? `<h2 class="sub">Audit requests</h2>${S.requests.map(r => `<div class="power"><strong>${esc(r.project)}</strong><span class="sev ${r.sent ? 'ok' : 'medium'}">${r.sent ? 'Sent' : 'Not sent'}</span><p>${esc(r.service)}, ${day(r.at)}</p></div>`).join('')}` : '')
      + `<div class="acts">${s.length || S.requests.length ? '<button class="btn line" type="button" data-backup>Copy a backup</button>' : ''}<button class="btn line" type="button" data-restore>Restore a backup</button></div><div id="restore" hidden><label class="sub" for="restore-text">Paste your backup</label><textarea id="restore-text" rows="4" class="mono" spellcheck="false"></textarea><div class="acts"><button class="btn" type="button" data-restore-go>Restore</button></div></div><p class="note" id="work-say" role="status"></p>`;
  }
  $('work').addEventListener('click', e => {
    const b = e.target.closest('button,a'); if (!b) return;
    const row = b.closest('.card'), x = row && S.scans.find(s => s.id === row.dataset.id), say = t => { $('work-say').textContent = t; };
    if (b.dataset.open !== undefined) {
      if (!x.files.length) { e.preventDefault(); say('The code was too large to keep, so only the result was saved.'); return; }
      const r = E.scan(x.files, L); cur = { files: x.files, result: r, states: { ...(x.states || {}) }, name: x.name, where: x.where || '', info: '', tab: 'problems', sev: '', fp: x.fp || '', ai: null, savedId: x.id }; if (x.files.length === 1) consoles.scan.set(x.files[0].text); draw(); setTimeout(() => $('result').scrollIntoView(), 60);
    } else if (b.dataset.remove !== undefined) {
      if (b.dataset.sure) { S.scans = S.scans.filter(s => s !== x); if (cur && cur.savedId === x.id) cur.savedId = ''; save(); drawWork(); } else { b.dataset.sure = '1'; b.textContent = 'Delete for good?'; }
    } else if (b.dataset.rename !== undefined) {
      const a = row.querySelector('.name'), i = document.createElement('input'); i.value = x.name; i.maxLength = 80; i.setAttribute('aria-label', 'Scan name'); a.replaceWith(i); i.focus(); i.select(); let done = false;
      const end = ok => { if (done) return; done = true; if (ok && i.value.trim()) { x.name = i.value.trim(); save(); } drawWork(); }; i.onblur = () => end(true); i.onkeydown = k => { if (k.key === 'Enter') end(true); if (k.key === 'Escape') end(false); };
    } else if (b.dataset.backup !== undefined) copyText(JSON.stringify({ app: 'apptochain', scans: S.scans, requests: S.requests }), b);
    else if (b.dataset.restore !== undefined) { $('restore').hidden = false; $('restore-text').focus(); }
    else if (b.dataset.restoreGo !== undefined) {
      let j = null; try { j = JSON.parse($('restore-text').value); } catch (x1) { /* not a backup */ }
      if (!j || j.app !== 'apptochain' || !Array.isArray(j.scans)) { say('That isn’t an Apptochain backup. Paste the whole text you copied.'); return; }
      const good = j.scans.map(cleanScan).filter(Boolean), have = new Set(S.scans.map(s => s.id)), add = good.filter(s => !have.has(s.id)), before = S.scans;
      S.scans = S.scans.concat(add); if (!save()) { S.scans = before; say('This browser isn’t letting us save.'); return; } drawWork(); $('work-say').textContent = add.length ? plural(add.length, 'scan') + ' restored.' : 'Those scans are already here.';
    }
  });

  /* ---------- Reports ---------- */
  const slug = r => 'report-' + r.id.toLowerCase().replace(/[^a-z0-9]/g, '');
  const scanned = {}; REPORTS.forEach(r => { if (r.files) { scanned[r.id] = E.scan(r.files, L); fingerprint(r.files).then(fp => { r.fingerprint = fp; }); } });
  const allOf = r => [...(r.reading || []).filter(x => x.state !== 'Fixed'), ...(scanned[r.id] ? scanned[r.id].findings : [])];
  const scoreR = r => (scanned[r.id] ? E.score([...scanned[r.id].findings, ...(r.reading || []).filter(x => x.state !== 'Fixed').map((x, i) => ({ id: 'reading' + i, sev: x.sev, state: '' }))]) : null);
  let kind = 'All';
  function drawReports() {
    $('report-filter').innerHTML = ['All', 'Client audits', 'Practice'].map(k => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${k}</button>`).join('');
    const list = REPORTS.filter(r => kind === 'All' || (kind === 'Practice') === (r.type === 'Practice'));
    $('report-list').innerHTML = list.map(r => { const s = scoreR(r), n = tally(allOf(r)); return `<div class="card ${s === null ? 'info' : tone(s)}"><b>${s === null ? '–' : s}</b><div><a class="name" href="#${slug(r)}">${esc(r.name)}</a><p>${r.type === 'Practice' ? 'Practice contract' : 'Client audit'}, ${day(r.date)}</p><p>${SEV.slice(0, 4).map(k => n[k] + ' ' + NAME[k].toLowerCase()).join(', ')}</p></div><div class="acts"><a class="btn line small" href="#${slug(r)}">Read</a></div></div>`; }).join('') || '<div class="empty"><h3>No client audits published yet</h3><p>They’ll appear here when a client agrees to share one. The practice reports show the format.</p></div>';
  }
  $('report-filter').onclick = e => { const b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; drawReports(); } };
  function drawReport(r) {
    const x = scanned[r.id], n = tally(allOf(r)), s = scoreR(r), c = x && { files: r.files, result: x, states: {} };
    $('report-body').innerHTML = `<p><a href="#reports">All reports</a></p><h1>${esc(r.name)}</h1><p class="lead">${esc(r.intro)}</p><dl class="meta"><div><dt>Report</dt><dd>${esc(r.id)}</dd></div><div><dt>Type</dt><dd>${r.type === 'Practice' ? 'Practice, not client work' : 'Client audit'}</dd></div><div><dt>Date</dt><dd>${day(r.date)}</dd></div><div><dt>Fingerprint</dt><dd class="mono" id="report-fp">${esc(r.fingerprint || '')}</dd></div></dl>
      <div class="result">${s === null ? bars(n) : scoreHead(s, n)}</div>
      ${(r.reading || []).length ? `<h2 class="sub">Found by reading</h2>${r.reading.map(f => `<details class="item" open><summary>${sev(f.sev)}<div><strong>${esc(f.title)}</strong><span class="at">${f.line ? 'line ' + f.line : ''}${f.state ? (f.line ? '. ' : '') + esc(f.state) : ''}</span></div></summary><div class="more">${f.line && r.files ? excerpt(r.files, { file: r.files[0].name, line: f.line, lines: [f.line] }) : ''}<h4>What can go wrong</h4><p>${esc(f.why)}</p><h4>How to fix it</h4><p>${esc(f.fix)}</p></div></details>`).join('')}` : ''}
      ${x ? `<h2 class="sub">Found by the scanner</h2>${x.findings.map(f => card({ ...f, state: '' }, r.files, { still: true })).join('') || '<p class="lead">None of the 57 patterns were found.</p>'}<h2 class="sub">What the owner can do</h2>${powersHTML(x.contracts)}<h2 class="sub">Who can call each function</h2>${functionsHTML(x.contracts)}<h2 class="sub">The code</h2>${codeHTML(c)}` : ''}
      <div class="acts">${r.files ? '<button class="btn gold" type="button" id="report-scan">Open in the scanner</button>' : ''}${/^https:\/\//.test(r.link || '') ? `<a class="btn" href="${esc(r.link)}" target="_blank" rel="noopener">Full report</a>` : ''}<a class="btn line" href="#request">Request an audit</a></div>`;
    if (r.files) $('report-scan').onclick = () => openScan(r.files, { name: r.name });
  }
  async function verify(files) {
    const box = $('verify-result'), fp = await fingerprint(files);
    if (!fp) { box.innerHTML = '<p class="error">Add some code first.</p>'; return; }
    const hit = REPORTS.find(r => r.fingerprint === fp);
    box.innerHTML = (hit ? `<h3 class="sub">Yes, this matches ${esc(hit.id)}</h3><p>It’s exactly the code in the <a href="#${slug(hit)}">${esc(hit.name)}</a> report${hit.type === 'Practice' ? ', which is a practice report' : ''}.</p>` : '<h3 class="sub">No report here covers this exact code</h3><p>It may have changed since a review, or it was never reviewed by Apptochain.</p>') + `<p class="note mono" style="overflow-wrap:anywhere">${fp}</p>`;
  }
  $('verify-go').onclick = () => verify([{ name: 'a', text: $('verify-code').value }]);
  $('verify-file').onchange = async e => { try { await verify(await readFiles(e.target.files)); } catch (x) { $('verify-result').innerHTML = `<p class="error">${esc(x.message)}</p>`; } e.target.value = ''; };

  /* ---------- Library ---------- */
  const cats = [...new Set(L.map(x => x.cat))]; let libSev = '';
  $('lib-cat').innerHTML = '<option value="">All topics</option>' + cats.map(c => `<option>${c}</option>`).join('');
  const plain = (t, label) => `<div><h4>${label}</h4><div class="code mono" tabindex="0" aria-label="${label}">${t.split('\n').map((x, i) => `<div><i>${i + 1}</i><span>${esc(x) || ' '}</span></div>`).join('')}</div></div>`;
  function drawLibrary(openId) {
    const q = $('lib-search').value.trim().toLowerCase(), cat = $('lib-cat').value;
    $('lib-sev').innerHTML = `<button type="button" data-s="" aria-pressed="${!libSev}">All</button>` + SEV.map(s => `<button type="button" data-s="${s}" aria-pressed="${libSev === s}">${NAME[s]}</button>`).join('');
    const list = L.filter(x => (!cat || x.cat === cat) && (!libSev || x.sev === libSev) && (!q || (x.title + ' ' + x.why + ' ' + x.fix + ' ' + x.id + ' ' + x.cat + (x.swc ? ' swc-' + x.swc : '')).toLowerCase().includes(q))).sort((a, b) => E.RANK[a.sev] - E.RANK[b.sev]);
    $('lib-count').textContent = 'Showing ' + list.length + ' of ' + L.length;
    $('lib-list').innerHTML = list.map(x => `<details class="item" id="check-${x.id}"${x.id === openId ? ' open' : ''}><summary>${sev(x.sev)}<div><strong>${esc(x.title)}</strong><span class="at">${x.cat}${x.swc ? ', SWC-' + x.swc : ''}</span></div></summary><div class="more"><h4>What can go wrong</h4><p>${esc(x.why)}</p><h4>How to fix it</h4><p>${esc(x.fix)}</p><div class="two">${plain(x.bad, 'Risky')}${plain(x.good, 'Safer')}</div></div></details>`).join('') || '<div class="empty"><h3>No match</h3><p>Try a shorter word, or choose all topics.</p></div>';
  }
  $('lib-search').oninput = () => drawLibrary(); $('lib-cat').onchange = () => drawLibrary();
  $('lib-sev').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { libSev = b.dataset.s; drawLibrary(); } };

  /* ---------- Requests ---------- */
  $('r-service').innerHTML = SERVICES.map(s => `<option>${esc(s[0])}</option>`).join('');
  $('service-list').innerHTML = SERVICES.map(s => `<details class="item"><summary style="grid-template-columns:minmax(0,1fr) auto"><div style="grid-column:1"><strong>${esc(s[0])}</strong><span class="at">${esc(s[1])}</span></div></summary><div class="more"><h4>You get</h4><p>${esc(s[2])}</p><h4>You send</h4><p>${esc(s[3])}</p><div class="acts"><a class="btn line small" href="#request" data-service="${esc(s[0])}">Request this</a></div></div></details>`).join('');
  const FIELDS = ['project', 'contact', 'service', 'chain', 'link', 'launch', 'notes'];
  FIELDS.forEach(k => { const i = $('r-' + k); if (S.draft['r-' + k]) i.value = S.draft['r-' + k]; if (!i.value && i.tagName === 'SELECT') i.selectedIndex = 0; i.addEventListener('input', () => keep('r-' + k, i.value)); });
  let attach = '';
  function drawRequest() {
    const opts = (cur ? [['current', 'This scan: ' + summary(cur)]] : []).concat(S.scans.filter(s => !cur || s.id !== cur.savedId).map(s => [s.id, s.name + ', score ' + s.score + ', ' + day(s.at)]));
    $('r-scan').innerHTML = `<option value="">${opts.length ? 'No scan' : 'No scans yet'}</option>` + opts.map(o => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('');
    if (attach && opts.some(o => o[0] === attach)) $('r-scan').value = attach;
    $('request-go').textContent = features.inbox ? 'Send request' : 'Prepare request';
    $('request-how').textContent = features.inbox ? 'Your request goes straight to our team.' : 'We’ll turn your answers into a message for you to send us on Telegram.';
  }
  addEventListener('click', e => { const a = e.target.closest && e.target.closest('[data-service],[data-attach]'); if (!a) return; if (a.dataset.service) { $('r-service').value = a.dataset.service; keep('r-service', a.dataset.service); } else attach = 'current'; });
  $('request-form').onsubmit = async e => {
    e.preventDefault(); const v = {}; FIELDS.forEach(k => { v[k] = $('r-' + k).value.trim(); });
    const err = $('request-error'), btn = $('request-go'), pick = $('r-scan').value, saved = S.scans.find(s => s.id === pick);
    const lacks = !v.project ? 'project' : !v.contact ? 'contact' : ''; err.hidden = !lacks;
    if (lacks) { err.textContent = lacks === 'project' ? 'Add your project’s name.' : 'Add an email or Telegram name so we can reply.'; $('r-' + lacks).focus(); return; }
    v.scan = pick === 'current' && cur ? summary(cur) + (cur.fp ? ', fingerprint ' + cur.fp : '') : saved ? `${saved.name}: score ${saved.score} out of 100, ${saved.lines} lines of code${saved.fp ? ', fingerprint ' + saved.fp : ''}` : '';
    const text = ['Audit request for Apptochain', '', 'Project: ' + v.project, 'Reply to: ' + v.contact, 'Help needed: ' + v.service, v.chain && 'Network: ' + v.chain, v.link && 'Code: ' + v.link, v.launch && 'Launch: ' + v.launch, v.scan && 'Scan: ' + v.scan, v.notes && '\n' + v.notes].filter((x, i) => x || i === 1).join('\n');
    let sent = false, problem = '';
    if (features.inbox) {
      btn.disabled = true; btn.textContent = 'Sending…';
      try { const r = await fetch('/api/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...v, website: $('r-website').value }) }); sent = r.ok; if (!sent) problem = r.status === 429 ? 'You’ve sent several requests already.' : 'We couldn’t send it from here.'; } catch (x) { problem = 'We couldn’t connect.'; }
      btn.disabled = false; btn.textContent = 'Send request';
    }
    S.requests.unshift({ at: Date.now(), project: v.project, service: v.service, sent }); S.requests = S.requests.slice(0, 50); save();
    $('request-done').innerHTML = sent ? `<div class="empty"><h3>Request sent</h3><p>We’ll reply to ${esc(v.contact)}.</p></div>` : `<div class="empty"><h3>${problem ? esc(problem) + ' Send it on Telegram instead' : 'Your request is ready to send'}</h3><p>Copy it, then paste it into a message to us on Telegram.</p><div class="brief" id="brief">${esc(text)}</div><div class="acts"><button class="btn gold" type="button" id="brief-copy">Copy request</button><a class="btn line" href="https://t.me/apptochain" target="_blank" rel="noopener">Open Telegram</a></div></div>`;
    if (sent) { FIELDS.forEach(k => { if (k !== 'contact' && k !== 'service') { $('r-' + k).value = ''; delete S.draft['r-' + k]; } }); save(); } else $('brief-copy').onclick = x => copyText(text, x.target);
    $('request-done').scrollIntoView({ block: 'nearest' });
  };

  /* ---------- Home ---------- */
  (function home() {
    const a = REPORTS.find(r => r.id === 'P-001'), b = REPORTS.find(r => r.id === 'P-002'), x = scanned[a.id], n = tally(x.findings), [t, d] = verdict(n);
    $('show').innerHTML = `<div><div class="score">${dial(x.score)}<div><h3>${t}</h3><p class="note" style="margin-top:6px">${d}</p></div></div><div style="margin-top:22px">${bars(n)}</div></div><div>${x.findings.slice(0, 4).map((f, i) => card({ ...f, state: '' }, a.files, { still: true, open: i === 0 })).join('')}<div class="acts"><a class="btn line" href="#report-p001">See the whole report</a></div></div>`;
    $('show-powers').innerHTML = powersHTML(scanned[b.id].contracts.map(c => ({ ...c, powers: c.powers.filter(p => p.k !== 'setting') }))) + '<p class="note">Live results for Taxed Token, another practice contract.</p>';
    const top = Math.max(...cats.map(c => L.filter(y => y.cat === c).length));
    $('show-library').innerHTML = cats.map(c => { const k = L.filter(y => y.cat === c).length; return `<div class="bar"><span>${c}</span><i style="--v:${100 * k / top}%"></i><b>${k}</b></div>`; }).join('');
    $('weights').innerHTML = [['critical', 60], ['high', 25], ['medium', 8], ['low', 2], ['info', 0]].map(([s, w]) => { const lost = 100 - Math.min(Math.round(100 * Math.exp(-w / 60)), s === 'critical' ? 39 : s === 'high' ? 69 : 100); return `<div class="bar ${s}"><span>${NAME[s]}</span><i style="--v:${lost}%"></i><b>${lost ? '−' + lost : 0}</b></div>`; }).join('');
  })();

  /* ---------- Moving between screens ---------- */
  consoles.home = mountConsole($('console-home'), 'home'); consoles.scan = mountConsole($('console-scan'), 'scan');
  function go(ev) {
    let id = location.hash.slice(1), el = null, view;
    const rep = REPORTS.find(r => slug(r) === id);
    if (rep) { drawReport(rep); view = $('report'); }
    else if (/^check-/.test(id)) { if (LIB[id.slice(6)]) { $('lib-search').value = ''; $('lib-cat').value = ''; libSev = ''; } drawLibrary(id.slice(6)); view = $('library'); el = $(id); }
    else { el = id && $(id); view = (el && el.closest('.view')) || $('top'); if (view === el) el = null; }
    if (view.id === 'workspace') drawWork(); if (view.id === 'reports') drawReports(); if (view.id === 'library' && !/^check-/.test(id)) drawLibrary(); if (view.id === 'request') drawRequest();
    document.querySelectorAll('.view').forEach(v => { v.hidden = v !== view; });
    const nav = view.dataset.nav || view.id;
    document.querySelectorAll('.top nav a,.tabs a').forEach(a => { if (a.hash === '#' + nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (el && view.contains(el) && el.offsetParent) el.scrollIntoView(); else if (ev) { scrollTo(0, 0); const h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
  }
  addEventListener('hashchange', go); go();

  if (!inClaude && /^https?:$/.test(location.protocol)) fetch('/api/status').then(r => (r.ok ? r.json() : null)).then(j => { if (j && j.live) { features = { live: true, inbox: !!j.inbox, ai: !!j.ai }; drawRequest(); if (cur) draw(); } }).catch(() => {});
})();
