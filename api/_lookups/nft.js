// /api/lookup?what=nft&chain=56&address=0x...
// Reads public facts about an NFT collection straight from the blockchain (read-only calls at one block),
// plus GoPlus's NFT risk flags where it has them. A value that could not be read is null, with the reason in "missing".
const { CHAINS, getJSON, text } = require('../_shared');
const { node } = require('../_chain');

const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const IFACE = { erc721: '80ac58cd', erc1155: 'd9b67a26', metadata: '5b5e139f', enumerable: '780e9d63', royalty: '2a55205a' };
const pad = x => x.toString(16).padStart(64, '0');
const word = (hex, i) => hex.slice(2 + i * 64, 2 + (i + 1) * 64);
const num = hex => (hex && hex.length >= 66 ? BigInt('0x' + word(hex, 0)) : null);
const addr = hex => (hex && hex.length >= 66 && /^0{24}/.test(word(hex, 0)) ? '0x' + word(hex, 0).slice(24) : '');
function str(hex, max) {
  if (!hex || hex.length < 130) return '';
  try { const off = Number(BigInt('0x' + word(hex, 0))) * 2, n = Number(BigInt('0x' + hex.slice(2 + off, 2 + off + 64))); if (!(n > 0 && n <= 4096)) return ''; return Buffer.from(hex.slice(2 + off + 64, 2 + off + 64 + n * 2), 'hex').toString('utf8').replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, max || 300); }
  catch (e) { return ''; }
}
// Where the metadata lives decides who can change it and whether it can disappear.
function storage(uri) {
  if (!uri) return { kind: 'unknown', label: 'Not readable' };
  if (/^data:/i.test(uri)) return { kind: 'onchain', label: 'Stored in the contract itself (data: address)' };
  if (/^ipfs:\/\//i.test(uri) || /\/ipfs\/(Qm|bafy)/i.test(uri)) return { kind: 'ipfs', label: 'IPFS (content-addressed: the files can’t change, but the contract may point elsewhere)' };
  if (/^ar:\/\//i.test(uri) || /arweave\.net/i.test(uri)) return { kind: 'arweave', label: 'Arweave (permanent storage)' };
  if (/^https?:\/\//i.test(uri)) return { kind: 'web', label: 'An ordinary web server (its owner can change or remove the files)' };
  return { kind: 'other', label: 'Another kind of address' };
}

module.exports = async (req, res, { chain, address }) => {
  const C = CHAINS[chain], ask = node(C), missing = [];
  const blockR = await ask('eth_getBlockByNumber', ['latest', false]); const block = blockR.result ? { number: Number(BigInt(blockR.result.number)), hash: blockR.result.hash, time: Number(BigInt(blockR.result.timestamp)) * 1000 } : null;
  const tag = block ? '0x' + block.number.toString(16) : 'latest';
  const code = (await ask('eth_getCode', [address, tag])).result || '0x';
  if (code.length <= 2) return res.status(404).json({ error: 'not_a_contract' });
  const call = async (data, what) => { try { const r = await ask('eth_call', [{ to: address, data }, tag]); if (r.refused) { missing.push(what + ': the contract refused'); return null; } return r.result; } catch (e) { missing.push(what + ': no node answered'); return null; } };
  const supports = async id => { const r = await call('0x01ffc9a7' + id.padEnd(64, '0'), 'supportsInterface'); return r ? num(r) === 1n : null; };
  const ifs = {}; for (const [k, id] of Object.entries(IFACE)) ifs[k] = await supports(id);
  const standard = ifs.erc721 ? 'ERC-721' : ifs.erc1155 ? 'ERC-1155' : '';
  const [nameH, symH, supH, ownH, curiH, implH] = await Promise.all([call('0x06fdde03', 'name'), call('0x95d89b41', 'symbol'), call('0x18160ddd', 'totalSupply'), call('0x8da5cb5b', 'owner'), call('0xe8a3d485', 'contractURI'), ask('eth_getStorageAt', [address, IMPLEMENTATION_SLOT, tag]).then(r => r.result).catch(() => null)]);
  // A sample metadata address: tokenURI for ERC-721, uri for ERC-1155, trying token 1 and then 0.
  let sampleId = null, tokenURI = '';
  for (const id of [1n, 0n]) { const h = await call((standard === 'ERC-1155' ? '0x0e89341c' : '0xc87b56dd') + pad(id), standard === 'ERC-1155' ? 'uri' : 'tokenURI'); const u = str(h, 600); if (u) { sampleId = Number(id); tokenURI = u; break; } }
  let royalty = null;
  if (ifs.royalty !== false) { const h = await call('0x2a55205a' + pad(sampleId === null ? 1n : BigInt(sampleId)) + pad(10000n), 'royaltyInfo'); if (h && h.length >= 130) royalty = { receiver: addr(h), bps: Number(BigInt('0x' + word(h, 1))) }; }
  const impl = implH && /^0x0*[0-9a-f]{40}$/i.test(implH) && BigInt(implH) !== 0n ? '0x' + implH.slice(-40) : '';
  // GoPlus NFT flags. If GoPlus has nothing for this address, the report says so.
  let goplus = null;
  try {
    const g = await getJSON(`https://api.gopluslabs.io/api/v1/nft_security/${chain}?contract_addresses=${address}`, null, 10000), t = g.ok && g.body && g.body.result;
    const r = t && (t[address.toLowerCase()] || t[address] || (t.nft_address ? t : null));
    const flag = x => (x && typeof x === 'object' && 'value' in x ? (x.value === 1 ? true : x.value === 0 ? false : null) : x === 1 || x === '1' ? true : x === 0 || x === '0' ? false : null);
    const n = x => (/^\d{1,12}$/.test(String(x)) ? Number(x) : null);
    if (r) goplus = { by: 'GoPlus', at: Date.now(), owners: n(r.nft_owner_number), items: n(r.nft_items), openSource: flag(r.nft_open_source), privilegedMint: flag(r.privileged_minting), privilegedBurn: flag(r.privileged_burn), transferWithoutApproval: flag(r.transfer_without_approval), selfDestruct: flag(r.self_destruct), restrictedApproval: flag(r.restricted_approval), oversupply: flag(r.oversupply_minting), website: text(r.website_url, 120) };
    else missing.push('GoPlus NFT flags: GoPlus has no record of this address');
  } catch (e) { missing.push('GoPlus NFT flags: GoPlus did not answer'); }
  const supply = num(supH);
  return res.status(200).json({
    chain: C.name, chainId: Number(chain), explorer: C.explorer, address, block, at: Date.now(), standard, interfaces: ifs,
    name: str(nameH, 80) || null, symbol: str(symH, 30) || null, totalMinted: supply === null ? null : supply.toString(), owner: addr(ownH) || null, contractURI: str(curiH, 300) || null,
    sampleId, tokenURI: tokenURI || null, storage: storage(tokenURI), contractStorage: curiH ? storage(str(curiH, 300)) : null, royalty, proxy: impl ? { implementation: impl } : null,
    codeSize: (code.length - 2) / 2, goplus, missing
  });
};
module.exports.storage = storage;
module.exports.str = str;
