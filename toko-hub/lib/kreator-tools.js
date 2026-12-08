// Alat hitung Kreator: fungsi murni (tanpa database/jaringan) supaya mudah diuji.
// Prinsip: tidak ada angka patokan yang dikarang. Perbandingan memakai data toko sendiri; aturan sederhana diberi tahu sebagai aturan sederhana.

const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const nn = v => { const x = num(v); return x != null && x >= 0 ? x : null; };
const R = v => (v == null || !Number.isFinite(v) ? null : Math.round(v));

// ---------- Kelompok kreator menurut pengikut ----------
// Pembagian umum di industri (nano/mikro/makro/mega), bukan standar resmi TikTok; batasnya bisa berbeda antar sumber.
export const TIER_LABEL = { nano: 'Nano (<10 rb)', mikro: 'Mikro (10–100 rb)', makro: 'Makro (100 rb–1 jt)', mega: 'Mega (>1 jt)' };
export function tierOf(followers) {
  const f = nn(followers); if (f == null) return null;
  return f < 1e4 ? 'nano' : f < 1e5 ? 'mikro' : f < 1e6 ? 'makro' : 'mega';
}
export const KIND_LABEL = { kol: 'KOL / influencer', afiliasi: 'Afiliasi', ugc: 'UGC (pembuat konten)' };

// ---------- Hitung keterlibatan (engagement) gratis ----------
// interaksi = suka + komentar + bagikan. ER tayangan = interaksi / tayangan. ER pengikut = interaksi / pengikut.
export function engagement({ views, likes, comments, shares, followers } = {}) {
  const v = nn(views), f = nn(followers), parts = [nn(likes), nn(comments), nn(shares)];
  const catatan = [];
  if (parts.every(x => x == null)) return { ok: false, error: 'Isi minimal satu dari suka, komentar, atau bagikan.' };
  const interaksi = parts.reduce((a, x) => a + (x || 0), 0);
  const erTayang = v ? interaksi / v : null, erPengikut = f ? interaksi / f : null;
  if (!v) catatan.push('Isi jumlah tayangan untuk menghitung ER per tayangan.');
  if (!f) catatan.push('Isi jumlah pengikut untuk menghitung ER per pengikut.');
  if (v && interaksi > v) catatan.push('Interaksi lebih besar dari tayangan: periksa angkanya (tayangan dan interaksi harus dari video yang sama dan periode yang sama).');
  return { ok: true, interaksi, erTayang, erPengikut, suka: nn(likes), komentar: nn(comments), bagikan: nn(shares), tayangan: v, pengikut: f, catatan };
}

// Posisi ER sebuah video dibanding video lain DI TOKO SENDIRI (median & kuartil dari data yang ada), bukan patokan luar.
export function posisiEr(er, daftarEr) {
  const a = daftarEr.filter(x => x != null && Number.isFinite(x)).sort((x, y) => x - y);
  if (er == null || a.length < 5) return { n: a.length, label: null };
  const q = p => a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))];
  const med = q(0.5), q1 = q(0.25), q3 = q(0.75);
  return { n: a.length, median: med, q1, q3, label: er >= q3 ? 'di atas rata-rata toko' : er <= q1 ? 'di bawah rata-rata toko' : 'sekitar rata-rata toko' };
}

