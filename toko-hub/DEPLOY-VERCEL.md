# Memasang Toko Hub di Vercel

Toko Hub di folder ini sudah disusun ulang untuk Vercel: tidak ada lagi file database/kunci di disk, tidak ada keadaan di memori proses, dan tidak ada proses yang berjalan terus. Rinciannya:

| Dulu (server biasa) | Sekarang (Vercel) |
|---|---|
| SQLite di `data/tokohub.db` | **Postgres** (Neon lewat Vercel Marketplace), alamatnya di `DATABASE_URL` |
| Kunci enkripsi di `data/.key` | **`APP_SECRET`** (Environment Variable); kunci sesi & pengaburan pembeli diturunkan darinya |
| `server.js` berjalan terus | Fungsi `api/index.js` (semua `/api/*`, `/auth/*`); file statis `public/` dilayani CDN |
| `setInterval` untuk sinkron | **Jadwal Vercel** (`schedules` di `vercel.json`) memanggil fungsi privat `api/cron-sync.js` tiap jam |
| Pembatas login, state OAuth, log koneksi, kunci sinkron di memori | Semuanya di tabel database (berlaku untuk semua instance) |
| Unggah Excel sampai 40 MB dalam satu permintaan | Dipecah otomatis jadi potongan 3 MB (batas badan permintaan Vercel **4,5 MB**), digabung di server |

> **Penting:** repositori ini juga berisi dasbor HTML lain (di akar). Toko Hub harus dipasang sebagai **proyek Vercel terpisah** dengan **Root Directory `toko-hub`**, supaya tidak mengganggu situs yang sudah ada. File `.vercelignore` di akar repositori dimaksudkan agar folder `toko-hub/` tidak ikut terpublikasi oleh proyek yang lama. **Belum terverifikasi** untuk deploy lewat Git: setelah perubahan ini masuk ke cabang utama, buka `https://<domain-situs-lama>/toko-hub/package.json`; harus 404. Jika file terunduh, jangan lanjutkan sebelum diperbaiki.

## Langkah pasang (sekitar 10 menit)

1. **Siapkan dua nilai rahasia** (simpan di pengelola kata sandi):
   - `APP_SECRET`: jalankan `openssl rand -hex 32` (64 karakter heksadesimal). **Jangan diganti setelah dipakai**: token toko yang sudah tersimpan jadi tidak terbaca dan semua orang keluar.
   - `APP_PASSWORD`: kode pengaturan awal pilihan Anda. Dipakai **sekali** untuk membuat akun Pemilik pertama.
2. **Buat proyek di Vercel**: *Add New → Project* → pilih repositori ini → **Root Directory: `toko-hub`** → Framework Preset: **Other** (build dan output sudah diatur di `vercel.json`). Di bagian *Environment Variables* isi `APP_SECRET` dan `APP_PASSWORD`, lalu *Deploy*.
3. **Tambahkan database**: di proyek itu buka tab **Storage → Create Database → Neon (Postgres)**, hubungkan ke proyek. Variabel `DATABASE_URL` terisi otomatis. Lalu **Redeploy** (Deployments → ⋯ → Redeploy).
   - Hubungkan ke lingkungan **Production saja**, atau beri Preview cabang Neon sendiri. Kalau tidak, deployment pratinjau akan memakai database produksi.
   - Letakkan fungsi di wilayah yang sama dengan database Anda (Settings → Functions → Region) supaya tiap kueri cepat.
4. **Buka alamat proyek**. Halaman *Pengaturan awal* meminta kode: isi `APP_PASSWORD`. Buat akun Pemilik, aktifkan verifikasi 2 langkah, dan ikuti *Panduan mulai* di halaman Ringkasan. Aplikasi berisi data contoh sampai Anda menghapusnya (menu Toko).
5. **(Untuk login toko TikTok/Shopee)** isi `BASE_URL` dengan alamat yang akan didaftarkan (mis. domain sendiri `https://toko.namaanda.com`), isi kunci marketplace (lihat tabel di bawah), *Redeploy*, lalu daftarkan `BASE_URL/auth/tiktok/callback` dan `BASE_URL/auth/shopee/callback` di portal masing-masing. Tanpa `BASE_URL`, alamat bawaan adalah domain produksi proyek.

Kalau salah satu variabel wajib belum diisi, aplikasi tidak diam: halaman menampilkan pesan yang menyebut **nama** variabelnya (tidak pernah nilainya).

