// SIERRA WELLNESS auto-post: THREADS + FB PAGE (Cron). FB GROUP tidak disentuh.
// Secrets: GITHUB_TOKEN, THREADS_TOKEN, THREADS_USER_ID, FB_PAGE_TOKEN, FB_PAGE_ID, RUN_KEY (pilihan)
// KV: KV  (idx = indeks post, th_tok = token Threads terkini, done:<id>, try:<id>)

const MAX_LATE_MIN = 180;   // lewat >3 jam = langkau (elak lambak post lama)
const MAX_FETCH = 35;       // had muat fail baru setiap run (had subrequest)
const MAX_TRY = 3;          // cuba 3 run sebelum tanda Gagal

export default {
  async scheduled(ev, env, ctx) { ctx.waitUntil(run(env).catch(e => console.log('run err', e.stack || e))); },
  async fetch(req, env) {
    const u = new URL(req.url);
    if (env.RUN_KEY && u.searchParams.get('k') === env.RUN_KEY) {
      if (u.pathname === '/run') return Response.json(await run(env));
      // uji satu post sahaja (abaikan masa & PLATFORMS): /test?k=..&id=<id>
      // uji satu slot Shopee: /sp?k=..&slot=11:00  (hari ini MYT; abaikan masa & suis)
      if (u.pathname === '/sp' && u.searchParams.get('slot')) return Response.json(await runShopee(env, u.searchParams.get('slot')));
      // semak akaun token: /me?k=..
      if (u.pathname === '/me') {
        const who = async t => t ? (await (await fetch(`https://graph.threads.net/v1.0/me?fields=username&access_token=${encodeURIComponent(t)}`)).json()).username || 'token rosak' : 'tiada token';
        return Response.json({ th: await who(await thToken(env)), sp: await who((await env.KV.get('th2_tok', 'json'))?.tok || env.THREADS2_TOKEN) });
      }
      if (u.pathname === '/test' && u.searchParams.get('id')) return Response.json(await testOne(env, u.searchParams.get('id')));
    }
    return new Response('ok');
  }
};

// ---------- utama ----------
async function run(env) {
  const log = [];
  await refreshThreadsToken(env, log);
  const idx = await syncIndex(env, log);
  const on = String(env.PLATFORMS || '').split(',').map(x => x.trim());   // "th,pg" ; kosong = tak post apa-apa
  const now = Date.now();
  const due = Object.values(idx).filter(p => p.st === 'Belum' && on.includes(p.kind) && p.due && p.due <= now && now - p.due <= MAX_LATE_MIN * 60000)
    .sort((a, b) => a.due - b.due);
  // satu post setiap platform setiap run
  const seen = new Set();
  for (const p of due) {
    if (seen.has(p.kind)) continue;
    seen.add(p.kind);
    log.push(await handle(env, idx, p));
  }
  if (on.includes('sp')) log.push(await runShopee(env, null));
  return log;
}

async function testOne(env, id) {
  const idx = (await env.KV.get('idx', 'json')) || {};
  const path = `posts/${id}.json`;
  const r = await getPost(env, path);
  if (!r) return 'tak jumpa ' + path;
  const s = summarize(path, r.sha, r.post);
  if (!s.kind) return 'bukan THREADS/PAGE';
  return handle(env, idx, s);
}

// ---------- indeks (KV) ----------
async function syncIndex(env, log) {
  const idx = (await env.KV.get('idx', 'json')) || {};
  const tree = await gh(env, `git/trees/${env.BRANCH}:posts`);
  if (!tree.ok) { log.push('tree ' + tree.status); return idx; }
  const files = (await tree.json()).tree.filter(f => f.type === 'blob' && f.path.endsWith('.json')).map(f => ({ ...f, path: 'posts/' + f.path }));
  const live = new Set(files.map(f => f.path));
  let changed = false, n = 0;
  for (const k of Object.keys(idx)) if (!live.has(k)) { delete idx[k]; changed = true; }
  for (const f of files) {
    if (idx[f.path] && idx[f.path].sha === f.sha) continue;
    if (n++ >= MAX_FETCH) break;
    const r = await getPost(env, f.path);
    if (!r) continue;
    idx[f.path] = summarize(f.path, r.sha, r.post);
    changed = true;
  }
  if (changed) await env.KV.put('idx', JSON.stringify(idx));
  return idx;
}

