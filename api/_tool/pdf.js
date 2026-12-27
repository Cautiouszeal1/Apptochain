/* A small PDF writer. It lays out headings, paragraphs, tables, code and diagrams, then builds
   contents with page numbers, bookmarks and links. It uses the fonts built into every PDF reader.
   Runs in the browser (window.ApptoPDF) and in Node (require). No dependencies. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoPDF = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Character widths of Helvetica and Helvetica Bold, from code 32
  const H=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  B=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
  const PW = 595.28, PH = 841.89, LEFT = 48, WIDTH = PW - 96, TOP = 78, END = PH - 62;
  const INK = '#14161a', SOFT = '#525964', LINE = '#d3d7dd', PANEL = '#f3f4f6', GOLD = '#f3ba2f', BLUE = '#1a5d9e';

  const CP = { 0x20AC: 128, 0x201A: 130, 0x0192: 131, 0x201E: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02C6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017D: 142, 0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02DC: 152, 0x2122: 153, 0x0161: 154, 0x203A: 155, 0x0153: 156, 0x017E: 158, 0x0178: 159 };
  const SWAP = { '\u2212': '-', '\u2192': '->', '\u2190': '<-', '\u2265': '>=', '\u2264': '<=', '\u2260': '!=', '\u00a0': ' ', '\u2011': '-', '\u2009': ' ', '\u202f': ' ' };
  // To the PDF's own character set. In code, anything it lacks is shown by its code, so nothing is hidden.
  function enc(s, code) {
    let o = '';
    for (const ch of String(s === null || s === undefined ? '' : s)) {
      const c = ch.codePointAt(0);
      if (c === 9) o += '  '; else if (c === 10 || c === 13) o += ' ';
      else if (c < 32 || (c > 126 && c < 160)) { if (code) o += '<U+' + c.toString(16).toUpperCase().padStart(4, '0') + '>'; }
      else if (c < 127 || (c > 160 && c < 256)) o += String.fromCharCode(c);
      else if (CP[c]) o += String.fromCharCode(CP[c]);
      else if (SWAP[ch]) o += SWAP[ch];
      else { const base = code ? '' : ch.normalize('NFD')[0]; o += base && base.charCodeAt(0) < 127 ? base : '<U+' + c.toString(16).toUpperCase().padStart(4, '0') + '>'; }
    }
    return o;
  }
  const measure = (b, font, size) => { if (font > 2) return b.length * .6 * size; const t = font === 2 ? B : H; let w = 0; for (let i = 0; i < b.length; i++) w += t[b.charCodeAt(i) - 32] || 556; return w * size / 1000; };
  const esc = b => { let o = ''; for (let i = 0; i < b.length; i++) { const c = b.charCodeAt(i); o += c === 40 || c === 41 || c === 92 ? '\\' + b[i] : c > 126 ? '\\' + c.toString(8).padStart(3, '0') : b[i]; } return o; };
  const rgb = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const n2 = x => (Math.round(x * 100) / 100).toString();

  function Doc(meta) {
    this.meta = meta; this.pages = []; this.toc = []; this.y = 0; this.x = LEFT; this.w = WIDTH;
  }
  const D = Doc.prototype;
  D.page = function (plain) { this.cur = { ops: [], links: [], plain: !!plain }; this.pages.push(this.cur); this.y = TOP; return this; };
  D.room = function (h) { if (this.y + h > END) this.page(); return this; };
  D.gap = function (h) { this.y += h; return this; };

  /* Drawing. y runs down the page. */
  D.rect = function (x, y, w, h, fill, stroke, lw) { this.cur.ops.push((fill ? rgb(fill) + ' rg ' : '') + (stroke ? rgb(stroke) + ' RG ' + (lw || .8) + ' w ' : '') + [n2(x), n2(PH - y - h), n2(w), n2(h)].join(' ') + ' re ' + (fill && stroke ? 'B' : fill ? 'f' : 'S')); return this; };
  D.line = function (x1, y1, x2, y2, color, lw) { this.cur.ops.push(rgb(color || LINE) + ' RG ' + (lw || .6) + ' w ' + [n2(x1), n2(PH - y1)].join(' ') + ' m ' + [n2(x2), n2(PH - y2)].join(' ') + ' l S'); return this; };
  D.path = function (pts, color, lw) { this.cur.ops.push('1 J 1 j ' + rgb(color) + ' RG ' + lw + ' w ' + pts.map((p, i) => n2(p[0]) + ' ' + n2(PH - p[1]) + (i ? ' l' : ' m')).join(' ') + ' S 0 J 0 j'); return this; };
  D.shape = function (rings, color) { this.cur.ops.push(rgb(color) + ' rg ' + rings.map(r => r.map((p, i) => n2(p[0]) + ' ' + n2(PH - p[1]) + (i ? ' l' : ' m')).join(' ') + ' h').join(' ') + ' f*'); return this; };
  D.text = function (s, x, y, o) { o = o || {}; const f = o.mono ? (o.bold ? 4 : 3) : o.bold ? 2 : 1, size = o.size || 10, b = o.raw ? s : enc(s, o.mono), w = measure(b, f, size), at = o.right ? x - w : o.mid ? x - w / 2 : x; if (b) this.cur.ops.push(`BT /F${f} ${n2(size)} Tf ${rgb(o.color || INK)} rg ${n2(at)} ${n2(PH - y)} Td (${esc(b)}) Tj ET`); if (o.url || o.to) this.cur.links.push({ x: at, y: y - size, w, h: size * 1.3, url: o.url, to: o.to }); return w; };

  /* Wrapping. Text is a string, or a list of runs { t, b, m, c, u } for bold, mono, colour and link. */
  function wrap(input, width, size) {
    const runs = (Array.isArray(input) ? input : [{ t: input }]).map(r => (typeof r === 'string' ? { t: r } : r)), lines = [];
    let line = [], lw = 0;
    const push = () => { while (line.length && line[line.length - 1].s === ' ') lw -= line.pop().w; lines.push(line); line = []; lw = 0; };
    runs.forEach(r => {
      const font = r.m ? (r.b ? 4 : 3) : r.b ? 2 : 1, sz = r.m ? size * .94 : size;
      String(r.t === null || r.t === undefined ? '' : r.t).split('\n').forEach((part, pi) => {
        if (pi) push();
        (enc(part, r.m).match(/ +|[^ ]+/g) || []).forEach(word => {
          if (word[0] === ' ') { if (line.length) { const w = measure(' ', font, sz); line.push({ s: ' ', w, font, sz, r }); lw += w; } return; }
          let rest = word;
          while (rest) {
            let w = measure(rest, font, sz);
            if (lw + w <= width) { line.push({ s: rest, w, font, sz, r }); lw += w; break; }
            if (line.some(x => x.s !== ' ') && w <= width) { push(); continue; }
            // Longer than a whole line, such as a fingerprint: break it
            let k = rest.length; while (k > 1 && measure(rest.slice(0, k), font, sz) > width - lw) k--;
            if (k <= 1 && line.length) { push(); continue; }
            const cut = rest.slice(0, k); w = measure(cut, font, sz); line.push({ s: cut, w, font, sz, r }); lw += w; rest = rest.slice(k); if (rest) push();
          }
        });
      });
    });
    push();
    return lines;
  }
  D.drawLine = function (segs, x, y, color) {
    let at = x;
    for (let i = 0; i < segs.length;) {
      let j = i, s = '', w = 0; while (j < segs.length && segs[j].r === segs[i].r) { s += segs[j].s; w += segs[j].w; j++; }
      const g = segs[i]; if (s.trim()) this.cur.ops.push(`BT /F${g.font} ${n2(g.sz)} Tf ${rgb(g.r.c || (g.r.u ? BLUE : color) || INK)} rg ${n2(at)} ${n2(PH - y)} Td (${esc(s)}) Tj ET`);
      if (g.r.u) this.cur.links.push({ x: at, y: y - g.sz, w, h: g.sz * 1.35, url: g.r.u });
      at += w; i = j;
    }
  };
  D.para = function (t, o) {
    o = o || {}; const size = o.size || 10, lead = o.lead || size * 1.5, x = (o.x || this.x) + (o.indent || 0), w = (o.w || this.w) - (o.indent || 0), lines = wrap(t, w, size);
    if (lines.length < 4) this.room(lines.length * lead); else this.room(2 * lead);
    lines.forEach((l, i) => { if (this.y + lead > END) this.page(); if (!i && o.bullet) this.text('\u2022', x - 11, this.y + size, { size }); this.drawLine(l, x, this.y + size, o.color); this.y += lead; });
    this.y += o.after === undefined ? 7 : o.after; return this;
  };
  D.list = function (items, o) { items.forEach((t, i) => this.para(t, { ...(o || {}), indent: 14, bullet: true, after: i === items.length - 1 ? 8 : 3 })); return this; };
  D.h1 = function (t, o) { o = o || {}; this.room(o.keep || 120); if (this.y > TOP) this.y += 14; this.toc.push({ t, page: this.cur, y: this.y }); wrap([{ t, b: true }], this.w, 19).forEach(l => { this.drawLine(l, this.x, this.y + 18); this.y += 24; }); this.y += 8; return this; };
  D.h2 = function (t, o) { o = o || {}; this.room(o.keep || 70); this.y += this.y > TOP ? 8 : 0; wrap(Array.isArray(t) ? t : [{ t, b: true }], this.w, 12.5).forEach(l => { this.drawLine(l, this.x, this.y + 12.5); this.y += 17; }); this.y += 4; return this; };

  /* cols: [{ t, w }] with w as a share of the width. A cell is text, runs, or { chip, c }. */
  D.table = function (cols, rows, o) {
    o = o || {}; const size = o.size || 8.8, lead = size * 1.42, pad = 6, sum = cols.reduce((n, c) => n + c.w, 0), ws = cols.map(c => c.w / sum * this.w);
    const head = () => { const ls = cols.map((c, i) => wrap([{ t: c.t, b: true }], ws[i] - 12, size)), h = Math.max(...ls.map(l => l.length)) * lead + pad * 2 - 1; this.rect(this.x, this.y, this.w, h, PANEL); let x = this.x; ls.forEach((l, i) => { l.forEach((s, k) => this.drawLine(s, x + 6, this.y + pad + size + k * lead)); x += ws[i]; }); this.y += h; this.line(this.x, this.y, this.x + this.w, this.y, INK, 1.1); };
    const measureRow = r => cols.map((c, i) => { const v = r[i]; return v && v.chip ? [v] : wrap(v === undefined || v === null || v === '' ? '-' : v, ws[i] - 12, size); });
    const first = rows.length ? Math.max(...measureRow(rows[0]).map(l => l.length)) * lead + pad * 2 : 0;
    this.room(Math.min(34 + first, 260)); head();
    rows.forEach(r => {
      let cells = measureRow(r);
      while (cells.some(l => l.length)) {
        const need = Math.max(...cells.map(l => l.length)), left = Math.floor((END - this.y - pad * 2) / lead);
        if (left < Math.min(need, 3)) { this.page(); head(); continue; }
        const take = Math.min(need, left), h = take * lead + pad * 2 - 2; let x = this.x;
        cells.forEach((l, i) => { l.slice(0, take).forEach((s, k) => { if (s.chip) this.chip(s.chip, x + 6, this.y + pad - 1.5, s.c, size); else this.drawLine(s, x + 6, this.y + pad + size - 1 + k * lead); }); x += ws[i]; });
        cells = cells.map(l => l.slice(take)); this.y += h; this.line(this.x, this.y, this.x + this.w, this.y);
      }
    });
    this.y += o.after === undefined ? 14 : o.after; return this;
  };
  D.chip = function (t, x, y, color, size) { const b = enc(t), w = measure(b, 2, size) + 10; this.rect(x, y, w, size + 5.5, color); this.text(t, x + 5, y + size + .6, { size, bold: true, color: '#ffffff' }); return w; };
  D.facts = function (rows, o) { return this.table([{ t: (o && o.head) || 'Item', w: 30 }, { t: (o && o.value) || 'Recorded value', w: 70 }], rows.filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== ''), o); };
  D.bars = function (items) { this.room(items.length * 19 + 8); const top = Math.max(1, ...items.map(i => i.n)); items.forEach(i => { this.text(i.t, this.x, this.y + 10, { size: 9.2 }); this.rect(this.x + 92, this.y + 1.5, 300, 10, PANEL); if (i.n) this.rect(this.x + 92, this.y + 1.5, 300 * i.n / top, 10, i.c); this.text(String(i.n), this.x + 402, this.y + 10, { size: 9.2, bold: true }); this.y += 19; }); this.y += 8; return this; };

  /* Code with line numbers. rows: [{ n, t, hot, good }]. hot marks a faulty line in red, good a repaired one in green */
  D.code = function (rows, o) {
    o = o || {}; const size = o.size || 7.6, lead = size * 1.42, gut = 34, max = Math.floor((this.w - gut - 8) / (.6 * size));
    this.room(Math.min(rows.length, 4) * lead + 10); this.y += 3;
    rows.forEach(r => {
      const b = enc(r.t, true), parts = []; for (let i = 0; i < Math.max(1, b.length); i += max) parts.push(b.slice(i, i + max));
      parts.forEach((p, i) => { if (this.y + lead > END) this.page(); this.rect(this.x, this.y, this.w, lead + .3, r.hot ? (r.good ? '#dcf1e6' : '#fbdfe3') : PANEL); if (r.hot) this.rect(this.x, this.y, 2.5, lead + .3, r.good ? '#12704a' : '#ab0020'); if (!i && r.n) this.text(String(r.n), this.x + gut - 8, this.y + size + .7, { size, mono: true, color: SOFT, right: true }); if (i) this.text('+', this.x + gut - 8, this.y + size + .7, { size, mono: true, color: SOFT, right: true }); this.text(p, this.x + gut, this.y + size + .7, { size, mono: true, raw: true }); this.y += lead; });
    });
    this.y += o.after === undefined ? 10 : o.after; return this;
  };

  /* Boxes in rows, joined by lines. rows: [[{ id, t, s }]], links: [[from, to]] */
  D.diagram = function (rows, links) {
    const bh = 44, gapY = 30, gapX = 14, height = rows.length * bh + (rows.length - 1) * gapY, at = {};
    this.room(height + 16); this.y += 4;
    rows.forEach((r, i) => { const bw = Math.min(230, (this.w - gapX * (r.length - 1)) / r.length), total = bw * r.length + gapX * (r.length - 1); r.forEach((b, k) => { at[b.id] = { x: this.x + (this.w - total) / 2 + k * (bw + gapX), y: this.y + i * (bh + gapY), w: bw, b, row: i }; }); });
    links.forEach(([a, b]) => { const p = at[a], q = at[b]; if (!p || !q || p === q) return; if (p.row === q.row) { const l = p.x < q.x ? p : q, m = l === p ? q : p; this.line(l.x + l.w, l.y + bh / 2, m.x, m.y + bh / 2, SOFT, 1); } else { const u = p.row < q.row ? p : q, d = u === p ? q : p; this.line(u.x + u.w / 2, u.y + bh, d.x + d.w / 2, d.y, SOFT, 1); } });
    Object.values(at).forEach(a => { this.rect(a.x, a.y, a.w, bh, '#ffffff', INK, 1); this.rect(a.x, a.y, 4, bh, a.b.c || GOLD); const fit = (t, f, s) => { let b = enc(t); if (measure(b, f, s) > a.w - 20) { while (b.length > 3 && measure(b + '...', f, s) > a.w - 20) b = b.slice(0, -1); b += '...'; } return b; }; this.text(fit(a.b.t, 2, 9.4), a.x + 12, a.y + (a.b.s ? 19 : 26), { size: 9.4, bold: true, raw: true }); if (a.b.s) this.text(fit(a.b.s, 1, 8.2), a.x + 12, a.y + 32, { size: 8.2, color: SOFT, raw: true }); });
    this.y += height + 16; return this;
  };

  /* Contents, placed after a given number of pages */
  D.contents = function (after) {
    const per = 30, list = this.toc, count = Math.max(1, Math.ceil(list.length / per)), made = [], body = this.pages; this.pages = [];
    for (let k = 0; k < count; k++) { this.page(); made.push(this.cur); }
    this.pages = [...body.slice(0, after), ...made, ...body.slice(after)];
    made.forEach((pg, k) => { this.cur = pg; this.y = TOP; if (!k) { this.text('Contents', this.x, this.y + 18, { size: 19, bold: true }); this.y += 38; } list.slice(k * per, (k + 1) * per).forEach(e => { this.text(e.t, this.x, this.y + 10, { size: 10, to: e }); this.text(String(this.pages.indexOf(e.page) + 1), this.x + this.w, this.y + 10, { size: 10, right: true, to: e }); this.y += 15.5; this.line(this.x, this.y, this.x + this.w, this.y); this.y += 5; }); });
    return this;
  };

  async function pack(s) {
    const raw = Uint8Array.from(s, c => c.charCodeAt(0));
    if (typeof CompressionStream === 'undefined') return { data: raw, flate: false };
    try { const st = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate')); return { data: new Uint8Array(await new Response(st).arrayBuffer()), flate: true }; } catch (e) { return { data: raw, flate: false }; }
  }
  const pdfText = s => { let o = 'FEFF'; for (const u of String(s)) for (let i = 0; i < u.length; i++) o += u.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0'); return '<' + o + '>'; };

  D.build = async function () {
    const m = this.meta, total = this.pages.length;
    this.pages.forEach((p, i) => { if (p.plain) return; this.cur = p; this.text(m.head || '', LEFT, 40, { size: 8.4, color: SOFT }); if (m.mark) this.text(m.mark, LEFT + WIDTH, 40, { size: 8.4, color: SOFT, right: true }); this.line(LEFT, 50, LEFT + WIDTH, 50); this.line(LEFT, PH - 46, LEFT + WIDTH, PH - 46); this.text(m.foot || '', LEFT, PH - 32, { size: 8.4, color: SOFT }); this.text('Page ' + (i + 1) + ' of ' + total, LEFT + WIDTH, PH - 32, { size: 8.4, color: SOFT, right: true }); });
    const parts = [], offs = [0]; let size = 0;
    const put = x => { const b = typeof x === 'string' ? Uint8Array.from(x, c => c.charCodeAt(0)) : x; parts.push(b); size += b.length; };
    const obj = (n, body) => { offs[n] = size; put(n + ' 0 obj\n'); put(body); put('\nendobj\n'); };
    put('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n');
    const base = 8, pid = i => base + i * 2, out0 = base + total * 2, extra = m.extra ? out0 + (this.toc.length ? this.toc.length + 1 : 0) : 0;
    obj(1, `<< /Type /Catalog /Pages 2 0 R /Lang (en) /ViewerPreferences << /DisplayDocTitle true >>${this.toc.length ? ` /Outlines ${out0} 0 R /PageMode /UseOutlines` : ''}${extra ? ` /ApptoEdit ${extra} 0 R` : ''} >>`);
    obj(2, `<< /Type /Pages /Count ${total} /Kids [${this.pages.map((_, i) => pid(i) + ' 0 R').join(' ')}] >>`);
    ['Helvetica', 'Helvetica-Bold', 'Courier', 'Courier-Bold'].forEach((f, i) => obj(3 + i, `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`));
    const d = new Date(m.date || Date.now()), z = v => String(v).padStart(2, '0');
    obj(7, `<< /Title ${pdfText(m.title)} /Author ${pdfText(m.author || '')} /Subject ${pdfText(m.subject || '')} /Creator (Apptochain) /Producer (Apptochain report builder) /CreationDate (D:${d.getUTCFullYear()}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z) >>`);
    const dest = e => `[${pid(this.pages.indexOf(e.page))} 0 R /XYZ 0 ${n2(PH - e.y + 12)} 0]`;
    for (let i = 0; i < total; i++) {
      const p = this.pages[i], s = await pack(p.ops.join('\n'));
      const links = p.links.map(l => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${[l.x, PH - l.y - l.h, l.x + l.w, PH - l.y].map(n2).join(' ')}] ${l.url ? `/A << /S /URI /URI (${esc(enc(l.url))}) >>` : '/Dest ' + dest(l.to)} >>`);
      obj(pid(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${pid(i) + 1} 0 R${links.length ? ' /Annots [' + links.join('\n') + ']' : ''} >>`);
      offs[pid(i) + 1] = size; put(`${pid(i) + 1} 0 obj\n<< /Length ${s.data.length}${s.flate ? ' /Filter /FlateDecode' : ''} >>\nstream\n`); put(s.data); put('\nendstream\nendobj\n');
    }
    let last = out0 - 1;
    if (this.toc.length) {
      const k = this.toc.length; obj(out0, `<< /Type /Outlines /First ${out0 + 1} 0 R /Last ${out0 + k} 0 R /Count ${k} >>`);
      this.toc.forEach((e, i) => obj(out0 + 1 + i, `<< /Title ${pdfText(e.t)} /Parent ${out0} 0 R${i ? ` /Prev ${out0 + i} 0 R` : ''}${i < k - 1 ? ` /Next ${out0 + 2 + i} 0 R` : ''} /Dest ${dest(e)} >>`)); last = out0 + k;
    }
    // The report's edit copy, as UTF-8 JSON in one compressed stream. PDF readers ignore it; the dashboard reads it to fix mistakes.
    if (extra) { const u = new TextEncoder().encode(m.extra); let bin = ''; for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); const s = await pack(bin); offs[extra] = size; put(`${extra} 0 obj\n<< /Type /ApptoEdit /Length ${s.data.length}${s.flate ? ' /Filter /FlateDecode' : ''} >>\nstream\n`); put(s.data); put('\nendstream\nendobj\n'); last = extra; }
    const xref = size; put(`xref\n0 ${last + 1}\n0000000000 65535 f \n` + offs.slice(1, last + 1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${last + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(size); let at = 0; parts.forEach(b => { out.set(b, at); at += b.length; });
    return out;
  };

  return { Doc, wrap, enc, measure, PW, PH, LEFT, WIDTH, TOP, END, INK, SOFT, LINE, PANEL, GOLD, BLUE };
});
