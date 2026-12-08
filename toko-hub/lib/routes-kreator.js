// Rute Kreator (laporan, kampanye, postingan, broadcast, reward, SPK, alat hitung). Dipanggil dari lib/app.js setelah login & pemeriksaan izin.
import { db } from './db.js';
import { parseFilter } from './analytics.js';
import { can, audit } from './auth.js';
import { num, dateStr, parseCsv } from './csv.js';
import { today } from './dates.js';
import { getSetting, setSetting } from './db.js';
import { performaKreator, laporanVideo, kampanyeHasil, pesananKampanye, rewardReport, setRewardRule, getRewardRule, catatBayar, setLevelKreator, bayarSemua, eksporReward, laporanKreator, pipelineKreator, cekTarif, monthRange, kreatorIklan } from './kreator.js';
import { tugasKreator, selesaiTugas, jadwalFollow } from './tugas.js';
import { engagement, parsePostUrl, hostTikTokOk, renderTemplate, waLink, waNumber, buatSpk, toCsv, VARIABEL } from './kreator-tools.js';

const nz = v => (v === '' || v === undefined || v === null ? null : v);
const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const STAGE = ['diajak', 'setuju', 'sampel', 'posting', 'selesai', 'batal'], STATUS_K = ['rencana', 'berjalan', 'selesai'];
const intOrNull = v => { const n = num(v); return n == null ? null : Math.round(n); };