// ---------- Cek tarif (ratecard) ----------
// tarif: biaya endorse per video (Rp). omzetPerVideo: perkiraan omzet yang dibawa satu video. margin: untung per rupiah omzet SEBELUM biaya endorse (0–1).
// tayangan: perkiraan tayangan per video (untuk CPM). Aturan penilaian (sederhana, bukan standar industri): omzet yang dibawa >= 1,5x titik impas = layak; 1–1,5x = tipis; < 1x = tidak layak.
export function ratecard({ tarif, tayangan, omzetPerVideo, margin, nVideo } = {}) {
  const t = nn(tarif), v = nn(tayangan), o = nn(omzetPerVideo), m = num(margin);
  if (!t) return { ok: false, error: 'Isi tarif per video.' };
  const out = { ok: true, tarif: t, cpm: v ? t / (v / 1000) : null, catatan: [], dasar: { tayangan: v, omzetPerVideo: o, margin: m, nVideo: nVideo ?? null } };
  if (nVideo != null && nVideo < 3) out.catatan.push(`Dasar perkiraan hanya ${nVideo} video: anggap sebagai perkiraan kasar.`);
  if (o == null) { out.vonis = 'tidak-bisa-dinilai'; out.alasan = 'Perkiraan omzet per video belum ada. Isi sendiri, atau pilih kreator yang sudah punya riwayat penjualan.'; return out; }
  if (m == null || m <= 0) { out.vonis = 'tidak-bisa-dinilai'; out.alasan = m == null ? 'Margin untung belum diketahui (modal produk belum terisi). Isi margin sendiri.' : 'Margin untung nol atau negatif: berapa pun omzetnya, tarif tidak akan tertutup.'; return out; }
  const impas = t / m, untung = o * m - t;
  Object.assign(out, { titikImpasOmzet: R(impas), untungDiharapkan: R(untung), roi: untung / t, rasio: o / impas, pesananImpas: null });
  out.vonis = out.rasio >= 1.5 ? 'layak' : out.rasio >= 1 ? 'tipis' : 'tidak-layak';
  out.alasan = out.vonis === 'layak' ? 'Perkiraan omzet jauh di atas titik impas.' : out.vonis === 'tipis' ? 'Perkiraan omzet hanya sedikit di atas titik impas: sisa ruang untuk meleset kecil.' : 'Perkiraan omzet di bawah titik impas: tarif ini belum tertutup.';
  return out;
}

// ---------- Tautan postingan ----------
// Mengenali tautan video TikTok panjang (…/@user/video/<id>) dan tautan pendek (vm./vt.tiktok.com, tiktok.com/t/…). Tautan pendek perlu dibuka dulu untuk tahu id videonya.
export function parsePostUrl(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const m = u.pathname.match(/^\/@([^/]+)\/video\/(\d{8,25})/);
    if (m) return { platform: 'tiktok', username: decodeURIComponent(m[1]), videoId: m[2], pendek: false, url: u.toString() };
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com' || /^\/t\/[A-Za-z0-9]+/.test(u.pathname)) return { platform: 'tiktok', username: null, videoId: null, pendek: true, url: u.toString() };
    const p = u.pathname.match(/^\/@([^/]+)\/?$/); if (p) return { platform: 'tiktok', username: decodeURIComponent(p[1]), videoId: null, pendek: false, profil: true, url: u.toString() };
    return { platform: 'tiktok', username: null, videoId: null, pendek: false, url: u.toString() };
  }
  if (host === 'instagram.com') return { platform: 'instagram', username: null, videoId: null, pendek: false, url: u.toString() };
  return { platform: 'lain', username: null, videoId: null, pendek: false, url: u.toString() };
}
// Hanya host TikTok yang boleh diikuti saat membuka tautan pendek (mencegah server dipakai membuka alamat lain).
export const hostTikTokOk = h => /^(vm|vt|www|m)?\.?tiktok\.com$/i.test(String(h || ''));

// ---------- Template pesan broadcast ----------
export const VARIABEL = { nama: 'Nama kreator', handle: 'Akun (@...)', produk: 'Produk', komisi: 'Komisi (%)', tarif: 'Tarif / fee', toko: 'Nama toko', kampanye: 'Nama kampanye', mulai: 'Tanggal mulai', selesai: 'Tanggal selesai', link: 'Tautan (produk/brief)', pengirim: 'Nama pengirim' };
export function renderTemplate(body, vars = {}) {
  const missing = new Set(), unknown = new Set();
  const text = String(body || '').replace(/\{([a-zA-Z_]+)\}/g, (m, k) => {
    const key = k.toLowerCase(); if (!(key in VARIABEL)) { unknown.add(k); return m; }
    const v = vars[key]; if (v == null || v === '') { missing.add(key); return m; }
    return String(v);
  });
  return { text, kosong: [...missing], tidakDikenal: [...unknown] };
}
// Nomor WhatsApp Indonesia -> format internasional untuk tautan wa.me. Mengembalikan null bila bukan nomor yang masuk akal.
export function waNumber(raw) {
  let d = String(raw || '').replace(/[^\d+]/g, ''); if (!d) return null;
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  if (!/^\d{9,15}$/.test(d)) return null;
  return d;
}
export const waLink = (contact, text) => { const n = waNumber(contact); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null; };

