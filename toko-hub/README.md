# Toko Hub — pantau TikTok Shop & Shopee dalam satu aplikasi

Aplikasi web untuk memantau **uang cair, laba bersih, iklan, stok, dan kreator/KOL** dari beberapa toko sekaligus.
Berjalan di **Vercel** (fungsi serverless + database **Postgres/Neon**). Semua data dan keadaan disimpan di database, jadi aman dijalankan di banyak instance fungsi.
Panduan pasang online: **[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)**.

## Menjalankan di komputer sendiri (untuk mencoba/mengembangkan)

Butuh **Node.js 22** dan sebuah **Postgres** (lokal atau yang gratis dari Neon).

```bash
cd toko-hub
npm install
cp .env.example .env      # lalu isi DATABASE_URL dan APP_SECRET (petunjuk ada di dalam file)
npm start
```

Buka alamat yang tertulis di terminal. **Pertama kali**, aplikasi meminta Anda membuat **akun Pemilik** dengan *kode pengaturan awal* (nilai `APP_PASSWORD`, atau kode acak yang tampil di terminal bila dikosongkan). Setelah itu kode tersebut tidak dipakai lagi. Aplikasi berisi **data contoh** (fiktif) supaya bisa langsung dicoba; hapus lewat menu **Toko → Hapus data contoh** setelah toko asli terhubung.
Tabel dibuat otomatis saat pertama dijalankan.

## Memakai data asli tanpa API: impor dari Seller Center (Excel)

Menu **Toko → Impor dari Seller Center**. Saat ini mendukung **Shopee**:
- **Pesanan Saya → Ekspor** (file pesanan)
- **Penghasilan Saya → Sudah Dilepas → Ekspor** (file penghasilan)

Pilih keduanya sekaligus. Impor ulang aman (pesanan yang sama diperbarui, tidak digandakan). Aplikasi mencocokkan total dana dengan "Total yang Dilepas" di ringkasan Shopee.
Catatan:
- Kolom SKU di ekspor pesanan Shopee sering kosong, jadi produk dikenali dari **5 kata pertama judul + variasi**. Isi modal (HPP) per produk di menu Toko.
- Pesanan yang cair tetapi dibuat **sebelum** rentang file Pesanan tidak punya rincian variasi (ditandai "variasi belum diketahui"). Ekspor Pesanan dengan rentang lebih awal, lalu impor lagi.
- **Isi saldo iklan otomatis** sudah dipotong dari pencairan, jadi tidak dihitung dua kali. ROAS baru muncul jika data biaya iklan lengkap tersedia.
- Komisi **afiliasi Shopee (AMS)** terbaca, tetapi file tidak memuat nama kreator, jadi tidak bisa dihubungkan ke kreator tertentu.
- Laba bersih tidak ditampilkan sebelum modal produk diisi, supaya tidak tampak lebih besar dari kenyataan.

## Tim, peran, dan keamanan

Menu **Tim & keamanan** (hanya Pemilik): tambah pengguna, ubah peran, nonaktifkan, atur ulang sandi, lihat catatan aktivitas.

| Peran | Hak |
|---|---|
| Pemilik | Semua, termasuk mengelola tim |
| Admin | Mengelola toko, impor data, modal, kreator. Tidak mengelola tim |
| Pembaca | Hanya melihat laporan dan kreator |
| Staf Kreator | Hanya kreator dan sampel. Tidak melihat keuangan toko maupun modal |

Perlindungan yang tersedia:
- Kata sandi disimpan sebagai hash (scrypt), minimal 10 karakter. Pengguna baru **wajib mengganti sandi sementara** saat masuk pertama.
- **Verifikasi 2 langkah** (aplikasi autentikator) per akun; kode tidak bisa dipakai dua kali.
- Pembatasan percobaan masuk, sesi dicabut otomatis saat sandi diganti atau akun dinonaktifkan, pengecekan asal permintaan, **catatan audit** untuk tindakan penting.
- `ALLOWED_IPS` (Environment Variables) membatasi **API** ke IP/jaringan tertentu. Di Vercel, halaman statis (kerangka tampilan, tanpa data) tetap bisa dibuka; untuk pembatasan penuh pakai Vercel Firewall.
- Kunci marketplace hanya di Environment Variables (atau `.env` di komputer sendiri); token toko terenkripsi dan tidak pernah ditampilkan.
- Nama pembeli tidak disimpan. Untuk menghitung beli ulang, aplikasi hanya menyimpan **sidik hash satu arah** dari username pembeli bila kolomnya ada di ekspor.

**Untuk admin baru:** buka alamat aplikasi, masuk dengan akun dari Pemilik, ganti sandi, lalu ikuti **Panduan mulai** di halaman Ringkasan. Peta sumber data/API: `PANDUAN-API.md`.

