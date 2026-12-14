# Konten FB GenQi (PWA)

## Tujuan
Faizal salin jadual konten iklan dari ChatGPT, tampal dalam app ini di telefon, letak poster, tekan Hantar. App simpan setiap post sebagai fail dalam repo GitHub **private** `sierrasky8m/fb-genqi-data`. Claude baca repo itu, post ke Facebook group (akaun "Terapis Faizal", Claude in Chrome), kemudian kemas kini status.

## Struktur sistem
- App: satu halaman statik (repo public `sierrasky8m/fb-genqi-content`, GitHub Pages). Tiada backend.
- Data: repo private `sierrasky8m/fb-genqi-data`, ditulis terus dari telefon melalui GitHub REST API (Contents API) guna token fine-grained Faizal.
- Token disimpan dalam `localStorage` telefon sahaja (`fg_set`), BUKAN dalam repo.

### localStorage
- `fg_plat` – `fb` / `th` (platform dipapar)
- `fg_pv_th` – pratonton Threads belum dihantar
- `fg_set` – `{tok, own, repo}` (default own `sierrasky8m`, repo `fb-genqi-data`)
- `fg_lang` – `ms` / `en`
- `fg_pv` – pratonton belum dihantar (tanpa poster)
- `fg_biz` – `{wa, web, img, logo}` maklumat bisnes + gambar mesin GenQi (dataURL JPEG ≤1024px) untuk prompt ChatGPT

### Struktur repo data
```
posts/<id>.json     # satu post
posters/<id>.jpg    # poster (JPEG ≤1600px)
media/<YYYY-MM-DD>-<nota>-<rawak>.<jpg|mp4|mov>   # bank gambar/video GenQi (tab Media)
leads/              # data app Pelanggan (CRM)
```
`id` = `YYYY-MM-DD-xxxxx` (tarikh post + rawak).

Medan post:
```
id, date (DD/MM/YYYY), day, slot, group, type, text, hashtag,
posterIdea, posterFile, poster (path atau null),
status: "Belum" | "Dah post" | "Gagal",
createdAt, postedAt, postedGroups: [nama group], note
```

### Parser tampal (`parsePaste`)
- Terima jadual markdown (`| … |`, `<br>` jadi baris baru), TSV (salin dari sheet), atau JSON.
- Lajur dikenal ikut nama (BM/EN) melalui `COLS` + `mapHead()`. Susunan semakan penting (idea → fail → teks).
- Tiada jadual → seluruh teks jadi satu post.

## Aliran Faizal (dalam app)
1. Langkah 1: pilih tarikh Isnin → `Salin prompt konten` (`weeklyPrompt()`, salin ke clipboard sahaja) → ChatGPT chat BARU → tampal + lampir gambar mesin sekali.
2. Langkah 2: tampal jadual → Semak (`fixDates` isi tarikh/hari ikut urutan dari Isnin) → setiap kad: `Salin prompt poster` (`posterPrompt(p)`, rujuk gambar mesin dalam chat sama) → simpan poster → Pilih poster → Hantar ke Claude.
- JANGAN guna `navigator.share` dalam app ini: PWA iOS hang bila kembali dari ChatGPT (v4).
- Teks prompt sentiasa BM (untuk ChatGPT); UI ikut bahasa.

## Aliran kerja Claude (bila post)
0. SETIAP post harian: post di PAGE Terapis Faizal dahulu (sebagai Page), kemudian ke group kumpulan slot. Post dengan `group` mengandungi "PAGE" = post di page sahaja (isi page, 3 sehari ikut slot 9:00/13:00/20:30).
1. Baca `posts/` dalam `fb-genqi-data`; ambil `status: "Belum"` yang tarikh/slotnya sampai.
2. Jika ada `poster`, muat turun ke folder kerja (≤3.8 MB) dan upload ke FB melalui `file_upload`.
3. Post ke group ikut kumpulan slot (A–G), ubah sikit ayat setiap group, jarak 5–10 minit, ≤10 group sesi.
4. Kemas kini fail post: `status`, `postedAt`, `postedGroups`, `note` (contoh: group pending approval).

