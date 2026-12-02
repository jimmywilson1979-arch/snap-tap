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
ST.gemini = async (system, parts, { temp = 0.2, search = false } = {}) => {
  const key = ST.keyInfo().key; if (!key) throw new Error('NOKEY');
  if (!navigator.onLine) throw new Error("You're offline – this needs signal.");
  const tried = new Set(); let model = set.model || DEFAULT_MODEL, lastErr = '';
  for (let attempt = 0; attempt < 7; attempt++) {
    tried.add(model);
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], generationConfig: { temperature: temp } };
    if (search) body.tools = [{ google_search: {} }]; else body.generationConfig.responseMimeType = 'application/json';
    let res;
    try { res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); }
    catch (e) { lastErr = 'Network problem reaching Gemini.'; await ST.sleep(800); continue; }
    if (res.ok) {
      const d = await res.json(); const c = (d.candidates && d.candidates[0]) || {}; const ps = (c.content && c.content.parts) || [];
      const txt = ps.filter(p => !p.thought).map(p => p.text || '').join('').trim();
      if (!txt) { lastErr = 'Empty reply from Gemini.'; continue; }
      if (model !== set.model) { set.model = model; ST.saveSet(); }
      const out = parseJSON(txt);
      if (search && out && typeof out === 'object') { const gm = c.groundingMetadata || {}; out._sources = (gm.groundingChunks || []).map(g => g.web).filter(Boolean).slice(0, 6); }
      return out;
    }
    let m = ''; try { m = (await res.json()).error.message; } catch (e) {}
    if ((res.status === 400 && /api key/i.test(m)) || res.status === 401 || res.status === 403) throw new Error('Gemini rejected the key: ' + (m || res.status));
    if (search && res.status === 400 && /tool|search|ground/i.test(m)) throw new Error('SEARCHOFF');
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