## Variabel lingkungan

| Variabel | Wajib | Isi |
|---|---|---|
| `DATABASE_URL` | ya | Terisi otomatis oleh integrasi Neon. (`POSTGRES_URL` juga dikenali.) |
| `APP_SECRET` | ya | 64 karakter heksadesimal. Jangan diganti setelah dipakai. |
| `APP_PASSWORD` | ya (di Vercel) | Kode pengaturan awal, sekali pakai. |
| `BASE_URL` | untuk login toko | Alamat publik `https://...` yang didaftarkan di TikTok/Shopee. |
| `TIKTOK_APP_KEY`, `TIKTOK_APP_SECRET`, `TIKTOK_SERVICE_ID` | untuk TikTok | Dari Partner Center. |
| `SHOPEE_PARTNER_ID`, `SHOPEE_PARTNER_KEY`, `SHOPEE_HOST` | untuk Shopee | Dari Shopee Open Platform (`SHOPEE_HOST` opsional, untuk sandbox). |
| `ALLOWED_IPS` | opsional | Membatasi **API** ke IP tertentu. Halaman statis tetap terbuka; untuk pembatasan penuh pakai Vercel Firewall. |
| `TRUST_PROXY_HOPS` | opsional | Otomatis 1 di Vercel. |

## Sinkron terjadwal

`vercel.json` mendefinisikan jadwal `sync-toko` (`0 * * * *`, tiap jam) yang memanggil fungsi privat `api/cron-sync.js` (tidak punya alamat publik, hanya penjadwal Vercel yang bisa memanggil). Fungsi itu menyinkronkan semua toko lalu membersihkan data sementara (batas login lama, state OAuth, potongan unggahan). Aman jika jalan ganda: kunci pinjaman di database mencegah tumpang tindih.
- Lihat/jalankan manual di dashboard: proyek → **Schedules**.
- Jadwal Vercel masih **beta**. Pada paket Hobby, selang terpendek 15 menit (jam tayang digeser acak sampai 15 menit). Tombol *Sinkronkan semua* di menu Toko tetap tersedia kapan saja.
- Satu permintaan fungsi dibatasi **300 detik** (paket Hobby). Sinkron berjalan toko demi toko dan tiap toko disimpan sendiri-sendiri, jadi jika satu putaran terpotong, toko yang sudah selesai tetap tersimpan.

## Pesanan realtime (Ringkasan) dan webhook TikTok

Di atas halaman Ringkasan ada panel **Pesanan realtime**: jumlah dan omzet hari ini, hitungan per status, dan 15 pesanan terbaru. Halaman membaca database tiap 8 detik; pesanan baru disorot sebentar.

Pesanan baru masuk ke database lewat dua jalur:

1. **Webhook TikTok (hitungan detik).** Daftarkan alamat `BASE_URL/api/webhook/tiktok` di Partner Center (pengaturan Webhook pada aplikasi Anda; nama menu bisa berbeda) untuk kejadian perubahan status pesanan. Alamat ini publik karena dipanggil server TikTok. Isi webhook **tidak dipercaya**: ia hanya isyarat "ada yang berubah", lalu aplikasi mengambil ulang pesanan 3 hari terakhir dari API TikTok memakai token toko. Webhook palsu tidak bisa menyuntikkan pesanan. Penyegaran dibatasi kira-kira sekali per 15 detik; banyak webhook sekaligus digabung jadi satu penyegaran susulan.
2. **Cadangan tanpa webhook (±1 menit).** Selama Ringkasan terbuka dan tidak ada penyegaran selama semenit, halaman ikut memicu penyegaran. Jadi panel tetap hidup walau webhook belum diatur.

Catatan:
- Tanda tangan webhook (header `Authorization`) saat ini hanya **dicatat** (cocok/beda), belum dipakai untuk menolak, karena skemanya belum diverifikasi dengan webhook asli. Pengaman utamanya adalah isi webhook tidak dipercaya.
- Jika `ALLOWED_IPS` diisi, webhook TikTok ikut terblokir; untuk pembatasan IP pakai Vercel Firewall.
- Skema database naik ke versi 2 (kolom `orders.ordered_at`, waktu pesanan dibuat). Migrasi berjalan otomatis saat permintaan pertama; pesanan lama terisi `ordered_at` pada penyegaran berikutnya.
- Log sinkron kini mencatat jumlah halaman dan `total_count` dari TikTok. Jika jumlah pesanan terambil beda dari `total_count`, selisihnya terlihat di Toko → Catatan koneksi.

