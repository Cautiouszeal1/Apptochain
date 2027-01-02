/* Apptochain audit documents, as PDF.
   build(data) writes one of two reports: kind 'token' for a single token, kind 'full' for a whole project.
   Every statement comes from a check that ran or from something the reviewer typed in. What did not run is said to have not run. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./pdf.js'));
  else root.ApptoReport = make(root.ApptoPDF);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const SEV = ['critical', 'high', 'medium', 'low', 'info'], NAME = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Note' };
  const COLOR = { critical: '#ab0020', high: '#b53a06', medium: '#7d5800', low: '#1a5d9e', info: '#525964' };
  const SITE = 'https://t.me/apptochain';
  const many = (n, one, more) => n + ' ' + (n === 1 ? one : more || one + 's');
  const words = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || String(n);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const join = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const when = t => { const d = new Date(t); return day(t) + ', ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' UTC'; };
  const group = s => String(s).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const m = t => ({ t, m: true }), b = t => ({ t, b: true });

  // One file: its own SHA-256. Several: the SHA-256 of the list "fingerprint  name", sorted by name.
  // A file brought back from a report's edit copy carries its original fingerprint as f.sha, because most of its lines were left out.
  async function fingerprint(files) {
    if (files.length === 1) return files[0].sha || sha(files[0].text);
    const rows = await Promise.all(files.map(async f => [f.name, f.sha || await sha(f.text)]));
    return sha(rows.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(r => r[1] + '  ' + r[0] + '\n').join(''));
  }
  async function sha(text) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''); }

  /* What the product is made of: contracts worth describing, newest parts first */
  function mainOf(contracts) {
    const real = contracts.filter(c => c.traits), used = new Set(real.flatMap(c => c.bases)), tops = real.filter(c => !used.has(c.name));
    return tops.filter(c => c.traits.token).pop() || tops.pop() || real.pop() || null;
  }

  const POWERS = [
    ['mint', 'Create new tokens', 'More tokens make each existing one worth less.'], ['balances', 'Rewrite wallet balances', 'Holdings could be wiped out or invented.'],
    ['fees', 'Change fees', 'High fees can make selling pointless.'], ['trading', 'Switch trading on or off', 'Closing trading traps holders.'],
    ['blocklist', 'Block chosen wallets', 'A blocked holder may be unable to sell.'], ['limits', 'Change trading limits', 'Tiny limits have the same effect as closing trading.'],
    ['pause', 'Pause the contract', 'Normal use stops until it is switched back on.'], ['withdraw', 'Take money the contract holds', 'Coins or tokens can be moved out.'],
    ['upgrade', 'Replace the code', 'Every other answer in this report could change.'], ['anything', 'Make the contract call anything', 'The contract’s own funds and approvals can be used.'],
    ['destroy', 'Destroy the contract', 'The code and the money it holds could go.'], ['ownership', 'Hand over or give up ownership', 'All owner powers move with it.']
  ];

  const fnCount = c => { const b = c.functions.filter(f => f.body), inside = b.filter(f => f.who === 'Inside only'), ctor = b.some(f => f.name === 'constructor'); return { total: b.length, ctor, inside: inside.length, insideNames: inside.map(f => f.name), out: b.filter(f => f.who !== 'Inside only' && f.name !== 'constructor').length }; };
  function drawLogo(d) { d.rect(48, 52, 34, 34, P.INK); const at = r => r.map(p => [48 + p[0] * .034, 52 + p[1] * .034]); d.path(at([[770,371],[770,234],[769,229],[765,225],[759,223],[722,219],[688,215],[656,210],[627,205],[600,199],[576,191],[552,183],[531,174],[510,163],[491,151],[488,150],[485,150],[482,151],[463,163],[442,174],[420,183],[397,191],[372,199],[345,205],[315,210],[283,215],[249,219],[211,223],[204,225],[200,229],[199,236],[199,425],[203,490],[214,548],[232,601],[256,648],[284,691],[318,729],[354,764],[394,795],[436,823],[479,848],[484,851],[489,851],[494,848],[531,827],[566,805],[598,781],[628,755],[655,729],[680,701],[702,672],[721,642],[737,611],[750,579]]), '#ffffff', 1.5); d.shape([[[455,284],[516,284],[629,569],[782,406],[812,427],[616,641],[605,641],[558,533],[416,533],[376,641],[314,641]], [[486,351],[434,486],[539,486]]].map(at), P.GOLD); }
  async function build(data) {
    const full = data.kind === 'full', now = data.now || Date.now(), det = data.details || {}, res = data.result, files = data.files, live = data.live || null, chain = data.token || null, proof = data.proof || null, app = full ? data.app || null : null, deps = full ? data.deps || null : null;
    const sol = files.filter(f => /\.sol$/i.test(f.name) || !/\.\w+$/.test(f.name)), main = (det.mainContract && res.contracts.find(c => c.name === det.mainContract)) || mainOf(res.contracts), tr = main ? main.traits : null, nftData = data.nft || null, isToken = !nftData && !det.openReview && (!!(tr && tr.token) || !!(chain && chain.supply));
    const manual = (det.findings || []).filter(f => f && f.title), reviewed = !!det.reviewer, ai = !reviewed && det.readBy ? det.readBy : '', onlyRead = !!det.readOnly, holders = data.holders || null, name = det.project || data.name || 'Untitled project', symbol = (chain && chain.symbol) || det.symbol || '';
    const lib = data.library, stateName = { fixed: 'Fixed', dismissed: 'Not a problem', accepted: 'Accepted' };
    // One register for everything found, worst first
    const scanned = res.findings.filter(f => full || !f.app).map(f => ({ sev: f.sev, title: lib[f.id].title, where: f.contract ? f.contract + (f.fn && f.fn !== f.contract ? ', ' + f.fn : '') : f.file, file: f.file, lines: f.lines, state: stateName[f.state] || 'Open', note: f.note, reason: f.reason || '', why: lib[f.id].why, fix: lib[f.id].fix, ref: lib[f.id].swc ? 'SWC-' + lib[f.id].swc : lib[f.id].cwe ? 'CWE-' + lib[f.id].cwe : '', cat: lib[f.id].cat, app: !!f.app, more: f.more || 0, by: 'Scanner', num: f.num || '', rid: f.id, dup: f.dup || '' }));
    const typed = manual.filter(f => full || !f.app).map(f => ({ sev: SEV.includes(f.sev) ? f.sev : 'medium', title: f.title, where: f.where || 'Not stated', file: f.file || '', lines: f.lines || [], focus: f.focus || '', state: f.state || 'Open', note: f.note || '', reason: f.reason || '', tested: f.tested, fixed: f.fixed || '', checked: f.checked || '', num: f.num || '', why: f.why || '', fix: f.fix || '', ref: f.ref || '', rule: f.rule || '', retest: f.retest || '', cat: f.cat || (ai ? 'Found by reading' : 'Found by the reviewer'), app: !!f.app, by: f.by === 'data' ? 'Public data' : f.by === 'ai' || ai ? 'Reading and tests' : 'Reviewer' }));
    // The same scanner result in several functions of one file becomes one finding that lists every place.
    const merged = [];
    for (const f of scanned) {
      const m = merged.find(x => x.title === f.title && x.file === f.file && x.state === f.state && x.reason === f.reason && x.sev === f.sev);
      if (!m) { merged.push({ ...f, lines: [...(f.lines || [])] }); continue; }
      m.lines = [...new Set([...m.lines, ...(f.lines || [])])].sort((x, y) => x - y);
      const fn = f.where.split(', ').slice(1).join(', '); if (fn && !m.where.split(', ').includes(fn)) m.where += ', ' + fn;
      if (f.note && !(m.note || '').includes(f.note)) m.note = m.note ? m.note + ' ' + f.note : f.note;
    }
    const nums = new Set(typed.map(f => f.num).filter(Boolean)), repeats = [];
    for (let i = merged.length - 1; i >= 0; i--) { const f = merged[i], to = f.dup || (/covered by (?:finding )?([A-Z][A-Z0-9]*-\d+)/i.exec(f.reason || '') || [])[1]; if (to && nums.has(to)) { repeats.unshift({ ...f, to }); merged.splice(i, 1); } }
    typed.forEach(t => { t.also = repeats.filter(r => r.to === t.num); if (t.also.length) t.rule = [t.rule, ...t.also.map(r => r.rid)].filter(Boolean).join(' '); });
    const reg = [...typed, ...merged].sort((x, y) => SEV.indexOf(x.sev) - SEV.indexOf(y.sev)); const count = { k: 0, a: 0 };
    reg.forEach(f => { f.id = f.num || (f.app ? 'APP-' + String(++count.a).padStart(2, '0') : (full ? 'CON-' : 'TOK-') + String(++count.k).padStart(2, '0')); });
    const open = reg.filter(f => f.state === 'Open'), tally = s => { const all = reg.filter(f => f.sev === s); return [all.length, all.filter(f => f.state === 'Open').length, all.filter(f => f.state === 'Fixed').length, all.filter(f => f.state === 'Accepted').length, all.filter(f => f.state === 'Not a problem').length]; };
    const left = {}; SEV.forEach(s => { left[s] = open.filter(f => f.sev === s).length; });
    const score = data.score(open.map((f, i) => ({ id: f.title, sev: f.sev, state: '', i })));
    const hashes = {}; for (const f of files) hashes[f.name] = f.sha || await sha(f.text);
    data.fp = files.length ? await fingerprint(files) : '';
    const stamp = new Date(now).toISOString().slice(0, 10).replace(/-/g, ''), tag = (symbol || name).normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10) || 'PROJECT', version = det.version || '1.0';
    const ref = det.ref || `APT-${tag}-${stamp}-${(data.fp || (live && live.codeHash) || '0000').slice(0, 4).toUpperCase()}`;
    const title = reviewed || ai ? 'Comprehensive Manual Audit' : nftData ? 'NFT Collection Audit' : (full ? 'Security Audit Report' : 'Token Security Audit'), TEAM = 'Apptochain Security Auditing Team', mark = reviewed ? 'Reviewed report' : day(now), network = chain ? chain.chain : nftData ? nftData.chain : det.network || '', address = chain ? chain.address : (proof && proof.address) || (nftData && nftData.address) || '';
    const explorer = chain ? chain.explorer : nftData && nftData.explorer || '';

    const tied = /\bconnected to\b|not independent|share an owner|same owner/i.test(det.independence || '');
    const d = new P.Doc({ title: name + ': ' + title, author: 'Apptochain', subject: 'Security report ' + ref, head: 'Apptochain  |  ' + name.slice(0, 44) + '  |  ' + title, mark, foot: ref + '  |  Version ' + version, date: now });

    /* ---------- Cover ---------- */
    d.page(true);
    d.rect(0, 0, P.PW, P.PH, P.INK); d.rect(0, 0, P.PW, 452, P.GOLD);
    drawLogo(d);
    d.text('Apptochain', 92, 76, { size: 20, bold: true });
    d.text('Smart contract security', P.PW - 48, 76, { size: 11, right: true });
    let y = 214; const big = name.length > 34 ? 30 : 42;
    P.wrap([b(name + (symbol && !name.toUpperCase().includes(symbol.toUpperCase()) ? ' (' + symbol + ')' : ''))], 500, big).slice(0, 3).forEach(l => { d.drawLine(l, 48, y); y += big * 1.12; });
    d.text(title, 48, y + 4, { size: 22 }); y += 34;
    const supplied = [sol.length && 'smart contracts', app && app.facts.pages.length && 'website', app && app.facts.handlers.length && 'server code', app && app.facts.scripts.length && !app.facts.handlers.length && 'scripts'].filter(Boolean);
    d.text(det.openReview ? 'Public code on GitHub' : full ? cap(join(supplied)) || 'Project review' : [network, 'Fungible token'].filter(Boolean).join('  |  '), 48, y + 6, { size: 12 });
    if (address) d.text(address, 48, 424, { size: 10.5, mono: true });
    const W = '#ffffff', G = '#b9c0ca';
    d.text('Prepared by Apptochain', 48, 496, { size: 14, bold: true, color: P.GOLD }); d.text('Security Auditing Team', 48, 513, { size: 14, bold: true, color: P.GOLD });
    d.text(det.coverLine ? det.coverLine : reviewed ? 'Reviewed by ' + det.reviewer.slice(0, 40) + '.' : ai ? (onlyRead ? 'Read by the Apptochain security team.' : 'Read and tested by the Apptochain security team.') : 'Checked by the Apptochain scanner.', 48, 531, { size: 10, color: G });
    [['Date', day(now)], ['Reference', ref], ['Version', version], tied && ['Independence', 'Not independent'], ['Contact', 't.me/apptochain']].filter(Boolean).forEach((r, i) => { d.text(r[0], 48, 560 + i * 24, { size: 9.5, color: G }); d.text(r[1].slice(0, 34), 126, 560 + i * 24, { size: 10.5, color: W }); });
    d.text(files.length ? String(score) : 'No score', 346, 560, { size: files.length ? 66 : 34, bold: true, color: W }); d.text(files.length ? 'out of 100, Apptochain internal score' : 'The source code is not published', 346, 582, { size: 10.5, color: G });
    SEV.forEach((s, i) => { const Y = 612 + i * 20, top = Math.max(1, ...SEV.map(k => left[k])); d.text(NAME[s], 346, Y, { size: 10, color: W }); d.rect(402, Y - 8, 118, 8, '#2b3037'); if (left[s]) d.rect(402, Y - 8, 118 * left[s] / top, 8, { critical: '#ff7185', high: '#ff9c66', medium: '#f2c552', low: '#7fbcf5', info: '#a9b0bb' }[s]); d.text(String(left[s]), 547, Y, { size: 10, bold: true, color: W, right: true }); });
    d.text('Open problems by harm', 346, 720, { size: 9, color: G });

    /* ---------- Document details ---------- */
    d.page(); d.h1('Document details');
    const loc = !files.length ? 'None. The source code is not published' : files.length === 1 ? files[0].name : many(files.length, 'file');
    d.facts([['Project', name + (symbol ? ' / ' + symbol : '')], ['Prepared by', TEAM], ['Report reference', ref], ['Version and date', version + ', ' + day(now) + (det.firstIssued ? ' (first issued ' + day(det.firstIssued) + ')' : '')], ['Status', det.status || (det.approvedBy ? 'Approved' : 'Awaiting approval by a named auditor')],
      network && ['Network', network], address && ['Contract address', [m(address)]], ['Code examined', loc + (data.repo ? ' from the GitHub project ' + data.repo.repo.split('/').pop() : '')], data.repo && data.repo.commit && ['Project version (commit)', [m(data.repo.commit)]],
      files.length && ['Code fingerprint (SHA-256)', [m(data.fp)]], reviewed ? ['Reviewer', det.reviewer + (det.reviewDate ? ', ' + day(det.reviewDate) : '')] : ai ? [det.reviewedLabel || (onlyRead ? 'Read by' : 'Read and tested by'), 'Apptochain Security Team'] : ['Checked by', 'The Apptochain scanner'], !det.teamNote && det.independence && det.independence !== 'Not stated' && ['Independence', det.independence], false]);
    d.para((reviewed ? 'The reviewer’s name, date and independence statement were entered by the person who prepared this report. Apptochain’s software can’t confirm them.' : ai && onlyRead ? 'The team’s scanner checked the code first. The team then read it and checked each finding against the code a second time. The problems found were not tried out on a running copy.' : ai ? 'The team’s scanner checked the code first. The team then read it and tried ' + (typed.some(f => f.tested === false) ? 'most' : 'all') + ' of the findings on a private copy.' : 'This report was written by software from the checks listed inside it.') + (tied ? ' The report’s author has stated a connection to the project, so it should not be presented as independent.' : ''), { color: P.SOFT });

    /* ---------- 1 Summary ---------- */
    let n = 0; const H = (t, keep) => d.h1(++n + '. ' + t, { keep });
    d.page(); H('Summary');
    const worst = SEV.find(s => left[s]), serious = left.critical + left.high, mended = reg.filter(f => f.state === 'Fixed');
    const outcome = !files.length ? 'The source code is not published, so the code itself could not be examined. Treat that as a warning sign.' : left.critical ? `${cap(words(left.critical))} critical ${left.critical === 1 ? 'problem is' : 'problems are'} open. Money or control could be lost while ${left.critical === 1 ? 'it remains' : 'they remain'}.` : left.high ? `No critical problem was found. ${cap(words(left.high))} high-risk ${left.high === 1 ? 'problem is' : 'problems are'} open and should be fixed first.` : left.medium ? `No critical or high-risk problem was found. ${cap(words(left.medium))} medium ${left.medium === 1 ? 'problem remains' : 'problems remain'} open.` : mended.length && !left.low ? `Every problem that was found has been fixed.${left.info ? ` ${cap(words(left.info))} ${left.info === 1 ? 'note remains' : 'notes remain'}, which ${left.info === 1 ? 'does' : 'do'} not affect the score.` : ''} That does not prove that there are no others.` : worst ? 'No critical, high or medium problem is open. Only smaller points remain.' : 'None of the problems we looked for were found.';
    d.para([b('Outcome: '), outcome]);
    if (files.length) d.para([b('Score: ' + score + ' out of 100. '), 'This is Apptochain’s internal score, worked out as shown in section 5. It counts the problems still open in this report. It is not a probability that the code is safe, not a certification, and not a guarantee that the code has no vulnerabilities.']);
    const read = [sol.length && many(res.contracts.length, 'contract declaration') + ' in ' + many(sol.length, 'Solidity file'), app && app.facts.pages.length && many(app.facts.pages.length, 'web page'), app && app.facts.handlers.length && many(app.facts.handlers.length, 'server file'), app && app.facts.scripts.length && many(app.facts.scripts.length, 'other script')].filter(Boolean), total = res.lines + (app ? app.lines : 0);
    (det.summary || []).forEach(t => d.para(t));
    const raw = files.reduce((a, f) => a + f.text.split('\n').length, 0);
    if (files.length) d.para(`We examined ${join(read) || many(files.length, 'file')}${files.length === 1 ? ', ' + files[0].name : ''}. ${files.length === 1 ? 'It has' : 'Together they have'} ${group(raw)} lines in total. ${raw > total ? `${group(total)} of them are code; the other ${group(raw - total)} are blank lines and comments. All ${group(raw)} were read.` : 'All of them were read.'}`);
    if (tied) d.para([b('Independence: '), det.independence.replace(/\.?$/, '.') + ' Read this report with that in mind.']);
    if (tr && isToken) {
      const no = [!tr.mints.length && 'create tokens after launch', !tr.lists.length && 'block wallets', !tr.fees.length && 'take a transfer fee', !tr.gates.length && 'close trading', !tr.pausedCheck && 'pause transfers', !tr.upgrade && 'replace its code'].filter(Boolean), yes = [tr.mints.length && 'create tokens after launch', tr.lists.length && 'block wallets', tr.fees.length && 'take a transfer fee', tr.gates.length && 'control when trading is open', tr.pausedCheck && 'pause transfers', tr.upgrade && 'replace its code'].filter(Boolean);
      d.para((yes.length ? `${main.name} has code to ${join(yes)}. ` : '') + (no.length ? `${yes.length ? 'We' : 'In ' + main.name + ', we'} found no way to ${no.length > 1 ? no.slice(0, -1).join(', ') + ' or ' + no[no.length - 1] : no[0]}.` : '') + (tr.owner ? '' : ' It has no owner role.'));
    }
    if (proof && proof.runtime) d.para(`${proof.by} compiled the published source and compared it with the blockchain. Its result for the running code is “${proof.runtime.replace(/_/g, ' ')}”.`);
    if (live && live.tests) { const t = live.tests, ok = t.filter(x => x.result === 'Passed').length, bad = t.filter(x => x.result === 'Failed').length, ran = ok + bad; d.para(`${cap(words(ran))} read-only ${ran === 1 ? 'test was' : 'tests were'} run against the live contract. ${ok ? cap(words(ok)) : 'None'} passed and ${bad ? words(bad) : 'none'} failed.`); }
    d.table([{ t: 'Harm', w: 20 }, { t: 'Found', w: 14 }, { t: 'Open', w: 14 }, { t: 'Fixed', w: 14 }, { t: 'Accepted', w: 16 }, { t: 'Not a problem', w: 22 }], SEV.map(s => [{ chip: NAME[s], c: COLOR[s] }, ...tally(s).map(String)]));
    d.bars(SEV.map(s => ({ t: NAME[s], n: left[s], c: COLOR[s] })));
    if (serious) d.para([b('Act on these first: '), open.filter(f => f.sev === 'critical' || f.sev === 'high').slice(0, 6).map(f => f.title + ' (' + f.id + ')').join('; ') + '.']);

    /* ---------- 2 About ---------- */
    H('About Apptochain');
    d.para('Apptochain reviews smart contracts and the websites and servers around them. Each report combines our own code scanner with reading and testing, and says how that was done. We never ask for a recovery phrase, a private key or access to a wallet.');
    if (det.teamNote) d.para(det.teamNote);
    if (det.openReview) d.para(det.openReview);
    d.para([{ t: 'Contact: ' }, { t: SITE, u: SITE }]);

    /* ---------- 3 Project ---------- */
    H(full || det.openReview ? 'The project' : 'The token');
    if (det.about) d.para(det.about);
    if (chain && chain.isContract) {
      d.para(`These facts were read from ${chain.chain}${chain.block ? ' at block ' + group(chain.block.number) + ' (' + when(chain.block.time) + ')' : ''}. They can change afterwards.`);
      d.facts([['Name and symbol', (chain.name || 'Not returned') + (chain.symbol ? ' / ' + chain.symbol : '')], ['Total supply', chain.supply ? group(chain.supply) + (chain.symbol ? ' ' + chain.symbol : '') : 'Not returned'], ['Decimals', chain.decimals === null ? 'Not returned' : String(chain.decimals)],
        ['Owner', chain.owner ? (chain.renounced ? 'Given up' : [m(chain.owner)]) : 'The contract does not show one'], ['Can the code be replaced?', chain.proxy ? (chain.proxy.kind === 'upgradeable' ? [{ t: 'Yes. It currently runs the code at ' }, m(chain.proxy.address)] : [{ t: 'It is a fixed copy of ' }, m(chain.proxy.address)]) : 'No standard upgrade slot is in use'],
        ['Paused', chain.paused === null ? 'No pause setting was found' : chain.paused ? 'Yes' : 'No'], chain.market && ['Trading', chain.market.pairs ? `${many(chain.market.pairs, 'trading pair')} listed by DexScreener, with about $${group(Math.round(chain.market.liquidity))} of liquidity` : 'DexScreener lists no trading pair on this network']], { head: 'Fact', value: 'Read from the blockchain' });
    } else if (!full) d.para(address ? (proof || holders ? 'Supply, owner and pause settings were not read from a blockchain node for this report. The live data that was used is listed, with its source and time, under “Live data used” in section 4.' : 'Live facts such as supply, owner and liquidity were not read for this report. The sections below describe the source code.') : 'No contract address was given, so this report describes the source code only. It does not show what is deployed on a blockchain.');
    if (full) {
      const f = app && app.facts, rows = [['Smart contracts', sol.length ? `${many(sol.length, 'file')}, ${many(res.contracts.filter(c => c.kind === 'contract').length, 'contract')}` : 'None supplied']];
      if (f) rows.push(['Web pages', f.pages.length ? many(f.pages.length, 'page') + ': ' + f.pages.slice(0, 14).join(', ') + (f.pages.length > 14 ? ' and more' : '') : 'None supplied'], ['Server code', f.handlers.length ? many(f.handlers.length, 'file') + ': ' + f.handlers.slice(0, 14).join(', ') + (f.handlers.length > 14 ? ' and more' : '') : 'None supplied'], ['Other scripts', f.scripts.length ? many(f.scripts.length, 'file') : 'None supplied'], ['Where data is kept', Object.keys(f.stores).join(', ') || 'No storage was recognised'], ['Uses a wallet', f.wallets.length ? 'Yes, in ' + f.wallets.slice(0, 8).join(', ') : 'Not recognised'], ['Packages', f.packages.length ? many(f.packages.length, 'package') + ' listed' : 'No package list supplied']);
      d.facts(rows, { head: 'Part', value: 'What was supplied' });
    }

    if (holders) {
      d.h2('Who holds the tokens');
      d.para(holders.partial ? `${holders.by}, a public token data service, had no holder list for this token yet on ${day(holders.at)}. It reported how much the wallet that deployed it still holds.` : `${holders.by}, a public token data service, listed these largest holders on ${day(holders.at)}.${holders.count ? ' It counts ' + group(holders.count) + ' holders in total.' : ''} Balances change all the time, and nobody can see from this who controls a wallet.`);
      const amt = holders.list.some(h => h.amount); d.table([{ t: 'Address', w: amt ? 46 : 56 }, amt && { t: 'Balance', w: 16 }, { t: 'Share', w: amt ? 10 : 18 }, { t: 'Type', w: amt ? 28 : 26 }].filter(Boolean), holders.list.map(h => [[m(h.address)], amt && (h.amount || ''), (h.share * 100).toFixed(h.share < .001 ? 3 : 1) + '%', h.kind || ((h.contract ? 'Contract' : 'Ordinary wallet') + (h.locked ? ', marked as locked' : '') + (h.tag ? ', ' + h.tag : ''))].filter(x => x !== false)), { size: 8.4 });
      (holders.notes || []).forEach(t => d.para(t));
      const mk = holders.market || {}, pc = v => (v * 100).toFixed(v < .01 && v > 0 ? 2 : 1).replace(/\.0$/, '') + '%';
      const facts = [mk.inDex !== null && mk.inDex !== undefined && ['Trading pool on a decentralised exchange (DEX)', mk.inDex ? 'Yes' : 'None found'], mk.buyTax !== null && mk.buyTax !== undefined && ['Tax on buying, as measured', pc(mk.buyTax)], mk.sellTax !== null && mk.sellTax !== undefined && ['Tax on selling, as measured', pc(mk.sellTax)], mk.honeypot !== null && mk.honeypot !== undefined && ['A test sale was blocked', mk.honeypot ? 'Yes' : 'No'], mk.lpLockedShare !== null && mk.lpLockedShare !== undefined && mk.inDex && ['Trading liquidity marked as locked', pc(Math.min(1, mk.lpLockedShare))]].filter(Boolean);
      if (facts.length) { d.para(`${holders.by} also reported these trading facts on the same day. They describe the market at that time, not the code. Listings on centralised exchanges were not checked.`); d.facts(facts); }
    }

    /* ---------- 4 Scope ---------- */
    H('What was examined');
    if (!files.length) d.para('No source code was published where it could be read. This report rests on live facts and tests only.');
    else d.para(`Each file is identified by its SHA-256 fingerprint. If one character changes, the fingerprint changes, and this report no longer describes that file.${files.length > 1 ? ' The combined fingerprint in the document details is the SHA-256 of this list, sorted by name.' : ''}`);
    const shown = files.slice(0, 60);
    if (files.length) d.table([{ t: 'File', w: 40 }, { t: 'Lines', w: 10 }, { t: 'SHA-256', w: 50 }], shown.map(f => [f.name, String(f.text.split('\n').length), [m(hashes[f.name])]]), { size: 8.2 });
    if (files.length) d.para('Lines counts every line in a file, including blank lines and comments.');
    if (files.length > shown.length) d.para(`${files.length - shown.length} more files were read. The combined fingerprint covers them all.`);
    if (data.repo && data.repo.inventory) { const by = {}; data.repo.inventory.forEach(i => { by[i.state] = (by[i.state] || 0) + 1; }); d.para(`The GitHub project holds ${many(data.repo.count, 'file')}. ` + Object.entries(by).map(([k, v]) => `${k}: ${v}`).join('. ') + '.'); }
    (det.scopeNotes || []).forEach(t => d.para(t));
    if (data.from) d.para(`The contract source came from ${data.from}${data.proxy ? '. The address is a proxy, so the code it points to was examined' : ''}.`);
    if (proof && proof.runtime) d.facts([['Checked by', proof.by], ['Running code matches the source', proof.runtime.replace(/_/g, ' ')], ['Deployment code matches the source', (proof.creation || 'not stated').replace(/_/g, ' ')], ['Compiler', data.compiler || res.compiler || 'Not stated'], ['Optimiser', proof.optimizer], proof.transaction && ['Deployment transaction', [m(proof.transaction)]], proof.block && ['Deployment block', group(proof.block)], proof.deployer && ['Deployed by', [m(proof.deployer)]]], { head: 'Source check', value: 'Result' });
    const liveRows = [proof && proof.runtime && ['Source matches deployed code; deployment transaction, block and deployer', proof.by, proof.at ? when(proof.at) : day(now)], chain && chain.isContract && ['Name, supply, decimals, owner, pause and upgrade slot', 'A ' + chain.chain + ' node', chain.block ? 'Block ' + group(chain.block.number) + ', ' + when(chain.block.time) : day(now)], chain && chain.market && ['Trading pairs and liquidity', 'DexScreener', day(now)], holders && ['Largest holders and their shares', holders.by, when(holders.at)], holders && holders.market && ['DEX trading pool, measured buy and sell tax', holders.by, when(holders.at)], live && live.tests && ['Read-only test calls', 'A blockchain node', live.block ? 'Block ' + group(live.block) : day(now)], nftData && ['NFT standard, name, supply, owner, royalty and metadata address', 'A ' + nftData.chain + ' node', nftData.block ? 'Block ' + group(nftData.block.number) + ', ' + when(nftData.block.time) : day(now)], nftData && nftData.goplus && ['NFT holder count and risk flags', 'GoPlus', when(nftData.goplus.at)], ...(data.liveExtra || [])].filter(Boolean);
    if (liveRows.length) { d.h2('Live data used'); d.table([{ t: 'What', w: 48 }, { t: 'Source', w: 20 }, { t: 'When', w: 32 }], liveRows, { size: 8.6 }); d.para('Everything else in this report comes from the source code and the tests.'); }
    d.para([b('Not part of this work: '), (full ? 'live hosting and account settings, private keys, outside services, wallet apps, business plans and token economics' : 'the project’s website and servers, private keys, ' + (holders ? '' : 'who holds the tokens, ') + 'promised locks or allocations, and token economics') + '.']);

    /* ---------- 5 Method ---------- */
    H('How it was examined');
    const checks = data.counts;
    d.list([!files.length && [b('Code. '), 'The source code is not published, so no code checks could run.'], files.length && [b('Reading the code’s structure. '), sol.length ? 'The scanner lists every contract and function, who may call it, what it changes and when money leaves.' : 'The scanner reads each page, script and server file, and follows text that comes from outside.'], files.length && [b('Known problems. '), `It then looks for ${[sol.length && checks.contract + ' known contract problems', full && checks.app + ' known website and server problems'].filter(Boolean).join(' and ')}. The last sections list what was covered.`],
      sol.length && (address || full) && [b('Source check. '), proof && proof.runtime ? `${proof.by}, a public service, compared the source with the deployed code.` : 'The source was not compared with code on a blockchain.'], !full && [b('Live tests. '), live ? 'We asked a blockchain node what would happen for a set of calls at one fixed block. Nothing was sent or spent.' : 'Nothing was sent to the live contract.' + (proof && proof.runtime === 'exact_match' && (det.tests || []).length ? ' The tests in this report ran on a private copy built from the same source, which matched the deployed code exactly; live balances and holders were not used.' : '')],
      full && [b('Packages. '), deps ? `${many(deps.checked, 'exact package version')} were compared with OSV.dev, a public list of known problems.` : det.packageNote && !det.packagesUnchecked ? 'The outside libraries were looked up on OSV.dev, a public list of known problems.' : 'Package versions were not compared with a list of known problems.'], (ai || (reviewed && det.readBy)) && [b(onlyRead ? 'Reading. ' : 'Reading and testing. '), det.readNote || `${ai || det.readBy} read the code and tried ${typed.some(f => f.tested === false) ? 'most' : 'all'} of its findings on a private copy.`], reviewed && [b('Reading by the reviewer. '), `${det.reviewer} recorded ${many(typed.filter(f => f.by === 'Reviewer').length, 'finding')} and ${many((det.tests || []).length, 'test')}.`]].filter(Boolean));
    d.table([{ t: 'Harm', w: 18 }, { t: 'What it means', w: 82 }], [[{ chip: 'Critical', c: COLOR.critical }, 'Someone could take money or control now.'], [{ chip: 'High', c: COLOR.high }, 'Users could lose money if one condition is met, or if a trusted person acts badly.'], [{ chip: 'Medium', c: COLOR.medium }, 'Harm is limited, or depends on someone being tricked or something else going wrong.'], [{ chip: 'Low', c: COLOR.low }, 'A weak habit that could matter later.'], [{ chip: 'Note', c: COLOR.info }, 'Worth knowing. It does not affect the score.']]);
    d.table([{ t: 'Status', w: 18 }, { t: 'What it means', w: 82 }], [['Open', 'Not fixed. Counts towards the score unless its harm is Note.'], ['Fixed', 'Changed in the code and checked again. Adds nothing to the score.'], ['Accepted', 'Not fixed, by choice of the project. Still a risk, but adds nothing to the score.'], ['Not a problem', 'Checked and found not to be a problem in this code, for the reason given. Adds nothing to the score.']]);
    d.para('Harm and status are separate. A Note is a finding whose harm is low enough that it never adds points, even while it is open.');
    if (!files.length) d.para('This report gives no score, because there was no code to examine.');
    else {
      const PTS = { critical: 60, high: 25, medium: 8, low: 2, info: 0 }, seen = {}, pts = {}; let sum = 0;
      open.slice().sort((a, b2) => SEV.indexOf(a.sev) - SEV.indexOf(b2.sev)).forEach(f => { const k = seen[f.title] = (seen[f.title] || 0) + 1, p = PTS[f.sev] / Math.pow(2, k - 1); pts[f.sev] = (pts[f.sev] || 0) + p; sum += p; });
      d.h2('How the score is worked out');
      d.para('Each open problem adds points for its harm: critical 60, high 25, medium 8, low 2, note 0. A second open problem with the same title adds half as much, a third a quarter, and so on. The score is 100 × e^(−points ÷ 60), rounded to a whole number. An open critical problem caps it at 39, and an open high-risk problem at 69. Fixed, accepted and dismissed problems add no points; accepted ones are still listed as risks.');
      const parts = SEV.filter(s => left[s] && PTS[s]).map(s => many(left[s], 'open ' + NAME[s].toLowerCase() + ' problem') + ' = ' + +pts[s].toFixed(2) + ' points'), exact = 100 * Math.exp(-sum / 60);
      d.para([b('This report: '), sum ? parts.join('; ') + '. ' + (parts.length > 1 ? 'Total ' + +sum.toFixed(2) + ' points. ' : '') + '100 × e^(−' + +sum.toFixed(2) + ' ÷ 60) = ' + exact.toFixed(1) + ', which gives ' + score + '.' + (score < Math.round(exact) ? ' The cap described above applies.' : '') : 'No open problem adds points, so the score is 100.' + (left.info ? ' Open notes add none.' : '')]);
      d.para('A high score means few open problems were found within the scope described here. It is not proof that the code is safe.');
    }

    if (files.length || address) {
      const step = (n2, st, why) => [n2, [{ t: st, b: true, c: st === 'Passed' ? '#12704a' : st === 'Failed' ? COLOR.critical : '#525964' }], why];
      const steps = [files.length && step('Reading the code’s structure', 'Passed', many(files.length, 'file') + ', ' + group(res.lines + (app ? app.lines : 0)) + ' lines of code'),
        files.length && step('Known problems (scanner)', 'Passed', [sol.length && data.counts.contract + ' contract checks', full && app && data.counts.app + ' website and server checks'].filter(Boolean).join(' and ')),
        (sol.length || address) && step('Source compared with deployed code', proof && proof.runtime ? (/match/.test(proof.runtime) ? 'Passed' : 'Failed') : 'Skipped', proof && proof.runtime ? proof.by + ': ' + proof.runtime.replace(/_/g, ' ') : address ? 'No comparison result was available' : 'No contract address was given'),
        !full && step('Read-only tests on the live contract', live && live.tests ? 'Passed' : 'Skipped', live && live.tests ? many(live.tests.length, 'call') + ' at one block' : 'Not run for this report'),
        nftData && step('Live NFT facts', 'Passed', (nftData.standard || 'Unknown standard') + (nftData.missing && nftData.missing.length ? '; ' + many(nftData.missing.length, 'value') + ' could not be read' : '')),
        isToken && step('Holder list', holders ? 'Passed' : 'Skipped', holders ? 'From ' + holders.by + ', ' + day(holders.at) : 'No holder data was used'),
        full && step('Package versions against known problems', deps ? 'Passed' : 'Skipped', deps ? many(deps.checked, 'version') + ' checked on OSV.dev' : 'Not run for this report'),
        step('Reading and testing by the team', ai || reviewed ? 'Passed' : 'Skipped', ai || reviewed ? (typed.length ? many(typed.length, 'finding') + ' recorded' : 'No finding recorded') + ((det.tests || []).length ? '; ' + many(det.tests.length, 'test') + ' on a private copy' : '') : 'Only the scanner ran')].filter(Boolean);
      d.h2('Steps that ran', { keep: 160 });
      d.para('“Skipped” means a step did not run. A skipped step is never counted as a pass.');
      d.table([{ t: 'Step', w: 36 }, { t: 'Result', w: 14 }, { t: 'Detail', w: 50 }], steps, { size: 8.6 });
      d.h2('Tools and data sources', { keep: 140 });
      d.table([{ t: 'Tool or source', w: 36 }, { t: 'Used for', w: 64 }], [['Apptochain scanner', [sol.length && data.counts.contract + ' contract checks', full && app && data.counts.app + ' website and server checks'].filter(Boolean).join(', ') || 'Not used'], (sol.length || address) && ['Solidity compiler', data.compiler || res.compiler || 'Not stated'], proof && proof.runtime && [proof.by, 'Comparing the source with the deployed code'], holders && [holders.by, 'Holder list and market facts'], chain && chain.isContract && ['Public ' + chain.chain + ' nodes', 'Reading live facts'], live && live.tests && ['Public blockchain nodes', 'Read-only test calls'], deps && ['OSV.dev', 'Known problems in package versions'], ...[...new Set((data.liveExtra || []).map(r => r[1]))].map(src => [src, (data.liveExtra || []).filter(r => r[1] === src).map(r => r[0]).join('; ')]), ['Apptochain PDF builder', 'This document']].filter(Boolean), { size: 8.6 });
    }

    /* ---------- 6 Structure ---------- */
    H(full ? 'How the parts fit together' : 'How the contract is built', 320);
    if (full && app) {
      const f = app.facts, rows = [[], [], []], links = [], ext = Object.keys(f.outsideScripts), hosts = Object.keys(f.hosts), server = f.handlers.length > 0, out = hosts.length && { id: 'out', t: 'Outside services', s: many(hosts.length, 'address', 'addresses'), c: P.SOFT };
      if (ext.length) rows[0].push({ id: 'cdn', t: 'Outside scripts', s: ext[0].split('|')[0], c: COLOR.high }); if (f.pages.length || f.scripts.length) rows[0].push({ id: 'web', t: f.pages.length ? 'Web pages' : 'Scripts', s: f.pages.length ? many(f.pages.length, 'page') : many(f.scripts.length, 'file') }); if (f.stores['Browser storage']) rows[0].push({ id: 'browser', t: 'Browser storage', s: 'Data kept on the visitor’s device', c: P.SOFT });
      if (f.wallets.length) rows[1].push({ id: 'wallet', t: 'Visitor’s wallet', s: 'Connects and signs' });
      if (server) rows[1].push({ id: 'server', t: 'Server code', s: many(f.handlers.length, 'file') }); else if (out) rows[1].push(out); if (sol.length || f.wallets.length) rows[2].push({ id: 'chain', t: sol.length ? 'Smart contracts' : 'Blockchain', s: main ? main.name : 'Public network', c: P.BLUE });
      const stores = Object.keys(f.stores).filter(s => s !== 'Browser storage').slice(0, 2); stores.forEach((s, i) => rows[2].push({ id: 's' + i, t: s, s: 'Stored data', c: P.SOFT })); if (server && out) rows[2].push(out);
      const has = id => rows.flat().some(x => x.id === id), link = (p, q) => { if (has(p) && has(q)) links.push([p, q]); };
      link('cdn', 'web'); link('web', 'browser'); link('web', 'wallet'); link('web', 'server'); link('wallet', 'chain'); stores.forEach((s, i) => link('server', 's' + i)); link(server ? 'server' : 'web', 'out');
      if (links.length) { d.para('This map was drawn from the code. Each line is a place where one part trusts another, so each is a place to check.'); d.diagram(rows.filter(r => r.length), links); }
    }
    const decl = res.contracts;
    if (decl.length) {
      const byName = new Map(decl.map(c => [c.name, c]));
      if (main && main.bases.some(x => byName.has(x)) && !(full && app)) {
        const levels = [[main]], seen = new Set([main.name]); for (let i = 0; i < 3 && levels[i].length; i++) { const next = []; levels[i].forEach(c => c.bases.forEach(x => { const k = byName.get(x); if (k && !seen.has(x)) { seen.add(x); next.push(k); } })); if (next.length) levels.push(next.slice(0, 4)); else break; }
        // A part used at two levels belongs on the lower one
        const links = []; levels.flat().forEach(c => c.bases.forEach(x => { if (levels.flat().some(k => k.name === x)) links.push([c.name, x]); }));
        d.para(`${main.name} is the main contract. The lines show which parts it is built from.`);
        { const n = fnCount(main), ifs = decl.filter(c => c.kind === 'interface'), declared = ifs.reduce((a, c) => a + c.functions.length, 0), names = new Set(ifs.flatMap(c => c.functions.map(f => f.name))), extra = main.functions.filter(f => f.body && f.who !== 'Inside only' && f.name !== 'constructor' && !names.has(f.name)).map(f => f.name);
          d.para(`${main.name} has ${n.total} function ${n.total === 1 ? 'entry' : 'entries'}: ${[n.ctor && 'the constructor, which runs once at deployment', many(n.out, 'function') + ' that can be called from outside', n.inside && n.inside + ' internal ' + (n.inside === 1 ? 'helper' : 'helpers') + ' (' + n.insideNames.join(', ') + ') that only the contract itself can use'].filter(Boolean).reduce((t, x, i, l) => t + (i ? (i === l.length - 1 ? ' and ' : ', ') : '') + x, '')}.` + (ifs.length ? ` The interfaces ${join(ifs.map(c => c.name + ' (' + c.functions.length + ')'))} declare ${declared} functions with no code of their own; ${main.name} implements ${declared === n.out ? 'all of them, and nothing else' : 'them among its ' + n.out + ' callable functions' + (extra.length ? '. The others are ' + join(extra) : '')}.` : '')); } d.diagram(levels.map(l => l.map(c => ({ id: c.name, t: c.name, s: c.kind === 'interface' ? 'Interface, ' + many(c.functions.length, 'function') : (n => many(n.out, 'callable function') + (n.inside ? ', ' + n.inside + ' internal' : ''))(fnCount(c)), c: c === main ? P.GOLD : c.kind === 'interface' ? P.SOFT : P.BLUE }))), links);
      }
      d.table([{ t: 'Name', w: 26 }, { t: 'Type', w: 18 }, { t: 'Built from', w: 30 }, ...(sol.length > 1 ? [{ t: 'File', w: 24 }] : []), { t: 'Lines', w: 14 }], decl.slice(0, 70).map(c => [c.name, cap(c.kind), c.bases.join(', ') || '-', ...(sol.length > 1 ? [c.file.split(/[/:]/).pop()] : []), c.line + ' to ' + c.endLine]));
      if (decl.length > 70) d.para(`${decl.length - 70} more declarations are not listed here.`);
    } else if (!app) d.para(files.length ? 'No contract was supplied.' : 'The source code is not published, so its structure can’t be shown.');
    if (full && app && Object.keys(app.facts.hosts).length) { d.h2('Outside services the code names'); const hs = Object.entries(app.facts.hosts); d.table([{ t: 'Address', w: 46 }, { t: 'Named in', w: 54 }], hs.slice(0, 16).map(([h, fs]) => [h, fs.slice(0, 5).join(', ') + (fs.length > 5 ? ' and more' : '')])); if (hs.length > 16) d.para([b('Also named: '), hs.slice(16, 70).map(h => h[0]).join(', ') + (hs.length > 70 ? ' and ' + (hs.length - 70) + ' more' : '') + '.']); }

    /* ---------- 7 Token ---------- */
    if (isToken && tr) {
      H('What the token can do');
      d.para(`These answers come from the source code of ${main.name}${tr.missing.length ? '. It also builds on ' + join(tr.missing.slice(0, 4)) + ', which ' + (tr.missing.length === 1 ? 'was' : 'were') + ' not included, so some answers are incomplete' : ''}.`);
      const pw = k => main.powers.filter(p => p.k === k), fn = a => a.join(', '), part = tr.missing.length ? ' in the code we have' : '';
      d.table([{ t: 'Question', w: 36 }, { t: 'Answer', w: 18 }, { t: 'Where this comes from', w: 46 }], [
        ['Can tokens be created after launch?', tr.mints.length ? 'Yes' : 'No', tr.mints.length ? 'Function: ' + fn(tr.mints) + (pw('mint').some(p => p.cap) ? '. A limit was found' : pw('mint').length ? '. No limit was found' : '') : 'No function creates tokens' + part],
        ['Where did the first supply go?', tr.initial === 'deployer' ? 'Deployer' : tr.initial ? 'Chosen wallets' : 'Not clear', tr.initial === 'deployer' ? 'All of it went to the wallet that deployed the contract' : tr.initial ? 'The wallets were given at deployment' : 'The constructor does not show it'],
        ['Can tokens be destroyed?', tr.burns.length ? 'Yes' : 'No', tr.burns.length ? 'Function: ' + fn(tr.burns) : 'No function destroys tokens' + part],
        ['Is there a fee on transfers?', tr.fees.length ? 'Yes' : 'No', tr.fees.length ? 'The transfer code uses: ' + fn(tr.fees.slice(0, 5)) : 'The transfer code does not use one'],
        ['Can wallets be blocked?', tr.lists.length ? 'Yes' : 'No', tr.lists.length ? 'Transfers check: ' + fn(tr.lists) : 'Transfers check no list'],
        ['Can trading be closed?', tr.gates.length ? 'Yes' : 'No', tr.gates.length ? 'Transfers check: ' + fn(tr.gates) : 'Transfers check no such switch'],
        ['Can transfers be paused?', tr.pausedCheck ? 'Yes' : 'No', tr.pausedCheck ? 'Transfers check a pause setting' : 'Transfers check no pause setting'],
        ['Are there size limits?', tr.limits.length || tr.waits.length ? 'Yes' : 'No', tr.limits.length || tr.waits.length ? 'Transfers check: ' + fn([...tr.limits, ...tr.waits]) : 'No limit per trade or wallet was found'],
        ['Does a transfer call other contracts?', tr.hooks.length ? 'Yes' : 'No', tr.hooks.length ? 'It calls: ' + fn(tr.hooks.slice(0, 6)) : 'Transfers stay inside this contract'],
        ['Can the code be replaced?', tr.upgrade || (chain && chain.proxy && chain.proxy.kind === 'upgradeable') ? 'Yes' : 'No', tr.upgrade ? 'It contains upgrade code' : chain && chain.proxy && chain.proxy.kind === 'upgradeable' ? 'The address is an upgradeable proxy' : 'No upgrade code was found'],
        ['Is there an owner?', tr.owner ? 'Yes' : 'No', tr.owner ? 'See the section on owner powers' : 'No owner or admin role was found']]);
    }

    /* ---------- NFT collection ---------- */
    if (nftData) {
      const N = nftData, yn = x => x === true ? 'Yes' : x === false ? 'No' : 'Not reported', g = N.goplus;
      H('The NFT collection');
      d.para(`These facts were read from ${N.chain} with read-only calls${N.block ? ' at block ' + group(N.block.number) + ', ' + when(N.block.time) : ''}. They describe the collection at that moment and can change.`);
      d.facts([['Standard', N.standard || 'Not stated by the contract (no ERC-721 or ERC-1155 interface reported)'], ['Name', (N.name || 'Not shown') + (N.symbol ? ' (' + N.symbol + ')' : '')], ['NFTs in existence', N.totalMinted !== null && N.totalMinted !== undefined ? group(Number(N.totalMinted)) : 'Not shown by the contract'], g && g.owners !== null && ['Holders', group(g.owners) + ' (GoPlus)'],
        ['Owner', N.owner ? [m(N.owner)] : 'Not shown by the contract'], ['Royalty', N.royalty ? String(+(N.royalty.bps / 100).toFixed(2)) + '% of each resale' : 'No ERC-2981 royalty reported'], N.royalty && N.royalty.receiver && ['Royalty receiver', [m(N.royalty.receiver)]],
        ['Sample metadata address', N.tokenURI ? 'Token ' + N.sampleId + ': ' + N.tokenURI.slice(0, 160) : 'Not readable'], ['Where the metadata is stored', N.storage ? N.storage.label : 'Not readable'], ['Can the code change?', N.proxy ? 'Yes. It is upgradeable; the code now runs from ' + N.proxy.implementation : 'No standard upgrade slot is set']].filter(Boolean), { head: 'Fact', value: 'Value' });
      const notes = [];
      if (N.storage && N.storage.kind === 'web') notes.push('The metadata is on an ordinary web server. Whoever runs it can change the images and traits, or they disappear if the server goes down, without any change to the contract.');
      if (N.storage && N.storage.kind === 'ipfs') notes.push('The metadata is on IPFS, so the files at that address can’t change. Check the findings for whether the owner can point the contract at a different address.');
      if (N.royalty && N.royalty.bps > 1000) notes.push('The royalty is above 10%, which is high for an NFT collection.');
      if (N.proxy) notes.push('Whoever controls upgrades can replace the rules described in this report.');
      notes.forEach(t => d.para(t));
      if (g) {
        d.h2('Risk flags reported by GoPlus', { keep: 140 });
        d.para(`GoPlus, a public security data service, reported these on ${day(g.at)}. They come from its own analysis, not from this review.`);
        d.table([{ t: 'Flag', w: 60 }, { t: 'GoPlus says', w: 40 }], [['The owner can mint without limit', yn(g.privilegedMint)], ['The owner can burn holders’ NFTs', yn(g.privilegedBurn)], ['NFTs can be moved without the holder’s approval', yn(g.transferWithoutApproval)], ['Minting can exceed the stated supply', yn(g.oversupply)], ['Approvals are restricted', yn(g.restrictedApproval)], ['The contract can self-destruct', yn(g.selfDestruct)], ['Source is open on the explorer', yn(g.openSource)]], { size: 8.8 });
      } else d.para('GoPlus had no NFT record for this address, so no outside risk flags are shown.');
      if ((N.missing || []).length) d.para([b('Could not be read: '), N.missing.join('; ') + '.']);
    }

    /* ---------- Findings ---------- */
    H('Findings at a glance');
    if (!reg.length && !files.length) d.para('There was no source code to examine, so there are no code findings.');
    else if (!reg.length) d.para('Nothing was found, so there is nothing to list. Notes about normal behaviour are not added to fill space.');
    else { d.para(`${cap(words(reg.length))} ${reg.length === 1 ? 'finding is' : 'findings are'} listed, worst first. Details follow.`); d.table([{ t: 'ID', w: 11 }, { t: 'Finding', w: 51 }, { t: 'Harm', w: 14 }, { t: 'Status', w: 13 }, { t: 'Found by', w: 12 }], reg.map(f => [f.id, f.title, { chip: NAME[f.sev], c: COLOR[f.sev] }, f.state, f.by])); }
    if (repeats.length) d.para(`The scanner also raised ${many(repeats.length, 'alert')} that ${repeats.length === 1 ? 'repeats' : 'repeat'} a finding above. ${repeats.length === 1 ? 'It is' : 'They are'} counted once, under that finding, and not as separate findings: ` + repeats.map(r => `“${r.title}” is the same as ${r.to}`).join('; ') + '.');
    const detail = list => list.forEach(f => {
      d.h2([b(f.id + '  '), b(f.title)], { keep: 190 });
      d.facts([['Harm and status', NAME[f.sev] + ', ' + f.state.toLowerCase()], ['Where', f.where + (f.file && f.where !== f.file ? ' (' + f.file + ')' : '')], f.lines.length && [f.lines.length > 1 ? 'Lines' : 'Line', f.lines.slice(0, 14).join(', ') + (f.lines.length > 14 ? ' and more' : '') + (f.more ? '. Also in ' + many(f.more, 'other file') : '')], ['Topic', f.cat + (f.ref ? ', ' + f.ref : '')], ['Found by', f.by === 'Scanner' ? 'Apptochain scanner' : f.by === 'Public data' ? 'Public token data, read by the scanner' : f.by === 'Reading and tests' ? (f.tested === false ? 'Reading by the team' : 'Reading by the team, then confirmed by a test') : 'The reviewer']], { after: 8, head: 'Detail', value: 'Recorded value' });
      const mend = f.state === 'Fixed';
      if (f.note) d.para([b(mend ? 'What we found: ' : 'What we saw: '), f.note]);
      if (f.also && f.also.length) d.para([b('Also found by the scanner: '), f.also.map(r => '“' + r.title + '”').join(', ') + '. This is the same problem, so it is counted once.']);
      if (f.reason) d.para([b(f.state === 'Not a problem' ? 'Why it is not a problem: ' : 'Status: '), f.reason]);
      if (mend && f.why) d.para([b('What could go wrong: '), f.why]);
      if (mend && f.fixed) d.para([b('How it was fixed: '), f.fixed]);
      const file = files.find(x => x.name === f.file), src = file ? file.text.split(/\r?\n/) : [];
      const shut = f.state === 'Not a problem';
      if (file && f.lines.length) { const want = new Set(); f.lines.slice(0, shut ? 2 : 3).forEach(l => { for (let i = l - 2; i <= l + 2; i++) if (i > 0 && i <= src.length && (f.lines.includes(i) || !(f.focus || shut))) want.add(i); }); let last = 0; const rows = []; [...want].sort((p, q) => p - q).forEach(i => { if (last && i > last + 1) rows.push({ n: '', t: '...' }); const t = src[i - 1], at = f.focus && f.lines.includes(i) ? t.indexOf(f.focus) : -1, from = at > 150 ? at - 110 : 0, cut = shut ? 170 : at >= 0 ? 360 : 420; rows.push({ n: i, t: (from ? '... ' : '') + t.slice(from, from + cut) + (t.length > from + cut ? ' ...' : ''), hot: f.lines.includes(i), good: mend }); last = i; }); if (mend) { d.room(118); d.para([b('The code now:')], { after: 4 }); } d.code(rows); }
      if (mend && f.checked) d.para([b('How the fix was checked: '), f.checked], { after: 12 });
      if (f.why && !shut && !mend) d.para([b('What can go wrong: '), f.why]);
      if (f.fix && !shut && !mend) d.para([b('How to fix it: '), f.fix]);
      if (f.state === 'Open') d.para([b('Before closing it: '), f.retest ? f.retest : f.by === 'Public data' ? 'read the holder list again.' : f.by === 'Reading and tests' ? (f.tested === false ? 'check the change by reading it.' : 'repeat the test on the new code.') : f.by === 'Scanner' ? 'run the scan again on the new code, and test the function that changed.' : 'the reviewer should check the new code.'], { after: 12 });
    });
    const con = reg.filter(f => !f.app), ap = reg.filter(f => f.app);
    if (sol.length || !full || con.length) H(full ? 'Contract findings in detail' : 'Findings in detail', con.length ? 300 : 0);
    if (!sol.length && full && !con.length) { /* nothing to say about contracts */ } else if (con.length) detail(con); else d.para(sol.length ? `None of the ${checks.contract} contract problems we look for were found. This covers known patterns only.` : full ? 'No contracts were supplied.' : 'No source code was available.');
    if (full) { H(sol.length ? 'Website and server findings in detail' : 'Findings in detail', ap.length ? 300 : 0); if (ap.length) detail(ap); else d.para(app && app.files.length ? `None of the ${checks.app} website and server problems we look for were found.` : 'No website or server code was supplied.'); }

    /* ---------- Outside code ---------- */
    if (full) {
      H('Outside code and settings');
      const f = app ? app.facts : { outsideScripts: {}, env: {}, packages: [] }, ext = Object.entries(f.outsideScripts);
      if (ext.length) d.table([{ t: 'Outside script from', w: 40 }, { t: 'Integrity value', w: 22 }, { t: 'Used in', w: 38 }], ext.map(([k, v]) => [k.split('|')[0], k.endsWith('yes') ? 'Yes' : 'No', v.slice(0, 6).join(', ')])); else d.para('No page loads a script from another company.');
      if (deps && deps.hits.length) { d.h2('Packages with publicly known problems'); d.table([{ t: 'Package', w: 30 }, { t: 'Version', w: 14 }, { t: 'Published problems', w: 56 }], deps.hits.slice(0, 40).map(h => [h.name, h.version, h.ids.slice(0, 4).map(i => i + (deps.detail[i] && deps.detail[i].summary ? ': ' + deps.detail[i].summary : '')).join('\n') + (h.ids.length > 4 ? '\nand ' + (h.ids.length - 4) + ' more' : '')])); }
      else if (deps) d.para(`${many(deps.checked, 'exact package version')} were compared with OSV.dev. None had a published problem on ${day(now)}.`);
      else d.para(det.packageNote || (f.packages.length ? 'The project lists packages, but their versions were not compared with a public list of known problems.' : 'The project has no package list, so package versions could not be checked.'));
      const server = f.handlers || [], env = Object.entries(f.env).map(([k, v]) => [k, server.length ? v.filter(x => server.includes(x)) : v]).filter(([, v]) => v.length); if (env.length) { d.h2('Settings the server code reads'); d.para('Only the names are shown. Their values were not seen.'); d.table([{ t: 'Name', w: 46 }, { t: 'Read in', w: 54 }], env.slice(0, 40).map(([k, v]) => [[m(k)], v.slice(0, 5).join(', ')])); }
    }

    /* ---------- Owner powers ---------- */
    if (decl.length) {
      H('Owner and admin powers');
      const real = decl.filter(c => c.kind === 'contract' && c.powers.length), all = real.flatMap(c => c.powers.map(p => ({ ...p, c: c.name })));
      if (det.powersNote) d.para(det.powersNote); d.para(all.length ? 'These functions can be used only by an owner or admin. They may be intended, but holders should know about them. Whoever controls that wallet controls these powers.' : 'No function in this code is limited to an owner or admin.' + (tr && tr.missing.length ? ' Files that were not included may add some.' : ''));
      if (full || isToken || all.length) d.table([{ t: 'Power', w: 30 }, { t: 'Found', w: 12 }, { t: 'Function', w: 28 }, { t: 'What it means', w: 38 }], POWERS.filter(([k]) => full || isToken || all.some(p => p.k === k)).map(([k, t, why]) => { const hit = all.filter(p => p.k === k); return [t, hit.length ? 'Yes' : 'No', hit.length ? [...new Set(hit.map(p => (real.length > 1 ? p.c + '.' : '') + p.fn))].slice(0, 6).join(', ') : '-', hit.length ? (hit.some(p => p.cap) && /mint|fees|limits/.test(k) ? 'A limit is set in the code.' : k === 'trading' && hit.every(p => p.cap) ? 'It can only be turned on.' : why) : '-']; }));
    }

    /* ---------- Wallets and exchanges ---------- */
    if (isToken && tr) {
      H('Use with wallets and exchanges');
      const has = k => tr.has.includes(k), must = ['totalSupply', 'balanceOf', 'transfer', 'transferFrom', 'approve', 'allowance'], lacks = must.filter(k => !has(k));
      d.para(tr.missing.length ? 'Part of the token comes from files that were not included, so the standard functions could not all be confirmed.' : lacks.length ? `The token lacks ${join(lacks)}. Wallets and exchanges expect ${lacks.length === 1 ? 'it' : 'them'}.` : 'The token has every function that the ERC-20 standard requires for balances, transfers and approvals.' + (has('getOwner') ? ' It also has getOwner, which the BEP-20 description lists.' : ' The BEP-20 description also lists getOwner, which this token does not have. Most wallets and exchanges do not need it, but some BNB Chain tools ask for it.'));
      const odd = [tr.fees.length && 'Transfers can deliver less than the amount sent, so deposits must be counted by balance change.', tr.lists.length && 'A deposit or withdrawal wallet could be blocked by the owner.', tr.gates.length && 'Transfers can fail while trading is closed.', tr.pausedCheck && 'Transfers can fail while the token is paused.', (tr.limits.length || tr.waits.length) && 'Large or frequent transfers can fail because of the limits.', tr.hooks.length && 'Transfers call other contracts, so their cost and result can vary.', tr.upgrade && 'The rules can change after an upgrade.', tr.burns.length && 'Destroying tokens lowers the total supply, so read the current supply from the contract.'].filter(Boolean);
      if (odd.length) d.list(odd.map(t => t));
      if (!odd.some(t => !/Destroying/.test(t)) && !tr.missing.length) d.para('We found no fee, block list, trading switch, pause or size limit that would interfere with deposits and withdrawals.');
      d.facts([['getOwner function (listed in BEP-20)', has('getOwner') ? 'Present' : 'Not present'], ['Signed approvals (permit)', has('permit') ? 'Present' : 'Not present'], ['Approvals', 'When replacing one approval with another, set it to zero first and wait for that to confirm'], ['What was tested here', 'Source code and a private copy only. No exchange, wallet app or trading pool was tested']], { head: 'Integration point', value: 'Result' });
      d.para('Each exchange makes its own decision and runs its own tests. This report does not mean that any exchange has approved the token.', { color: P.SOFT });
    }

    /* ---------- Tests ---------- */
    H('Tests that were run');
    const mine = det.tests || [];
    if (live && live.tests) {
      d.para(`These read-only tests asked ${live.chain} what would happen at block ${group(live.block.number)} (${when(live.block.time)}). Nothing was sent, signed or spent.`);
      d.table([{ t: 'Test', w: 32 }, { t: 'Expected', w: 25 }, { t: 'Result', w: 13 }, { t: 'Detail', w: 34 }], live.tests.map(t => [t.name, t.expected, { t: t.result, b: true, c: t.result === 'Failed' ? COLOR.critical : t.result === 'Passed' ? '#12704a' : P.SOFT }, t.detail]).map(r => [r[0], r[1], [r[2]], r[3]]));
    } else if (!(ai && mine.length && full)) d.para(full && !address ? 'Live contract tests were not run, because no contract address was given.' : 'Live contract tests were not run for this report.');
    if (mine.length) { const tint = { Passed: '#12704a', Failed: COLOR.critical, Reproduced: '#8a5a00' }; if (live && live.tests || !ai) d.h2(ai ? 'Tests on a private copy' : 'Tests recorded by the reviewer'); if (ai) d.para(det.testNote || 'These tests ran on a private copy of the project.'); d.table([{ t: 'Test', w: 46 }, { t: 'Result', w: 13 }, { t: 'What happened', w: 41 }], mine.map(t => [t.name, [{ t: t.result, b: true, c: tint[t.result] || P.SOFT }], t.note || '-'])); }
    d.para('The scanner’s own accuracy is tested separately. It is not a test of this project.', { color: P.SOFT });

    /* ---------- Coverage ---------- */
    H('What the checks covered');
    d.para(files.length ? '“Nothing found” means the known patterns for that topic did not appear. It does not prove the topic is free of problems.' : 'No code checks ran, because there was no source code to read.');
    const cov = {}; Object.values(lib).filter(x => (x.app ? full && app && app.files.length : sol.length)).forEach(x => { (cov[(x.app ? 'App: ' : 'Contracts: ') + x.cat] = cov[(x.app ? 'App: ' : 'Contracts: ') + x.cat] || []).push(x); });
    if (Object.keys(cov).length) d.table([{ t: 'Topic', w: 38 }, { t: 'Checks run', w: 16 }, { t: 'Result', w: 46 }], Object.entries(cov).map(([k, v]) => { const ran = v.filter(x => x.id !== 'app-known-bug' || deps), hit = [...merged.filter(f => v.some(x => x.title === f.title)), ...typed.filter(f => f.rule && v.some(x => f.rule.split(' ').includes(x.id)))]; return [k, String(ran.length), hit.length ? many(hit.length, 'finding') + ': ' + hit.slice(0, 8).map(f => f.id + (f.state === 'Not a problem' ? ' (not a problem)' : '')).join(', ') + (hit.length > 8 ? ' and more' : '') : 'Nothing found']; }));
    d.h2('Not done in this work');
    d.table([{ t: 'Activity', w: 44 }, { t: 'Why it matters', w: 56 }], ([!reviewed && !ai && ['Reading by a qualified person', ai ? 'An outside expert may see what this review missed' : 'Software can’t judge whether the rules are fair or complete'], sol.length && !(live && live.tests) && ['Tests against a live contract', proof && proof.runtime === 'exact_match' ? 'The private copy runs the same code, but live balances, holders and other contracts were not used' : 'Deployed behaviour can differ from what people expect'], sol.length && !(proof && proof.runtime) && ['Comparing the source with deployed code', 'The code running on a blockchain may not be this code'], sol.length && ['Running the code in a test network', 'Problems can appear only when steps are combined'], ['Random and mathematical testing', 'It can find rare cases that reading misses'], isToken && ['Selling the token on an exchange', 'A sale can fail for reasons outside this code'], isToken && !holders && ['Who holds the tokens and any locks', 'A few wallets may control most of the supply'], full && ['Testing the live website and its hosting', 'Settings on the server are not visible in the code'], sol.length && ['Economic design', 'A contract can work as written and still lose money'], ...(det.notDone || [])].filter(Boolean)).filter(x => x && ![...(det.done || []), ...(det.doneAs || [])].includes(x[0])));

    /* ---------- Next ---------- */
    H('What to do next');
    const steps = [['Before launch, or before anyone uses it further', open.filter(f => f.sev === 'critical' || f.sev === 'high')], ['Soon after', open.filter(f => f.sev === 'medium')], ['When you next change the code', open.filter(f => f.sev === 'low')], ['Worth doing', typed.filter(f => f.state === 'Open' && f.sev === 'info' && f.fix)]].filter(s => s[1].length);
    if (!files.length) d.para('Ask the project to publish its source code, then have it examined. Until then, be very careful.');
    else if (steps.length) steps.forEach(([t, l]) => { d.h2(t); d.list(l.slice(0, 20).map(f => [b(f.id + ' '), f.title + '. ' + f.fix])); if (l.length > 20) d.para(`${l.length - 20} more are listed in the findings.`); }); else d.para('No open finding needs a change to the code.');
    d.h2('Good practice for any project'); d.list([sol.length || address ? 'Publish the contract address and this report’s code fingerprint together, so people can check they match.' : 'Publish the project version and this report’s code fingerprint together, so people can check they match.', !sol.length && !address ? 'Protect the hosting, domain and GitHub accounts with two-step sign-in.' : tr && tr.owner ? 'Keep owner powers in a wallet that needs several people to approve.' : 'Keep large token balances in a wallet that needs several people to approve.', 'Have the code reviewed again after any change, however small.']);

    /* ---------- Who did the work ---------- */
    H('Who did this work', 260);
    d.facts([['Prepared by', TEAM], ['Named auditors', reviewed ? det.reviewer : (det.auditors || 'None are named in this version')], ['Qualifications and experience', det.auditorQuals || 'None are stated, so none are claimed'], ['Kind of work', det.kindOfWork || 'An internal security assessment by Apptochain. It is not an independent third-party audit and not a certification.'], ['Independence', det.independence || 'Not declared'], ['Approval', det.approvedBy || 'Not yet approved. No named auditor has signed this report.']], { head: 'Item', value: 'Recorded value' });
    if (!det.approvedBy) { d.h2('Approval by an authorised auditor', { keep: 160 }); d.para('Left blank on purpose. It should be filled in only by the person who approves this report.'); d.facts([['Name', ' '], ['Role', ' '], ['Qualifications', ' '], ['Date', ' '], ['Signature', ' ']], { head: 'Field', value: 'To be completed by the approver' }); }

    /* ---------- Appendices ---------- */
    const own = sol.filter(f => !/(^|[/:])(@openzeppelin|openzeppelin[^/]*|solady|solmate|@chainlink|@uniswap)\//i.test(f.name)), order = (own.length ? own : sol).slice().sort((p, q) => (main && q.name === main.file) - (main && p.name === main.file)); let budget = full ? 1600 : 2400; const printed = [], skipped = [];
    order.forEach(f => { const len = f.text.split('\n').length; if (len <= budget || !printed.length) { printed.push(f); budget -= len; } else skipped.push(f); });
    if (det.noSource) printed.length = 0;
    if (printed.length) {
      d.page(); d.h1('Appendix A. Contract source code'); d.para('The code exactly as it was examined. Lines with a finding are tinted. A + marks a long line that continues.' + (skipped.length || own.length < sol.length ? ` ${many(sol.length - printed.length, 'other contract file')} ${sol.length - printed.length === 1 ? 'is' : 'are'} identified by fingerprint only.` : ''));
      printed.forEach(f => { d.h2(f.name, { keep: 60 }); d.para([{ t: 'SHA-256 ' }, m(hashes[f.name])], { size: 8.2, color: P.SOFT }); const hot = new Set(reg.filter(x => x.file === f.name && x.state === 'Open').flatMap(x => x.lines)); d.code(f.text.split(/\r?\n/).map((t, i) => ({ n: i + 1, t, hot: hot.has(i + 1) })), { size: 7.2 }); });
    }
    if (printed.length) d.page(); d.h1((printed.length ? 'Appendix B' : 'Appendix A') + '. Technical record', { keep: 200 });
    d.facts([['Report reference', ref], address && ['Contract', [m(address), ...(explorer ? [{ t: '\n' }, { t: explorer + '/token/' + address, u: explorer + '/token/' + address }] : [])]], address && chain && ['Public source record', [{ t: `https://sourcify.dev/server/v2/contract/${chain.chainId}/${address}`, u: `https://sourcify.dev/server/v2/contract/${chain.chainId}/${address}` }]], (sol.length || address) && ['Compiler', data.compiler || res.compiler || 'Not stated'],
      live && live.codeHash && ['Running code (SHA-256)', [m(live.codeHash)]], live && live.codeSize && ['Running code size', group(live.codeSize) + ' bytes'], live && ['Block used for tests', group(live.block.number) + (live.block.hash ? '\n' + live.block.hash : '')], live && live.holder && ['Wallet used to test a transfer', [{ t: cap(live.holder.kind) + ', ' }, m(live.holder.address)]],
      files.length && ['Code fingerprint', [m(data.fp)]], ['Scanner', 'Apptochain, ' + [(sol.length || !full) && checks.contract + ' contract checks', full && checks.app + ' app checks'].filter(Boolean).join(' and ')]], { head: 'Item', value: 'Value' });
    const fnsNote = main ? (n => `The table lists ${[n.ctor && 'the constructor', many(n.out, 'function') + ' that can be called from outside'].filter(Boolean).join(' and ')}.${n.inside ? ` The ${n.inside} internal ${n.inside === 1 ? 'helper' : 'helpers'} (${n.insideNames.join(', ')}) can only be used inside the contract and ${n.inside === 1 ? 'is' : 'are'} not listed.` : ''}`)(fnCount(main)) : '';
    const fns = decl.filter(c => c.kind === 'contract' || c.kind === 'abstract contract').flatMap(c => c.functions.filter(f => f.body && f.who !== 'Inside only').map(f => [(decl.filter(x => x.kind === 'contract').length > 1 || c !== main ? c.name + '.' : '') + f.name, f.who, f.changes ? 'Yes' : 'No', f.pays ? 'Yes' : 'No', f.line + (f.endLine > f.line ? ' to ' + f.endLine : '')]));
    if (fns.length) { d.h2('Functions and who can call them'); d.table([{ t: 'Function', w: 36 }, { t: 'Who can call it', w: 24 }, { t: 'Changes data', w: 14 }, { t: 'Sends money', w: 14 }, { t: 'Lines', w: 14 }], fns.slice(0, 160)); if (decl.filter(c => c.kind === 'contract').length === 1 && fnsNote) d.para(fnsNote); if (fns.length > 160) d.para(`${fns.length - 160} more functions are not listed here.`); }

    d.contents(2);
    /* The edit copy: everything needed to build this report again, so a mistake can be fixed later in the dashboard.
       Source files printed in Appendix A are kept whole. Other files keep only the lines around a finding, which the report
       already shows, plus their fingerprint, so code that the report does not print is never put into the PDF. */
    if (data.editCopy !== false) try {
      const near = {}; reg.forEach(f => { if (!f.file) return; const set = near[f.file] = near[f.file] || new Set(); (f.lines || []).forEach(l => { for (let i = l - 3; i <= l + 3; i++) set.add(i); }); });
      const whole = new Set(printed.map(f => f.name));
      const slim = files.map(f => whole.has(f.name) ? { name: f.name, text: f.text } : { name: f.name, sha: hashes[f.name], text: f.text.split(/\r?\n/).map((t, i) => (near[f.name] && near[f.name].has(i + 1) ? t : '')).join('\n') });
      const keep = {}; ['kind', 'name', 'repo', 'app', 'result', 'counts', 'now', 'live', 'token', 'proof', 'holders', 'deps', 'compiler', 'proxy', 'from'].forEach(k => { if (data[k] !== undefined) keep[k] = data[k]; });
      d.meta.extra = JSON.stringify({ v: 1, made: Date.now(), data: { ...keep, details: det, files: slim } });
    } catch (e) { d.meta.extra = ''; if (typeof process === 'object' && process.env && process.env.EDIT_DEBUG) console.error('edit copy:', e.message); }
    const bytes = await d.build(), safe = (full ? name : name.replace(/\s*token$/i, '') || name).normalize('NFD').replace(/[^\w .-]+/g, '').trim() || 'Project';
    return { bytes, ref, pages: d.pages.length, score: files.length ? score : null, open: left, filename: `${safe.replace(/ +/g, '-')}-${nftData ? 'NFT' : full ? 'Security' : 'Token'}-Audit-${new Date(now).toISOString().slice(0, 10)}.pdf` };
  }
  /* ---------- Website check report ----------
     buildWebsite(data): data.site is the answer from /api/site (host, version, times, proof method, checks).
     Every line comes from a check that ran. Skipped and failed-to-run checks are listed as such and never counted as passes. */
  const WEBTXT = {
    https: ['Visitors and data travel without encryption, or the site is down.', 'Serve the site over HTTPS with a valid certificate.'],
    redirect: ['A visitor who types the address without https can be sent a fake page on an untrusted network.', 'Redirect every plain HTTP request to HTTPS with a 301 or 308.'],
    hsts: ['Without HSTS a browser may still try plain HTTP first, which can be intercepted.', 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains.'],
    csp: ['Without a strict content security policy, injected script runs with the page’s full power.', 'Add a Content-Security-Policy without unsafe-inline or unsafe-eval in script-src.'],
    nosniff: ['Browsers may treat an uploaded file as script.', 'Send X-Content-Type-Options: nosniff.'],
    frames: ['Another site can show this page in a hidden frame and trick visitors into clicking (clickjacking).', "Send X-Frame-Options: DENY or CSP frame-ancestors 'none'."],
    referrer: ['Full page addresses, which may contain tokens, can leak to other sites.', 'Send Referrer-Policy: strict-origin-when-cross-origin.'],
    permissions: ['Unused features such as the camera stay available to any script on the page.', 'Send a Permissions-Policy that turns off unused features.'],
    banner: ['Version numbers tell attackers which known bugs to try.', 'Hide version numbers in the Server and X-Powered-By headers.'],
    cookies: ['A cookie without these flags can be stolen by script, sent over plain HTTP or used by other sites.', 'Set Secure, HttpOnly and SameSite on session cookies.'],
    cors: ['Another website could read answers meant for a signed-in visitor.', 'Allow only your own origins; never echo Origin when credentials are allowed.'],
    scripts: ['If the other site is hacked, its script runs on this page with full power.', 'Pin fixed third-party scripts with integrity, or host them yourself.'],
    files: ['Secret or internal files can be downloaded by anyone.', 'Remove them from the public site and change any secret they held.'],
    securitytxt: ['People who find a weakness have no clear way to report it.', 'Publish /.well-known/security.txt with a Contact line.']
  };
  const WEBTITLE = { https: 'The site does not answer properly over HTTPS', redirect: 'Plain HTTP does not move visitors to HTTPS', hsts: 'HSTS is missing or too short', csp: 'No strict content security policy for scripts', nosniff: 'Browsers may guess file types', frames: 'Other sites can frame the page', referrer: 'No referrer policy', permissions: 'Unused browser features are not turned off', banner: 'The server shows its software version', cookies: 'Cookies are missing protective flags', cors: 'Other sites may read answers meant for visitors', scripts: 'Scripts from other sites are not pinned', files: 'Secret or internal files are public', securitytxt: 'No security contact is published' };
  async function buildWebsite(data) {
    const s = data.site, det = data.details || {}, now = data.now || s.finishedAt || Date.now(), host = s.host, name = det.project || host, version = det.version || '1.0', title = 'Website Security Check';
    const checks = s.checks || [], failed = checks.filter(c => c.state === 'failed'), states = { passed: 0, failed: 0, skipped: 0, error: 0 }; checks.forEach(c => { states[c.state] = (states[c.state] || 0) + 1; });
    let k = 0; const reg = failed.slice().sort((a, b2) => SEV.indexOf(a.sev) - SEV.indexOf(b2.sev)).map(c => ({ ...c, num: 'WEB-' + String(++k).padStart(2, '0') }));
    const left = {}; SEV.forEach(x => { left[x] = reg.filter(f => f.sev === x).length; });
    const score = data.score(reg.map(f => ({ id: f.id, sev: f.sev, state: '' }))), fp = await sha(JSON.stringify(checks));
    const ref = det.ref || 'APT-WEB-' + host.replace(/^www\./, '').split('.')[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) + '-' + new Date(now).toISOString().slice(0, 10).replace(/-/g, '') + '-' + fp.slice(0, 4).toUpperCase();
    const d = new P.Doc({ title: name + ': ' + title, author: 'Apptochain', subject: 'Website check ' + ref, head: 'Apptochain  |  ' + name.slice(0, 44) + '  |  ' + title, foot: ref + '  |  Version ' + version, date: now });
    d.page(true); d.rect(0, 0, P.PW, P.PH, P.INK); d.rect(0, 0, P.PW, 452, P.GOLD); drawLogo(d);
    d.text('Apptochain', 92, 76, { size: 20, bold: true }); d.text('Website security', P.PW - 48, 76, { size: 11, right: true });
    let y = 214; P.wrap([b(name)], 500, 38).slice(0, 2).forEach(l => { d.drawLine(l, 48, y); y += 42; }); d.text(title, 48, y + 4, { size: 22 }); d.text(host, 48, 424, { size: 10.5, mono: true });
    const W = '#ffffff', G = '#b9c0ca';
    d.text('Prepared by Apptochain', 48, 496, { size: 14, bold: true, color: P.GOLD }); d.text('Security Auditing Team', 48, 513, { size: 14, bold: true, color: P.GOLD }); d.text('Automated checks by the Apptochain scanner.', 48, 531, { size: 10, color: G });
    [['Date', day(now)], ['Reference', ref], ['Version', version], ['Contact', 't.me/apptochain']].forEach((r, i) => { d.text(r[0], 48, 560 + i * 24, { size: 9.5, color: G }); d.text(r[1].slice(0, 34), 126, 560 + i * 24, { size: 10.5, color: W }); });
    d.text(String(score), 346, 560, { size: 66, bold: true, color: W }); d.text('out of 100, Apptochain internal score', 346, 582, { size: 10.5, color: G });
    SEV.forEach((x, i) => { const Y = 612 + i * 20, top = Math.max(1, ...SEV.map(q => left[q])); d.text(NAME[x], 346, Y, { size: 10, color: W }); d.rect(402, Y - 8, 118, 8, '#2b3037'); if (left[x]) d.rect(402, Y - 8, 118 * left[x] / top, 8, { critical: '#ff7185', high: '#ff9c66', medium: '#f2c552', low: '#7fbcf5', info: '#a9b0bb' }[x]); d.text(String(left[x]), 547, Y, { size: 10, bold: true, color: W, right: true }); });
    d.text('Failed checks by harm', 346, 720, { size: 9, color: G });

    d.page(); d.h1('Document details');
    d.facts([['Project', name], ['Website', [m('https://' + host)]], ['Prepared by', TEAM_NAME], ['Report reference', ref], ['Version and date', version + ', ' + day(now)], ['Status', det.status || (det.approvedBy ? 'Approved' : 'Automated check. Not reviewed by a named auditor.')], ['Checked by', 'The Apptochain scanner, ' + s.version], ['Proof of control', s.proof === 'dns' ? 'DNS TXT record at _apptochain.' + host : s.proof === 'file' ? 'File at https://' + host + '/.well-known/apptochain-verify.txt' : 'Not recorded'], ['Checks ran', when(s.startedAt) + ' to ' + when(s.finishedAt)], ['Results fingerprint (SHA-256)', [m(fp)]]]);
    d.para('This report records automated, read-only checks of the live website. They found what the checks below can see from outside. No person has reviewed the site for this report.');
    let n = 0; const H = t => d.h1(++n + '. ' + t);
    d.page(); H('Summary');
    const worst = SEV.find(x => left[x] && x !== 'info');
    d.para([b('Outcome: '), worst ? `${cap(words(reg.filter(f => f.sev !== 'info').length))} ${reg.filter(f => f.sev !== 'info').length === 1 ? 'check' : 'checks'} failed with a real weakness, the worst rated ${NAME[worst].toLowerCase()}.` : reg.length ? 'Only small points were found.' : 'Every check that ran passed.']);
    d.para([b('Score: ' + score + ' out of 100. '), 'This is Apptochain’s internal score, worked out as shown in section 3. It counts only failed checks. It is not a probability that the site is safe, not a certification, and not a guarantee that the site has no vulnerabilities. Skipped checks and checks that could not run are not counted as passes.']);
    d.table([{ t: 'Result', w: 40 }, { t: 'Checks', w: 20 }, { t: 'What it means', w: 40 }], [['Passed', String(states.passed), 'The site did what the check expects'], ['Failed', String(states.failed), 'Listed as a finding below'], ['Skipped', String(states.skipped), 'Not applicable, or not visible to this check'], ['Could not run', String(states.error), 'An error stopped the check; see the reason']]);
    d.table([{ t: 'Harm', w: 40 }, { t: 'Failed checks', w: 60 }], SEV.map(x => [{ chip: NAME[x], c: COLOR[x] }, String(left[x])]));
    H('What was checked');
    d.para(`The checks looked at the public home page of ${host}, the plain HTTP address, and a short list of files that should never be public. ${s.requests ? 'They made ' + s.requests + ' GET requests in total.' : ''} The site’s owner proved control before the checks ran.`);
    d.para([b('Not part of this work: '), 'pages behind a login, forms and their handling, server code, the database, hosting accounts, other pages and subdomains, certificate and TLS details, load or stress testing, and anything that would change data on the site.']);
    H('How it was checked');
    d.list([[b('Proof of control. '), 'The owner published a value tied to this host, by file or DNS record, and the scanner confirmed it before running.'], [b('Safe requests only. '), 'Only GET requests, each with a 7-second limit and a size limit, at most 30 in total. Addresses that point to private networks are refused, and redirects to other sites are not followed.'], [b('Evidence. '), 'Each result quotes what the site actually sent: a header, a status code or the start of a file. A file is only reported as exposed if its content looks real, so catch-all pages are not flagged.']]);
    d.h2('How the score is worked out');
    d.para('Each failed check adds points for its harm: critical 60, high 25, medium 8, low 2, note 0. The score is 100 × e^(−points ÷ 60), rounded. A failed critical check caps it at 39, and a failed high one at 69.');
    const PTS = { critical: 60, high: 25, medium: 8, low: 2, info: 0 }, sum = reg.reduce((a, f) => a + PTS[f.sev], 0);
    d.para([b('This report: '), sum ? SEV.filter(x => left[x] && PTS[x]).map(x => many(left[x], NAME[x].toLowerCase() + ' failure') + ' = ' + left[x] * PTS[x] + ' points').join('; ') + '. 100 × e^(−' + sum + ' ÷ 60) = ' + (100 * Math.exp(-sum / 60)).toFixed(1) + ', which gives ' + score + '.' : 'No failed check adds points, so the score is 100. That means only that these checks passed.']);
    H('All results');
    d.table([{ t: 'Check', w: 34 }, { t: 'Result', w: 13 }, { t: 'Harm', w: 11 }, { t: 'Evidence', w: 42 }], checks.map(c => [c.name, [{ t: c.state === 'error' ? 'Could not run' : cap(c.state), b: true, c: c.state === 'passed' ? '#12704a' : c.state === 'failed' ? COLOR.critical : '#525964' }], c.state === 'failed' ? NAME[c.sev] : '-', c.evidence || '']), { size: 8.2 });
    H('Findings in detail');
    if (!reg.length) d.para('No check failed, so there is nothing to list.');
    reg.forEach(f => {
      d.h2([b(f.num + '  '), b(WEBTITLE[f.id] || f.name)], { keep: 160 });
      d.facts([['Harm', NAME[f.sev]], ['Status', 'Open'], ['Found by', 'Apptochain scanner, automated'], ['Check', f.id]]);
      d.para([b('What we saw: '), f.evidence]);
      if (WEBTXT[f.id]) d.para([b('What can go wrong: '), WEBTXT[f.id][0]]);
      d.para([b('How to fix it: '), f.fix || (WEBTXT[f.id] || [])[1] || '']);
      d.para([b('Before closing it: '), 'run the website check again and confirm this check passes.']);
    });
    H('Limitations');
    d.table([{ t: 'Not done', w: 44 }, { t: 'Why it matters', w: 56 }], [['Certificate and TLS settings', 'Weak TLS versions or an expiring certificate would not show here'], ['Pages behind a login', 'Most serious web weaknesses are in signed-in areas'], ['Forms, uploads and APIs', 'Injection and access-control bugs need testing these directly'], ['Other pages and subdomains', 'Only the home page and a few known file paths were requested'], ['Server code and hosting settings', 'Settings that do not appear in answers cannot be seen'], ['Review by a person', 'These are automated checks; a person may find what they miss']]);
    H('Who did this work');
    d.facts([['Prepared by', TEAM_NAME], ['Kind of work', 'Automated, read-only checks by the Apptochain scanner. Not an independent audit and not a certification.'], ['Named auditors', det.auditors || 'None. No person has reviewed this report'], ['Approval', det.approvedBy || 'Not yet approved. No named auditor has signed this report.']]);
    d.page(); d.h1('Appendix. Technical record');
    d.facts([['Scanner', s.version], ['Host', host], ['Proof method', s.proof || 'Not recorded'], ['Started', when(s.startedAt)], ['Finished', when(s.finishedAt)], ['Requests made', String(s.requests || 0)], ['Results fingerprint (SHA-256)', [m(fp)]]], { head: 'Item', value: 'Value' });
    d.para('The results fingerprint is the SHA-256 of the recorded results. If any result changes, the fingerprint changes.');
    const bytes = await d.build();
    return { bytes, ref, pages: d.pages.length, score, open: left, fingerprint: fp, filename: host.replace(/[^a-z0-9.-]/g, '') + '-Website-Check-' + new Date(now).toISOString().slice(0, 10) + '.pdf' };
  }
  const TEAM_NAME = 'Apptochain Security Auditing Team';
  return { build, buildWebsite, mainOf, fingerprint };
});
