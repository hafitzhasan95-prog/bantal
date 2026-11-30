# Rumus & strategi: tumbuh tanpa perang harga

Dokumen ini menjelaskan setiap angka di halaman **Analisa**, supaya bisa dicek dan dipakai sendiri.
Semua contoh angka di sini **fiktif**.

**Prinsip jujur**
- Semua angka dihitung dari data toko sendiri. Aplikasi **tidak punya data pesaing**; bagian pesaing hanya kerangka (bab 8).
- Rekomendasi adalah **hipotesis yang harus diuji** (uji 7–14 hari), bukan jaminan. Elastisitas harga (seberapa turun pesanan saat harga naik) tidak bisa diketahui tanpa uji.
- Angka bertanda *estimasi* memakai asumsi yang tertulis di rekomendasinya.

---

## 1. Definisi dasar

| Istilah | Rumus |
|---|---|
| Omzet produk | Σ (harga jual × jumlah) pesanan tidak batal |
| Uang cair | Σ jumlah yang dilepas marketplace ke saldo |
| Potongan (take rate) | (Omzet pesanan cair − Uang cair) ÷ Omzet pesanan cair |
| Laba bersih | Uang cair − Modal (HPP) − Iklan tambahan − Modal sampel |
| Iklan tambahan | max(0, Biaya iklan di laporan − Isi saldo iklan yang sudah dipotong dari pencairan) |
| Nilai rata-rata pesanan (AOV) | Omzet pesanan tidak batal ÷ Jumlah pesanan tidak batal |
| Pcs per pesanan | Σ jumlah barang ÷ Jumlah pesanan |
| ROAS | Omzet ÷ Biaya iklan (sama dengan Seller Center) |
| Pembatalan | Pesanan batal ÷ Semua pesanan dibuat |
| Kedalaman diskon | 1 − Σ(harga jual × jml) ÷ Σ(harga coret × jml) |
| Porsi produk | Omzet produk ÷ Omzet total |

**Mengapa "iklan tambahan"?** Di Shopee, isi saldo iklan otomatis sudah dipotong dari pencairan. Kalau biaya iklan dari laporan dikurangkan lagi, iklan terhitung dua kali.

## 2. Biaya tetap vs variabel (dasar semua rumus margin)

Biaya marketplace punya dua bagian:
- **Tetap per pesanan** (tidak peduli harga): contoh "Biaya Proses Pesanan", program hemat biaya kirim. Dihitung `T = Σ biaya tetap ÷ jumlah pesanan`.
- **Variabel (% harga)**: administrasi, Gratis Ongkir XTRA, layanan program, komisi afiliasi, pajak, voucher, refund, ongkir bersih. `v = (Σ potongan − Σ biaya tetap) ÷ Σ omzet`.

Akibatnya, pesanan bernilai kecil menanggung beban biaya tetap yang relatif besar. Itulah alasan paket/bundel lebih sehat daripada menurunkan harga.

## 3. Kontribusi per unit & titik impas

Untuk satu varian dengan harga jual `H`, modal `M`, pcs per pesanan `n`:

```
Kontribusi unit (KU)  = H × (1 − v) − T ÷ n − M
Kontribusi %          = KU ÷ H
Harga impas (tanpa iklan) = (M + T ÷ n) ÷ (1 − v)
Harga untuk margin target m = (M + T ÷ n) ÷ (1 − v − m)
ROAS impas            = H ÷ KU        (hanya jika KU > 0)
ACOS impas            = 1 ÷ ROAS impas = KU ÷ H
```
Contoh: H = 20.000; v = 28%; T = 1.600; n = 1,04; M = 8.000 → KU = 20.000×0,72 − 1.538 − 8.000 = **4.862**; ROAS impas = **4,1×**; harga impas = (8.000+1.538)/0,72 = **13.247**.