## Threads (akaun Threads Faizal)
- Post `group: "THREADS"` = Threads sahaja. Teks SANGAT pendek (1–2 ayat, ≤150 aksara, wajib ada hook/soalan, gaya manusia), tiada poster. Dijana dari butang `Salin prompt Threads` (`threadsPrompt`, 56 post/7 hari, 2 bahagian).
- Struktur harian WAJIB: Sesi 1 INFO (8:00 Social tips umum, 10:00 Awareness, 12:00 Consideration, 14:00 Conversion+CTA); Sesi 2 PERTANYAAN (16:00 Social soalan, 18:00 Awareness soalan, 20:00 Consideration soalan, 22:00 Conversion soalan+CTA). Awareness = didik punca/tanda/kesan satu masalah badan (tak jual); Consideration = satu fakta teknologi GenQi (senarai fakta dalam `threadsPrompt`, sumber: wellness.mysierrasystem.com). Social/Conversion ≤200, Awareness/Consideration ≤400, Sesi 2 ≤150.
- Slot 8 sehari: 8:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00. SEJAK 13/12 slot 10:00: dipost oleh Worker (lihat bahagian Worker). Rantai `send_later` "Threads post HH:00" DIMATIKAN (jangan hidupkan semula — post berganda).
- Tiada post Belum untuk slot → Claude tulis sendiri post Threads pendek diringkas dari post FB terkini (bukan salin), simpan sebagai fail THREADS.
- Report Threads sekali sehari (run 21:59) sahaja.
- UI: suis platform `Facebook | Threads` di bawah header (`PLAT`, localStorage `fg_plat`). Kelas `.fbOnly` / `.thOnly`; JANGAN campur kandungan FB & Threads dalam satu paparan. Pratonton Threads disimpan dalam `fg_pv_th` (FB kekal `fg_pv`). Senarai tapis ikut platform; mod Threads tunjuk ringkasan `thSum`; Tetapan → Jadual slot tunjuk `TH_SLOTS`.

## Worker auto-post (Threads + FB Page) — `worker/`
- Cloudflare Worker `genqi-autopost`, Cron `*/10 * * * *`. Ambil post `Belum` yang tarikh+slot (MYT) dah sampai, lewat ≤3 jam (lebih = langkau). Satu post setiap platform setiap run.
- `group: "THREADS"` → Threads API (container → publish, teks ≤500, 1 hashtag). `group` ada "PAGE" → Graph API `/{page}/photos` (poster dari repo data) atau `/feed`. Group lain (FB group) TIDAK disentuh.
- Lepas post: kemas kini `status`, `postedAt` (ISO), `postedGroups` ["Threads"]/["Page"], `note` jika Gagal (3 cubaan). Anti-double: semak semula fail + KV `done:<id>` sebelum post.
- KV `genqi-autopost` (id d50a50db…): `idx` (indeks path→sha/status/due), `th_tok` (token Threads terkini, refresh auto setiap 30 hari), `done:`/`try:`. Tukar token Threads manual → padam key `th_tok`.
- Secrets (dashboard): GITHUB_TOKEN, THREADS_TOKEN, THREADS_USER_ID (pilihan, lalai "me"), FB_PAGE_TOKEN, FB_PAGE_ID, RUN_KEY. Uji manual: `https://genqi-autopost.<sub>.workers.dev/run?k=RUN_KEY`.
- Suis `PLATFORMS` (vars dalam wrangler.toml): "" = tak post, "th" Sierra Wellness, "pg" Page, "sp" Threads Setup Padu (Shopee). Gabung dengan koma.
- Setup Padu (`sp`): baca `shopee/days/<hari ini MYT>.json`, satu slot `Belum` yang masanya sampai (lewat ≤3j) setiap run; semakan sama seperti app (≤500 code point, ≤5 link, Affiliate wajib link Shopee — gagal = status Gagal tanpa post). Post utama → reply Komen 1 → reply kepada Komen 1 dengan Komen 2 (`reply_to_id`). Simpan `posted`, `ids` (id media setiap bahagian, medan tambahan), `url` (permalink), `postedAt`. KV `sp:<hari>:<slot>:<i>` elak post semula bahagian yang berjaya. Token: secret `THREADS2_TOKEN` (KV `th2_tok`, refresh auto). Uji: `/sp?k=RUN_KEY&slot=HH:MM`. Uji satu post: `/test?k=RUN_KEY&id=<id>` (abaikan masa & suis).
- Deploy: Cloudflare Workers Builds sambung repo ini, root `worker/`, auto deploy bila push `main`. URL: https://genqi-autopost.sierrasystem.workers.dev
- FB_PAGE_ID Terapis Faizal = 1677506742318227. Meta app "Sierra Wellness Autopost" (id 1158614137148803, use case Threads + Pages, Unpublished/dev mode).

