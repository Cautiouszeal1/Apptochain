/* Apptochain problem library for websites and server code. One entry per check in appscan.js.
   "bad" must trigger its own check and "good" must not: tests/engine.test.js proves both.
   file is the kind of file the example stands for. cwe is the matching public CWE number. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoAppLibrary = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const C = { keys: 'Keys and secrets', input: 'Unsafe input', who: 'Who can call the server', busy: 'Overload and timing', wallet: 'Wallet pages', setup: 'Set-up and outside code' };
  const L = [];
  const add = (id, sev, cat, file, title, why, fix, bad, good, cwe) => L.push({ id, sev, cat: C[cat], file, title, why, fix, bad: bad.trim(), good: good.trim(), cwe: cwe || 0, app: true });
  const FAKE = '0x' + 'ab12'.repeat(16);

  /* Keys and secrets */
  add('app-secret', 'critical', 'keys', 'api/send.js', 'A secret key is written in the code',
    'Anyone who can see the code can use the key. Copies also stay in the project’s history after it is deleted.',
    'Replace the key now, since it must be treated as stolen. Keep the new one in the host’s environment settings.',
    `const privateKey = "${FAKE}";
const signer = new Wallet(privateKey);`, `const privateKey = process.env.SIGNER_KEY;
const signer = new Wallet(privateKey);`, 798);
  add('app-env-file', 'high', 'keys', '.env', 'A settings file with secrets is in the project',
    'Files named .env hold real keys. Once shared or pushed to a public project, every value in them is exposed.',
    'Remove the file, replace every key in it, and add .env to .gitignore.',
    'DATABASE_PASSWORD=harbour-lamp-4471\nBOT_TOKEN=9931-example-value', 'DATABASE_PASSWORD=\nBOT_TOKEN=', 538);
  add('app-public-secret', 'high', 'keys', 'src/config.js', 'A secret is sent to every visitor’s browser',
    'Settings whose names start with NEXT_PUBLIC_, VITE_ or REACT_APP_ are built into the page, where anyone can read them.',
    'Rename the setting without the public prefix and read it only on the server.',
    'const key = process.env.NEXT_PUBLIC_ADMIN_SECRET;', 'const site = process.env.NEXT_PUBLIC_SITE_URL;', 200);
  add('app-log-secret', 'medium', 'keys', 'api/pay.js', 'A secret is written to the logs',
    'Logs are kept for a long time and read by more people and services than the code is.',
    'Never log keys, passwords or whole settings objects.',
    'console.log("using key", process.env.PAYMENT_SECRET);', 'console.log("payment key is set:", Boolean(process.env.PAYMENT_SECRET));', 532);
  add('app-secret-in-url', 'low', 'keys', 'api/export.js', 'An admin key travels in the web address',
    'Web addresses are saved in browser history, shared links and server logs, so the key leaks into all of them.',
    'Send the key in an Authorization header, or use a proper sign-in.',
    `export default function handler(req, res) {
  if (req.query.key !== process.env.ADMIN_KEY) return res.status(403).end();
  res.json({ ok: true });
}`, `export default function handler(req, res) {
  if (req.headers.authorization !== "Bearer " + process.env.ADMIN_KEY) return res.status(403).end();
  res.json({ ok: true });
}`, 598);
  add('app-browser-secret', 'high', 'keys', 'src/login.js', 'A wallet secret is saved in the browser',
    'Any script on the page, including one from an advert or a hacked library, can read what is saved there.',
    'Never handle private keys or recovery phrases. Let the visitor’s wallet sign instead.',
    'localStorage.setItem("mnemonic", phrase);', 'localStorage.setItem("theme", theme);', 922);

  /* Unsafe input */
  add('app-eval', 'high', 'input', 'src/rules.js', 'Text is run as code',
    'If a visitor can influence the text, they can run their own code in the page or on the server.',
    'Read the value with JSON.parse or a small list of allowed actions.',
    'const result = eval(userFormula);', 'const result = JSON.parse(userFormula);', 95);
  add('app-html', 'medium', 'input', 'src/list.js', 'Outside text is placed in the page as HTML',
    'A name or message containing HTML can run a script in other visitors’ browsers and act as them.',
    'Use textContent, or escape the text first.',
    'box.innerHTML = `<b>${user.name}</b>`;', 'box.textContent = user.name;', 79);
  add('app-command', 'critical', 'input', 'api/convert.js', 'Input becomes part of a system command',
    'Someone can add their own command to the end and take over the server.',
    'Use execFile with a fixed program and pass the input as a separate item.',
    'const { exec } = require("child_process");\nexec("convert " + req.body.name);', 'const { execFile } = require("child_process");\nexecFile("convert", [safeName]);', 78);
  add('app-sql', 'high', 'input', 'api/find.js', 'Input becomes part of a database query',
    'Someone can change the query to read or delete other people’s records.',
    'Use placeholders and pass the values separately.',
    'const rows = await db.query(`SELECT * FROM users WHERE email = \'${req.body.email}\'`);', 'const rows = await db.query("SELECT * FROM users WHERE email = $1", [req.body.email]);', 89);
  add('app-path', 'medium', 'input', 'api/file.js', 'A visitor can choose which file is read',
    'A path such as ../../ can reach files that were never meant to be shared.',
    'Choose from a fixed list of names, and refuse anything else.',
    'const text = fs.readFileSync("./docs/" + req.query.name);', 'const text = fs.readFileSync(DOCS[name]);', 22);
  add('app-fetch', 'high', 'input', 'api/proxy.js', 'A visitor can choose where the server connects',
    'They can point the server at private systems that only it can reach.',
    'Allow a fixed list of addresses.',
    'const r = await fetch(req.query.url);', 'const r = await fetch(FEEDS[name]);', 918);
  add('app-redirect', 'medium', 'input', 'api/go.js', 'A visitor can choose where others are sent',
    'A link on your own domain can send people to a fake page that looks like yours.',
    'Redirect only to paths on your own site.',
    'res.redirect(req.query.next);', 'res.redirect("/dashboard");', 601);

  /* Who can call the server */
  add('app-webhook', 'medium', 'who', 'api/bot.js', 'The bot accepts messages from anyone',
    'Telegram can prove an update is real with a secret header. Without that check, a stranger can send fake updates and make your bot reply.',
    'Set a secret_token when you register the webhook, and check the X-Telegram-Bot-Api-Secret-Token header first.',
    `export default async function handler(req, res) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = req.body.message.chat.id;
  await fetch("https://api.telegram.org/bot" + token + "/sendMessage", { method: "POST", body: JSON.stringify({ chat_id: chatId, text: "Hi" }) });
  res.end();
}`, `export default async function handler(req, res) {
  if (req.headers["x-telegram-bot-api-secret-token"] !== process.env.HOOK_SECRET) return res.status(401).end();
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = req.body.message.chat.id;
  await fetch("https://api.telegram.org/bot" + token + "/sendMessage", { method: "POST", body: JSON.stringify({ chat_id: chatId, text: "Hi" }) });
  res.end();
}`, 306);
  add('app-identity', 'medium', 'who', 'api/join.js', 'A wallet is registered without proof of ownership',
    'The server believes whatever address it is sent. A stranger can register, or block, somebody else’s wallet or name.',
    'Ask the wallet to sign a message with a one-time number, and check the signature before saving.',
    `export default async function handler(req, res) {
  const address = req.body.address;
  await redis.hset("entries", address, "1");
  res.json({ ok: true });
}`, `export default async function handler(req, res) {
  const address = verifyMessage(req.body.message, req.body.signature);
  await redis.hset("entries", address, "1");
  res.json({ ok: true });
}`, 287);
  add('app-jwt', 'high', 'who', 'api/me.js', 'A sign-in token is read without checking it',
    'Anyone can write their own token. Decoding shows what it says, not whether it is real.',
    'Use verify with your secret and a fixed algorithm.',
    'const user = jwt.decode(token);', 'const user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });', 347);
  add('app-cors', 'medium', 'who', 'api/account.js', 'Any website can use this server with a visitor’s sign-in',
    'With every origin allowed and credentials on, another site can act as your signed-in visitor.',
    'Name the websites you trust.',
    'res.setHeader("Access-Control-Allow-Origin", req.headers.origin);\nres.setHeader("Access-Control-Allow-Credentials", "true");', 'res.setHeader("Access-Control-Allow-Origin", "https://app.example.com");\nres.setHeader("Access-Control-Allow-Credentials", "true");', 942);
  add('app-error', 'low', 'who', 'api/save.js', 'Error details are sent to visitors',
    'Internal messages can reveal file names, database details and how the server is built.',
    'Log the details privately and send a short general message.',
    'try { save(); } catch (e) { res.status(500).json({ error: e.stack }); }', 'try { save(); } catch (e) { console.error(e); res.status(500).json({ error: "Something went wrong" }); }', 209);

  /* Overload and timing */
  add('app-no-limit', 'low', 'busy', 'api/lookup.js', 'Nobody is stopped from calling this too often',
    'Each call costs you money or uses up a paid service’s allowance. A simple script could use it all.',
    'Limit calls per visitor and in total, and remember recent answers.',
    `export default async function handler(req, res) {
  const r = await fetch("https://data.example.com/v1?key=" + process.env.DATA_KEY + "&q=" + encodeURIComponent(req.query.q));
  res.json(await r.json());
}`, `export default async function handler(req, res) {
  if (await rateLimited(req)) return res.status(429).end();
  const r = await fetch("https://data.example.com/v1?key=" + process.env.DATA_KEY + "&q=" + encodeURIComponent(req.query.q));
  res.json(await r.json());
}`, 770);
  add('app-race', 'medium', 'busy', 'api/claim.js', 'Two requests at once can both succeed',
    'The server checks first and saves afterwards. Requests that arrive together can all pass the check before any is saved.',
    'Do the check and the save in one step, such as a Lua script, a transaction or a unique rule in the database.',
    `export default async function handler(req, res) {
  const taken = await redis.get("claim:" + user.id);
  if (taken) return res.status(409).end();
  await redis.set("claim:" + user.id, "1");
  res.json({ ok: true });
}`, `export default async function handler(req, res) {
  const first = await redis.set("claim:" + user.id, "1", { nx: true });
  if (!first) return res.status(409).end();
  res.json({ ok: true });
}`, 367);

  /* Wallet pages */
  add('app-seed-prompt', 'critical', 'wallet', 'connect.html', 'The page asks for a recovery phrase or private key',
    'No honest website needs either one. Whoever receives it controls the whole wallet.',
    'Remove the box. Connect through the visitor’s wallet, which signs without revealing its key.',
    '<label>Wallet</label><input name="seed phrase" placeholder="Enter your 12-word recovery phrase">', '<p>Never share your recovery phrase.</p><button>Connect wallet</button>', 522);
  add('app-unlimited', 'medium', 'wallet', 'src/approve.js', 'The page asks for unlimited spending',
    'If the approved contract is ever broken, everything the visitor holds of that token can be taken.',
    'Ask only for the amount this action needs.',
    'await token.approve(router, ethers.MaxUint256);', 'await token.approve(router, amount);');
  add('app-chain', 'low', 'wallet', 'src/buy.js', 'A payment is sent without checking the network',
    'The visitor’s wallet may be on another network, where the address could belong to someone else or to nobody.',
    'Read the chain ID just before sending, and stop if it is wrong.',
    'await signer.sendTransaction({ to: shop, value });', 'const { chainId } = await provider.getNetwork();\nif (chainId !== 56n) throw new Error("Wrong network");\nawait signer.sendTransaction({ to: shop, value });');
  add('app-script', 'low', 'wallet', 'app.html', 'Outside scripts run with no integrity check',
    'If the other company’s file is changed, your page runs the new version. On a page that uses a wallet, it could alter a payment.',
    'Host a fixed copy yourself, or add an integrity value. Keep adverts and tag managers off pages that use a wallet.',
    '<script src="https://cdn.example.com/lib@1.2.3/lib.min.js"></script>', '<script src="/js/lib.min.js"></script>', 829);

  /* Set-up and outside code */
  add('app-tls', 'high', 'setup', 'api/bank.js', 'Secure connection checks are switched off',
    'The server will talk to an impostor without noticing, and anything it sends can be read.',
    'Remove the setting and fix the certificate instead.',
    'const agent = new https.Agent({ rejectUnauthorized: false });', 'const agent = new https.Agent({ keepAlive: true });', 295);
  add('app-http', 'low', 'setup', 'src/price.js', 'Data travels without encryption',
    'Anyone on the same network can read or change it on the way.',
    'Use https addresses.',
    'const r = await fetch("http://prices.example.com/now");', 'const r = await fetch("https://prices.example.com/now");', 319);
  add('app-random', 'medium', 'setup', 'api/reset.js', 'A secret code is made with a guessable random number',
    'Math.random is fast, not secret. Codes made with it can be predicted.',
    'Use crypto.randomBytes or crypto.getRandomValues.',
    'const resetToken = Math.random().toString(36).slice(2);', 'const resetToken = crypto.randomBytes(32).toString("hex");', 338);
  add('app-floating', 'low', 'setup', 'package.json', 'A package can change by itself',
    'Versions marked latest or * fetch whatever is newest, even if it has been tampered with.',
    'Name exact versions and keep the lock file in the project.',
    '{ "dependencies": { "ethers": "latest" } }', '{ "dependencies": { "ethers": "6.13.4" } }');
  add('app-known-bug', 'medium', 'setup', 'package-lock.json', 'A package has a publicly known problem',
    'The exact version in use is listed in a public database of security problems. The problem may or may not be reachable from this project.',
    'Read the advisory, then update to a version that fixes it.', '(Found by checking exact versions against OSV.dev)', '(No listed problem for this version)', 1395);
  add('app-no-csp', 'info', 'setup', 'index.html', 'No content rules limit what the pages can load',
    'A content security policy tells the browser which scripts and servers to trust. Without one, an injected script has free rein.',
    'Add a Content-Security-Policy header in the host’s settings, and test it.',
    '<!DOCTYPE html><html><head><title>App</title></head><body><script>start();</script></body></html>', '<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><title>App</title></head><body><script src="/a.js"></script></body></html>', 693);
  return L;
});
