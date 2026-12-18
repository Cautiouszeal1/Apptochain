/* Apptochain scanner for websites and server code (JavaScript, TypeScript and HTML).
   It also lists what the project connects to. Runs in the browser (window.ApptoAppScan) and in Node. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoAppScan = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const JS = /\.(m?js|cjs|jsx|tsx?|mts)$/i, HTML = /\.(html?|vue|svelte)$/i, ENV = /(^|\/)\.env(\.[\w.-]+)?$/i, JSONF = /\.json$/i;
  const reads = name => JS.test(name) || HTML.test(name) || ENV.test(name) || /(^|\/)(package|package-lock|vercel|firebase)\.json$/i.test(name) || /(^|\/)(netlify\.toml|_headers|next\.config\.\w+)$/i.test(name);

  // Two copies of the code with positions kept: one without comments, one without comments or text in quotes
  function mask(src) {
    const a = src.split(''), b = src.split(''), blank = (arr, i) => { if (arr[i] !== '\n') arr[i] = ' '; };
    let i = 0, prev = ''; const n = src.length, tpl = [];
    const string = q => { i++; while (i < n && src[i] !== q && src[i] !== '\n') { if (src[i] === '\\') { blank(b, i); i++; } blank(b, i); i++; } i++; prev = '"'; };
    const template = () => { while (i < n) { if (src[i] === '\\') { blank(b, i); blank(b, i + 1); i += 2; continue; } if (src[i] === '`') { i++; prev = '"'; return; } if (src[i] === '$' && src[i + 1] === '{') { tpl.push(0); i += 2; prev = '{'; return; } blank(b, i); i++; } };
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') { blank(a, i); blank(b, i); i++; } continue; }
      if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2), end = e < 0 ? n : e + 2; while (i < end) { blank(a, i); blank(b, i); i++; } continue; }
      if (c === '"' || c === "'") { string(c); continue; }
      if (c === '`') { i++; template(); continue; }
      if (c === '/' && (/[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || prev === '' || /\b(return|typeof|case|in|of)\s*$/.test(src.slice(Math.max(0, i - 10), i)))) {
        let j = i + 1, cls = false, ok = false; while (j < n && src[j] !== '\n') { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) { ok = true; break; } j++; }
        if (ok) { for (let k = i + 1; k < j; k++) blank(b, k); i = j + 1; prev = '"'; continue; }
      }
      if (tpl.length) { if (c === '{') tpl[tpl.length - 1]++; else if (c === '}') { if (!tpl[tpl.length - 1]) { tpl.pop(); i++; template(); continue; } tpl[tpl.length - 1]--; } }
      if (!/\s/.test(c)) prev = c;
      i++;
    }
    return { code: a.join(''), bare: b.join('') };
  }

  function view(f) {
    const v = { name: f.name, src: f.text, kind: HTML.test(f.name) ? 'html' : JS.test(f.name) ? 'js' : ENV.test(f.name) ? 'env' : 'data', html: '' };
    if (v.kind === 'js') Object.assign(v, mask(f.text));
    else if (v.kind === 'html') {
      const blank = t => t.replace(/[^\n]/g, ' '); let code = '', bare = '', at = 0; const src = f.text.replace(/<!--[\s\S]*?-->/g, blank);
      let html = src; const rx = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi; let m;
      while ((m = rx.exec(src))) {
        const s = m.index + m[0].indexOf('>') + 1, data = /type\s*=\s*["']?(application\/(ld\+)?json|text\/template|importmap)/i.test(m[1]), k = data ? { code: blank(m[2]), bare: blank(m[2]) } : mask(m[2]);
        code += blank(src.slice(at, s)) + k.code; bare += blank(src.slice(at, s)) + k.bare; at = s + m[2].length; html = html.slice(0, s) + blank(m[2]) + html.slice(at);
      }
      v.code = code + blank(src.slice(at)); v.bare = bare + blank(src.slice(at)); v.html = html;
    } else { v.code = v.bare = ''; }
    const starts = [0]; for (let i = 0; i < f.text.length; i++) if (f.text[i] === '\n') starts.push(i + 1);
    v.line = at => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; } return lo + 1; };
    v.server = v.kind === 'js' && (/(^|\/)(api|server|functions|routes|backend)\//i.test(f.name) || /(^|\/)(server|index)\.(m?js|ts)$/i.test(f.name) || /module\.exports\s*=\s*(async\s*)?\(?\s*req\b|export\s+default\s+(async\s+)?function\s*\w*\s*\(\s*req|\b(app|router)\.(get|post|put|patch|delete|use)\s*\(|createServer\s*\(/.test(v.code));
    v.wallet = /\bethereum\b|\bethers\b|\bweb3\b|\bviem\b|\bwagmi\b|eth_(requestAccounts|sendTransaction)/i.test(v.code) || /ethers|web3|wallet-?connect/i.test((v.html.match(/<script[^>]+src[^>]+>/gi) || []).join(' '));
    return v;
  }

  // The expression that starts at a position, up to the end of its statement
  function upto(v, at, max) { let d = 0, i = at; const end = Math.min(v.bare.length, at + (max || 6000)); for (; i < end; i++) { const c = v.bare[i]; if (c === '(' || c === '[' || c === '{') d++; else if (c === ')' || c === ']' || c === '}') { if (!d) break; d--; } else if (!d && c === ';') break; else if (!d && c === '\n' && !/^\s*[.+?:|&)]/.test(v.bare.slice(i + 1, i + 60)) && !/[+?:|&=(,]\s*$/.test(v.bare.slice(Math.max(at, i - 20), i)) && v.bare.slice(at, i).trim()) break; } return [at, i]; }
  const SECRET = '[\\w$]*(?:SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|API_?KEY|ADMIN_?KEY|SIGNER|MNEMONIC|_KEY|_PASS)[\\w$]*';
  const PLACEHOLDER = /^(your|my|x{3,}|<|example|change|test|dummy|placeholder|process|sample|insert|enter|todo|none|null|undefined|\*+|\.{3})|example|placeholder/i;
  const INPUT = '(?:req|request|ctx|event)(?:\\.request)?\\.(?:query|body|params|queryStringParameters|searchParams)';

  function check(v, add) {
    const all = (rx, from, fn) => { let m; rx.lastIndex = 0; while ((m = rx.exec(from))) { if (fn(m) === false) break; if (!m[0]) rx.lastIndex++; } };
    const { code, bare, html } = v;

    if (v.kind === 'env') {
      if (!/\.(example|sample|template|dist|defaults?)$/i.test(v.name)) { const m = new RegExp('^\\s*(?:export\\s+)?' + SECRET + '[ \\t]*=[ \\t]*["\']?([^\\s"\'#]{4,})', 'im').exec(v.src); if (m && !PLACEHOLDER.test(m[1])) add('app-env-file', v, m.index + m[0].search(/\S/)); }
      return;
    }
    if (/(^|\/)package\.json$/i.test(v.name)) { all(/"([@\w./-]+)"\s*:\s*"(latest|\*|x|>=?\s*[\d.]+)"/g, v.src, m => { if (!/"(engines|node|npm|name|version)"/.test(m[0])) add('app-floating', v, m.index, '"' + m[1] + '" is set to ' + m[2] + '.'); }); return; }
    if (v.kind === 'data') return;

    /* Keys and secrets */
    const texts = code + (v.kind === 'html' ? '' : '');
    if (/-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/.test(texts)) add('app-secret', v, texts.search(/-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/));
    all(/\b(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36,}|sk-[A-Za-z0-9_-]{32,}|sk_live_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{20,}|\d{8,10}:AA[A-Za-z0-9_-]{33})\b/g, texts, m => { add('app-secret', v, m.index, 'It looks like a live service key.'); });
    all(/\b(private_?key|secret_?key|api_?secret|client_?secret|mnemonic|seed_?phrase|recovery_?phrase|passw(?:or)?d|auth_?token|access_?token|bot_?token|admin_?key|signer_?key)\b["']?\s*[:=]\s*(["'`])([^"'`\n$]{8,})\2/gi, code, m => {
      const val = m[3].trim(); if (PLACEHOLDER.test(val) || /\s{2}|[{}<>()]/.test(val)) return;
      const hex = /^(0x)?[0-9a-f]{64}$/i.test(val), words = /^([a-z]{3,8} ){11,23}[a-z]{3,8}$/.test(val), mixed = !/\s/.test(val) && val.length >= 12 && /\d/.test(val) && /[a-z]/i.test(val);
      if (hex || words || mixed) add('app-secret', v, m.index);
    });
    all(new RegExp('\\b(?:NEXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_)\\w*(?:SECRET|PRIVATE|SERVICE_ROLE|ADMIN_KEY|PASSWORD|MNEMONIC)\\w*', 'g'), bare, m => { add('app-public-secret', v, m.index, 'The setting is ' + m[0] + '.'); });
    all(/console\.(log|info|debug|warn|error)\s*\(/g, bare, m => { const [a, b] = upto(v, m.index + m[0].length), t = bare.slice(a, b); if (new RegExp('process\\.env\\.' + SECRET).test(t) && !/Boolean\s*\(|!!|typeof|\.length|\?/.test(t)) add('app-log-secret', v, m.index); });
    all(new RegExp('(?:' + INPUT + '|\\b(?:q|query|params))(?:\\.\\w+|\\[[^\\]]+\\]|\\.get\\([^)]*\\))\\s*[!=]==?\\s*process\\.env\\.\\w+|process\\.env\\.\\w+\\s*[!=]==?\\s*(?:' + INPUT + ')\\.\\w+', 'g'), code, m => { if (!/\.body/.test(m[0])) add('app-secret-in-url', v, m.index); });
    all(/(local|session)Storage\.setItem\s*\(\s*["'`]([^"'`]+)["'`]/g, code, m => { if (/mnemonic|seed|recovery|private.?key/i.test(m[2])) add('app-browser-secret', v, m.index); });

    /* Unsafe input */
    all(/(^|[^.\w$])(eval|new\s+Function)\s*\(/g, bare, m => { const s = m.index + m[0].length, [a, b] = upto(v, s); if (/[A-Za-z_$]/.test(bare.slice(a, b).replace(/["'`]/g, ''))) add('app-eval', v, m.index + m[1].length); });
    all(/\.(innerHTML|outerHTML)\s*\+?=(?!=)\s*|\.insertAdjacentHTML\s*\(|document\.write(ln)?\s*\(|dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*/g, bare, m => {
      const [a, b] = upto(v, m.index + m[0].length), t = code.slice(a, b), q = bare.slice(a, b);
      if (/\b(esc|escape\w*|sanitize\w*|encode\w*|DOMPurify|purify|safe\w*|clean\w*|h)\s*[(.`]/i.test(q)) return;
      const inner = []; t.replace(/\$\{([^}]*)\}/g, (_, x) => { inner.push(x); return ''; }); q.replace(/\$\{[^}]*\}/g, '').replace(/["'`][^"'`]*["'`]/g, ' ').split('+').forEach(x => { if (/[A-Za-z_$]/.test(x)) inner.push(x); });
      // A choice between two fixed texts is safe, and so is a list written into the same file
      const fixedList = x => { const id = /^\s*([A-Za-z_$][\w$]*)/.exec(x); if (!id) return false; const before = bare.slice(0, m.index + m[0].length + (b - a)), w = new RegExp('([\\w$]+)(?:\\.\\w+\\([^()]*\\))*\\s*\\.(?:map|forEach)\\(\\s*\\(?\\[?[^)=]{0,60}?\\b' + id[1].replace(/\$/g, '\\$') + '\\b[^=]{0,60}=>', 'g'); let k, name = ''; while ((k = w.exec(before))) name = k[1]; return !!name && new RegExp('\\b(?:const|let|var)\\s+' + name.replace(/\$/g, '\\$') + '\\s*=\\s*[\\[{]').test(bare); };
      const risky = inner.map(x => (x.includes('?') && !/\?\./.test(x) ? x.slice(x.indexOf('?') + 1).replace(/["'`][^"'`]*["'`]/g, ' ') : x)).filter(x => /[A-Za-z_$]/.test(x) && !fixedList(x)).filter(x => x.trim() && !/^\s*[\d.+\-*/%() ]*$/.test(x) && !/(\.length|\b(i|j|k|n|idx|index|count|total|pct|percent|num|size|width|height|year|score)\b\s*(\+\s*1)?\s*$)|toFixed|toLocaleString|Math\.|Number\(|parseInt|parseFloat/i.test(x) && !/^\s*(old|prev|orig|original|html|markup|tpl|template|icon\w*|svg\w*|spinner|[A-Z][A-Z0-9_]+)\s*$/.test(x));
      if (risky.length) add('app-html', v, m.index, 'It includes ' + risky[0].trim().replace(/\s+/g, ' ').slice(0, 60) + '.', /\b(req|location|search|hash|params|query|message|comment|user|name|data|json|result)\b/i.test(risky.join(' ')) ? undefined : 'low');
    });
    if (/child_process/.test(code)) all(/\b(exec|execSync|spawn|spawnSync)\s*\(/g, bare, m => { const [a, b] = upto(v, m.index + m[0].length), t = code.slice(a, b).split(',')[0]; if (/\$\{|\+/.test(t)) add('app-command', v, m.index); });
    all(/\.(query|execute|raw|unsafe|\$queryRawUnsafe)\s*\(\s*(?=[`"'])/g, code, m => { const [a, b] = upto(v, m.index + m[0].length), t = code.slice(a, b); if (/\b(SELECT|INSERT|UPDATE|DELETE|DROP)\b/i.test(t) && (/\$\{/.test(t.split('`')[1] || '') || /["']\s*\+\s*[A-Za-z_$]/.test(t))) add('app-sql', v, m.index); });
    all(new RegExp('\\b(readFile|readFileSync|createReadStream|sendFile|writeFile|writeFileSync|unlink)\\s*\\(', 'g'), bare, m => { const [a, b] = upto(v, m.index + m[0].length); if (new RegExp(INPUT).test(bare.slice(a, b))) add('app-path', v, m.index); });
    all(/\b(fetch|axios(?:\.\w+)?|got|request)\s*\(/g, bare, m => { const [a, b] = upto(v, m.index + m[0].length); if (new RegExp('^\\s*' + INPUT + '\\b').test(bare.slice(a, b))) add('app-fetch', v, m.index); });
    all(/\.redirect\s*\(/g, bare, m => { const [a, b] = upto(v, m.index + m[0].length); if (new RegExp('(^|,)\\s*' + INPUT + '\\b').test(bare.slice(a, b))) add('app-redirect', v, m.index); });

    /* Who can call the server */
    if (v.server) {
      const bot = /TELEGRAM|BOT_TOKEN|api\.telegram\.org/i.test(code) && /\b(message|edited_message|callback_query|update)\b[\s\S]{0,400}\bchat\b/.test(bare);
      if (bot && /req\.body|request\.body|await\s+req\.json/.test(bare) && !/secret[-_]?token|webhook[-_]?secret|HOOK_SECRET/i.test(code)) add('app-webhook', v, Math.max(0, bare.search(/req(uest)?\.body|req\.json/)));
      const store = /\b(hset|hsetnx|set|sadd|insert\w*|create|add|save|put|zadd)\b\s*\(|["'](HSET|HSETNX|SET|SADD|ZADD)["']|\bINSERT\s+INTO\b/i, body = /(req(uest)?\.)?body\s*(\.|\[)\s*["']?\w*(address|wallet)\w*/i.exec(code);
      if (body && store.test(code) && !/verifyMessage|recoverAddress|verifyTypedData|verifySignature|ecrecover|\bsiwe\b|personal_ecRecover|signature/i.test(code)) add('app-identity', v, body.index);
      const redisRead = /\b(?:redis|kv|cache|store|client|db)\w*\.(?:get|hget|exists|hexists|sismember)\s*\(|["'](?:GET|HGET|EXISTS|HEXISTS|SISMEMBER)["']\s*,/i.exec(code), redisWrite = redisRead && new RegExp(/\b(?:redis|kv|cache|store|client|db)\w*\.(?:set|hset|hsetnx|sadd|setnx)\s*\(|["'](?:SET|HSET|HSETNX|SADD|SETNX)["']\s*,/.source, 'gi');
      if (redisRead && /redis|upstash|\bkv\b/i.test(code) && !/\beval\w*\s*\(|["']EVAL(SHA)?["']|\bmulti\s*\(|["']MULTI["']|\bwatch\s*\(/i.test(code.slice(redisRead.index))) {
        redisWrite.lastIndex = redisRead.index + redisRead[0].length; const w = redisWrite.exec(code), between = w && code.slice(redisRead.index, w.index);
        if (w && /await|\.then/.test(between) && /\bif\s*\(/.test(between)) add('app-race', v, redisRead.index, 'It checks on line ' + v.line(redisRead.index) + ' and saves on line ' + v.line(w.index) + '.');
      }
      const paid = new RegExp('process\\.env\\.' + SECRET).exec(code);
      if (paid && /\bfetch\s*\(|axios|https?\.request|\.(send|create)\s*\(/.test(bare) && /\breq(uest)?\.(query|body|method)|await\s+req\.json/.test(bare) && !/rate.?limit|ratelimit|limiter|throttle|too_?many|\b429\b|INCR|quota/i.test(code) && !bot) add('app-no-limit', v, bare.search(/\bfetch\s*\(|axios|https?\.request|\.(send|create)\s*\(/));
      all(/\.(json|send|end)\s*\(/g, bare, m => { const [a, b] = upto(v, m.index + m[0].length); const own = /\binstanceof\s+(?!\w*Error\b)[A-Z]\w*/.test(bare.slice(Math.max(0, m.index - 240), m.index).split(/[;{}]/).pop()); /* the site's own prepared message */ if (!own && /\b(e|err|error|ex)\.(stack|message)\b|:\s*String\((e|err|error)\)/.test(bare.slice(a, b))) add('app-error', v, m.index); });
    }
    all(/\bjwt\.decode\s*\(|ignoreExpiration\s*:\s*true|algorithms\s*:\s*\[\s*["']none["']/gi, code, m => { add('app-jwt', v, m.index); });
    if (/Access-Control-Allow-Credentials["']?\s*[,:]\s*["']?true|credentials\s*:\s*true/i.test(code)) { const m = /Access-Control-Allow-Origin["']?\s*[,:]\s*(["']\*["']|req\.headers\.origin|origin\b)|origin\s*:\s*(true|["']\*["'])/i.exec(code); if (m) add('app-cors', v, m.index); }

    /* Wallet pages */
    const asks = /(seed|recovery|secret|backup)[\s_-]*phrase|mnemonic|private[\s_-]*key|12[\s-]*word|24[\s-]*word/i;
    all(/<(input|textarea)\b[^>]*>/gi, html + (v.kind === 'js' ? code : ''), m => { if (asks.test(m[0]) && !/type\s*=\s*["']?(hidden|checkbox|radio|submit|button)/i.test(m[0])) add('app-seed-prompt', v, m.index); });
    all(/\.?\b(approve|increaseAllowance)\b\s*[(,]/g, bare, m => { const [a, b] = upto(v, m.index + m[0].length, 400); if (/MaxUint256|maxUint256|MAX_UINT|2n?\s*\*\*\s*256n?|0xf{40,}/.test(code.slice(a, b))) add('app-unlimited', v, m.index); });
    const send = /\.sendTransaction\s*\(|["']eth_sendTransaction["']/.exec(code); if (send && !v.server && !/chain_?id|switchEthereumChain|switchChain|ensureChain|getNetwork/i.test(code)) add('app-chain', v, send.index);
    if (v.kind === 'html') { const hosts = [], rx = /<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\/([^/"'\s>]+)[^>]*>/gi; let m, first = -1; while ((m = rx.exec(html))) if (!/\bintegrity\s*=/i.test(m[0])) { if (first < 0) first = m.index; if (!hosts.includes(m[1])) hosts.push(m[1]); } if (first >= 0) add('app-script', v, first, 'From ' + hosts.slice(0, 4).join(', ') + (hosts.length > 4 ? ' and others' : '') + (v.wallet ? '. This page also uses a wallet.' : '.'), v.wallet ? 'medium' : undefined); }

    /* Set-up */
    all(/rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED["']?\]?\s*=\s*["']?0/g, code, m => { add('app-tls', v, m.index); });
    all(/(fetch|axios(?:\.\w+)?|new\s+WebSocket)\s*\(\s*["'`](http|ws):\/\/(?!localhost|127\.|0\.0\.0\.0|\[?::1)/g, code, m => { add('app-http', v, m.index); });
    all(/<script\b[^>]*\bsrc\s*=\s*["']http:\/\/(?!localhost|127\.)/gi, html, m => { add('app-http', v, m.index); });
    all(/\b(\w*(?:token|secret|password|otp|nonce|session_?id|reset|api_?key|code)\w*)\s*[:=][^=;\n]{0,60}Math\.random\s*\(/gi, bare, m => { if (!/color|encode|decode|barcode|country/i.test(m[1])) add('app-random', v, m.index); });
  }

  /* What the project is made of and what it talks to */
  function facts(views) {
    const f = { pages: [], handlers: [], scripts: [], hosts: {}, outsideScripts: {}, env: {}, stores: {}, wallets: [], packages: [] };
    const bump = (o, k, n) => { (o[k] = o[k] || []).includes(n) || o[k].push(n); };
    views.forEach(v => {
      if (v.kind === 'html') f.pages.push(v.name); else if (v.server) f.handlers.push(v.name); else if (v.kind === 'js') f.scripts.push(v.name);
      if (v.wallet) f.wallets.push(v.name);
      (v.code.match(/["'`](?:https?|wss?):\/\/[a-z0-9.-]+\.[a-z]{2,}/gi) || []).forEach(u => { const h = u.replace(/^["'`]\w+:\/\//, '').toLowerCase(); if (!/(^|\.)(w3\.org|schema\.org|example\.com)$/.test(h)) bump(f.hosts, h, v.name); });
      (v.html.match(/<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\/[^>]+>/gi) || []).forEach(t => { const h = /\/\/([^/"'\s>]+)/.exec(t)[1].toLowerCase(), k = h + '|' + (/\bintegrity\s*=/i.test(t) ? 'yes' : 'no'); bump(f.outsideScripts, k, v.name); });
      (v.code.match(/process\.env\.(\w+)|import\.meta\.env\.(\w+)|process\.env\[["'](\w+)["']\]/g) || []).forEach(e => bump(f.env, e.replace(/.*[.["'](\w+)["'\]]*$/, '$1'), v.name));
      // Settings read through a short name, such as const env = process.env, or taken apart with { A, B }
      (v.code.match(/\b(?:const|let|var)\s+\w+\s*=\s*process\.env\s*[,;\n]/g) || []).forEach(d => { const k = d.match(/\s(\w+)\s*=/)[1]; (v.code.match(new RegExp('\\b' + k + '\\.[A-Z][A-Z0-9_]{2,}\\b', 'g')) || []).forEach(e => bump(f.env, e.slice(k.length + 1), v.name)); });
      (v.code.match(/\{[^{}]{1,600}\}\s*=\s*process\.env\b(?!\.)/g) || []).forEach(d => (d.slice(1, d.indexOf('}')).match(/(?:^|,)\s*([A-Z][A-Z0-9_]{2,})/g) || []).forEach(e => bump(f.env, e.replace(/[\s,]/g, ''), v.name)));
      [['Browser storage', /\b(local|session)Storage\b|indexedDB/], ['Redis', /redis|upstash|@vercel\/kv/i], ['SQL database', /\b(postgres|mysql|sqlite|prisma|knex|drizzle)\b|\bpg\b['"]/i], ['MongoDB', /mongo(db|ose)/i], ['Firebase or Supabase', /(from|require\()\s*["'](firebase|@firebase|@supabase)|\b(getFirestore|getDatabase)\s*\(|\bfirebase\.(initializeApp|firestore|database|auth)\s*\(/]].forEach(([k, rx]) => { if (rx.test(v.code)) bump(f.stores, k, v.name); });
    });
    const lock = views.find(v => /(^|\/)package-lock\.json$/i.test(v.name)), pkg = views.filter(v => /(^|\/)package\.json$/i.test(v.name)), list = new Map();
    if (lock) try { const j = JSON.parse(lock.src); Object.entries(j.packages || {}).forEach(([k, p]) => { const n = k.split('node_modules/').pop(); if (n && p && p.version && !p.link) list.set(n + '@' + p.version, { name: n, version: p.version, exact: true, dev: !!p.dev }); }); if (!j.packages) Object.entries(j.dependencies || {}).forEach(([n, p]) => list.set(n + '@' + p.version, { name: n, version: p.version, exact: true, dev: !!p.dev })); } catch (e) { /* not readable */ }
    if (!list.size) pkg.forEach(v => { try { const j = JSON.parse(v.src); [['dependencies', false], ['devDependencies', true]].forEach(([k, dev]) => Object.entries(j[k] || {}).forEach(([n, r]) => { const m = /\d+\.\d+\.\d+[\w.+-]*/.exec(String(r)); list.set(n + '@' + r, { name: n, version: m ? m[0] : '', exact: /^\d/.test(String(r)), range: String(r), dev }); })); } catch (e) { /* not readable */ } });
    f.packages = [...list.values()];
    return f;
  }

  const RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  function scan(files, library) {
    const lib = {}; library.forEach(x => { lib[x.id] = x; });
    const views = files.filter(f => reads(f.name) && !/\.min\.js$/i.test(f.name)).map(view), found = new Map();
    const add = (id, v, at, note, sev) => {
      const L = lib[id]; if (!L) return; const line = v.line(Math.max(0, at)), unsure = id === 'app-html' && sev === 'low', key = unsure ? 'app-html|unsure' : [id, v.name].join('|'), old = found.get(key);
      // Places where it isn't clear that the text comes from outside are kept together as one entry
      if (old && unsure && old.file !== v.name) { (old.others = old.others || []).includes(v.name) || old.others.push(v.name); old.more = old.others.length; old.note = 'We could not tell whether this text comes from outside. Also check: ' + old.others.slice(0, 8).join(', ') + '.'; return; }
      if (old) { if (!old.lines.includes(line) && old.lines.length < 30) old.lines.push(line); if (RANK[sev || L.sev] < RANK[old.sev]) old.sev = sev || L.sev; return; }
      found.set(key, { id, sev: sev || L.sev, title: L.title, file: v.name, line, lines: [line], contract: '', fn: '', note: (unsure ? 'We could not tell whether this text comes from outside. ' : '') + (note || ''), key, app: true });
    };
    views.forEach(v => check(v, add));
    const pages = views.filter(v => v.kind === 'html'); // one entry for the whole project
    if (pages.length && pages.some(v => /\S/.test(v.bare) || /<script/i.test(v.html)) && !views.some(v => /content-security-policy/i.test(v.src))) add('app-no-csp', pages[0], 0, pages.length > 1 ? 'No page or host setting in this project sets one.' : '');
    const findings = [...found.values()].sort((a, b) => RANK[a.sev] - RANK[b.sev] || a.file.localeCompare(b.file) || a.line - b.line);
    const lines = views.filter(v => v.kind !== 'data').reduce((n, v) => n + v.src.split('\n').filter(l => l.trim()).length, 0);
    return { findings, facts: facts(views), lines, files: views.map(v => v.name) };
  }
  return { scan, reads };
});