## Slot mingguan (7 hari, tiada cuti)
| Hari | Masa | Kumpulan | Jenis konten |
|---|---|---|---|
| Isnin | 09:00 | A: Kajang | Pengenalan servis |
| Selasa | 20:30 | B: Bangi / BBB | Manfaat urutan |
| Rabu | 09:00 | C: Semenyih / Beranang / Mantin | Testimoni |
| Khamis | 20:30 | D: Cheras / Balakong / Seri Kembangan | Promosi (tanpa harga) |
| Jumaat | 10:00 | E: Group iklan free / bisnes | Slot kosong + booking |
| Sabtu | 10:00 | F: Putrajaya / Dengkil / Nilai | Rehat hujung minggu |
| Ahad | 20:30 | G: Hulu Langat / Broga / Lenggeng | Booking awal minggu depan |
Kawasan sasaran: radius 20 km dari Eco Majestic, Semenyih.

## Media (tab `t-media` dalam app Konten)
- GAMBAR → GitHub `fb-genqi-data/media/` (`toJpeg` 1600px, nama ikut tarikh + nota slug).
- VIDEO → Google Drive faizalanuarprimus@gmail.com (connector Claude kini akaun ini; JANGAN guna Drive HR Partner untuk projek ini), folder "Video FB" id `15AJCrAHMH8GCqktWvzrGBJYLIRYOd_rM` (`VIDEO_DRIVE`). Chip Video dalam app = butang buka folder Drive; Faizal upload sendiri dalam Drive. Claude baca video melalui connector Google Drive. (Connector Drive had upload ~7MB — Claude tak boleh upload video besar.)
- Senarai guna Contents API (`gh('media')`), papar melalui blob URL (repo private), lazy load `IntersectionObserver`. Tekan gambar = paparan penuh; butang Padam sahaja (butang Simpan dibuang — Faizal tak perlu muat turun).
- Claude: bila buat konten, rujuk `media/` dulu untuk gambar sebenar.

## App Pelanggan (CRM) — `crm/`
- URL: https://sierrasky8m.github.io/fb-genqi-content/crm/ (PWA berasingan, manifest sendiri, guna `../sw.js`).
- RINGKAS (kehendak Faizal): Tambah = tampal nombor + taip nama + pilih sumber (Threads | FB | Referral) → Simpan. JANGAN tambah medan lain tanpa tanya Faizal dulu.
- Data: `fb-genqi-data/leads/leads.json` `[{id,name,phone(60…),source,createdAt,updatedAt,sent:[{t,at}]}]`; template `leads/templates.json` `[{id,name,text,updatedAt}]` (Faizal cipta/ubah/padam sendiri; `{nama}` diganti). Token sama (`fg_set`). Cache `crm_cache`, `crm_tpls`.
- Kawasan: medan `area` (dropdown di Tambah & Ubah, papar 📍). Pilihan `leads/areas.json` `[{id,name}]` (cache `crm_area`, lalai `R0`), diurus di Tetapan. Tapis di Senarai (`LA`) & Hantar (`SA`).
- Last conversation: medan `conv` pada pelanggan (dropdown di Tambah & Ubah, papar 💬). Pilihan dalam `leads/options.json` `[{id,name}]` (cache `crm_conv`, lalai `C0`), diurus di Tetapan. Hantar boleh tapis ikut `conv` (`SC`).
- Jawapan (tab `t-ans`): library soalan lazim `leads/answers.json` `[{id,q,a,updatedAt}]` (cache `crm_ans`, lalai `A0` dari website). Cari, Salin (copy ke clipboard untuk tampal dalam WhatsApp), Faizal tambah/ubah/padam sendiri.
- Hantar: pilih template → tapis sumber → tanda pelanggan (lalai semua; `EXC` = dinyahtanda) → mod giliran `wa.me/<no>?text=` satu per satu (bukan blast — elak ban).
- `save(k)` berturutan; konflik 409 → muat semula & gabung ikut `id`/`updatedAt`.

