// Read-only access to a blockchain. It asks public nodes in turn and never sends a transaction.
const { getJSON } = require('./_shared');

// Answers that mean "the contract refused", as opposed to "the node had a problem"
const REFUSED = /revert|invalid opcode|out of gas|stack (under|over)flow|invalid jump|bad instruction|bad jump|always failing/i;

function reason(data) {
  try {
    if (typeof data === 'string' && data.startsWith('0x08c379a0')) { const n = Number(BigInt('0x' + data.slice(74, 138))); return Buffer.from(data.slice(138, 138 + Math.min(n, 120) * 2), 'hex').toString('utf8').replace(/[^\x20-\x7e]/g, '').trim(); }
  } catch (e) { /* no readable reason */ }
  return '';
}

function node(chain) {
  let best = 0;
  // Gives { result } or { refused, why }. Throws when no node could answer.
  async function ask(method, params) {
    let last = new Error('no node');
    for (let i = 0; i < chain.rpc.length; i++) {
      const at = (best + i) % chain.rpc.length;
      try {
        const r = await getJSON(chain.rpc[at], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, 8000);
        const b = r.body;
        if (b && b.error) {
          if (method === 'eth_call' && (b.error.code === 3 || REFUSED.test(String(b.error.message)))) { best = at; const d = b.error.data; return { refused: true, why: reason(typeof d === 'string' ? d : d && d.data) }; }
          last = new Error(String(b.error.message || 'node error').slice(0, 120)); continue;
        }
        if (r.ok && b && b.result !== undefined && b.result !== null) { best = at; return { result: b.result }; }
        last = new Error('node ' + r.status);
      } catch (e) { last = e; }
    }
    throw last;
  }
  return ask;
}

module.exports = { node };
