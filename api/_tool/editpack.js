/* Reads the edit copy that the Apptochain report builder puts inside each PDF, and builds the report again from it. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoEditPack = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const latin = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return s; };
  async function inflate(data) {
    const st = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  // Returns the edit copy, or null if this PDF has none (an older report, or one made elsewhere).
  async function read(bytes) {
    const s = latin(bytes), ref = /\/ApptoEdit (\d+) 0 R/.exec(s);
    if (!ref) return null;
    const head = new RegExp('(?:^|[\\r\\n])' + ref[1] + ' 0 obj\\s*<<([^>]*)>>\\s*stream\\r?\\n').exec(s);
    if (!head) return null;
    const len = /\/Length (\d+)/.exec(head[1]); if (!len) return null;
    const at = head.index + head[0].length, raw = bytes.subarray(at, at + Number(len[1]));
    const body = /\/FlateDecode/.test(head[1]) ? await inflate(raw) : raw;
    const pack = JSON.parse(new TextDecoder().decode(body));
    if (!pack || pack.v !== 1 || !pack.data || !Array.isArray(pack.data.files) || !pack.data.result) return null;
    return pack;
  }
  // Builds the PDF again from an edit copy, with the scanner's library and scoring.
  function rebuild(pack, R, E, lists) {
    const library = {}; lists.forEach(l => l.forEach(x => { library[x.id] = x; }));
    return R.build({ ...pack.data, library, score: E.score });
  }
  return { read, rebuild };
});