**Aturan iklan**
- ROAS < ROAS impas selama 7 hari → hentikan atau perbaiki (judul/foto/harga).
- ROAS ≥ 1,5 × ROAS impas → naikkan anggaran **20% setiap 3 hari** sampai ROAS mendekati 1,2 × impas.
- Jangan menilai iklan dari ROAS rata-rata toko; nilai **per produk**.

## 4. Menilai program berbayar (XTRA, kampanye, dll.)

Kontribusi sekarang `K = Laba periode`. Program berbiaya `B`.
```
Batas aman penurunan pesanan jika program dimatikan = B ÷ (K + B)
```
Maknanya: jika mematikan program membuat pesanan turun **lebih kecil** dari batas itu, mematikannya menguntungkan.
Cara uji: matikan/kurangi 14 hari, bandingkan **pesanan per hari** pada hari dan jam yang sama dengan 14 hari sebelumnya. Cek di Seller Centre apakah program itu memang opsional.

## 5. Afiliasi & kreator

```
Komisi rata-rata  = Σ komisi ÷ Σ nilai pesanan beraliansi
Porsi afiliasi    = pesanan beraliansi ÷ pesanan cair
Komisi maksimum aman per produk = 50% × (KU sebelum komisi ÷ H)
Hemat per 1 poin komisi = 1% × omzet pesanan beraliansi
```
Pertanyaan yang harus dijawab: **apakah pesanan afiliasi akan terjadi juga tanpa afiliasi?** Uji dengan menurunkan komisi 1–2 poin selama 7–14 hari.

**ROI sampel kreator**
```
Balik modal sampel = Omzet dari kreator ÷ Modal sampel
Tingkat posting    = Sampel yang diposting ÷ Sampel dikirim
Biaya per posting  = Modal sampel ÷ Jumlah posting
```
Hentikan sampel ke kreator yang sudah menerima ≥ 3 sampel tanpa penjualan.

## 6. Menaikkan laba tanpa menurunkan harga: 7 tuas

| # | Tuas | Ukuran di aplikasi | Cara uji |
|---|---|---|---|
| 1 | **Biaya & program** | Potongan marketplace, biaya per kelompok | Batas aman penurunan (bab 4) |
| 2 | **Nilai per pesanan** (paket, kombinasi varian) | Pcs per pesanan, AOV, biaya tetap % AOV | Paket 2–3 pcs; diskon paket ≤ biaya tetap + subsidi ongkir yang dihemat |
| 3 | **Kualitas layanan** | Pembatalan, alasan batal, COD vs non-COD | Pengingat bayar otomatis; konfirmasi COD; stok & estimasi tiba akurat |
| 4 | **Persepsi nilai, bukan diskon** | Kedalaman diskon, harga impas | Naikkan harga 3–5% pada satu varian + tambah nilai (hadiah kecil, panduan, garansi) |
| 5 | **Iklan efisien & jam ramai** | ROAS impas per produk, pola jam/hari | Alihkan anggaran dari jam sepi ke jam ramai |
| 6 | **Afiliasi produktif** | Porsi afiliasi, komisi rata-rata | Komisi menurut margin (bab 5) |
| 7 | **Retensi pembeli** (produk habis pakai) | *Belum tersedia* | Lihat bab 7 |

**Rumus uji kenaikan harga.** Naik `p` (mis. 5% = 0,05):
```
Δ = p × H × (1 − v)                      (tambahan kontribusi per unit)
Batas penurunan volume = Δ ÷ (KU + Δ)
```
Contoh: KU = 5.000, H = 20.000, v = 28%, p = 5% → Δ = 720 → batas = 720 ÷ 5.720 = **12,6%**.
Selama pesanan turun kurang dari 12,6%, kenaikan harga **menambah** laba. Jika KU kecil, batasnya makin sempit.

**Rumus diskon paket.** Menggabungkan `k` pcs dalam 1 pesanan menghemat `(k−1) × T` biaya tetap, ditambah subsidi ongkir yang tidak berulang. Itulah ruang maksimum untuk diskon paket **tanpa mengurangi kontribusi**.