## Kreator & komisi otomatis dari TikTok

Tiap sinkron TikTok juga menarik **pesanan afiliasi** (`POST /affiliate_seller/202410/orders/search`, terverifikasi di toko nyata) lalu mengisi `orders.creator_id` dan `orders.commission`, tabel yang sama dengan impor afiliasi manual, sehingga laporan Kreator terisi sendiri.

- Syarat: izin Affiliate (mis. *Read Seller Affiliate Collaboration*) aktif di aplikasi Partner Center dan toko sudah diotorisasi ulang sesudah izin ditambahkan.
- Kreator dibuat dari `creator_username` (status *aktif*). Kreator yang sudah dicatat manual dicocokkan lewat handle (huruf besar-kecil dan "@" diabaikan).
- Komisi = komisi aktual bila sudah dibayar, kalau belum perkiraannya. Pesanan berkreator ganda dikaitkan ke kreator berkomisi terbesar.
- **Komisi iklan toko** (`*_paid_shop_ads_commission`) disimpan terpisah di `orders.commission_ads` dan ikut dihitung sebagai biaya kreator (komisi = komisi biasa + iklan toko). Dasarnya pemeriksaan di toko nyata (60 hari, 3.241 pesanan afiliasi): pada 971 pesanan yang sudah cair, biaya afiliasi di laporan pencairan TikTok = komisi biasa + komisi iklan toko, dan pada 1.334 pesanan lain = komisi biasa saja (pesanan tanpa komisi iklan). Untuk pesanan yang belum cair, estimasi untung memakai kedua komisi itu. Kenaikan skema ke versi 9 menghapus penanda "riwayat penuh sudah ditarik" satu kali, jadi sinkron afiliasi berikutnya menarik ulang seluruh riwayat untuk mengisi kolom baru ini.
- Pemeriksa akurasi (hanya angka, mati bawaan): `POST /api/diag/kreator-akurasi` (butuh `DIAG_TOKEN`) membandingkan pesanan afiliasi TikTok, database, dan angka halaman Kreator.
- Sinkron afiliasi pertama menarik 400 hari (riwayat penuh), berikutnya 35 hari. Kegagalannya hanya dicatat di Toko → Catatan koneksi; toko tidak ditandai bermasalah.
- Yang belum diketahui dari API dan dibuat adaptif lalu dicatat di Catatan koneksi: urutan hasil, filter tanggal, batas `page_size`.
- Tombol **Toko → Uji koneksi kreator & afiliasi TikTok (diagnostik)** menampilkan bentuk respons (tanpa nilai) bila perlu menelusuri masalah.
- Belum ada: pencarian kreator baru di marketplace (semua versi yang dicoba ditolak "Invalid API version"), dan iklan TikTok (butuh TikTok Marketing API terpisah).

## Pesanan harian dan Analisa harian

**Pesanan** (menu Ringkasan → Pesanan) menampilkan satu hari: status (belum dibayar / belum diproses / diproses-dikirim / dibatalkan beserta pihak dan alasan), omzet, dan untung/rugi per pesanan. Klik baris untuk rincian biaya.

- Untung per pesanan = uang cair (settlement TikTok, sudah dipotong semua biaya) − modal (HPP) − alokasi iklan. API TikTok **tidak memberi biaya sebelum pesanan cair**, jadi pesanan yang belum cair diestimasi dari rata-rata 60 hari pesanan cair (persen biaya di luar ongkir dan komisi kreator, ongkir rata-rata, dan komisi kreator yang diketahui). Ditandai "estimasi" di layar; butuh minimal 20 pesanan cair.
- Tanpa modal (HPP) untung tidak dihitung (tidak ditebak). Nama produk berformat "Judul etalase · Varian"; modal diisi per judul + varian di menu Toko.
- Pembeli disamarkan dengan HMAC satu arah (kunci dari `APP_SECRET`); ID pembeli asli tidak disimpan. Deteksi pembeli repeat hanya dari data yang tersimpan (sinkron 35-90 hari + impor Shopee).
- Iklan belum dipisahkan dari pesanan organik (menunggu fitur Iklan); asal pesanan hanya membedakan kreator (afiliator) dan lainnya.

