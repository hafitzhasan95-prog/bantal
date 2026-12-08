// Tugas harian kreator: siapa yang perlu dihubungi hari ini + draf pesan WhatsApp siap kirim, dan pencatatan "sudah dihubungi" + jadwal follow-up.
// Aplikasi TIDAK mengirim pesan: ia menyiapkan teks dan tautan wa.me; pengguna menekan kirim sendiri di WhatsApp.
import { db } from './db.js';
import { today, addDays, daysBetween } from './dates.js';
import { waNumber, pesanTugas } from './kreator-tools.js';

// Ambang yang dipakai (ditampilkan di layar supaya jelas dari mana angka "perlu dihubungi" berasal).
export const ATURAN_TUGAS = { sampelMinHari: 7, sampelUlangHari: 3, calonMinHari: 7, tunda: { calon: 3, dihubungi: 7, sampel: 3, follow: 7 } };
const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const URUT = { sampel: 0, follow: 1, dihubungi: 2, calon: 3 };
const JENIS = new Set(Object.keys(URUT));

export async function tugasKreator({ toko = '' } = {}) {
  const t = today(), A = ATURAN_TUGAS;
  const [cs, smp, alur] = await Promise.all([
    db.all(`SELECT id, name, handle, contact, status, commission_pct, last_contact, created_at, next_follow, follow_note FROM creators WHERE status <> 'berhenti' ORDER BY id`),
    db.all(`SELECT creator_id, sent_day, product_name FROM samples WHERE status IN ('dikirim','diterima') ORDER BY sent_day`),
    db.all('SELECT status, COUNT(*)::int AS n FROM creators GROUP BY status'),
  ]);
  const smpBy = new Map(); for (const s of smp) (smpBy.get(s.creator_id) || smpBy.set(s.creator_id, []).get(s.creator_id)).push(s);
  const tugas = [];
  for (const c of cs) {
    const sejakKontak = c.last_contact ? daysBetween(c.last_contact, t) : null, alasan = []; let jenis = null, hari = 0;
    const sm = (smpBy.get(c.id) || []).map(s => ({ produk: s.product_name || null, hari: daysBetween(s.sent_day, t) })).filter(s => s.hari >= A.sampelMinHari);
    if (sm.length && (sejakKontak == null || sejakKontak >= A.sampelUlangHari)) { jenis = 'sampel'; hari = Math.max(...sm.map(s => s.hari)); alasan.push(`${sm.length} sampel belum diposting (paling lama ${hari} hari)`); }
    const lewat = ok(c.next_follow) && c.next_follow <= t ? daysBetween(c.next_follow, t) : null;
    if (lewat != null) { alasan.push(lewat === 0 ? 'jadwal follow-up hari ini' : `jadwal follow-up terlewat ${lewat} hari`); if (!jenis) { jenis = 'follow'; hari = lewat; } }
    if ((c.status === 'prospek' || c.status === 'dihubungi') && !(ok(c.next_follow) && c.next_follow > t)) {
      const dasar = c.last_contact || c.created_at, h = dasar ? daysBetween(dasar, t) : null;
      if (h != null && h >= A.calonMinHari) { alasan.push(c.last_contact ? `${h} hari sejak terakhir dihubungi` : `${h} hari sejak dicatat, belum pernah dihubungi`); if (!jenis) { jenis = c.status === 'prospek' && !c.last_contact ? 'calon' : 'dihubungi'; hari = h; } }
    }
    if (!jenis) continue;
    const produk = jenis === 'sampel' ? [...new Set(sm.map(s => s.produk).filter(Boolean))].slice(0, 2).join(' & ') || null : null, n = waNumber(c.contact);
    tugas.push({ creator_id: c.id, name: c.name, handle: c.handle, contact: c.contact, status: c.status, jenis, hari, alasan, lastContact: c.last_contact, nextFollow: c.next_follow, followNote: c.follow_note,
      sampel: sm.slice(0, 5), nomorOk: !!n, wa: n ? 'https://wa.me/' + n : null, pesan: pesanTugas({ jenis, nama: c.name, toko, produk, hari: jenis === 'sampel' ? hari : null, komisi: c.commission_pct, catatan: c.follow_note }) });
  }
  tugas.sort((a, b) => URUT[a.jenis] - URUT[b.jenis] || b.hari - a.hari || a.name.localeCompare(b.name));
  const ids = tugas.map(x => x.creator_id), riw = ids.length ? await db.all(`SELECT creator_id, day, jenis, note FROM creator_contacts WHERE creator_id = ANY(?::int[]) ORDER BY day DESC, id DESC`, [ids]) : [];
  const rBy = new Map(); for (const r of riw) { const a = rBy.get(r.creator_id) || rBy.set(r.creator_id, []).get(r.creator_id); if (a.length < 3) a.push({ day: r.day, jenis: r.jenis, note: r.note }); }
  for (const x of tugas) x.riwayat = rBy.get(x.creator_id) || [];
  const hit = k => tugas.filter(x => x.jenis === k).length;
  const jadwal = cs.filter(c => ok(c.next_follow) && c.next_follow > t).length;
  return { hariIni: t, tugas, ringkas: { total: tugas.length, sampel: hit('sampel'), follow: hit('follow'), dihubungi: hit('dihubungi'), calon: hit('calon'), terjadwal: jadwal },
    alur: Object.fromEntries(alur.map(r => [r.status, r.n])), aturan: A,
    catatan: ['Tugas dibuat dari aturan tetap (bukan AI). Sampel dianggap perlu diingatkan setelah ' + A.sampelMinHari + ' hari belum diposting, lalu diulang tiap ' + A.sampelUlangHari + ' hari; calon/kreator yang sudah dihubungi muncul lagi setelah ' + A.calonMinHari + ' hari tanpa kontak; jadwal follow-up muncul pada tanggalnya.',
      'Aplikasi hanya menyiapkan teks dan tautan WhatsApp: kamu menekan kirim sendiri. Setelah terkirim, tekan "Sudah dihubungi" supaya tugasnya hilang dan jadwal berikutnya tercatat.'] };
}

