/* Apptochain website: the list of published audits.
   To change where "Telegram" buttons lead, change this one line. */
const TELEGRAM = 'apptochain';

{
  const $ = id => document.getElementById(id), preview = typeof window.claude !== 'undefined'; // the copy on claude.ai has no server
  document.querySelectorAll('[data-telegram]').forEach(a => { a.href = 'https://t.me/' + TELEGRAM; });
  document.querySelectorAll('[data-handle]').forEach(s => { s.textContent = 't.me/' + TELEGRAM; });

  // Names and details come from files, so they are only ever written as text
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const day = d => { const t = new Date(d + 'T12:00:00'); return isNaN(t) ? '' : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#14161a"/><path d="M9 22 16 8l7 14M11.5 17h9" stroke="#f3ba2f" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let audits = [];

  function cover(a) {
    const c = el('a', 'cover'); c.href = a.link; c.target = '_blank'; c.rel = 'noopener'; c.tabIndex = -1; c.setAttribute('aria-hidden', 'true');
    c.innerHTML = LOGO; c.append(el('b', '', a.name), el('span', '', a.kind || 'Audit')); return c;
  }
  function item(a) {
    const li = el('li'), box = el('div'); li.append(cover(a), box);
    box.append(el('h3', '', a.name), el('p', 'soft', [a.kind, a.network, a.date && day(a.date)].filter(Boolean).join(', ')));
    if (a.summary) box.append(el('p', '', a.summary));
    if (a.open) {
      const p = el('p', 'left'), list = ['critical', 'high', 'medium', 'low'].filter(k => a.open[k]);
      p.append(el('span', 'soft', 'Open problems:')); if (list.length) list.forEach(k => p.append(el('b', k, a.open[k] + ' ' + k))); else p.append(el('b', '', 'none')); box.append(p);
    }
    if (a.reviewer) box.append(el('p', 'soft', 'Reviewed by ' + a.reviewer));
    if (a.address) box.append(el('p', 'mono soft', a.address));
    const b = el('a', 'btn', 'Open the PDF'); b.href = a.link; b.target = '_blank'; b.rel = 'noopener'; b.setAttribute('aria-label', 'Open the audit of ' + a.name + ' (PDF)'); box.append(b);
    return li;
  }
  function draw(q) {
    $('audits').classList.toggle('bare', !audits.length);
    const box = $('list'), want = (q || '').trim().toLowerCase(), hit = audits.filter(a => !want || (a.name + ' ' + a.address + ' ' + a.kind + ' ' + a.network).toLowerCase().includes(want)); box.textContent = '';
    if (hit.length) { const ul = el('ul', 'shelf'); hit.forEach(a => ul.append(item(a))); box.append(ul); return; }
    if (want) { box.append(el('p', '', 'No published audit matches that. Check the spelling, or ask us on Telegram.')); return; }
    const none = el('div', 'none'), words = el('div'); none.append(el('div', 'cover'), words);
    words.append(el('h3', '', 'No audits published yet'), el('p', '', 'When a client agrees to share their report, the full PDF appears here for anyone to read.')); box.append(none);
  }
  async function load() {
    if (preview) return draw();
    try {
      const r = await fetch('/api/audits'); if (!r.ok) throw new Error(r.status);
      audits = (await r.json()).audits.map(a => ({ ...a, link: '/audits/' + encodeURIComponent(a.file) })); $('find').hidden = audits.length < 4; draw();
    } catch (e) { $('list').textContent = ''; $('list').append(el('p', '', 'The list couldn’t be loaded. Refresh the page to try again.')); }
  }
  $('search').oninput = e => draw(e.target.value);
  if (preview) document.querySelectorAll('[data-pdf]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); const s = $('pdf-say'); s.hidden = false; s.textContent = 'This preview can’t open PDFs. The button works on the live website.'; s.scrollIntoView({ block: 'center' }); }));
  load();
}
