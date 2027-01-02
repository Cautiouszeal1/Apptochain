/* Apptochain private dashboard: upload finished audits and manage the published list.
   Everything shown is built with text nodes, so nothing from a file name or the list can run as code. */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const today = () => new Date().toISOString().slice(0, 10);
  const day = d => { try { return new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return d; } };
  const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' kB';
  const MAX = 3 * 1024 * 1024;
  let canPublish = false, items = [], waiting = new Map(), chosen = null;

  // ---------- setup status ----------
  fetch('/api/gate?file=status', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(j => {
    canPublish = !!(j && j.publish);
    if (!j) { location.reload(); return; }
    if (!canPublish) {
      const b = $('setup'); b.hidden = false; b.replaceChildren(el('b', null, 'Uploading isn’t switched on yet'), el('span', null, 'Add these two settings in Vercel, under Settings, Environment Variables, then redeploy:'));
      const ol = el('ol'); [['GITHUB_TOKEN', ' a GitHub fine-grained token that can change Contents of the Apptochain project only'], ['GITHUB_REPO', ' Cautiouszeal1/Apptochain']].forEach(([k, v]) => { const li = el('li'); li.append(el('code', null, k), v); ol.append(li); }); b.append(ol);
      $('go').disabled = true;
    }
  }).catch(() => {});

  // ---------- the list ----------
  const load = async () => {
    try {
      const r = await fetch('/api/audits?fresh=' + Date.now(), { cache: 'no-store' }); const j = await r.json(); items = j.audits || [];
      for (const f of [...waiting.keys()]) if (items.some(x => x.file === f)) waiting.delete(f);
      draw();
    } catch { $('list').replaceChildren(el('li', 'empty', 'The list couldn’t be loaded. Try Refresh.')); }
  };
  const kinds = () => { const k = [...new Set(items.map(x => x.kind).filter(Boolean))].sort(), s = $('fk'), cur = s.value; s.replaceChildren(el('option', null, 'All types')); s.firstChild.value = ''; k.forEach(v => { const o = el('option', null, v); o.value = v; s.append(o); }); s.value = k.includes(cur) ? cur : ''; };
  function draw() {
    const now = today().slice(0, 7), isReview = x => /review/i.test(x.kind);
    $('s-total').textContent = items.length; $('s-month').textContent = items.filter(x => (x.date || '').startsWith(now)).length;
    $('s-review').textContent = items.filter(isReview).length; $('s-audit').textContent = items.filter(x => !isReview(x)).length;
    kinds();
    const q = $('q').value.trim().toLowerCase(), k = $('fk').value;
    const pend = [...waiting.values()].filter(w => !items.some(x => x.file === w.file));
    const rows = [...pend.map(x => ({ ...x, pending: true })), ...items].filter(x => (!q || x.name.toLowerCase().includes(q)) && (!k || x.kind === k));
    const list = $('list');
    if (!rows.length) { list.replaceChildren(el('li', 'empty', items.length ? 'Nothing matches.' : 'No audits yet. Your first upload will appear here.')); return; }
    list.replaceChildren(...rows.map(x => {
      const li = el('li'), nm = el('div', 'nm', x.name); nm.append(el('span', 'badge' + (x.pending ? ' wait' : ''), x.pending ? 'Going live…' : 'Live'));
      const meta = el('div', 'meta', [x.kind, x.date && day(x.date), x.network].filter(Boolean).join(' · '));
      const acts = el('div', 'acts');
      if (!x.pending) { const a = el('a', null, 'Open'); a.href = '/audits/' + encodeURIComponent(x.file); a.target = '_blank'; a.rel = 'noopener'; acts.append(a); }
      if (!x.pending) { const ed = el('a', null, 'Edit'); ed.href = document.body.dataset.base + '?view=edit&open=' + encodeURIComponent(x.file); acts.append(ed); }
      if (!x.pending && canPublish) { const d = el('button', 'link', 'Take down'); d.type = 'button'; d.onclick = () => takeDown(x, d); acts.append(d); }
      li.append(nm, acts, meta); return li;
    }));
  }
  $('q').oninput = draw; $('fk').onchange = draw; $('refresh').onclick = load;

  // ---------- choosing a file ----------
  const err = m => { $('err').textContent = m; $('err').hidden = !m; };
  async function pick(f) {
    err(''); $('say').textContent = '';
    if (!f) { chosen = null; $('chosen').hidden = true; $('drop').hidden = false; $('file').value = ''; return; }
    if (f.size > MAX) return err('That PDF is ' + size(f.size) + '. The limit is 3 MB. Make it smaller, then try again.');
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') return err('That file isn’t a PDF.');
    chosen = { name: f.name, bytes };
    $('c-name').textContent = f.name; $('c-size').textContent = size(f.size); $('chosen').hidden = false; $('drop').hidden = true;
    if (!$('name').value) $('name').value = f.name.replace(/\.pdf$/i, '').replace(/[-_]*(security[-_ ]?)?(review|audit)[-_]*/ig, ' ').replace(/[-_]*20\d\d-?\d\d-?\d\d/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    const d = /(20\d\d)-?(\d\d)-?(\d\d)/.exec(f.name); if (d) $('date').value = d[1] + '-' + d[2] + '-' + d[3];
    if (/review/i.test(f.name)) $('kind').value = 'Security review'; else if (/internal/i.test(f.name)) $('kind').value = 'Internal security audit'; else if (/nft/i.test(f.name)) $('kind').value = 'NFT audit'; else if (/token/i.test(f.name)) $('kind').value = 'Token audit'; else if (/audit/i.test(f.name)) $('kind').value = 'Security audit';
  }
  $('file').onchange = e => pick(e.target.files[0]);
  $('c-clear').onclick = () => pick(null);
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) pick(f); });
  $('date').value = today();

  // ---------- publishing ----------
  async function send(body) {
    let r; try { r = await fetch('/api/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('No connection. Check your internet and try again.'); }
    const j = await r.json().catch(() => null); if (r.ok) return j;
    throw new Error(r.status === 404 && j && j.error === 'not_found' ? 'You’ve been signed out. Reload the page and sign in again.' : r.status === 413 ? 'That PDF is too large.' : r.status === 429 ? 'Too many uploads in the last hour. Wait a while, then try again.' : j && j.error === 'no_access' ? 'GitHub refused the token. Check that GITHUB_TOKEN can change Contents in the Apptochain project.' : j && j.error === 'not_configured' ? 'Uploading isn’t switched on yet. See the note at the top.' : 'It couldn’t be published. Try again in a minute.');
  }
  $('up').onsubmit = async e => {
    e.preventDefault(); err('');
    const name = $('name').value.trim(), date = $('date').value, address = $('address').value.trim();
    if (!chosen) return err('Choose a PDF first.');
    if (!name) return err('Type the project name.');
    if (!/^20\d\d-\d\d-\d\d$/.test(date)) return err('Choose a date.');
    if (address && !/^0x[0-9a-fA-F]{40}$/.test(address)) return err('A contract address starts with 0x and has 42 characters. Leave it empty if there isn’t one.');
    if (!$('ok').checked) return err('Tick the box to confirm the PDF is ready.');
    const b = $('go'); b.disabled = true; b.textContent = 'Publishing…';
    try {
      let bin = ''; for (let i = 0; i < chosen.bytes.length; i += 8192) bin += String.fromCharCode(...chosen.bytes.subarray(i, i + 8192));
      const j = await send({ name, kind: $('kind').value, date, network: $('network').value, address, pdf: btoa(bin) });
      waiting.set(j.file, { file: j.file, name, kind: $('kind').value, date, network: $('network').value });
      $('say').textContent = 'Published. It will be live on the website in about a minute.';
      pick(null); $('name').value = ''; $('address').value = ''; $('network').value = ''; $('ok').checked = false; $('date').value = today();
      draw(); watch();
    } catch (x) { err(x.message); }
    b.disabled = !canPublish; b.textContent = 'Publish to the website';
  };
  async function takeDown(x, btn) {
    if (!confirm('Take “' + x.name + '” off the website? The PDF will be deleted from the site.')) return;
    btn.disabled = true; btn.textContent = 'Taking down…';
    try { await send({ remove: x.file }); items = items.filter(y => y.file !== x.file); draw(); $('say').textContent = 'Taken down. The website updates in about a minute.'; setTimeout(load, 90000); } catch (e) { btn.disabled = false; btn.textContent = 'Take down'; err(e.message); }
  }
  let timer = null;
  function watch() { if (timer) return; let n = 0; timer = setInterval(async () => { n++; await load(); if (!waiting.size || n > 16) { clearInterval(timer); timer = null; if (waiting.size) $('say').textContent = 'Still updating. Press Refresh in a minute.'; } }, 15000); }
  load();
})();
