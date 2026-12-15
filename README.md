# YTMusic Video New Tab

Tab video yang latarnya **berubah otomatis mengikuti lagu yang sedang diputar di YouTube Music**. Kalau lagunya adalah lagu opening/ending anime, latar akan memutar klip OP/ED-nya — misalnya memutar *Yukitoki* dari yanaginagi, latar berubah menjadi **Oregairu OP1**.

Tidak perlu mengimpor video secara manual: lagu dicocokkan dengan basis data [AnimeThemes](https://animethemes.moe) lewat API [themes.moe](https://themes.moe), lalu klipnya di-stream langsung.

Halaman ini dibuka sebagai **tab biasa dari ikon ekstensi** di toolbar, bukan dengan mengganti halaman tab baru Chrome. Dengan begitu halaman tidak lagi terpotong footer tab baru bawaan Chrome 158+.

![Tampilan halaman video](docs/screenshot.png)

## Fitur

- **Otomatis**: membaca lagu dari Media Session YouTube Music (judul, artis, artwork, status putar) — tanpa login, tanpa API key.
- **Pencocokan pintar**: judul lagu **dan** nama artis dicocokkan secara fuzzy lalu digabung (tahan typo, urutan nama terbalik seperti `yanaginagi` ↔ `Nagi Yanagi`, nama ganda `LiSA & YOASOBI` / `feat.`, suffix `- TV Size`, dll).
- **Crossfade**: pergantian lagu memudar mulus ke klip baru; kalau klip gagal dimuat, dicoba kandidat berikutnya.
- **Sinkron pause**: video ikut berhenti saat musik dijeda.
- **Pencarian manual**: cari anime/artis lalu pilih OP/ED tertentu; pilihan disimpan per lagu.
- **Layar penuh**: tekan `F` atau tombol layar penuh; aktifkan opsi layar penuh otomatis untuk membuka jendela langsung penuh dari ikon toolbar.
- **Tanpa tema?** Latar memakai artwork lagu yang diburamkan, jadi tetap enak dilihat.
- **Pengaturan**: on/off video, redup, blur, fit layar, jam, layar penuh, serta hapus cache.
- **Hemat & privat**: tidak ada server milik proyek ini; hanya permintaan ke `themes.moe`. Hasil pencocokan di-cache lokal.
- **Satu tab pemutar**: klik ikon lagi akan memfokuskan tab yang sudah terbuka, bukan menumpuk tab baru.

![Panel pencarian manual](docs/screenshot-search.png)

## Pemasangan

1. Buka `chrome://extensions` (Chrome), `edge://extensions` (Edge), atau `brave://extensions` (Brave).
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked**, pilih folder proyek ini (`D:\VSC\ytmusic-video-newtab`).
4. Sematkan ikon ekstensi: klik ikon puzzle di toolbar → **Pin** di samping *YTMusic Video New Tab*.
5. Buka `music.youtube.com`, lalu **muat ulang tab YouTube Music** sekali jika tab itu sudah terbuka sebelum ekstensi dipasang.
6. Putar lagu, lalu klik ikon ekstensi untuk membuka halaman video.

## Cara pakai

| Aksi | Cara |
| --- | --- |
| Buka halaman video | Klik ikon ekstensi di toolbar |
| Ganti tema manual | Tombol kaca pembesar / tekan `S` |
| Sembunyikan video | Ikon mata / tekan `V` |
| Blur cepat | Tekan `B` |
| Layar penuh | Tombol layar penuh / tekan `F` |
| Pengaturan | Ikon slider di kanan atas |
| Kembali ke otomatis | Badge “Dipilih manual · otomatis” atau tombol di pengaturan |

Pencarian manual mencari berdasarkan **judul anime** atau **nama artis** (basis data themes.moe tidak menyediakan pencarian judul lagu). Contoh: `Yahari Ore no Seishun` atau `Nagi Yanagi`.

### Kenapa tidak mengganti tab baru?

Chrome 158 menambahkan footer bawaan di halaman tab baru (nama ekstensi + tombol **Customize Chrome**). Footer itu adalah UI browser dan tidak bisa dihilangkan oleh halaman. Karena itu ekstensi ini tidak memakai `chrome_url_overrides.newtab`; halaman dibuka sebagai tab biasa dari ikon toolbar, sehingga footer tersebut tidak muncul.

Konsekuensinya, `Ctrl+T` tetap membuka halaman tab baru bawaan Chrome. Gunakan ikon ekstensi (atau sematkan ikonnya) untuk membuka halaman video ini. Aktifkan **Layar penuh saat dibuka** di pengaturan bila ingin jendela langsung penuh setiap kali dibuka dari ikon.

## Cara kerja

```
music.youtube.com                    service worker                 halaman video
┌──────────────────┐   YTM_STATE   ┌────────────────────┐  RESOLVE  ┌──────────────┐
│ content script   │ ────────────► │ state + cache      │ ◄──────── │ HUD + video  │
│ (Media Session)  │ ◄──────────── │ themes.moe matcher │ ────────► │ crossfade    │
└──────────────────┘   GET_TRACK   └────────────────────┘  matches  └──────────────┘
```

1. **Content script** di `music.youtube.com` membaca `navigator.mediaSession.metadata` + elemen `<video>` (fallback: scraping player bar), lalu mengirim state ke service worker.
2. **Service worker** menyimpan state, memasang cache, dan melakukan pencocokan:
   - ambil indeks artis (`GET /api/artists`, di-cache 7 hari) lalu cari hingga 3 kandidat terdekat,
   - kandidat mencakup nama ganda (`LiSA & YOASOBI`, `feat.`, `×`) dan bagian Latin dari nama campuran seperti `TK from 凛として時雨`,
   - ambil tema tiap kandidat (`GET /api/artists/{id}`),
   - pilih tema dengan skor gabungan judul + artis (Dice + token, ambang adaptif); artis yang sangat mirip diprioritaskan supaya judul pendek yang sama tidak salah anime.
3. **Halaman video** meminta state secara berkala (tahan terhadap timer throttling di tab background), menampilkan info lagu, dan memutar video klip hasil pencocokan dengan dua elemen `<video>` untuk crossfade.

Karena timer di tab background bisa di-throttle Chrome, halaman video memancing state lewat service worker (`tabs.sendMessage`) sehingga lagu tetap terdeteksi walau tab YouTube Music tidak aktif.

## Batasan yang perlu diketahui

- **Hanya lagu anime** yang ada di AnimeThemes. Lagu non-anime akan menampilkan artwork yang diburamkan (bukan video).
- Judul/artis lagu perlu cukup mirip dengan data AnimeThemes. Lagu dengan judul terjemahan yang sangat berbeda, atau nama artis yang seluruhnya memakai aksara Jepang tanpa bagian Latin, bisa tidak cocok; gunakan pencarian manual.
- Video di-stream dari `v.animethemes.moe` dan **bisa berukuran besar** (puluhan MB per klip). Matikan “Video latar” jika kuota terbatas.
- Tidak memutar audio klip (selalu mute) supaya tidak bertabrakan dengan musik.
- Butuh koneksi internet dan tab YouTube Music yang terbuka.
- Tidak mengganti halaman tab baru; buka lewat ikon ekstensi.
- Dibuat untuk browser berbasis Chromium (Manifest V3). Firefox butuh penyesuaian manifest.

## Pengembangan

```bash
npm run check    # validasi manifest + sintaks
npm run icons    # buat ulang ikon PNG
npm run preview  # pratinjau UI tanpa memasang ekstensi
```

`npm run preview` menjalankan server statis; buka `http://localhost:4173/newtab.html?preview=1`. Mode ini memakai data contoh (tanpa `chrome.*` API). Parameter tambahan:

- `?track=0..5` — pilih contoh lagu
- `?still` — hentikan rotasi lagu contoh
- `?idle` — tampilkan keadaan tanpa YouTube Music
- `?panel=search` / `?panel=settings` — buka panel

### Struktur

```
manifest.json
newtab.html          halaman pemutar (dibuka dari ikon toolbar)
src/background.js   service worker: state, cache, buka halaman
src/content.js      pembaca Media Session di music.youtube.com
src/matcher.js      normalisasi + pencocokan + klien themes.moe
src/newtab.js       UI halaman video (video, crossfade, HUD, panel)
src/newtab.css
src/api.js          adapter chrome.runtime ↔ mode preview
src/preview.js      data contoh untuk mode preview
src/settings.js     pengaturan bawaan
icons/              ikon PNG (dibuat oleh scripts/make-icons.js)
docs/               tangkapan layar
```

## Kredit & lisensi

- Data tema & klip video: [AnimeThemes](https://animethemes.moe) melalui [themes.moe](https://themes.moe). Semua hak klip tetap milik pemegang haknya; ekstensi ini hanya menautkan/men-stream, tidak menyalin atau meng-host video.
- Kode proyek ini bebas dipakai dan dimodifikasi untuk keperluan pribadi.
