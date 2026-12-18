// /api/lookup?what=source&chain=56&address=0x...
// Finds a contract's published source code. Uses Sourcify, which needs no key.
// If ETHERSCAN_API_KEY is set, Etherscan is tried when Sourcify has nothing.
const { isAddress, getJSON } = require('../_shared');

async function sourcify(chain, address) {
  const r = await getJSON(`https://sourcify.dev/server/v2/contract/${chain}/${address}?fields=sources,compilation,deployment,proxyResolution`);
  if (r.status === 404 || (r.ok && r.body && !r.body.match)) return null;
  if (!r.ok || !r.body) throw new Error('sourcify ' + r.status);
  const files = Object.entries(r.body.sources || {}).map(([name, v]) => ({ name, text: String((v && v.content) || '') })).filter(f => f.text);
  if (!files.length) return null;
  const px = r.body.proxyResolution, impl = px && px.isProxy && Array.isArray(px.implementations) && px.implementations[0] && px.implementations[0].address;
  const c = r.body.compilation || {}, d = r.body.deployment || {}, o = (c.compilerSettings && c.compilerSettings.optimizer) || null;
  const proof = {
    by: 'Sourcify', address, creation: String(r.body.creationMatch || ''), runtime: String(r.body.runtimeMatch || ''), checkedAt: String(r.body.verifiedAt || ''),
    transaction: /^0x[0-9a-f]{64}$/i.test(d.transactionHash) ? d.transactionHash : '', block: /^\d+$/.test(String(d.blockNumber)) ? String(d.blockNumber) : '', deployer: isAddress(d.deployer) ? d.deployer : '',
    optimizer: o ? (o.enabled ? 'On, ' + Number(o.runs || 0) + ' runs' : 'Off') : '', evm: String((c.compilerSettings && c.compilerSettings.evmVersion) || '')
  };
  return { from: 'Sourcify', name: c.name || '', compiler: c.compilerVersion || '', files, proof, implementation: isAddress(impl) ? impl : '' };
}

async function etherscan(chain, address, key) {
  const r = await getJSON(`https://api.etherscan.io/v2/api?chainid=${chain}&module=contract&action=getsourcecode&address=${address}&apikey=${encodeURIComponent(key)}`);
  const x = r.body && Array.isArray(r.body.result) && r.body.result[0];
  if (!x || !x.SourceCode) return null;
  let files = null; const raw = x.SourceCode.trim();
  if (raw[0] === '{') {
    try {
      const j = JSON.parse(raw.startsWith('{{') ? raw.slice(1, -1) : raw), src = j.sources || j;
      files = Object.entries(src).map(([name, v]) => ({ name, text: String((v && v.content) || '') })).filter(f => f.text);
    } catch (e) { files = null; }
  }
  if (!files || !files.length) files = [{ name: (x.ContractName || 'Contract') + '.sol', text: raw }];
  return { from: 'Etherscan', name: x.ContractName || '', compiler: x.CompilerVersion || '', files, implementation: x.Proxy === '1' && isAddress(x.Implementation) ? x.Implementation : '' };
}

async function find(chain, address) {
  let failed = false, hit = null;
  try { hit = await sourcify(chain, address); } catch (e) { failed = true; console.error('source lookup', e.message); }
  if (!hit && process.env.ETHERSCAN_API_KEY) { try { hit = await etherscan(chain, address, process.env.ETHERSCAN_API_KEY); failed = false; } catch (e) { console.error('explorer lookup failed'); } }
  return { hit, failed };
}

module.exports = async (req, res, { chain, address }) => {
  const { hit, failed } = await find(chain, address);
  if (!hit) return res.status(failed ? 502 : 404).json({ error: failed ? 'lookup_failed' : 'not_verified' });
  let out = hit, proxy = '';
  if (hit.implementation && hit.implementation.toLowerCase() !== address.toLowerCase()) {
    const inner = await find(chain, hit.implementation);
    proxy = hit.implementation;
    if (inner.hit) out = inner.hit;
  }
  if (out.files.reduce((n, f) => n + f.text.length, 0) > 3e6) return res.status(413).json({ error: 'too_large' });
  return res.status(200).json({ from: out.from, name: out.name, compiler: out.compiler, proof: out.proof || null, files: out.files.slice(0, 400), proxy, usedImplementation: !!proxy && out !== hit });
};