## Analisa & rekomendasi

Menu **Analisa**: ke mana uang pergi per Rp 100 omzet, potongan marketplace, pembatalan (per metode bayar dan alasan), kedalaman diskon, pesanan afiliasi, ekonomi per varian (kontribusi, ROAS impas, harga impas), pola jam/hari, dan **rekomendasi tanpa menurunkan harga** lengkap dengan bukti, langkah, rumus, dan batas aman.
Semua rumus: **RUMUS-DAN-STRATEGI.md**. Aplikasi tidak punya data pesaing; bagian pangsa pasar hanya kerangka.

## Warna: terang / gelap

Tombol **Warna** di kiri bawah (ikon 🌓 di HP): Terang, Gelap, atau Auto (mengikuti pengaturan komputer).

## Hosting online

Pakai **Vercel**; langkah lengkap, variabel yang perlu diisi, batasan, dan hal yang belum teruji ada di **[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)**.
Versi lama yang memakai SQLite di disk (VPS/Docker) sudah tidak dipertahankan: filesystem Vercel hanya-baca dan sementara, jadi penyimpanannya dipindah ke Postgres.

## Memperbarui aplikasi

Dorong perubahan ke GitHub; Vercel membangun dan memasang otomatis. Struktur tabel diperbarui otomatis saat instance pertama menyala setelah pemasangan (aman dijalankan berulang, data tidak hilang).

## Menghubungkan toko asli

Menu **Toko** menjelaskan langkahnya. Ringkasnya:

| Marketplace | Daftar di | Isi di Environment Variables (Vercel) / `.env` (lokal) |
|---|---|---|
| TikTok Shop | partner.tiktokshop.com | `TIKTOK_APP_KEY`, `TIKTOK_APP_SECRET`, `TIKTOK_SERVICE_ID` |
| Shopee | open.shopee.com | `SHOPEE_PARTNER_ID`, `SHOPEE_PARTNER_KEY` |

`Redirect URL` di kedua platform = `BASE_URL` + `/auth/tiktok/callback` atau `/auth/shopee/callback`.
Redirect harus bisa dibuka dari browser Anda, jadi untuk pemakaian sungguhan pasang di Vercel (alamat `https://...` otomatis) dan isi `BASE_URL` dengan domain yang Anda daftarkan di TikTok/Shopee.

## Yang diambil otomatis (sinkron tiap jam lewat jadwal Vercel; `SYNC_MINUTES` hanya untuk komputer sendiri)

| Data | TikTok Shop | Shopee |
|---|---|---|
| Pesanan & produk terjual | ✅ | ✅ |
| Uang cair per pesanan | ✅ (statement) | ✅ (escrow) |
| Produk & stok | ✅ | ✅ |
| Biaya iklan | ❌ isi manual / impor file | ✅ tingkat toko per hari |
| Kreator per pesanan | impor file dari Affiliate Center | — |

## Rumus (agar bisa dicek)

- **Uang cair** = jumlah yang benar-benar cair pada rentang tanggal pencairan.
- **Laba bersih** = uang cair − modal (HPP) barang yang cair − biaya iklan − modal sampel kreator.
- **ROAS** = omzet pesanan ÷ biaya iklan (sama dengan Seller Center).
- **Belum cair** hanyalah *perkiraan* (≈ 90% nilai barang).
- Iklan yang tidak tercatat per produk dibagi ke produk sesuai porsi omzet (perkiraan).

## Keamanan

- `APP_PASSWORD` hanyalah kode pengaturan awal (sekali pakai untuk membuat akun Pemilik); setelah itu orang masuk dengan akunnya masing-masing. Percobaan masuk dibatasi dan hitungannya disimpan di database (berlaku untuk semua instance).
- Token toko disimpan **terenkripsi** (AES-256-GCM); kuncinya diturunkan dari `APP_SECRET`. **Jangan mengganti `APP_SECRET`** setelah dipakai (token tersimpan jadi tidak terbaca dan semua sesi keluar), dan cadangkan nilainya di tempat aman.
- Aplikasi tidak menulis apa pun ke toko Anda (hanya membaca).

## Tes

Butuh Postgres yang bisa dibuatkan database sementara (bawaan `postgres://postgres:postgres@127.0.0.1:5432/postgres`; ganti dengan `TEST_DATABASE_URL`).

```bash
npm test
```

Tiga kelompok tes: `smoke` (semua fitur + keamanan, versi lama yang sudah dipindah ke Postgres), `tiktok-flow` (alur hubungkan toko dengan server TikTok palsu), dan `stateless` (beberapa instance berbagi satu database, simulasi lingkungan Vercel, fungsi jadwal).
