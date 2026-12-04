/* Cipher cracker: each number (or symbol) stands for one letter, each word is a list of numbers.
   Uses a frequency-ranked English word list (shared/words.txt) and searches for the most likely full key. */
(function (root) {
  let WORDS = null, RANK = null, BYPAT = null;
  const pat = seq => { const m = new Map(); return Array.from(seq).map(c => { if (!m.has(c)) m.set(c, m.size); return m.get(c); }).join('.'); };
  // apostrophe words: common contractions plus possessives ("dog's"); in codes the apostrophe is number 0
  const CONTR = "i'm i'll i'd i've you're you'll you'd you've he's he'll he'd she's she'll she'd it's it'll it'd we're we'll we'd we've they're they'll they'd they've that's that'll that'd there's there'll here's what's what'll who's who'll who'd where's how's let's isn't aren't wasn't weren't don't doesn't didn't won't wouldn't can't couldn't shouldn't mustn't hasn't haven't hadn't needn't ain't o'clock y'all one's everyone's nobody's somebody's".split(' ');
  function index(list) {
    WORDS = list.filter(w => w && (w.length > 1 || w === 'a' || w === 'i')); RANK = new Map(WORDS.map((w, i) => [w, i]));
    const extra = []; CONTR.forEach((w, i) => { if (!RANK.has(w)) { RANK.set(w, 150 + i * 8); extra.push(w); } });
    WORDS.slice(0, 15000).forEach((w, i) => { if (w.length > 1 && !/s$/.test(w)) { const p = w + "'s"; if (!RANK.has(p)) { RANK.set(p, Math.round(i * 1.6) + 300); extra.push(p); } } });
    BYPAT = new Map();
    for (const w of WORDS.concat(extra).sort((a, b) => RANK.get(a) - RANK.get(b))) { const k = pat(w); if (!BYPAT.has(k)) BYPAT.set(k, []); BYPAT.get(k).push(w); }
  }
  // turn coded text into number-words: each different letter/symbol gets its own number, apostrophes become 0
  // turn coded text into number-words. Letters A–Z keep their own number (A=1); any other symbol, or a {named-symbol}
  // from the photo reader, gets its own number from 30 up. Apostrophes become 0. Spaced-out codes with no word gaps become one run.
  function fromText(t) {
    const map = new Map(), labels = {}, words = [];
    const num = sym => { if (!map.has(sym)) { const n = /^[A-Z]$/.test(sym) ? sym.charCodeAt(0) - 64 : 30 + map.size; map.set(sym, n); labels[n] = sym.length > 2 ? sym.replace(/[{}]/g, '').toLowerCase().slice(0, 12) : sym; } return map.get(sym); };
    const text = String(t || '').toUpperCase().replace(/[’‘`´]/g, "'");
    const toks = text.split(/[\s\/|]+/).filter(Boolean);
    toks.forEach(tok => {
      const w = [], parts = tok.replace(/^'+|'+$/g, '').match(/\{[^}]*\}|./gu) || [];
      parts.forEach(ch => { if (ch === "'") w.push(0); else if (!/^[.,!?;:"()\-–—]$/.test(ch)) w.push(num(ch)); });
      if (w.some(n => n)) words.push(w);
    });
    let out = words;
    if (words.length >= 5 && words.every(w => w.length === 1)) { out = [words.flat()]; out.nogap = true; }
    else if (words.length === 1 && words[0].length >= 9) out.nogap = true;
    out.labels = labels; return out;
  }
  async function load(url) { if (WORDS) return; const t = await (await fetch(url)).text(); index(t.split(/\r?\n/).map(w => w.trim().toLowerCase())); }
  const cost = w => Math.log(RANK.get(w) + 60);
  // words that fit this coded word, given a key (num -> letter) and the letters already taken by other numbers
  function fits(code, key, used, limit = 1e9) {
    const out = [], list = BYPAT.get(pat(code)) || [];
    outer: for (const w of list) {
      for (let i = 0; i < code.length; i++) { const k = key[code[i]], L = w[i]; if (k ? k !== L : used.has(L)) continue outer; }
      out.push(w); if (out.length >= limit) break;
    }
    return out;
  }
  function solve(words, known = {}, { maxNodes = 200000, keep = 40, banned = [], window = 7 } = {}) {
    const codes = [], seen = new Set();
    words.forEach(c => { const k = c.join(','); if (c.length && !seen.has(k)) { seen.add(k); codes.push(c); } });
    let tops = [], nodes = 0; const bound = () => tops.length < keep ? Infinity : tops[tops.length - 1].cost;
    const key0 = { 0: "'" }; Object.entries(known).forEach(([n, L]) => { if (L) key0[n] = String(L).toLowerCase(); });
    function go(key, used, left, c, order) {
      if (++nodes > maxNodes) return;
      if (!left.length) { if (c < bound()) { tops.push({ cost: c, key: { ...key }, order: order.slice() }); tops.sort((a, b) => a.cost - b.cost); tops = tops.slice(0, keep); } return; }
      let pick = -1, pc = null;
      for (let i = 0; i < left.length; i++) { const f = fits(left[i], key, used, 400); if (!f.length) return; if (!pc || f.length < pc.length) { pick = i; pc = f; } }
      const code = left[pick], rest = left.filter((_, i) => i !== pick);
      for (const w of pc) {
        const nc = c + cost(w); if (nc >= bound()) break; // list is in frequency order, so later words only cost more
        const added = []; for (let i = 0; i < code.length; i++) if (!key[code[i]]) { key[code[i]] = w[i]; used.add(w[i]); added.push(code[i]); }
        order.push(codes.indexOf(code)); go(key, used, rest, nc, order); order.pop();
        added.forEach(n => { used.delete(key[n]); delete key[n]; });
      }
    }
    go({ ...key0 }, new Set([...Object.values(key0), ...banned.map(b => String(b).toLowerCase())]), codes, 0, []);
    if (!tops.length) return null; const best = tops[0];
    const close = tops.filter(t => t.cost <= best.cost + window);
    const nums = [...new Set(words.flat())].filter(n => n !== 0);
    const sure = {}; nums.forEach(n => { sure[n] = close.every(t => t.key[n] === best.key[n]); });
    const options = close.map(t => ({ plain: words.map(c => c.map(n => t.key[n] || '?').join('')), key: t.key, w: Math.exp(best.cost - t.cost) }));
    // best letter to guess next: the one that splits the likely answers most evenly (likelier answers count more)
    const tot = options.reduce((a, o) => a + o.w, 0), letters = {};
    options.forEach(o => new Set(Object.values(o.key).filter(L => /[a-z]/.test(L))).forEach(L => { letters[L] = (letters[L] || 0) + o.w; }));
    const guesses = Object.entries(letters).map(([L, w]) => ({ L, p: w / tot })).filter(g => g.p < 0.999).sort((a, b) => b.p * (1 - b.p) - a.p * (1 - a.p) || b.p - a.p);
    const plain = words.map(c => c.map(n => best.key[n] || '?').join(''));
    // other words that would also fit each word if its "own" numbers changed
    const alts = words.map(c => {
      const others = new Set(words.filter(x => x !== c).flat()), key = {}, used = new Set();
      Object.entries(best.key).forEach(([n, L]) => { if (others.has(+n) || others.has(n) || known[n]) { key[n] = L; used.add(L); } });
      const me = c.map(n => best.key[n]).join('');
      return fits(c, key, used, 40).filter(w => w !== me && RANK.get(w) < 20000).slice(0, 5);
    });
    return { cost: best.cost, key: best.key, plain, options, sure, guesses, order: best.order.map(i => words.findIndex(c => c.join(',') === codes[i].join(','))), alts, nodes, complete: nodes <= maxNodes };
  }
  // if nothing fits (usually one misread word), crack everything else and flag that word
  function solveLoose(words, known = {}, opts = {}) {
    const r = solve(words, known, opts); if (r || words.length < 3) return r;
    let best = null;
    const t0 = Date.now();
    words.forEach((w, i) => { if (Date.now() - t0 > 2500) return; const rest = words.filter((_, j) => j !== i), t = solve(rest, known, Object.assign({}, opts, { maxNodes: 6000 }));
      if (t && (!best || t.cost < best.cost)) best = Object.assign(t, { skip: i }); });
    if (!best) return null;
    if (best.cost / Math.max(1, words.length - 1) > 7.1) return null; // only junk words fit – it's a bad reading, not a real answer
    // a genuine misread leaves the flagged word one letter away from a real word (e.g. "?RI?" -> GRIP)
    const odd = words[best.skip].map(n => best.key[n] || '?').join(''), unknown = (odd.match(/\?/g) || []).length;
    if (unknown > 2 || !WORDS.slice(0, 20000).some(w => w.length === odd.length && [...w].filter((ch, k) => odd[k] !== '?' && odd[k] !== ch).length <= 1)) return null;
    const i = best.skip, ins = a => { const b = a.slice(); b.splice(i, 0, null); return b; };
    best.plain = words.map(c => c.map(n => best.key[n] || '?').join('')); best.alts = ins(best.alts); best.order = best.order.map(k => k >= i ? k + 1 : k).concat(i);
    best.options = best.options.map(o => Object.assign(o, { plain: words.map(c => c.map(n => o.key[n] || '?').join('')) }));
    words[i].forEach(n => { if (!(n in best.key)) best.sure[n] = false; });
    return best;
  }
  const api = { load, index, solve, solveLoose, fromText, fits, pat, rank: w => RANK && RANK.get(w), ready: () => !!WORDS };
  if (typeof module !== 'undefined') module.exports = api; else root.Cipher = api;
})(this);
