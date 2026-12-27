/* Apptochain private editor: open a report, fix its text or findings, build the PDF again and save it in place of the old one.
   Reports carry an edit copy inside (see report.js). Everything shown here is built with text nodes. */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (v === null || v === undefined || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); } kids.flat().forEach(k => { if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k)); }); return e; };
  const say = (id, m) => { $(id).textContent = m || ''; }, err = (id, m) => { $(id).textContent = m || ''; $(id).hidden = !m; };
  const iso = t => new Date(t).toISOString().slice(0, 10);
  let pack = null, current = null, listing = [], built = null, replacing = null;

  const LABEL = {
    project: 'Project name in the report', symbol: 'Token symbol', network: 'Network', client: 'Client', version: 'Report version', about: 'About the project', summary: 'Summary',
    openReview: 'Why this review was done', independence: 'Independence statement', teamNote: 'Note from the team', reviewer: 'Reviewed by (a person who really read the code)', readBy: 'Read by',
    readNote: 'How the code was read', readOnly: 'Code was only read, not tested', done: 'Work that was done', scopeNotes: 'Scope notes', notDone: 'Work that was not done',
    testNote: 'Note on the tests', tests: 'Tests', powersNote: 'Note on owner powers', packageNote: 'Note on packages', packagesUnchecked: 'Outside packages were not checked', changes: 'Changes in this version',
    noChanges: 'Hide the “Changes in this version” row', noSource: 'Do not print the source code (for code whose licence does not allow it)', mainContract: 'Main contract (technical name)'
  };
  const SKIP = new Set(['findings', 'reviewDate']);
  const STATES = ['Open', 'Fixed', 'Accepted', 'Not a problem'], SEVS = [['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['info', 'Note']];
  const FLABEL = { num: 'ID', title: 'Title', where: 'Where', cat: 'Category', ref: 'Reference (for example CWE-770)', note: 'What we found', why: 'What could go wrong', fix: 'How to fix it', fixed: 'How it was fixed', checked: 'How the fix was checked', reason: 'Why it is not a problem / status note', tested: 'How it was tested', focus: 'Code to highlight' };
  const LONG = new Set(['note', 'why', 'fix', 'fixed', 'checked', 'reason', 'tested', 'about', 'readNote', 'openReview', 'independence', 'teamNote', 'testNote', 'powersNote', 'packageNote', 'changes']);

  const box = (value, long, onchange, attrs) => { const e = el(long ? 'textarea' : 'input', { rows: long ? 3 : null, ...(attrs || {}) }); e.value = value == null ? '' : String(value); e.addEventListener('input', () => onchange(e.value)); return e; };
  const field = (label, control, full) => el('div', { class: full ? 'full' : '' }, el('label', null, label), control);

  // ---------- opening ----------
  fetch('/api/audits?fresh=' + Date.now(), { cache: 'no-store' }).then(r => r.json()).then(j => {
    listing = j.audits || []; const s = $('pick');
    s.replaceChildren(el('option', { value: '', text: 'Choose an audit…' }), ...listing.map(x => el('option', { value: x.file, text: x.name + (x.date ? ' · ' + x.date : '') + (x.kind ? ' · ' + x.kind : '') })));
    const want = new URLSearchParams(location.search).get('open'); if (want && listing.some(x => x.file === want)) { s.value = want; s.onchange(); }
  }).catch(() => { $('pick').replaceChildren(el('option', { value: '', text: 'The list couldn’t be loaded' })); });

  $('pick').onchange = async () => {
    const file = $('pick').value; if (!file) return;
    err('open-err'); say('open-say', 'Opening…');
    try { const r = await fetch('/audits/' + encodeURIComponent(file) + '?fresh=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(); await open(new Uint8Array(await r.arrayBuffer()), listing.find(x => x.file === file)); }
    catch (e) { say('open-say'); err('open-err', 'That PDF couldn’t be opened. Try again in a minute.'); }
  };
  $('own').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('pick').value = ''; err('open-err'); say('open-say', 'Opening…'); await open(new Uint8Array(await f.arrayBuffer()), null, f.name); };

  async function open(bytes, entry, ownName) {
    current = entry || null; replacing = null; built = null; $('replace').hidden = true; $('editor').hidden = true; say('say'); err('err');
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') { say('open-say'); return err('open-err', 'That file isn’t a PDF.'); }
    let p = null; try { p = await ApptoEditPack.read(bytes); } catch (e) { p = null; }
    if (!p) { say('open-say'); if (current) { $('replace').hidden = false; $('rep-name').textContent = ''; } else err('open-err', 'This PDF has no edit copy inside, so it can’t be edited here. Reports made by Apptochain from now on can be.'); return; }
    pack = p; const d = pack.data, det = d.details = d.details || {};
    say('open-say', 'Opened “' + (det.project || d.name) + '”. Change what you need, then preview or save.');
    $('l-name').value = current ? current.name : (det.project || d.name || ''); $('l-kind').value = current && current.kind ? current.kind : (det.openReview ? 'Security review' : d.kind === 'token' ? 'Token audit' : 'Security audit');
    $('l-date').value = current && current.date ? current.date : iso(d.now || Date.now()); $('l-network').value = current ? current.network || '' : det.network || ''; $('l-address').value = current ? current.address || '' : '';
    $('save').textContent = current ? 'Save to the website' : 'Publish as a new audit';
    drawText(); drawTyped(); drawScanned(); $('editor').hidden = false; $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- report text ----------
  function drawText() {
    const d = pack.data, det = d.details, out = [];
    out.push(field('Report date', box(iso(d.now || Date.now()), false, v => { if (/^\d{4}-\d\d-\d\d$/.test(v)) { const t = new Date(d.now || Date.now()); d.now = Date.parse(v + 'T' + t.toISOString().slice(11)); if (det.reviewDate) det.reviewDate = d.now; } }, { type: 'date' })));
    if (!det.project) det.project = d.name || '';
    const keys = Object.keys(det).filter(k => !SKIP.has(k)).sort((a, b) => (LABEL[a] ? Object.keys(LABEL).indexOf(a) : 99) - (LABEL[b] ? Object.keys(LABEL).indexOf(b) : 99));
    for (const k of keys) {
      const v = det[k], label = LABEL[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
      if (typeof v === 'string') out.push(field(label, box(v, LONG.has(k) || v.length > 70, x => { det[k] = x; }), true));
      else if (typeof v === 'boolean' || (k === 'noSource' && typeof v === 'number')) { const c = el('input', { type: 'checkbox', id: 'b-' + k }); c.checked = !!v; c.onchange = () => { det[k] = c.checked; }; out.push(el('div', { class: 'full tick' }, c, el('label', { for: 'b-' + k, text: label }))); }
      else if (Array.isArray(v) && v.every(x => typeof x === 'string')) out.push(listOf(label, v, () => '', (item, i) => box(item, item.length > 60, x => { v[i] = x; })));
      else if (Array.isArray(v) && v.every(x => Array.isArray(x))) out.push(listOf(label, v, () => v[0] ? v[0].map(() => '') : ['', ''], (row) => el('div', { class: 'pair' }, row.map((c, j) => box(c, false, x => { row[j] = x; })))));
      else if (Array.isArray(v) && v.every(x => x && typeof x === 'object')) out.push(listOf(label, v, () => { const t = {}; Object.keys(v[0] || { name: '', result: '', note: '' }).forEach(q => { t[q] = ''; }); return t; }, row => el('div', { class: 'pair' }, Object.keys(row).filter(q => typeof row[q] === 'string').map(q => field(q === 'name' ? 'Test' : q === 'result' ? 'Result' : q === 'note' ? 'Note' : q, box(row[q], false, x => { row[q] = x; }))))));
    }
    $('text').replaceChildren(...out);
  }
  function listOf(label, arr, blank, draw) {
    const wrap = el('div', { class: 'full' }), list = el('div', { class: 'items' });
    const redraw = () => list.replaceChildren(...arr.map((item, i) => el('div', { class: 'item' }, draw(item, i), el('button', { type: 'button', class: 'link', text: 'Remove', onclick: () => { arr.splice(i, 1); redraw(); } }))));
    redraw(); wrap.append(el('label', null, label), list, el('button', { type: 'button', class: 'link', text: 'Add', onclick: () => { arr.push(blank()); redraw(); } })); return wrap;
  }

  // ---------- reviewer's findings ----------
  function drawTyped() {
    const det = pack.data.details, list = det.findings = det.findings || [];
    $('typed').replaceChildren(...(list.length ? list.map((f, i) => {
      const sev = el('select', null, SEVS.map(([v, t]) => el('option', { value: v, text: t }))); sev.value = f.sev || 'medium'; sev.onchange = () => { f.sev = sev.value; };
      const st = el('select', null, STATES.map(v => el('option', { value: v, text: v }))); st.value = STATES.includes(f.state) ? f.state : 'Open'; st.onchange = () => { f.state = st.value; };
      const lines = box((f.lines || []).join(', '), false, x => { f.lines = x.split(/[^\d]+/).filter(Boolean).map(Number); });
      const texts = ['num', 'title', 'where', 'cat', 'ref', 'note', 'why', 'fix', 'fixed', 'checked', 'reason', 'tested'].filter(k => k in f || ['title', 'where', 'note', 'why', 'fix'].includes(k));
      return el('div', { class: 'fbox' },
        el('div', { class: 'fhead' }, el('b', { text: (f.num ? f.num + ' ' : '') + (f.title || 'New finding') }), el('button', { type: 'button', class: 'link', text: 'Delete', onclick: () => { if (confirm('Delete this finding from the report?')) { list.splice(i, 1); drawTyped(); } } })),
        el('div', { class: 'fields' }, field('Severity', sev), field('Status', st), ...texts.map(k => field(FLABEL[k] || k, box(f[k], LONG.has(k), x => { f[k] = x; }), LONG.has(k) || k === 'title')), field('Lines in the code', lines)));
    }) : [el('p', { class: 'muted', text: 'No findings were written by hand in this report.' })]));
  }
  $('add-f').onclick = () => { const list = pack.data.details.findings = pack.data.details.findings || []; list.push({ sev: 'medium', title: '', where: '', note: '', why: '', fix: '', state: 'Open', lines: [] }); drawTyped(); };

  // ---------- scanner findings ----------
  function drawScanned() {
    const lib = {}; [...ApptoLibrary, ...ApptoAppLibrary].forEach(x => { lib[x.id] = x; });
    const list = pack.data.result.findings || [], map = { '': 'Open', fixed: 'Fixed', accepted: 'Accepted', dismissed: 'Not a problem' };
    $('scan-card').hidden = !list.length;
    $('scanned').replaceChildren(...list.map(f => {
      const st = el('select', null, Object.entries(map).map(([v, t]) => el('option', { value: v, text: t }))); st.value = map[f.state] ? f.state || '' : ''; st.onchange = () => { f.state = st.value; };
      return el('div', { class: 'fbox' }, el('div', { class: 'fhead' }, el('b', { text: (lib[f.id] ? lib[f.id].title : f.id) }), el('span', { class: 'muted', text: [f.contract || f.file, f.lines && f.lines.length ? 'line ' + f.lines[0] : ''].filter(Boolean).join(', ') })),
        el('div', { class: 'fields' }, field('Status', st), field('Why it is not a problem / status note', box(f.reason, true, x => { f.reason = x; }), true)));
    }));
  }

  // ---------- building and saving ----------
  async function build() {
    err('err'); say('say', 'Building the PDF…');
    if (!pack.data.details.findings.every(f => f.title && f.title.trim())) { say('say'); err('err', 'Every finding needs a title. Add one, or delete the empty finding.'); return null; }
    try { const r = await ApptoEditPack.rebuild(JSON.parse(JSON.stringify(pack)), ApptoReport, ApptoEngine, [ApptoLibrary, ApptoAppLibrary]); built = r; say('say', 'Built: ' + r.pages + ' pages' + (r.score !== null ? ', score ' + r.score : '') + '.'); return r; }
    catch (e) { say('say'); err('err', 'The PDF couldn’t be built: ' + (e.message || e)); return null; }
  }
  const blobUrl = r => URL.createObjectURL(new Blob([r.bytes], { type: 'application/pdf' }));
  $('preview').onclick = async () => { const w = window.open('', '_blank'); const r = await build(); if (!r) { if (w) w.close(); return; } const u = blobUrl(r); if (w) w.location = u; else location.href = u; };
  $('download').onclick = async () => { const r = await build(); if (!r) return; const a = el('a', { href: blobUrl(r), download: current ? current.file : r.filename }); document.body.append(a); a.click(); a.remove(); };
  const b64 = bytes => { let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(bin); };
  function details() {
    const name = $('l-name').value.trim(), date = $('l-date').value, address = $('l-address').value.trim();
    if (!name) throw new Error('Type the project name for the website list.');
    if (!/^20\d\d-\d\d-\d\d$/.test(date)) throw new Error('Choose a date for the website list.');
    if (address && !/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('A contract address starts with 0x and has 42 characters. Leave it empty if there isn’t one.');
    return { name, kind: $('l-kind').value, date, network: $('l-network').value.trim(), address };
  }
  async function send(body) {
    let r; try { r = await fetch('/api/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('No connection. Check your internet and try again.'); }
    const j = await r.json().catch(() => null); if (r.ok) return j;
    throw new Error(r.status === 404 && j && j.error === 'not_found' ? (body.update ? 'That audit is no longer on the website, or you’ve been signed out. Reload the page.' : 'You’ve been signed out. Reload the page and sign in again.') : r.status === 413 ? 'The PDF is too large.' : r.status === 429 ? 'Too many saves in the last hour. Wait a while, then try again.' : j && j.error === 'not_configured' ? 'Saving isn’t switched on yet. Add GITHUB_TOKEN and GITHUB_REPO in Vercel.' : j && j.error === 'no_access' ? 'GitHub refused the token. Check GITHUB_TOKEN in Vercel.' : 'It couldn’t be saved. Try again in a minute.');
  }
  $('save').onclick = async () => {
    const btn = $('save'); err('err');
    let d; try { d = details(); } catch (e) { return err('err', e.message); }
    if (!confirm(current ? 'Replace “' + current.name + '” on the website with this corrected PDF?' : 'Publish this PDF on the website as a new audit?')) return;
    const r = await build(); if (!r) return;
    btn.disabled = true; const was = btn.textContent; btn.textContent = 'Saving…';
    try { const j = await send(current ? { update: current.file, ...d, pdf: b64(r.bytes) } : { ...d, pdf: b64(r.bytes) }); say('say', 'Saved. The website shows the corrected PDF in about a minute.'); if (!current && j && j.file) current = { file: j.file, ...d }; $('save').textContent = 'Save to the website'; }
    catch (e) { err('err', e.message); btn.textContent = was; }
    btn.disabled = false; if (btn.textContent === 'Saving…') btn.textContent = was;
  };

  // A PDF without an edit copy can still be replaced by a corrected file.
  $('rep-file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f || !current) return; err('open-err');
    if (f.size > 3 * 1024 * 1024) return err('open-err', 'That PDF is larger than 3 MB.');
    const bytes = new Uint8Array(await f.arrayBuffer()); if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') return err('open-err', 'That file isn’t a PDF.');
    if (!confirm('Replace “' + current.name + '” on the website with ' + f.name + '?')) return;
    $('rep-name').textContent = 'Uploading…';
    try { await send({ update: current.file, name: current.name, kind: current.kind || 'Security audit', date: current.date || iso(Date.now()), network: current.network || '', address: current.address || '', pdf: b64(bytes) }); $('rep-name').textContent = 'Replaced. The website updates in about a minute.'; }
    catch (x) { $('rep-name').textContent = ''; err('open-err', x.message); }
  };
})();
