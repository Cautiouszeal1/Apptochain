/* Apptochain website: the list of published audits.
   To change where "Telegram" buttons lead, change this one line. */
const TELEGRAM = 'apptochain';

{
  const $ = id => document.getElementById(id);
  document.querySelectorAll('[data-telegram]').forEach(a => { a.href = 'https://t.me/' + TELEGRAM; });
  document.querySelectorAll('[data-handle]').forEach(s => { s.textContent = 't.me/' + TELEGRAM; });

  // Names and details come from files, so they are only ever written as text
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const day = d => { const t = new Date(d + 'T12:00:00'); return isNaN(t) ? '' : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
  const LOGO = '<svg viewBox="430 218 1110 1110" aria-hidden="true"><rect x="430" y="218" width="1110" height="1110" rx="270" fill="#14161a"/><path d="M1285 630V478Q1285 467 1272 466C1130 452 1045 433 975 386Q970 382 965 386C895 433 810 452 664 466Q651 467 651 480V690C651 940 800 1070 962 1159Q970 1166 978 1159C1120 1085 1220 980 1262 861" stroke="#fff" stroke-width="46" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M935 533H1003L1128 850L1298 669L1331 692L1114 929H1101L1049 810H892L847 929H779ZM970 608L912 758H1028Z" fill="#f3ba2f" stroke="#f3ba2f" stroke-width="10" fill-rule="evenodd"/></svg>';
  let audits = [];

  function cover(a) {
    const c = el('a', 'cover'); c.href = a.link; c.target = '_blank'; c.rel = 'noopener'; c.tabIndex = -1; c.setAttribute('aria-hidden', 'true');
    c.innerHTML = LOGO; c.append(el('b', '', a.name), el('span', '', a.kind || 'Audit')); return c;
  }
  // A card only says which audit it is. The results stay inside the PDF.
  function item(a) {
    const li = el('li'), box = el('div'); li.append(cover(a), box);
    box.append(el('h3', '', a.name), el('p', 'soft', [a.kind, a.network, a.date && day(a.date)].filter(Boolean).join(', ')));
    if (a.address) box.append(el('p', 'mono soft', a.address));
    const b = el('a', 'btn', 'Open the PDF'); b.href = a.link; b.target = '_blank'; b.rel = 'noopener'; b.setAttribute('aria-label', 'Open the audit of ' + a.name + ' (PDF)'); box.append(b);
    return li;
  }
  function draw(q) {
    $('audits').classList.toggle('bare', !audits.length);
    const box = $('list'), want = (q || '').trim().toLowerCase(), hit = audits.filter(a => !want || (a.name + ' ' + a.address + ' ' + a.kind + ' ' + a.network).toLowerCase().includes(want)); box.textContent = '';
    const shelf = rows => { const ul = el('ul', 'shelf'); rows.forEach(a => ul.append(item(a))); box.append(ul); }, open = a => /^open-source review$/i.test(a.kind);
    if (hit.length) {
      const asked = hit.filter(a => !open(a)), own = hit.filter(open); if (asked.length) shelf(asked);
      // Projects that never asked us are kept apart, so nobody takes them for clients
      if (own.length) { const h = el('div', 'own'); h.append(el('h3', '', 'Open-source reviews'), el('p', 'soft', 'We chose these well-known projects and checked their public code ourselves. They are not our clients. They did not ask for, pay for or approve these reviews.')); box.append(h); shelf(own); }
      return;
    }
    if (want) { box.append(el('p', '', 'No published audit matches that. Check the spelling, or ask us on Telegram.')); return; }
    const none = el('div', 'none'), words = el('div'); none.append(el('div', 'cover'), words);
    words.append(el('h3', '', 'No audits published yet'), el('p', '', 'When a client agrees to share their report, the full PDF appears here for anyone to read.')); box.append(none);
  }
  async function load() {
    try {
      const r = await fetch('/api/audits'); if (!r.ok) throw new Error(r.status);
      audits = (await r.json()).audits.map(a => ({ ...a, link: '/audits/' + encodeURIComponent(a.file) })); $('find').hidden = audits.length < 4; draw();
    } catch (e) { $('list').textContent = ''; $('list').append(el('p', '', 'The list couldn’t be loaded. Refresh the page to try again.')); }
  }
  $('search').oninput = e => draw(e.target.value);
  load();
}
