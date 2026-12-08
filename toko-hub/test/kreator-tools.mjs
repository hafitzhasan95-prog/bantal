// Menguji alat hitung Kreator (fungsi murni): kelompok, keterlibatan, cek tarif, tautan, template, WhatsApp, reward, SPK, CSV.
import assert from 'node:assert/strict';
import { tierOf, engagement, posisiEr, ratecard, parsePostUrl, hostTikTokOk, renderTemplate, waNumber, waLink, cleanRule, hitungReward, buatSpk, toCsv, rekomendasi, statVideo, cleanRewardConfig, aturanUntuk, targetBerikut, ruleKosong } from '../lib/kreator-tools.js';
import { resolveShort } from '../lib/routes-kreator.js';

let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
console.log('Alat hitung Kreator');

await ok('kelompok kreator menurut pengikut (batas 10 rb, 100 rb, 1 jt) dan data kosong', () => {
  assert.equal(tierOf(9999), 'nano'); assert.equal(tierOf(10000), 'mikro'); assert.equal(tierOf(99999), 'mikro'); assert.equal(tierOf(100000), 'makro'); assert.equal(tierOf(1e6), 'mega');
  assert.equal(tierOf(null), null); assert.equal(tierOf(''), null); assert.equal(tierOf(-5), null); assert.equal(tierOf('abc'), null);
});
await ok('keterlibatan: ER per tayangan & per pengikut dihitung dari suka+komentar+bagikan', () => {
  const r = engagement({ views: 1000, likes: 50, comments: 10, shares: 5, followers: 5000 });
  assert.equal(r.ok, true); assert.equal(r.interaksi, 65); assert.equal(r.erTayang, 0.065); assert.equal(r.erPengikut, 0.013); assert.deepEqual(r.catatan, []);
});
await ok('keterlibatan: data kurang diberi catatan, bukan angka karangan; interaksi > tayangan diperingatkan; semua kosong ditolak', () => {
  const a = engagement({ likes: 10 }); assert.equal(a.erTayang, null); assert.equal(a.erPengikut, null); assert.equal(a.catatan.length, 2);
  const b = engagement({ views: 10, likes: 50 }); assert.ok(b.catatan.some(c => /lebih besar dari tayangan/.test(c)));
  assert.equal(engagement({ views: 1000 }).ok, false); assert.equal(engagement({}).ok, false);
  assert.equal(engagement({ views: 0, likes: 5 }).erTayang, null, 'tayangan 0 tidak boleh membagi dengan nol');
});
await ok('posisi ER dibanding video toko sendiri; kurang dari 5 data tidak diberi label', () => {
  const all = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1];
  assert.equal(posisiEr(0.1, all).label, 'di atas rata-rata toko'); assert.equal(posisiEr(0.01, all).label, 'di bawah rata-rata toko'); assert.equal(posisiEr(0.05, all).label, 'sekitar rata-rata toko');
  assert.equal(posisiEr(0.05, [0.01, 0.02]).label, null); assert.equal(posisiEr(null, all).label, null);
});
await ok('cek tarif: titik impas, untung diharapkan, dan tiga vonis (layak / tipis / tidak layak)', () => {
  const layak = ratecard({ tarif: 500000, omzetPerVideo: 5e6, margin: 0.2, tayangan: 100000, nVideo: 5 });
  assert.equal(layak.titikImpasOmzet, 2500000); assert.equal(layak.untungDiharapkan, 500000); assert.equal(layak.rasio, 2); assert.equal(layak.vonis, 'layak'); assert.equal(layak.cpm, 5000);
  const tipis = ratecard({ tarif: 500000, omzetPerVideo: 3e6, margin: 0.2, nVideo: 5 }); assert.equal(tipis.vonis, 'tipis'); assert.equal(tipis.untungDiharapkan, 100000); assert.equal(tipis.roi, 0.2);
  const rugi = ratecard({ tarif: 500000, omzetPerVideo: 2e6, margin: 0.2, nVideo: 5 }); assert.equal(rugi.vonis, 'tidak-layak'); assert.equal(rugi.untungDiharapkan, -100000);
});
await ok('cek tarif: tanpa dasar tidak dinilai (bukan ditebak); data historis sedikit diberi catatan; tarif wajib', () => {
  assert.equal(ratecard({ tarif: 1000, omzetPerVideo: null, margin: 0.2 }).vonis, 'tidak-bisa-dinilai');
  assert.equal(ratecard({ tarif: 1000, omzetPerVideo: 5000, margin: null }).vonis, 'tidak-bisa-dinilai');
  assert.match(ratecard({ tarif: 1000, omzetPerVideo: 5000, margin: 0 }).alasan, /nol atau negatif/);
  assert.equal(ratecard({ tarif: 1000, omzetPerVideo: 5000, margin: -0.1 }).vonis, 'tidak-bisa-dinilai');
  assert.ok(ratecard({ tarif: 1000, omzetPerVideo: 9000, margin: 0.5, nVideo: 2 }).catatan.some(c => /2 video/.test(c)));
  assert.equal(ratecard({}).ok, false); assert.equal(ratecard({ tarif: 0 }).ok, false);
});
await ok('tautan postingan: video panjang, tautan pendek, profil, Instagram, host lain, dan masukan tidak valid', () => {
  const a = parsePostUrl('https://www.tiktok.com/@dinda.rahma/video/7123456789012345678?is_from_webapp=1'); assert.deepEqual([a.platform, a.username, a.videoId, a.pendek], ['tiktok', 'dinda.rahma', '7123456789012345678', false]);
  assert.equal(parsePostUrl('https://vt.tiktok.com/ZSabc123/').pendek, true); assert.equal(parsePostUrl('https://vm.tiktok.com/ZSabc123/').pendek, true); assert.equal(parsePostUrl('https://www.tiktok.com/t/ZSabc123/').pendek, true);
  assert.deepEqual([parsePostUrl('https://www.tiktok.com/@dinda').profil, parsePostUrl('https://www.tiktok.com/@dinda').videoId], [true, null]);
  assert.equal(parsePostUrl('https://www.instagram.com/reel/abc/').platform, 'instagram'); assert.equal(parsePostUrl('https://contoh.com/x').platform, 'lain');
  for (const bad of ['', null, 'bukan url', 'javascript:alert(1)', 'ftp://tiktok.com/@a/video/1234567890']) assert.equal(parsePostUrl(bad), null, String(bad));
});
await ok('hanya host TikTok yang boleh diikuti saat membuka tautan pendek', () => {
  for (const h of ['vm.tiktok.com', 'vt.tiktok.com', 'www.tiktok.com', 'tiktok.com', 'm.tiktok.com']) assert.equal(hostTikTokOk(h), true, h);
  for (const h of ['evil.com', 'tiktok.com.evil.com', 'xtiktok.com', 'tiktok.co', '', null, '127.0.0.1', 'vm.tiktok.com.evil.com']) assert.equal(hostTikTokOk(h), false, String(h));
});
await ok('membuka tautan pendek: mengikuti pengalihan ke video; menolak alamat non-TikTok, http, dan tanpa tujuan', async () => {
  const mk = map => async url => { const loc = map[url]; return { headers: { get: k => (k === 'location' ? loc : null) } }; };
  const r = await resolveShort('https://vt.tiktok.com/ZSabc/', mk({ 'https://vt.tiktok.com/ZSabc/': 'https://www.tiktok.com/@dinda/video/7123456789012345678?x=1' }));
  assert.equal(r.videoId, '7123456789012345678'); assert.equal(r.username, 'dinda');
  assert.equal(await resolveShort('https://vt.tiktok.com/ZSabc/', mk({ 'https://vt.tiktok.com/ZSabc/': 'https://evil.com/@a/video/7123456789012345678' })), null);
  assert.equal(await resolveShort('https://vt.tiktok.com/ZSabc/', mk({ 'https://vt.tiktok.com/ZSabc/': 'http://www.tiktok.com/@a/video/7123456789012345678' })), null);
  assert.equal(await resolveShort('https://vt.tiktok.com/ZSabc/', mk({})), null);
  assert.equal(await resolveShort('http://vt.tiktok.com/ZSabc/', mk({})), null);
  const loop = { 'https://vt.tiktok.com/a': 'https://vt.tiktok.com/b', 'https://vt.tiktok.com/b': 'https://vt.tiktok.com/a' }; assert.equal(await resolveShort('https://vt.tiktok.com/a', mk(loop)), null, 'pengalihan berputar harus berhenti');
  assert.equal(await resolveShort('https://vt.tiktok.com/a', async () => { throw new Error('jaringan'); }), null);
});
await ok('template: variabel diisi; yang kosong dan yang tidak dikenal dilaporkan, tidak diganti diam-diam', () => {
  const r = renderTemplate('Halo {nama}, {foo} komisi {komisi} {NAMA}', { nama: 'Dinda' });
  assert.equal(r.text, 'Halo Dinda, {foo} komisi {komisi} Dinda'); assert.deepEqual(r.kosong, ['komisi']); assert.deepEqual(r.tidakDikenal, ['foo']);
  assert.equal(renderTemplate('tanpa variabel', {}).text, 'tanpa variabel');
});
await ok('nomor WhatsApp: berbagai format Indonesia dinormalkan; yang tidak masuk akal ditolak', () => {
  for (const x of ['0812-3456-7890', '+62 812 3456 7890', '6281234567890', '081234567890', '+6281234567890', '0062 812 3456 7890']) assert.equal(waNumber(x), '6281234567890', x);
  assert.equal(waNumber('812345678'), '62812345678');
  for (const x of ['', null, '123', 'abc', '0']) assert.equal(waNumber(x), null, String(x));
  assert.equal(waLink('08123456789', 'Halo & selamat'), 'https://wa.me/628123456789?text=Halo%20%26%20selamat'); assert.equal(waLink('abc', 'x'), null);
});
await ok('reward: tingkat tertinggi yang tercapai, bonus per video, syarat minimal video, batas maksimal', () => {
  const rule = cleanRule({ tiers: [{ min: 5e6, bonus: 100000, persen: 2 }, { min: 1e6, bonus: 50000 }], bonusPerVideo: 10000, minVideo: 2, maks: 400000 });
  assert.deepEqual(rule.tiers.map(t => t.min), [1e6, 5e6], 'tingkat diurutkan naik');
  const a = hitungReward(rule, { omzet: 6e6, videoAktif: 3 }); assert.deepEqual([a.tier, a.bonusTier, a.bonusVideo, a.bonus, a.layak, a.dipotongMaks], [5e6, 220000, 30000, 250000, true, false]);
  const b = hitungReward(rule, { omzet: 6e6, videoAktif: 1 }); assert.deepEqual([b.layak, b.bonus], [false, 0]);
  const c = hitungReward(rule, { omzet: 500000, videoAktif: 5 }); assert.deepEqual([c.tier, c.bonus], [null, 50000]);
  const d = hitungReward(rule, { omzet: 6e6, videoAktif: 30 }); assert.deepEqual([d.bonus, d.dipotongMaks], [400000, true]);
  const e = hitungReward(rule, { omzet: 1e6, videoAktif: 2 }); assert.equal(e.tier, 1e6, 'tepat di batas termasuk tingkat itu'); assert.equal(e.bonus, 70000);
});
await ok('aturan reward: persen > 100 ditolak; tingkat tanpa bonus dibuang; masukan sampah jadi aturan kosong', () => {
  assert.throws(() => cleanRule({ tiers: [{ min: 1, persen: 150 }] }), /100/);
  assert.equal(cleanRule({ tiers: [{ min: 1000, bonus: 0, persen: 0 }, { min: 'x', bonus: 5 }] }).tiers.length, 0);
  assert.deepEqual(cleanRule(null), { tiers: [], bonusPerVideo: 0, minVideo: 0, maks: 0 }); assert.deepEqual(cleanRule('abc'), { tiers: [], bonusPerVideo: 0, minVideo: 0, maks: 0 });
});
await ok('konfigurasi reward: level bernama, dasar hitung, aturan untuk level, tingkat berikutnya', () => {
  const c = cleanRewardConfig({ tiers: [{ min: 1e6, bonus: 50000 }], dasar: 'aneh', levels: [{ name: ' Emas ', tiers: [{ min: 5e5, bonus: 90000 }] }, { name: '', tiers: [{ min: 1, bonus: 1 }] }] });
  assert.equal(c.dasar, 'bukan-batal', 'dasar tidak dikenal kembali ke bawaan'); assert.deepEqual(c.levels.map(l => l.name), ['Emas'], 'nama dipangkas, level tanpa nama dibuang');
  assert.equal(cleanRewardConfig({ dasar: 'selesai' }).dasar, 'selesai'); assert.deepEqual(cleanRewardConfig(null).levels, []); assert.equal(cleanRewardConfig({ levels: Array.from({ length: 12 }, (_, i) => ({ name: 'L' + i })) }).levels.length, 8, 'paling banyak 8 level');
  assert.throws(() => cleanRewardConfig({ levels: [{ name: 'Standar' }] }), /Standar/); assert.throws(() => cleanRewardConfig({ levels: [{ name: 'A' }, { name: 'a' }] }), /dua kali/);
  assert.equal(aturanUntuk(c, 'Emas').nama, 'Emas'); assert.equal(aturanUntuk(c, 'Emas').rule.tiers[0].bonus, 90000); assert.equal(aturanUntuk(c, 'Tidak ada').nama, 'Standar'); assert.equal(aturanUntuk(c, null).rule, c);
  assert.deepEqual(targetBerikut(c, { omzet: 400000, videoAktif: 1 }), { min: 1e6, kurang: 600000, bonus: 50000 }); assert.equal(targetBerikut(c, { omzet: 1e6, videoAktif: 1 }), null);
  assert.equal(ruleKosong(cleanRewardConfig({})), true); assert.equal(ruleKosong(cleanRewardConfig({ levels: [{ name: 'A', tiers: [{ min: 1, bonus: 5 }] }] })), false, 'level berisi aturan = tidak kosong'); assert.equal(ruleKosong(cleanRewardConfig({ levels: [{ name: 'A' }] })), true);
});
await ok('SPK: memuat para pihak, fee, komisi, periode, dan catatan bukan nasihat hukum', () => {
  const s = buatSpk({ pihak1: 'Toko Maju', creator: { name: 'Dinda', handle: '@dinda', address: 'Jl. Mawar 1' }, campaign: { name: 'Promo Akhir Tahun', start_day: '2026-12-01', end_day: '2026-12-31' }, tarif: 500000, komisiPersen: 12, jumlahVideo: 3, pembayaran: 'setelah posting', tanggal: '2026-11-30' });
  const t = JSON.stringify(s); assert.match(t, /Toko Maju/); assert.match(t, /Dinda \(@dinda\)/); assert.match(t, /Jl\. Mawar 1/); assert.match(t, /Promo Akhir Tahun/); assert.match(t, /500[.,]000/); assert.match(t, /12%/); assert.match(t, /3 konten video/);
  assert.match(t, /1 Desember 2026 sampai 31 Desember 2026/); assert.match(s.catatan, /bukan nasihat hukum/); assert.equal(s.tanggal, '30 November 2026'); assert.ok(s.pasal.length >= 8);
  const k = buatSpk({ creator: { name: 'X' }, tarif: null }); assert.match(JSON.stringify(k), /Fee tetap: tidak ada/);
});
await ok('CSV: titik koma + BOM, kutip bila perlu, angka bulat, desimal koma, dan penangkal injeksi rumus', () => {
  const c = toCsv([{ a: 'Dinda; "Rahma"', b: 1500, c: 0.5, d: '=HYPERLINK("x")', e: null, f: '@sum', g: '-1+1' }], [['a', 'Nama'], ['b', 'Omzet'], ['c', 'Rasio'], ['d', 'Rumus'], ['e', 'Kosong'], ['f', 'At'], ['g', 'Min']]);
  assert.ok(c.startsWith('﻿')); const [h, r] = c.slice(1).trim().split('\r\n'); assert.equal(h, 'Nama;Omzet;Rasio;Rumus;Kosong;At;Min');
  assert.equal(r, '"Dinda; ""Rahma""";1500;0,5;"\'=HYPERLINK(""x"")";;\'@sum;\'-1+1');
});
await ok('statistik video: butuh minimal 8 video; kandidat = CTR kuartil teratas dan tanpa GMV 30 hari', () => {
  assert.deepEqual(statVideo([{ ctr: 0.1, gmv: 0 }]), { n: 1, q3: null, kandidat: 0 });
  const rows = Array.from({ length: 12 }, (_, i) => ({ ctr: (i + 1) / 100, gmv: i >= 9 ? 0 : 5000 }));   // ctr 0,01..0,12; tiga teratas tanpa GMV
  const r = statVideo(rows); assert.equal(r.n, 12); assert.equal(r.q3, 0.09); assert.equal(r.kandidat, 3, 'ctr 0,09 (gmv 5000) tidak dihitung; 0,10 / 0,11 / 0,12 tanpa gmv dihitung -> 3');
});
await ok('rekomendasi: aturan dua-periode tidak dipakai pada periode pendek (fluktuasi harian), dipakai bila >= 7 hari', () => {
  const base = { perf: [{ id: 1, name: 'A', omzet: 0, sampel: 0, video: 0 }], perfPrev: [{ id: 1, omzet: 900000 }], vstat: null, pipe: { sampelMenunggu: [], perluDihubungi: [] }, cur: { pesanan: 0, tanpaModal: 0, margin: null }, money: false, rule: { tiers: [{ min: 1, bonus: 1, persen: 0 }], bonusPerVideo: 0 } };
  const judul = P => rekomendasi({ ...base, P }).map(x => x.judul).join(' | ');
  assert.doesNotMatch(judul({ hari: 1 }), /berhenti menjual/); assert.doesNotMatch(judul({ hari: 2 }), /Tidak ada penjualan/); assert.match(judul({ hari: 3 }), /Tidak ada penjualan/);
  assert.match(judul({ hari: 7 }), /1 kreator berhenti menjual/);
  assert.equal(rekomendasi({ ...base, perf: [], perfPrev: [], cur: { pesanan: 5 }, P: { hari: 7 } })[0].level, 'ok', 'tanpa pemicu = "tidak ada hal mendesak"');
});
await ok('rekomendasi: setiap saran menyebut angka; kandidat video, sampel lama, ketergantungan satu kreator, tarif, dan modal kosong terdeteksi sesuai ambangnya', () => {
  const perf = [{ id: 1, name: 'Besar', omzet: 800000, sampel: 0, video: 2, rate_card: 500000 }, { id: 2, name: 'B', omzet: 100000, sampel: 2, video: 1 }, { id: 3, name: 'C', omzet: 100000, sampel: 0, video: 1 }, { id: 4, name: 'D', omzet: 0, sampel: 2, video: 0 }];
  const r = rekomendasi({ perf, perfPrev: perf, vstat: { n: 40, q3: 0.05, kandidat: 6 }, pipe: { sampelMenunggu: [{ name: 'X', hari: 20 }, { name: 'Y', hari: 5 }], perluDihubungi: [{ name: 'Z', hari: 9 }] }, cur: { pesanan: 9, tanpaModal: 4, margin: 0.4 }, money: true, rule: { tiers: [], bonusPerVideo: 0 }, P: { hari: 30 } });
  const all = r.map(x => x.judul + ' ' + x.detail).join(' | ');
  assert.match(all, /1 sampel belum ada posting lebih dari 14 hari/); assert.match(all, /1 kreator menerima ≥2 sampel tanpa penjualan/); assert.match(all, /Besar menyumbang 80% omzet/); assert.match(all, /6 video punya CTR tinggi.*≥ 5,0%.*dari 40 video/);
  assert.match(all, /4 pesanan kreator belum bisa dihitung/); assert.match(all, /Tarif 1 kreator belum tertutup.*margin 40,0%/); assert.match(all, /Aturan reward bulanan belum diatur/); assert.match(all, /1 calon kreator belum dihubungi/);
  for (const x of r) assert.ok(/\d/.test(x.judul + x.detail) || x.level === 'info', x.judul);
  const tanpaUang = rekomendasi({ perf, perfPrev: perf, vstat: null, pipe: { sampelMenunggu: [], perluDihubungi: [] }, cur: { pesanan: 9 }, money: false, rule: { tiers: [{ min: 1, bonus: 1, persen: 0 }], bonusPerVideo: 0 }, P: { hari: 30 } }).map(x => x.judul + x.detail).join(' ');
  assert.doesNotMatch(tanpaUang, /modal|margin|Tarif/i, 'peran tanpa izin keuangan tidak mendapat saran yang membocorkan modal/margin');
});
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