**Analisa harian** (hari ini, kemarin, 7 hari, 30 hari, 3 bulan): GMV, pesanan, pembeli, pengunjung, tayangan, CTR, dan konversi diambil langsung dari analitik TikTok (`/analytics/202405/shop/performance`, tabel `shop_daily`) agar sama dengan Seller Center; omzet bersih, biaya, modal, dan untung dari pesanan dengan rumus yang sama seperti halaman Pesanan. Analitik hari berjalan biasanya belum terbit (tertunda sekitar sehari): hari itu ditandai dan tidak ikut grafik; perubahan dibanding periode sebelumnya memakai rata-rata per hari bila jumlah hari beranalitik berbeda. Butuh izin Analytics di aplikasi TikTok.

GMV TikTok dan omzet bersih di aplikasi bisa berbeda (omzet bersih dihitung setelah semua diskon dan tanpa pesanan batal); di toko pertama yang diuji selisihnya 10-25%.

## Definisi pesanan (sama di semua halaman) dan pengecekan ke TikTok

Satu definisi **penjualan**: pesanan yang bukan sampel, bukan dibatalkan, dan bukan belum dibayar (memakai status asli TikTok, `pstatus`). Ringkasan, Pesanan, Realtime, Analisa, Kreator, dan Iklan semuanya memakai definisi ini, jadi angkanya sama. Halaman **Pesanan** menampilkan rincian yang menjelaskan semua angka: *pesanan di TikTok − dibatalkan − belum dibayar − sampel = terjual*, beserta jumlah per status asli TikTok. Jumlah "pesanan di TikTok" itu sama dengan yang tampil di Seller Center (Kelola Pesanan) untuk tanggal yang sama.

- **Omzet** = harga barang setelah diskon penjual (`sub_total`), tanpa ongkir dan biaya pembeli. **GMV** di Analisa adalah angka analitik TikTok sendiri dan memakai definisi TikTok (nilainya biasanya lebih besar dari omzet, dan jumlah "pesanan" di analitik TikTok juga bisa berbeda dari jumlah di daftar pesanan).
- Tombol **Cek langsung ke TikTok** (pemilik/admin) mengambil ulang pesanan hari yang dipilih dari TikTok, membandingkan jumlah dan status dengan database, memperbaiki selisih, dan menampilkan hasilnya. Dibatasi satu pengecekan per 15 detik.
- Pada 6 hari yang dibandingkan langsung ke TikTok (2026-11-01 sampai 2026-12-02), jumlah, status, dan nilai pesanan di database **sama persis** dengan TikTok.
- Perkiraan "belum cair" = nilai barang × rasio pencairan nyata 60 hari terakhir; kosong bila belum ada ≥ 20 pesanan cair (dulu memakai tebakan 90%).

## Keamanan

- Header di semua respons (`lib/security.js`, dicocokkan dengan `vercel.json` oleh tes): CSP ketat (`default-src 'none'`, tanpa skrip/gaya sebaris, tanpa sumber luar, tidak bisa dibingkai, tanpa `<base>`/`<object>`), HSTS, Permissions-Policy, COOP/CORP, `X-Content-Type-Options`, `X-Frame-Options`, `noindex`.
- Permintaan ubah-data yang ditandai peramban sebagai lintas-situs (`Sec-Fetch-Site`) atau berasal dari Origin lain ditolak; cookie sesi `HttpOnly`, `SameSite=Lax`, `Secure` di HTTPS.
- Semua rute butuh login dan izin sesuai peran (rute tidak dikenal = paling ketat); rute diagnostik tidak ada kecuali `DIAG_TOKEN` diisi. Dependensi: `npm audit` bersih (override `zod`).
- Webhook TikTok **wajib bertanda tangan** (HMAC-SHA256 dengan app secret atas app key + isi, header `Authorization`; terverifikasi pada lalu lintas nyata). Yang tanpa/salah tanda tangan diabaikan (tetap dijawab 200). Isinya pun tidak dipercaya: ia hanya isyarat "ada yang berubah", dan data diambil ulang dari API TikTok memakai token toko.

## Laporan harian / mingguan / bulanan

