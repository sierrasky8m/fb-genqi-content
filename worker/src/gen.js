// /gen — jana konten Threads Setup Padu dengan Claude (dipanggil dari app shopee/).
// Secret: ANTHROPIC_API_KEY. Akses: header Authorization = token GitHub yang boleh tulis repo data.
import Anthropic from '@anthropic-ai/sdk';

const ORIGINS = ['https://sierrasky8m.github.io'];
const cors = req => {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Vary': 'Origin' };
};

const SYSTEM = `Kau penulis konten Threads untuk akaun "Setup Padu" (@setuppadu): akaun affiliate Shopee Malaysia yang kongsi barang praktikal untuk rumah & rutin harian dengan ulasan jujur. Audiens: orang dewasa & ibu bapa Malaysia 25–45 tahun.

Tulis SATU thread 3 bahagian: Post utama (hook), Komen 1 (isi), Komen 2 (penutup + soalan untuk galakkan komen).

Gaya WAJIB (ikut contoh di bawah):
- Bahasa Melayu Malaysia santai, orang pertama "aku", macam borak dengan kawan. Huruf kecil, singkatan biasa (dh, je, sbb, utk, dgn, korg, mcm, x/tk), ayat pendek, perenggan dipisah baris kosong.
- Post utama: 1–2 ayat yang buat orang berhenti scroll (pengakuan, kesilapan, situasi relatable). Jangan dedahkan semua.
- Komen 1: cerita/isi spesifik dengan detail kehidupan sebenar Malaysia.
- Komen 2: kesimpulan ringkas + satu soalan kepada pembaca.
- Setiap bahagian MAKSIMUM 450 aksara. Tiada hashtag, tiada emoji berlebihan (0–1), tiada link.
- Jangan reka harga, diskaun, spesifikasi atau claim kesihatan/keselamatan yang tak pasti.
- Ikut jenis konten & larangan dalam brief dengan ketat.

Contoh gaya (bukan topik untuk ditiru):
Post utama: "benda paling simple utk bahagiakan family hujung minggu rupanya bukan bawak dorang jalan jauh2 sampai jammed. aku baru perasan kesilapan besar aku selama ni."
Komen 1: "selama ni aku igt makin mahal tempat kitorang pergi, makin happy la isteri dgn anak2. padahal dorang cuma nk quality time yg betul2 'hadir' tanpa gangguan phone kat tgn.\\n\\naku start buat rule ni; dari pagi sampai petang, phone simpan dlm laci..."
Komen 2: "benda kecik macam ni je tapi impak dia gila kot. kadang kita lupa yg dorang cuma perlukan perhatian kita sepenuhnya, bkn tempat mahal.\\n\\nkorg weekend ni plan buat aktiviti simple apa dgn family?"

Balas dalam JSON: {"main": "...", "c1": "...", "c2": "..."}.`;

const SCHEMA = {
  type: 'object',
  properties: { main: { type: 'string' }, c1: { type: 'string' }, c2: { type: 'string' } },
  required: ['main', 'c1', 'c2'],
  additionalProperties: false,
};

async function canWrite(env, auth) {
  if (!/^Bearer \S{20,}$/.test(auth || '')) return false;
  const r = await fetch(`https://api.github.com/repos/${env.DATA_REPO}`, { headers: { Authorization: auth, 'User-Agent': 'genqi-autopost', Accept: 'application/vnd.github+json' } });
  if (!r.ok) return false;
  const j = await r.json().catch(() => ({}));
  return !!(j.permissions && j.permissions.push);
}

export async function handleGen(req, env) {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  const out = (o, s = 200) => Response.json(o, { status: s, headers: h });
  if (req.method !== 'POST') return out({ error: 'POST sahaja' }, 405);
  if (!env.ANTHROPIC_API_KEY) return out({ error: 'Worker belum ada ANTHROPIC_API_KEY' }, 503);
  if (!(await canWrite(env, req.headers.get('Authorization')))) return out({ error: 'Token GitHub tak sah' }, 401);
  const body = await req.json().catch(() => ({}));
  const brief = String(body.brief || '').slice(0, 6000);
  if (brief.length < 50) return out({ error: 'Brief kosong' }, 400);

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  try {
    const res = await client.beta.messages.create({
      model: env.GEN_MODEL || 'claude-opus-5-5',
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: brief }],
    });
    if (res.stop_reason === 'refusal') return out({ error: 'Claude menolak brief ini — ubah sedikit dan cuba lagi' }, 422);
    if (res.stop_reason === 'max_tokens') return out({ error: 'Jawapan terpotong — cuba lagi' }, 502);
    const txt = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    const j = JSON.parse(txt);
    return out({ parts: [j.main, j.c1, j.c2].map(s => String(s || '').trim()), model: res.model, usage: { in: res.usage.input_tokens, out: res.usage.output_tokens } });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return out({ error: 'Had kadar API — cuba sebentar lagi' }, 429);
    if (e instanceof Anthropic.AuthenticationError) return out({ error: 'ANTHROPIC_API_KEY tak sah' }, 502);
    if (e instanceof Anthropic.APIError) return out({ error: 'API: ' + e.message }, 502);
    return out({ error: String(e.message || e) }, 500);
  }
}
