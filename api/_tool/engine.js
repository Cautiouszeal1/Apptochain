/* Apptochain scan engine.
   Reads Solidity source, finds known risk patterns and lists what the owner can do.
   Runs in the browser (window.ApptoEngine) and in Node (require). No dependencies. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoEngine = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- Reading the source ---------- */

  const TOKEN = /(\s+)|(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?)|(0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)|([A-Za-z_$][\w$]*)|(>>>=|<<=|>>=|>>>|\*\*|=>|==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|\|=|&=|\^=|<<|>>|->|:=|[\s\S])/g;
  const KINDS = [null, null, 'comment', 'str', 'num', 'id', 'p'];

  function lex(src) {
    const T = [], comments = [];
    let line = 1, m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(src))) {
      const v = m[0];
      if (m[1] === undefined) {
        let k = 2; while (m[k] === undefined) k++;
        (k === 2 ? comments : T).push({ k: KINDS[k], v, at: m.index, line });
      }
      if (m[1] !== undefined || m[2] !== undefined) for (let i = 0; i < v.length; i++) if (v.charCodeAt(i) === 10) line++;
    }
    return { T, comments };
  }

  // For each bracket, the index of its partner. An unclosed bracket runs to the end.
  function pair(T) {
    const P = new Int32Array(T.length).fill(-1), stack = [], open = { ')': '(', ']': '[', '}': '{' };
    T.forEach((t, i) => {
      if (t.k !== 'p') return;
      if (t.v === '(' || t.v === '[' || t.v === '{') stack.push(i);
      else if (open[t.v]) {
        let s = stack.length - 1;
        while (s >= 0 && T[stack[s]].v !== open[t.v]) s--;
        if (s < 0) return;
        for (let x = stack.length - 1; x > s; x--) P[stack[x]] = i;
        P[stack[s]] = i; P[i] = stack[s]; stack.length = s;
      }
    });
    stack.forEach(i => { P[i] = T.length - 1; });
    return P;
  }

  const VIS = new Set(['public', 'private', 'internal', 'external']);
  const MUT = new Set(['payable', 'view', 'pure', 'constant', 'nonpayable']);
  const VARWORDS = new Set(['public', 'private', 'internal', 'constant', 'immutable', 'override', 'transient']);
  const LOC = new Set(['memory', 'storage', 'calldata']);
  const ELEM = /^(u?int\d*|address|bool|string|bytes\d*|byte|var|u?fixed\w*)$/;
  const NOTTYPE = new Set(['return', 'delete', 'new', 'emit', 'else', 'throw', 'do', 'unchecked', 'assembly', 'try', 'catch', 'if', 'for', 'while', 'continue', 'break', 'returns', 'import', 'revert', 'require', 'assert', 'is', 'using', 'memory', 'storage', 'calldata', 'payable', 'true', 'false', 'this', 'super', 'let', 'switch', 'case', 'default', 'wei', 'gwei', 'ether', 'seconds', 'minutes', 'hours', 'days', 'weeks', 'years', '_']);
  const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<=', '>>=', '>>>=']);

  function parse(src, file) {
    const { T, comments } = lex(src), P = pair(T);
    const u = { file, src, T, P, comments, lines: src.split('\n'), pragmas: [], imports: [], contracts: [] };
    const n = T.length, v = i => (i >= 0 && i < n ? T[i].v : '');
    const until = (i, stop, end) => { for (; i < end; i++) { if (v(i) === stop) return i; if (P[i] > i) i = P[i]; } return Math.min(i, n - 1); };
    const text = (a, b) => T.slice(a, b + 1).map(t => t.v).join('');

    function params(a, b) {
      const out = [];
      for (let i = a; i <= b;) {
        const e = until(i, ',', b + 1), end = v(e) === ',' && e <= b ? e - 1 : b;
        const last = end > i && T[end].k === 'id' && !LOC.has(v(end)) && v(end) !== 'payable' ? end : -1;
        const type = T.slice(i, last < 0 ? end + 1 : last).filter(t => !LOC.has(t.v)).map(t => t.v).join('');
        const loc = T.slice(i, end + 1).map(t => t.v).find(x => LOC.has(x)) || '';
        if (type) out.push({ name: last < 0 ? '' : v(last), type, loc });
        i = end + 2;
      }
      return out;
    }

    function callable(k, close, c) {
      const kind = v(k), f = { c, u, kind, name: kind, params: [], returns: [], vis: '', mut: '', mods: [], tok: k, line: T[k].line, bs: -1, be: -1 };
      let j = k + 1;
      if ((kind === 'function' || kind === 'modifier') && T[j] && T[j].k === 'id') f.name = v(j++);
      else if (kind === 'function') { f.kind = 'fallback'; f.name = 'fallback'; }
      if (v(j) === '(') { f.params = params(j + 1, P[j] - 1); j = P[j] + 1; }
      for (; j < close && v(j) !== '{' && v(j) !== ';'; j++) {
        const x = v(j);
        if (VIS.has(x)) f.vis = x;
        else if (MUT.has(x)) f.mut = x;
        else if (x === 'override') { if (v(j + 1) === '(') j = P[j + 1]; }
        else if (x === 'returns') { if (v(j + 1) === '(') { f.returns = params(j + 2, P[j + 1] - 1); j = P[j + 1]; } }
        else if (T[j].k === 'id' && x !== 'virtual') {
          while (v(j + 1) === '.') j += 2;
          const mod = { name: v(j), tok: j };
          if (v(j + 1) === '(') j = P[j + 1];
          f.mods.push(mod);
        } else if (P[j] > j) j = P[j];
      }
      f.end = j;
      if (v(j) === '{') { f.bs = j; f.be = P[j]; f.end = P[j]; }
      f.endLine = T[Math.min(f.end, n - 1)].line;
      if (c && c.name === f.name && f.kind === 'function') f.oldCtor = true;
      return f;
    }

    function contract(i) {
      const start = i, abstract = v(i) === 'abstract';
      if (abstract) i++;
      const c = { u, kind: v(i), abstract, name: v(i + 1), bases: [], vars: [], fns: [], mods: [], structs: [], line: T[start].line };
      const open = until(i + 2, '{', n);
      // until() skips brackets, so look for the brace directly
      let o = i + 2; while (o < n && v(o) !== '{') { if (v(o) === '(') o = P[o]; o++; }
      for (let j = i + 2; j < o; j++) {
        if (v(j) === '(') { j = P[j]; continue; }
        if (T[j].k === 'id' && v(j) !== 'is' && v(j + 1) !== '.') c.bases.push(v(j));
      }
      const close = o < n ? P[o] : open;
      c.bs = o; c.be = close; c.endLine = T[Math.min(close, n - 1)].line;
      for (let k = o + 1; k < close;) {
        const x = v(k);
        if (x === 'function' || x === 'modifier' || x === 'constructor' || ((x === 'fallback' || x === 'receive') && v(k + 1) === '(')) {
          const f = callable(k, close, c); (x === 'modifier' ? c.mods : c.fns).push(f); k = f.end + 1;
        } else if (x === 'struct' || x === 'enum') {
          const b = k + 2; if (x === 'struct') c.structs.push(v(k + 1)); k = (v(b) === '{' ? P[b] : b) + 1;
        } else if (x === 'event' || x === 'using' || (x === 'error' && v(k + 2) === '(') || (x === 'type' && v(k + 2) === 'is')) k = until(k, ';', close) + 1;
        else if (x === ';') k++;
        else {
          let e = k, eq = -1;
          for (; e < close && v(e) !== ';'; e++) { if (v(e) === '=' && eq < 0) eq = e; if (P[e] > e) e = P[e]; }
          let nm = -1;
          for (let j = (eq < 0 ? e : eq) - 1; j >= k; j--) { if (T[j].k === 'id' && !VARWORDS.has(v(j))) { nm = j; break; } if (P[j] >= 0 && P[j] < j) j = P[j]; }
          if (nm > k) {
            const words = []; for (let j = k; j < (eq < 0 ? e : eq); j++) { words.push(v(j)); }
            c.vars.push({ name: v(nm), tok: nm, line: T[nm].line, type: T.slice(k, nm).filter(t => !VARWORDS.has(t.v)).map(t => t.v).join(''), fixed: words.includes('constant') || words.includes('immutable'), constant: words.includes('constant'), vis: words.find(w => VIS.has(w)) || '', init: eq < 0 ? null : [eq + 1, e - 1] });
          }
          k = e + 1;
        }
      }
      u.contracts.push(c);
      return close + 1;
    }

    for (let i = 0; i < n;) {
      const x = v(i);
      if (x === 'pragma' || x === 'import') {
        const e = until(i, ';', n);
        (x === 'pragma' ? u.pragmas : u.imports).push({ tok: i, line: T[i].line, text: src.slice(T[i].at, T[e].at) });
        i = e + 1;
      } else if ((x === 'contract' || x === 'interface' || x === 'library' || x === 'abstract') && T[i + 1] && T[i + 1].k === 'id') i = contract(i);
      else i = P[i] > i ? P[i] + 1 : i + 1;
    }
    u.text = text;
    return u;
  }

  /* ---------- Understanding functions ---------- */

  function project(units) {
    const byName = new Map();
    units.forEach(u => u.contracts.forEach(c => { if (!byName.has(c.name) || c.kind !== 'interface') byName.set(c.name, c); }));
    const lineage = new Map();
    const family = c => {
      if (lineage.has(c)) return lineage.get(c);
      const seen = [c], unknown = []; lineage.set(c, { all: seen, unknown });
      c.bases.forEach(b => {
        const d = byName.get(b);
        if (!d) unknown.push(b);
        else if (d !== c) { const f = family(d); f.all.forEach(x => { if (!seen.includes(x)) seen.push(x); }); unknown.push(...f.unknown); }
      });
      return { all: seen, unknown };
    };
    return { units, byName, family };
  }

  const BENIGN = /^(non_?reentrant|lock(ed)?|when(Not)?Paused|reinitializer|initializer|onlyInitializing|ensure|valid\w*|not(Zero|Null|Contract|Paused)\w*|update\w*|onlyProxy|notDelegated|noDelegateCall|onlyPayloadSize|checkDeadline|swapping|lockTheSwap|inSwap|after\w*|before\w*|onlyDelegateCall|onlyOnce|human|isHuman|canTransfer|transferable|antiBot)$/i;
  const ROLEWORD = /only|auth|owner|admin|role|gover|restrict|minter|operator|keeper|manager|guardian|requires|multisig|dao/i;
  const CHECKWORD = /^_?(check|only|require|assert|ensure|authori[sz]e|enforce|validate)\w*(owner|admin|role|auth|gover|minter|operator|caller|sender|manager|guardian|can)\w*$/i;
  const LOCKMOD = /non_?reentrant|^lock|noReentr|mutex|reentrancyGuard|synchronized/i;

  function study(f, prj) {
    if (f.studied) return f.studied;
    const { u } = f, { T, P } = u, v = i => (i >= 0 && i < T.length ? T[i].v : '');
    const s = f.studied = { locals: new Map(), writes: [], ext: [], calls: [], role: '', tx: false, blocks: [], sender: new Set(), loops: [], conds: [], emits: false, lock: false };
    const fam = f.c ? prj.family(f.c) : { all: [], unknown: [] };
    s.fam = fam;
    f.params.forEach(p => p.name && s.locals.set(p.name, { type: p.type, loc: p.loc, param: true }));
    f.returns.forEach(p => p.name && s.locals.set(p.name, { type: p.type, loc: p.loc }));
    const a = f.bs, b = f.be;
    if (a < 0) { headRole(); return s; }

    const isSender = i => (v(i) === 'msg' && v(i + 1) === '.' && v(i + 2) === 'sender') || v(i) === '_msgSender' || v(i) === 'msgSender' || (s.sender.has(v(i)) && v(i - 1) !== '.');
    const has = (x, y, test) => { for (let i = x; i <= y; i++) if (test(i)) return true; return false; };
    s.isSender = isSender; s.has = has;

    // Local variables
    for (let i = a + 1; i < b; i++) {
      const t = T[i];
      if (t.k !== 'id' || v(i - 1) === '.') continue;
      let j = -1, loc = '', type = '';
      if (ELEM.test(t.v) && v(i + 1) !== '(') { j = i + 1; type = t.v; if (v(j) === 'payable') j++; }
      else if (t.v === 'mapping' && v(i + 1) === '(') { j = P[i + 1] + 1; type = 'mapping'; }
      else if (!NOTTYPE.has(t.v) && !ELEM.test(t.v)) {
        let e = i; while (v(e + 1) === '.' && T[e + 2] && T[e + 2].k === 'id') e += 2;
        let q = e + 1; while (v(q) === '[') q = P[q] + 1;
        const isDecl = T[q] && T[q].k === 'id' && (LOC.has(v(q)) ? T[q + 1] && T[q + 1].k === 'id' : !NOTTYPE.has(v(q)) && /^[;{}(,]$/.test(v(i - 1)) && /^[=;,)]$/.test(v(q + 1)));
        if (isDecl) { j = e + 1; type = v(e); }
      }
      if (j < 0) continue;
      while (v(j) === '[') { j = P[j] + 1; type += '[]'; }
      if (LOC.has(v(j))) loc = v(j++);
      if (!T[j] || T[j].k !== 'id' || NOTTYPE.has(v(j))) continue;
      const name = v(j), L = { type, loc, tok: j };
      if (v(j + 1) === '=') {
        let e = j + 2; while (e < b && v(e) !== ';') e = P[e] > e ? P[e] + 1 : e + 1;
        L.init = [j + 2, e - 1];
        if ((v(j + 2) === 'msg' && v(j + 4) === 'sender' && e === j + 5) || ((v(j + 2) === '_msgSender' || v(j + 2) === 'msgSender') && e === j + 5)) s.sender.add(name);
        if (!loc && !ELEM.test(type.replace(/\[\]/g, '')) && f.c && fam.all.some(c => c.structs.includes(type))) L.loc = 'storage';
        if (type === 'var' && v(e - 1) === ']' && !s.locals.has(v(j + 2))) L.loc = 'storage';
      }
      if (!s.locals.has(name)) s.locals.set(name, L);
    }

    // Assignments to stored values
    const note = (i, j, op, idx) => {
      const name = v(i), L = s.locals.get(name);
      let root = name, own = idx.some(([x, y]) => has(x, y, isSender)), keyed = idx.length > 0;
      if (L) {
        if (L.loc !== 'storage' || (j === i + 1 && !keyed)) return;
        if (L.init) { root = v(L.init[0]); own = own || has(L.init[0], L.init[1], isSender); keyed = true; }
      }
      let e = j + 1; while (e < b && v(e) !== ';') e = P[e] > e ? P[e] + 1 : e + 1;
      s.writes.push({ name: root, tok: i, op, own, keyed, rhs: ASSIGN.has(op) ? [j + 1, e - 1] : null });
    };
    for (let i = a + 1; i < b; i++) {
      const t = T[i];
      if (v(i) === '(' && v(P[i] + 1) === '=' && /^[;{}]$/.test(v(i - 1))) {
        for (let j = i + 1; j < P[i]; j++) if (T[j].k === 'id' && !s.locals.has(v(j)) && !ELEM.test(v(j)) && !LOC.has(v(j)) && v(j - 1) !== '.') { const idx = []; let q = j + 1; while (v(q) === '[') { idx.push([q + 1, P[q] - 1]); q = P[q] + 1; } s.writes.push({ name: v(j), tok: j, op: '=', own: idx.some(([x, y]) => has(x, y, isSender)), keyed: idx.length > 0, rhs: null }); j = q - 1; }
      }
      if (t.k !== 'id' || v(i - 1) === '.' || NOTTYPE.has(t.v)) continue;
      let j = i + 1; const idx = []; let pushed = false;
      for (;;) {
        if (v(j) === '[') { idx.push([j + 1, P[j] - 1]); j = P[j] + 1; }
        else if (v(j) === '.' && T[j + 1] && T[j + 1].k === 'id') {
          if (v(j + 2) === '(') { pushed = v(j + 1) === 'push' || v(j + 1) === 'pop'; break; }
          j += 2;
        } else break;
      }
      if (pushed) note(i, j, 'push', idx);
      else if (ASSIGN.has(v(j)) || v(j) === '++' || v(j) === '--') note(i, j, v(j), idx);
      else if (/^(\+\+|--|delete)$/.test(v(i - 1))) note(i, j, v(i - 1), idx);
    }

    // Calls
    for (let i = a + 1; i < b; i++) {
      const t = T[i];
      if (t.v === 'emit') s.emits = true;
      if (t.v === 'for' || t.v === 'while') {
        const o = i + 1; if (v(o) === '(') { const q = P[o] + 1; let e = q; if (v(q) === '{') e = P[q]; else while (e < b && v(e) !== ';') e = P[e] > e ? P[e] + 1 : e + 1; s.loops.push({ tok: i, head: [o + 1, P[o] - 1], body: [q, e] }); }
      }
      if (t.k !== 'id') continue;
      if (v(i - 1) !== '.') { if (v(i + 1) === '(' && !ELEM.test(t.v) && t.v !== 'mapping' && !/^(if|for|while|require|assert|revert|return|catch|returns)$/.test(t.v)) s.calls.push({ name: t.v, tok: i, args: split(i + 1) }); continue; }
      let j = i + 1, value = false, gas = false;
      if (v(j) === '{') { value = has(j, P[j], x => v(x) === 'value' && v(x + 1) === ':'); gas = has(j, P[j], x => v(x) === 'gas' && v(x + 1) === ':' && T[x + 2].k === 'num'); j = P[j] + 1; }
      while (v(j) === '.' && (v(j + 1) === 'value' || v(j + 1) === 'gas') && v(j + 2) === '(') { if (v(j + 1) === 'value') value = true; else gas = T[j + 3].k === 'num'; j = P[j + 2] + 1; }
      if (v(j) !== '(') continue;
      let r = i - 2; for (;;) { if (P[r] >= 0 && P[r] < r) r = P[r] - 1; else if (T[r] && (T[r].k === 'id' || T[r].k === 'str')) { if (v(r - 1) === '.') r -= 2; else break; } else { r++; break; } if (r <= a) break; }
      s.ext.push({ name: t.v, tok: i, from: r, recv: [r, i - 2], args: split(j), open: j, value, gas });
    }
    function split(o) {
      const out = []; let x = o + 1;
      if (P[o] === o + 1) return out;
      for (let i = o + 1; i <= P[o]; i++) { if (i === P[o] || v(i) === ',') { out.push([x, i - 1]); x = i + 1; } else if (P[i] > i) i = P[i]; }
      return out;
    }

    // Who may call: look at require(...), if (...) revert and modifiers
    // A short helper such as isOwner() or _isAdmin() that compares the caller counts as a check of the caller.
    const senderFn = i => {
      if (T[i].k !== 'id' || v(i + 1) !== '(' || v(i - 1) === '.' || P[i + 1] !== i + 2 || !f.c) return false;
      const d = (() => { for (const c of fam.all) { const x = c.fns.find(g => g.name === v(i) && g.bs >= 0); if (x) return x; } return null; })();
      if (!d || d === f || d.be - d.bs > 40) return false;
      const DT = d.u.T, dv = k => (k >= 0 && k < DT.length ? DT[k].v : '');
      for (let k = d.bs; k < d.be; k++) if ((dv(k) === 'msg' && dv(k + 2) === 'sender') || dv(k) === '_msgSender') return true;
      return false;
    };
    const clause = (x, y, reverting) => {
      let res = '';
      for (let p = x; p <= y;) {
        let q = p; while (q <= y && v(q) !== '&&' && v(q) !== '||') q++;
        const sender = has(p, q - 1, i => isSender(i) || senderFn(i)), tx = has(p, q - 1, i => v(i) === 'tx' && v(i + 2) === 'origin');
        if (tx && !sender) s.tx = true;
        else if (sender && !tx) {
          const zero = has(p, q - 1, i => v(i) === 'address' && v(i + 1) === '(' && /^(0|0x0+)$/.test(v(i + 2)));
          const rel = has(p, q - 1, i => /^(<|>|<=|>=)$/.test(v(i)));
          const eq = has(p, q - 1, i => v(i) === '=='), ne = has(p, q - 1, i => v(i) === '!=');
          const inIdx = has(p, q - 1, i => v(i) === '[' && has(i, P[i], isSender));
          const num = has(p, q - 1, i => T[i].k === 'num' && (v(i - 1) === '==' || v(i - 1) === '!='));
          let first = p; while (v(first) === '(') first++;
          const neg = v(first) === '!';
          let ok = false;
          const near = has(p, q - 1, i => isSender(i) && (/^(==|!=)$/.test(v(i - 1)) || /^(==|!=)$/.test(v(v(i) === 'msg' ? i + 3 : v(i + 1) === '(' ? i + 3 : i + 1)) || (v(i - 1) === '(' && v(i - 2) === 'address')));
          const acts = has(p, q - 1, i => T[i].k === 'id' && v(i + 1) === '(' && has(i + 1, P[i + 1], isSender) && !/^_?(is|has|can|check)[A-Z_]/.test(v(i)) && /transfer|send|mint|pay|approve|call|deposit|withdraw|claim|burn|swap|balance|onERC|onFlash|allowance/i.test(v(i)));
          const roleList = inIdx && has(p, q - 1, i => T[i].k === 'id' && v(i + 1) === '[' && has(i + 1, P[i + 1], isSender) && /ward|auth|admin|minter|minting|operator|role|whitelist|allowlist|owner|manager|governor|keeper|trusted|guardian|relayer|signer|controller/i.test(v(i)));
          if (roleList && !acts && !zero && (num || rel)) ok = true;
          else if (zero || rel || acts || (num && inIdx && !roleList)) ok = false;
          else if (eq) ok = !reverting && (near || inIdx); else if (ne) ok = reverting && (near || inIdx);
          else ok = reverting ? neg : !neg;
          if (ok) { const own = has(p, q - 1, i => v(i) === 'ownerOf' || (v(i) === ']' && v(i + 1) === '.') || (v(i) === '[' && !has(i, P[i], isSender))); res = res === 'admin' ? res : own ? 'own' : 'admin'; }
        }
        p = q + 1;
      }
      return res;
    };
    const raise = r => { if (r && s.role !== 'admin') s.role = r; };
    for (let i = a + 1; i < b; i++) {
      const x = v(i);
      if (/^_?(require|assert)\w*$/i.test(x) && v(i + 1) === '(' && v(i - 1) !== '.') {
        const args = split(i + 1); if (!args.length) continue;
        s.conds.push({ tok: i, r: args[0], must: true }); raise(clause(args[0][0], args[0][1], false));
        if (has(args[0][0], args[0][1], q => T[q].k === 'id' && /^_?(is|in|re)?(un)?lock(ed)?$|entered|mutex|^_?status$|reentr/i.test(v(q)))) s.lock = true;
      } else if (x === 'if' && v(i + 1) === '(') {
        const x0 = i + 2, y0 = P[i + 1] - 1, q = P[i + 1] + 1, w = v(q) === '{' ? v(q + 1) : v(q), stop = /^(revert|throw|return)$/.test(w);
        s.conds.push({ tok: i, r: [x0, y0], must: false, stop });
        if (stop) raise(clause(x0, y0, true));
        else { const r = clause(x0, y0, false); let e = P[q]; if (v(q) !== '{') { e = q; while (e < b && v(e) !== ';') e = P[e] > e ? P[e] + 1 : e + 1; } if (r) s.blocks.push([q, e, r]); }
      }
    }
    headRole();
    s.calls.forEach(c => {
      const d = find(c.name, 'fns');
      if (d && d !== f && d.bs >= 0 && d.vis !== 'public' && d.vis !== 'external' && c.tok - a < 400) { const z = study(d, prj); if (z.role === 'admin' && d.be - d.bs < 60) raise('admin'); if (z.lock) s.lock = true; }
      if (CHECKWORD.test(c.name) || /^_authorize\w+$/.test(c.name) || (/^_?(check|only|require|assert|ensure|authori[sz]e|verify|validate)/i.test(c.name) && c.args.some(r => has(r[0], r[1], isSender)))) raise('admin');
    });
    s.ext.forEach(c => { if (CHECKWORD.test(c.name)) raise('admin'); });

    function find(name, list) { for (const c of fam.all) { const d = c[list].find(x => x.name === name && x.bs >= 0); if (d) return d; } return null; }
    s.find = find; s.split = split;
    return s;

    function headRole() {
      if (f.kind === 'constructor' || f.kind === 'modifier') return;
      f.mods.forEach(m => {
        if (LOCKMOD.test(m.name)) { s.lock = true; return; }
        const d = fam.all.map(c => c.mods.find(x => x.name === m.name)).find(Boolean);
        const passesSender = v(m.tok + 1) === '(' && has(m.tok + 1, P[m.tok + 1], isSender);
        if (d) { const z = study(d, prj); if (z.role) { if (s.role !== 'admin') s.role = z.role; } else if (z.tx) s.tx = true; else if (passesSender && ROLEWORD.test(m.name) && z.conds.length) s.role = 'admin'; if (z.lock) s.lock = true; }
        else if (BENIGN.test(m.name)) { /* no effect on who may call */ }
        else if (ROLEWORD.test(m.name)) s.role = 'admin';
        else if (!prj.byName.has(m.name) && !s.role) s.role = 'unknown';
      });
    }
  }

  /* ---------- The checks ---------- */

  const OWNERISH = /^_?(s_)?(owner|admin|governance|governor|gov|operator|controller|minter|manager|guardian|implementation|master|creator|pendingOwner|newOwner|authority|logic)s?_?$/i;
  const MOVES = /^(call|transfer|send|sendValue|safeTransferETH|safeTransferNative|safeTransferBNB|functionCallWithValue)$/;

  function checks(prj, add) {
    prj.units.forEach(u => {
      const { T, P } = u, v = i => (i >= 0 && i < T.length ? T[i].v : '');
      const solPragma = u.pragmas.find(p => /^pragma\s+solidity/.test(p.text));
      const ver = solPragma && /(\d+)\.(\d+)(?:\.(\d+))?/.exec(solPragma.text.replace(/.*solidity/, ''));
      const range = solPragma ? solPragma.text.replace(/.*solidity/, '') : '', top = /<\s*=?\s*(\d+)\.(\d+)(?:\.(\d+))?/.exec(range);
      const openEnded = />/.test(range) && (!top || (+top[1]) > 0 || (+top[2]) > 8 || (+top[2] === 8 && +(top[3] || 0) > 0));
      const minor = openEnded || !ver ? 8 : (+ver[1]) * 100 + (+ver[2]), patch = ver && !openEnded ? +(ver[3] || 0) : 0;
      u.old = minor < 8; u.minor = minor;
      if (solPragma) {
        if (/[\^>~*]|\bx\b/.test(solPragma.text)) add('floating-pragma', u, solPragma.tok, { sev: 'info' });
        if (minor < 8) add('old-compiler', u, solPragma.tok, { note: 'This file allows Solidity ' + ver[0] + '.', sev: minor < 500 ? undefined : 'info' });
      }
      const rtl = /[\u202A-\u202E\u2066-\u2069]/.exec(u.src);
      if (rtl) add('hidden-character', u, null, { line: u.src.slice(0, rtl.index).split('\n').length });
      const todo = u.comments.find(c => /\b(TODO|FIXME|XXX|HACK)\b/.test(c.v));
      if (todo) add('todo-left', u, null, { line: todo.line });
      const usesSafeMath = /SafeMath|using\s+\w*Math\w*\s+for/.test(u.src);

      // Old-fashioned words, anywhere in the file
      const oldWords = [];
      for (let i = 0; i < T.length; i++) {
        const x = v(i);
        if (T[i].k !== 'id') continue;
        if ((x === 'suicide' || x === 'sha3') && v(i + 1) === '(' && v(i - 1) !== '.' && v(i - 1) !== 'function') oldWords.push(i);
        else if (x === 'throw' && /^[;]$/.test(v(i + 1))) oldWords.push(i);
        else if (x === 'callcode' && v(i - 1) === '.') oldWords.push(i);
        else if (x === 'block' && v(i + 1) === '.' && (v(i + 2) === 'blockhash' || (v(i + 2) === 'difficulty' && minor >= 8 && patch >= 18))) oldWords.push(i);
      }
      if (oldWords.length) add('deprecated', u, oldWords[0], { note: 'Found ' + [...new Set(oldWords.map(v))].map(x => (x === 'block' ? 'an old block value' : x)).join(', ') + '.', lines: oldWords.map(i => T[i].line) });

      u.contracts.forEach(c => { if (c.kind !== 'interface') inContract(c); });

      function inContract(c) {
        const fam = prj.family(c), allVars = fam.all.flatMap(x => x.vars), varOf = n => allVars.find(x => x.name === n);
        const allFns = fam.all.flatMap(x => x.fns), mine = c.fns, isLib = c.kind === 'library';
        const unknown = fam.unknown.join(' ');
        const nftC = /721|1155/.test(unknown + ' ' + c.name + ' ' + c.bases.join(' ')) || fam.all.some(x => /721|1155/.test(x.name)), nft721 = /721/.test(unknown + ' ' + c.name + ' ' + c.bases.join(' ')) || fam.all.some(x => /721/.test(x.name));
        const ownable = /Ownable|AccessControl|Governed|Auth/.test(unknown) || fam.all.some(x => /Ownable|AccessControl/.test(x.name));
        const rx = (x, y) => T.slice(x, y + 1).map(t => t.v).join(' ');
        const selfBal = (x, y) => { for (let i = x; i <= y; i++) if ((v(i) === 'this' && (v(i + 1) === '.' && v(i + 2) === 'balance')) || (v(i) === 'address' && v(i + 2) === 'this' && v(i + 4) === '.' && v(i + 5) === 'balance')) return true; return false; };
        const tokBal = (x, y) => { for (let i = x; i <= y; i++) if (v(i) === 'balanceOf' && (v(i + 2) === 'this' || (v(i + 2) === 'address' && v(i + 4) === 'this'))) return true; return false; };

        // Constructors
        mine.forEach(f => {
          if (f.kind !== 'function' || f.bs < 0) return;
          if (f.name === 'constructor') add('wrong-constructor', u, f.tok, { f, note: 'This is written as "function constructor()", which makes it an ordinary function.' });
          else if (f.name !== c.name && f.name.toLowerCase() === c.name.toLowerCase() && c.kind === 'contract' && (minor < 5 || study(f, prj).writes.some(w => OWNERISH.test(w.name)))) add('wrong-constructor', u, f.tok, { f, note: 'The function "' + f.name + '" looks like the constructor of "' + c.name + '", but the capitals differ.' });
          else if (f.oldCtor && minor >= 5) add('wrong-constructor', u, f.tok, { f, note: 'From Solidity 0.5 a function named after its contract is an ordinary function.' });
        });
        // Old code copied from a contract with another name: a lone function that sets the owner
        const powers = [];

        mine.forEach(f => {
          const s = study(f, prj), open = f.vis === 'public' || f.vis === 'external' || (!f.vis && f.kind !== 'constructor' && minor < 5) || f.kind === 'fallback' || f.kind === 'receive';
          f.open = open;
          if (f.bs < 0) return;
          const a = f.bs, b = f.be, ctor = f.kind === 'constructor' || (f.oldCtor && minor < 5);
          const reads = f.mut === 'view' || f.mut === 'pure' || f.mut === 'constant';
          const initMod = f.mods.some(m => /^(re)?initializer$|^onlyInitializing$/.test(m.name));
          const initFlag = s.conds.some(q => s.has(q.r[0], q.r[1], i => /initiali[sz]ed|_inited|\binit\b/i.test(v(i))));
          const guarded = s.role || s.tx;
          const at = tok => guarded || s.blocks.some(([x, y]) => tok >= x && tok <= y);
          const entry = open && !ctor && !reads && !isLib;
          const isParam = i => { const L = s.locals.get(v(i)); return !!(L && L.param) && v(i - 1) !== '.'; };
          const bodyText = rx(a, b);
          const inner = s.calls.map(q => ({ q, d: s.find && s.find(q.name, 'fns') })).filter(x => x.d && x.d !== f && x.d.vis !== 'external');
          f.s = s; f.entry = entry; f.ctor = ctor;

          /* --- money leaving --- */
          const pays = s.ext.filter(x => (x.name === 'call' && (x.value || minor < 5 && !/abi/.test(rx(x.open, P[x.open])) && x.value)) || /^(sendValue|safeTransferETH|safeTransferNative|safeTransferBNB|functionCallWithValue)$/.test(x.name));
          const helperPays = inner.filter(x => study(x.d, prj).ext.some(y => (y.name === 'call' && y.value) || /^(sendValue|safeTransferETH)$/.test(y.name)));
          const fixedPays = s.ext.filter(x => (x.name === 'transfer' || x.name === 'send') && x.args.length === 1);
          const tokenMoves = s.ext.filter(x => (x.name === 'transfer' && x.args.length === 2) || (x.name === 'transferFrom' && x.args.length === 3) || (/^safeTransfer(From)?$/.test(x.name) && x.args.length >= 2));
          f.paysOut = !!(pays.length || helperPays.length || fixedPays.length || tokenMoves.length);

          // Reentrancy
          const lateWrite = tok => s.writes.find(w => w.tok > tok && !/^(_?status|_?locked?|_?entered|_?mutex|reentr\w*|_?unlocked)$/i.test(w.name) && !(varOf(w.name) && varOf(w.name).fixed));
          const inLoopWrite = tok => { const l = s.loops.find(q => tok >= q.body[0] && tok <= q.body[1]); return l && s.writes.find(w => w.tok >= l.body[0] && w.tok <= l.body[1]); };
          if (!ctor && !s.lock && !isLib) {
            const spots = pays.map(x => x.tok).concat(helperPays.map(x => x.q.tok), s.ext.filter(x => x.name === 'call' && !x.value && !s.ext.includes(x.value)).map(x => -x.tok));
            for (const p of spots) {
              const tok = Math.abs(p), w = lateWrite(tok), helperWrite = !w && inner.find(x => x.q.tok > tok && study(x.d, prj).writes.length && !/^_?(check|require)/.test(x.d.name));
              if (!w && !helperWrite) continue;
              if (f.vis === 'internal' || f.vis === 'private') { if (!allFns.some(g => g !== f && g.bs >= 0 && T && study(g, prj).calls.some(q => q.name === f.name) && !study(g, prj).lock)) continue; }
              const line = w ? T[w.tok].line : T[helperWrite.q.tok].line;
              if (p > 0) add('reentrancy', u, tok, { f, note: 'Money leaves on line ' + T[tok].line + ', but the record changes on line ' + line + '.', sev: s.role === 'admin' ? 'low' : undefined });
              else if (s.role !== 'admin' && !/staticcall/.test(v(tok))) add('reentrancy', u, tok, { f, sev: 'medium', note: 'An outside contract is called on line ' + T[tok].line + ' before the record changes on line ' + line + '.' });
              break;
            }
            const hook = s.ext.find(x => (tokenMoves.includes(x) && x.name !== 'transfer' || x.name === 'transfer' && x.args.length === 2) && s.writes.some(w => w.tok > x.tok && (w.own || w.keyed))) || s.calls.find(q => q.name === '_safeMint' && lateWrite(q.tok));
            if (hook && entry && s.role !== 'admin' && !pays.length && !(nftC && /safeMint/i.test(hook.name))) { const w = lateWrite(hook.tok); if (w) add('token-reentrancy', u, hook.tok, { f, note: 'The token moves on line ' + T[hook.tok].line + ' and the record changes on line ' + T[w.tok].line + '.' }); }
          }

          // Anyone can take the contract's money
          if (entry) {
            const toCaller = r => s.has(r[0], r[1], i => s.isSender(i) || isParam(i));
            const all = [...pays, ...fixedPays].find(x => !at(x.tok) && toCaller(x.recv) && (() => { const r = x.value ? [x.recv[1], x.open] : x.args[0] || [0, -1]; if (selfBal(r[0], r[1])) return true; return T.slice(r[0], r[1] + 1).some(t => { const L = s.locals.get(t.v); return L && L.init && selfBal(L.init[0], L.init[1]); }); })());
            const own = s.writes.some(w => w.own) || s.conds.some(q => s.has(q.r[0], q.r[1], i => v(i) === '[' && s.has(i, P[i], s.isSender)));
            const tok = tokenMoves.find(x => !at(x.tok) && x.name !== 'transferFrom' && x.name !== 'safeTransferFrom' && toCaller(x.args[x.args.length > 2 ? 1 : 0] || [0, -1]) && x.args.some(r => tokBal(r[0], r[1]) || T.slice(r[0], r[1] + 1).some(t => { const L = s.locals.get(t.v); return L && L.init && v(L.init[0]) !== 'amount' && tokBal(L.init[0], L.init[1]) && L.init[1] - L.init[0] < 14; })));
            const plain = !all && !tok && [...pays, ...fixedPays].find(x => !at(x.tok) && !own && s.has(x.recv[0], x.recv[1], i => isParam(i) || s.isSender(i)) && (() => { const r = x.value ? [x.recv[1], x.open] : x.args[0] || [0, -1]; return s.has(r[0], r[1], isParam); })() && !/msg \. value|ecrecover|recover|verify|proof/i.test(bodyText) && !s.writes.length && !inner.length);
            const hit = all || tok || plain;
            if (hit && !own && !/ecrecover|verify\w* \(|proof/i.test(bodyText)) add('open-withdraw', u, hit.tok, { f });
          }

          if (entry && !guarded) {
            const hit = [...pays, ...fixedPays, ...tokenMoves].find(x => {
              const rs = x.value ? [[x.recv[1], x.open]] : x.args;
              return rs.some(q => { for (let i = q[0]; i <= q[1]; i++) {
                const L = s.locals.get(v(i)); let a0 = i, b0 = q[1];
                if (L && L.init && !L.loc) { a0 = L.init[0]; b0 = L.init[1]; } else if (v(i + 1) !== '[') continue;
                for (let j = a0; j <= b0; j++) if (T[j].k === 'id' && v(j + 1) === '[' && v(j - 1) !== '.' && !s.locals.has(v(j)) && P[j + 1] <= b0 && s.has(j + 2, P[j + 1] - 1, s.isSender) && /^uint/.test(((varOf(v(j)) || {}).type || '').replace(/.*=>/, ''))) {
                  const name = v(j);
                  if (!s.writes.some(w => w.name === name) && !inner.some(z => study(z.d, prj).writes.some(w => w.name === name)) && !s.calls.some(z => /burn|_update|_before|_after/i.test(z.name)) && !/claimed|paid|\bdone\b|lastClaim|withdrawn/i.test(bodyText)) return true;
                }
              } return false; });
            });
            if (hit) add('never-cleared', u, hit.tok, { f });
          }

          // Unprotected powers
          const kill = s.calls.find(q => q.name === 'selfdestruct' || q.name === 'suicide');
          if (kill && !ctor && (open || inner) && !at(kill.tok) && (open || f.vis === '')) add('open-selfdestruct', u, kill.tok, { f });
          else if (kill && !ctor) powers.push({ k: 'destroy', f, tok: kill.tok });

          if (entry && !guarded) {
            const own = s.writes.find(w => OWNERISH.test(w.name) && !w.keyed && !at(w.tok) && w.rhs && (s.has(w.rhs[0], w.rhs[1], i => isParam(i) || s.isSender(i))) && !s.conds.some(q => s.has(q.r[0], q.r[1], i => v(i) === w.name)));
            const viaCall = s.calls.find(q => /^_(transferOwnership|setOwner|setupRole|grantRole|setImplementation|upgradeTo\w*|changeAdmin)$/.test(q.name) && !at(q.tok) && q.args.some(r => s.has(r[0], r[1], i => isParam(i) || s.isSender(i))));
            const initish = /^(init|initiali[sz]e\w*|__\w+_init\w*|setup)$/i.test(f.name);
            if (initish && !initMod && !initFlag && (own || viaCall || s.writes.length)) add('open-initializer', u, f.tok, { f });
            else if ((own || viaCall) && !initMod && !initFlag) add('open-owner', u, (own || viaCall).tok, { f });
            else if (!initMod && !initFlag) {
              const mint = s.calls.find(q => /^_(mint|issue)$/i.test(q.name));
              const supply = s.writes.find(w => /^_?totalSupply_?$/.test(w.name) && /^(\+=|=)$/.test(w.op));
              if (/mint|issue/i.test(f.name) && (mint || supply) && !/msg \. value|proof|max\w*supply|supply\w*cap|\bcap\b|transferFrom|signature|maxMint|claimed|MAX_|balanceOf \( address \( this \) \)|getReserves|inflation|interval|previewMint|convertTo/i.test(bodyText) && !f.params.some(q => /^(shares|assets)$/.test(q.name))) add('open-mint', u, (mint || supply).tok, { f });
              else if (f.params.length + (/^(un)?pause$/i.test(f.name) ? 1 : 0) && /^(set(?!ApprovalForAll)[A-Z_]\w*|update(?!Pool|Rewards?|Index|Checkpoint|Accumulat)[A-Z]\w*|change[A-Z]\w*|(un)?pause|(add|remove)(Admin|Owner|Minter|Operator|Signer|Manager|Whitelist|Blacklist|ToWhitelist|ToBlacklist|Authorized)\w*|(un)?(blacklist|whitelist|block|ban|freeze)\w*|exclude\w*|include\w*|rescue\w*|sweep\w*|recoverERC20\w*|withdraw(All|Fees?|Tokens?|ETH|Eth|BNB|Funds|Stuck\w*))$/.test(f.name) && s.writes.some(w => !w.own && !at(w.tok) && (!w.rhs || s.has(w.rhs[0], w.rhs[1], isParam) || w.keyed || /pause/i.test(f.name))) && !s.conds.some(q => s.has(q.r[0], q.r[1], s.isSender))) {
                const w = s.writes.find(q => !q.own); add('open-setting', u, w.tok, { f, note: 'Anyone can call ' + f.name + ' and change "' + w.name + '".' });
              }
            }
          }
          if (f.name === '_authorizeUpgrade' && !guarded) add('open-upgrade', u, f.tok, { f });

          /* --- calls controlled by the caller --- */
          s.ext.forEach(x => {
            if (x.name === 'delegatecall' || x.name === 'callcode') {
              const byParam = s.has(x.recv[0], x.recv[1], isParam), root = varOf(v(x.recv[0]));
              if (isLib) return;
              if (byParam && !guarded && open) add('delegatecall', u, x.tok, { f, sev: 'critical', note: 'The caller chooses which code runs here.' });
              else if (byParam) add('delegatecall', u, x.tok, { f, sev: s.role === 'admin' ? 'medium' : 'high', note: 'The target comes from the function’s input.' });
              else if (!(root && root.fixed) && open && !guarded && x.args.some(r => s.has(r[0], r[1], i => isParam(i) || (v(i) === 'msg' && v(i + 2) === 'data')))) add('delegatecall', u, x.tok, { f });
              else if (!(root && root.fixed)) add('delegatecall', u, x.tok, { f, sev: 'medium' });
            }
            if (x.name === 'call' && !guarded && open && !ctor && !isLib && s.has(x.recv[0], x.recv[1], isParam) && x.args.some(r => r[1] >= r[0] && s.has(r[0], r[1], i => isParam(i) && /bytes/.test(s.locals.get(v(i)).type))) && !/recover|verify|\bhash\b/i.test(bodyText)) add('arbitrary-call', u, x.tok, { f });
            if (/^(safeT|t)ransferFrom$/.test(x.name) && !guarded && open && !ctor && x.args.length >= 3) {
              const from = x.args.length > 3 && !/^\[?/.test('') ? x.args[0] : x.args[x.args.length === 4 && x.name === 'safeTransferFrom' && !/^I?ERC/.test(v(x.recv[0])) && /SafeERC20|TransferHelper/.test(v(x.recv[0])) ? 1 : 0];
              const p = from[0] === from[1] && isParam(from[0]) ? v(from[0]) : '';
              if (p && !/^(_?)(transferFrom|safeTransferFrom|safeBatchTransferFrom)$/.test(f.name) && !/permit|recover|ecrecover|allowance|isApprovedForAll|signature|_isApprovedOrOwner|_checkAuthorized/i.test(bodyText) && !s.conds.some(q => s.has(q.r[0], q.r[1], i => v(i) === p) && s.has(q.r[0], q.r[1], s.isSender))) add('arbitrary-from', u, x.tok, { f, note: 'The caller can name any wallet as "' + p + '".' });
            }
          });
          if (open && /^(uniswapV2Call|pancakeCall|uniswapV3SwapCallback|uniswapV3FlashCallback|uniswapV3MintCallback|pancakeV3SwapCallback|pancakeV3FlashCallback|algebraSwapCallback|onFlashLoan|executeOperation|receiveFlashLoan)$/.test(f.name) && !guarded && !s.ext.some(x => /^verifyCallback/.test(x.name)) && !s.calls.some(q => /verify|validate|check/i.test(q.name))) add('open-callback', u, f.tok, { f });

          /* --- tx.origin --- */
          for (let i = a; i < b; i++) if (v(i) === 'tx' && v(i + 2) === 'origin') {
            const q = s.conds.find(z => i >= z.r[0] && i <= z.r[1]);
            if (q && !s.has(q.r[0], q.r[1], s.isSender)) { add('tx-origin', u, i, { f }); break; }
          }

          /* --- signatures and hashes --- */
          const rec = s.calls.find(q => q.name === 'ecrecover');
          const lib = s.ext.find(x => (x.name === 'recover' || x.name === 'tryRecover' || x.name === 'isValidSignatureNow') && (x.args.length >= 1));
          if (rec && !isLib) {
            let st = rec.tok; while (st > a && !/^[;{}]$/.test(v(st - 1))) st--;
            const name = T[st + 1] && v(st + 2) === '=' ? v(st + 1) : v(st + 1) === '=' ? v(st) : '';
            const zero = s.conds.some(q => s.has(q.r[0], q.r[1], i => v(i) === 'address' && v(i + 1) === '(' && /^(0|0x0+)$/.test(v(i + 2))));
            if (!zero) add('sig-zero', u, rec.tok, { f, note: name ? '"' + name + '" is never compared with address(0).' : undefined });
          }
          if ((rec || lib) && !reads && open && !isLib) {
            const near = bodyText + ' ' + inner.map(x => rx(x.d.bs, x.d.be)).join(' ');
            if (!/nonce|used|consumed|processed|executed|claimed|chain_?id|DOMAIN|_hashTypedData|deadline|minted|invalidated|filled/i.test(near)) add('sig-replay', u, (rec || lib).tok, { f });
          }
          s.ext.forEach(x => {
            if (x.name === 'encodePacked' && v(x.recv[0]) === 'abi') {
              const dyn = r => r[0] === r[1] && (() => { const L = s.locals.get(v(r[0])) || varOf(v(r[0])); return L && /^(string|bytes)$|\[\]$/.test(L.type); })();
              const hashed = v(x.recv[0] - 1) === '(' && v(x.recv[0] - 2) === 'keccak256';
              if (hashed && x.args.some((r, i) => i && dyn(r) && dyn(x.args[i - 1]))) add('packed-collision', u, x.tok, { f });
            }
          });

          /* --- NFT collections --- */
          if (nftC && c.kind === 'contract') {
            const cond = re => s.conds.some(q => s.has(q.r[0], q.r[1], i => re.test(v(i))));
            const admin = s.role === 'admin' || s.tx, authz = /ownerOf|ApprovedOrOwner|isApprovedForAll|_checkAuthorized|getApproved|_isAuthorized/;
            const mintQ = s.calls.find(q => /^_(safe)?[mM]int(Batch)?$/.test(q.name) || q.name === '_mintERC2309');
            if (entry && admin) {
              const uriW = s.writes.find(w => /uri|metadata|baseurl|base_url/i.test(w.name) && !/contracturi/i.test(w.name)) || s.calls.find(q => /^_?set(Base)?(Token)?URI$/i.test(q.name));
              if (uriW && !cond(/frozen|freeze|locked|^lock|permanent|immutable/i)) add('nft-metadata-change', u, uriW.tok, { f });
              const roy = s.calls.find(q => /^_set(Default|Token)Royalty$/.test(q.name)) || s.writes.find(w => /royalt/i.test(w.name) && !/receiver|recipient|wallet|address/i.test(w.name) && w.rhs && s.has(w.rhs[0], w.rhs[1], isParam));
              if (roy && !s.conds.some(q => s.has(q.r[0], q.r[1], i => /^(<|<=)$/.test(v(i))) && s.has(q.r[0], q.r[1], i => isParam(i) || /royalt|fee|bps|numerator/i.test(v(i))))) add('nft-royalty-change', u, roy.tok, { f });
              const take = s.calls.find(q => /^_(safe)?[tT]ransfer(From)?$/.test(q.name) && q.args.length >= 3 && s.has(q.args[0][0], q.args[0][1], isParam));
              if (take && !authz.test(bodyText)) add('nft-owner-transfer', u, take.tok, { f });
              const burn = s.calls.find(q => q.name === '_burn' && q.args.length === 1 && s.has(q.args[0][0], q.args[0][1], isParam));
              if (burn && !authz.test(bodyText)) add('nft-owner-burn', u, burn.tok, { f });
            }
            if (entry && mintQ) {
              if (nft721 && !cond(/max|cap|limit|supply|size|remaining|available/i) && !f.mods.some(m => /max|cap|limit|supply/i.test(m.name))) add('nft-no-max-supply', u, mintQ.tok, { f, sev: admin ? 'low' : undefined, note: admin ? 'Only the owner can mint here, but there is still no limit.' : '' });
              const safe = s.calls.find(q => q.name === '_safeMint');
              if (safe && !f.mods.some(m => /nonReentrant|noReentr|lock/i.test(m.name))) { const after = s.writes.find(w => w.tok > safe.tok && /mint|count|claim|supply|total|next|balance|index|id/i.test(w.name)); if (after) add('nft-safemint-reentry', u, safe.tok, { f, note: '"' + after.name + '" is updated after _safeMint.' }); }
              if (!admin && f.mut === 'payable' && allVars.some(x => /price|cost/i.test(x.name)) && !s.has(a, b, i => v(i) === 'msg' && v(i + 2) === 'value')) add('nft-mint-unpaid', u, mintQ.tok, { f });
            }
            if (f.name === 'isApprovedForAll' && f.bs >= 0) {
              for (let i = a; i < b; i++) {
                if (v(i) !== '==' ) continue;
                const names = [v(i - 1), v(i + 1)].filter(n => varOf(n) && !varOf(n).constant && !varOf(n).immutable);
                if (!names.length || !s.has(i, b, q => v(q) === 'true')) continue;
                const setter = allFns.find(g => g.bs >= 0 && g.kind !== 'constructor' && study(g, prj).writes.some(w => names.includes(w.name)));
                if (setter) { add('nft-owner-operator', u, i, { f, note: setter.name + ' can change "' + names[0] + '".' }); break; }
              }
            }
          }

          /* --- randomness --- */
          const chance = /rand|winner|lottery|lotto|jackpot|seed|roll|dice|draw|spin|flip|guess|answer|luck|bet|play|result|reveal|shuffle|rarit|trait/i;
          const blocky = i => (v(i) === 'block' && /^(timestamp|difficulty|prevrandao|number|coinbase|blockhash|gaslimit)$/.test(v(i + 2))) || v(i) === 'blockhash' || (v(i) === 'now' && minor < 7 && v(i - 1) !== '.');
          for (let i = a; i < b; i++) {
            if ((v(i) === 'keccak256' || v(i) === 'sha3' || v(i) === 'sha256') && v(i + 1) === '(') {
              const inside = s.has(i + 2, P[i + 1], q => blocky(q) || (s.locals.get(v(q)) && s.locals.get(v(q)).init && s.has(s.locals.get(v(q)).init[0], s.locals.get(v(q)).init[1], blocky)) || (varOf(v(q)) && varOf(v(q)).init && s.has(varOf(v(q)).init[0], varOf(v(q)).init[1], blocky)));
              if (inside && (chance.test(f.name) || chance.test(c.name) || /%/.test(bodyText))) { add('weak-random', u, i, { f }); break; }
            }
            if (blocky(i)) {
              let e = i; while (e < b && !/^[;{}]$/.test(v(e))) e++;
              let st = i; while (st > a && !/^[;{}]$/.test(v(st - 1))) st--;
              if ((s.has(st, e, q => v(q) === '%') && !/interval|period|epoch|day|week|hour/i.test(rx(st, e)) && (chance.test(f.name + c.name + rx(st, e)) || v(i + 2) === 'difficulty' || v(i) === 'blockhash' || v(i + 2) === 'blockhash' || f.paysOut)) || ((v(i) === 'blockhash' || v(i + 2) === 'blockhash' || v(i + 2) === 'difficulty' || v(i + 2) === 'prevrandao') && (chance.test(f.name) || chance.test(rx(st, e))))) { add('weak-random', u, i, { f }); break; }
            }
          }

          /* --- prices and trades --- */
          const spot = s.ext.find(x => /^(getReserves|slot0|getAmountsOut|getAmountOut|quote|get_dy)$/.test(x.name));
          if (spot && !allFns.some(g => g.name === 'getReserves' && g.bs >= 0) && !isLib && (spot.name === 'getReserves' || spot.name === 'slot0' ? /[*/]/.test(bodyText) : true) && (/price|value|quote|worth|oracle|rate|collateral|borrow|liquidat/i.test(f.name) || !s.ext.some(x => /^swap/i.test(x.name)))) add('spot-price', u, spot.tok, { f });
          const feed = s.ext.find(x => x.name === 'latestRoundData' || x.name === 'latestAnswer');
          if (feed) {
            let st = feed.tok; while (st > a && !/^[;{}]$/.test(v(st - 1))) st--;
            let fresh = false;
            if (feed.name === 'latestRoundData' && v(st) === '(') { const parts = s.split(st), p4 = parts[3], nm = p4 && p4[1] >= p4[0] ? v(p4[1]) : ''; fresh = !!nm && s.has(feed.tok, b, i => v(i) === nm); }
            else if (feed.name === 'latestRoundData') fresh = /updatedAt|timeStamp|staleness|heartbeat/i.test(bodyText);
            if (!fresh) add('stale-price', u, feed.tok, { f, note: feed.name === 'latestAnswer' ? 'latestAnswer gives no time, so an old price cannot be spotted.' : undefined });
          }
          const zeroArg = r => r && r[0] === r[1] && /^0$/.test(v(r[0]));
          const swap = s.ext.find(x => (/^swapExact(Tokens|ETH|AVAX|BNB)\w*/.test(x.name) && zeroArg(x.args[/^swapExact(ETH|AVAX|BNB)/.test(x.name) ? 0 : 1])) || (/^exactInput/.test(x.name) && s.has(x.open, P[x.open], i => /^amountOutMin/.test(v(i)) && v(i + 1) === ':' && v(i + 2) === '0')) || (/^addLiquidity/.test(x.name) && x.args.filter(zeroArg).length >= 2));
          if (swap) add('no-slippage', u, swap.tok, { f, sev: /^addLiquidity/.test(swap.name) || s.role === 'admin' ? 'low' : undefined });
          if (!isLib && /totalSupply|totalShares/i.test(bodyText) && !/MINIMUM_LIQUIDITY|_decimalsOffset|virtual|DEAD|1e3|10 \*\* _/i.test(bodyText)) {
            const usesBal = tokBal(a, b) || inner.some(x => (() => { const { d } = x; return tokBal(d.bs, d.be); })());
            const ratio = (() => { for (let i = a; i < b; i++) if (v(i) === '/' && /total|asset|balance|pool|reserve/i.test(rx(i + 1, Math.min(i + 7, b)))) return i; return -1; })();
            if (usesBal && ratio > 0 && s.calls.some(q => /^_mint/.test(q.name)) || (usesBal && ratio > 0 && s.writes.some(w => /shares/i.test(w.name) && w.op === '+='))) add('first-deposit', u, ratio, { f });
          }

          /* --- maths --- */
          // Sums that can't go wrong in practice: a counter going up by one, a subtraction right after a check of the
          // same two values, an addition matched by a checked subtraction of the same amount, and values that are
          // checked again straight after. These come up in almost every token and were the scanner's main noise.
          const KW = /^(require|assert|if|return|msg|block|tx|uint\d*|int\d*|address|bool|true|false|this|type|max|min)$/;
          const idsIn = (x, y) => { const o = new Set(); for (let k = x; k <= y; k++) if (T[k] && T[k].k === 'id' && !KW.test(v(k)) && v(k - 1) !== '.') o.add(v(k)); return o; };
          const stmtEnd = k => { while (k < b && v(k) !== ';' && v(k) !== '}') k = P[k] > k ? P[k] + 1 : k + 1; return k; };
          const rootBefore = k => { let r = k - 1; while (r > a && (v(r) === ']' || v(r) === ')')) r = P[r] - 1; while (r > a && v(r - 1) === '.') r -= 2; return v(r); };
          const compared = (before, names) => s.conds.some(q => q.tok < before && s.has(q.r[0], q.r[1], z => /^(<|>|<=|>=)$/.test(v(z))) && !s.has(q.r[0], q.r[1], z => v(z) === '-' && names.length > 1 && v(z + 1) === names[1]) && (() => { const c = idsIn(q.r[0], q.r[1]); return names.every(n => c.has(n)); })());
          const inUnchecked = k => { for (let i = a + 1; i < k; i++) if (v(i) === 'unchecked' && v(i + 1) === '{' && P[i + 1] > k) return true; return false; };
          const checkedOpWith = (name, except) => { for (let k = a + 1; k < b; k++) if (k !== except && /^(-=|\+=|-|\+)$/.test(v(k)) && v(k + 1) === name && !inUnchecked(k)) return true; return false; };
          const guardedSubWith = name => { for (let k = a + 1; k < b; k++) if ((v(k) === '-' || v(k) === '-=') && v(k + 1) === name && compared(k, [rootBefore(k), name])) return true; return false; };
          const safeOp = (k, checkedHere) => {
            const op = v(k), end = stmtEnd(k), right = idsIn(k + 1, end - 1), left = rootBefore(k);
            const rt = T.slice(k + 1, end).map(t => t.v).join(' ');
            if (op === '++' || ((op === '+=' || op === '+') && /^1\b/.test(rt) && (right.size === 0 || T[k + 1].k === 'num'))) return true;
            if (/gasleft|msg \. value$/.test(rt) || /^(now|block \. timestamp)$/.test(T.slice(Math.max(a, k - 3), k).map(t => t.v).join(' ').replace(/^.*?(now|block \. timestamp)$/, '$1'))) return true;
            if ([...right].length && T.slice(k + 1, end).every(t => t.k === 'num' || /^(\*|\+|\(|\)|days|weeks|hours|minutes|seconds)$/.test(t.v))) return true;
            const first = T[k + 1] && T[k + 1].k === 'id' ? v(k + 1) : '';
            if (op === '-=' || op === '-') { if (first && compared(k, [left, first])) return true; if (T[k + 1] && T[k + 1].k === 'num' && compared(k + 1, [left])) return true; if (first && /supply|total/i.test(left) && (guardedSubWith(first) || checkedOpWith(first, k))) return true; }
            if ((op === '+=' || op === '+') && first && (checkedOpWith(first, k) || guardedSubWith(first) || (!checkedHere && s.writes.some(w => w.op === '-=' && w.rhs && v(w.rhs[0]) === first && compared(w.tok, [w.name, first]))))) return true;
            return false;
          };
          const safeWrite = q => { const k = q.tok + (() => { let j = q.tok + 1; while (v(j) === '[' || v(j) === '.') j = v(j) === '[' ? P[j] + 1 : j + 2; return j - q.tok; })(); if (q.op === '++') return true; if (q.op === '=' && q.rhs) { for (let z = q.rhs[0]; z <= q.rhs[1]; z++) if (/^[-+*]$/.test(v(z))) return safeOp(z, false); return false; } return safeOp(k, false); };
          if (u.old && !reads && !isLib) {
            const w = s.writes.find(q => !safeWrite(q) && ((!usesSafeMath || (q.rhs && s.has(q.rhs[0], q.rhs[1], isParam))) && /^(\+=|-=|\*=|\+\+|--)$/.test(q.op) && (q.op !== '++' || !/^(i|j|k|count|counter|nonce|id)$/i.test(q.name)) || (q.op === '=' && q.rhs && (!usesSafeMath || s.has(q.rhs[0], q.rhs[1], isParam)) && s.has(q.rhs[0], q.rhs[1], i => /^[-+*]$/.test(v(i)) && (T[i - 1].k !== 'num' || T[i + 1].k !== 'num')))));
            const mul = !w && (() => { for (const [n, L] of s.locals) if (L.init && s.has(L.init[0], L.init[1], i => /^[*+-]$/.test(v(i)) && (isParam(i - 1) || isParam(i + 1) || v(i - 1) === ']' ) && !safeOp(i, false)) && !s.conds.some(q => q.tok > L.tok && s.has(q.r[0], q.r[1], z => v(z) === n))) return L.tok; return -1; })();
            const cond = !w && !(mul > 0) && s.conds.find(q => s.has(q.r[0], q.r[1], i => v(i) === '-' && (isParam(i + 1) || isParam(i - 1)) && !safeOp(i, false)));
            const tok = w ? w.tok : mul > 0 ? mul : cond ? cond.tok : -1;
            if (tok > 0) add('old-overflow', u, tok, { f });
          }
          for (let i = a + 1; i < b; i++) if (v(i) === 'unchecked' && v(i + 1) === '{') {
            let risky = -1; for (let j = i + 2; j < P[i + 1]; j++) if (/^(-|-=|\+=|\*|\*=|\+)$/.test(v(j)) && !(v(j) === '+' && v(j + 1) === '1') && !safeOp(j, true)) { risky = j; break; }
            if (risky > 0 && !isLib) { add('unchecked-maths', u, risky, { f, note: s.conds.some(q => q.tok < i && s.has(q.r[0], q.r[1], z => /^(<|>|<=|>=)$/.test(v(z)))) ? 'A limit is checked earlier in this function, so confirm it covers these numbers.' : 'No limit is checked before this block.', sev: s.conds.some(q => q.tok < i && s.has(q.r[0], q.r[1], z => /^(<|>|<=|>=)$/.test(v(z)))) ? 'info' : undefined }); break; }
          }
          for (let i = a + 1; i < b; i++) if (v(i) === '/') {
            let e = i + 1; if (v(e) === '(') e = P[e] + 1; else { e++; while (v(e) === '.' || v(e) === '[' || v(e) === '(') e = v(e) === '.' ? e + 2 : P[e] + 1; }
            const closes = v(e) === ')' && v(e + 1) === '*' && !/^(u?int\d*|address)$/.test('') && v(P[e] - 1) !== ',' && v(P[e] - 1) !== 'sqrt';
            if ((v(e) === '*' && T[e + 1] && T[i - 1].k !== 'num') || (closes && T[i - 1].k !== 'num')) { if (T[i + 1].k === 'num' && /^(1|2)$/.test(v(i + 1)) && T[e + 1].k === 'num') continue; add('divide-first', u, i, { f }); break; }
          }

          /* --- results nobody checks --- */
          const start = tok => { let st = tok; while (st > a && !/^[;{}]$/.test(v(st - 1))) st--; while (v(st) === ')' ) st++; return st; };
          s.ext.forEach(x => {
            if (x.name === 'call' || x.name === 'send' && x.args.length === 1 || x.name === 'delegatecall' || x.name === 'callcode') {
              let st = start(x.from), bad = false;
              if (v(st) === 'if' || v(st) === 'for' || v(st) === 'while') { const q = P[st + 1]; if (q > 0 && q < x.from) st = q + 1; if (v(st) === 'else') st++; }
              if (v(st) === 'else') st++;
              if (st === x.from) bad = true;
              else if (v(st) === '(' || v(st) === 'bool') {
                const names = v(st) === '(' ? [v((s.split(st)[0] || [0, -1])[1])] : [v(st + 1)];
                let e = x.tok; while (e < b && v(e) !== ';') e = P[e] > e ? P[e] + 1 : e + 1;
                bad = v(st) === '(' && v(P[st] + 1) !== '=' ? false : !s.has(e, b, i => names[0] && v(i) === names[0]);
              }
              if (bad) add('unchecked-call', u, x.tok, { f });
            }
            if (((x.name === 'transfer' && x.args.length === 2) || (x.name === 'transferFrom' && x.args.length === 3)) && v(x.recv[0]) !== 'super' && !/721|1155|NFT/.test(c.name) && !/nft|721|1155|collection|punk/i.test(rx(x.recv[0], x.recv[1]) + (() => { const V = varOf(v(x.recv[0])) || s.locals.get(v(x.recv[0])); return V ? V.type : ''; })())) {
              let st = start(x.from); if (v(st) === 'if' && P[st + 1] < x.from) st = P[st + 1] + 1; if (v(st) === 'else') st++;
              if (st === x.from && !(prj.byName.get(v(x.recv[0])) && prj.byName.get(v(x.recv[0])).kind === 'library')) add('unchecked-token', u, x.tok, { f });
            }
          });

          /* --- getting stuck --- */
          s.loops.forEach(l => {
            const inL = t => t >= l.body[0] && t <= l.body[1];
            const pay = [...pays.filter(x => x.name !== 'call' || !x.args.length || (x.args[0][0] === x.args[0][1] && /^(""|'')$/.test(v(x.args[0][0])))), ...fixedPays.filter(x => x.name === 'transfer'), ...tokenMoves.filter(x => !/721|1155/.test(c.name))].find(x => inL(x.tok));
            const requirePay = !!pay;
            if (requirePay) add('loop-payment', u, pay.tok, { f, sev: s.role === 'admin' ? 'low' : undefined });
            const headLen = (() => { for (let i = l.head[0]; i <= l.head[1]; i++) if (v(i) === 'length' && v(i - 1) === '.') { let r = i - 2; if (v(r) === ']') r = P[r] - 1; const L = s.locals.get(v(r)), V = varOf(v(r)); if ((V && /\[\]/.test(V.type)) || (L && L.loc === 'storage')) return i; if (L && L.init && !L.param) return -1; } return -1; })();
            const cached = headLen < 0 && (() => { for (let i = l.head[0]; i <= l.head[1]; i++) { const L = s.locals.get(v(i)); if (L && L.init && v(L.init[1]) === 'length' && varOf(v(L.init[0]))) return i; } return -1; })();
            const tk = headLen > 0 ? headLen : cached > 0 ? cached : -1;
            if (tk > 0 && !reads && !ctor && !requirePay) {
              let r = tk - 2; if (v(r) === ']') r = P[r] - 1; const arr = v(r);
              const growers = allFns.filter(g => g.bs >= 0 && study(g, prj).writes.some(w => w.name === arr && w.op === 'push'));
              const adminOnly = growers.length > 0 && growers.every(g => study(g, prj).role === 'admin' || g.kind === 'constructor');
              add('growing-loop', u, tk, { f, sev: adminOnly ? 'info' : undefined, note: adminOnly ? 'Only an admin can add to "' + arr + '", so it stays as long as the admin lets it grow.' : undefined });
            }
            for (let i = l.body[0]; i <= l.body[1]; i++) if (v(i) === 'msg' && v(i + 2) === 'value') { add('loop-value', u, i, { f }); break; }
          });
          for (let i = a + 1; i < b; i++) if (v(i) === '==') {
            let st = i; while (st > a && !/^[;{}]$/.test(v(st - 1)) && !/^(&&|\|\|)$/.test(v(st - 1))) st--;
            let e = i; while (e < b && !/^[;{}]$/.test(v(e)) && !/^(&&|\|\|)$/.test(v(e))) e++;
            const inCond = s.conds.some(q => i >= q.r[0] && i <= q.r[1]);
            if (inCond && selfBal(st, e)) { add('balance-equality', u, i, { f }); break; }
          }
          const fg = fixedPays.find(x => { const V = varOf(v(x.recv[0])); return !(V && /IERC|ERC20|Token/i.test(V.type)); });
          if (fg) add('fixed-gas', u, fg.tok, { f });
          else { const g = s.ext.find(x => x.name === 'call' && x.gas); if (g) add('fixed-gas', u, g.tok, { f, note: 'This call is limited to a fixed amount of gas.' }); }

          if (minor < 6) for (let i = a + 1; i < b; i++) if (v(i) === 'length' && v(i - 1) === '.' && (/^(--|-=)$/.test(v(i + 1)) || (v(i + 1) === '=' && s.has(i + 2, i + 8, isParam)))) { add('array-length', u, i, { f }); break; }

          /* --- housekeeping --- */
          if (!f.vis && f.kind === 'function' && !f.oldCtor && minor < 5 && !isLib && !/^(transfer|transferFrom|approve|balanceOf|allowance|totalSupply|name|symbol|decimals|approveAndCall|increaseApproval|decreaseApproval)$/.test(f.name) && !/^(view|pure|constant)$/.test(f.mut)) add('default-visibility', u, f.tok, { f, sev: s.writes.length || f.paysOut || kill ? undefined : 'low' });
          // Assembly that only reads (the network number, code size, a storage position, signature parts, maths) is ordinary.
          // Only blocks that write storage, call out, create contracts or end the contract are worth a look.
          const asm = (() => { for (let i = a + 1; i < b; i++) if (v(i) === 'assembly' && (v(i + 1) === '{' || T[i + 1].k === 'str' || v(i + 1) === '(')) { let o = i + 1; while (o < b && v(o) !== '{') o++; for (let k = o; k <= P[o]; k++) if (/^(sstore|tstore|call|callcode|delegatecall|staticcall|create|create2|selfdestruct|suicide|log[0-4])$/.test(v(k)) && v(k + 1) === '(') return i; } return -1; })();
          if (asm > 0 && !isLib) add('assembly', u, asm, { c });
          const appr = s.ext.find(x => /^(safe)?(approve|forceApprove|IncreaseAllowance)$/i.test(x.name) && /type \( uint256 \) \. max|type \( uint \) \. max|uint256 \( - 1 \)|uint \( - 1 \)|2 \*\* 256 - 1|MAX_INT|MAX_UINT/.test(rx(x.open, P[x.open])));
          if (appr) add('unlimited-approval', u, appr.tok, { f });
          if ((ctor || s.role === 'admin' || initMod) && !isLib) {
            const w = s.writes.find(q => !q.keyed && q.op === '=' && q.rhs && q.rhs[0] === q.rhs[1] && isParam(q.rhs[0]) && /^address/.test(s.locals.get(v(q.rhs[0])).type) && !s.conds.some(z => s.has(z.r[0], z.r[1], i => v(i) === v(q.rhs[0]))) && !s.calls.some(z => /zero|valid|notNull|nonZero/i.test(z.name) && z.args.some(r => s.has(r[0], r[1], i => v(i) === v(q.rhs[0])))) && !f.mods.some(m => /zero|valid|null/i.test(m.name)));
            if (w) add('zero-address', u, w.tok, { f, c, sev: 'info', note: '"' + w.name + '" is set without checking for address(0).' });
          }

          /* --- what the owner can do --- */
          if (entry && (s.role === 'admin' || s.tx)) {
            const bounded = names => s.conds.some(q => s.has(q.r[0], q.r[1], i => /^(<|>|<=|>=)$/.test(v(i))) && s.has(q.r[0], q.r[1], i => names(i)));
            const mintCall = s.calls.find(q => /^_?mint$/i.test(q.name) || q.name === '_issue');
            const supply = s.writes.find(w => /^_?totalSupply_?$/i.test(w.name) && /^(\+=|=)$/.test(w.op) && !/burn|destroy/i.test(f.name));
            if ((mintCall || supply) && !/burn/i.test(f.name)) { const cap = /max\w*supply|supply\w*cap|\bcap\b|MAX_|maxTotal/i.test(bodyText) || /Capped/.test(unknown) || fam.all.some(x => /Capped/.test(x.name)); const nft = /721|1155/.test(unknown + c.name) || fam.all.some(x => /721|1155/.test(x.name)); powers.push({ k: 'mint', f, cap }); if (!cap && !nft) add('owner-mint', u, (mintCall || supply).tok, { f }); }
            const balW = s.writes.find(w => /^_?(balances?|balanceOf|_?[rt]Owned|_tOwned)$/i.test(w.name) && w.keyed && !w.own && w.op === '=' && w.rhs && s.has(w.rhs[0], w.rhs[1], isParam) && !s.has(w.rhs[0], w.rhs[1], i => /^(sub|add|-|\+)$/.test(v(i))));
            if (balW) { powers.push({ k: 'balances', f }); add('owner-balances', u, balW.tok, { f }); }
            const feeW = s.writes.filter(w => /fee|tax|commission/i.test(w.name) && !/exclu|exempt|wallet|receiver|recipient|address|collector|from|swap|enabled|to$/i.test(w.name) && !w.keyed && w.rhs && s.has(w.rhs[0], w.rhs[1], isParam));
            if (feeW.length) { const cap = bounded(i => isParam(i) || /fee|tax/i.test(v(i))) || /_(check|validate)\w*fee/i.test(bodyText); powers.push({ k: 'fees', f, cap }); if (!cap) add('owner-fees', u, feeW[0].tok, { f }); }
            const listW = s.writes.find(w => w.keyed && /black|block|ban(ned)?|bot|frozen|freeze|restrict|deny|sniper|jail/i.test(w.name) && !/blockNumber|robot|lastBlock|bottom/i.test(w.name));
            if (listW) { powers.push({ k: 'blocklist', f }); add('owner-blocklist', u, listW.tok, { f }); }
            const gate = s.writes.find(w => !w.keyed && /trad(ing|e)|launched|canTransfer|transferEnabled|transfersEnabled|marketOpen/i.test(w.name) && w.op === '=' && !/time|block|at$|start/i.test(w.name));
            if (gate) { const twoWay = gate.rhs && s.has(gate.rhs[0], gate.rhs[1], i => isParam(i) || v(i) === 'false' || v(i) === '!'); powers.push({ k: 'trading', f, cap: !twoWay }); if (twoWay) add('owner-trading', u, gate.tok, { f }); }
            const pz = s.writes.find(w => /^_?paused$/i.test(w.name) && !(w.rhs && v(w.rhs[0]) === 'false')) || s.calls.find(q => q.name === '_pause'); if (pz) { powers.push({ k: 'pause', f }); if (/ERC20|Token|Coin/i.test(unknown + ' ' + c.name + ' ' + c.bases.join(' ')) && allFns.some(g => /^(_update|_transfer|_beforeTokenTransfer|transfer|transferFrom)$/.test(g.name) && g.bs >= 0 && (g.mods.some(m => /whenNotPaused|notPaused/i.test(m.name)) || g.u.T.slice(g.bs, g.be).some(t => /^_?paused\w*$/i.test(t.v))))) add('owner-pause', u, pz.tok, { f }); }
            const lim = s.writes.find(w => !w.keyed && /max\w*(tx|transaction|wallet|transfer|buy|sell|hold)/i.test(w.name) && w.rhs && s.has(w.rhs[0], w.rhs[1], isParam)); if (lim) { const cap = bounded(isParam); powers.push({ k: 'limits', f, cap }); if (!cap) add('owner-limits', u, lim.tok, { f }); }
            const takes = [...pays, ...fixedPays].find(x => { const r = x.value ? [x.recv[1], x.open] : x.args[0] || [0, -1]; return selfBal(r[0], r[1]) || s.has(r[0], r[1], isParam) || T.slice(r[0], r[1] + 1).some(t => { const L = s.locals.get(t.v); return L && L.init && selfBal(L.init[0], L.init[1]); }); }) || tokenMoves.find(x => x.name !== 'transferFrom' && x.name !== 'safeTransferFrom');
            if (takes) { powers.push({ k: 'withdraw', f }); const holds = allFns.some(g => g.bs >= 0 && g !== f && (g.vis === 'public' || g.vis === 'external') && study(g, prj).writes.some(w => w.own && /balance|deposit|stak|share|sav(ed|ing)|user|position|credit|owed|fund/i.test(w.name))); if (holds) add('owner-drain', u, takes.tok, { f }); }
            if (f.name === '_authorizeUpgrade' || /^upgradeTo/.test(f.name) || s.writes.some(w => /implementation|logic/i.test(w.name))) powers.push({ k: 'upgrade', f });
            // A rescue function that can send away any token, in a contract that holds users' tokens
            const sweep = tokenMoves.find(x => (x.name === 'transfer' || x.name === 'safeTransfer') && s.has(x.recv[0], x.recv[1], i => isParam(i) && /^address/.test((s.locals.get(v(i)) || {}).type || '')));
            if (sweep) {
              const tokenParam = T.slice(sweep.recv[0], sweep.recv[1] + 1).map(t => t.v).find(n => (s.locals.get(n) || {}).param);
              const excluded = s.conds.some(q => s.has(q.r[0], q.r[1], i => v(i) === tokenParam) && s.has(q.r[0], q.r[1], i => /^(!=|==)$/.test(v(i))));
              const pullsIn = allFns.some(g => g.bs >= 0 && g.kind !== 'constructor' && g !== f && study(g, prj).ext.some(x => (/^(safeT|t)ransferFrom$/.test(x.name) && x.args.length >= 3 && T.slice(x.args[1][0], x.args[1][1] + 1).some(t => t.v === 'this')) || /^(receiveWithAuthorization|transferWithAuthorization|permitTransferFrom|permitWitnessTransferFrom)$/.test(x.name)));
              if (!excluded && pullsIn) add('owner-sweep', u, sweep.tok, { f, note: 'Anyone with this role can call ' + f.name + ' and move any token the contract holds.' });
            }
            // Burning from an address the admin chooses, with no approval spent
            const burnAny = s.calls.find(q => q.name === '_burn' && q.args[0] && s.has(q.args[0][0], q.args[0][1], isParam) && !s.has(q.args[0][0], q.args[0][1], s.isSender));
            if (burnAny && !/allowance|_spendAllowance|_approve|approved/i.test(bodyText)) {
              const bridge = /bridge|gateway|crosschain|portal|l2|l1/i.test(f.name + ' ' + f.mods.map(m => m.name).join(' '));
              add('owner-burn-any', u, burnAny.tok, { f, sev: bridge ? 'low' : undefined, note: bridge ? 'This is how bridged tokens usually leave this network: the bridge burns them here. Check which contract holds the bridge role.' : /slash|penal/i.test(f.name) ? 'This is a penalty (slashing): the role can take tokens from a holder it chooses.' : 'Whoever holds this role can burn tokens from any holder.' });
            }
            if (s.writes.some(w => /^_?owner$/i.test(w.name)) || s.calls.some(q => /^_(transferOwnership|setOwner)$/.test(q.name))) powers.push({ k: 'ownership', f });
            if (s.ext.some(x => (x.name === 'call' || x.name === 'delegatecall') && s.has(x.recv[0], x.recv[1], isParam) && x.args.some(r => s.has(r[0], r[1], isParam)))) powers.push({ k: 'anything', f });
            const known = new Set(powers.filter(p => p.f === f).map(p => p.k));
            if (!known.size && s.writes.length) powers.push({ k: 'setting', f, what: [...new Set(s.writes.map(w => w.name))].slice(0, 3).join(', ') });
          } else if (f.name === '_authorizeUpgrade' && guarded) powers.push({ k: 'upgrade', f });
          if (f.name === '_authorizeUpgrade' && (s.role === 'admin' || s.tx) && !/timelock|delay|governance|governor|dao/i.test(bodyText + ' ' + f.mods.map(m => m.name).join(' '))) add('owner-upgrade', u, f.tok, { f });

          if (ctor) {
            const m = s.calls.find(q => q.name === '_mint' && q.args[0] && s.has(q.args[0][0], q.args[0][1], s.isSender)) || s.writes.find(w => /^_?(balances?|balanceOf|_?tOwned|_?rOwned)$/i.test(w.name) && w.own);
            if (m && /supply|20|token|coin/i.test(bodyText + c.name + unknown)) add('supply-one-wallet', u, m.tok, { f });
          }
        });

        /* --- whole-contract checks --- */
        const silent = mine.filter(f => f.entry && f.s && f.s.role === 'admin' && !f.s.emits && f.s.writes.some(w => !w.keyed) && !f.mods.some(m => /^(note|logs?|emits?)$/i.test(m.name)) && !(f.mods.some(m => /^(re)?initializer$/.test(m.name)) || /^postUpgradeInit/.test(f.name)) && !f.s.calls.some(q => /^_?(mint|burn|transfer|approve|pause|unpause|grantRole|revokeRole|transferOwnership|setOwner|setRoleAdmin)$/.test(q.name) || (study(f, prj).find(q.name, 'fns') && study(study(f, prj).find(q.name, 'fns'), prj).emits)));
        if (silent.length) add('no-event', u, silent[0].tok, { c, note: 'No event in: ' + silent.slice(0, 6).map(f => f.name).join(', ') + (silent.length > 6 ? ' and ' + (silent.length - 6) + ' more' : '') + '.', lines: silent.map(f => f.line) });
        const pub = c.vars.find(x => x.vis === 'private' && /password|passwd|secret|privateKey|pincode|seed(Phrase)?$/i.test(x.name) && !x.constant);
        if (pub) add('public-secret', u, pub.tok, { c });
        if (c.kind === 'contract' && !c.abstract) {
          const takesMoney = allFns.some(f => f.bs >= 0 && f.kind !== 'constructor' && (f.mut === 'payable' || (f.kind === 'receive')));
          const sends = allFns.some(f => f.bs >= 0 && (study(f, prj).ext.some(x => (x.name === 'call' && x.value) || x.name === 'functionCallWithValue' || MOVES.test(x.name) && x.args.length <= 2 && x.name !== 'call' || x.name === 'delegatecall' || x.name === 'callcode' || x.value) || study(f, prj).calls.some(q => /^(selfdestruct|suicide|_withdraw\w*)$/.test(q.name)) || T.slice(0, 1) && (() => { const { T: t2 } = f.u; for (let i = f.bs; i < f.be; i++) if (t2[i].v === 'assembly') return true; return false; })()));
          const sure = fam.unknown.every(b => /^(I[A-Z]|ERC20|ERC721|ERC1155|Ownable|ReentrancyGuard|Pausable|AccessControl|ERC20Burnable|Ownable2Step|ERC721Enumerable|ERC721URIStorage)/.test(b));
          if (takesMoney && !sends && sure) { const f = mine.find(x => x.mut === 'payable' || x.kind === 'receive') || allFns.find(x => x.mut === 'payable'); if (f.u === u) add('locked-ether', u, f.tok, { f, c }); }
          if (/\bOwnable(Upgradeable)?\b/.test(unknown) && !/Ownable2Step/.test(unknown)) add('owner-single-step', u, c.u === u ? T.findIndex((t, i) => i > 0 && t.v === c.name && /contract/.test(v(i - 1))) : 0, { c });
          else if (c.fns.some(f => f.name === 'transferOwnership' && f.bs >= 0 && f.s && f.s.writes.some(w => /^_?owner$/i.test(w.name)))) { const f = c.fns.find(x => x.name === 'transferOwnership'); add('owner-single-step', u, f.tok, { f, c }); }
          const auth = allFns.find(f => f.name === '_authorizeUpgrade' && f.bs >= 0);
          if (auth) {
            const az = study(auth, prj), ids = new Set(); az.conds.forEach(q => { for (let i = q.r[0]; i <= q.r[1]; i++) if (auth.u.T[i].k === 'id' && /timelock|delay|governance|governor|dao/i.test(auth.u.T[i].v)) ids.add(auth.u.T[i].v); });
            for (const name of ids) {
              const setter = allFns.find(g => g.bs >= 0 && g.kind !== 'constructor' && !g.mods.some(m => /initializer/.test(m.name)) && study(g, prj).writes.some(w => w.name === name) && !study(g, prj).conds.some(q => { for (let i = q.r[0]; i <= q.r[1]; i++) if (g.u.T[i].v === name) return true; return false; }) && (study(g, prj).role === 'admin' || g.mods.length));
              if (setter && setter.u === u) add('timelock-bypass', u, setter.tok, { f: setter, note: '"' + name + '" decides upgrades, and ' + setter.name + ' can change it without waiting.' });
            }
          }
          // Tokens written out in full (not inherited): sending to the token's own address, and approvals without increase/decrease
          const prjFns = (prj.units || []).flatMap(x => x.contracts.flatMap(k => k.fns));
          const own = n => allFns.find(g => g.name === n && g.bs >= 0 && g.c === c);
          const mover = own('_transfer') || own('_update') || own('transfer');
          if (mover && c.kind === 'contract' && !c.abstract && /balance/i.test(c.vars.map(x => x.name).join(' '))) {
            const mv = mover.u.T.slice(mover.bs, mover.be).map(t => t.v).join(' ');
            const refusesZero = /!= address \( 0 \)|== address \( 0 \)|ZERO|zero/i.test(mv), mentionsSelf = prjFns.some(g => g.bs >= 0 && g.kind !== 'constructor' && /address \( this \)/.test(g.u.T.slice(g.bs, g.be).map(t => t.v).join(' ')));
            if (refusesZero && !mentionsSelf) add('self-send-lost', u, mover.tok, { f: mover });
          }
          const ap = own('approve');
          if (ap && !prjFns.some(g => /^(increaseAllowance|decreaseAllowance|increaseApproval|decreaseApproval|safeIncreaseAllowance|permit)$/.test(g.name)) && c.kind === 'contract' && !c.abstract) add('approve-race', u, ap.tok, { f: ap });
          const dsVar = c.vars.find(x => /^_?DOMAIN_SEPARATOR$/i.test(x.name) && !x.constant);
          if (dsVar && allFns.some(f => f.kind === 'constructor' && f.bs >= 0 && study(f, prj).writes.some(w => w.name === dsVar.name)) && !allFns.some(f => f.kind !== 'constructor' && f.bs >= 0 && f.u.T.slice(f.bs, f.be).some((t, i, arr) => t.v === 'chainid' || /^_?(get)?[cC]hain[iI]d$/.test(t.v)))) add('sig-chain', u, dsVar.tok, { c });
          const upg = /Initializable|Upgradeable/.test(unknown + ' ' + c.bases.join(' ')) && allFns.some(f => f.mods.some(m => m.name === 'initializer'));
          if (upg && !allFns.some(f => f.kind === 'constructor' && f.bs >= 0 && (study(f, prj).calls.some(q => q.name === '_disableInitializers') || f.mods.some(m => m.name === 'initializer')))) { const f = allFns.find(x => x.mods.some(m => m.name === 'initializer')); if (f.u === u) add('implementation-open', u, f.tok, { f, c }); }
        }
        if (ownable && c.kind === 'contract' && /Ownable/.test(unknown)) powers.push({ k: 'ownership', f: null });
        c.powers = powers;
      }
    });
  }

  /* ---------- What kind of contract is it? ---------- */

  function traitsOf(c, prj) {
    const fam = prj.family(c), fns = fam.all.filter(x => x.kind !== 'interface').flatMap(x => x.fns).filter(f => f.bs >= 0), vars = fam.all.flatMap(x => x.vars), uniq = a => [...new Set(a)];
    const isOpen = f => f.kind === 'function' && !f.oldCtor && (f.vis === 'public' || f.vis === 'external' || (!f.vis && (f.u.minor || 8) < 5));
    const open = fns.filter(isOpen), has = new Set([...open.map(f => f.name), ...vars.filter(v => v.vis === 'public').map(v => v.name)]);
    const missing = fam.unknown.filter(b => !/^I[A-Z]/.test(b)), from20 = missing.some(b => /(ERC|BEP)-?20/.test(b));
    const word = (f, rx) => { const { T } = f.u, out = []; for (let i = f.bs; i < f.be; i++) if (T[i].k === 'id' && rx.test(T[i].v) && T[i].v !== 'block' && !(T[i - 1].v === '.' && T[i - 2].v === 'block')) out.push(T[i].v); return uniq(out); };
    const reach = (f, rx, own, seen) => { if (seen.has(f)) return false; seen.add(f); const s = study(f, prj); if (own(f, s)) return true; return s.calls.some(q => rx.test(q.name) || (!/^_(update|transfer|move)$/.test(q.name) && s.find && s.find(q.name, 'fns') && reach(s.find(q.name, 'fns'), rx, own, seen))); };
    const supply = (op, not) => (f, s) => !/^_(update|transfer|move)$/.test(f.name) && s.writes.some(w => /^_?totalSupply_?$/i.test(w.name) && op.test(w.op)) && !not.test(f.name);
    const path = fns.filter(f => /^(_?transfer(From)?|_update|_move|_tokenTransfer|_transferStandard|_basicTransfer|_beforeTokenTransfer|_afterTokenTransfer|_?takeFees?)$/.test(f.name));
    const conds = rx => uniq(path.flatMap(f => { const s = study(f, prj), { T } = f.u; return s.conds.flatMap(q => { const out = []; for (let i = q.r[0]; i <= q.r[1]; i++) if (T[i].k === 'id' && T[i].v !== 'block' && rx.test(T[i].v)) out.push(T[i].v); return out; }); }));
    const ctor = fns.find(f => f.kind === 'constructor' && f.c === c) || fns.find(f => f.kind === 'constructor'), cs = ctor && study(ctor, prj);
    const first = cs && (cs.calls.find(q => q.name === '_mint' && q.args[0]) || null), bal = cs && cs.writes.find(w => /^_?(balances?|balanceOf|_?tOwned|_?rOwned)$/i.test(w.name));
    return {
      token: (has.has('transfer') && has.has('balanceOf')) || from20, missing, has: [...has],
      mints: uniq(open.filter(f => reach(f, /^_?(mint|issue)\w*$/i, supply(/^(\+=|=)$/, /burn|destroy/i), new Set())).map(f => f.name)),
      burns: uniq(open.filter(f => reach(f, /^_?burn\w*$/i, supply(/^-=$/, /^$/), new Set())).map(f => f.name)),
      fees: uniq(path.flatMap(f => word(f, /fee|tax/i))).slice(0, 8), gates: conds(/trad(ing|e)|launch|canTransfer|transfersEnabled/i), lists: conds(/black|blocked|banned|isBot|bots|frozen|frozen|deny|sniper/i), limits: conds(/max\w*(tx|transaction|wallet|transfer|buy|sell|hold|amount)/i), waits: conds(/cooldown|lastT(x|rade|ransfer)/i),
      pausedCheck: path.some(f => f.mods.some(m => /whenNotPaused/.test(m.name)) || word(f, /^_?paused$/i).length > 0) || missing.some(b => /Pausable/.test(b)),
      hooks: uniq(path.flatMap(f => study(f, prj).ext.filter(x => !/^(add|sub|mul|div|mod|balanceOf|length|max|encode\w*)$/.test(x.name)).map(x => x.name))),
      owner: (c.powers || []).length > 0 || missing.some(b => /Ownable|AccessControl/.test(b)) || vars.some(v => /^_?owner$/i.test(v.name)),
      upgrade: has.has('upgradeTo') || has.has('upgradeToAndCall') || fam.all.concat().some(x => /UUPS|TransparentUpgradeable/.test(x.name)) || missing.some(b => /UUPS|Upgradeable/.test(b)) || fns.some(f => f.kind === 'fallback' && study(f, prj).ext.some(x => x.name === 'delegatecall')),
      initial: first ? (study(ctor, prj).isSender(first.args[0][0]) ? 'deployer' : 'chosen') : bal ? (bal.own ? 'deployer' : 'chosen') : '',
      payable: uniq(fns.filter(f => f.kind !== 'constructor' && (f.mut === 'payable' || f.kind === 'receive')).map(f => (f.kind === 'function' ? f.name : f.kind)))
    };
  }

  /* ---------- Putting a result together ---------- */

  const RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const WEIGHT = { critical: 60, high: 25, medium: 8, low: 2, info: 0 };

  function scoreOf(findings) {
    const seen = {}; let sum = 0; const has = {};
    findings.filter(f => f.state !== 'fixed' && f.state !== 'dismissed').slice().sort((a, b) => RANK[a.sev] - RANK[b.sev]).forEach(f => {
      const n = seen[f.id] = (seen[f.id] || 0) + 1; has[f.sev] = true;
      sum += WEIGHT[f.sev] / Math.pow(2, n - 1);
    });
    let s = Math.round(100 * Math.exp(-sum / 60));
    if (has.critical) s = Math.min(s, 39); else if (has.high) s = Math.min(s, 69);
    return s;
  }

  function scan(files, library) {
    if (typeof files === 'string') files = [{ name: 'Contract.sol', text: files }];
    const lib = {}; library.forEach(x => { lib[x.id] = x; });
    const units = files.map(f => parse(f.text, f.name)), prj = project(units), found = new Map();
    const add = (id, u, tok, o) => {
      o = o || {};
      const L = lib[id]; if (!L) return;
      const line = o.line || (tok !== null && tok >= 0 && u.T[tok] ? u.T[tok].line : 1), key = /^(floating-pragma|old-compiler|todo-left)$/.test(id) ? id : id === 'zero-address' && o.f && o.f.c ? [id, u.file, o.f.c.name].join('|') : [id, u.file, o.f ? o.f.c.name + '.' + o.f.name + ':' + o.f.line : o.c ? o.c.name : ''].join('|');
      const old = found.get(key);
      if (old) { if (old.file !== u.file) { old.more = (old.more || 0) + 1; return; } if (!old.lines.includes(line) && old.lines.length < 30) old.lines.push(line); if (o.sev && RANK[o.sev] < RANK[old.sev]) old.sev = o.sev; return; }
      found.set(key, { id, sev: o.sev || L.sev, title: L.title, file: u.file, line, lines: (o.lines || [line]).slice(0, 30), contract: o.f && o.f.c ? o.f.c.name : o.c ? o.c.name : '', fn: o.f ? o.f.name : '', note: o.note || '', key });
    };
    checks(prj, add);
    const findings = [...found.values()].sort((a, b) => RANK[a.sev] - RANK[b.sev] || a.file.localeCompare(b.file) || a.line - b.line);
    const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }; findings.forEach(f => counts[f.sev]++);
    // A function changes data if it writes storage itself, or calls an internal function that does (transfer -> _transfer).
    const byName = new Map(); units.forEach(u => u.contracts.forEach(c => c.fns.forEach(g => { if (g.bs >= 0 && !byName.has(c.name + '.' + g.name)) byName.set(c.name + '.' + g.name, g); if (g.bs >= 0 && !byName.has(g.name)) byName.set(g.name, g); })));
    const changesDeep = (f, seen = new Set()) => { if (seen.has(f) || seen.size > 12) return false; seen.add(f); const s = f.s || f.studied || {}; if (s.writes && s.writes.length) return true; return (s.calls || []).some(q => { const g = byName.get((f.c ? f.c.name + '.' : '') + q.name) || byName.get(q.name); return g && g !== f && changesDeep(g, seen); }); };
    const paysDeep = (f, seen = new Set()) => { if (seen.has(f) || seen.size > 12) return false; seen.add(f); if (f.paysOut) return true; const s = f.s || f.studied || {}; return (s.calls || []).some(q => { const g = byName.get((f.c ? f.c.name + '.' : '') + q.name) || byName.get(q.name); return g && g !== f && paysDeep(g, seen); }); };
    const contracts = units.flatMap(u => u.contracts.map(c => ({
      name: c.name, kind: c.abstract ? 'abstract contract' : c.kind, file: u.file, line: c.line, endLine: c.endLine, bases: c.bases, traits: c.kind === 'contract' && !c.abstract ? traitsOf(c, prj) : null,
      functions: c.fns.filter(f => f.kind !== 'modifier').map(f => {
        const s = f.s || (f.studied || {}), shut = f.vis === 'internal' || f.vis === 'private';
        return { name: f.kind === 'function' ? f.name : f.kind, line: f.line, endLine: f.endLine, inputs: f.params.map(p => p.type + (p.name ? ' ' + p.name : '')).join(', '), mut: f.mut || '', vis: f.vis || (f.kind === 'function' ? 'public' : ''),
          who: f.kind === 'constructor' || f.ctor ? 'Runs once' : shut ? 'Inside only' : s.role === 'admin' ? 'Owner or admin' : s.role === 'own' ? 'Item owner' : s.role === 'unknown' ? 'Limited' : s.tx ? 'Owner, by tx.origin' : 'Anyone',
          changes: changesDeep(f), pays: paysDeep(f), body: f.bs >= 0 };
      }),
      powers: (c.powers || []).map(p => ({ k: p.k, fn: p.f ? p.f.name : 'transferOwnership', line: p.f ? p.f.line : c.line, cap: !!p.cap, what: p.what || '' }))
    })));
    const code = units.reduce((n, u) => { const on = new Set(); u.T.forEach(t => on.add(t.line)); return n + on.size; }, 0);
    const pragma = units.map(u => u.pragmas.find(p => /solidity/.test(p.text))).filter(Boolean).map(p => p.text.replace(/^pragma\s+solidity\s*/, '').trim());
    return { findings, counts, score: scoreOf(findings), contracts, lines: code, compiler: [...new Set(pragma)].join(', '), imports: units.flatMap(u => u.imports.map(i => i.text.replace(/^import\s*/, ''))), files: files.map(f => f.name), empty: !units.some(u => u.contracts.length) };
  }

  return { scan, parse, score: scoreOf, RANK };
});
