/* Snap & Tap shared helpers: Gemini key + calls, photo helpers, small UI bits.
   Used by Part Match, Cull Helper and Story Prints. */
(function(){
const ST = window.ST = {};
const LS_KEY = 'snaptap_set';
let set = {}; try { set = JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) {}
ST.set = set;
ST.saveSet = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(set)); } catch (e) {} };
ST.$ = s => document.querySelector(s);
ST.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
ST.today = () => new Date().toISOString().slice(0, 10);
ST.toast = t => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); };
ST.sleep = ms => new Promise(r => setTimeout(r, ms));

/* The Gemini key is shared with James's other apps on this phone (same site). */
ST.keyInfo = () => {
  if (set.key) return { key: set.key, from: 'Snap & Tap' };
  const tries = [['flipcheck_v1', o => o.set && o.set.key, 'Flip Check'], ['pap_state', o => o.set && o.set.key, 'Poco a Poco']];
  for (const [k, f, name] of tries) { try { const o = JSON.parse(localStorage.getItem(k) || 'null'); const v = o && f(o); if (v) return { key: v, from: name }; } catch (e) {} }
  try { const k = localStorage.getItem('ss_key'); if (k) return { key: k, from: 'Style Studio' }; } catch (e) {}
  return { key: '', from: '' };
};
ST.keyCard = () => {
  const k = ST.keyInfo();
  return `<div class="card"><h2>Gemini key</h2><p class="muted small">${k.key ? `Using the key from <b>${ST.esc(k.from)}</b> on this phone.` : 'No key on this phone yet.'} Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. It's stored only on this phone and shared with your other apps.</p>
  <label class="f">Key<input id="stKey" type="password" autocomplete="off" value="${ST.esc(set.key || '')}" placeholder="Leave blank to use the one above"></label>
  <button class="btn full" style="margin-top:10px" id="stKeySave">Save key</button></div>`;
};
ST.bindKeyCard = after => { const b = ST.$('#stKeySave'); if (b) b.onclick = () => { set.key = ST.$('#stKey').value.trim(); set.model = ''; MODELS = null; ST.saveSet(); ST.toast(set.key ? 'Key saved' : 'Key cleared'); after && after(); }; };