## App Shopee Affiliate — `shopee/`
- URL: https://sierrasky8m.github.io/fb-genqi-content/shopee/ (PWA berasingan, manifest sendiri, guna `../sw.js`). Untuk akaun Threads **Setup Padu** (bukan Sierra Wellness).
- Faizal isi setiap slot satu-satu dalam tab Jadual (editor 3 kotak: Post utama / Komen 1 / Komen 2). Tab Tampal pukal DIBUANG (v3) — output ViralKaya tak boleh disalin pukal.
- Slot harian (`SLOTS`, MYT), 9 sehari: Affiliate 13:00, 19:00, 21:00; Organik 07:00, 09:00, 11:00, 15:00, 20:30, 22:50 (12/12: 17:00 dibuang, 07:00 ditukar ke Organik). Jarak ≥30 minit dari post Sierra Wellness (jam genap).
- Semakan (app & Claude): setiap bahagian ≤500 aksara (code point), ≤5 link, slot Affiliate wajib link Shopee. Tak lulus = jangan post.
- Data: `fb-genqi-data/shopee/days/<YYYY-MM-DD>.json` = `{date, slots:{"HH:MM":{kind:"A"|"O", parts:[main,c1,c2], status:"Belum"|"Dah post"|"Gagal", posted:<bilangan bahagian berjaya 0-3>, url, postedAt, note, updatedAt}}}`. Token sama (`fg_set`). Cache `sp_cache`.
- Tab Produk (v4): senarai produk `fb-genqi-data/shopee/products.json` `[{id,name,link,cat,com,note,createdAt,updatedAt}]` (Faizal isi sendiri hasil research) + rancangan mingguan `shopee/plan.json` `{"YYYY-MM-DD":{"HH:MM":productId}}` untuk slot Affiliate sahaja (28 seminggu). Nama produk dipapar di slot Affiliate dalam Jadual (🛍). "Guna Nx" = bilangan dirancang (untuk rotation). Butang salin rancangan minggu lepas. Butang "Salin link" dalam editor slot Affiliate (tab Jadual, atas butang Simpan; BUKAN dalam senarai produk atau rancangan) = salin link Shopee produk yang dirancang untuk slot itu (tiada link → nama) ke clipboard untuk ViralKaya (`copyTxt`, execCommand dulu sebab iOS PWA). Cache `sp_prod`, `sp_plan`.
- App tak benarkan ubah slot yang `status:"Dah post"` atau `posted>0`.
- v14: templat slot boleh diubah di Tetapan → `fb-genqi-data/shopee/slots.json` `[{t:"HH:MM",k:"A"|"O"}]` (tiada fail = `SLOTS0` lalai). Slot sesuatu hari = templat + kunci dalam fail hari itu (jenis ikut `kind` fail). Editor slot boleh tukar waktu (kunci dinamakan semula) & jenis untuk hari itu sahaja; produk rancangan ikut waktu baru. Worker tak perlu ubah: ia baca kunci `HH:MM` & `kind` terus dari fail hari. v15: alih waktu slot templat → `day.skip:["HH:MM"]` (waktu templat itu hilang hari itu) + `slot.from`; Kosongkan slot yang dialih pulihkan waktu asal. Rancangan `plan.json` kini `{"YYYY-MM-DD":{"1":id,"2":id,…}}` ikut KEDUDUKAN Affiliate dalam hari (bukan waktu); format lama dimigrasi automatik. v16: butang 🎲 Rawak (baris ringkasan hari) susun semula 7 hari minggu dipapar: `day.layout:[{t,k}]` ganti templat untuk hari itu; waktu dalam tetingkap ≥30 minit dari jam genap 8–22 (06:40–07:30, 08:30–09:30 … 22:30–23:20), jarak ≥40 minit, 63 waktu unik seminggu, corak kedudukan Affiliate berbeza setiap hari. v17: Affiliate DILARANG bersebelahan (mesti ≥1 Organik di antara) — peraturan Faizal. v18: editor slot ada Waktu | Jenis | Konten (SC/AW/CD/CV; `slot.ct`, juga localStorage `ct:<tarikh> <waktu>`) + butang "Salin prompt ChatGPT" (buildPrompt): SC = salah satu Kerohanian/Motivasi/Ilmu/Hiburan, tiada kaitan produk; AW = masalah/keperluan produk Affiliate SETERUSNYA (hari sama, atau Affiliate 1 esok) tanpa sebut produk; CD = kelebihan; CV = produk terus. ChatGPT hasilkan teks untuk ruangan "Topic / idea content" ViralKaya. v20: butang itu kini "✨ Jana dengan Claude" → POST Worker `/gen` (worker/src/gen.js, SDK @anthropic-ai/sdk, model claude-opus-5-5, structured output {main,c1,c2}, fallbacks default) → isi Post utama/Komen 1/Komen 2 terus; Faizal semak & Simpan. Affiliate: link produk ditambah di hujung Komen 2. Akses /gen: header Authorization = token GitHub app (Worker semak push ke DATA_REPO). Perlu secret Worker ANTHROPIC_API_KEY. Isi slot dipindah ikut jenis & urutan (Affiliate N kekal N → produk tak berubah). Hari lepas dilangkau; hari ini hanya slot selepas sekarang+15 minit; slot dah post kekal. Editor tukar waktu pada hari ber-layout ubah entri layout. Amaran (bukan sekatan) jika <30 minit dari jam genap 8–22 (Sierra Wellness).
- SEJAK 13/12: dipost oleh Worker (`sp`), bukan Chrome. Arahan Chrome di bawah = sejarah/backup sahaja.
- Claude post: teks 100% sama (jangan ubah ejaan/emoji/link). Guna profil Chrome khas Setup Padu (extension Claude sendiri, Browser 2) dan semak profil = @setuppadu; selepas itu select_browser balik ke Browser 1 (Sierra Wellness). Post utama → reply Komen 1 → reply kepada Komen 1 dengan Komen 2. Kemas kini `posted` selepas setiap bahagian; gagal = berhenti, jangan post semula bahagian yang berjaya. Jangan bertembung dengan run FB Page (9:00/13:00/20:30) dalam Chrome yang sama — tunggu siap.

