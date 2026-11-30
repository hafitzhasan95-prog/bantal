import { $, esc, ic, api, S, can, num, rp, tgl, pfDot, PF, head, badge, empty, openModal, closeModal, toast, fail } from './core.js';

let prods = [];
export async function pageToko() {
  const [shops, pl, clog] = await Promise.all([api('/api/shops'), api('/api/products-list'), can('toko:kelola') ? api('/api/connlog') : Promise.resolve([])]);
  S.shops = shops; prods = pl;
  const m = (location.hash.split('?')[1] || '').split('&').map(x => x.split('=')).reduce((o, [k, v]) => (o[k] = decodeURIComponent(v || ''), o), {});
  const c = S.me.configured, hasDemo = shops.some(s => s.demo), kelola = can('toko:kelola'), ubah = can('data:ubah');
  const stat = s => s.demo ? badge('Data contoh', 'info') : s.last_error ? badge('Bermasalah', 'bad') : s.last_sync ? badge('Terhubung', 'ok') : badge('Menunggu data', 'warn');
  return head('Toko & pengaturan', 'store', 'Hubungkan toko, isi modal produk, dan atur data.', kelola ? `<button class="btn primary" id="syncAll">${ic('refresh', 16)} Sinkronkan semua</button>` : '') + `
  ${m.ok ? `<div class="notice ok">${esc(m.ok)}</div>` : ''}${m.err ? `<div class="notice">${esc(m.err)}</div>` : ''}
  <div class="card"><div class="ch"><h3>Apa yang tersinkron otomatis?</h3></div><div class="tw"><table style="min-width:0"><thead><tr><th>Data</th><th>TikTok Shop (API)</th><th>Shopee (impor Excel)</th></tr></thead><tbody>
    <tr><td>Pesanan, produk terjual</td><td>${badge('Otomatis', 'ok')}</td><td>${badge('Impor', 'ok')}</td></tr>
    <tr><td>Uang cair per pesanan</td><td>${badge('Otomatis', 'ok')} <span class="small mut">belum teruji</span></td><td>${badge('Impor', 'ok')}</td></tr>
    <tr><td>Stok produk</td><td>${badge('Otomatis', 'ok')}</td><td>${badge('Belum', 'warn')}</td></tr>
    <tr><td>Rincian biaya marketplace</td><td>${badge('Belum', 'warn')}</td><td>${badge('Impor', 'ok')}</td></tr>
    <tr><td>Biaya iklan</td><td>${badge('Manual / impor', 'bad')}</td><td>${badge('Sebagian', 'warn')}</td></tr>
    <tr><td>Nama kreator dan komisi</td><td>${badge('Manual / impor', 'bad')}</td><td>${badge('Komisi saja', 'warn')}</td></tr></tbody></table></div></div>
  ${ubah ? `<div class="card" id="impCard"><div class="ch"><h3>Impor dari Seller Center (Excel)</h3></div>
    <p class="mut small" style="margin:0 0 12px">Cara tercepat memakai data asli tanpa menunggu API. Saat ini mendukung <b>Shopee</b>: ekspor <b>Pesanan Saya</b> dan <b>Penghasilan Saya → Sudah Dilepas</b>. Pilih keduanya sekaligus. Impor ulang aman: pesanan yang sama diperbarui, bukan digandakan.</p>
    <div class="drop"><input type="file" id="impFiles" multiple accept=".xlsx"><span class="small mut" id="impFileInfo">Belum ada file dipilih. Format .xlsx, maksimal 40 MB per file.</span></div>
    <div class="grid g2" style="margin-top:12px"><label class="f">Masukkan ke toko<select id="impShop"><option value="new">Toko Shopee baru</option>${shops.filter(x => x.platform === 'shopee' && !x.demo).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
      <label class="f" id="impNameWrap">Nama toko baru<small>Kosongkan untuk memakai nama dari file</small><input id="impName" placeholder="Contoh: Toko Saya"></label></div>
    ${hasDemo && kelola ? '<label class="chk" style="margin-top:12px"><input type="checkbox" id="impDemo" checked> Hapus data contoh setelah impor berhasil</label>' : ''}
    <div class="actions" style="margin-top:12px"><button class="btn primary" id="impGo">Impor sekarang</button></div></div>` : ''}
  ${kelola ? `<div class="grid g2">${['tiktok', 'shopee'].map(p => `<div class="card"><div class="ch"><h3>${pfDot(p)}Hubungkan ${PF[p]}</h3></div>
      <p class="mut small" style="margin:0 0 10px">${p === 'tiktok' ? 'TikTok Shop Partner API: pesanan, pencairan, produk, stok.' : 'Shopee Open Platform: pesanan, pencairan, produk, stok, iklan.'}</p>
      ${c[p] ? `<a class="btn primary" href="/auth/${p}/start">${ic('link', 16)} Hubungkan toko ${PF[p]}</a><p class="small mut" style="margin:10px 0 0">Redirect URL yang harus terdaftar di ${PF[p]}:<br><code>${esc(S.me.baseUrl)}/auth/${p}/callback</code></p>` : `<div class="notice">Belum terisi di Environment Variables: <b>${esc((S.me.missing?.[p] || []).join(', ') || '-')}</b><br><span class="small">Di Vercel: Settings → Environment Variables, isi lalu <b>Redeploy</b>, kemudian muat ulang halaman ini. (Di komputer sendiri: isi di <code>.env</code> dan jalankan ulang.)</span></div>
      <details><summary>Cara mendapatkan kunci ${PF[p]}</summary><p class="small mut" style="margin:8px 0 0">Lihat berkas <code>PANDUAN-API.md</code> di repositori (folder <code>toko-hub</code>).</p></details>`}</div>`).join('')}</div>` : ''}
  <div class="card"><div class="ch"><h3>Toko Anda</h3></div><div class="tw"><table><thead><tr><th>Toko</th><th>Status</th><th>Terakhir diperbarui</th><th></th></tr></thead><tbody>
  ${shops.map(s => `<tr><td>${pfDot(s.platform)}<b>${esc(s.name)}</b>${s.last_error ? `<span class="sub down">${esc(s.last_error)}</span>` : ''}</td><td>${stat(s)}</td><td>${s.last_sync ? tgl(s.last_sync) + ' ' + s.last_sync.slice(11, 16) + ' UTC' : '-'}</td><td class="right nowrap">${kelola ? `${s.demo ? '' : `<button class="btn sm" data-sync="${s.id}">Sinkron</button> `}<button class="btn sm danger" data-delshop="${s.id}">Hapus</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="4">${empty('Belum ada toko. Impor data Excel atau hubungkan toko di atas.')}</td></tr>`}</tbody></table></div>
  ${kelola ? `<div class="actions" style="justify-content:flex-start;margin-top:12px">${hasDemo ? `<button class="btn danger sm" id="delDemo">${ic('trash', 14)} Hapus data contoh</button>` : '<button class="btn sm" id="loadDemo">Muat data contoh</button>'}</div>` : ''}</div>
  ${kelola ? `<div class="card"><details ${clog.some(e => !e.ok) ? 'open' : ''}><summary>Catatan koneksi (untuk diagnosa)</summary><p class="mut small" style="margin:8px 0">Jika koneksi TikTok/Shopee bermasalah, foto bagian ini dan kirim ke Claude. Tidak berisi kunci atau token.</p>
    <div class="tw"><table style="min-width:0"><thead><tr><th>Waktu</th><th>Dari</th><th>Langkah</th><th>Hasil</th></tr></thead><tbody>${clog.map(e => `<tr><td class="nowrap">${esc(new Date(e.t).toLocaleTimeString('id-ID'))}</td><td>${esc(e.src)}</td><td>${esc(e.step)}</td><td>${badge(e.ok ? 'OK' : 'GAGAL', e.ok ? 'ok' : 'bad')} <span class="small">${esc(e.msg)}</span></td></tr>`).join('') || `<tr><td colspan="4">${empty('Belum ada kejadian.')}</td></tr>`}</tbody></table></div></details></div>` : ''}
  ${kelola ? `<div class="card"><details><summary>Uji koneksi kreator &amp; afiliasi TikTok (diagnostik)</summary><p class="mut small" style="margin:8px 0">Setelah menambah izin Affiliate di Partner Center, tekan <b>Hubungkan toko TikTok</b> lagi (otorisasi ulang), lalu tekan tombol ini. Aplikasi mencoba beberapa endpoint (hanya baca) dan menampilkan izin yang benar-benar ada di token serta <b>bentuk</b> respons (nama bidang saja, tanpa nama kreator atau data pembeli). Salin hasilnya ke Claude.</p><button class="btn" id="ujiKreator">Jalankan uji</button><pre id="ujiOut" class="small" style="white-space:pre-wrap;word-break:break-word;margin:12px 0 0"></pre></details></div>` : ''}
  ${ubah ? `<div class="card" id="hppCard"><div class="ch"><h3>Modal produk (HPP) dan stok</h3></div><p class="mut small" style="margin:0 0 12px">Isi harga modal per produk supaya laba bersih akurat. Tersimpan otomatis. Berlaku untuk semua toko yang menjual SKU yang sama.</p>
  <div class="tw"><table><thead><tr><th>Produk</th><th class="n">Modal per pcs (Rp)</th><th class="n">Stok</th><th class="n adv">Ingatkan jika stok ≤</th></tr></thead><tbody>
  ${prods.map(p => `<tr><td>${esc(p.name)}<span class="sub">${p.sku !== p.name ? esc(p.sku) : ''}</span></td><td class="n"><input data-hpp="${esc(p.sku)}" inputmode="numeric" value="${p.hpp != null && !p.kosong ? Math.round(p.hpp) : ''}" placeholder="${p.hpp == null || p.kosong ? 'isi modal' : ''}" class="${p.hpp == null || p.kosong ? 'need' : ''}" style="width:150px;text-align:right"></td><td class="n">${p.stock ?? '-'}</td><td class="n adv"><input data-min="${esc(p.sku)}" inputmode="numeric" value="${p.min_stock ?? ''}" style="width:90px;text-align:right"></td></tr>`).join('') || `<tr><td colspan="4">${empty('Produk akan muncul setelah toko tersinkron.')}</td></tr>`}</tbody></table></div>
  <details style="margin-top:14px"><summary>Isi modal banyak produk sekaligus (dari Excel)</summary><p class="mut small">Tempel tabel dengan judul kolom <code>sku, hpp</code>.</p><textarea id="impHppText" placeholder="sku;hpp&#10;MKN-01;82000"></textarea><div class="actions" style="margin-top:8px"><button class="btn primary sm" id="impHppGo">Impor modal</button></div></details></div>` : ''}`;
}

// Vercel membatasi badan permintaan 4,5 MB. File yang lebih besar dikirim dalam potongan 3 MB, lalu digabung dan diimpor oleh server.
const CHUNK = 3 * 1024 * 1024, DIRECT = 4e6;
const randId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
async function post(url, body, tries = 1) {
  let last;
  for (let t = 0; t < tries; t++) {
    try { const r = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream' } }); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.error || `Gagal (HTTP ${r.status})`); return j; }
    catch (e) { last = e; if (/^(Unggahan|Format|Potongan|File|Toko|Data)/.test(e.message)) break; }   // galat dari server tidak diulang; hanya gangguan jaringan
  }
  throw last;
}
async function uploadShopee(file, shop, name, onProgress) {
  const q = `shop=${encodeURIComponent(shop)}&name=${encodeURIComponent(name)}`;
  if (file.size <= DIRECT) return post(`/api/import/shopee?${q}`, file);
  const id = randId(), n = Math.ceil(file.size / CHUNK);
  for (let i = 0; i < n; i++) { onProgress(`${i + 1}/${n}`); await post(`/api/import/chunk?id=${id}&i=${i}&n=${n}`, file.slice(i * CHUNK, (i + 1) * CHUNK), 3); }
  onProgress('memproses');
  return post(`/api/import/shopee?upload=${id}&n=${n}&${q}`);
}
async function doImport(btn) {
  const files = [...($('#impFiles').files || [])]; if (!files.length) return toast('Pilih file .xlsx dulu', true);
  files.sort((a, b) => (/pesanan|order/i.test(b.name) ? 1 : 0) - (/pesanan|order/i.test(a.name) ? 1 : 0));
  let shop = $('#impShop').value; const name = $('#impName')?.value || '', reps = [], errs = []; btn.disabled = true;
  for (let i = 0; i < files.length; i++) {
    btn.textContent = `Mengimpor ${i + 1}/${files.length}...`;
    try {
      const j = await uploadShopee(files[i], shop, name, p => { btn.textContent = `Mengimpor ${i + 1}/${files.length} (${p})...`; });
      reps.push({ file: files[i].name, ...j }); shop = String(j.tokoId);
    } catch (e) { errs.push(`${files[i].name}: ${e.message}`); }
  }
  btn.disabled = false; btn.textContent = 'Impor sekarang';
  if (reps.length && $('#impDemo')?.checked) { try { await api('/api/demo', { method: 'DELETE' }); } catch {} }
  S.shops = await api('/api/shops');
  const li = reps.map(r => r.jenis === 'Pesanan Shopee'
    ? `<div class="rep"><b>${ic('box', 15)} ${esc(r.file)}</b><span>${num(r.pesanan)} pesanan (${tgl(r.dari)} s/d ${tgl(r.sampai)}), ${num(r.produk)} produk dikenali.</span></div>`
    : `<div class="rep"><b>${ic('wallet', 15)} ${esc(r.file)}</b><span>${num(r.pesananCair)} pesanan cair, total <b>${rp(r.totalDilepas)}</b> (${tgl(r.dari)} s/d ${tgl(r.sampai)}).</span>
      ${r.cocokRingkasan === true ? `<span class="okline">Cocok dengan angka "Total yang Dilepas" di ringkasan Shopee.</span>` : r.cocokRingkasan === false ? `<span class="warnline">Tidak sama dengan ringkasan Shopee (${rp(r.ringkasanShopee)}). Periksa filenya.</span>` : ''}
      ${r.tanpaRincianProduk ? `<span class="warnline">${num(r.tanpaRincianProduk)} pesanan cair (${rp(r.nilaiTanpaRincian)}) dibuat sebelum rentang file Pesanan, jadi variasi produknya tidak diketahui. Ekspor Pesanan mulai tanggal lebih awal lalu impor lagi.</span>` : ''}
      ${r.pesananAfiliasi ? `<span>${num(r.pesananAfiliasi)} pesanan memakai afiliasi Shopee (komisi ${rp(r.komisiAfiliasi)}).</span>` : ''}${r.isiSaldoIklan ? `<span>${rp(r.isiSaldoIklan)} isi saldo iklan otomatis sudah dipotong dari pencairan.</span>` : ''}</div>`).join('');
  openModal(`<h2>${reps.length ? 'Impor selesai' : 'Impor gagal'}</h2>${li}${errs.length ? `<div class="notice">${errs.map(esc).join('<br>')}</div>` : ''}${reps.length ? `<div class="note">${ic('info', 16)}<div>Langkah berikutnya: isi <b>modal (HPP)</b> tiap produk. Tanpa itu, laba bersih belum bisa dihitung.</div></div>` : ''}
    <div class="actions" style="margin-top:14px"><button class="btn" data-go="#/toko" data-scroll="#hppCard">Isi modal produk</button><button class="btn primary" data-go="#/dashboard">Lihat Ringkasan</button></div>`, true);
  S.refresh();
}
const fmtUji = r => (r.hasil || []).map(s => [`Toko: ${s.toko}`,
  s.error ? `  GAGAL: ${s.error}` : `  Izin (scope) pada token: ${s.scopes ? (s.scopes.join(', ') || '(daftar kosong)') : '(TikTok tidak mengirim daftar izin)'}`,
  ...(s.groups || []).flatMap(g => [...(g.ok ? [`  [${g.name}] BERHASIL lewat ${g.path}`, `    bentuk: ${g.shape}`] : [`  [${g.name}] GAGAL:`, ...g.tries.map(x => `    ${x.path} -> ${x.error}`)]),
    ...(g.invalidVersions?.length ? [`    versi API ditolak TikTok (Invalid API version): ${g.invalidVersions.join(', ')}`] : [])])].join('\n')).join('\n\n') || 'Belum ada toko TikTok yang terhubung.';
document.addEventListener('click', async e => {
  const t = e.target.closest('button,[data-sync],[data-delshop]'); if (!t) return;
  try {
    if (t.id === 'ujiKreator') {
      const old = t.textContent; t.disabled = true; t.textContent = 'Menguji…';
      try { $('#ujiOut').textContent = fmtUji(await api('/api/uji-kreator', { method: 'POST' })); } finally { t.disabled = false; t.textContent = old; }
      return;
    }
    if (t.id === 'impGo') return doImport(t);
    if (t.dataset.go) { closeModal(); location.hash = t.dataset.go; setTimeout(() => $(t.dataset.scroll || 'body')?.scrollIntoView({ behavior: 'smooth' }), 400); return; }
    if (t.id === 'syncAll') { t.disabled = true; t.textContent = 'Mengambil data...'; const r = await api('/api/sync', { method: 'POST' }); const bad = r.results.filter(x => !x.ok || x.warning); toast(bad.length ? 'Selesai, ada catatan: ' + (bad[0].error || bad[0].warning) : 'Data berhasil diperbarui', !!bad.length); return S.refresh(); }
    if (t.dataset.sync) { t.disabled = true; t.textContent = '...'; const r = await api(`/api/shops/${t.dataset.sync}/sync`, { method: 'POST' }); toast(r.ok ? 'Berhasil disinkronkan' : r.error, !r.ok); return S.refresh(); }
    if (t.dataset.delshop) { if (confirm('Hapus toko ini beserta SEMUA datanya di aplikasi? (Toko di marketplace tidak terpengaruh)')) { await api('/api/shops/' + t.dataset.delshop, { method: 'DELETE' }); S.shops = []; toast('Toko dihapus'); S.refresh(); } return; }
    if (t.id === 'delDemo') { if (confirm('Hapus semua data contoh?')) { await api('/api/demo', { method: 'DELETE' }); S.shops = []; toast('Data contoh dihapus'); S.refresh(); } return; }
    if (t.id === 'loadDemo') { await api('/api/demo', { method: 'POST' }); S.shops = []; toast('Data contoh dimuat'); return S.refresh(); }
    if (t.id === 'impHppGo') { const r = await api('/api/import/hpp', { method: 'POST', body: { text: $('#impHppText').value } }); toast(`Modal ${r.diperbarui} produk diperbarui`); return S.refresh(); }
  } catch (er) { fail(er); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.id === 'impShop') return $('#impNameWrap').classList.toggle('hidden', t.value !== 'new');
    if (t.id === 'impFiles') return void ($('#impFileInfo').textContent = t.files.length ? [...t.files].map(f => f.name).join(', ') : 'Belum ada file dipilih.');
    if (t.dataset.hpp) { await api('/api/products/' + encodeURIComponent(t.dataset.hpp), { method: 'PUT', body: { hpp: t.value.replace(/[^\d.]/g, '') } }); t.classList.remove('need'); toast('Modal tersimpan'); }
    if (t.dataset.min) { await api('/api/products/' + encodeURIComponent(t.dataset.min), { method: 'PUT', body: { min_stock: t.value } }); toast('Tersimpan'); }
  } catch (er) { fail(er); }
});