const DEFAULT_MODEL = 'gemini-3.8-flash';
let MODELS = null;
async function listModels(key) {
  if (MODELS) return MODELS;
  try { const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } }); if (!r.ok) return [];
    const d = await r.json(); const ok = (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini.*flash/.test(m.name) && !/image|tts|audio|live|embed|vision|exp|preview-\d\d-\d\d/.test(m.name));
    ok.sort((a, b) => { const v = x => parseFloat((x.name.match(/gemini-(\d+(\.\d+)?)/) || [0, 0])[1]); return v(b) - v(a) || (/lite/.test(a.name) ? 1 : 0) - (/lite/.test(b.name) ? 1 : 0); });
    MODELS = ok.map(m => m.name.replace('models/', '')); return MODELS; } catch (e) { return []; }
}
function parseJSON(txt) {
  txt = txt.replace(/^```(json)?/, '').replace(/```$/, '').trim();
  try { return JSON.parse(txt); } catch (e) { const m = txt.match(/[\[{][\s\S]*[\]}]/); if (m) return JSON.parse(m[0]); throw new Error('Unexpected reply from Gemini. Try again.'); }
}
/* parts: array of Gemini parts. opts: {temp, search} – search uses Google Search and returns _sources */
/* think: how hard Gemini 3 models think before answering. 'low' is much faster; 'medium' for maths and marking. */
let NO_THINK_CFG = false;
/* code: let Gemini write and run Python (returns plain text, so use raw). raw: return the text instead of parsed JSON. */
ST.gemini = async (system, parts, { temp = 0.2, search = false, think = 'low', timeout = 90000, code = false, raw = false } = {}) => {
  const key = ST.keyInfo().key; if (!key) throw new Error('NOKEY');
  if (!navigator.onLine) throw new Error("You're offline – this needs signal.");
  const tried = new Set(); let model = set.model || DEFAULT_MODEL, lastErr = '';
  for (let attempt = 0; attempt < 7; attempt++) {
    tried.add(model);
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], generationConfig: { temperature: temp } };
    if (search) body.tools = [{ google_search: {} }]; else if (code) body.tools = [{ code_execution: {} }]; else if (!raw) body.generationConfig.responseMimeType = 'application/json';
    if (think && !NO_THINK_CFG) body.generationConfig.thinkingConfig = { thinkingLevel: think };
    let res; const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout);
    try { res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal }); }
    catch (e) { clearTimeout(tm); if (e.name === 'AbortError') throw new Error('Gemini took too long – try again (a closer, clearer photo helps).'); lastErr = 'Network problem reaching Gemini.'; await ST.sleep(800); continue; }
    clearTimeout(tm);
    if (res.ok) {
      const d = await res.json(); const c = (d.candidates && d.candidates[0]) || {}; const ps = (c.content && c.content.parts) || [];
      const txt = ps.filter(p => !p.thought).map(p => p.text || '').join('').trim();
      if (!txt) { lastErr = 'Empty reply from Gemini.'; continue; }
      if (model !== set.model) { set.model = model; ST.saveSet(); }
      if (raw) return txt;
      const out = parseJSON(txt);
      if (search && out && typeof out === 'object') { const gm = c.groundingMetadata || {}; out._sources = (gm.groundingChunks || []).map(g => g.web).filter(Boolean).slice(0, 6); }
      return out;
    }
    let m = ''; try { m = (await res.json()).error.message; } catch (e) {}
    if (res.status === 400 && /thinking/i.test(m) && !NO_THINK_CFG) { NO_THINK_CFG = true; tried.delete(model); continue; }
    if ((res.status === 400 && /api key/i.test(m)) || res.status === 401 || res.status === 403) throw new Error('Gemini rejected the key: ' + (m || res.status));
    if (search && res.status === 400 && /tool|search|ground/i.test(m)) throw new Error('SEARCHOFF');
    if (code && res.status === 400 && /tool|code/i.test(m)) throw new Error('CODEOFF');
    lastErr = res.status === 429 ? "Gemini's free limit was hit. Wait a minute and try again." : res.status >= 500 ? 'Gemini is very busy right now.' : 'Gemini error ' + res.status + (m ? ': ' + m : '');
    if (res.status >= 500 && attempt === 0) { await ST.sleep(1200); tried.delete(model); continue; }
    if (res.status === 429 && attempt < 2) { await ST.sleep(4000); tried.delete(model); continue; }
    const list = await listModels(key); const nxt = list.find(x => !tried.has(x));
    if (!nxt) { if (attempt < 4) { await ST.sleep(2500); tried.clear(); model = set.model || DEFAULT_MODEL; continue; } break; }
    model = nxt;
  }
  throw new Error(lastErr || "Gemini didn't respond. Try again shortly.");
};
ST.errMsg = e => e.message === 'NOKEY' ? 'Add your Gemini key in Settings first.' : e.message;

/* photos */
ST.loadImg = src => new Promise((ok, bad) => { const im = new Image(); if (typeof src === 'string' && /^https?:/.test(src)) im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => bad(new Error("Couldn't open that photo.")); im.src = typeof src === 'string' ? src : URL.createObjectURL(src); });
ST.shrink = (img, max, q = .85) => { const s = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height)); const c = document.createElement('canvas'); c.width = Math.round((img.naturalWidth || img.width) * s); c.height = Math.round((img.naturalHeight || img.height) * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const url = c.toDataURL('image/jpeg', q); return { url, b64: url.split(',')[1], w: c.width, h: c.height, canvas: c }; };
ST.imgPart = b64 => ({ inlineData: { mimeType: 'image/jpeg', data: b64 } });