// Membuka tautan pendek TikTok untuk mengetahui id videonya. Hanya host TikTok yang diikuti (maks. 4 pengalihan, 5 detik per langkah); gagal = null.
export async function resolveShort(url, fetcher = fetch) {
  let cur = url;
  for (let i = 0; i < 4; i++) {
    let u; try { u = new URL(cur); } catch { return null; }
    if (u.protocol !== 'https:' || !hostTikTokOk(u.hostname)) return null;
    const pu = parsePostUrl(u.toString()); if (pu && pu.videoId) return pu;
    let r; try { r = await fetcher(u.toString(), { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; TokoHub)' } }); } catch { return null; }
    const loc = r.headers.get('location'); if (!loc) return null;
    cur = new URL(loc, u).toString();
  }
  const pu = parsePostUrl(cur); return pu && pu.videoId ? pu : null;
}

const DEFAULT_TEMPLATES = [
  ['Ajakan kolaborasi', 'Halo kak {nama}, saya dari {toko}. Kami suka konten kakak di {handle}. Kami ingin mengajak kakak berkolaborasi mempromosikan {produk} dengan komisi {komisi}. Kalau berkenan, boleh kami kirim sampel dan brief-nya? Terima kasih kak. 🙏'],
  ['Pengingat posting sampel', 'Halo kak {nama}, sampel {produk} dari {toko} sudah sampai ya kak? Kalau sudah, kami tunggu kontennya di {handle}. Kabari kami kalau ada kendala, ya. Terima kasih!'],
  ['Info kampanye', 'Halo kak {nama}, kami sedang menjalankan kampanye "{kampanye}" ({mulai} s/d {selesai}) untuk {produk}. Komisi {komisi}. Tertarik bergabung kak? Detail & tautan: {link}'],
];
async function ensureTemplates() {
  if (await getSetting('bc_seeded')) return;
  await setSetting('bc_seeded', '1');
  if ((await db.get('SELECT COUNT(*)::int AS n FROM broadcast_templates')).n === 0) for (const [n, b] of DEFAULT_TEMPLATES) await db.run('INSERT INTO broadcast_templates(name, body) VALUES(?,?)', [n, b]);
}
const pihak1 = async () => (await getSetting('spk_pihak1')) || (await db.get("SELECT name FROM shops WHERE demo=0 ORDER BY id LIMIT 1"))?.name || '';
const rp = v => 'Rp ' + Math.round(v).toLocaleString('id-ID');

export async function kreatorRoutes(c) {
  const { p, m, q, body, user, ip, send, res } = c;
  if (!/^\/api\/(kreator|kampanye|posts|broadcast|reward|spk)(\/|$)/.test(p)) return false;
  const money = can(user, 'keuangan:lihat'), f = parseFilter(q); let mm;
  const bad = (code, error) => { send(res, code, { error }); return true; };
  const rangeQ = () => { const to = ok(q.to) ? q.to : today(), from = ok(q.from) ? q.from : new Date(Date.parse(to) - 29 * 864e5).toISOString().slice(0, 10); return [from, to]; };

  // ---- Laporan & performa
  if (p === '/api/kreator/laporan' && m === 'GET') return send(res, 200, await laporanKreator(f, q.type === 'bulan' ? 'bulan' : 'minggu', q.anchor, { money })), true;
  if (p === '/api/kreator/performa' && m === 'GET') { const [a, b] = rangeQ(); return send(res, 200, { dari: a, sampai: b, rows: await performaKreator(f, a, b, { money }) }), true; }
  if (p === '/api/kreator/video' && m === 'GET') { const [a, b] = rangeQ(); return send(res, 200, await laporanVideo(f, a, b, { money })), true; }
  if (p === '/api/kreator/iklan' && m === 'GET') return money ? send(res, 200, await kreatorIklan(f)) : send(res, 403, { error: 'Data iklan hanya untuk peran dengan izin keuangan.' }), true;
  if (p === '/api/kreator/pipeline' && m === 'GET') return send(res, 200, await pipelineKreator()), true;
  if (p === '/api/kreator/tugas' && m === 'GET') return send(res, 200, await tugasKreator({ toko: await pihak1() })), true;
  if (p === '/api/kreator/tugas/selesai' && m === 'POST') {
    const cid = Number(body.creator_id); if (!Number.isInteger(cid)) return bad(400, 'Kreator tidak valid.');
    try { const r = await selesaiTugas(cid, body); await audit(user, ip, 'kreator-dihubungi', `${cid} ${String(body.jenis || 'kontak').slice(0, 12)} tunda=${Math.round(Number(body.tunda)) || 0}`); return send(res, 200, { ok: true, ...r }), true; } catch (e) { return bad(400, e.message); }
  }
  if (p === '/api/kreator/tugas/jadwal' && m === 'PUT') {
    const cid = Number(body.creator_id); if (!Number.isInteger(cid)) return bad(400, 'Kreator tidak valid.');
    try { const r = await jadwalFollow(cid, body); await audit(user, ip, 'kreator-jadwal', `${cid} ${r.nextFollow || 'hapus'}`); return send(res, 200, { ok: true, ...r }), true; } catch (e) { return bad(400, e.message); }
  }

  // ---- Impor profil kreator dari CSV (akun, pengikut, jenis, bidang, kontak, tarif): memperbarui yang sudah ada dan menambah yang baru
  if (p === '/api/kreator/impor-profil' && m === 'POST') {
    const rows = parseCsv(body.text).slice(0, 2000); if (!rows.length) return bad(400, 'Tidak ada baris data. Baris pertama harus judul kolom, mis. akun;pengikut;jenis;bidang;whatsapp;tarif.');
    const pick = (r, ...k) => { for (const x of k) if (r[x] != null && r[x] !== '') return r[x]; return null; }, bare = v => String(v || '').trim().replace(/^@/, '').toLowerCase();
    const KIND = { kol: 'kol', influencer: 'kol', afiliasi: 'afiliasi', affiliate: 'afiliasi', ugc: 'ugc' };
    let baru = 0, upd = 0, skip = 0, jenisX = 0;
    const exist = await db.all('SELECT id, handle, name FROM creators'), byKey = new Map(); for (const c of exist) { if (c.handle) byKey.set(bare(c.handle), c.id); byKey.set(bare(c.name), c.id); }
    for (const r of rows) {
      const handle = pick(r, 'akun', 'handle', 'username', 'tiktok', 'kreator'), name = pick(r, 'nama', 'name') || (handle ? String(handle).replace(/^@/, '') : null);
      if (!handle && !name) { skip++; continue; }
      const kindRaw = pick(r, 'jenis', 'kind', 'tipe'), kind = kindRaw ? KIND[bare(kindRaw)] : null; if (kindRaw && !kind) jenisX++;
      const f = { followers: pick(r, 'pengikut', 'followers', 'follower'), niche: pick(r, 'bidang', 'niche', 'kategori'), contact: pick(r, 'whatsapp', 'kontak', 'contact', 'hp', 'telepon'), rate_card: pick(r, 'tarif', 'rate_card', 'ratecard', 'rate'), address: pick(r, 'alamat', 'address'), profile_url: pick(r, 'profil', 'link', 'profile_url') };
      const vals = { followers: f.followers == null ? null : Math.round(num(f.followers) ?? NaN), niche: f.niche, contact: f.contact, rate_card: f.rate_card == null ? null : num(f.rate_card), address: f.address, profile_url: f.profile_url, kind };
      for (const k of ['followers', 'rate_card']) if (vals[k] != null && !(Number.isFinite(vals[k]) && vals[k] >= 0)) vals[k] = null;
      const id = byKey.get(bare(handle || name)) || byKey.get(bare(name));
      if (id) {
        await db.run(`UPDATE creators SET followers=COALESCE(?,followers), niche=COALESCE(?,niche), contact=COALESCE(?,contact), rate_card=COALESCE(?,rate_card), address=COALESCE(?,address), profile_url=COALESCE(?,profile_url), kind=COALESCE(?,kind) WHERE id=?`,
          [vals.followers, vals.niche, vals.contact, vals.rate_card, vals.address, vals.profile_url, vals.kind, id]); upd++;
      } else {
        const h = handle ? (String(handle).startsWith('@') ? String(handle) : '@' + handle) : null;
        const nid = (await db.run(`INSERT INTO creators(name,handle,followers,niche,contact,rate_card,address,profile_url,kind,status,source) VALUES(?,?,?,?,?,?,?,?,?,'prospek','manual') RETURNING id`, [String(name).slice(0, 120), h, vals.followers, vals.niche, vals.contact, vals.rate_card, vals.address, vals.profile_url, vals.kind])).rows[0].id;
        byKey.set(bare(h || name), nid); byKey.set(bare(name), nid); baru++;
      }
    }
    await audit(user, ip, 'impor-profil-kreator', `${upd} diperbarui, ${baru} baru`);
    return send(res, 200, { ok: true, diperbarui: upd, baru, dilewati: skip, jenisTidakDikenal: jenisX }), true;
  }

  // ---- Alat hitung
  if (p === '/api/kreator/engagement' && m === 'POST') { const r = engagement(body); return send(res, r.ok ? 200 : 400, r.ok ? r : { error: r.error }), true; }
  if (p === '/api/kreator/cek-tarif' && m === 'POST') {
    if (!money && (body.margin == null || body.margin === '')) return bad(400, 'Isi margin untung sendiri (peran Anda tidak melihat data keuangan toko).');
    const r = await cekTarif(f, { creatorId: Number(body.creator_id) || null, tarif: num(body.tarif), tayangan: nz(body.tayangan) == null ? null : num(body.tayangan), omzetPerVideo: nz(body.omzet_per_video) == null ? null : num(body.omzet_per_video), margin: nz(body.margin) == null ? null : num(body.margin) });
    if (!money) { delete r.dasar.marginDari; r.dasar.omzet90 = undefined; }
    return send(res, r.ok ? 200 : 400, r.ok ? r : { error: r.error }), true;
  }

  // ---- Kampanye
  if (p === '/api/kampanye' && m === 'GET') {
    const list = await db.all('SELECT * FROM campaigns ORDER BY (status=\'selesai\'), id DESC LIMIT 60'), out = [];
    for (const k of list) { const h = await kampanyeHasil(k, f, { money }); out.push({ ...k, kreator: h.kreator.length, omzet: h.hasil.omzet, pesanan: h.hasil.pesanan, biaya: h.hasil.biayaTotal, roas: h.hasil.roas, progressOmzet: h.hasil.progressOmzet, untungBersih: h.hasil.untungBersih ?? null }); }
    return send(res, 200, out), true;
  }
  const campaignFields = b => {
    const name = String(b.name || '').trim(); if (!name) return { error: 'Nama kampanye wajib diisi.' };
    const s = ok(b.start_day) ? b.start_day : null, e = ok(b.end_day) ? b.end_day : null; if (s && e && e < s) return { error: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' };
    return { v: [name.slice(0, 120), nz(b.goal), s, e, STATUS_K.includes(b.status) ? b.status : 'rencana', num(b.budget), num(b.target_omzet), intOrNull(b.target_pesanan), num(b.commission_pct), nz(b.notes)] };
  };
  if (p === '/api/kampanye' && m === 'POST') {
    const r = campaignFields(body); if (r.error) return bad(400, r.error);
    const id = (await db.run('INSERT INTO campaigns(name,goal,start_day,end_day,status,budget,target_omzet,target_pesanan,commission_pct,notes) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id', r.v)).rows[0].id;
    await audit(user, ip, 'kampanye-baru', r.v[0]); return send(res, 200, { ok: true, id }), true;
  }
  if ((mm = p.match(/^\/api\/kampanye\/(\d+)$/))) {
    const id = Number(mm[1]), cur = await db.get('SELECT * FROM campaigns WHERE id=?', [id]); if (!cur) return bad(404, 'Kampanye tidak ditemukan.');
    if (m === 'GET') return send(res, 200, await kampanyeHasil(cur, f, { money })), true;
    if (m === 'PUT') { const r = campaignFields({ ...cur, ...body }); if (r.error) return bad(400, r.error); await db.run('UPDATE campaigns SET name=?,goal=?,start_day=?,end_day=?,status=?,budget=?,target_omzet=?,target_pesanan=?,commission_pct=?,notes=? WHERE id=?', [...r.v, id]); return send(res, 200, { ok: true }), true; }
    if (m === 'DELETE') { await db.run('DELETE FROM campaigns WHERE id=?', [id]); await audit(user, ip, 'kampanye-hapus', cur.name); return send(res, 200, { ok: true }), true; }
  }
  if ((mm = p.match(/^\/api\/kampanye\/(\d+)\/kreator$/)) && m === 'POST') {
    const id = Number(mm[1]), cid = Number(body.creator_id);
    if (!(await db.get('SELECT 1 AS x FROM campaigns WHERE id=?', [id])) || !(await db.get('SELECT 1 AS x FROM creators WHERE id=?', [cid]))) return bad(400, 'Kampanye atau kreator tidak ditemukan.');
    await db.run(`INSERT INTO campaign_creators(campaign_id, creator_id, fee, target_videos, stage, notes) VALUES(?,?,?,?,?,?)
      ON CONFLICT(campaign_id, creator_id) DO UPDATE SET fee=excluded.fee, target_videos=excluded.target_videos, stage=excluded.stage, notes=excluded.notes`,
    [id, cid, Math.max(0, num(body.fee) || 0), Math.max(0, intOrNull(body.target_videos) ?? 1), STAGE.includes(body.stage) ? body.stage : 'diajak', nz(body.notes)]);
    return send(res, 200, { ok: true }), true;
  }
  if ((mm = p.match(/^\/api\/kampanye\/(\d+)\/kreator\/(\d+)$/)) && m === 'DELETE') { await db.run('DELETE FROM campaign_creators WHERE campaign_id=? AND creator_id=?', [Number(mm[1]), Number(mm[2])]); return send(res, 200, { ok: true }), true; }
  if ((mm = p.match(/^\/api\/kampanye\/(\d+)\/export$/)) && m === 'GET') {
    const cur = await db.get('SELECT * FROM campaigns WHERE id=?', [Number(mm[1])]); if (!cur) return bad(404, 'Kampanye tidak ditemukan.');
    const jenis = ['kreator', 'pesanan', 'posting'].includes(q.jenis) ? q.jenis : 'kreator', h = await kampanyeHasil(cur, f, { money });
    let csv;
    if (jenis === 'kreator') csv = toCsv(h.kreator, [['name', 'Kreator'], ['handle', 'Akun'], ['stage', 'Tahap'], ['fee', 'Fee (Rp)'], ['sampelBiaya', 'Modal sampel (Rp)'], ['sampelOngkir', 'Ongkir sampel (Rp)'], ['komisi', 'Komisi (Rp)'], ['pesanan', 'Pesanan'], ['omzet', 'Omzet (Rp)'], ['video', 'Video berjualan'], ['posting', 'Posting dicatat'], ['tayangan', 'Tayangan posting'], ...(money ? [['untung', 'Untung sebelum fee (Rp)'], ['bersih', 'Untung bersih (Rp)']] : [])]);
    else if (jenis === 'posting') csv = toCsv(h.posting.map(x => ({ ...x, kreator: h.kreator.find(k => k.creator_id === x.creator_id)?.name })), [['kreator', 'Kreator'], ['url', 'Tautan'], ['posted_day', 'Tanggal'], ['views', 'Tayangan'], ['likes', 'Suka'], ['comments', 'Komentar'], ['shares', 'Bagikan']]);
    else csv = toCsv(await pesananKampanye(cur, f, { money }), [['order_no', 'No pesanan'], ['day', 'Tanggal'], ['kreator', 'Kreator'], ['handle', 'Akun'], ['content_id', 'Id konten'], ['omzet', 'Omzet (Rp)'], ['komisi', 'Komisi (Rp)'], ...(money ? [['untung', 'Untung (Rp)']] : [])]);
    const fn = `kampanye-${cur.id}-${jenis}.csv`;
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${fn}"`, 'cache-control': 'no-store' }); res.end(csv); return true;
  }

  // ---- Postingan (tautan video)
  if (p === '/api/posts' && m === 'GET') {
    const rows = await db.all(`SELECT p.id, p.creator_id, c.name AS creator, c.handle, p.campaign_id, k.name AS campaign, p.url, p.video_id, p.posted_day, p.source, p.notes,
        COALESCE(v.eng_views, v.views, p.views) AS views, COALESCE(v.likes, p.likes) AS likes, COALESCE(v.comments, p.comments) AS comments, COALESCE(v.shares, p.shares) AS shares, (v.video_id IS NOT NULL) AS otomatis
      FROM posts p JOIN creators c ON c.id=p.creator_id LEFT JOIN campaigns k ON k.id=p.campaign_id LEFT JOIN LATERAL (SELECT * FROM videos x WHERE x.video_id=p.video_id ORDER BY x.updated_at DESC LIMIT 1) v ON true
      WHERE (?::int IS NULL OR p.creator_id=?) AND (?::int IS NULL OR p.campaign_id=?) ORDER BY p.id DESC LIMIT 300`, [Number(q.creator) || null, Number(q.creator) || null, Number(q.campaign) || null, Number(q.campaign) || null]);
    return send(res, 200, rows.map(r => { const e = engagement({ views: r.views, likes: r.likes, comments: r.comments, shares: r.shares }); return { ...r, er: e.ok ? e.erTayang : null }; })), true;
  }
  if (p === '/api/posts' && m === 'POST') {
    let pu = parsePostUrl(body.url); if (!pu) return bad(400, 'Tautan tidak valid. Tempel alamat lengkap yang diawali https://');
    let note = '';
    if (pu.pendek) { const r = await resolveShort(pu.url); if (r) pu = { ...r, url: pu.url }; else note = 'Tautan pendek tidak bisa dibuka dari server: isi angka tayangan manual, atau tempel tautan lengkap (…/@akun/video/…).'; }
    const vid = pu.videoId ? await db.get('SELECT * FROM videos WHERE video_id=? ORDER BY updated_at DESC LIMIT 1', [pu.videoId]) : null;
    let cid = Number(body.creator_id) || null;
    if (!cid && (pu.username || vid?.username)) { const u = String(pu.username || vid.username).toLowerCase().replace(/^@/, ''); cid = (await db.get("SELECT id FROM creators WHERE lower(replace(handle,'@',''))=? OR lower(name)=? LIMIT 1", [u, u]))?.id || null; }
    if (!cid || !(await db.get('SELECT 1 AS x FROM creators WHERE id=?', [cid]))) return bad(400, 'Pilih kreatornya (akun pada tautan tidak cocok dengan kreator yang ada).');
    const camp = Number(body.campaign_id) || null;
    const day = (vid?.post_time || '').slice(0, 10) || (ok(body.posted_day) ? body.posted_day : null);
    const n = k => (nz(body[k]) == null ? null : intOrNull(body[k]));
    const id = (await db.run(`INSERT INTO posts(creator_id, campaign_id, url, video_id, username, posted_day, views, likes, comments, shares, source, notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      [cid, camp, pu.url.slice(0, 500), pu.videoId, pu.username || vid?.username || null, day, n('views'), n('likes'), n('comments'), n('shares'), vid ? 'tiktok' : 'manual', nz(body.notes)])).rows[0].id;
    // kemajuan otomatis: sampel yang menunggu ditandai sudah posting, status kreator naik
    await db.run(`UPDATE samples SET status='sudah_posting', post_url=?, posted_day=? WHERE id=(SELECT id FROM samples WHERE creator_id=? AND status IN ('dikirim','diterima') ORDER BY sent_day LIMIT 1)`, [pu.url.slice(0, 500), day || today(), cid]);
    await db.run(`UPDATE creators SET status='sudah_posting' WHERE id=? AND status IN ('prospek','dihubungi','sampel_dikirim')`, [cid]);
    return send(res, 200, { ok: true, id, otomatis: !!vid, catatan: note || (vid ? 'Angka tayangan dan keterlibatan diambil otomatis dari analitik toko.' : (pu.videoId ? 'Video ini belum ada di analitik toko (biasanya baru muncul setelah ada penjualan/tayangan tercatat): isi angka manual.' : '')) }), true;
  }
  if ((mm = p.match(/^\/api\/posts\/(\d+)$/)) && m === 'DELETE') { await db.run('DELETE FROM posts WHERE id=?', [Number(mm[1])]); return send(res, 200, { ok: true }), true; }

  // ---- Template & broadcast (pesan disiapkan, dikirim lewat tautan WhatsApp: tidak ada pengiriman otomatis)
  if (p === '/api/broadcast/template' && m === 'GET') { await ensureTemplates(); return send(res, 200, { templates: await db.all('SELECT * FROM broadcast_templates ORDER BY id'), variabel: VARIABEL }), true; }
  if (p === '/api/broadcast/template' && m === 'POST') {
    const name = String(body.name || '').trim(), text = String(body.body || '').trim(); if (!name || !text) return bad(400, 'Nama dan isi template wajib diisi.'); if (text.length > 2000) return bad(400, 'Isi template maksimal 2000 karakter.');
    const id = body.id ? Number(body.id) : null;
    if (id) { await db.run('UPDATE broadcast_templates SET name=?, body=? WHERE id=?', [name.slice(0, 80), text, id]); return send(res, 200, { ok: true, id }), true; }
    return send(res, 200, { ok: true, id: (await db.run('INSERT INTO broadcast_templates(name, body) VALUES(?,?) RETURNING id', [name.slice(0, 80), text])).rows[0].id }), true;
  }
  if ((mm = p.match(/^\/api\/broadcast\/template\/(\d+)$/)) && m === 'DELETE') { await setSetting('bc_seeded', '1'); await db.run('DELETE FROM broadcast_templates WHERE id=?', [Number(mm[1])]); return send(res, 200, { ok: true }), true; }
  if (p === '/api/broadcast/render' && m === 'POST') {
    const tpl = body.template_id ? await db.get('SELECT body FROM broadcast_templates WHERE id=?', [Number(body.template_id)]) : null, text = tpl ? tpl.body : String(body.body || '');
    if (!text.trim()) return bad(400, 'Pilih template atau tulis pesan.');
    const ids = (Array.isArray(body.creator_ids) ? body.creator_ids : []).map(Number).filter(Number.isInteger).slice(0, 200); if (!ids.length) return bad(400, 'Pilih minimal satu kreator.');
    const camp = body.campaign_id ? await db.get('SELECT * FROM campaigns WHERE id=?', [Number(body.campaign_id)]) : null, toko = await pihak1(), extra = body.vars && typeof body.vars === 'object' ? body.vars : {};
    const creators = await db.all('SELECT * FROM creators WHERE id = ANY(?::int[])', [ids]), cc = camp ? await db.all('SELECT * FROM campaign_creators WHERE campaign_id=?', [camp.id]) : [];
    const rows = creators.map(k => {
      const kc = cc.find(x => x.creator_id === k.id), kom = camp?.commission_pct ?? k.commission_pct, tarif = kc?.fee || k.rate_card;
      const vars = { nama: k.name, handle: k.handle, toko, kampanye: camp?.name, mulai: camp?.start_day, selesai: camp?.end_day, komisi: kom != null ? kom + '%' : null, tarif: tarif ? rp(tarif) : null, produk: extra.produk, link: extra.link, pengirim: extra.pengirim };
      const r = renderTemplate(text, vars), wa = waLink(k.contact, r.text);
      return { creator_id: k.id, name: k.name, contact: k.contact, nomorOk: !!waNumber(k.contact), text: r.text, kosong: r.kosong, tidakDikenal: r.tidakDikenal, wa };
    });
    return send(res, 200, { rows, catatan: 'Aplikasi menyiapkan pesan dan tautan WhatsApp; Anda menekan kirim sendiri. Pengiriman otomatis massal butuh WhatsApp Business API (berbayar, perlu persetujuan Meta) dan belum tersambung.' }), true;
  }
  if (p === '/api/broadcast/dikirim' && m === 'POST') {
    const ids = (Array.isArray(body.creator_ids) ? body.creator_ids : []).map(Number).filter(Number.isInteger).slice(0, 200);
    if (ids.length) { await db.run('UPDATE creators SET last_contact=? WHERE id = ANY(?::int[])', [today(), ids]); await db.run(`UPDATE creators SET status='dihubungi' WHERE id = ANY(?::int[]) AND status='prospek'`, [ids]); }
    return send(res, 200, { ok: true, diperbarui: ids.length }), true;
  }

  // ---- Reward bulanan
  if (p === '/api/reward' && m === 'GET') return send(res, 200, await rewardReport(f, q.month)), true;
  if (p === '/api/reward/aturan' && m === 'PUT') { try { return send(res, 200, { ok: true, rule: await setRewardRule(body) }), true; } catch (e) { return bad(400, e.message); } }
  if (p === '/api/reward/bayar' && m === 'PUT') {
    const cid = Number(body.creator_id), mo = monthRange(body.month).month; if (!(await db.get('SELECT 1 AS x FROM creators WHERE id=?', [cid]))) return bad(400, 'Kreator tidak ditemukan.');
    await catatBayar(cid, mo, body); await audit(user, ip, 'reward-catat', `${cid} ${mo} ${body.status || 'belum'} ${Math.round(Number(body.amount) || 0)}`); return send(res, 200, { ok: true }), true;
  }
  if (p === '/api/reward/aturan' && m === 'GET') return send(res, 200, await getRewardRule()), true;
  if (p === '/api/reward/level' && m === 'PUT') {
    const cid = Number(body.creator_id); if (!(await db.get('SELECT 1 AS x FROM creators WHERE id=?', [cid]))) return bad(400, 'Kreator tidak ditemukan.');
    try { await setLevelKreator(cid, body.level); } catch (e) { return bad(400, e.message); }
    await audit(user, ip, 'reward-level', `${cid} ${String(body.level || 'Standar').slice(0, 40)}`); return send(res, 200, { ok: true }), true;
  }
  if (p === '/api/reward/bayar-semua' && m === 'POST') {
    try { const r = await bayarSemua(f, body.month); await audit(user, ip, 'reward-lunas-semua', `${r.month} ${r.kreator} kreator ${r.jumlah}`); return send(res, 200, { ok: true, ...r }), true; } catch (e) { return bad(400, e.message); }
  }
  if (p === '/api/reward/ekspor' && m === 'GET') {
    const r = await eksporReward(f, q.month, { semua: q.semua === '1' });
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="reward-${r.month}.csv"`, 'cache-control': 'no-store' }); res.end(r.csv); return true;
  }

  // ---- SPK
  if (p === '/api/spk' && m === 'GET') {
    const cr = Number(q.creator) ? await db.get('SELECT * FROM creators WHERE id=?', [Number(q.creator)]) : null, camp = Number(q.campaign) ? await db.get('SELECT * FROM campaigns WHERE id=?', [Number(q.campaign)]) : null;
    const kc = cr && camp ? await db.get('SELECT * FROM campaign_creators WHERE campaign_id=? AND creator_id=?', [camp.id, cr.id]) : null;
    if (!cr) return bad(400, 'Pilih kreator.');
    return send(res, 200, buatSpk({ pihak1: q.pihak1 || await pihak1(), creator: cr, campaign: camp, tarif: nz(q.tarif) ?? kc?.fee ?? cr.rate_card, komisiPersen: nz(q.komisi), jumlahVideo: nz(q.video) ?? kc?.target_videos, mulai: ok(q.mulai) ? q.mulai : null, selesai: ok(q.selesai) ? q.selesai : null, pembayaran: nz(q.bayar), tanggal: today() })), true;
  }
  if (p === '/api/spk/pihak1' && m === 'PUT') { await setSetting('spk_pihak1', String(body.name || '').trim().slice(0, 120)); return send(res, 200, { ok: true }), true; }
  return false;
}