Menu **Laporan** merangkum semua aspek dalam satu halaman untuk periode yang Anda pilih: **Harian** (satu tanggal bebas, mis. tanggal 1 atau 20 Oktober), **Mingguan** (Senin-Minggu yang memuat tanggal itu), atau **Bulanan** (satu bulan penuh). Tombol panah menggeser periode, ada pintasan (Hari ini, Kemarin, Tgl 1 bulan ini, Minggu ini/lalu, Bulan ini/lalu), dan bisa disaring per marketplace/toko. Tersedia cetak/PDF dan unduh CSV (tren, produk terlaris, pembeli baru vs lama).

- **Angka** memakai definisi yang sama dengan Pesanan, Ringkasan, dan Analisa (penjualan = bukan sampel, bukan batal, bukan belum dibayar) dan dibandingkan dengan periode sebelumnya; periode yang masih berjalan dibandingkan pada jumlah hari yang sama.
- **Pembeli baru vs lama**: pembeli *baru* = pesanan terjual pertamanya jatuh di periode itu; *lama* = sudah pernah membeli sebelum periode dimulai. Ditampilkan sebagai persen pesanan, omzet, dan jumlah pembeli, plus seberapa sering mereka membeli. Hanya dari riwayat pesanan yang tersimpan (sejak sinkron pertama), jadi di awal data pembeli lama bisa terlihat "baru" (halaman memberi penanda). Identitas pembeli hanya kode acak satu arah; nama tidak disimpan. Halaman Pesanan memakai definisi yang sama.
- Isi lain: kesimpulan otomatis (kalimat dari angka, bukan AI), tren per jam/hari dengan garis periode pembanding, ke mana omzet pergi (biaya, modal, iklan, untung), status & alasan pembatalan, produk terlaris (dengan kontribusi), asal pesanan (kreator vs lainnya), iklan (ROAS), jam sibuk, dan statistik TikTok.
- **Hari ini**: tempo dibanding kemarin pada jam yang sama. **Bulanan**: proyeksi akhir bulan (estimasi kasar: rata-rata harian berjalan × jumlah hari) dan **target omzet bulanan** (diatur di halaman Laporan oleh peran yang boleh mengubah data) dengan kemajuan dan kebutuhan per hari.
- **Ringkasan** juga menampilkan *Belum dikirim* (umur pesanan yang menunggu diserahkan ke kurir) dan *Stok diperkirakan habis* (stok ÷ rata-rata terjual per hari selama 14 hari; estimasi).

## Kreator: laporan, video, kampanye, reward, alat

Menu **Kreator** punya sembilan tab:

- **Laporan**: mingguan (Senin–Minggu) atau bulanan, dibandingkan dengan periode sebelumnya (bila periode berjalan, dibandingkan dengan jumlah hari yang sama). Memuat omzet, komisi, untung, kreator teratas, yang naik/turun, video teratas, progres kerja sama, dan **saran**. Saran dibuat dari **aturan tetap** atas data tokomu (bukan AI); tiap saran menyebut angka dasarnya. Tombol cetak menyimpan PDF.
- **Tugas**: daftar kreator yang perlu dihubungi **hari ini**, dengan draf pesan WhatsApp siap kirim. Dibuat dari aturan tetap (bukan AI) dan ambangnya tertulis di layar: sampel belum diposting ≥ 7 hari (diulang tiap 3 hari setelah dihubungi), jadwal follow-up yang jatuh tempo, calon/kreator yang sudah dihubungi tetapi ≥ 7 hari tanpa kontak. Tombol **Hubungi** membuka draf yang bisa diedit (atau diganti template Broadcast), lalu **Salin** atau **Buka WhatsApp** (tautan wa.me; nomor 08… dinormalkan ke 62…). **Aplikasi tidak mengirim pesan sendiri**: kamu menekan kirim di WhatsApp. Setelah terkirim, tekan **Sudah dihubungi** (calon otomatis menjadi "dihubungi", jadwal berikutnya 3/7/14/30 hari atau tanpa jadwal, riwayat singkat tersimpan). Follow-up juga bisa dijadwalkan untuk kreator mana saja. Skema versi 11 menambah kolom `next_follow`, `follow_note` dan tabel `creator_contacts`; tidak ada data yang dihapus.
- **Kreator**: daftar, status kerja sama, jenis (KOL / afiliasi / UGC), tarif per video, alamat kirim sampel. Kelompok nano/mikro/makro/mega dihitung dari pengikut (pembagian umum, bukan standar TikTok). TikTok hanya memberi nama pengguna kreator dari pesanan afiliasi, **bukan jumlah pengikutnya**; isi lewat tombol **Impor profil** (CSV dengan kolom akun, pengikut, jenis, bidang, whatsapp, tarif, alamat, profil) atau ubah satu per satu.
- **Video**: omzet/pesanan per video (pesanan afiliasi dicocokkan lewat id konten) bersama tayangan, CTR, dan keterlibatan dari analitik TikTok (30 hari terakhir saat sinkron). Keterlibatan butuh satu panggilan per video, jadi diambil bertahap (40 video per sinkron, GMV terbesar dulu).
- **Iklan** (hanya peran dengan izin keuangan): data iklan video dari file *Creatives video data* TikTok Ads (diimpor di halaman Iklan) dikelompokkan **per akun kreator** (nama akun di file dicocokkan dengan handle kreator, huruf besar-kecil dan "@" diabaikan). Tiap akun: jumlah video, biaya, omzet iklan, pesanan, ROAS, titik impas, dan penilaian (*Layak ditambah / Rata-rata / Di bawah rata-rata / Rugi / Boros / Data sedikit*). Penilaian memakai ambang tetap yang tertulis di halaman (biaya minimal Rp 10.000, 50 klik, 10 pesanan untuk vonis), **bukan AI**. Akun yang belum ada di database kreator bisa langsung didaftarkan dengan tombol *Daftarkan*. Kolom komisi dan omzet afiliasi hanya terisi untuk akun yang sudah terdaftar dan hanya bila nama file memuat periode; bila pesanan afiliasi di database baru tersimpan setelah awal periode, halaman memberi peringatan bahwa angkanya hanya sebagian. **Omzet iklan (atribusi TikTok Ads) dan omzet afiliasi bisa memuat pesanan yang sama, jadi jangan dijumlahkan.**
- **Kampanye**: kelompok kreator + tanggal + fee + target + anggaran. Penjualan = pesanan afiliasi kreator kampanye pada tanggal kampanye (semua produk). Biaya = fee + modal sampel + ongkir + komisi; ROAS = omzet ÷ biaya; untung bersih = untung (rumus yang sama dengan halaman Pesanan) − fee − sampel. Ada laporan keberhasilan, peringatan kreator yang ada di dua kampanye yang beririsan (penjualannya bisa terhitung dua kali), dan ekspor CSV (kreator, pesanan, posting).
- **Sampel**: ditambah ongkir kirim dan kampanye.
- **Reward**: aturan tingkat omzet (bonus tetap + persen), bonus per video yang berjualan, syarat minimal video, batas maksimal; hitungan per bulan. Aturan awalnya **kosong** (kamu yang menentukan). Fitur lain:
  - **Level**: buat level bernama (mis. Gold) dengan aturan sendiri, lalu pilih level tiap kreator di tabel. Tanpa level = aturan dasar "Standar". Kreator yang levelnya kemudian dihapus dari aturan kembali memakai Standar.
  - **Dasar hitung**: "semua pesanan yang bukan batal" (angka cepat muncul, bisa berubah bila ada pembatalan/retur belakangan) atau "hanya yang sudah diterima pembeli" (lebih pasti, tetapi pesanan yang belum sampai belum ikut).
  - **Target berikutnya**: tiap kreator menampilkan kurang berapa omzet lagi untuk naik tingkat dan perkiraan bonusnya (dengan jumlah video berjualan saat ini).
  - **Penyesuaian**: potongan (minus) atau tambahan (plus) per kreator per bulan, dengan alasan. *Harus dibayar* = bonus + penyesuaian (tidak pernah di bawah 0); *sisa* = harus dibayar dikurangi yang sudah dicatat dibayar. Bila hitungan berubah setelah ditandai lunas, selisihnya terlihat.
  - **Ekspor CSV** rekap untuk transfer (kreator, akun, kontak, level, omzet, bonus, penyesuaian, harus dibayar, status, sisa).
  - **Tandai lunas semua**: hanya untuk bulan yang sudah berakhir; mengisi jumlah = harus dibayar. Aplikasi hanya **mencatat**, tidak mengirim uang: lakukan transfer dulu, baru tandai.
  Mengubah skema ke versi 10 (kolom `adjust`, `adjust_note`, `reward_level`) otomatis dijalankan saat penerapan pertama; tidak ada data yang dihapus.