function summarize(path, sha, p) {
  const g = String(p.group || '').toUpperCase();
  const kind = g === 'THREADS' ? 'th' : g.includes('PAGE') ? 'pg' : null;
  if (!kind) return { sha, skip: 1 };            // FB group: tak disentuh
  return { path, sha, kind, st: p.status, due: dueMs(p.date, p.slot) };
}

// "13/12/2026" + "8:30 mlm" / "2:00 ptg" / "14:00" -> epoch ms (MYT)
function dueMs(date, slot) {
  const d = String(date || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const s = String(slot || '').toLowerCase().match(/(\d{1,2})[:.](\d{2})/);
  if (!d || !s) return null;
  let h = +s[1];
  const m = +s[2], sl = String(slot).toLowerCase();
  if (/(ptg|petang|mlm|malam|pm)/.test(sl) && h < 12) h += 12;
  if (/(pg|pagi|am)\b/.test(sl) && h === 12) h = 0;
  return Date.UTC(+d[3], +d[2] - 1, +d[1], h - 8, m);
}

// ---------- satu post ----------
async function handle(env, idx, s) {
  const id = s.path.replace(/^.*\/|\.json$/g, '');
  const r = await getPost(env, s.path);
  if (!r) return id + ': tak dapat baca';
  const p = r.post;
  if (p.status !== 'Belum') { idx[s.path] = summarize(s.path, r.sha, p); await env.KV.put('idx', JSON.stringify(idx)); return id + ': dah ' + p.status; }

  // dah post tapi commit gagal sebelum ini? -> commit sahaja, JANGAN post lagi
  let done = await env.KV.get('done:' + id, 'json');
  if (!done) {
    try {
      const extId = s.kind === 'th' ? await postThreads(env, p) : await postPage(env, p);
      done = { ok: 1, extId, at: new Date().toISOString() };
    } catch (e) {
      const t = (+(await env.KV.get('try:' + id)) || 0) + 1;
      if (t < MAX_TRY) { await env.KV.put('try:' + id, String(t), { expirationTtl: 86400 }); return id + ': cuba ' + t + ' gagal: ' + e.message; }
      done = { ok: 0, err: String(e.message).slice(0, 300), at: new Date().toISOString() };
    }
    await env.KV.put('done:' + id, JSON.stringify(done), { expirationTtl: 30 * 86400 });
  }

  p.status = done.ok ? 'Dah post' : 'Gagal';
  p.postedAt = done.at;
  p.postedGroups = done.ok ? [s.kind === 'th' ? 'Threads' : 'Page'] : (p.postedGroups || []);
  if (!done.ok) p.note = 'Worker: ' + done.err;
  const ok = await putPost(env, s.path, p, r.sha, `${p.status}: ${id} (worker)`);
  if (ok) { idx[s.path] = { ...summarize(s.path, ok, p) }; await env.KV.put('idx', JSON.stringify(idx)); }
  return id + ': ' + p.status + (ok ? '' : ' (commit gagal, ulang run depan)');
}

// ---------- Threads ----------
async function thToken(env) {
  const k = await env.KV.get('th_tok', 'json');
  return k ? k.tok : env.THREADS_TOKEN;
}

async function postThreads(env, p) {
  const tok = await thToken(env);
  let text = String(p.text || '').trim();
  const tag = String(p.hashtag || '').trim().split(/\s+/)[0];   // Threads: satu topik sahaja
  if (tag && !text.includes(tag)) text += '\n\n' + tag;
  text = text.slice(0, 500);
  const base = `https://graph.threads.net/v1.0/${env.THREADS_USER_ID || "me"}`;
  const c = await jpost(`${base}/threads`, { media_type: 'TEXT', text, access_token: tok });
  await sleep(3000);
  const pub = await jpost(`${base}/threads_publish`, { creation_id: c.id, access_token: tok });
  return pub.id;
}

// tukar token long-lived setiap ~30 hari (luput 60 hari)
async function refreshThreadsToken(env, log) {
  await refreshTok(env, log, 'th_tok', env.THREADS_TOKEN);
  await refreshTok(env, log, 'th2_tok', env.THREADS2_TOKEN);   // Setup Padu
}
async function refreshTok(env, log, key, seed) {
  const k = await env.KV.get(key, 'json');
  if (k && Date.now() - k.at < 30 * 86400000) return;
  const tok = k ? k.tok : seed;
  if (!tok) return;
  const r = await fetch(`https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(tok)}`);
  const j = await r.json().catch(() => ({}));
  if (j.access_token) { await env.KV.put(key, JSON.stringify({ tok: j.access_token, at: Date.now() })); log.push(key + ' diperbaharui'); }
  else if (!k) await env.KV.put(key, JSON.stringify({ tok, at: Date.now() - 29 * 86400000 })); // token baru (<24j): cuba esok
  else log.push(key + ' refresh gagal: ' + JSON.stringify(j).slice(0, 200));
}

// ---------- Shopee / Threads Setup Padu ----------
// fail: shopee/days/<YYYY-MM-DD>.json {date, slots:{"HH:MM":{kind,parts:[3],status,posted,url,postedAt,note,updatedAt,ids?}}}
function mytNow() { return new Date(Date.now() + 8 * 3600000); }
const cps = t => [...String(t)].length;
function spCheck(sl) {
  const parts = (sl.parts || []).map(x => String(x || '').trim());
  const err = [];
  parts.forEach((t, i) => {
    if (cps(t) > 500) err.push(`bahagian ${i + 1} > 500 aksara`);
    if ((t.match(/https?:\/\//g) || []).length > 5) err.push(`bahagian ${i + 1} > 5 link`);
  });
  if (!parts[0]) err.push('post utama kosong');
  if (sl.kind === 'A' && !parts.some(t => /shopee|shp\.ee/i.test(t))) err.push('Affiliate tiada link Shopee');
  return { parts, err };
}
async function runShopee(env, force) {
  const tok = (await env.KV.get('th2_tok', 'json'))?.tok || env.THREADS2_TOKEN;
  if (!tok) return 'sp: tiada THREADS2_TOKEN';
  const d = mytNow(), day = d.toISOString().slice(0, 10);
  const path = `shopee/days/${day}.json`;
  const r = await getPost(env, path);
  if (!r) return 'sp: tiada ' + path;
  const nowMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  const slots = Object.keys(r.post.slots || {}).sort();
  const key = force || slots.find(k => {
    const s = r.post.slots[k]; if (!s || s.status !== 'Belum') return false;
    const [h, m] = k.split(':').map(Number), late = nowMin - (h * 60 + m);
    return late >= 0 && late <= MAX_LATE_MIN;
  });
  if (!key) return 'sp: tiada slot';
  const sl = r.post.slots[key];
  if (!sl) return 'sp: slot ' + key + ' tiada';
  if (sl.status !== 'Belum') return `sp ${key}: dah ${sl.status}`;
  const { parts, err } = spCheck(sl);
  const ids = Array.isArray(sl.ids) ? sl.ids.slice() : [];
  let posted = +sl.posted || 0, note = '', status = 'Belum';
  if (err.length) { status = 'Gagal'; note = 'Worker: ' + err.join('; '); }
  else {
    const base = `https://graph.threads.net/v1.0/${env.THREADS2_USER_ID || 'me'}`;
    for (let i = posted; i < 3; i++) {
      const lk = `sp:${day}:${key}:${i}`;
      let id = await env.KV.get(lk);           // dah post sebelum ini tapi commit gagal
      if (!id && parts[i]) {
        try {
          const prm = { media_type: 'TEXT', text: parts[i], access_token: tok };
          const prev = ids[i - 1] || ids.filter(Boolean).slice(-1)[0];
          if (i > 0 && prev) prm.reply_to_id = prev;
          const c = await jpost(`${base}/threads`, prm);
          await sleep(3000);
          id = (await jpost(`${base}/threads_publish`, { creation_id: c.id, access_token: tok })).id;
          await env.KV.put(lk, id, { expirationTtl: 7 * 86400 });
        } catch (e) { // ralat sementara Threads: cuba lagi run seterusnya (10 min), Gagal selepas MAX_TRY
          const tk = `sptry:${day}:${key}`, n = (+(await env.KV.get(tk)) || 0) + 1;
          await env.KV.put(tk, String(n), { expirationTtl: 86400 });
          status = n >= MAX_TRY ? 'Gagal' : 'Belum';
          note = `Worker: bahagian ${i + 1} gagal (cubaan ${n}/${MAX_TRY}) — ${e.message}`.slice(0, 300); break;
        }
      }
      ids[i] = id || null; posted = i + 1;
    }
    if (!note) {
      status = 'Dah post';
      try { const j = await (await fetch(`https://graph.threads.net/v1.0/${ids[0]}?fields=permalink&access_token=${encodeURIComponent(tok)}`)).json(); sl.url = j.permalink || sl.url; } catch {}
    }
  }
  const upd = { status, posted, ids, postedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), note };
  // simpan slot ini sahaja; konflik → baca semula & cuba lagi
  let cur = r;
  for (let t = 0; t < 3; t++) {
    cur.post.slots[key] = { ...cur.post.slots[key], ...upd, url: sl.url || cur.post.slots[key].url || '' };
    if (await putPost(env, path, cur.post, cur.sha, `Shopee: ${status} ${day} ${key} (worker)`)) return `sp ${key}: ${status} ${posted}/3${note ? ' ' + note : ''}`;
    cur = await getPost(env, path); if (!cur) break;
  }
  return `sp ${key}: ${status} (commit gagal)`;
}

// ---------- FB Page ----------
async function postPage(env, p) {
  const v = env.GRAPH_VER || 'v27.0';
  const base = `https://graph.facebook.com/${v}/${env.FB_PAGE_ID}`;
  let msg = String(p.text || '').trim();
  if (p.hashtag && !msg.includes(p.hashtag)) msg += '\n\n' + p.hashtag;
  if (p.poster) {
    const img = await gh(env, `contents/${encodePath(p.poster)}?ref=${env.BRANCH}`, { Accept: 'application/vnd.github.raw' });
    if (!img.ok) throw new Error('poster ' + img.status);
    const fd = new FormData();
    fd.append('source', new Blob([await img.arrayBuffer()], { type: 'image/jpeg' }), 'poster.jpg');
    fd.append('caption', msg);
    fd.append('access_token', env.FB_PAGE_TOKEN);
    const r = await fetch(`${base}/photos`, { method: 'POST', body: fd });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error('FB ' + (j.error ? j.error.message : r.status));
    return j.post_id || j.id;
  }
  const j = await jpost(`${base}/feed`, { message: msg, access_token: env.FB_PAGE_TOKEN });
  return j.id;
}

// ---------- GitHub ----------
function gh(env, path, extra = {}, init = {}) {
  return fetch(`https://api.github.com/repos/${env.DATA_REPO}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'genqi-autopost', Accept: 'application/vnd.github+json', ...extra, ...(init.headers || {}) }
  });
}
const encodePath = p => p.split('/').map(encodeURIComponent).join('/');

async function getPost(env, path) {
  const r = await gh(env, `contents/${encodePath(path)}?ref=${env.BRANCH}`);
  if (!r.ok) return null;
  const j = await r.json();
  try { return { sha: j.sha, post: JSON.parse(b64dec(j.content)) }; } catch { return null; }
}

async function putPost(env, path, post, sha, message) {
  const r = await gh(env, `contents/${encodePath(path)}`, {}, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sha, branch: env.BRANCH, content: b64enc(JSON.stringify(post, null, 2)) })
  });
  if (!r.ok) return null;
  return (await r.json()).content.sha;
}

// ---------- util ----------
async function jpost(url, params) {
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
  return j;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function b64dec(s) { const b = atob(s.replace(/\n/g, '')); return new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0))); }
function b64enc(s) { const u = new TextEncoder().encode(s); let b = ''; for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(b); }
