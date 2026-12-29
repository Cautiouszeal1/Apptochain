// Scan history in Upstash Redis, through its REST API. Vercel's Upstash integration sets KV_REST_API_URL and KV_REST_API_TOKEN;
// a database made on upstash.com gives UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN. Either pair works.
// When neither is set, every call throws NotConfigured, so the caller can say so instead of pretending something was saved.
const crypto = require('crypto');
const { getJSON } = require('./_shared');

class NotConfigured extends Error { constructor() { super('not_configured'); } }
const env = () => {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '', token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return /^https:\/\/[\w.-]+(:\d+)?\/?$/.test(url) && token.length >= 20 ? { url: url.replace(/\/$/, ''), token } : null;
};
const configured = () => !!env();

// Runs several commands in one round trip. Each answer is { result } or { error }.
async function pipeline(commands) {
  const e = env(); if (!e) throw new NotConfigured();
  let last;
  for (let i = 0; i < 2; i++) { // one retry: Upstash can drop a connection now and then
    try {
      const r = await getJSON(e.url + '/pipeline', { method: 'POST', headers: { authorization: 'Bearer ' + e.token, 'content-type': 'application/json' }, body: JSON.stringify(commands) }, 8000, 2e6);
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('store_refused'), { final: true });
      if (!r.ok || !Array.isArray(r.body)) throw new Error('store ' + r.status);
      const bad = r.body.find(x => x && x.error); if (bad) throw Object.assign(new Error('store: ' + String(bad.error).slice(0, 80)), { final: true });
      return r.body.map(x => x.result);
    } catch (err) { last = err; if (err.final) break; }
  }
  throw last;
}

const KEEP = 1000; // newest scans kept; older ones are removed
const newId = now => 'SCN-' + new Date(now).toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();

async function saveScan(rec) {
  const now = Date.now(), id = rec.id && /^SCN-\d{8}-[0-9A-F]{8}$/.test(rec.id) ? rec.id : newId(now), full = { ...rec, id, savedAt: now }, sum = summary(full);
  const [, , , old] = await pipeline([['SET', 'scan:' + id, JSON.stringify(full)], ['HSET', 'scans:sum', id, JSON.stringify(sum)], ['ZADD', 'scans', String(rec.createdAt || now), id], ['ZRANGE', 'scans', '0', String(-KEEP - 1)]]);
  if (Array.isArray(old) && old.length) await pipeline([['ZREM', 'scans', ...old], ['HDEL', 'scans:sum', ...old], ['DEL', ...old.map(x => 'scan:' + x)]]);
  return { id, savedAt: now };
}
function summary(x) {
  return { id: x.id, kind: x.kind, name: x.name, target: x.target, network: x.network || '', createdAt: x.createdAt, savedAt: x.savedAt, score: x.score, counts: x.counts, report: x.report || null, stages: (x.stages || []).reduce((n, s) => { n[s.state] = (n[s.state] || 0) + 1; return n; }, {}) };
}
async function listScans(limit) {
  const ids = (await pipeline([['ZREVRANGE', 'scans', '0', String(Math.max(0, Math.min(200, limit || 100) - 1))]]))[0] || [];
  if (!ids.length) return [];
  const rows = (await pipeline([['HMGET', 'scans:sum', ...ids]]))[0] || [];
  return rows.map(r => { try { return JSON.parse(r); } catch (e) { return null; } }).filter(Boolean);
}
async function getScan(id) { const r = (await pipeline([['GET', 'scan:' + id]]))[0]; try { return r ? JSON.parse(r) : null; } catch (e) { return null; } }
async function removeScan(id) { const [n] = await pipeline([['DEL', 'scan:' + id], ['HDEL', 'scans:sum', id], ['ZREM', 'scans', id]]); return n > 0; }

module.exports = { configured, pipeline, saveScan, listScans, getScan, removeScan, NotConfigured };