- **Alat**: hitung engagement, cek tarif (ratecard), catat posting dari tautan, broadcast WhatsApp dengan template + variabel, dan SPK yang bisa dicetak.

Batasan yang perlu diketahui:

- Untung kreator hanya tampil bila modal (HPP) produk sudah diisi, dan hanya untuk peran dengan izin keuangan (Staf Kreator tidak melihat untung/modal/margin).
- Tautan postingan: tautan lengkap `…/@akun/video/…` dicocokkan ke analitik toko; tautan pendek (vt./vm.tiktok.com) dicoba dibuka dari server dan bisa gagal. Video yang belum ada di analitik toko harus diisi manual.
- Broadcast hanya **menyiapkan pesan dan tautan WhatsApp**; kamu menekan kirim sendiri. Pengiriman massal otomatis butuh WhatsApp Business API (berbayar, perlu persetujuan Meta) dan belum tersambung.
- SPK adalah template umum, **bukan nasihat hukum**; tinjau oleh orang yang berwenang sebelum dipakai.
- Pencarian kreator di marketplace TikTok, pengajuan sampel TikTok, dan data live belum tersambung: endpoint-nya ditolak TikTok untuk semua versi yang dicoba (kemungkinan butuh izin API tambahan di Partner Center).

## Iklan: impor file TikTok Ads, ROAS, titik impas, analisa per produk dan per video

Biaya iklan TikTok **tidak** ada di API toko (iklannya dikelola di TikTok Ads Manager, API terpisah). Datanya masuk lewat **impor file ekspor** (Excel .xlsx atau CSV) di halaman **Iklan → Impor data iklan**, atau catatan manual. Dua jenis file dikenali otomatis dari judul kolomnya (boleh dipilih sekaligus):

| File | Ciri kolom | Disimpan di | Dipakai untuk |
|---|---|---|---|
| **Campaign overview** (laporan harian) | `Tanggal`, `Biaya`, `Pesanan SKU`, `Penghasilan bruto` | `ad_spend` (satu baris per hari) | KPI, grafik harian, ringkasan per periode, perbandingan dengan periode sebelumnya |
| **Creatives video data** (per video) | `ID video`, `ID produk`, `Biaya`, `Penghasilan bruto`, impresi, klik, rasio tayang 2/6 detik | `ad_videos` (satu foto keadaan per toko: total satu periode) | per produk (etalase), per akun/kreator, jenis otorisasi, corong, daftar video terbaik / potensi / perlu ditinjau |

- **Mode "ganti semua"** (dicentang bawaan di halaman impor): data iklan lama toko itu dihapus dulu, lalu diganti isi file. Toko lain tidak tersentuh. **Hapus semua data iklan** (butuh mengetik `HAPUS`) mengosongkan `ad_spend`, `ad_creatives`, `ad_videos`, dan log impor; pesanan, produk, dan modal tidak ikut terhapus. Keduanya hanya untuk peran dengan izin menulis; pembaca hanya bisa melihat dan mengekspor CSV.
- Baris total pada file harian (kolom tanggal `-`) tidak dijumlahkan; angkanya dipakai untuk **memeriksa** jumlah kita (hasil pengecekan ditampilkan setelah impor). ID video 19 digit disimpan sebagai **teks** (angka sebesar itu tidak aman di Excel/JavaScript); sel yang sudah terlanjur berupa angka besar ditolak dan dihitung sebagai "ID rusak". Baris kembar (ID video + ID produk sama) digabung; rasio tayang digabung berbobot impresi.
- Periode file video dibaca dari nama file (`..._20261001_-_20261206.xlsx`); kalau namanya lain, periodenya dicatat "tidak diketahui". File video **tidak mengubah** total harian: ia hanya perincian, dan biasanya hanya mencakup iklan berbasis video (pada data nyata pertama: sekitar 86% biaya), jadi halaman menampilkan cakupannya.
- **ROAS** = omzet iklan ÷ biaya iklan (kolom "ROI" di TikTok adalah angka yang sama). **Titik impas** = 1 ÷ margin sebelum iklan, dengan margin dari pesanan nyata 30 hari terakhir (per etalase bila ≥ 15 pesanan, selain itu margin seluruh toko dan ditandai `*`). **Untung perkiraan** = omzet iklan × margin − biaya. Omzet iklan adalah angka atribusi platform: bisa tumpang tindih dengan penjualan organik dan belum diketahui apakah pesanan yang kemudian dibatalkan sudah dikeluarkan, jadi ROAS cenderung optimistis.
- Penilaian video: *unggul* (≥ 1,25× ROAS rata-rata etalasenya dan ≥ 3 pesanan), *di bawah rata-rata* (≤ 0,75×), *rugi* (ROAS di bawah titik impas, ≥ 10 pesanan), *boros* (cukup data tetapi nol pesanan), *data sedikit* (biaya < Rp 10.000 dan klik < 50). Ini aturan tetap atas data sendiri, bukan AI dan bukan bukti sebab-akibat: rasio tayang 2/6 detik hanya ditampilkan, tidak diklaim penyebab hasil.
- Rasio biaya/omzet iklan terhadap omzet toko **disembunyikan** bila riwayat pesanan di database lebih pendek dari periode iklan (pesanan baru tersimpan sejak toko dihubungkan).
- Format CSV hasil ekspor memakai titik koma dan BOM UTF-8; Excel dapat menampilkan ID 19 digit sebagai `7,7E+18` bila kolomnya tidak diformat teks (isi CSV-nya sendiri utuh).