/* Tappable labels over a photo. objs: [{label, sub, box_2d:[ymin,xmin,ymax,xmax] 0-1000, pt}] */
ST.photoHTML = (url, objs, sel, { busy = '', pt = null } = {}) => {
  let h = `<div class="photo" id="stPic"><img src="${url}" alt="Your photo">`;
  const s = objs[sel];
  if (s && s.box_2d) { const b = s.box_2d; h += `<div class="hbox" style="top:${b[0] / 10}%;left:${b[1] / 10}%;height:${(b[2] - b[0]) / 10}%;width:${(b[3] - b[1]) / 10}%"></div>`; }
  objs.forEach((o, i) => { const b = o.box_2d || [450, 450, 550, 550]; let x = o.pt ? o.pt[0] / 10 : (b[1] + b[3]) / 20, y = o.pt ? o.pt[1] / 10 : (b[0] + b[2]) / 20; x = Math.min(85, Math.max(15, x)); y = Math.min(94, Math.max(6, y));
    h += `<button class="tag ${i === sel ? 'sel' : ''}" data-i="${i}" style="left:${x}%;top:${y}%">${ST.esc(o.label)}</button>`; });
  if (pt) h += `<div class="ping" style="left:${pt[0] / 10}%;top:${pt[1] / 10}%"></div>`;
  if (busy) h += `<div class="busy"><span class="spin"></span><span>${ST.esc(busy)}</span></div>`;
  return h + '</div>';
};
/* onTag(i) when a label is tapped, onPoint(x,y) (0-1000) when elsewhere is tapped */
ST.bindPhoto = (onTag, onPoint) => { const p = ST.$('#stPic'); if (!p) return; p.onclick = e => { const t = e.target.closest('.tag'); if (t) return onTag(+t.dataset.i); if (!onPoint) return; const r = p.getBoundingClientRect(); onPoint((e.clientX - r.left) / r.width * 1000, (e.clientY - r.top) / r.height * 1000); }; };

ST.copy = async t => { try { await navigator.clipboard.writeText(t); ST.toast('Copied'); } catch (e) { ST.toast("Couldn't copy – press and hold the text instead"); } };
})();