// Tandai sudah dihubungi: catat tanggal, geser status calon -> dihubungi, jadwalkan follow-up berikutnya (tunda = jumlah hari, 0/kosong = tanpa jadwal).
export async function selesaiTugas(creatorId, { tunda, note, jenis } = {}) {
  const c = await db.get('SELECT id, status FROM creators WHERE id=?', [creatorId]); if (!c) throw new Error('Kreator tidak ditemukan.');
  const t = today(), hari = Math.max(0, Math.min(180, Math.round(Number(tunda)) || 0)), nf = hari ? addDays(t, hari) : null, j = JENIS.has(jenis) ? jenis : 'kontak';
  await db.run(`UPDATE creators SET last_contact=?, next_follow=?, status=CASE WHEN status='prospek' THEN 'dihubungi' ELSE status END${hari ? '' : ', follow_note=NULL'} WHERE id=?`, [t, nf, creatorId]);
  await db.run('INSERT INTO creator_contacts(creator_id, day, jenis, note) VALUES(?,?,?,?)', [creatorId, t, j, note ? String(note).slice(0, 200) : null]);
  return { nextFollow: nf };
}
// Atur/hapus jadwal follow-up tanpa mencatat kontak.
export async function jadwalFollow(creatorId, { next_follow, follow_note } = {}) {
  if (!(await db.get('SELECT 1 AS x FROM creators WHERE id=?', [creatorId]))) throw new Error('Kreator tidak ditemukan.');
  const nf = next_follow ? String(next_follow) : null; if (nf && !ok(nf)) throw new Error('Tanggal follow-up tidak valid.');
  await db.run('UPDATE creators SET next_follow=?, follow_note=? WHERE id=?', [nf, nf && follow_note ? String(follow_note).slice(0, 200) : null, creatorId]);
  return { nextFollow: nf };
}
