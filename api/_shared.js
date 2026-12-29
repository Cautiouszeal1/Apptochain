// Helpers used by the server functions. Vercel does not publish files that start with "_".

const crypto = require('crypto');

const CHAINS = {
  56: { name: 'BNB Chain', dex: 'bsc', coin: 'BNB', explorer: 'https://bscscan.com', rpc: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'] },
  1: { name: 'Ethereum', dex: 'ethereum', coin: 'ETH', explorer: 'https://etherscan.io', rpc: ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com'] },
  8453: { name: 'Base', dex: 'base', coin: 'ETH', explorer: 'https://basescan.org', rpc: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'] },
  42161: { name: 'Arbitrum One', dex: 'arbitrum', coin: 'ETH', explorer: 'https://arbiscan.io', rpc: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'] },
  10: { name: 'OP Mainnet', dex: 'optimism', coin: 'ETH', explorer: 'https://optimistic.etherscan.io', rpc: ['https://optimism-rpc.publicnode.com', 'https://mainnet.optimism.io'] },
  137: { name: 'Polygon', dex: 'polygon', coin: 'POL', explorer: 'https://polygonscan.com', rpc: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon-rpc.com'] },
  43114: { name: 'Avalanche C-Chain', dex: 'avalanche', coin: 'AVAX', explorer: 'https://snowtrace.io', rpc: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://api.avax.network/ext/bc/C/rpc'] }
};

const isAddress = a => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

// Simple limit per visitor, kept in memory. It slows abuse down; it is not a hard wall.
const seen = new Map();
function tooMany(req, name, max, windowMs, onlyLook) {
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const key = name + '|' + ip, now = Date.now(), recent = (seen.get(key) || []).filter(t => now - t < windowMs);
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.some(t => now - t < windowMs)) seen.delete(k);
  if (recent.length >= max) { seen.set(key, recent); return true; }
  if (onlyLook) return false;
  recent.push(now); seen.set(key, recent);
  return false;
}

// Only this website's own pages may send forms.
function fromThisSite(req) {
  const origin = req.headers.origin;
  if (!origin) return req.headers['sec-fetch-site'] === 'same-origin';
  try { return new URL(origin).host === (req.headers['x-forwarded-host'] || req.headers.host); } catch (e) { return false; }
}

async function getBytes(url, options, ms, maxBytes) {
  const c = new AbortController(), timer = setTimeout(() => c.abort(), ms || 12000), max = maxBytes || 6e6;
  try {
    const r = await fetch(url, { redirect: 'error', ...(options || {}), signal: c.signal });
    if (Number(r.headers.get('content-length') || 0) > max) throw new Error('answer too large');
    const parts = []; let size = 0;
    if (r.body) for await (const p of r.body) { size += p.length; if (size > max) { c.abort(); throw new Error('answer too large'); } parts.push(Buffer.from(p)); }
    return { ok: r.ok, status: r.status, data: Buffer.concat(parts) };
  } finally { clearTimeout(timer); }
}
async function getJSON(url, options, ms, maxBytes) {
  const r = await getBytes(url, options, ms, maxBytes);
  let body = null; try { body = JSON.parse(r.data.toString('utf8')); } catch (e) { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}

function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
}

const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, max);

/* Team sign-in. The password lives only in Vercel, as TEAM_PASSWORD.
   The cookie holds an end time and a signature made from the password, so changing the password signs everyone out. */
const HOURS = 12, hash = t => crypto.createHash('sha256').update(String(t)).digest(), same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));
const ready = () => String(process.env.TEAM_PASSWORD || '').length >= 10;
const sign = end => crypto.createHmac('sha256', hash('apptochain team|' + process.env.TEAM_PASSWORD)).update('session|' + end).digest('hex');
const session = () => { const end = Date.now() + HOURS * 3600000; return end + '.' + sign(end); };
function isTeam(req) {
  if (!ready()) return false;
  const m = /(?:^|;\s*)apt_team=(\d{13})\.([0-9a-f]{64})(?:;|$)/.exec(String(req.headers.cookie || ''));
  return !!m && Number(m[1]) > Date.now() && Number(m[1]) < Date.now() + HOURS * 3600000 + 60000 && same(m[2], sign(m[1]));
}
const cookie = v => `apt_team=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${v ? HOURS * 3600 : 0}`;

module.exports = { ready, session, isTeam, cookie, same, getBytes, CHAINS, isAddress, tooMany, fromThisSite, getJSON, readBody, text };