// ---------- Pesan tugas harian (draf WhatsApp; pengguna bebas mengubah sebelum mengirim) ----------
// jenis: calon (belum pernah dihubungi) | dihubungi (belum membalas / belum diputuskan) | sampel (sampel belum diposting) | follow (jadwal follow-up manual)
export function pesanTugas({ jenis, nama, toko, produk, hari, komisi, catatan }) {
  const sapa = `Halo kak ${nama || ''}`.trim(), dari = toko ? `dari ${toko}` : '';
  const kom = komisi != null && komisi !== '' ? `, dengan komisi ${komisi}%` : '';
  if (jenis === 'sampel') return `${sapa}, ${dari ? 'kami ' + dari + ' ' : ''}mau menanyakan sampel${produk ? ' ' + produk : ''} yang sudah kami kirim${hari ? ` ${hari} hari lalu` : ''}. Sudah sampai belum ya kak? Kalau sudah, kami tunggu videonya ya 🙌 Kalau ada kendala atau butuh brief konten, kabari kami.`.replace(/\s+/g, ' ');
  if (jenis === 'dihubungi') return `${sapa}, kami ${dari ? dari + ' ' : ''}ingin menanyakan kembali tawaran kerja sama affiliate TikTok Shop${kom}. Apakah kakak masih berminat? Kalau iya, kami siap kirim sampelnya 😊`.replace(/\s+/g, ' ');
  if (jenis === 'follow') return `${sapa}, ${dari ? 'kami ' + dari + ' ' : ''}ingin menindaklanjuti kerja sama kita${catatan ? ` (${String(catatan).trim()})` : ''}. Bagaimana kabarnya kak, ada yang bisa kami bantu? 🙏`.replace(/\s+/g, ' ');
  return `${sapa} 👋 Kami ${dari ? dari + ' ' : ''}suka konten kakak dan ingin mengajak kakak jadi affiliate TikTok Shop kami${kom}. ${produk ? `Produk yang cocok: ${produk}. ` : ''}Kalau berminat, kami kirim sampel dulu ya kak. Boleh minta alamat lengkapnya? 🙏`.replace(/\s+/g, ' ');
}

// ---------- Reward bulanan ----------
// Aturan: tingkat (tiers) berdasarkan omzet bulan itu: bonus tetap + persen dari omzet, ditambah bonus per video yang menghasilkan pesanan; syarat minimal video; batas maksimal per kreator.
export function cleanRule(r) {
  r = r && typeof r === 'object' ? r : {};
  const tiers = (Array.isArray(r.tiers) ? r.tiers : []).map(t => ({ min: nn(t.min), bonus: nn(t.bonus) || 0, persen: nn(t.persen) || 0 })).filter(t => t.min != null && (t.bonus > 0 || t.persen > 0)).sort((a, b) => a.min - b.min);
  if (tiers.some(t => t.persen > 100)) throw new Error('Persen bonus tidak boleh lebih dari 100.');
  return { tiers: tiers.slice(0, 12), bonusPerVideo: nn(r.bonusPerVideo) || 0, minVideo: Math.round(nn(r.minVideo) || 0), maks: nn(r.maks) || 0 };
}
export const ruleKosong = r => !r || (!r.tiers.length && !r.bonusPerVideo && !(r.levels || []).some(l => !ruleKosong(l)));
// Konfigurasi reward = aturan dasar ("Standar") + dasar hitung + level bernama (aturan sendiri per kelompok kreator). cleanRule tetap untuk SATU aturan.
export const DASAR_REWARD = ['bukan-batal', 'selesai'];   // bukan-batal: semua pesanan yang terhitung penjualan | selesai: hanya yang sudah diterima pembeli (DELIVERED/COMPLETED)
export function cleanRewardConfig(r) {
  r = r && typeof r === 'object' ? r : {};
  const seen = new Set(), levels = [];
  for (const l of Array.isArray(r.levels) ? r.levels : []) {
    const name = String((l && l.name) ?? '').trim().slice(0, 40); if (!name) continue;
    const k = name.toLowerCase();
    if (k === 'standar') throw new Error('Nama level "Standar" dipakai untuk aturan dasar; pakai nama lain.');
    if (seen.has(k)) throw new Error(`Nama level "${name}" dipakai dua kali.`);
    seen.add(k); levels.push({ name, ...cleanRule(l) });
  }
  return { ...cleanRule(r), dasar: DASAR_REWARD.includes(r.dasar) ? r.dasar : 'bukan-batal', levels: levels.slice(0, 8) };
}
export const aturanUntuk = (cfg, level) => { const l = level && (cfg.levels || []).find(x => x.name === level); return l ? { rule: l, nama: l.name } : { rule: cfg, nama: 'Standar' }; };
// Tingkat berikutnya yang belum tercapai: berapa omzet lagi dan berapa bonusnya bila tercapai (dengan jumlah video aktif saat ini).
export function targetBerikut(rule, { omzet, videoAktif }) {
  const t = rule.tiers.find(x => x.min > omzet); if (!t) return null;
  return { min: t.min, kurang: R(t.min - omzet), bonus: hitungReward(rule, { omzet: t.min, videoAktif }).bonus };
}
export function hitungReward(rule, { omzet, videoAktif }) {
  const tier = [...rule.tiers].reverse().find(t => omzet >= t.min) || null;
  const layak = videoAktif >= (rule.minVideo || 0);
  const bonusTier = tier ? tier.bonus + (tier.persen / 100) * omzet : 0, bonusVideo = (rule.bonusPerVideo || 0) * videoAktif;
  let bonus = layak ? bonusTier + bonusVideo : 0;
  const dipotongMaks = rule.maks > 0 && bonus > rule.maks; if (dipotongMaks) bonus = rule.maks;
  return { tier: tier ? tier.min : null, layak, bonusTier: R(layak ? bonusTier : 0), bonusVideo: R(layak ? bonusVideo : 0), bonus: R(bonus), dipotongMaks };
}