**Rumus nilai pembatalan.** Pesanan batal `N_b`; asumsi pulih `r` (mis. 25%):
```
Nilai pulih = N_b × r × kontribusi per pesanan
```

## 7. Data yang belum ada & cara menambahnya (butuh persetujuan Anda)

| Ukuran | Rumus | Data yang dibutuhkan | Catatan |
|---|---|---|---|
| Tingkat beli ulang | Pembeli dengan ≥ 2 pesanan ÷ Semua pembeli | ID pembeli | Bisa dihitung dengan **hash satu arah** (nama tidak disimpan). Perlu izin Anda. |
| Konversi | Pesanan ÷ Pengunjung | Ekspor analitik produk/toko | Belum diimpor |
| CTR iklan | Klik ÷ Tayang | Laporan iklan | Belum diimpor |
| Nilai seumur hidup pembeli (LTV) | AOV × margin × pesanan per pembeli | ID pembeli | Setelah beli ulang tersedia |
| Waktu proses & ketepatan kirim | Rata-rata jam pesanan → kirim | Kolom waktu kirim | Sudah ada di file pesanan; belum dipakai |

## 8. Pangsa pasar & pesaing

Pangsa pasar **tidak bisa dihitung dari data toko sendiri**. Dibutuhkan omzet kategori/pesaing, yang bisa berasal dari menu analitik/wawasan bisnis Seller Center (nama menu dan isi bisa berbeda per akun), atau alat pihak ketiga. Saya belum memverifikasi ketersediaannya untuk toko Anda.

```
Pangsa              = Omzet toko ÷ Omzet kategori
Pangsa relatif      = Omzet toko ÷ Omzet pesaing terbesar     (> 1 = memimpin)
Pertumbuhan relatif = Pertumbuhan toko ÷ Pertumbuhan kategori (> 1 = merebut pangsa)
Indeks harga        = Harga Anda ÷ Median harga pesaing
```
**Aturan tanpa perang harga:** jangan menurunkan indeks harga di bawah 1 hanya untuk menang. Menangkan lewat pembeda yang bisa diukur: tingkat batal, kecepatan kirim, rating, jumlah ulasan, konten video/live, paket, garansi.

**Pelacak pesaing (isi manual tiap minggu, 3–5 pesaing)**

| Tanggal | Pesaing | Produk setara | Harga | Terjual (bulan/total) | Rating | Ulasan | Iklan aktif? | Pembeda mereka |
|---|---|---|---|---|---|---|---|---|

Dari tabel ini: indeks harga, tren terjual, dan celah yang bisa Anda isi.

## 9. Rencana 30-60-90 hari (kerangka)

- **0–30 hari (fondasi data):** isi semua modal (HPP); impor laporan iklan; rapikan pembatalan (pengingat bayar, konfirmasi COD); catat jam ramai.
- **30–60 hari (uji terkontrol, satu per satu):** uji 1 program berbiaya; uji 1 kenaikan harga kecil; uji 1 paket; turunkan komisi afiliasi pada produk tipis.
- **60–90 hari (perluas yang terbukti):** naikkan anggaran iklan hanya di ROAS ≥ 1,5× impas; perluas paket/varian terbaik; tambah produk pelengkap; mulai pelacak pesaing.

**Satu uji pada satu waktu.** Jika mengubah banyak hal bersamaan, hasilnya tidak bisa dibaca.

## 10. Batasan

- Rumus kontribusi memakai biaya variabel **rata-rata toko**, bukan per produk; nilainya perkiraan yang cukup baik untuk keputusan arah, bukan akuntansi.
- Pesanan yang belum cair tidak masuk hitungan laba (hanya perkiraan "belum cair").
- Jumlah pesanan kecil (< 30 per varian) membuat angka per varian tidak stabil.
- Aturan program marketplace (komisi, biaya, syarat promo) berubah; selalu cek di Seller Centre.