## Tech stack
HTML + CSS + vanilla JS dalam `index.html`. GitHub REST API. Hosting: GitHub Pages.

## Folder
```
index.html              # UI + logik
manifest.webmanifest    # PWA manifest
sw.js                   # service worker (network-first, tak cache api.github.com)
icons/                  # 192, 512, maskable, apple-touch
CLAUDE.md
```

## Peraturan dev
- DWIBAHASA (BM/EN) WAJIB: kamus `I.ms` / `I.en`; teks statik `data-i` / `data-ih` / `data-ip`; dinamik `t('kunci')`. Tambah kunci dalam KEDUA-DUA bahasa. Jangan namakan pemboleh ubah tempatan `t`.
- Nilai `status` disimpan dalam BM (stabil); paparan diterjemah melalui `t('st')`.
- Jangan tukar nama key localStorage atau struktur fail post tanpa migrasi.
- Setiap update: naikkan `VERSION` dalam `index.html` dan `sw.js` (`fg-vN`).

## Deployment
Push ke `main` → GitHub Pages (Settings → Pages → Deploy from branch `main` / root).
URL: https://sierrasky8m.github.io/fb-genqi-content/
Telefon: buka URL → Add to Home Screen / Install app.

### Token GitHub (sekali sahaja)
GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate:
- Repository access: Only select repositories → `fb-genqi-data`
- Permissions: Contents → Read and write
Tampal token dalam tab Tetapan app.

