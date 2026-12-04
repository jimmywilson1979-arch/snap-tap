/* Cipher cracker: each number (or symbol) stands for one letter, each word is a list of numbers.
   Uses a frequency-ranked English word list (shared/words.txt) and searches for the most likely full key. */
(function (root) {
  let WORDS = null, RANK = null, BYPAT = null;
  const pat = seq => { const m = new Map(); return Array.from(seq).map(c => { if (!m.has(c)) m.set(c, m.size); return m.get(c); }).join('.'); };
  function index(list) {
    WORDS = list.filter(Boolean); RANK = new Map(WORDS.map((w, i) => [w, i])); BYPAT = new Map();
    for (const w of WORDS) { const k = pat(w); if (!BYPAT.has(k)) BYPAT.set(k, []); BYPAT.get(k).push(w); }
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
    const key0 = {}; Object.entries(known).forEach(([n, L]) => { if (L) key0[n] = String(L).toLowerCase(); });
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
    const nums = [...new Set(words.flat())];
    const sure = {}; nums.forEach(n => { sure[n] = close.every(t => t.key[n] === best.key[n]); });
    const options = close.map(t => ({ plain: words.map(c => c.map(n => t.key[n] || '?').join('')), key: t.key, w: Math.exp(best.cost - t.cost) }));
    // best letter to guess next: the one that splits the likely answers most evenly (likelier answers count more)
    const tot = options.reduce((a, o) => a + o.w, 0), letters = {};
    options.forEach(o => new Set(Object.values(o.key)).forEach(L => { letters[L] = (letters[L] || 0) + o.w; }));
    const guesses = Object.entries(letters).map(([L, w]) => ({ L, p: w / tot })).filter(g => g.p < 0.999).sort((a, b) => b.p * (1 - b.p) - a.p * (1 - a.p) || b.p - a.p);
    const plain = words.map(c => c.map(n => best.key[n] || '?').join(''));
    // other words that would also fit each word if its "own" numbers changed
    const alts = words.map(c => {
      const others = new Set(words.filter(x => x !== c).flat()), key = {}, used = new Set();
      Object.entries(best.key).forEach(([n, L]) => { if (others.has(+n) || others.has(n) || known[n]) { key[n] = L; used.add(L); } });
      const me = c.map(n => best.key[n]).join('');
      return fits(c, key, used, 40).filter(w => w !== me && RANK.get(w) < 20000).slice(0, 5);
    });
    return { key: best.key, plain, options, sure, guesses, order: best.order.map(i => words.findIndex(c => c.join(',') === codes[i].join(','))), alts, nodes, complete: nodes <= maxNodes };
  }
  const api = { load, index, solve, fits, pat, rank: w => RANK && RANK.get(w), ready: () => !!WORDS };
  if (typeof module !== 'undefined') module.exports = api; else root.Cipher = api;
})(this);
