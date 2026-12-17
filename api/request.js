// POST /api/request
// Sends an audit request to your own Telegram chat.
// Needs two settings in Vercel: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.
const { tooMany, fromThisSite, getJSON, readBody, text } = require('./_shared');

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method' }); }
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return res.status(503).json({ error: 'not_configured' });
  if (!fromThisSite(req)) return res.status(403).json({ error: 'forbidden' });
  if (tooMany(req, 'request', 5, 3600000)) return res.status(429).json({ error: 'rate_limited' });

  const b = readBody(req);
  if (!b) return res.status(400).json({ error: 'bad_request' });
  if (text(b.website, 10)) return res.status(200).json({ sent: true }); // a hidden box only robots fill in
  const contact = text(b.contact, 120), project = text(b.project, 120);
  if (!contact || !project) return res.status(400).json({ error: 'missing' });

  const row = (label, v, max) => { const t = text(v, max); return t ? label + ': ' + t : ''; };
  const message = ['New audit request', '', row('Project', project, 120), row('Reply to', contact, 120), row('Help needed', b.service, 80), row('Chain', b.chain, 60), row('Code', b.link, 300), row('Launch', b.launch, 80), row('Scan', b.scan, 400), row('Notes', b.notes, 2000)].filter((l, i) => l || i === 1).join('\n').slice(0, 4000);
  try {
    const r = await getJSON(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: message, disable_web_page_preview: true }) }, 10000);
    if (r.ok && r.body && r.body.ok) return res.status(200).json({ sent: true });
    console.error('telegram answered', r.status, r.body && r.body.description);
  } catch (e) { console.error('telegram could not be reached'); }
  return res.status(502).json({ error: 'not_sent' });
};