## Rekod tugasan
- 2026-12-14: Versi 46 / Shopee v20. Jana konten terus dengan Claude (Worker /gen) ganti Salin prompt ChatGPT. Fail: shopee/index.html, worker/src/gen.js, worker/src/index.js, worker/package.json, worker/package-lock.json, worker/.gitignore, worker/wrangler.toml, sw.js (fg-v46), index.html (VERSION), CLAUDE.md.
- 2026-12-14: Versi 45 / Shopee v19. Prompt ChatGPT: jawapan dalam SATU code block (butang Copy ChatGPT). Kotak Waktu/Jenis/Konten sama saiz (appearance:none, 44px). Fail: shopee/index.html, sw.js (fg-v45), index.html (VERSION), CLAUDE.md.
- 2026-12-14: Versi 44 / Shopee v18. Jenis konten SC/AW/CD/CV + butang Salin prompt ChatGPT dalam editor slot. Fail: shopee/index.html, sw.js (fg-v44), index.html (VERSION), CLAUDE.md.
- 2026-12-13: Versi 43 / Shopee v17. Rawak: Affiliate tak boleh bersebelahan. Fail: shopee/index.html, sw.js (fg-v43), index.html (VERSION), CLAUDE.md.
- 2026-12-13: Versi 42 / Shopee v16. Butang Rawak waktu & kedudukan Affiliate/Organik untuk 7 hari (day.layout). Fail: shopee/index.html, sw.js (fg-v42), index.html (VERSION), CLAUDE.md.
- 2026-12-13: Versi 41 / Shopee v15. Rancangan produk ikut Affiliate 1/2/3 (kedudukan), bukan waktu. Alih waktu slot tak lagi tinggalkan slot templat lama (day.skip). Fail: shopee/index.html, sw.js (fg-v41), index.html (VERSION), CLAUDE.md; data plan.json dimigrasi.
- 2026-12-13: Versi 40 / Shopee v14. Tukar waktu & jenis (Organik/Affiliate) slot: dalam editor slot (hari itu sahaja) dan templat harian di Tetapan (`shopee/slots.json`). Teks Cara post dikemas kini ke Worker. Fail: shopee/index.html, sw.js (fg-v40), index.html (VERSION), CLAUDE.md.
- 2026-12-13: Worker auto-post Threads + FB Page DEPLOY & DIUJI (uji01 Threads, uji02 Page berjaya). PLATFORMS="th" aktif mula slot 10:00. Task "Threads post 10:00", "Page post Ahad 20:00", "Post Ahad 13/12 (G)" dimatikan (FB group berhenti sementara — jimat token Claude sehingga Isnin 14/12 5 ptg). Fail: worker/src/index.js (testOne, PLATFORMS), worker/wrangler.toml, CLAUDE.md. Kemudian: semua task Page & "Shopee post" dimatikan; Setup Padu masuk Worker (THREADS2_TOKEN, endpoint /sp, /me); PLATFORMS="th,pg,sp" (13/12 ~10:05). JANGAN hidupkan semula rantai send_later Threads/Page/Shopee. Belum: report harian (tanya Faizal pilih cara); tukar ganti token GitHub (terdedah dalam gambar).
- 2026-12-12: Versi 39 / Shopee v13. Slot 07:00 jadi Organik (3 Affiliate + 6 Organik). Slot hari yang dah diisi kekal dengan jenis asal. Fail: shopee/index.html, sw.js (fg-v39), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 38 / Shopee v12. Buang slot 17:00 (9 post sehari); kiraan & teks ikut SLOTS (NA/NO). Fail: shopee/index.html, sw.js (fg-v38), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 37 / Shopee v11. Butang Salin link dipindah ke editor slot Affiliate (atas Simpan), tunjuk nama produk dirancang; dibuang dari rancangan mingguan. Fail: shopee/index.html, sw.js (fg-v37), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 36 / Shopee v10. Butang ⟳ Refresh di header sebelah BM/EN (update service worker + reload: versi app & data terkini). Fail: shopee/index.html, sw.js (fg-v36), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 35 / Shopee v9. Butang Salin dipindah dari senarai produk ke sebelah setiap slot dalam rancangan mingguan (aliran Faizal: pilih produk → Salin → ViralKaya). Fail: shopee/index.html, sw.js (fg-v35), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 34 / Shopee v8. Borang Ubah/+ Produk kini dalam bottom sheet (`#ed`, sama dengan editor slot) — skrol tak cukup untuk produk di bawah senarai. Fail: shopee/index.html, sw.js (fg-v34), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 33 / Shopee v7. Baiki: tekan Ubah/+ Produk kini skrol ke borang edit (dulu borang keluar di atas senarai, luar skrin). Fail: shopee/index.html, sw.js (fg-v33), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 32 / Shopee v6. Tajuk "Senarai produk (N)" tunjuk jumlah produk; tiada had bilangan produk (Faizal mahu unlimited). Fail: shopee/index.html, sw.js (fg-v32), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 31 / Shopee v5. Butang Salin (link produk) sebelah Ubah dalam senarai produk. Fail: shopee/index.html, sw.js (fg-v31), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 30 / Shopee v4. Tab Produk: senarai produk + rancangan produk mingguan untuk slot Affiliate. Fail: shopee/index.html, sw.js (fg-v30), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 29 / Shopee v3. Buang tab Tampal (Faizal isi slot dalam Jadual sahaja). Fail: shopee/index.html, sw.js (fg-v29), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 28 / Shopee v2. Teks "Cara Claude post" ikut profil Chrome khas Setup Padu (Browser 2). Fail: shopee/index.html, sw.js (fg-v28), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 27 / Shopee v1. App baru `shopee/` (jadual 7×10 slot, tampal + semak, editor slot). Fail: shopee/index.html, shopee/manifest.webmanifest, sw.js (fg-v27), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 26 / CRM v5. Medan Kawasan (dropdown, pilihan di Tetapan, tapis di Senarai & Hantar). Fail: crm/index.html, sw.js (fg-v26), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 25 / CRM v4. Baiki: ubah dalam Senarai kini kemas kini "Baru ditambah" & Hantar. Tambah medan Last conversation (dropdown, pilihan di Tetapan, tapis di Hantar). Fail: crm/index.html, sw.js (fg-v25), index.html (VERSION), CLAUDE.md.
- 2026-12-12: Versi 24. Connector Drive ditukar ke faizalanuarprimus@gmail.com; folder Video FB baru dicipta di situ (folder lama di HR Partner dibuang ke Trash). Fail: index.html, sw.js (fg-v24), CLAUDE.md.
- 2026-12-12: Versi 23. Folder video Drive dinamakan "Video FB" & dikongsi (editor) ke faizalanuarprimus@gmail.com; teks app dikemas kini. Fail: index.html, sw.js (fg-v23), CLAUDE.md.
- 2026-12-11: Versi 22. Media: video dipindah ke Google Drive (folder SIERRA WELLNESS - Video); upload app kini gambar sahaja; chip Video = butang buka folder Drive. Fail: index.html, sw.js (fg-v22), CLAUDE.md. Belum: 1 video .mov lama masih dalam media/ GitHub (disembunyi).
- 2026-12-11: Versi 21. Media: video tak boleh main di iPhone — blob dari GitHub tiada MIME; `blobUrl` kini set jenis ikut sambungan fail (mov→video/quicktime, mp4→video/mp4). Fail: index.html, sw.js (fg-v21), CLAUDE.md.
- 2026-12-11: Versi 20. Media: buang butang Simpan; tekan gambar untuk paparan penuh. Fail: index.html, sw.js (fg-v20), CLAUDE.md.
- 2026-12-11: Versi 19. Baiki tab Media: id input `mFile` bertembung dengan input gambar mesin di Tetapan → upload Media tersimpan sebagai gambar mesin (BIZ.img). Input Media kini `#mediaFile`. Fail: index.html, sw.js (fg-v19), CLAUDE.md.
- 2026-12-11: Versi 18. Tab Media (upload gambar/video ≤25MB ke media/, grid, main video, simpan, padam). Fungsi: loadM, renderM, blobUrl, readB64. Fail: index.html, sw.js (fg-v18), CLAUDE.md.
- 2026-12-11: Versi 17 / CRM v3. Tab Jawapan (library soalan + Salin), 14 jawapan awal dari website. Fail: crm/index.html, sw.js (fg-v17), index.html (VERSION), CLAUDE.md.
- 2026-12-11: Versi 16 / CRM v2. CRM diringkaskan: tambah (nombor, nama, sumber Threads/FB/Referral) sahaja; template mesej boleh dicipta sendiri (templates.json); buang parser chat, status, sesi, kawasan. Fail: crm/index.html, sw.js (fg-v16), index.html (VERSION), CLAUDE.md.
- 2026-12-11: Versi 15. App Pelanggan baru `crm/` (index.html, manifest.webmanifest): tampal dari WhatsApp, senarai, hantar reminder/promo giliran wa.me. sw.js (fg-v15) cache crm. Belum: ikon khas CRM.
- 2026-12-11: Versi 14. `threadsPrompt`: 12 fakta teknologi GenQi (BES, 30/60Hz, 3 saluran, 4 daya, 8 teknik tanpa jarum, paten, ginseng) + arahan Awareness terperinci. Fail: index.html, sw.js (fg-v14), CLAUDE.md.
- 2026-12-11: Versi 13. `threadsPrompt` ikut struktur 4 konten × 2 sesi (Social/Awareness/Consideration/Conversion; sesi 2 dalam bentuk soalan). Fail: index.html, sw.js (fg-v13), CLAUDE.md.
- 2026-12-11: Versi 12. `threadsPrompt` diperketat: 1–2 ayat ≤150 aksara, wajib hook, gaya manusia, contoh gaya. Jadual Threads tukar ke rantai send_later. Fail: index.html, sw.js (fg-v12), CLAUDE.md.
- 2026-12-11: Versi 11. Suis platform Facebook/Threads (macam suis bahasa) — paparan FB kembali seperti v9, Threads dalam paparan sendiri (prompt, pratonton tanpa poster, senarai, jadual). Fail: index.html, sw.js (fg-v11), CLAUDE.md.
- 2026-12-11: Versi 10. Threads: butang `threadsPrompt`, chip Threads + `thSum` dalam Senarai, `fixDates` abaikan THREADS. Fail: index.html, sw.js (fg-v10), CLAUDE.md. Scheduled task Threads 8x sehari dicipta.
- 2026-12-11: Versi 9. `posterPrompt`: wajib poster BARU (ChatGPT guna semula poster sebelum dalam chat sama), tajuk ikut Jenis konten, isi ikut post. Fail: index.html, sw.js (fg-v9), CLAUDE.md.
- 2026-12-11: Versi 8. Logo rasmi dalam Tetapan (`BIZ.logo`); semua prompt (mingguan, isi page, poster) wajib guna logo rasmi yang dilampir (ChatGPT sebelum ini reka logo "S" sendiri). Fail: index.html, sw.js (fg-v8), CLAUDE.md.
- 2026-12-11: Versi 7. Butang `Salin prompt 9 post isi page` (`pageFillPrompt`, Kumpulan=PAGE, 3 sehari mula esok); `fixDates` abaikan baris PAGE. Aliran harian: post di page dulu, baru group. Fail: index.html, sw.js (fg-v7), CLAUDE.md.
- 2026-12-11: Versi 6. `fixDates` guna `p.day` (Isnin–Ahad) jika ada, bukan urutan — kad boleh dibuang tanpa tarikh lari. Fail: index.html, sw.js (fg-v6), CLAUDE.md.
- 2026-12-11: Versi 5. Buang Web Share (app hang di iPhone) → salin ke clipboard sahaja; gambar mesin dilampir sekali dengan prompt mingguan, prompt poster rujuk chat sama; `fixDates()` betulkan tarikh/hari ikut tarikh Isnin (juga bila tarikh ditukar & semasa buka app). Fail: index.html, sw.js (fg-v5), CLAUDE.md.
- 2026-12-11: Versi 4. Semak kini GANTI pratonton lama (bukan tambah) — elak post berganda bila tampal 2 kali. Fail: index.html (bParse), sw.js (fg-v4), CLAUDE.md.
- 2026-12-11: Versi 3. Jadual 7 hari (tambah Sabtu F, Ahad G; D tanpa Putrajaya/Nilai). Ubah SLOTS & weeklyPrompt. Fail: index.html, sw.js (fg-v3), CLAUDE.md.
- 2026-12-11: Versi 2. Prompt ChatGPT dalam app: kad Langkah 1 (prompt konten mingguan), butang Buat poster setiap kad (prompt poster + gambar mesin), Tetapan Maklumat bisnes (WhatsApp, website, gambar mesin). Fungsi: weeklyPrompt, posterPrompt, toChatGPT, copySync, renderBiz. Fail: index.html, sw.js (fg-v2), CLAUDE.md.
- 2026-12-11: Versi 1. Fail: index.html, manifest.webmanifest, sw.js, icons/*, CLAUDE.md. Tab Tampal (parse jadual + poster + hantar), Senarai (status, padam post Belum), Tetapan (token, uji sambungan, jadual slot). Repo fb-genqi-content (public) & fb-genqi-data (private, folder posts/ posters/) dicipta; GitHub Pages aktif. Belum: Faizal buat token fine-grained & masukkan dalam Tetapan.
