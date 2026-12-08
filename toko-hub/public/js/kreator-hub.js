// Kreator: tab Laporan, Video, Kampanye, Reward, dan Alat (keterlibatan, cek tarif, posting dari tautan, broadcast, SPK).
// Semua angka dihitung server (lib/kreator.js, lib/kreator-tools.js); halaman ini hanya menampilkan dan mengirim isian.
import { $, esc, ic, api, S, can, rp, rpS, num, dec, pctS, tgl, qs, kpi, badge, empty, openModal, closeModal, toast, fail } from './core.js';
import { labelCells } from './iklan.js';

const addD = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const H = { ik: { q: '', reg: 'all', lab: 'all', n: 40 }, ikData: null, lap: 'bulan-ini', lapSet: false, alat: 'er', month: '', camps: [], creators: [], tpl: null, bc: null };
const LAP = [['minggu-ini', 'Minggu ini'], ['minggu-lalu', 'Minggu lalu'], ['bulan-ini', 'Bulan ini'], ['bulan-lalu', 'Bulan lalu']];
const lapQuery = () => { const t = S.me.today; const [k, w] = H.lap.split('-'); const a = w === 'lalu' ? (k === 'minggu' ? addD(t, -7) : addD(t.slice(0, 7) + '-01', -1)) : t; return `type=${k}&anchor=${a}&platform=${S.f.platform}&shop=${S.f.shop || 0}`; };
const LV = { ok: ['Aman', 'ok'], info: ['Info', 'info'], warn: ['Perhatian', 'warn'] };
const STG = { diajak: 'Diajak', setuju: 'Setuju', sampel: 'Sampel dikirim', posting: 'Sudah posting', selesai: 'Selesai', batal: 'Batal' };
const KIND = { kol: 'KOL / influencer', afiliasi: 'Afiliasi', ugc: 'UGC' };
const TIER = { nano: 'Nano', mikro: 'Mikro', makro: 'Makro', mega: 'Mega' };
const VONIS = { layak: ['Layak', 'ok'], tipis: ['Tipis', 'warn'], 'tidak-layak': ['Tidak layak', 'bad'], 'tidak-bisa-dinilai': ['Belum bisa dinilai', ''] };
const dash = '—', money = () => can('keuangan:lihat'), edit = () => can('kreator:ubah');
const sel = (name, items, cur, extra = '') => `<select name="${name}" ${extra}>${items.map(([v, l]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const fld = (label, inner) => `<label class="f">${label}${inner}</label>`;
const inp = (name, o = {}) => `<input name="${name}" ${o.type ? `type="${o.type}"` : ''} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.val != null ? `value="${esc(o.val)}"` : ''} ${o.req ? 'required' : ''} ${o.mode ? `inputmode="${o.mode}"` : ''} ${o.step ? `step="${o.step}"` : ''}>`;
const note = t => `<div class="note">${ic('info', 16)}<div>${t}</div></div>`;
const bar = p => `<div class="pbar"><i style="width:${Math.max(0, Math.min(100, (p || 0) * 100))}%"></i></div>`;
const cleanForm = f => Object.fromEntries([...new FormData(f)].filter(([, v]) => v !== ''));
async function loadLists() {
  if (!H.creators.length || H.stale) { [H.creators, H.camps] = await Promise.all([api('/api/creators' + qs()).then(r => r.rows), api('/api/kampanye' + qs())]); H.stale = false; }
}
const refreshLists = () => { H.stale = true; };
const creatorOpts = (blank) => [...(blank ? [['', blank]] : []), ...H.creators.filter(c => c.status !== 'berhenti').map(c => [c.id, `${c.name}${c.handle ? ' (' + c.handle + ')' : ''}`])];
const campOpts = blank => [...(blank ? [['', blank]] : []), ...H.camps.map(c => [c.id, c.name])];

export async function hubTab(tab, el) {
  el.innerHTML = '<div class="loading"><span class="spin"></span>Memuat data...</div>';
  try { await loadLists(); await ({ laporan: tabLaporan, tugas: tabTugas, video: tabVideo, iklan: tabIklan, kampanye: tabKampanye, reward: tabReward, alat: tabAlat }[tab] || tabLaporan)(el); } catch (e) { el.innerHTML = empty(esc(e.message)); fail(e); }
}
const rerender = () => { const el = $('#kBody'); if (el) hubTab(H.tab, el); };

// ===================== Laporan =====================
async function tabLaporan(el) {
  H.tab = 'laporan';
  if (!H.lapSet) { H.lapSet = true; if (Number(S.me.today.slice(8, 10)) <= 7) H.lap = 'bulan-lalu'; }   // awal bulan: bulan berjalan baru beberapa hari, jadi tampilkan bulan lalu dulu
  const r = await api('/api/kreator/laporan?' + lapQuery()), s = r.sekarang, d = r.delta, p = r.periode, m = money();
  const top = r.top.map(x => `<tr><td><b>${esc(x.name)}</b><span class="sub">${esc(x.handle || '')}</span><span class="sub mo">${rp(x.omzet)} · ${num(x.pesanan)} pesanan · komisi ${rp(x.komisi)}</span></td><td class="n">${rp(x.omzet)}${x.sebelumnya ? `<span class="sub">sebelumnya ${rp(x.sebelumnya)}</span>` : '<span class="sub">baru</span>'}</td><td class="n">${num(x.pesanan)}</td><td class="n">${rp(x.komisi)}</td><td class="n">${num(x.video)}</td>${m ? `<td class="n">${x.untung == null ? dash : rp(x.untung)}</td>` : ''}</tr>`).join('');
  const gerak = (arr, tone) => arr.map(x => `<div class="row3"><div class="rn"><b>${esc(x.name)}</b><span class="sub">${rp(x.sebelumnya)} → ${rp(x.omzet)}</span></div><div class="rv"><b class="${tone}">${x.selisih > 0 ? '+' : '−'}${rp(Math.abs(x.selisih))}</b></div><div></div></div>`).join('') || '<div class="mut small" style="padding:8px 6px">Tidak ada.</div>';
  const vtop = r.videoTop.map(v => `<tr><td>${esc((v.judul || '(tanpa judul)').slice(0, 60))}<span class="sub">${esc(v.kreator || v.username || '')}</span><span class="sub mo">${rp(v.omzet)} · ${num(v.pesanan)} pesanan</span></td><td class="n">${v.tayangan == null ? dash : num(v.tayangan)}</td><td class="n">${num(v.pesanan)}</td><td class="n">${rp(v.omzet)}</td></tr>`).join('');
  const st = r.pipeline.status, stat = (k, l) => `<span class="chip">${l} <b>${num(st[k] || 0)}</b></span>`;
  el.innerHTML = `<div class="toolbar noprint"><div class="seg2" data-lap="1">${LAP.map(([k, l]) => `<button data-h="lap" data-v="${k}" class="${H.lap === k ? 'on' : ''}">${l}</button>`).join('')}</div><span class="grow"></span><button class="btn" data-h="print">${ic('download', 14)} Cetak / simpan PDF</button></div>
  <h3 style="margin:0 0 8px">Laporan ${p.type === 'minggu' ? 'mingguan' : 'bulanan'}: ${tgl(p.from)} s/d ${tgl(p.end)}</h3>
  <div class="grid g4">
    ${kpi('Omzet dari kreator', rpS(s.omzet), `${num(s.pesanan)} pesanan`, d.omzet, { icon: 'wallet', full: rp(s.omzet) })}
    ${kpi('Komisi kreator', rpS(s.komisi), s.komisiIklan > 0 ? `termasuk iklan toko ${rpS(s.komisiIklan)}` : 'dibayar lewat platform', d.komisi, { icon: 'receipt', full: rp(s.komisi) })}
    ${m ? kpi('Untung dari kreator', s.untung == null ? dash : rpS(s.untung), s.untung == null ? 'isi modal produk (HPP) dulu' : `${s.margin != null ? 'margin ' + pctS(s.margin) + ' · ' : ''}${s.estimasi ? num(s.estimasi) + ' estimasi' : 'sudah cair'}`, null, { icon: 'up', cls: s.untung < 0 ? 'down' : '' }) : kpi('Pesanan dari kreator', num(s.pesanan), 'tidak termasuk yang batal', d.pesanan, { icon: 'cart' })}
    ${kpi('Kreator berjualan', num(s.kreatorAktif), `${num(s.kreatorBaru)} kreator baru`, d.kreatorAktif, { icon: 'users' })}
  </div>
  <div class="grid g4" style="margin-top:14px">
    ${kpi('Video berjualan', num(s.videoAktif), 'video unik dengan pesanan', null, { icon: 'megaphone' })}
    ${kpi('Sampel dikirim', num(s.sampel), `modal + ongkir ${rp(s.sampelBiaya)}`, null, { icon: 'gift' })}
    ${kpi('Posting dicatat', num(s.posting), 'dari tautan yang dicatat', null, { icon: 'link' })}
    ${kpi('Periode pembanding', `${tgl(p.pFrom)}`, `s/d ${tgl(p.pTo)}`, null, { icon: 'clock' })}
  </div>
  <div class="sech"><h2>Saran dari data</h2></div>
  <div class="card"><div class="rows">${r.rekomendasi.map(x => `<div class="reko"><div>${badge(LV[x.level][0], LV[x.level][1])}</div><div><b>${esc(x.judul)}</b><div class="mut small">${esc(x.detail)}</div></div></div>`).join('')}</div></div>
  ${note('Saran dibuat dari <b>aturan tetap</b> atas data tokomu sendiri (bukan AI): setiap saran menyebut angka dasarnya, dan ambang yang dipakai tertulis di teksnya.')}
  <div class="sech"><h2>Kreator teratas</h2></div>
  <div class="card"><div class="tw"><table class="ptbl"><thead><tr><th>Kreator</th><th class="n">Omzet</th><th class="n">Pesanan</th><th class="n">Komisi</th><th class="n">Video</th>${m ? '<th class="n">Untung</th>' : ''}</tr></thead><tbody>${top || `<tr><td colspan="6">${empty('Belum ada penjualan dari kreator pada periode ini.')}</td></tr>`}</tbody></table></div></div>
  <div class="grid g2" style="margin-top:14px"><div class="card"><div class="ch"><h3>Naik dibanding sebelumnya</h3></div><div class="rows">${gerak(r.naik, 'up')}</div></div><div class="card"><div class="ch"><h3>Turun dibanding sebelumnya</h3></div><div class="rows">${gerak(r.turun, 'down')}</div></div></div>
  <div class="sech"><h2>Video teratas</h2></div>
  <div class="card"><div class="tw"><table class="ptbl"><thead><tr><th>Video</th><th class="n">Tayangan (30 hr)</th><th class="n">Pesanan</th><th class="n">Omzet</th></tr></thead><tbody>${vtop || `<tr><td colspan="4">${empty('Belum ada data video.')}</td></tr>`}</tbody></table></div></div>
  <div class="sech"><h2>Progres kerja sama</h2></div>
  <div class="card"><div class="chips">${stat('prospek', 'Calon')}${stat('dihubungi', 'Dihubungi')}${stat('sampel_dikirim', 'Sampel dikirim')}${stat('sudah_posting', 'Sudah posting')}${stat('aktif', 'Aktif jualan')}${stat('berhenti', 'Berhenti')}</div>
    ${r.pipeline.sampelMenunggu.length ? `<h4 style="margin:14px 0 6px">Sampel menunggu posting</h4><div class="rows">${r.pipeline.sampelMenunggu.slice(0, 10).map(x => `<div class="row3"><div class="rn"><b>${esc(x.name)}</b><span class="sub">${esc(x.product_name || '')}</span></div><div class="rv"><span class="${x.hari > 14 ? 'down' : ''}">${x.hari} hari</span></div><div></div></div>`).join('')}</div>` : ''}
    ${r.pipeline.perluDihubungi.length ? `<h4 style="margin:14px 0 6px">Calon yang belum dihubungi ≥ 7 hari</h4><div class="rows">${r.pipeline.perluDihubungi.slice(0, 10).map(x => `<div class="row3"><div class="rn"><b>${esc(x.name)}</b><span class="sub">${esc(x.handle || '')}</span></div><div class="rv">${x.hari} hari</div><div></div></div>`).join('')}</div>` : ''}</div>
  ${r.kampanye.length ? `<div class="sech"><h2>Kampanye pada periode ini</h2></div><div class="card"><div class="rows">${r.kampanye.map(c => `<div class="krow" data-h="camp-open" data-id="${c.id}"><div><b>${esc(c.name)}</b><span class="sub">${c.start_day ? tgl(c.start_day) : '…'} s/d ${c.end_day ? tgl(c.end_day) : '…'}</span></div>${badge(c.status, c.status === 'berjalan' ? 'ok' : '')}</div>`).join('')}</div></div>` : ''}
  ${r.catatan.map(note).join('')}`;
}

// ===================== Video =====================
async function tabVideo(el) {
  H.tab = 'video';
  const r = await api('/api/kreator/video' + qs()), m = money();
  const rows = r.rows.slice(0, 150).map(v => `<tr><td>${esc((v.judul || '(video tidak ada di analitik 30 hari)').slice(0, 70))}<span class="sub">${esc(v.kreator || v.username || '')}${v.tayang ? ' · ' + tgl(v.tayang) : ''}</span><span class="sub mo">${rp(v.omzet)} · ${num(v.pesanan)} pesanan${v.tayangan == null ? '' : ' · ' + num(v.tayangan) + ' tayangan'}</span></td>
    <td class="n">${v.tayangan == null ? dash : num(v.tayangan)}</td><td class="n">${v.ctr == null ? dash : pctS(v.ctr)}</td><td class="n">${v.er == null ? dash : pctS(v.er)}${v.erPosisi ? `<span class="sub">${esc(v.erPosisi)}</span>` : ''}</td>
    <td class="n">${num(v.pesanan)}</td><td class="n">${rp(v.omzet)}</td><td class="n adv">${rp(v.komisi)}</td>${m ? `<td class="n">${v.untung == null ? dash : rp(v.untung)}</td>` : ''}</tr>`).join('');
  el.innerHTML = `<p class="mut small" style="margin:0 0 10px">${esc(r.catatan)}</p><div class="tw"><table class="ptbl"><thead><tr><th>Video</th><th class="n">Tayangan</th><th class="n">CTR</th><th class="n">ER</th><th class="n">Pesanan</th><th class="n">Omzet</th><th class="n adv">Komisi</th>${m ? '<th class="n">Untung</th>' : ''}</tr></thead><tbody>${rows || `<tr><td colspan="8">${empty('Belum ada data video. Data muncul setelah sinkron TikTok berikutnya.')}</td></tr>`}</tbody></table></div>
  <p class="mut small" style="margin:10px 0 0">Menampilkan ${num(Math.min(150, r.total))} dari ${num(r.total)} video, diurutkan dari omzet terbesar. ER = (suka + komentar + bagikan) ÷ tayangan; keterangan "di atas/bawah rata-rata toko" membandingkan dengan video lain di tokomu, bukan patokan luar.</p>`;
}

// ===================== Iklan video per kreator =====================
const IKL = { boost: ['Layak ditambah', 'ok'], 'rata-rata': ['Rata-rata', ''], bawah: ['Di bawah rata-rata', 'warn'], rugi: ['Rugi', 'bad'], boros: ['Boros', 'bad'], 'data-sedikit': ['Data sedikit', ''] };
const mxx = v => (v == null ? dash : dec(v, 1) + 'x');
const akunLi = x => `<li><b class="clip">@${esc(x.akun)}</b><span class="sub">${esc(x.jenis || 'tanpa keterangan')} · ${num(x.video)} video${x.kreator ? '' : ' · belum terdaftar'}</span><span class="sub vm">${rp(x.biaya)} → ${rp(x.omzet)} · ROAS <b>${mxx(x.roas)}</b> · ${num(x.pesanan)} pesanan</span><span class="sub">${esc(x.alasan)}</span></li>`;
function ikTabel() {
  const r = H.ikData, I = H.ik, q = I.q.trim().toLowerCase();
  const rows = r.akun.filter(x => (I.reg === 'all' || (I.reg === 'ya' ? x.creator_id : !x.creator_id)) && (I.lab === 'all' || x.label === I.lab) && (!q || x.akun.toLowerCase().includes(q) || (x.kreator || '').toLowerCase().includes(q)));
  const body = rows.slice(0, I.n).map(x => { const l = IKL[x.label];
    return `<tr><td><b class="clip">@${esc(x.akun)}</b><span class="sub">${x.kreator ? esc(x.kreator) + ' · terdaftar' : 'belum terdaftar'}${x.jenis ? ' · ' + esc(x.jenis) : ''}</span></td>
    <td class="n">${num(x.video)}</td><td class="n">${rp(x.biaya)}</td><td class="n">${rp(x.omzet)}</td><td class="n">${num(x.pesanan)}</td><td class="n"><b>${mxx(x.roas)}</b><span class="sub">impas ${mxx(x.impas)}</span></td>
    <td class="n">${x.komisi == null ? dash : rp(x.komisi)}</td><td class="n">${x.omzetAfiliasi == null ? dash : rp(x.omzetAfiliasi)}</td>
    <td>${badge(l[0], l[1])}${edit() && !x.creator_id ? `<button class="btn sm" style="margin-top:6px" data-h="ik-reg" data-akun="${esc(x.akun)}" data-jenis="${esc(x.jenis || '')}">Daftarkan</button>` : ''}</td></tr>`; }).join('');
  $('#ikBody').innerHTML = body || `<tr><td colspan="9">${empty('Tidak ada akun yang cocok dengan filter.')}</td></tr>`;
  $('#ikInfo').textContent = `Menampilkan ${num(Math.min(I.n, rows.length))} dari ${num(rows.length)} akun`; $('#ikMore').hidden = rows.length <= I.n; labelCells();
}
async function tabIklan(el) {
  H.tab = 'iklan';
  const r = H.ikData = await api('/api/kreator/iklan' + qs());
  if (!r.ada) { el.innerHTML = empty('Belum ada data iklan per video. Impor file "Creatives video data" dari TikTok Ads di halaman Iklan, lalu kembali ke sini.'); return; }
  const s = r.ringkas, I = H.ik;
  const lst = (judul, ket, arr, kosong) => `<div class="card"><div class="ch"><h3>${judul}</h3></div><p class="mut small" style="margin:0 0 8px">${ket}</p><ul class="vl">${arr.map(akunLi).join('') || `<li class="mut small">${kosong}</li>`}</ul></div>`;
  el.innerHTML = `${note(r.catatan.map(esc).join(' '))}
  <div class="grid g4" style="margin-top:12px">
    ${kpi('Akun beriklan', num(s.akun), `${num(s.terdaftar)} terdaftar · ${num(s.belumTerdaftar)} belum`, null, { icon: 'users' })}
    ${kpi('Biaya iklan video', rpS(s.biaya), `ROAS rata-rata ${mxx(s.roas)}`, null, { icon: 'megaphone', full: rp(s.biaya) })}
    ${kpi('Omzet iklan', rpS(s.omzet), `${num(s.pesanan)} pesanan`, null, { icon: 'wallet', full: rp(s.omzet) })}
    ${kpi('Layak ditambah / ditinjau', `${num(s.boost)} / ${num(s.tinjau)}`, 'akun layak boost / akun rugi atau boros', null, { icon: 'up' })}
  </div>
  <div class="sech"><h2>Mana yang diboost, mana yang ditinjau</h2></div>
  <div class="grid g2 eq">${lst('Layak ditambah iklannya', `ROAS ≥ 1,25× rata-rata file dan ≥ 1,5× titik impas, minimal ${num(r.batas.pesananVonis)} pesanan.`, r.daftar.boost, 'Belum ada akun yang memenuhi syarat.')}
    ${lst('Perlu ditinjau', 'Tanpa pesanan, di bawah titik impas, atau jauh di bawah rata-rata dengan biaya besar.', r.daftar.tinjau, 'Tidak ada akun bermasalah.')}</div>
  <div class="sech"><h2>Semua akun</h2></div>
  <div class="toolbar"><div class="search">${ic('search', 16)}<input id="ikq" data-hin="ik-q" placeholder="Cari akun atau kreator" value="${esc(I.q)}"></div>
    <select data-hchg="ik-reg"><option value="all">Semua akun</option><option value="ya" ${I.reg === 'ya' ? 'selected' : ''}>Sudah terdaftar</option><option value="tidak" ${I.reg === 'tidak' ? 'selected' : ''}>Belum terdaftar</option></select>
    <select data-hchg="ik-lab"><option value="all">Semua penilaian</option>${Object.entries(IKL).map(([k, v]) => `<option value="${k}" ${I.lab === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
  <div class="tw"><table class="at"><thead><tr><th>Akun</th><th class="n">Video</th><th class="n">Biaya iklan</th><th class="n">Omzet iklan</th><th class="n">Pesanan</th><th class="n">ROAS</th><th class="n">Komisi afiliasi</th><th class="n">Omzet afiliasi</th><th>Penilaian</th></tr></thead><tbody id="ikBody"></tbody></table></div>
  <div class="toolbar" style="margin-top:10px"><span class="mut small grow" id="ikInfo"></span><button class="btn" id="ikMore" data-h="ik-more">Tampilkan lebih banyak</button></div>
  <p class="mut small" style="margin:6px 0 0">Penilaian akun = gabungan video-videonya: titik impas berbobot biaya dari etalase masing-masing video. Komisi dan omzet afiliasi hanya terisi untuk akun yang sudah ada di database kreator, pada periode file video.</p>`;
  ikTabel();
}

// ===================== Tugas (rekrut -> kerja sama) =====================
const TJ = { sampel: ['Sampel belum posting', 'warn'], follow: ['Jadwal follow-up', 'info'], dihubungi: ['Tanya lagi', 'info'], calon: ['Calon baru', ''] };
const TUNDA = [[3, '3 hari'], [7, '7 hari'], [14, '14 hari'], [30, '30 hari'], [0, 'Tanpa jadwal']];
async function tabTugas(el) {
  H.tab = 'tugas';
  const r = await api('/api/kreator/tugas'), s = r.ringkas, st = r.alur, ed = edit(); H.tugas = r;
  const stat = (k, l) => `<span class="chip">${l} <b>${num(st[k] || 0)}</b></span>`, arrow = '<span class="mut">→</span>';
  const rows = r.tugas.map(x => { const tj = TJ[x.jenis];
    return `<tr><td><b>${esc(x.name)}</b><span class="sub">${esc(x.handle || '')}</span><span class="sub">${badge(tj[0], tj[1])}</span></td>
    <td data-l="Alasan">${x.alasan.map(a => `<div>${esc(a)}</div>`).join('')}${x.sampel.length ? `<span class="sub">${esc(x.sampel.map(z => `${z.produk || 'sampel'} (${z.hari} hari)`).join(', '))}</span>` : ''}</td>
    <td data-l="Terakhir dihubungi">${x.lastContact ? tgl(x.lastContact) : 'belum pernah'}${x.nextFollow ? `<span class="sub">jadwal ${tgl(x.nextFollow)}</span>` : ''}</td>
    <td data-l="Aksi"><button class="btn sm primary" data-h="tg-open" data-id="${x.creator_id}">${ed ? 'Hubungi' : 'Lihat pesan'}</button>${x.nomorOk ? '' : '<span class="sub">nomor WhatsApp belum ada</span>'}</td></tr>`; }).join('');
  el.innerHTML = `<div class="grid g4">${kpi('Perlu dihubungi', num(s.total), `per ${tgl(r.hariIni)}`, null, { icon: 'users' })}${kpi('Sampel belum posting', num(s.sampel), `sudah ≥ ${r.aturan.sampelMinHari} hari`, null, { icon: 'gift', cls: s.sampel ? 'down' : '' })}${kpi('Jadwal follow-up', num(s.follow), `${num(s.terjadwal)} terjadwal ke depan`, null, { icon: 'clock' })}${kpi('Calon & tanya lagi', num(s.calon + s.dihubungi), `tanpa kontak ≥ ${r.aturan.calonMinHari} hari`, null, { icon: 'megaphone' })}</div>
  <div class="card" style="margin-top:14px"><div class="ch"><h3>Alur kerja sama</h3><span class="mut small">jumlah kreator di tiap tahap sekarang</span></div><div class="chips">${stat('prospek', 'Calon')}${arrow}${stat('dihubungi', 'Dihubungi')}${arrow}${stat('sampel_dikirim', 'Sampel dikirim')}${arrow}${stat('sudah_posting', 'Sudah posting')}${arrow}${stat('aktif', 'Aktif jualan')}${stat('berhenti', 'Berhenti')}</div></div>
  <div class="card" style="margin-top:14px"><div class="ch"><h3>Tugas hari ini</h3><span class="mut small">${num(s.total)} kreator</span></div>
  ${r.tugas.length ? `<div class="tw"><table class="at"><thead><tr><th>Kreator</th><th>Alasan</th><th>Terakhir dihubungi</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('Semua beres: tidak ada yang perlu dihubungi hari ini.')}</div>
  ${ed ? `<div class="card" style="margin-top:14px"><div class="ch"><h3>Jadwalkan follow-up</h3><span class="mut small">untuk kreator mana saja, tanpa harus menghubungi sekarang</span></div>
    <form class="hform" data-hform="tg-jadwal"><div class="form3">${fld('Kreator', sel('creator_id', creatorOpts('Pilih kreator'), ''))}${fld('Tanggal follow-up', inp('next_follow', { type: 'date', req: true }))}${fld('Catatan (ikut ke draf pesan)', inp('follow_note', { ph: 'mis. tanya stok produk' }))}</div>
    <div class="actions"><button class="btn primary">Simpan jadwal</button></div></form></div>` : ''}
  ${r.catatan.map(note).join('')}`;
}
async function tgOpen(id) {
  const r = H.tugas, x = r && r.tugas.find(z => z.creator_id === id); if (!x) return;
  const ed = edit(), tj = TJ[x.jenis]; H.tgId = id;
  let tpl = []; try { tpl = (await api('/api/broadcast/template')).templates.map(t => [t.id, t.name]); } catch { /* tanpa template tetap bisa memakai draf */ }
  openModal(`<div class="mhead"><div><h2>${esc(x.name)}</h2><span class="mut">${esc(x.handle || '')}${x.contact ? ' · ' + esc(x.contact) : ''}</span></div></div>
  <div style="margin:10px 0">${badge(tj[0], tj[1])} <span class="mut small">${esc(x.alasan.join(' · '))}</span></div>
  ${x.riwayat.length ? `<div class="mut small" style="margin-bottom:8px">Riwayat kontak: ${esc(x.riwayat.map(h => `${tgl(h.day)} (${h.jenis}${h.note ? ': ' + h.note : ''})`).join('; '))}</div>` : ''}
  <label class="f">Pesan WhatsApp (draf, bebas diubah sebelum dikirim)<textarea id="tgMsg" rows="6" style="width:100%;font:inherit;margin-bottom:10px">${esc(x.pesan)}</textarea></label>
  ${tpl.length ? `<div class="form2">${fld('Atau pakai template Broadcast', sel('tpl', [['', '— pilih template —'], ...tpl], '', 'data-hchg="tg-tpl"'))}</div>` : ''}
  <div class="actions noprint"><button class="btn" data-h="tg-copy">Salin pesan</button>${x.wa ? `<button class="btn primary" data-h="tg-wa" data-wa="${esc(x.wa)}">Buka WhatsApp</button>` : '<span class="mut small">Nomor WhatsApp belum diisi atau tidak valid: ubah data kreatornya dulu.</span>'}</div>
  <div class="mut small" style="margin-top:6px">Pesan dikirim dari WhatsApp-mu sendiri; aplikasi tidak mengirim otomatis.</div>
  ${ed ? `<hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><h4 style="margin:0 0 8px">Setelah pesan terkirim</h4>
  <form class="hform" data-hform="tg-done" data-id="${id}" data-jenis="${esc(x.jenis)}"><div class="form2">${fld('Follow-up lagi dalam', sel('tunda', TUNDA, r.aturan.tunda[x.jenis] ?? 3))}${fld('Catatan (opsional)', inp('note', { ph: 'mis. sudah kirim pesan pembuka' }))}</div><div class="actions"><button class="btn primary">Sudah dihubungi</button></div></form>
  <h4 style="margin:14px 0 8px">Atau jadwalkan saja</h4>
  <form class="hform" data-hform="tg-jadwal" data-id="${id}"><div class="form2">${fld('Tanggal follow-up', inp('next_follow', { type: 'date', val: x.nextFollow || '' }))}${fld('Catatan', inp('follow_note', { ph: 'mis. tanya stok', val: x.followNote || '' }))}</div><div class="actions"><button class="btn">Simpan jadwal</button></div></form>` : ''}
  <div class="actions noprint" style="margin-top:12px"><button class="btn" data-close>Tutup</button></div>`, true);
}

// ===================== Kampanye =====================
async function tabKampanye(el) {
  H.tab = 'kampanye';
  const list = await api('/api/kampanye' + qs()); H.camps = list;
  el.innerHTML = `<div class="toolbar"><span class="mut small grow">Kampanye = kelompok kreator dengan tanggal, fee, dan target. Penjualan dihitung dari pesanan afiliasi kreator itu pada tanggal kampanye.</span>${edit() ? `<button class="btn primary" data-h="camp-new">${ic('plus', 16)} Kampanye baru</button>` : ''}</div>
  <div class="grid g2">${list.map(c => `<div class="card clickable" data-h="camp-open" data-id="${c.id}"><div class="ch"><h3>${esc(c.name)}</h3>${badge(c.status, c.status === 'berjalan' ? 'ok' : c.status === 'selesai' ? '' : 'info')}</div>
    <div class="mut small">${c.start_day ? tgl(c.start_day) : '…'} s/d ${c.end_day ? tgl(c.end_day) : '…'} · ${num(c.kreator)} kreator</div>
    <div class="grid g3" style="margin:10px 0 6px"><div><div class="mut small">Omzet</div><b>${rpS(c.omzet)}</b></div><div><div class="mut small">Biaya</div><b>${rpS(c.biaya)}</b></div><div><div class="mut small">ROAS</div><b>${c.roas == null ? dash : dec(c.roas, 1) + 'x'}</b></div></div>
    ${c.target_omzet > 0 ? `<div class="mut small">Target omzet ${rpS(c.target_omzet)}: ${pctS(c.progressOmzet)}</div>${bar(c.progressOmzet)}` : ''}</div>`).join('') || `<div class="card">${empty('Belum ada kampanye. Buat kampanye pertama untuk melacak hasil kreator per periode.')}</div>`}</div>`;
}
function campForm(c = {}) {
  openModal(`<h2>${c.id ? 'Ubah' : 'Buat'} kampanye</h2><form data-hform="camp" data-id="${c.id || ''}">
    ${fld('Nama kampanye', inp('name', { req: 1, val: c.name, ph: 'Contoh: Promo 12.12' }))}
    <div class="form2">${fld('Mulai', inp('start_day', { type: 'date', val: c.start_day }))}${fld('Selesai', inp('end_day', { type: 'date', val: c.end_day }))}</div>
    <div class="form2">${fld('Status', sel('status', [['rencana', 'Rencana'], ['berjalan', 'Berjalan'], ['selesai', 'Selesai']], c.status || 'rencana'))}${fld('Komisi kampanye (%)', inp('commission_pct', { mode: 'decimal', val: c.commission_pct }))}</div>
    <div class="form2">${fld('Target omzet (Rp)', inp('target_omzet', { mode: 'numeric', val: c.target_omzet }))}${fld('Target pesanan', inp('target_pesanan', { mode: 'numeric', val: c.target_pesanan }))}</div>
    ${fld('Anggaran (Rp)', inp('budget', { mode: 'numeric', val: c.budget }))}${fld('Tujuan / catatan', `<textarea name="notes" style="min-height:60px;font-family:inherit">${esc(c.notes || c.goal || '')}</textarea>`)}
    <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
async function campOpen(id) {
  const r = await api(`/api/kampanye/${id}` + qs()), c = r.campaign, h = r.hasil, m = money(), ed = edit();
  H.camp = c;
  const free = H.creators.filter(x => x.status !== 'berhenti' && !r.kreator.some(k => k.creator_id === x.id));
  openModal(`<div class="mhead"><div><h2>${esc(c.name)}</h2><span class="mut">${c.start_day ? tgl(c.start_day) : '…'} s/d ${c.end_day ? tgl(c.end_day) : '…'} · ${badge(c.status, c.status === 'berjalan' ? 'ok' : '')}</span></div>
    <div class="noprint">${ed ? `<button class="btn sm" data-h="camp-edit" data-id="${id}">${ic('edit', 14)} Ubah</button> <button class="btn sm danger" data-h="camp-del" data-id="${id}">${ic('trash', 14)}</button>` : ''}</div></div>
  <div class="grid g3" style="margin:14px 0">
    ${kpi('Omzet', rpS(h.omzet), `${num(h.pesanan)} pesanan`, null, { full: rp(h.omzet) })}
    ${kpi('Biaya total', rpS(h.biayaTotal), `fee ${rpS(h.fee)} · sampel ${rpS(h.sampel)} · komisi ${rpS(h.komisi)}`, null, { full: rp(h.biayaTotal) })}
    ${kpi('ROAS', h.roas == null ? dash : dec(h.roas, 1) + 'x', 'omzet ÷ biaya total', null)}
    ${m ? kpi('Untung bersih', h.untungBersih == null ? dash : rpS(h.untungBersih), h.untungBersih == null ? 'isi modal produk dulu' : `setelah fee & sampel${h.estimasi ? ' · ' + num(h.estimasi) + ' estimasi' : ''}`, null, { cls: h.untungBersih < 0 ? 'down' : '' }) : ''}
    ${c.target_omzet > 0 ? kpi('Target omzet', pctS(h.progressOmzet), `dari ${rpS(c.target_omzet)}`, null) : ''}
    ${c.budget > 0 ? kpi('Anggaran terpakai', pctS(h.anggaranPersen), `${rpS(h.anggaranDipakai)} dari ${rpS(c.budget)}`, null) : ''}
  </div>
  <h3 style="margin:6px 0">Laporan keberhasilan</h3><div class="card" style="margin-bottom:10px"><ul class="vlist">${r.vonis.map(v => `<li>${esc(v)}</li>`).join('') || '<li class="mut">Belum ada data.</li>'}</ul></div>${r.catatan.map(note).join('')}
  <div class="noprint" style="margin:10px 0">${ed ? '' : ''}<a class="btn sm" href="/api/kampanye/${id}/export?jenis=kreator">${ic('download', 14)} CSV kreator</a> <a class="btn sm" href="/api/kampanye/${id}/export?jenis=pesanan">${ic('download', 14)} CSV pesanan</a> <a class="btn sm" href="/api/kampanye/${id}/export?jenis=posting">${ic('download', 14)} CSV posting</a> <button class="btn sm" data-h="print">${ic('download', 14)} Cetak</button></div>
  <h3 style="margin:14px 0 6px">Kreator di kampanye</h3>
  <div class="tw"><table style="min-width:0"><thead><tr><th>Kreator</th><th>Tahap</th><th class="n">Fee</th><th class="n">Video</th><th class="n">Omzet</th><th class="n">Biaya</th>${m ? '<th class="n">Bersih</th>' : ''}<th></th></tr></thead><tbody>
  ${r.kreator.map(k => `<tr><td><b>${esc(k.name)}</b><span class="sub">${esc(k.handle || '')}${k.bentrok.length ? ` · <span class="down">juga di ${esc(k.bentrok.join(', '))}</span>` : ''}</span></td>
    <td>${ed ? sel('stage', Object.entries(STG), k.stage, `data-hchg="stage" data-camp="${id}" data-cr="${k.creator_id}" data-fee="${k.fee}" data-tv="${k.target_videos}"`) : STG[k.stage]}</td>
    <td class="n">${rp(k.fee)}</td><td class="n">${num(Math.max(k.video, k.posting))}/${num(k.target_videos)}</td><td class="n">${rp(k.omzet)}<span class="sub">${num(k.pesanan)} pesanan</span></td><td class="n">${rp(k.biaya)}</td>${m ? `<td class="n">${k.bersih == null ? dash : rp(k.bersih)}</td>` : ''}
    <td class="noprint">${ed ? `<button class="btn sm" data-h="spk" data-cr="${k.creator_id}" data-camp="${id}" title="Buat SPK">SPK</button> <button class="btn sm" data-h="camp-rm" data-camp="${id}" data-cr="${k.creator_id}" title="Keluarkan">${ic('trash', 14)}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="8">${empty('Belum ada kreator di kampanye ini.')}</td></tr>`}</tbody></table></div>
  ${ed && free.length ? `<form class="hform noprint" data-hform="camp-add" data-id="${id}" style="margin-top:10px"><div class="form2">${fld('Tambah kreator', sel('creator_id', free.map(x => [x.id, `${x.name}${x.handle ? ' (' + x.handle + ')' : ''}`]), ''))}${fld('Fee (Rp)', inp('fee', { mode: 'numeric', val: 0 }))}</div><div class="form2">${fld('Target video', inp('target_videos', { mode: 'numeric', val: 1 }))}<div class="actions" style="align-self:end"><button class="btn primary">Tambahkan</button></div></div></form>` : ''}
  <div class="actions noprint" style="margin-top:14px"><button class="btn primary" data-close>Tutup</button></div>`, true);
}

// ===================== Reward =====================
// Satu blok aturan (tingkat omzet + bonus per video + syarat + batas). Dipakai untuk aturan dasar ("Standar") dan tiap level.
const ruleBlock = (rl, ed) => {
  const dis = ed ? '' : 'disabled', tierRows = [...rl.tiers, ...Array.from({ length: Math.max(1, 3 - rl.tiers.length) }, () => ({ min: '', bonus: '', persen: '' }))];
  return `${tierRows.map(x => `<div class="form3 tier">${fld('Omzet minimal (Rp)', `<input data-t="min" inputmode="numeric" value="${esc(x.min)}" ${dis}>`)}${fld('Bonus tetap (Rp)', `<input data-t="bonus" inputmode="numeric" value="${esc(x.bonus)}" ${dis}>`)}${fld('+ persen omzet (%)', `<input data-t="persen" inputmode="decimal" value="${esc(x.persen)}" ${dis}>`)}</div>`).join('')}
    <div class="form3">${fld('Bonus per video yang menghasilkan pesanan (Rp)', `<input data-f="bonusPerVideo" inputmode="numeric" value="${esc(rl.bonusPerVideo || '')}" ${dis}>`)}${fld('Syarat minimal video berjualan', `<input data-f="minVideo" inputmode="numeric" value="${esc(rl.minVideo || '')}" ${dis}>`)}${fld('Batas bonus per kreator (Rp, 0 = tanpa batas)', `<input data-f="maks" inputmode="numeric" value="${esc(rl.maks || '')}" ${dis}>`)}</div>`;
};
const readBlock = root => ({ tiers: [...root.querySelectorAll('.tier')].map(r => ({ min: r.querySelector('[data-t=min]').value, bonus: r.querySelector('[data-t=bonus]').value, persen: r.querySelector('[data-t=persen]').value })).filter(x => x.min !== ''),
  bonusPerVideo: root.querySelector('[data-f=bonusPerVideo]').value, minVideo: root.querySelector('[data-f=minVideo]').value, maks: root.querySelector('[data-f=maks]').value });
// "-50.000", "1.500.000", "−20000" -> angka bulat (boleh negatif). Kosong/tidak terbaca = 0.
const nb = v => String(v).replace(/ /g, '\u00a0');
const parseRp = v => { const s = String(v ?? '').trim(), neg = /^[-−]/.test(s), n = Number(s.replace(/[^\d]/g, '')) || 0; return neg ? -n : n; };
const DASAR_OPSI = [['bukan-batal', 'Semua pesanan yang bukan batal (angka muncul lebih cepat)'], ['selesai', 'Hanya pesanan yang sudah diterima pembeli (lebih pasti)']];
async function tabReward(el) {
  H.tab = 'reward'; if (!H.month) H.month = S.me.today.slice(0, 7);
  const r = await api('/api/reward?month=' + H.month), t = r.total, ed = edit(), rule = r.rule, lvls = rule.levels || [], dis = ed ? '' : 'disabled';
  const lvlBlocks = [...lvls, ...(lvls.length < 8 ? [{ name: '', tiers: [], bonusPerVideo: 0, minVideo: 0, maks: 0, baru: true }] : [])];
  const penyTxt = t.penyesuaian ? ` ${t.penyesuaian > 0 ? '+' : '−'} ${rpS(Math.abs(t.penyesuaian))} penyesuaian` : '';
  const lunas = ed && !r.berjalan && t.perluDibayar > 0;
  el.innerHTML = `<div class="toolbar noprint"><label class="f" style="margin:0">Bulan <input type="month" id="rwMonth" value="${esc(H.month)}"></label><span class="grow"></span>${lunas ? `<button class="btn" data-h="rw-lunas">Tandai lunas semua (${num(t.perluDibayar)})</button>` : ''}<a class="btn" href="/api/reward/ekspor?month=${esc(r.month)}">${ic('download', 14)} Ekspor CSV</a><button class="btn" data-h="print">${ic('download', 14)} Cetak</button></div>
  <div class="grid g4">${kpi('Omzet kreator', rpS(t.omzet), `${tgl(r.from)} s/d ${tgl(r.to)}`, null, { full: rp(t.omzet) })}${kpi('Komisi platform', rpS(t.komisi), 'komisi + iklan toko, lewat TikTok', null)}${kpi('Harus dibayar', rpS(t.harusDibayar), `bonus ${rpS(t.bonus)}${penyTxt}${t.bonusPersenOmzet == null ? '' : ` · ${pctS(t.bonusPersenOmzet)} omzet`}`, null, { full: rp(t.harusDibayar) })}${kpi('Sisa belum dibayar', rpS(t.sisaBayar), t.perluDibayar ? `${num(t.perluDibayar)} kreator · sudah dibayar ${rpS(t.dibayar)}` : `sudah dibayar ${rpS(t.dibayar)}`, null, { cls: t.sisaBayar > 0 ? 'down' : '', full: rp(t.sisaBayar) })}</div>
  ${r.aturanKosong ? note('Aturan reward belum diisi, jadi bonus semua kreator masih Rp 0. Isi aturannya di bawah.') : ''}
  <div class="card" style="margin-top:14px"><div class="ch"><h3>Reward ${esc(r.month)}</h3><span class="mut small">penyesuaian boleh minus (potongan) atau plus (tambahan)</span></div><div class="tw"><table class="at"><thead><tr><th>Kreator</th><th class="n">Omzet</th><th class="n">Video</th><th class="n">Bonus</th><th class="n">Harus dibayar</th><th>Penyesuaian &amp; pembayaran</th></tr></thead><tbody>
  ${r.rows.map(x => {
    const tb = x.targetBerikut, st = x.tercatat ? x.tercatat.status : 'belum', lunasTxt = x.sisa > 0 ? `sisa ${rp(x.sisa)}` : (x.tercatat && x.tercatat.status === 'dibayar' ? 'lunas' : dash);
    return `<tr><td><b>${esc(x.name)}</b><span class="sub">${esc(x.handle || '')}</span>${lvls.length ? (ed ? `<select data-hchg="rw-level" data-cr="${x.creator_id}" style="margin-top:4px;max-width:150px"><option value="">Standar</option>${lvls.map(l => `<option value="${esc(l.name)}" ${x.levelDipilih === l.name ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : `<span class="sub">level ${esc(x.level)}</span>`) : ''}</td>
    <td class="n" data-l="Omzet">${rp(x.omzet)}<span class="sub" style="white-space:normal">${num(x.pesanan)} pesanan</span><span class="sub" style="white-space:normal">komisi ${nb(rp(x.komisi))}</span></td><td class="n" data-l="Video berjualan">${num(x.videoAktif)}<span class="sub" style="white-space:normal">${num(x.posting)} posting dicatat</span></td>
    <td class="n" data-l="Bonus"><b>${rp(x.bonus)}</b><span class="sub" style="white-space:normal">${x.layak ? `tingkat ${x.tier == null ? 'belum tercapai' : '≥\u00a0' + nb(rp(x.tier))}` : 'belum memenuhi syarat video'}${x.dipotongMaks ? ' · dibatasi' : ''}</span>${tb ? `<span class="sub" style="white-space:normal">${nb(rpS(tb.kurang))} lagi → bonus ${nb(rpS(tb.bonus))}</span>` : ''}</td>
    <td class="n" data-l="Harus dibayar"><b>${rp(x.harusDibayar)}</b><span class="sub">${lunasTxt}${x.tercatat && x.tercatat.paid_day ? ` · ${tgl(x.tercatat.paid_day)}` : ''}</span>${x.selisih && x.tercatat && x.tercatat.status === 'dibayar' ? `<span class="sub" style="color:var(--warn)">dibayar ${rp(x.tercatat.amount)}, hitungan berubah ${rp(x.selisih)}</span>` : ''}</td>
    <td data-l="Penyesuaian"><form class="hform" data-hform="pay" data-cr="${x.creator_id}" data-bonus="${x.bonus || 0}" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;min-width:230px;max-width:270px">${ed ? `<input name="adjust" inputmode="text" placeholder="± Rp" value="${x.penyesuaian || ''}"><input name="adjust_note" placeholder="Alasan" maxlength="200" value="${esc(x.catatanPenyesuaian || '')}">${sel('status', [['belum', 'Belum dibayar'], ['dibayar', 'Sudah dibayar']], st)}<button class="btn sm">Simpan</button>` : `<div style="grid-column:1 / -1">${x.penyesuaian ? rp(x.penyesuaian) : dash}${x.catatanPenyesuaian ? `<span class="sub">${esc(x.catatanPenyesuaian)}</span>` : ''}</div>`}</form></td></tr>`;
  }).join('') || `<tr><td colspan="6">${empty('Belum ada penjualan kreator pada bulan ini.')}</td></tr>`}</tbody></table></div></div>
  <div class="card" style="margin-top:14px"><div class="ch"><h3>Aturan reward</h3><span class="mut small">berlaku untuk semua bulan</span></div>
    <form class="hform" data-hform="rule">
    ${fld('Omzet dihitung dari', sel('dasar', DASAR_OPSI, rule.dasar || 'bukan-batal', dis))}
    <div data-base="1"><div class="mut small" style="margin:6px 0">Aturan dasar (level Standar): kreator mendapat bonus tingkat omzet tertinggi yang tercapai (bonus tetap + persen dari omzetnya).</div>${ruleBlock(rule, ed)}</div>
    <div class="mut small" style="margin-top:8px">Level opsional (mis. Gold, Pemula) dengan aturan sendiri. Pilih level tiap kreator di tabel di atas. Kosongkan nama untuk menghapus level.</div>
    ${lvlBlocks.map(l => `<details class="lvl" ${l.baru ? '' : ''} style="border:1px solid var(--line);border-radius:10px;padding:8px 12px;margin-top:8px"><summary style="cursor:pointer"><b>${l.baru ? '＋ Level baru' : esc(l.name)}</b></summary>${fld('Nama level', `<input data-f="name" maxlength="40" value="${esc(l.name)}" placeholder="mis. Gold" ${dis}>`)}${ruleBlock(l, ed)}</details>`).join('')}
    ${ed ? '<div class="actions"><button class="btn primary">Simpan aturan</button></div>' : ''}</form></div>
  ${r.catatan.map(note).join('')}`;
}

// ===================== Alat =====================
const ALAT = [['er', 'Hitung engagement'], ['tarif', 'Cek tarif'], ['posting', 'Posting dari tautan'], ['bc', 'Broadcast WhatsApp'], ['spk', 'SPK']];
async function tabAlat(el) {
  H.tab = 'alat';
  el.innerHTML = `<div class="seg2" data-alat="1" style="margin-bottom:14px;flex-wrap:wrap">${ALAT.map(([k, l]) => `<button data-h="alat" data-v="${k}" class="${H.alat === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="alatBody"></div>`;
  await ({ er: alatEr, tarif: alatTarif, posting: alatPosting, bc: alatBc, spk: alatSpk }[H.alat])($('#alatBody'));
}
function alatEr(el) {
  el.innerHTML = `<div class="grid g2"><div class="card"><div class="ch"><h3>Hitung engagement (gratis)</h3></div><form class="hform" data-hform="er">
    <div class="form2">${fld('Tayangan', inp('views', { mode: 'numeric' }))}${fld('Pengikut', inp('followers', { mode: 'numeric' }))}</div>
    <div class="form3">${fld('Suka', inp('likes', { mode: 'numeric' }))}${fld('Komentar', inp('comments', { mode: 'numeric' }))}${fld('Bagikan', inp('shares', { mode: 'numeric' }))}</div>
    <div class="actions"><button class="btn primary">Hitung</button></div></form><div id="erOut" style="margin-top:10px"></div></div>
    <div class="card"><div class="ch"><h3>Cara membacanya</h3></div><p class="mut small">ER per tayangan = (suka + komentar + bagikan) ÷ tayangan. ER per pengikut memakai jumlah pengikut. Angka dari video yang sama dan periode yang sama.</p><p class="mut small">Tidak ada patokan "bagus/jelek" yang dikarang di sini. Untuk video yang tercatat di tokomu, tabel <b>Video</b> membandingkan ER-nya dengan video lain di toko yang sama.</p></div></div>`;
}
async function alatTarif(el) {
  el.innerHTML = `<div class="grid g2"><div class="card"><div class="ch"><h3>Cek tarif kreator (ratecard)</h3></div><form class="hform" data-hform="tarif">
    ${fld('Kreator (opsional, untuk memakai riwayatnya)', sel('creator_id', creatorOpts('— tanpa kreator —'), ''))}
    ${fld('Tarif per video (Rp)', inp('tarif', { mode: 'numeric', req: 1 }))}
    <div class="form2">${fld('Perkiraan tayangan per video', inp('tayangan', { mode: 'numeric' }))}${fld('Perkiraan omzet per video (Rp)', inp('omzet_per_video', { mode: 'numeric' }))}</div>
    ${fld(money() ? 'Margin untung (%): kosongkan untuk memakai data toko 30 hari' : 'Margin untung (%)', inp('margin', { mode: 'decimal' }))}
    <div class="actions"><button class="btn primary">Cek</button></div></form><div id="tarifOut" style="margin-top:10px"></div></div>
    <div class="card"><div class="ch"><h3>Dasar perhitungan</h3></div><p class="mut small">Titik impas = tarif ÷ margin. Kalau perkiraan omzet per video ≥ 1,5× titik impas dinilai <b>layak</b>; 1–1,5× <b>tipis</b>; di bawah 1× <b>tidak layak</b>. Ini aturan sederhana buatan aplikasi, bukan standar industri.</p><p class="mut small">Bila kreator dipilih, perkiraan omzet = omzet 90 hari ÷ jumlah videonya yang menghasilkan pesanan. Hanya video yang berjualan yang terlihat, jadi perkiraan ini cenderung <b>optimistis</b>.</p></div></div>`;
}
async function alatPosting(el) {
  const posts = await api('/api/posts');
  el.innerHTML = `<div class="grid g2"><div class="card"><div class="ch"><h3>Catat posting dari tautan</h3></div>${edit() ? `<form class="hform" data-hform="post">
    ${fld('Tautan video', inp('url', { req: 1, ph: 'https://www.tiktok.com/@akun/video/…' }))}
    <div class="form2">${fld('Kreator (otomatis dari akun bila kosong)', sel('creator_id', creatorOpts('— otomatis —'), ''))}${fld('Kampanye', sel('campaign_id', campOpts('— tanpa kampanye —'), ''))}</div>
    <div class="mut small">Bila video ada di analitik tokomu, tayangan dan keterlibatan terisi otomatis. Kalau tidak, isi manual:</div>
    <div class="form4">${fld('Tayangan', inp('views', { mode: 'numeric' }))}${fld('Suka', inp('likes', { mode: 'numeric' }))}${fld('Komentar', inp('comments', { mode: 'numeric' }))}${fld('Bagikan', inp('shares', { mode: 'numeric' }))}</div>
    <div class="actions"><button class="btn primary">Catat</button></div></form>` : '<p class="mut">Peran Anda hanya bisa melihat.</p>'}</div>
    <div class="card"><div class="ch"><h3>Catatan</h3></div><p class="mut small">Tautan pendek (vt.tiktok.com / vm.tiktok.com) dicoba dibuka otomatis; bila gagal, tempel tautan lengkap yang berisi <code>/@akun/video/…</code>.</p><p class="mut small">Mencatat posting menandai sampel yang menunggu menjadi "sudah posting" dan menaikkan status calon kreator.</p></div></div>
  <div class="card" style="margin-top:14px"><div class="ch"><h3>Posting tercatat</h3></div><div class="tw"><table class="ptbl"><thead><tr><th>Kreator</th><th>Tautan</th><th class="n">Tayangan</th><th class="n">Suka / Kom. / Bagi</th><th class="n">ER</th><th></th></tr></thead><tbody>
  ${posts.map(p => `<tr><td><b>${esc(p.creator)}</b><span class="sub">${esc(p.campaign || '')}${p.posted_day ? ' · ' + tgl(p.posted_day) : ''}</span></td><td><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 42))}</a></td>
    <td class="n">${p.views == null ? dash : num(p.views)}${p.otomatis ? '<span class="sub">otomatis</span>' : ''}</td><td class="n">${num(p.likes)} / ${num(p.comments)} / ${num(p.shares)}</td><td class="n">${p.er == null ? dash : pctS(p.er)}</td><td>${edit() ? `<button class="btn sm" data-h="post-del" data-id="${p.id}">${ic('trash', 14)}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${empty('Belum ada posting dicatat.')}</td></tr>`}</tbody></table></div></div>`;
}
async function alatBc(el) {
  H.tpl = await api('/api/broadcast/template'); const T = H.tpl.templates, cr = H.creators.filter(c => c.status !== 'berhenti');
  el.innerHTML = `<div class="grid g2"><div class="card"><div class="ch"><h3>1. Template pesan</h3></div><form class="hform" data-hform="tpl" data-id="">
    ${fld('Pilih template', sel('template_id', [['', '— tulis sendiri —'], ...T.map(t => [t.id, t.name])], T[0]?.id || '', 'id="bcTpl" data-hchg="tpl"'))}
    ${fld('Nama template', `<input name="name" id="tplName" value="${esc(T[0]?.name || '')}">`)}
    ${fld('Isi pesan', `<textarea name="body" id="tplBody" style="min-height:130px;font-family:inherit">${esc(T[0]?.body || '')}</textarea>`)}
    <div class="mut small">Variabel: ${Object.entries(H.tpl.variabel).map(([k, v]) => `<code title="${esc(v)}">{${k}}</code>`).join(' ')}</div>
    ${edit() ? '<div class="actions"><button type="button" class="btn danger sm" data-h="tpl-del">Hapus</button><button type="button" class="btn sm" data-h="tpl-new">Simpan sebagai baru</button><button class="btn primary sm">Simpan perubahan</button></div>' : ''}</form></div>
  <div class="card"><div class="ch"><h3>2. Penerima & isian</h3></div><form class="hform" data-hform="bc">
    ${fld('Kampanye (mengisi nama, tanggal, komisi)', sel('campaign_id', campOpts('— tanpa kampanye —'), ''))}
    <div class="form2">${fld('{produk}', inp('produk', { ph: 'Nama produk' }))}${fld('{link}', inp('link', { ph: 'https://…' }))}</div>${fld('{pengirim}', inp('pengirim', { ph: 'Nama Anda' }))}
    <div class="mut small">Penerima (hanya yang punya nomor WhatsApp bisa dikirimi):</div>
    <div class="chklist" style="max-height:200px;overflow:auto">${cr.map(c => `<label class="chkrow"><input type="checkbox" name="cr" value="${c.id}"><span>${esc(c.name)} <span class="mut small">${esc(c.handle || '')}</span></span>${c.contact ? '' : badge('tanpa nomor', 'warn')}</label>`).join('') || '<div class="mut small">Belum ada kreator.</div>'}</div>
    <div class="actions"><button class="btn primary">Siapkan pesan</button></div></form></div></div>
  <div id="bcOut"></div>`;
}
async function alatSpk(el) {
  el.innerHTML = `<div class="grid g2"><div class="card"><div class="ch"><h3>Buat SPK (Surat Perjanjian Kerja Sama)</h3></div><form class="hform" data-hform="spk">
    ${fld('Kreator', sel('creator', creatorOpts(), ''))}${fld('Kampanye (mengisi fee, jumlah video, periode)', sel('campaign', campOpts('— tanpa kampanye —'), ''))}
    <div class="form2">${fld('Fee (Rp)', inp('tarif', { mode: 'numeric' }))}${fld('Komisi (%)', inp('komisi', { mode: 'decimal' }))}</div>
    <div class="form2">${fld('Jumlah video', inp('video', { mode: 'numeric' }))}${fld('Pembayaran fee', inp('bayar', { ph: 'Contoh: 50% di awal, 50% setelah posting' }))}</div>
    <div class="form2">${fld('Mulai', inp('mulai', { type: 'date' }))}${fld('Selesai', inp('selesai', { type: 'date' }))}</div>
    ${fld('Nama Pihak Pertama (toko / perusahaan)', inp('pihak1', { ph: 'Kosongkan untuk memakai nama toko' }))}
    <div class="actions"><button class="btn primary">Buat SPK</button></div></form></div>
  <div class="card"><div class="ch"><h3>Penting</h3></div><p class="mut small">SPK ini <b>template umum</b>, bukan nasihat hukum. Tinjau dulu oleh orang yang berwenang, dan ubah pasalnya sesuai kesepakatan sebenarnya sebelum ditandatangani. Dokumen dibuka dalam jendela cetak: pilih "Simpan sebagai PDF".</p></div></div>`;
}
function spkDoc(s) {
  openModal(`<div class="spk"><h2 style="text-align:center">${esc(s.judul)}</h2><p class="mut" style="text-align:center">${esc(s.tanggal)}</p>${s.pasal.map((p, i) => `<h4>Pasal ${i + 1}. ${esc(p.judul)}</h4>${p.isi.map(t => `<p>${esc(t)}</p>`).join('')}`).join('')}
    <div class="sign">${s.tandaTangan.map(n => `<div><div class="mut small">${esc(n === s.tandaTangan[0] ? 'Pihak Pertama' : 'Pihak Kedua')}</div><div class="line"></div><b>${esc(n)}</b></div>`).join('')}</div><p class="mut small noprint" style="margin-top:14px">${esc(s.catatan)}</p></div>
    <div class="actions noprint" style="margin-top:14px"><button class="btn" data-close>Tutup</button><button class="btn primary" data-h="print-spk">${ic('download', 14)} Cetak / simpan PDF</button></div>`, true);
}

// ===================== Aksi =====================
const doPrint = cls => { document.body.classList.add(cls); const off = () => { document.body.classList.remove(cls); window.removeEventListener('afterprint', off); }; window.addEventListener('afterprint', off); window.print(); };
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-h]'); if (!t || !$('#view')) return; const a = t.dataset.h;
  try {
    if (a === 'lap') { H.lap = t.dataset.v; return rerender(); }
    if (a === 'tg-open') return tgOpen(Number(t.dataset.id));
    if (a === 'tg-copy') { await navigator.clipboard.writeText($('#tgMsg').value); toast('Pesan disalin'); return; }
    if (a === 'tg-wa') { window.open(t.dataset.wa + '?text=' + encodeURIComponent($('#tgMsg').value), '_blank', 'noopener'); return; }
    if (a === 'alat') { H.alat = t.dataset.v; return rerender(); }
    if (a === 'print') return doPrint('print-page');
    if (a === 'ik-more') { H.ik.n += 40; return ikTabel(); }
    if (a === 'ik-reg') { await api('/api/creators', { method: 'POST', body: { name: t.dataset.akun, handle: '@' + t.dataset.akun, status: 'sudah_posting', kind: /afiliasi/i.test(t.dataset.jenis) ? 'afiliasi' : undefined } }); toast('Akun didaftarkan sebagai kreator'); refreshLists(); return rerender(); }
    if (a === 'print-spk') return doPrint('print-spk');
    if (a === 'camp-new') return campForm();
    if (a === 'camp-open') return campOpen(t.dataset.id);
    if (a === 'camp-edit') return campForm({ ...H.camp, goal: undefined });
    if (a === 'camp-del') { if (confirm('Hapus kampanye ini? Kreator, sampel, dan posting tetap ada.')) { await api('/api/kampanye/' + t.dataset.id, { method: 'DELETE' }); closeModal(); toast('Kampanye dihapus'); refreshLists(); rerender(); } return; }
    if (a === 'camp-rm') { await api(`/api/kampanye/${t.dataset.camp}/kreator/${t.dataset.cr}`, { method: 'DELETE' }); toast('Dikeluarkan'); return campOpen(t.dataset.camp); }
    if (a === 'post-del') { if (confirm('Hapus catatan posting ini?')) { await api('/api/posts/' + t.dataset.id, { method: 'DELETE' }); toast('Dihapus'); rerender(); } return; }
    if (a === 'spk') { closeModal(); H.alat = 'spk'; const s = await api(`/api/spk?creator=${t.dataset.cr}&campaign=${t.dataset.camp}`); return spkDoc(s); }
    if (a === 'tpl-new' || a === 'tpl-del') {
      if (a === 'tpl-del') { const id = $('#bcTpl').value; if (id && confirm('Hapus template ini?')) { await api('/api/broadcast/template/' + id, { method: 'DELETE' }); toast('Template dihapus'); rerender(); } return; }
      const f = t.closest('form'); await api('/api/broadcast/template', { method: 'POST', body: { name: f.name.value, body: f.body.value } }); toast('Template baru tersimpan'); return rerender();
    }
    if (a === 'rw-lunas') { if (!confirm('Tandai lunas semua kreator yang masih ada sisanya untuk bulan ' + H.month + '? Jumlah = Harus dibayar. Pastikan transfernya sudah dilakukan.')) return; const x = await api('/api/reward/bayar-semua', { method: 'POST', body: { month: H.month } }); toast(`${x.kreator} kreator ditandai lunas (${rp(x.jumlah)})`); return rerender(); }
    if (a === 'copy') { await navigator.clipboard.writeText(t.dataset.text); toast('Pesan disalin'); return; }
    if (a === 'sent') { await api('/api/broadcast/dikirim', { method: 'POST', body: { creator_ids: [Number(t.dataset.id)] } }); t.outerHTML = badge('ditandai terkirim', 'ok'); return; }
  } catch (er) { fail(er); }
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t.dataset?.hchg && t.id !== 'rwMonth') return;
  try {
    if (t.dataset.hchg === 'ik-reg') { H.ik.reg = t.value; H.ik.n = 40; return ikTabel(); }
    if (t.dataset.hchg === 'ik-lab') { H.ik.lab = t.value; H.ik.n = 40; return ikTabel(); }
    if (t.id === 'rwMonth') { H.month = t.value; return rerender(); }
    if (t.dataset.hchg === 'rw-level') { await api('/api/reward/level', { method: 'PUT', body: { creator_id: t.dataset.cr, level: t.value } }); toast('Level diperbarui'); return rerender(); }
    if (t.dataset.hchg === 'tg-tpl') {
      if (!t.value) return; const x = H.tugas.tugas.find(z => z.creator_id === H.tgId); if (!x) return;
      const rr = await api('/api/broadcast/render', { method: 'POST', body: { template_id: t.value, creator_ids: [H.tgId], vars: { produk: x.sampel[0]?.produk || undefined } } }), row = rr.rows[0];
      $('#tgMsg').value = row.text; toast(row.kosong.length ? 'Variabel belum terisi: ' + row.kosong.join(', ') + '. Lengkapi manual di kotak pesan.' : 'Template dipakai'); return;
    }
    if (t.dataset.hchg === 'stage') { await api(`/api/kampanye/${t.dataset.camp}/kreator`, { method: 'POST', body: { creator_id: t.dataset.cr, stage: t.value, fee: t.dataset.fee, target_videos: t.dataset.tv } }); toast('Tahap diperbarui'); return; }
    if (t.dataset.hchg === 'tpl') { const x = H.tpl.templates.find(z => String(z.id) === t.value); $('#tplName').value = x ? x.name : ''; $('#tplBody').value = x ? x.body : ''; }
  } catch (er) { fail(er); }
});
document.addEventListener('submit', async e => {
  const f = e.target, k = f.dataset?.hform; if (!k) return; e.preventDefault();
  const d = cleanForm(f); const out = id => $('#' + id);
  try {
    if (k === 'camp') { const id = f.dataset.id; await api(id ? '/api/kampanye/' + id : '/api/kampanye', { method: id ? 'PUT' : 'POST', body: d }); closeModal(); toast('Kampanye tersimpan'); refreshLists(); return rerender(); }
    if (k === 'camp-add') { await api(`/api/kampanye/${f.dataset.id}/kreator`, { method: 'POST', body: { ...d, stage: 'diajak' } }); toast('Kreator ditambahkan'); return campOpen(f.dataset.id); }
    if (k === 'tg-done') { await api('/api/kreator/tugas/selesai', { method: 'POST', body: { creator_id: f.dataset.id, tunda: d.tunda, note: d.note, jenis: f.dataset.jenis } }); closeModal(); toast('Tercatat sudah dihubungi'); refreshLists(); return rerender(); }
    if (k === 'tg-jadwal') {
      const cid = f.dataset.id || d.creator_id; if (!cid) return toast('Pilih kreatornya dulu');
      await api('/api/kreator/tugas/jadwal', { method: 'PUT', body: { creator_id: cid, next_follow: d.next_follow || '', follow_note: d.follow_note || '' } }); closeModal(); toast(d.next_follow ? 'Jadwal follow-up tersimpan' : 'Jadwal dihapus'); return rerender();
    }
    if (k === 'rule') {
      const base = readBlock(f.querySelector('[data-base]')), levels = [...f.querySelectorAll('.lvl')].map(b => ({ name: b.querySelector('[data-f=name]').value, ...readBlock(b) })).filter(l => l.name.trim() !== '');
      await api('/api/reward/aturan', { method: 'PUT', body: { ...base, dasar: d.dasar, levels } }); toast('Aturan reward tersimpan'); return rerender();
    }
    if (k === 'pay') {
      const adjust = parseRp(d.adjust), amount = Math.max(0, Math.round(Number(f.dataset.bonus) || 0) + adjust);
      await api('/api/reward/bayar', { method: 'PUT', body: { creator_id: f.dataset.cr, month: H.month, amount, adjust, adjust_note: d.adjust_note || '', status: d.status } }); toast('Pembayaran tercatat'); return rerender();
    }
    if (k === 'er') {
      const r = await api('/api/kreator/engagement', { method: 'POST', body: d });
      out('erOut').innerHTML = `<div class="grid g2">${kpi('ER per tayangan', r.erTayang == null ? dash : pctS(r.erTayang), `${num(r.interaksi)} interaksi`, null)}${kpi('ER per pengikut', r.erPengikut == null ? dash : pctS(r.erPengikut), r.pengikut ? `${num(r.pengikut)} pengikut` : 'isi pengikut', null)}</div>${r.catatan.map(note).join('')}`; return;
    }
    if (k === 'tarif') {
      const r = await api('/api/kreator/cek-tarif', { method: 'POST', body: d }), v = VONIS[r.vonis];
      out('tarifOut').innerHTML = `<div class="grid g2">${kpi('Penilaian', badge(v[0], v[1]), esc(r.alasan || ''), null)}${kpi('CPM', r.cpm == null ? dash : rp(r.cpm), 'biaya per 1.000 tayangan', null)}${r.titikImpasOmzet != null ? kpi('Titik impas omzet', rpS(r.titikImpasOmzet), `margin ${pctS(r.dasar.margin)}`, null) : ''}${r.untungDiharapkan != null ? kpi('Untung diharapkan', rpS(r.untungDiharapkan), `ROI ${pctS(r.roi)} · ${dec(r.rasio, 1)}× titik impas`, null, { cls: r.untungDiharapkan < 0 ? 'down' : '' }) : ''}</div>
        <p class="mut small">Dasar: omzet per video ${r.dasar.omzetPerVideo == null ? '—' : rp(r.dasar.omzetPerVideo)}${r.dasar.nVideo != null ? ` (dari ${num(r.dasar.nVideo)} video berjualan)` : ''}, margin ${r.dasar.margin == null ? '—' : pctS(r.dasar.margin)}${r.dasar.marginDari ? ` (dari ${num(r.dasar.marginDari)} pesanan 30 hari)` : ''}.</p>${(r.catatan || []).map(note).join('')}`; return;
    }
    if (k === 'post') { const r = await api('/api/posts', { method: 'POST', body: d }); toast(r.catatan || 'Posting dicatat'); return rerender(); }
    if (k === 'tpl') { const id = $('#bcTpl').value; await api('/api/broadcast/template', { method: 'POST', body: { id: id || undefined, name: d.name, body: d.body } }); toast('Template tersimpan'); return rerender(); }
    if (k === 'bc') {
      const ids = [...f.querySelectorAll('input[name=cr]:checked')].map(x => Number(x.value)), tpl = $('#bcTpl').value;
      const r = await api('/api/broadcast/render', { method: 'POST', body: { template_id: tpl || undefined, body: $('#tplBody').value, creator_ids: ids, campaign_id: d.campaign_id, vars: { produk: d.produk, link: d.link, pengirim: d.pengirim } } });
      out('bcOut').innerHTML = `<div class="card" style="margin-top:14px"><div class="ch"><h3>3. Pesan siap kirim</h3></div>${note(esc(r.catatan))}<div class="rows">${r.rows.map(x => `<div class="msg"><div class="mh"><b>${esc(x.name)}</b> <span class="mut small">${esc(x.contact || '')}</span></div><pre>${esc(x.text)}</pre>
        ${x.kosong.length ? `<div class="down small">Variabel belum terisi: ${x.kosong.map(v => '{' + v + '}').join(', ')}</div>` : ''}<div class="actions" style="justify-content:flex-start">${x.wa ? `<a class="btn primary sm" href="${esc(x.wa)}" target="_blank" rel="noopener noreferrer" data-h="sent" data-id="${x.creator_id}">${ic('link', 14)} Buka WhatsApp</a>` : badge('nomor WhatsApp kosong / tidak valid', 'warn')}<button class="btn sm" data-h="copy" data-text="${esc(x.text)}">Salin</button><button class="btn sm" data-h="sent" data-id="${x.creator_id}">Tandai terkirim</button></div></div>`).join('')}</div></div>`; return;
    }
    if (k === 'spk') { if (d.pihak1) await api('/api/spk/pihak1', { method: 'PUT', body: { name: d.pihak1 } }); const p = new URLSearchParams({ creator: d.creator, ...(d.campaign ? { campaign: d.campaign } : {}), ...Object.fromEntries(['tarif', 'komisi', 'video', 'bayar', 'mulai', 'selesai'].filter(x => d[x]).map(x => [x, d[x]])) }); return spkDoc(await api('/api/spk?' + p)); }
  } catch (er) { fail(er); }
});
document.addEventListener('input', e => { const t = e.target; if (t.dataset?.hin === 'ik-q' && H.ikData && $('#ikBody')) { H.ik.q = t.value; H.ik.n = 40; ikTabel(); } });
