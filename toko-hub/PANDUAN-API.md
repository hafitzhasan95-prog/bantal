# Peta tempat API: dari mana tiap data berasal

Tujuan: semua (pesanan, uang cair, iklan, kreator) terkelola di satu aplikasi.
Dokumen ini memetakan **di portal mana** tiap data diambil, **izin apa** yang diaktifkan, dan **apa yang perlu dikirim ke Claude** supaya kodenya bisa disesuaikan.

**Peringatan kejujuran.** Nama menu, endpoint, dan izin di bawah berasal dari pengetahuan umum dan pencarian pihak ketiga. Dokumentasi resmi tidak bisa dibuka dari lingkungan Claude. Yang bertanda *belum terverifikasi* wajib dicek di portal Anda. Cara paling andal: jalankan alat uji API di portal, lalu kirim **contoh responsnya** (tanpa kunci/token).

---

## 1. Ringkasan

| Kebutuhan | Sumber | Portal | Status di aplikasi |
|---|---|---|---|
| TikTok: pesanan, produk, stok | TikTok Shop Partner API | Partner Center | Kode ada, belum teruji toko asli |
| TikTok: uang cair per pesanan | TikTok Shop Partner API (finance) | Partner Center | Kode ada. **Endpoint mungkin sudah pindah versi**, perlu contoh respons |
| TikTok: iklan (termasuk GMV Max) | **TikTok Business API (Marketing API)**, *terpisah* dari Partner Center | business-api.tiktok.com (portal TikTok for Business) | **Belum dibangun** |
| TikTok: kreator, pesanan afiliasi, sampel | TikTok Shop Partner API (grup *Affiliate seller*) | Partner Center | **Belum dibangun** (butuh contoh respons) |
| Shopee: pesanan, pembayaran, produk | Shopee Open Platform | open.shopee.com | Kode ada, belum teruji. Sementara memakai impor Excel (sudah jalan) |
| Shopee: iklan | Shopee Open Platform (grup Ads) | open.shopee.com | Kode ada, belum teruji. Laporan harian mungkin **per kampanye** (kode menjumlahkan per tanggal) |
| Shopee: afiliasi (AMS) | Seller Centre, ekspor laporan | Seller Centre | Komisi per pesanan terbaca dari file Penghasilan; **nama afiliator belum ada** |

Aturan praktis: **TikTok punya dua portal terpisah** (toko dan iklan), jadi iklan TikTok butuh akun, aplikasi, dan persetujuan sendiri.

---

## 2. TikTok Shop (Partner Center)

**Sudah Anda lakukan:** pendaftaran mitra disetujui (penjual pengembang in-house), aplikasi kustom, Service ID.

**Izin (scope) yang dibutuhkan (hanya baca):**
| Fungsi | Cakupan di daftar Anda |
|---|---|
| Pesanan | Order Information (`seller.order.info`) |
| Pencairan | Finance Information (`seller.finance.info`) |
| Produk/stok | Product Basic (`seller.product.basic`) |
| Daftar toko (kode toko) | Shop Authorized Information (`seller.authorization.info`) |
| Kreator & afiliasi (nanti) | Read Seller Affiliate Collaboration, Read Creator Affiliate Collaborations, Read Creator Marketplace |
| Retur (opsional) | Return & Refund Basic |

Jangan aktifkan izin tulis (Manage, Modify, Delete, Update).

**Yang saya perlukan untuk menyelesaikan koneksi TikTok:**
1. Di Partner Center, buka alat uji API (nama bisa berbeda: *API Testing Tool*) untuk toko Anda.
2. Jalankan: **Get Order List**, **Get Statements** dan **Get Statement Transactions / Get Order Statement Transactions**, **Get Products**.
3. Salin respons JSON-nya. **Hapus** nama, alamat, telepon, dan token bila ada, lalu kirim.
4. Untuk kreator: jalankan **Search Seller Affiliate Orders** dan **Seller search creator on marketplace**, kirim responsnya.

---

## 3. TikTok Ads / GMV Max (portal TikTok for Business)

Menurut sumber pihak ketiga (belum terverifikasi): laporan **GMV Max** memakai endpoint tersendiri di TikTok Business API v1.3 (`/gmv_max/report/get/`), terpisah dari laporan iklan biasa, dengan tingkat Campaign, Product, Creative, Livestream. API keuangan toko juga **tidak memuat top-up saldo iklan**.

**Langkah mencari tempatnya:**
1. Pastikan Anda punya **akun pengiklan** (TikTok Ads Manager) yang terhubung ke toko.
2. Buka portal developer TikTok for Business (Marketing API), buat aplikasi, dan minta izin laporan.
3. Pemilik akun iklan memberi otorisasi, sehingga Anda mendapat token akses dan `advertiser_id`.
4. Cari di dokumentasi: **GMV Max report** dan **Integrated reporting**.