## Diagnostik pengembang (mati bawaan)

`POST /api/diag/tiktok` dan `POST /api/diag/laporan` hanya ada bila `DIAG_TOKEN` (>= 32 karakter) diisi di Environment Variables, dan wajib header `x-diag-token`. Hanya-baca: endpoint TikTok dibatasi daftar putih, yang dikembalikan hanya bentuk respons / angka (tanpa nama, alamat, ID, atau kode pembeli). Hapus variabelnya untuk mematikan. Lihat `lib/diag.js`.

## Cadangan dan data

- Data ada di Postgres, bukan di Vercel. Aktifkan cadangan/PITR sesuai paket Neon Anda, dan sesekali ekspor dengan `pg_dump "$DATABASE_URL" > cadangan.sql`.
- Data lama dari versi SQLite (`data/tokohub.db`) **tidak ikut dipindah**; pasang baru lalu impor ulang file Seller Center / hubungkan ulang toko. (Token toko lama tidak bisa dibaca karena kuncinya berbeda.)

## Apa yang sudah diuji, dan apa yang belum

Sudah diuji di mesin pengembangan (Postgres 16, Node 22), bukan di Vercel:
- Semua **52 tes lama** (44 fitur/keamanan + 8 alur TikTok) lulus di Postgres, ditambah **22 tes baru** (unggah terpecah, beberapa instance, lingkungan Vercel, jadwal): total 74. Selain itu **15 laporan** (beranda, produk, iklan, peringatan, analisa, kreator, dll.) menghasilkan angka **identik** dengan versi SQLite sebelum dipindah.
- Beberapa instance yang berbagi satu database: sesi, batas login, state OAuth, kunci sinkron, dan pembuatan skema serentak berperilaku sebagai satu aplikasi.
- Fungsi `api/index.js` dijalankan dengan env menyerupai Vercel (`VERCEL=1`): IP klien, cookie `Secure`, pesan kesalahan konfigurasi, tanpa membocorkan galat database.
- Fungsi jadwal `api/cron-sync.js` dipanggil dengan permintaan CloudEvent buatan.
- Unggah Excel 14 MB (22.000 pesanan) lewat browser sungguhan (Playwright), terpecah 5 potongan, selesai ±2 detik di sisi server.

**Belum diuji (butuh deploy sungguhan, dan akan terlihat di deployment pertama):**
- Perilaku routing Vercel: aturan `rewrites` ke `api/index` dan `req.url` yang tetap berisi alamat asli. Cara cek: buka `/healthz` (harus `ok`), lalu `/api/setup-state` (harus JSON).
- Jadwal Vercel (beta) dan koneksi ke Neon dari fungsi Vercel (memakai `pg` + `attachDatabasePool`).
- Konfigurasi `vercel.json` belum divalidasi oleh Vercel CLI (tidak ada akses akun dari lingkungan pengembangan).
- Integrasi TikTok/Shopee dengan akun asli: sama seperti sebelumnya, kodenya ditulis dari dokumentasi publik dan belum diuji toko asli (lihat `PANDUAN-API.md`).

Jika `/healthz` ok tetapi `/api/...` mengembalikan 404, kirim tangkapan layar tab *Functions* dan *Runtime Logs* proyek Anda.
