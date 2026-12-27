// POST /api/review   The full reading by AI. It needs one setting in Vercel:
//   ANTHROPIC_API_KEY   your own key. Every reading is charged to it.
// Optional: AI_REVIEW (off switches it off), AI_MODEL (default claude-opus-5-5), AI_PER_HOUR (requests for each person, default 60), AI_PER_DAY (default 300)
//
// The page sends one part of a project at a time:
//   { step: 'read',  files, others, known }      finds problems in some of the files
//   { step: 'check', files, findings, scanner }  tries to prove each finding wrong, then writes the summary
// Reading can take minutes. The answer is sent with spaces in front of it, so phones don't give up waiting.
const { tooMany, fromThisSite, readBody, isTeam } = require('./_shared');
const { task, clean } = require('./_tool/reader');

const MODEL = () => process.env.AI_MODEL || 'claude-opus-5-5';
const NAMES = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-haiku-5-5': 'Claude Haiku 5.5', 'claude-fable-5-2': 'Claude Fable 5.2' };
const MAX_CODE = 260000;
const ready = () => !!process.env.ANTHROPIC_API_KEY && process.env.AI_REVIEW !== 'off';
let day = '', used = 0;

// Asks Claude and collects the streamed answer
async function ask(system, content, shape, ms) {
  const c = new AbortController(), timer = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', redirect: 'error', signal: c.signal,
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL(), max_tokens: 20000, stream: true, system, output_config: { effort: 'medium', format: { type: 'json_schema', schema: shape } }, messages: [{ role: 'user', content }] })
    });
    if (!r.ok) {
      const e = await r.json().catch(() => null), kind = (e && e.error && e.error.type) || '', say = String((e && e.error && e.error.message) || '');
      console.error('AI reading', r.status, kind);
      return { error: r.status === 401 || r.status === 403 ? 'bad_key' : /credit balance|billing/i.test(say) ? 'no_credit' : r.status === 429 || r.status === 529 ? 'busy' : 'review_failed' };
    }
    let left = '', out = '', stop = '', usage = { in: 0, out: 0 }; const dec = new TextDecoder();
    for await (const chunk of r.body) {
      left += dec.decode(chunk, { stream: true }); const lines = left.split('\n'); left = lines.pop();
      for (const l of lines) {
        if (!l.startsWith('data:')) continue;
        let e; try { e = JSON.parse(l.slice(5)); } catch (x) { continue; }
        if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') out += e.delta.text;
        else if (e.type === 'message_start' && e.message && e.message.usage) usage.in = e.message.usage.input_tokens || 0;
        else if (e.type === 'message_delta') { stop = (e.delta && e.delta.stop_reason) || stop; usage.out = (e.usage && e.usage.output_tokens) || usage.out; }
        else if (e.type === 'error') return { error: e.error && e.error.type === 'overloaded_error' ? 'busy' : 'review_failed' };
      }
    }
    if (stop === 'refusal') return { error: 'declined' };
    if (stop === 'max_tokens') return { error: 'too_long' };
    let j = null; try { j = JSON.parse(out); } catch (e) { /* cut short */ }
    return j && stop ? { j, usage } : { error: 'review_failed' };
  } catch (e) { return { error: c.signal.aborted ? 'too_slow' : 'review_failed' }; } finally { clearTimeout(timer); }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isTeam(req)) return res.status(404).json({ error: 'not_found' }); // strangers are not told this exists
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method' }); }
  if (!ready()) return res.status(503).json({ error: 'not_configured' });
  if (!fromThisSite(req)) return res.status(403).json({ error: 'forbidden' });
  const b = readBody(req) || {}, files = Array.isArray(b.files) ? b.files : [], size = files.reduce((n, f) => n + (f && typeof f.text === 'string' ? f.text.length : 0), 0);
  if (!['read', 'check'].includes(b.step) || (!size && b.step === 'read')) return res.status(400).json({ error: 'bad_request' });
  if (size > MAX_CODE) return res.status(413).json({ error: 'too_large' });

  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) { day = today; used = 0; }
  if (used >= Number(process.env.AI_PER_DAY || 300) || tooMany(req, 'review', Number(process.env.AI_PER_HOUR || 60), 3600000)) return res.status(429).json({ error: 'rate_limited' });
  used++;

  res.statusCode = 200; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.write(' ');
  const beat = setInterval(() => res.write(' '), 8000), done = o => { clearInterval(beat); res.end(JSON.stringify(o)); };
  try {
    const t = task(b), r = await ask(t.system, t.message, t.shape, 280000); if (r.error) return done({ error: r.error });
    const out = clean(b, r.j); return done(out ? { model: NAMES[MODEL()] || MODEL(), usage: r.usage, ...out } : { error: 'review_failed' });
  } catch (e) { console.error('AI reading could not finish'); done({ error: 'review_failed' }); }
};
module.exports.ready = ready;
