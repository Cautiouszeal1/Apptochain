/* Apptochain report editor. Opens a report's edit copy, lets the team change every written part, the findings, the
   tests and the listing, shows a live preview, keeps a draft and an undo history, and saves the corrected PDF in place
   of the old one. Everything shown is built with text nodes, so nothing in a report can run as code here. */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (v === null || v === undefined || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); } kids.flat().forEach(k => { if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k)); }); return e; };
  const say = (id, m) => { $(id).textContent = m || ''; }, err = (id, m) => { $(id).textContent = m || ''; $(id).hidden = !m; };
  const iso = t => new Date(t).toISOString().slice(0, 10), clone = o => JSON.parse(JSON.stringify(o));
  const LIB = [...ApptoLibrary, ...ApptoAppLibrary], LIBID = {}; LIB.forEach(x => { LIBID[x.id] = x; });

  let pack = null, listing = [], current = null, hist = [], fut = [], section = 'listing', openF = new Set(), pickFor = -1, dirty = false;
  const L = { name: '', kind: 'Security review', date: '', network: '', address: '', bump: false };

  // ---------- labels ----------
  const LABEL = {
    status: 'Document status', auditors: 'Named auditors (only real people who reviewed it)', auditorQuals: 'Their qualifications and experience (only if they can be checked)', kindOfWork: 'Kind of work', approvedBy: 'Approved by (filled in only by the person who approves the report)', coverLine: 'Line under the team name on the cover', reviewedLabel: 'Label for the review row',
    project: 'Project name in the report', symbol: 'Token symbol', network: 'Network', version: 'Report version', about: 'About the project', summary: 'Summary points',
    openReview: 'Why this review was done', independence: 'Independence statement', teamNote: 'Note from the team', reviewer: 'Reviewed by (a person who really read the code)', readBy: 'Read by',
    readNote: 'How the code was read', readOnly: 'Code was only read, not tested', done: 'Work that was done', scopeNotes: 'Scope notes', notDone: 'Work that was not done',
    testNote: 'Note on the tests', powersNote: 'Note on owner powers', packageNote: 'Note on packages', packagesUnchecked: 'Outside packages were not checked',
    noSource: 'Do not print the source code (for code whose licence does not allow it)', mainContract: 'Main contract (technical name)'
  };
  const LONG = new Set(['note', 'why', 'fix', 'fixed', 'checked', 'reason', 'about', 'readNote', 'openReview', 'independence', 'teamNote', 'testNote', 'powersNote', 'packageNote']);
  const BOOL = ['readOnly', 'packagesUnchecked', 'noSource'], LISTS = ['summary', 'done', 'scopeNotes', 'notDone'];
  const STATES = ['Open', 'Fixed', 'Accepted', 'Not a problem'], SEVS = [['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['info', 'Note']], SEVN = Object.fromEntries(SEVS);
  const FLABEL = { num: 'ID', title: 'Title', where: 'Where (contract, function)', cat: 'Topic', ref: 'Reference (for example CWE-770)', note: 'What we found', why: 'What could go wrong', fix: 'How to fix it', fixed: 'How it was fixed', checked: 'How the fix was checked', reason: 'Why it is not a problem, or a status note' };
  const SECTIONS = [['listing', 'Website listing'], ['cover', 'Cover and details'], ['text', 'Summary and text'], ['findings', 'Findings'], ['scanner', 'Scanner results'], ['tests', 'Tests'], ['scope', 'Scope and work']];
  const TEXT_KEYS = ['summary', 'about', 'openReview', 'powersNote', 'readNote', 'testNote', 'packageNote', 'teamNote', 'independence'], COVER_KEYS = ['project', 'symbol', 'network', 'version', 'mainContract', 'readBy', 'reviewer'], SCOPE_KEYS = ['done', 'scopeNotes', 'notDone', 'readOnly', 'packagesUnchecked', 'noSource'];

  // ---------- history, drafts and live preview ----------
  const snap = () => JSON.stringify({ pack, L });
  let last = '', tHist = 0, tBuild = 0, tDraft = 0;
  function commit() { clearTimeout(tHist); const s = snap(); if (s !== last) { hist.push(last); if (hist.length > 80) hist.shift(); fut = []; last = s; } tools(); }
  function changed(now) {
    dirty = true; say('status', 'Unsaved changes');
    clearTimeout(tHist); if (now) commit(); else tHist = setTimeout(commit, 500);
    clearTimeout(tDraft); tDraft = setTimeout(saveDraft, 800);
    if ($('live').checked) { clearTimeout(tBuild); tBuild = setTimeout(() => build(true), now ? 300 : 1400); }
  }
  const tools = () => { $('undo').disabled = !hist.length; $('redo').disabled = !fut.length; };
  function restore(s) { const o = JSON.parse(s); pack = o.pack; Object.assign(L, o.L); last = s; dirty = true; draw(); tools(); saveDraft(); if ($('live').checked) build(true); }
  $('undo').onclick = () => { commit(); if (!hist.length) return; fut.push(last); restore(hist.pop()); };
  $('redo').onclick = () => { if (!fut.length) return; hist.push(last); restore(fut.pop()); };
  document.addEventListener('keydown', e => { if (!pack || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return; e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); });
  const draftKey = () => 'apto-editor:' + (current ? current.file : 'device:' + ((pack && pack.data.name) || ''));
  function saveDraft() { if (!pack || !dirty) return; try { localStorage.setItem(draftKey(), JSON.stringify({ t: Date.now(), made: pack.made || 0, pack, L })); say('status', 'Draft kept on this device'); } catch (e) { say('status', 'Unsaved changes (this browser could not keep a draft)'); } }
  const dropDraft = () => { try { localStorage.removeItem(draftKey()); } catch (e) {} };

  // ---------- opening ----------
  fetch('/api/audits?fresh=' + Date.now(), { cache: 'no-store' }).then(r => r.json()).then(j => {
    listing = j.audits || []; const s = $('pick');
    s.replaceChildren(el('option', { value: '', text: 'Choose a published report…' }), ...listing.map(x => el('option', { value: x.file, text: x.name + (x.date ? ' · ' + x.date : '') + (x.kind ? ' · ' + x.kind : '') })));
    const want = new URLSearchParams(location.search).get('open'); if (want && listing.some(x => x.file === want)) { s.value = want; s.onchange(); }
  }).catch(() => { $('pick').replaceChildren(el('option', { value: '', text: 'The list couldn’t be loaded' })); });
  const leaveOk = () => !dirty || confirm('You have unsaved changes. A draft is kept on this device. Open another report anyway?');
  $('pick').onchange = async () => {
    const file = $('pick').value; if (!file || !leaveOk()) return; err('open-err'); say('status', 'Opening…');
    try { const r = await fetch('/audits/' + encodeURIComponent(file) + '?fresh=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(); await open(new Uint8Array(await r.arrayBuffer()), listing.find(x => x.file === file)); }
    catch (e) { say('status'); err('open-err', 'That PDF couldn’t be opened. Try again in a minute.'); }
  };
  $('own').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f || !leaveOk()) return; $('pick').value = ''; err('open-err'); say('status', 'Opening…'); await open(new Uint8Array(await f.arrayBuffer()), null); };

  async function open(bytes, entry) {
    current = entry || null; dirty = false; $('replace').hidden = true; $('editor').hidden = true; $('draft').hidden = true; err('err'); say('say');
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') { say('status'); return err('open-err', 'That file isn’t a PDF.'); }
    let p = null; try { p = await ApptoEditPack.read(bytes); } catch (e) { p = null; }
    if (!p) { say('status'); if (current) $('replace').hidden = false; else err('open-err', 'This PDF has no edit copy inside, so it can’t be edited here.'); return; }
    pack = p; const d = pack.data, det = d.details = d.details || {}; det.findings = det.findings || []; det.tests = det.tests || [];
    if (!det.project) det.project = d.name || '';
    Object.assign(L, { name: current ? current.name : det.project, kind: current && current.kind ? current.kind : 'Security review', date: current && current.date ? current.date : iso(d.now || Date.now()), network: current ? current.network || '' : det.network || '', address: current ? current.address || '' : '', bump: false });
    hist = []; fut = []; last = snap(); openF = new Set(); pickFor = -1; section = 'listing'; tools();
    $('save').textContent = current ? 'Save to the website' : 'Publish as a new audit';
    $('editor').hidden = false; draw(); say('status', 'Opened ' + (det.project || d.name));
    try {
      const raw = localStorage.getItem(draftKey()); const dr = raw && JSON.parse(raw);
      if (dr && dr.pack && dr.made === (pack.made || 0)) {
        const b = $('draft'); b.hidden = false;
        b.replaceChildren(el('b', { text: 'You have unsaved changes to this report from ' + new Date(dr.t).toLocaleString() + '.' }), el('div', { class: 'acts-row' },
          el('button', { type: 'button', class: 'btn gold small', id: 'draft-restore', text: 'Restore them', onclick: () => { hist.push(last); pack = dr.pack; Object.assign(L, dr.L); last = snap(); dirty = true; b.hidden = true; draw(); tools(); build(true); } }),
          el('button', { type: 'button', class: 'btn line small', text: 'Throw them away', onclick: () => { dropDraft(); b.hidden = true; } })));
      }
    } catch (e) {}
    build(true);
  }

  // ---------- small controls ----------
  const box = (value, long, onchange, attrs) => { const e = el(long ? 'textarea' : 'input', { rows: long ? 3 : null, ...(attrs || {}) }); e.value = value == null ? '' : String(value); e.addEventListener('input', () => { onchange(e.value); changed(); }); return e; };
  const field = (label, control, full) => { const id = control.id || 'f' + Math.random().toString(36).slice(2); if (/^(INPUT|TEXTAREA|SELECT)$/.test(control.tagName)) control.id = id; return el('div', { class: full ? 'full' : '' }, el('label', { for: control.id ? id : null, text: label }), control); };
  const check = (label, value, onchange) => { const id = 'c' + Math.random().toString(36).slice(2); const c = el('input', { type: 'checkbox', id }); c.checked = !!value; c.onchange = () => { onchange(c.checked); changed(true); }; return el('div', { class: 'full tick' }, c, el('label', { for: id, text: label })); };
  const select = (opts, value, onchange) => { const s = el('select', null, opts.map(([v, t]) => el('option', { value: v, text: t }))); s.value = value; s.onchange = () => { onchange(s.value); changed(true); }; return s; };
  const mini = (text, onclick, title) => el('button', { type: 'button', class: 'btn line small', text, title: title || text, 'aria-label': title || text, onclick });
  function listOf(label, arr, blank, drawItem) {
    const wrap = el('div', { class: 'full' }), list = el('div', { class: 'items' });
    const redraw = () => list.replaceChildren(...arr.map((item, i) => el('div', { class: 'item' }, drawItem(item, i), el('div', { class: 'ctl' }, i > 0 && mini('↑', () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; redraw(); changed(true); }, 'Move up'), mini('Remove', () => { arr.splice(i, 1); redraw(); changed(true); })))));
    redraw(); wrap.append(el('label', null, label), list, el('button', { type: 'button', class: 'link', text: 'Add', onclick: () => { arr.push(blank()); redraw(); changed(true); } })); return wrap;
  }
  function detField(det, k) {
    const label = LABEL[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
    if (BOOL.includes(k) || typeof det[k] === 'boolean') return check(label, det[k], x => { det[k] = x; });
    if (det[k] === undefined && LISTS.includes(k)) det[k] = [];
    const v = det[k];
    if (Array.isArray(v) && v.every(x => typeof x === 'string')) return listOf(label, v, () => '', (item, i) => box(item, true, x => { v[i] = x; }, { rows: 2, 'aria-label': label + ' ' + (i + 1) }));
    if (Array.isArray(v) && v.every(x => Array.isArray(x))) return listOf(label, v, () => ['', ''], row => el('div', { class: 'pair' }, row.map((c, j) => box(c, false, x => { row[j] = x; }))));
    if (v !== undefined && typeof v !== 'string' && typeof v !== 'number') return null;
    return field(label, box(v, LONG.has(k) || String(v || '').length > 70, x => { det[k] = x; }), true);
  }

  // ---------- drawing ----------
  function draw() {
    const det = pack.data.details, counts = { findings: det.findings.length, scanner: (pack.data.result.findings || []).length, tests: det.tests.length };
    $('secnav').replaceChildren(...SECTIONS.map(([k, t]) => el('button', { type: 'button', 'data-sec': k, 'aria-current': k === section ? 'true' : 'false', onclick: () => { section = k; draw(); } }, el('span', { text: t }), counts[k] !== undefined ? el('span', { class: 'n', text: String(counts[k]) }) : null)));
    const body = $('body'), d = pack.data;
    if (section === 'listing') body.replaceChildren(el('h2', { text: 'Website listing' }), el('p', { class: 'muted', text: 'How the report appears in the list on the website.' }), el('div', { class: 'fields' },
      field('Project name', box(L.name, false, x => { L.name = x; }, { maxlength: 80, id: 'l-name' }), true), field('Type', select([['Security review', 'Security review'], ['Security audit', 'Security audit'], ['Token audit', 'Token audit'], ['NFT audit', 'NFT audit'], ['Internal security audit', 'Internal security audit']], L.kind, x => { L.kind = x; })),
      field('Date', box(L.date, false, x => { L.date = x; }, { type: 'date' })), field('Network', box(L.network, false, x => { L.network = x; }, { maxlength: 40 })), field('Contract address', box(L.address, false, x => { L.address = x; }, { maxlength: 42, placeholder: 'Optional, 0x…', autocapitalize: 'off', spellcheck: 'false' })),
      check('When saving, raise the version (now ' + (det.version || '1.0') + ') and set the report date to today', L.bump, x => { L.bump = x; })));
    else if (section === 'cover') {
      if (!det.version) det.version = '1.0';
      body.replaceChildren(el('h2', { text: 'Cover and details' }), el('div', { class: 'fields' },
        field('Report date', box(iso(d.now || Date.now()), false, v => { if (/^\d{4}-\d\d-\d\d$/.test(v)) { d.now = Date.parse(v + 'T' + new Date(d.now || Date.now()).toISOString().slice(11)); } }, { type: 'date' })),
        ...COVER_KEYS.filter(k => k in det).map(k => detField(det, k))),
        el('h2', { text: 'Who did this work and approval' }), el('p', { class: 'muted', text: 'Never type a name, qualification or approval that is not real. Leave a box empty and the report says so honestly.' }), el('div', { class: 'fields' }, ...['status', 'auditors', 'auditorQuals', 'kindOfWork', 'approvedBy'].map(k => { if (!(k in det)) det[k] = ''; return detField(det, k); })));
    }
    else if (section === 'text') {
      const extra = Object.keys(det).filter(k => typeof det[k] === 'string' && ![...TEXT_KEYS, ...COVER_KEYS, ...SCOPE_KEYS].includes(k));
      body.replaceChildren(el('h2', { text: 'Summary and text' }), el('p', { class: 'muted', text: 'The written parts of the report. Leave a box empty to remove that text.' }), el('div', { class: 'fields' }, ...[...TEXT_KEYS.filter(k => k in det || k === 'summary' || k === 'about'), ...extra].map(k => detField(det, k))));
    }
    else if (section === 'scope') body.replaceChildren(el('h2', { text: 'Scope and work' }), el('div', { class: 'fields' }, ...SCOPE_KEYS.map(k => detField(det, k))));
    else if (section === 'findings') drawFindings(body, det);
    else if (section === 'scanner') drawScanner(body);
    else if (section === 'tests') drawTests(body, det);
    if ($('find').value) mark();
  }

  // ---------- findings ----------
  function renumber(list) { const pre = (list.find(f => /^[A-Z0-9]+-\d+$/.test(f.num || '')) || {}).num; const p = pre ? pre.split('-')[0] : 'AP'; list.forEach((f, i) => { f.num = p + '-' + String(i + 1).padStart(2, '0'); }); }
  const moveOpen = (a, b) => { const s = new Set(); openF.forEach(i => s.add(i === a ? b : i === b ? a : i)); openF = s; if (pickFor === a) pickFor = b; else if (pickFor === b) pickFor = a; };
  function drawFindings(body, det) {
    const list = det.findings, files = pack.data.files.map(f => f.name);
    const lib = select([['', 'Start from a scanner check…'], ...LIB.map(x => [x.id, (SEVN[x.sev] || x.sev) + ' · ' + x.title])], '', id => { if (!id) return; const x = LIBID[id]; list.push({ num: '', sev: x.sev, title: x.title, where: '', file: files[0] || '', lines: [], note: '', why: x.why || '', fix: x.fix || '', state: 'Open', rule: x.id }); renumber(list); openF.add(list.length - 1); draw(); });
    lib.id = 'from-check'; lib.setAttribute('aria-label', 'Start a finding from a scanner check');
    body.replaceChildren(el('div', { class: 'fhead' }, el('h2', { text: 'Findings' }), el('div', { class: 'ctl' }, mini('Expand all', () => { list.forEach((_, i) => openF.add(i)); draw(); }), mini('Collapse all', () => { openF.clear(); pickFor = -1; draw(); }), mini('Sort by harm', () => { const R = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }; list.sort((a, b) => (R[a.sev] ?? 5) - (R[b.sev] ?? 5)); renumber(list); openF.clear(); pickFor = -1; draw(); changed(true); }), mini('Renumber', () => { renumber(list); draw(); changed(true); }))),
      el('p', { class: 'muted', text: 'Written by the reviewer. Change the harm or status and the score updates in the preview.' }),
      el('div', { class: 'addrow' }, mini('Add a blank finding', () => { list.push({ num: '', sev: 'medium', title: '', where: '', file: files[0] || '', lines: [], note: '', why: '', fix: '', state: 'Open' }); renumber(list); openF.add(list.length - 1); draw(); changed(true); }), lib),
      ...(list.length ? list.map((f, i) => findingBox(list, f, i, files)) : [el('p', { class: 'muted', text: 'No findings yet.' })]));
  }
  function findingBox(list, f, i, files) {
    const open = openF.has(i), toggle = () => { open ? openF.delete(i) : openF.add(i); draw(); };
    const head = el('div', { class: 'fhead' }, el('b', { onclick: toggle, tabindex: '0', role: 'button', 'aria-expanded': String(open), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } }, el('span', { class: 'badge-sev ' + (f.sev || 'info'), text: SEVN[f.sev] || f.sev || '' }), (f.num ? f.num + ' ' : '') + (f.title || 'New finding'), el('span', { class: 'muted', text: ' · ' + (STATES.includes(f.state) ? f.state : 'Open') })),
      el('div', { class: 'ctl' }, i > 0 && mini('↑', () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; moveOpen(i, i - 1); renumber(list); draw(); changed(true); }, 'Move up'), i < list.length - 1 && mini('↓', () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; moveOpen(i, i + 1); renumber(list); draw(); changed(true); }, 'Move down'),
        mini('Duplicate', () => { list.splice(i + 1, 0, clone(f)); renumber(list); openF = new Set([i + 1]); pickFor = -1; draw(); changed(true); }),
        mini('Delete', () => { if (confirm('Delete “' + (f.title || 'this finding') + '” from the report?')) { list.splice(i, 1); renumber(list); openF.clear(); pickFor = -1; draw(); changed(true); } })));
    const wrap = el('div', { class: 'fbox open-' + open, 'data-i': String(i) }, head);
    if (!open) return wrap;
    const keys = ['num', 'title', 'where', 'cat', 'ref', 'note', 'why', 'fix', 'fixed', 'checked', 'reason'].filter(k => k in f || ['title', 'where', 'note', 'why', 'fix'].includes(k) || (k === 'reason' && f.state === 'Not a problem') || ((k === 'fixed' || k === 'checked') && f.state === 'Fixed'));
    const lines = box((f.lines || []).join(', '), false, x => { f.lines = x.split(/[^\d]+/).filter(Boolean).map(Number).slice(0, 30); }, { 'aria-label': 'Line numbers', class: 'lines' });
    wrap.append(el('div', { class: 'fields' },
      field('Harm', select(SEVS, f.sev || 'medium', x => { f.sev = x; draw(); })), field('Status', select(STATES.map(v => [v, v]), STATES.includes(f.state) ? f.state : 'Open', x => { f.state = x; draw(); })),
      ...keys.map(k => field(FLABEL[k] || k, box(f[k], LONG.has(k), x => { f[k] = x; }, { 'data-k': k }), LONG.has(k) || k === 'title' || k === 'where')),
      files.length ? field('File', select(files.map(n => [n, n]), f.file || files[0], x => { f.file = x; f.lines = []; draw(); })) : null,
      el('div', null, el('label', { text: 'Lines in the code' }), el('div', { class: 'acts-row' }, lines, files.length ? mini(pickFor === i ? 'Hide the code' : 'Pick lines', () => { pickFor = pickFor === i ? -1 : i; draw(); }) : null))));
    if (pickFor === i) wrap.append(codePicker(f));
    return wrap;
  }
  function codePicker(f) {
    const file = pack.data.files.find(x => x.name === f.file) || pack.data.files[0]; if (!file) return el('p', { class: 'muted', text: 'No code is kept for this report.' });
    if (!f.file) f.file = file.name;
    const rows = file.text.split(/\r?\n/), on = new Set(f.lines || []), out = el('div', { class: 'code', role: 'group', 'aria-label': 'Lines of ' + file.name });
    let gap = false;
    rows.forEach((t, i) => {
      const n = i + 1; if (!t.trim() && file.sha && !on.has(n)) { if (!gap) out.append(el('div', { class: 'gap', text: '…' })); gap = true; return; } gap = false;
      out.append(el('button', { type: 'button', 'data-line': String(n), class: on.has(n) ? 'on' : '', 'aria-pressed': on.has(n) ? 'true' : 'false', onclick: () => { on.has(n) ? on.delete(n) : on.add(n); f.lines = [...on].sort((a, b) => a - b).slice(0, 30); changed(true); draw(); } }, el('span', { text: String(n) }), el('span', { text: t || ' ' })));
    });
    requestAnimationFrame(() => { const first = out.querySelector('.on'); if (first) out.scrollTop = first.offsetTop - 60; });
    return el('div', null, el('p', { class: 'muted', text: 'Tap lines to add or remove them. ' + (file.sha ? 'Only the lines near findings are kept in this report. ' : '') + 'The report shows the code around them.' }), out);
  }

  // ---------- scanner results ----------
  function drawScanner(body) {
    const list = pack.data.result.findings || [], map = [['', 'Open'], ['fixed', 'Fixed'], ['accepted', 'Accepted'], ['dismissed', 'Not a problem']];
    body.replaceChildren(el('h2', { text: 'Scanner results' }), el('p', { class: 'muted', text: 'What the scanner found. Change the status, or say why something is not a problem.' }),
      ...(list.length ? list.map(f => {
        const x = LIBID[f.id] || { title: f.title || f.id, reasons: [] }, reason = box(f.reason, true, v => { f.reason = v; });
        return el('div', { class: 'fbox' }, el('div', { class: 'fhead' }, el('b', null, el('span', { class: 'badge-sev ' + f.sev, text: SEVN[f.sev] || f.sev }), x.title), el('span', { class: 'muted', text: [f.contract || f.file, f.line ? 'line ' + f.line : ''].filter(Boolean).join(', ') })),
          el('div', { class: 'fields' }, field('Status', select(map, map.some(m => m[0] === (f.state || '')) ? f.state || '' : '', v => { f.state = v; draw(); })), field('Why it is not a problem, or a status note', reason, true),
            (x.reasons || []).length ? el('div', { class: 'full chips' }, ...x.reasons.map(t => mini(t, () => { f.reason = t; if (!f.state) f.state = 'dismissed'; draw(); changed(true); }))) : null));
      }) : [el('p', { class: 'muted', text: 'The scanner found nothing in this report.' })]));
  }

  // ---------- tests ----------
  function drawTests(body, det) {
    const list = det.tests, RES = ['Passed', 'Reproduced', 'Failed', 'Not run'];
    const rows = list.map((t, i) => el('div', { class: 'trow' }, box(t.name, false, x => { t.name = x; }, { 'aria-label': 'Test ' + (i + 1) }), select(RES.map(v => [v, v]), RES.includes(t.result) ? t.result : 'Passed', x => { t.result = x; }), box(t.note, false, x => { t.note = x; }, { placeholder: 'Detail', 'aria-label': 'Detail of test ' + (i + 1) }),
      el('div', { class: 'ctl' }, i > 0 && mini('↑', () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); changed(true); }, 'Move up'), mini('Remove', () => { list.splice(i, 1); draw(); changed(true); }))));
    body.replaceChildren(el('h2', { text: 'Tests' }), el('p', { class: 'muted', text: 'Tests listed in the report. Only list tests that were really run. Use “Reproduced” for a test that shows a problem from a finding really happens.' }), el('div', { class: 'fields' }, field('Note on the tests', box(det.testNote, true, x => { det.testNote = x; }), true)),
      ...(list.length ? [el('div', { class: 'trow muted' }, el('b', { text: 'Test' }), el('b', { text: 'Result' }), el('b', { text: 'Detail' }), el('span')), ...rows] : [el('p', { class: 'muted', text: 'No tests are listed.' })]),
      el('div', { class: 'addrow' }, mini('Add a test', () => { list.push({ name: '', result: 'Passed', note: '' }); draw(); changed(true); })));
  }

  // ---------- find and replace ----------
  function mark() { const q = $('find').value.trim().toLowerCase(); document.querySelectorAll('#body input, #body textarea').forEach(e => e.classList.toggle('hit', !!q && String(e.value).toLowerCase().includes(q))); }
  $('find').addEventListener('input', mark);
  $('do-repl').onclick = () => {
    const q = $('find').value; if (!q || !pack) return; const r = $('repl').value; let n = 0;
    const sw = s => { n += s.split(q).length - 1; return s.split(q).join(r); };
    const walk = o => { if (Array.isArray(o)) return o.map(walk); if (o && typeof o === 'object') { for (const k of Object.keys(o)) o[k] = walk(o[k]); return o; } return typeof o === 'string' && o.includes(q) ? sw(o) : o; };
    walk(pack.data.details); (pack.data.result.findings || []).forEach(f => { if (typeof f.reason === 'string' && f.reason.includes(q)) f.reason = sw(f.reason); });
    for (const k of ['name', 'network']) if (L[k].includes(q)) L[k] = sw(L[k]);
    say('say', n ? 'Replaced ' + n + (n === 1 ? ' time.' : ' times.') : 'That text was not found.'); if (n) { draw(); changed(true); }
  };

  // ---------- building ----------
  const blobUrl = r => URL.createObjectURL(new Blob([r.bytes], { type: 'application/pdf' }));
  let lastUrl = '', building = 0;
  async function build(quiet) {
    if (!pack) return null; if (!quiet) { err('err'); say('say', 'Building the PDF…'); }
    if (!pack.data.details.findings.every(f => f.title && f.title.trim())) { const m = 'Every finding needs a title. Add one, or delete the empty finding.'; if (quiet) say('say', m); else { say('say'); err('err', m); } return null; }
    const me = ++building;
    try {
      const r = await ApptoEditPack.rebuild(clone(pack), ApptoReport, ApptoEngine, [ApptoLibrary, ApptoAppLibrary]); if (me !== building && quiet) return r;
      if (getComputedStyle($('frame')).display !== 'none') { if (lastUrl) URL.revokeObjectURL(lastUrl); lastUrl = blobUrl(r); $('frame').src = lastUrl + '#view=FitH'; }
      const o = r.open || {};
      $('sum').replaceChildren(el('div', { class: 'fhead' }, el('div', null, el('div', { class: 'score', id: 'sum-score', text: r.score === null || r.score === undefined ? '—' : String(r.score) }), el('div', { class: 'muted', text: 'score out of 100 · ' + r.pages + ' pages' })), el('div', { class: 'muted', text: 'Built ' + new Date().toLocaleTimeString() })),
        el('div', { class: 'row' }, ...['critical', 'high', 'medium', 'low', 'info'].map(k => el('span', { class: 'pill ' + k, text: (SEVN[k] || k) + ' ' + (o[k] || 0) + ' open' }))));
      if (!quiet) say('say', 'Built: ' + r.pages + ' pages' + (r.score !== null ? ', score ' + r.score : '') + '.'); else if (/needs a title/.test($('say').textContent)) say('say');
      return r;
    } catch (e) { say('say'); err('err', 'The PDF couldn’t be built: ' + (e.message || e)); return null; }
  }
  $('live').onchange = () => { if ($('live').checked) build(true); };
  $('preview').onclick = async () => { const w = window.open('', '_blank'); const r = await build(); if (!r) { if (w) w.close(); return; } const u = blobUrl(r); if (w) w.location = u; else location.href = u; };
  $('download').onclick = async () => { const r = await build(); if (!r) return; const a = el('a', { href: blobUrl(r), download: current ? current.file : r.filename }); document.body.append(a); a.click(); a.remove(); };

  // ---------- saving ----------
  const b64 = bytes => { let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(bin); };
  function details() {
    const name = L.name.trim(), date = L.date, address = L.address.trim();
    if (!name) throw new Error('Type the project name in the Website listing section.');
    if (!/^20\d\d-\d\d-\d\d$/.test(date)) throw new Error('Choose a date in the Website listing section.');
    if (address && !/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('A contract address starts with 0x and has 42 characters. Leave it empty if there isn’t one.');
    return { name, kind: L.kind, date, network: L.network.trim(), address };
  }
  async function send(body) {
    let r; try { r = await fetch('/api/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('No connection. Check your internet and try again.'); }
    const j = await r.json().catch(() => null); if (r.ok) return j;
    throw new Error(r.status === 404 && j && j.error === 'not_found' ? (body.update ? 'That report is no longer on the website, or you’ve been signed out. Reload the page.' : 'You’ve been signed out. Reload the page and sign in again.') : r.status === 413 ? 'The PDF is too large.' : r.status === 429 ? 'Too many saves in the last hour. Wait a while, then try again.' : j && j.error === 'not_configured' ? 'Saving isn’t switched on yet. Add GITHUB_TOKEN and GITHUB_REPO in Vercel.' : j && j.error === 'no_access' ? 'GitHub refused the token. Check GITHUB_TOKEN in Vercel.' : 'It couldn’t be saved. Try again in a minute.');
  }
  $('save').onclick = async () => {
    const btn = $('save'); err('err'); let d; try { d = details(); } catch (e) { return err('err', e.message); }
    if (!confirm(current ? 'Replace “' + current.name + '” on the website with this corrected PDF?' : 'Publish this PDF on the website as a new audit?')) return;
    const det = pack.data.details, before = snap();
    if (L.bump) { const v = String(det.version || '1.0').split('.').map(Number); det.version = (v[0] || 1) + '.' + ((v[1] || 0) + 1); pack.data.now = Date.now(); d.date = iso(pack.data.now); }
    const r = await build(); if (!r) { const o = JSON.parse(before); pack = o.pack; return; }
    btn.disabled = true; const was = btn.textContent; btn.textContent = 'Saving…';
    try {
      const j = await send(current ? { update: current.file, ...d, pdf: b64(r.bytes) } : { ...d, pdf: b64(r.bytes) });
      dropDraft(); if (!current && j && j.file) current = { file: j.file, ...d }; L.date = d.date; L.bump = false; dirty = false; hist = []; fut = []; last = snap(); tools();
      say('say', 'Saved. The website shows the corrected PDF in about a minute.'); say('status', 'Saved'); btn.textContent = 'Save to the website'; draw();
    } catch (e) { const o = JSON.parse(before); pack = o.pack; err('err', e.message); btn.textContent = was; }
    btn.disabled = false;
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
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
})();