**Yang perlu dikirim ke Claude:** nama portal & versi API yang tampil, daftar izin (scope) yang tersedia, dan contoh respons laporan GMV Max satu hari (tanpa token). **Sampai itu ada, isi biaya iklan TikTok lewat impor/manual di menu Iklan.**

---

## 4. Shopee Open Platform

**Sudah dibuat:** aplikasi tipe *Seller In-house System*.

**Izin (hanya baca):** Order, Payment (rincian pencairan/escrow), Product, Ads.

**Catatan:**
- Lingkungan uji (sandbox) tersedia dengan kunci terpisah; gunakan untuk mencoba tanpa risiko.
- API iklan: "Get all CPC ads daily performance" ada, tetapi sumber pihak ketiga menyebut laporan per kampanye produk. Kode menjumlahkan per tanggal.
- Shopee memberi batasan rentang tanggal per permintaan (kode memecah per 14 hari).

**Yang perlu dikirim ke Claude (tanpa kunci):** pesan error pertama dari menu Toko > Catatan koneksi, dan contoh respons dari alat uji bila tersedia.

---

## 5. Kreator & afiliasi

| Platform | Yang tersedia | Rencana |
|---|---|---|
| TikTok | Grup *Affiliate seller* di Partner API (cari kreator, pesanan afiliasi, kolaborasi, permohonan sampel). Detail belum terverifikasi | Bangun setelah ada contoh respons (bagian 2) |
| Shopee | Komisi AMS per pesanan sudah terbaca. Nama afiliator **tidak ada** di file Penghasilan | Minta ekspor laporan afiliasi dari Seller Centre (menu *Affiliate Marketing Solution*) yang memuat nama afiliator; kirim contohnya |

Sementara itu, kreator bisa dicatat manual di menu Kreator (sampel, posting, status).

---

## 6. Yang tidak perlu API: ekspor Seller Center

Sudah jalan untuk Shopee: **Pesanan Saya** dan **Penghasilan Saya → Sudah Dilepas**. Untuk TikTok, kirim contoh ekspor Pesanan dan Pencairan agar impornya dibuat.

---

## 7. Aturan keamanan kunci (wajib untuk tim)

1. **App Secret, Partner Key, token** hanya boleh ada di Environment Variables Vercel (atau file `.env` di komputer sendiri), tidak di chat, email, atau tangkapan layar.
2. Aplikasi tidak pernah menampilkan kunci/token di layar. Token toko disimpan terenkripsi.
3. Beri tiap orang **peran sekecil mungkin** (menu Tim & keamanan). Staf kreator tidak melihat keuangan.
4. Aktifkan **verifikasi 2 langkah** untuk Pemilik dan Admin. Pakai kata sandi unik, jangan dibagikan.
5. Batasi akses ke jaringan kantor/VPN dengan `ALLOWED_IPS` (Environment Variables) bila memungkinkan.
6. Jika ada yang keluar dari tim: nonaktifkan akunnya (sesinya langsung berakhir). Jika kunci pernah terkirim ke orang yang tidak berhak, **putar kunci** di portal marketplace.
7. Pasang HTTPS sebelum dipakai di luar satu komputer.

---

## Sumber (pihak ketiga, belum resmi)
- [Integrasi TikTok: Get Orders (endpoint pesanan)](https://help.useresponse.com/hemi/knowledge-base/article/marketplaces-tiktok-marketplace-integration-v2-tiktok-order-management-tiktok-get-orders_1)
- [Celigo: daftar endpoint Affiliate seller](https://docs.celigo.com/hc/en-us/articles/18704697472667)
- [TikTok for Developers: affiliate APIs](https://developers.tiktok.com/blog/2024-tiktok-shop-affiliate-apis-launch-developer-opportunity)
- [Fivetran: laporan GMV Max berendpoint terpisah](https://support.fivetran.com/hc/en-us/community/posts/35557978705687-Connector-Improvement-TikTok-Ads-Connector-Add-GMV-Max-Creative-Level-Reporting-Video-Level-Sales-Detail)
- [Adverity: referensi GMV Max](https://docs.adverity.com/reference/connectors/connector-tiktok-gmv-max.html)
- [Link My Books: top-up iklan tidak ada di data keuangan](https://help.linkmybooks.com/en/articles/13169830-tiktok-shop-settlements-missing-in-link-my-books-top-up-ads-balance-using-gmv-payments)
- [Adriel: referensi Shopee Ads](https://docs.adriel.com/data-sources/o-z/shopee-ads/data-reference)