/* ---------- extra helpers (batch 1) ---------- */
(function(){
const ST = window.ST;
/* crop part of an image/canvas given a Gemini box [ymin,xmin,ymax,xmax] 0-1000; returns a square canvas */
ST.cropBox = (src, box, size = 240, pad = .1, square = true) => {
  const W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
  let [y0, x0, y1, x1] = box || [0, 0, 1000, 1000]; let x = x0 / 1000 * W, y = y0 / 1000 * H, w = (x1 - x0) / 1000 * W, h = (y1 - y0) / 1000 * H;
  x -= w * pad; y -= h * pad; w *= 1 + 2 * pad; h *= 1 + 2 * pad;
  if (square) { const s = Math.max(w, h); x += (w - s) / 2; y += (h - s) / 2; w = h = s; }
  x = Math.max(0, x); y = Math.max(0, y); w = Math.min(w, W - x); h = Math.min(h, H - y);
  const sc = size / Math.max(w, h), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
  c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, c.width, c.height); return c;
};
/* read aloud. lang 'en' or 'cy'. Returns false if no voice for that language */
ST.voices = () => (window.speechSynthesis ? speechSynthesis.getVoices() : []);
ST.hasVoice = lang => ST.voices().some(v => v.lang.toLowerCase().startsWith(lang));
ST.speak = (text, lang = 'en', { rate = .95, onend } = {}) => {
  if (!window.speechSynthesis) return false; speechSynthesis.cancel();
  const vs = ST.voices().filter(v => v.lang.toLowerCase().startsWith(lang));
  if (lang === 'cy' && !vs.length) return false;
  const u = new SpeechSynthesisUtterance(text); const pref = vs.find(v => /en-GB/i.test(v.lang) && /female|libby|sonia|serena|kate|google uk english female/i.test(v.name)) || vs.find(v => /en-GB/i.test(v.lang)) || vs[0];
  if (pref) u.voice = pref; u.lang = pref ? pref.lang : (lang === 'cy' ? 'cy-GB' : 'en-GB'); u.rate = rate; if (onend) u.onend = onend; speechSynthesis.speak(u); return true;
};
ST.stopSpeak = () => { try { speechSynthesis.cancel(); } catch (e) {} };
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => {};
/* James's art library (same site) – pick a picture */
const LIB = 'https://jimmywilson1979-arch.github.io/art-library/';
let LIBDATA = null;
ST.library = async () => { if (LIBDATA) return LIBDATA; const r = await fetch(LIB + 'library.json'); LIBDATA = await r.json(); LIBDATA.base = LIB; return LIBDATA; };
/* opens a full-screen picker; resolves with an Image (crossOrigin ok) or null. only: array of collection titles to show (optional) */
ST.pickFromLibrary = (only) => new Promise(async done => {
  const ov = document.createElement('div'); ov.className = 'libov';
  ov.innerHTML = `<div class="libhead"><b>Pick a picture</b><button class="btn ghost sm" data-x>Close</button></div><div class="libbody"><div class="muted" style="padding:16px">Loading the art library…</div></div>`;
  document.body.appendChild(ov); const close = v => { ov.remove(); done(v); };
  ov.querySelector('[data-x]').onclick = () => close(null);
  let d; try { d = await ST.library(); } catch (e) { ov.querySelector('.libbody').innerHTML = '<p style="padding:16px">Couldn\'t load the art library – check your signal.</p>'; return; }
  const cols = d.collections.filter(c => Array.isArray(c.items) && (!only || only.some(o => c.title.toLowerCase().includes(o.toLowerCase()))));
  const showCol = i => { const c = cols[i]; ov.querySelector('.libbody').innerHTML = `<button class="btn ghost sm" data-back style="margin:10px">◀ All collections</button><div class="libgrid">${c.items.filter(it => /\.(webp|png|jpe?g|svg)$/i.test(it.file)).map(it => `<button class="libit" data-f="${ST.esc(it.file)}"><img loading="lazy" src="${LIB + it.file}" alt=""><span>${ST.esc(it.name)}</span></button>`).join('')}</div>`;
    ov.querySelector('[data-back]').onclick = showAll; ov.querySelectorAll('.libit').forEach(b => b.onclick = async () => { b.style.opacity = .5; try { const im = await ST.loadImg(LIB + b.dataset.f); im.dataset = im.dataset || {}; im.title = b.querySelector('span').textContent; close(im); } catch (e) { ST.toast("Couldn't open that picture"); b.style.opacity = 1; } }); };
  const showAll = () => { ov.querySelector('.libbody').innerHTML = `<div class="libgrid">${cols.map((c, i) => { const f = c.items.find(it => /\.(webp|png|jpe?g)$/i.test(it.file)); return `<button class="libit" data-c="${i}">${f ? `<img loading="lazy" src="${LIB + f.file}" alt="">` : ''}<span>${ST.esc(c.title)} (${c.items.length})</span></button>`; }).join('')}</div>`; ov.querySelectorAll('[data-c]').forEach(b => b.onclick = () => showCol(+b.dataset.c)); };
  showAll();
});
/* print one image full-page (A4) */
ST.printImage = (url, landscape) => {
  let st = document.getElementById('stPrintStyle'); if (!st) { st = document.createElement('style'); st.id = 'stPrintStyle'; document.head.appendChild(st); }
  st.textContent = `@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:0}@media print{body>*{display:none!important}#stPrint{display:block!important}#stPrint img{width:100vw;height:100vh;object-fit:contain}}#stPrint{display:none}`;
  let p = document.getElementById('stPrint'); if (!p) { p = document.createElement('div'); p.id = 'stPrint'; document.body.appendChild(p); }
  p.innerHTML = `<img src="${url}" alt="">`; const im = p.querySelector('img');
  const go = () => setTimeout(() => window.print(), 60); if (im.complete) go(); else im.onload = go;
};
ST.download = (url, name) => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
})();
