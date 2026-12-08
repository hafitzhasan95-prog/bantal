import { $, esc, ic, api, S, can, rp, rpS, num, dec, tgl, qs, kpi, head, badge, empty, openModal, closeModal, toast, fail } from './core.js';
import { sumberNote } from './iklan.js';
import { hubTab } from './kreator-hub.js';

const KS = { prospek: ['Calon', ''], dihubungi: ['Sudah dihubungi', 'info'], sampel_dikirim: ['Sampel dikirim', 'warn'], sudah_posting: ['Sudah posting', 'info'], aktif: ['Aktif jualan', 'ok'], berhenti: ['Berhenti', ''] };
const SS = { dikirim: 'Dikirim', diterima: 'Sudah diterima', sudah_posting: 'Sudah posting', tidak_posting: 'Tidak posting' };
const LB = { bintang: ['Sangat untung', 'ok'], baik: ['Untung', 'ok'], pantau: ['Dipantau', 'warn'], rugi: ['Belum balik modal', 'bad'], menunggu: ['Menunggu hasil', 'info'], baru: ['Baru', ''], berhenti: ['Berhenti', ''] };
const TABS = [['laporan', 'Laporan'], ['tugas', 'Tugas'], ['daftar', 'Kreator'], ['video', 'Video'], ['iklan', 'Iklan'], ['kampanye', 'Kampanye'], ['sampel', 'Sampel'], ['reward', 'Reward'], ['alat', 'Alat']];
const kst = { tab: 'laporan', status: 'all', q: '', kind: 'all' };
const KINDL = { kol: 'KOL', afiliasi: 'Afiliasi', ugc: 'UGC' };
const tierOf = f => (f == null || f === '' || !(Number(f) >= 0) ? null : Number(f) < 1e4 ? 'Nano' : Number(f) < 1e5 ? 'Mikro' : Number(f) < 1e6 ? 'Makro' : 'Mega');   // sama dengan lib/kreator-tools.js
let cr = null, samples = [], prodList = [];