// ---------- Surat Perjanjian Kerja Sama (SPK) ----------
// Template umum. BUKAN nasihat hukum: sebaiknya ditinjau orang yang berwenang sebelum dipakai. Isi pasal bisa diubah di dokumen hasil cetak.
const rp = v => (v == null ? '-' : 'Rp ' + Math.round(v).toLocaleString('id-ID'));
const tglId = d => { if (!d) return '-'; const [y, m, dd] = d.split('-'); const B = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']; return `${Number(dd)} ${B[Number(m) - 1]} ${y}`; };
export function buatSpk({ pihak1, creator, campaign, tarif, komisiPersen, jumlahVideo, mulai, selesai, pembayaran, tanggal }) {
  const k = creator || {}, c = campaign || {};
  const pihak2 = `${k.name || '...'}${k.handle ? ' (' + k.handle + ')' : ''}${k.address ? ', beralamat di ' + k.address : ''}`;
  const periode = mulai || c.start_day ? `${tglId(mulai || c.start_day)}${(selesai || c.end_day) ? ' sampai ' + tglId(selesai || c.end_day) : ''}` : 'sesuai kesepakatan';
  const fee = tarif != null && tarif !== '' ? Number(tarif) : null, kom = komisiPersen != null && komisiPersen !== '' ? Number(komisiPersen) : (c.commission_pct ?? k.commission_pct ?? null);
  const n = Math.max(1, Math.round(Number(jumlahVideo)) || 1);
  const pasal = [
    { judul: 'Para Pihak', isi: [`PIHAK PERTAMA: ${pihak1 || '...'} (selanjutnya disebut "Pihak Pertama").`, `PIHAK KEDUA: ${pihak2} (selanjutnya disebut "Pihak Kedua").`] },
    { judul: 'Ruang Lingkup', isi: [`Pihak Kedua membuat dan mengunggah ${n} konten video${c.name ? ' untuk kampanye "' + c.name + '"' : ''} yang mempromosikan produk Pihak Pertama, dengan tautan produk yang diberikan Pihak Pertama.`, 'Konten dibuat sesuai brief dari Pihak Pertama dan tidak memuat klaim yang tidak benar tentang produk.'] },
    { judul: 'Jangka Waktu', isi: [`Perjanjian ini berlaku untuk periode ${periode}.`] },
    { judul: 'Imbalan', isi: [fee ? `Fee tetap: ${rp(fee)}.` : 'Fee tetap: tidak ada.', kom != null ? `Komisi afiliasi: ${kom}% dari penjualan yang tercatat atas tautan/konten Pihak Kedua, dibayarkan sesuai mekanisme komisi platform.` : 'Komisi afiliasi: sesuai ketentuan komisi platform.', pembayaran ? `Pembayaran fee: ${pembayaran}.` : 'Pembayaran fee: sesuai kesepakatan para pihak.'] },
    { judul: 'Sampel Produk', isi: ['Pihak Pertama mengirimkan sampel produk kepada Pihak Kedua tanpa dipungut biaya. Sampel digunakan untuk pembuatan konten dan tidak diperjualbelikan.'] },
    { judul: 'Hak atas Konten', isi: ['Konten tetap milik Pihak Kedua. Pihak Pertama diperbolehkan membagikan ulang konten tersebut di akun dan materi promosi toko miliknya selama masa kerja sama dan tidak diubah maknanya, kecuali disepakati lain secara tertulis.'] },
    { judul: 'Kewajiban Pihak Kedua', isi: ['Mengunggah konten tepat waktu sesuai periode.', 'Menjaga konten tetap tayang selama periode kerja sama.', 'Mengikuti pedoman platform dan peraturan yang berlaku, termasuk keterbukaan kerja sama bila diwajibkan.'] },
    { judul: 'Kewajiban Pihak Pertama', isi: ['Menyediakan sampel, brief, dan informasi produk yang benar.', 'Membayar fee dan komisi sesuai pasal Imbalan.'] },
    { judul: 'Pembatalan', isi: ['Salah satu pihak dapat mengakhiri perjanjian secara tertulis bila pihak lain tidak memenuhi kewajiban setelah diberi kesempatan memperbaiki.', 'Konten yang sudah tayang sesuai kesepakatan tetap berhak atas imbalan yang telah jatuh tempo.'] },
    { judul: 'Penyelesaian Perselisihan', isi: ['Perselisihan diselesaikan secara musyawarah. Bila tidak tercapai, para pihak menyerahkannya kepada jalur yang disepakati bersama.'] },
  ];
  return { judul: 'Surat Perjanjian Kerja Sama Kreator', tanggal: tglId(tanggal), pasal, catatan: 'Ini template umum untuk membantu menyusun kesepakatan, bukan nasihat hukum. Sebelum dipakai, sebaiknya ditinjau oleh orang yang berwenang dan disesuaikan dengan kesepakatan sebenarnya.', tandaTangan: [pihak1 || 'Pihak Pertama', k.name || 'Pihak Kedua'] };
}

// ---------- CSV (untuk ekspor) ----------
// Pemisah titik koma + BOM supaya terbuka benar di Excel berbahasa Indonesia. Sel yang diawali = + - @ diberi tanda kutip tunggal (mencegah rumus berbahaya saat dibuka di Excel).
export function toCsv(rows, cols) {
  const cell = v => { if (v == null) return ''; let s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100).replace('.', ',')) : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [cols.map(c => cell(c[1])).join(';'), ...rows.map(r => cols.map(c => cell(typeof c[0] === 'function' ? c[0](r) : r[c[0]])).join(';'))].join('\r\n') + '\r\n';
}