export async function pageKreator() {
  [cr, samples] = await Promise.all([api('/api/creators' + qs()), api('/api/samples')]);
  const t = cr.totals, waiting = samples.filter(s => ['dikirim', 'diterima'].includes(s.status)).length, edit = can('kreator:ubah');
  return head('Kreator & KOL', 'users', 'Catat siapa yang diberi sampel, siapa yang sudah posting, dan siapa yang benar-benar menghasilkan penjualan.',
    edit ? `<button class="btn" data-act="prof-import">${ic('download', 16)} Impor profil</button><button class="btn" data-act="aff-import">${ic('download', 16)} Impor afiliasi</button><button class="btn" data-act="sample-new">${ic('gift', 16)} Catat sampel</button><button class="btn primary" data-act="cr-new">${ic('plus', 16)} Tambah kreator</button>` : '') + sumberNote('kreator') + `
  <div class="grid g4">
    ${kpi('Kreator aktif', `${t.aktif} / ${t.kreator}`, 'sudah posting atau jualan', null, { icon: 'users' })}
    ${kpi('Sampel belum posting', num(waiting), 'perlu diingatkan', null, { icon: 'clock' })}
    ${kpi('Modal sampel', rpS(t.biayaSampel), 'total semua sampel', null, { icon: 'gift' })}
    ${kpi('Omzet dari kreator', rpS(t.omzet), `komisi ${rpS(t.komisi)} (termasuk iklan toko)`, null, { icon: 'cart' })}
  </div>
  ${cr.tanpaNama.pesanan ? `<div class="note">${ic('link', 16)}<div><b>Afiliasi tanpa nama kreator:</b> ${num(cr.tanpaNama.pesanan)} pesanan (${rpS(cr.tanpaNama.omzet)} omzet) membayar komisi ${rpS(cr.tanpaNama.komisi)} pada periode ini. File Shopee tidak mencantumkan nama kreatornya.</div></div>` : ''}
  <div class="card"><div class="tabs scrolltabs">${TABS.filter(([k]) => k !== 'iklan' || can('keuangan:lihat')).map(([k, l]) => `<button data-tab="${k}" class="${kst.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="kBody"></div></div>`;
}
export function kreatorBody() {
  const el = $('#kBody'); if (!el || !cr) return; const edit = can('kreator:ubah');
  if (!['daftar', 'sampel'].includes(kst.tab)) return hubTab(kst.tab, el);
  if (kst.tab === 'sampel') {
    const T = S.me.today;
    el.innerHTML = `<div class="tw"><table><thead><tr><th>Kreator</th><th>Produk</th><th>Dikirim</th><th>Status</th><th class="adv">Link video</th><th></th></tr></thead><tbody>
    ${samples.map(s => { const old = ['dikirim', 'diterima'].includes(s.status) && (Date.parse(T) - Date.parse(s.sent_day)) / 864e5 > 14; return `<tr><td>${esc(s.creator_name)}<span class="sub">${esc(s.handle || '')}</span></td><td>${esc(s.product_name)} ×${s.qty}<span class="sub">Modal ${rp(s.cost)}${s.ship_cost ? ` · ongkir ${rp(s.ship_cost)}` : ''}</span></td><td>${tgl(s.sent_day)}${old ? '<span class="sub down">lebih dari 14 hari</span>' : ''}</td>
      <td><select data-sample="${s.id}" ${edit ? '' : 'disabled'}>${Object.entries(SS).map(([k, l]) => `<option value="${k}" ${s.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td class="adv"><input data-url="${s.id}" value="${esc(s.post_url || '')}" placeholder="https://..." style="min-width:160px" ${edit ? '' : 'disabled'}></td><td>${edit ? `<button class="btn sm" data-delsample="${s.id}" title="Hapus">${ic('trash', 14)}</button>` : ''}</td></tr>`; }).join('') || `<tr><td colspan="6">${empty('Belum ada sampel.')}</td></tr>`}</tbody></table></div>`; return;
  }
  const q = kst.q.toLowerCase(), rows = cr.rows.filter(r => (kst.status === 'all' || r.status === kst.status) && (kst.kind === 'all' || (kst.kind === 'none' ? !r.kind : r.kind === kst.kind)) && (!q || (r.name + (r.handle || '')).toLowerCase().includes(q)));
  el.innerHTML = `<div class="toolbar"><div class="search">${ic('search', 16)}<input id="kq" placeholder="Cari kreator" value="${esc(kst.q)}"></div><select id="kst" style="width:auto"><option value="all">Semua status</option>${Object.entries(KS).map(([k, v]) => `<option value="${k}" ${kst.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select><select id="kkind" style="width:auto"><option value="all">Semua jenis</option>${Object.entries(KINDL).map(([k, v]) => `<option value="${k}" ${kst.kind === k ? 'selected' : ''}>${v}</option>`).join('')}<option value="none" ${kst.kind === 'none' ? 'selected' : ''}>Belum dikelompokkan</option></select></div>
  <div class="tw"><table><thead><tr><th>Kreator</th><th>Status kerja sama</th><th class="n">Sampel</th><th class="n adv">Modal sampel</th><th class="n">Omzet</th><th class="n adv">Komisi</th><th class="n adv">Balik modal</th><th>Penilaian</th></tr></thead><tbody>
  ${rows.map(r => { const lb = LB[r.label]; return `<tr class="click" data-cr="${r.id}"><td><b>${esc(r.name)}</b><span class="sub">${esc(r.handle || '')}${KINDL[r.kind] ? ' · ' + KINDL[r.kind] : ''}${tierOf(r.followers) ? ' · ' + tierOf(r.followers) : ''}${r.rate_card ? ' · tarif ' + rp(r.rate_card) : ''}${r.followers ? ' · ' + (r.followers >= 1000 ? dec(r.followers / 1000, 0) + ' rb' : r.followers) + ' pengikut' : ''}</span></td>
    <td><select data-crstatus="${r.id}" ${edit ? '' : 'disabled'}>${Object.entries(KS).map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></td>
    <td class="n">${r.sampelJumlah}<span class="sub">posting ${r.sudahPosting}/${r.sampelJumlah}</span></td><td class="n adv">${rp(r.sampelBiaya)}</td><td class="n">${rp(r.omzetPeriode)}</td><td class="n adv">${rp(r.komisiPeriode)}</td><td class="n adv">${r.perRupiahHpp != null ? dec(r.perRupiahHpp, 0) + 'x' : '-'}</td>
    <td>${badge(lb[0], lb[1])}<span class="sub">${esc(r.labelText)}</span></td></tr>`; }).join('') || `<tr><td colspan="8">${empty('Belum ada kreator.')}</td></tr>`}</tbody></table></div>
  <p class="mut small" style="margin:10px 0 0">"Balik modal" = total omzet dari kreator ÷ modal sampel yang dikirim. Klik baris untuk melihat rincian.</p>`;
}
function creatorForm(c = {}) {
  openModal(`<h2>${c.id ? 'Ubah' : 'Tambah'} kreator</h2><form id="crForm" data-id="${c.id || ''}">
  <div class="form2"><label class="f">Nama<input name="name" required value="${esc(c.name)}"></label><label class="f">Akun TikTok / IG<input name="handle" placeholder="@namakreator" value="${esc(c.handle)}"></label></div>
  <div class="form2"><label class="f">Jumlah pengikut<input name="followers" inputmode="numeric" value="${esc(c.followers)}"></label><label class="f">Nomor WhatsApp<input name="contact" inputmode="tel" value="${esc(c.contact)}"></label></div>
  <div class="form2"><label class="f">Status<select name="status">${Object.entries(KS).map(([k, v]) => `<option value="${k}" ${(c.status || 'prospek') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label><label class="f">Komisi (%)<input name="commission_pct" inputmode="decimal" value="${esc(c.commission_pct)}"></label></div>
  <div class="form2"><label class="f">Jenis<select name="kind"><option value="">— belum dikelompokkan —</option><option value="kol" ${c.kind === 'kol' ? 'selected' : ''}>KOL / influencer</option><option value="afiliasi" ${c.kind === 'afiliasi' ? 'selected' : ''}>Afiliasi</option><option value="ugc" ${c.kind === 'ugc' ? 'selected' : ''}>UGC (pembuat konten)</option></select></label><label class="f">Tarif per video (Rp)<input name="rate_card" inputmode="numeric" value="${esc(c.rate_card)}"></label></div>
  <div class="form2"><label class="f">Tautan profil<input name="profile_url" placeholder="https://www.tiktok.com/@..." value="${esc(c.profile_url)}"></label><label class="f">Alamat kirim sampel<input name="address" value="${esc(c.address)}"></label></div>
  <label class="f">Bidang<input name="niche" placeholder="Contoh: fashion muslim" value="${esc(c.niche)}"></label><label class="f">Catatan<textarea name="notes" style="min-height:70px;font-family:inherit">${esc(c.notes)}</textarea></label>
  <div class="actions">${c.id ? '<button type="button" class="btn danger" data-delcr>Hapus</button>' : ''}<button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
async function creatorDetail(id) {
  const d = await api(`/api/creators/${id}` + qs()), c = d.creator, lb = LB[c.label], edit = can('kreator:ubah'); window.__editCr = c;
  openModal(`<div class="mhead"><div><h2>${esc(c.name)}</h2><span class="mut">${esc(c.handle || '')} ${c.contact ? '· ' + esc(c.contact) : ''}</span></div>${badge(lb[0], lb[1])}</div>
  <div class="grid g3" style="margin:14px 0">${kpi('Omzet total', rpS(c.omzetTotal), '', null)}${kpi('Modal sampel', rpS(c.sampelBiaya), '', null)}${kpi('Posting', `${c.sudahPosting}/${c.sampelJumlah}`, '', null)}</div>
  <p class="mut">${esc(c.labelText)}. ${c.notes ? 'Catatan: ' + esc(c.notes) : ''}</p>
  <h3 style="margin:14px 0 6px">Sampel yang pernah dikirim</h3><div class="tw"><table style="min-width:0"><tbody>${d.samples.map(s => `<tr><td>${tgl(s.sent_day)}</td><td>${esc(s.product_name)} ×${s.qty}</td><td>${SS[s.status]}</td><td>${s.post_url ? `<a href="${esc(s.post_url)}" target="_blank" rel="noopener noreferrer">Lihat video</a>` : ''}</td></tr>`).join('') || '<tr><td>Belum ada</td></tr>'}</tbody></table></div>
  <h3 style="margin:14px 0 6px">Pesanan dari kreator ini (50 terbaru)</h3><div class="tw"><table style="min-width:0"><tbody>${d.orders.map(o => `<tr><td>${tgl(o.day)}</td><td>${esc(o.shop)}</td><td class="n">${rp(o.gross)}</td><td class="n mut">komisi ${rp(o.commission)}</td></tr>`).join('') || '<tr><td>Belum ada penjualan</td></tr>'}</tbody></table></div>
  <div class="actions" style="margin-top:14px">${edit ? `<button class="btn" data-editcr="${c.id}">${ic('edit', 14)} Ubah data</button>` : ''}<button class="btn primary" data-close>Tutup</button></div>`, true);
}
async function sampleModal() {
  if (!prodList.length) prodList = await api('/api/products-list');
  window.__camps = await api('/api/kampanye' + qs()).catch(() => []);
  openModal(`<h2>Catat kirim sampel</h2><form id="smForm"><label class="f">Kreator<select name="creator_id" required>${cr.rows.filter(r => r.status !== 'berhenti').map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
  <div class="form2"><label class="f">Produk<select name="sku" id="smSku">${prodList.map(p => `<option value="${esc(p.sku)}" data-name="${esc(p.name)}">${esc(p.name)}</option>`).join('')}</select></label><label class="f">Jumlah<input name="qty" type="number" min="1" value="1"></label></div>
  <div class="form2"><label class="f">Dari toko<select name="shop_id"><option value="">-</option>${S.shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label class="f">Tanggal kirim<input type="date" name="sent_day" value="${S.me.today}"></label></div>
  <div class="form2"><label class="f">Ongkir kirim (Rp)<input name="ship_cost" inputmode="numeric" placeholder="0"></label><label class="f">Kampanye<select name="campaign_id"><option value="">— tanpa kampanye —</option>${(window.__camps || []).map(k => `<option value="${k.id}">${esc(k.name)}</option>`).join('')}</select></label></div>
  <p class="mut small" style="margin:0">Modal sampel dihitung otomatis dari modal (HPP) produk × jumlah; ongkir ditambahkan ke biaya kreator.</p><div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
function profileModal() {
  openModal(`<h2>Impor profil kreator</h2><p class="mut small">Untuk mengisi pengikut, jenis, bidang, kontak, dan tarif sekaligus (mis. dari spreadsheet daftar KOL). Baris pertama = judul kolom. Kolom yang dikenali: <code>akun</code>, <code>nama</code>, <code>pengikut</code>, <code>jenis</code> (kol / afiliasi / ugc), <code>bidang</code>, <code>whatsapp</code>, <code>tarif</code>, <code>alamat</code>, <code>profil</code>. Kreator yang sudah ada diperbarui (hanya kolom yang terisi); yang belum ada ditambahkan sebagai calon.</p>
  <form id="profForm"><label class="f">Pilih file CSV<input type="file" id="profFile" accept=".csv,.txt,.tsv"></label><label class="f">Atau tempel isi tabel<textarea name="text" id="profText" placeholder="akun;pengikut;jenis;bidang;whatsapp;tarif&#10;@dinda.rahma;45000;kol;otomotif;0812-0000-1111;300000" style="min-height:120px;font-family:inherit"></textarea></label>
  <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Impor</button></div></form>`);
}
function affiliateModal() {
  openModal(`<h2>Impor data afiliasi</h2><p class="mut small">Agar penjualan tercatat ke kreator yang benar. Ekspor dari Affiliate Center lalu tempel di sini. Kolom yang dikenali: <code>no_pesanan</code>, <code>kreator</code>, <code>komisi</code>.</p>
  <form id="affForm"><label class="f">Pilih file<input type="file" id="affFile" accept=".csv,.txt,.tsv"></label><label class="f">Atau tempel isi tabel<textarea name="text" id="affText" placeholder="no_pesanan;kreator;komisi&#10;TT100123;@dinda.rahma;18500"></textarea></label><div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Impor</button></div></form>`);
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-tab],[data-delsample],[data-editcr],[data-delcr],tr[data-cr]'); if (!t) return;
  try {
    if (t.dataset.tab && $('#kBody')) { kst.tab = t.dataset.tab; document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b === t)); return kreatorBody(); }
    if (t.dataset.act === 'cr-new') return creatorForm();
    if (t.dataset.act === 'sample-new') return sampleModal();
    if (t.dataset.act === 'aff-import') return affiliateModal();
    if (t.dataset.act === 'prof-import') return profileModal();
    if (t.dataset.delsample) { if (confirm('Hapus catatan sampel ini?')) { await api('/api/samples/' + t.dataset.delsample, { method: 'DELETE' }); toast('Dihapus'); S.refresh(); } return; }
    if (t.dataset.editcr) { closeModal(); return creatorForm(window.__editCr); }
    if (t.dataset.delcr !== undefined) { const id = $('#crForm').dataset.id; if (confirm('Hapus kreator ini beserta catatan sampelnya?')) { await api('/api/creators/' + id, { method: 'DELETE' }); closeModal(); toast('Dihapus'); S.refresh(); } return; }
    if (t.matches('tr[data-cr]') && !e.target.closest('select,input,button,a')) return creatorDetail(t.dataset.cr);
  } catch (er) { fail(er); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.id === 'kst') { kst.status = t.value; return kreatorBody(); }
    if (t.id === 'kkind') { kst.kind = t.value; return kreatorBody(); }
    if (t.dataset.crstatus) { await api('/api/creators/' + t.dataset.crstatus, { method: 'PUT', body: { status: t.value } }); toast('Status diperbarui'); }
    if (t.dataset.sample) { await api('/api/samples/' + t.dataset.sample, { method: 'PUT', body: { status: t.value } }); toast('Status sampel diperbarui'); }
    if (t.dataset.url) { await api('/api/samples/' + t.dataset.url, { method: 'PUT', body: { post_url: t.value } }); toast('Link disimpan'); }
    if (t.id === 'profFile') { const txt = await t.files[0]?.text(); if (txt != null) $('#profText').value = txt; }
    if (t.id === 'affFile') { const txt = await t.files[0]?.text(); if (txt != null) $('#affText').value = txt; }
  } catch (er) { fail(er); }
});
document.addEventListener('input', e => { if (e.target.id === 'kq') { kst.q = e.target.value; const pos = e.target.selectionStart; kreatorBody(); const el = $('#kq'); el.focus(); el.setSelectionRange(pos, pos); } });
document.addEventListener('submit', async e => {
  const f = e.target, data = Object.fromEntries(new FormData(f));
  if (!['crForm', 'smForm', 'affForm', 'profForm'].includes(f.id)) return; e.preventDefault();
  try {
    if (f.id === 'crForm') { const id = f.dataset.id; await api(id ? '/api/creators/' + id : '/api/creators', { method: id ? 'PUT' : 'POST', body: data }); closeModal(); toast('Kreator tersimpan'); S.refresh(); }
    if (f.id === 'smForm') { data.product_name = $('#smSku')?.selectedOptions[0]?.dataset.name; await api('/api/samples', { method: 'POST', body: data }); closeModal(); toast('Sampel tercatat'); kst.tab = 'sampel'; S.refresh(); }
    if (f.id === 'profForm') { const r = await api('/api/kreator/impor-profil', { method: 'POST', body: { text: data.text } }); closeModal(); toast(`${r.diperbarui} diperbarui, ${r.baru} baru${r.jenisTidakDikenal ? `, ${r.jenisTidakDikenal} jenis tidak dikenal` : ''}`); S.refresh(); }
    if (f.id === 'affForm') { const r = await api('/api/import/affiliate', { method: 'POST', body: { text: data.text } }); closeModal(); toast(`${r.terhubung} pesanan dihubungkan ke kreator${r.kreatorBaru ? `, ${r.kreatorBaru} kreator baru` : ''}`); S.refresh(); }
  } catch (er) { fail(er); }
});