// ---------- Rekomendasi berbasis aturan ----------
// BUKAN AI: aturan tetap atas data toko sendiri. Tiap saran menyebut angka yang mendasarinya; ambang yang dipakai tertulis di teks.
// Aturan yang membandingkan dua periode hanya dipakai bila periode cukup panjang (>= 7 hari): pada 1-2 hari hasilnya hanya fluktuasi harian.
export function rekomendasi({ perf, perfPrev, vstat, pipe, cur, money, rule, P }) {
  const out = [], rp = v => 'Rp ' + Math.round(v).toLocaleString('id-ID'), add = (level, judul, detail) => out.push({ level, judul, detail });
  const nama = a => a.slice(0, 3).map(x => x.name).join(', ') + (a.length > 3 ? ` +${a.length - 3}` : '');
  const panjang = !P || P.hari >= 7;
  const lama = pipe.sampelMenunggu.filter(s => s.hari > 14);
  if (lama.length) add('warn', `${lama.length} sampel belum ada posting lebih dari 14 hari`, `${nama(lama.map(s => ({ name: s.name })))}. Ingatkan lewat WhatsApp (menu Alat > Broadcast), atau tandai "tidak posting" bila sudah menyerah.`);
  const rugi = perf.filter(x => x.sampel >= 2 && x.omzet === 0);
  if (rugi.length) add('warn', `${rugi.length} kreator menerima ≥2 sampel tanpa penjualan pada periode ini`, `${nama(rugi)}. Tahan kirim sampel baru sampai ada posting yang menghasilkan penjualan.`);
  const dorman = perf.filter(x => x.omzet === 0 && (perfPrev.find(p => p.id === x.id)?.omzet || 0) > 0);
  if (panjang && dorman.length) add('warn', `${dorman.length} kreator berhenti menjual dibanding periode sebelumnya`, `${nama(dorman)}. Pernah menghasilkan penjualan: layak dihubungi lagi.`);
  const tot = perf.reduce((a, x) => a + x.omzet, 0), top = [...perf].sort((a, b) => b.omzet - a.omzet)[0];
  if (top && perf.filter(x => x.omzet > 0).length >= 3 && tot > 0 && top.omzet / tot > 0.4) add('warn', 'Penjualan bergantung pada satu kreator', `${top.name} menyumbang ${Math.round(top.omzet / tot * 100)}% omzet kreator pada periode ini (ambang peringatan: di atas 40%). Cari kreator lain dengan produk yang sama.`);
  if (vstat && vstat.q3 != null && vstat.kandidat > 0) add('info', `${vstat.kandidat} video punya CTR tinggi tetapi tanpa penjualan dalam 30 hari`, `CTR ada di kuartil teratas video toko yang bertayangan ≥ 1.000 (≥ ${(vstat.q3 * 100).toFixed(1).replace('.', ',')}%), dari ${vstat.n} video. Penonton tertarik tetapi tidak membeli: periksa harga, stok, dan halaman produk yang ditautkan.`);
  if (money && cur.tanpaModal > 0) add('info', `${cur.tanpaModal} pesanan kreator belum bisa dihitung untungnya`, 'Isi modal (HPP) produk di menu Toko supaya untung per kreator dan keputusan tarif akurat.');
  if (money) { const m = cur.margin; if (m != null && m > 0) { const mahal = perf.filter(x => x.rate_card > 0 && x.video > 0 && x.omzet / x.video * m < x.rate_card); if (mahal.length) add('warn', `Tarif ${mahal.length} kreator belum tertutup rata-rata omzet per videonya`, `${nama(mahal)}. Dihitung: omzet per video × margin ${(m * 100).toFixed(1).replace('.', ',')}% lebih kecil dari tarif. Gunakan menu "Cek tarif" untuk rincian.`); } }
  if (ruleKosong(rule)) add('info', 'Aturan reward bulanan belum diatur', 'Isi tingkat omzet dan bonus di tab Reward supaya perhitungan bulanan bisa jalan.');
  if (pipe.perluDihubungi.length) add('info', `${pipe.perluDihubungi.length} calon kreator belum dihubungi ≥7 hari`, `${nama(pipe.perluDihubungi)}. Kirim pesan pembuka dari template Broadcast.`);
  if (P && P.hari >= 3 && cur.pesanan === 0) add('warn', 'Tidak ada penjualan dari kreator pada periode ini', 'Periksa sinkron afiliasi di menu Toko (Catatan koneksi) dan apakah ada kampanye yang berjalan.');
  if (!out.length) add('ok', 'Tidak ada hal mendesak', 'Tidak ada aturan peringatan yang terpicu pada periode ini.');
  return out;
}

// CTR video yang tinggi (kuartil teratas di antara video bertayangan >= 1.000) tetapi tanpa GMV 30 hari: keduanya angka TikTok untuk jendela 30 hari yang sama.
export function statVideo(rows) {
  const c = rows.map(v => Number(v.ctr)).filter(Number.isFinite).sort((a, b) => a - b);
  if (c.length < 8) return { n: c.length, q3: null, kandidat: 0 };
  const q3 = c[Math.floor(0.75 * (c.length - 1))];
  return { n: c.length, q3, kandidat: rows.filter(v => Number(v.ctr) >= q3 && !(Number(v.gmv) > 0)).length };
}
