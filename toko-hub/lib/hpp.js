// Aturan modal (HPP) per produk & variasi: daftar aturan, penerapan ke produk, dan ringkasannya. Logika pencocokan ada di SQL (lib/db.js: HPP_MATCH / HPP_APPLY_SQL).
import { db, HPP_APPLY_SQL, HPP_MATCH } from './db.js';

const STATEMENTS = HPP_APPLY_SQL.split(/;\s*\n/).map(x => x.trim()).filter(Boolean);
export async function applyHppRules() { for (const s of STATEMENTS) await db.run(s); }

export async function listHppRules() {
  const [rules, tot] = await Promise.all([
    db.all(`SELECT r.id, r.produk, r.varian, r.hpp, (SELECT COUNT(*)::int FROM products p WHERE ${HPP_MATCH}) AS cocok FROM hpp_rules r ORDER BY lower(r.produk), lower(r.varian), r.id`),
    db.get(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE hpp IS NOT NULL)::int AS dengan_modal, COUNT(*) FILTER (WHERE hpp_src = 'aturan')::int AS dari_aturan, COUNT(*) FILTER (WHERE hpp_src = 'manual')::int AS manual FROM products`),
  ]);
  return { rules, produk: { total: tot.total, denganModal: tot.dengan_modal, dariAturan: tot.dari_aturan, manual: tot.manual, tanpaModal: tot.total - tot.dengan_modal } };
}
const clean = s => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
const norm = s => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
export async function saveHppRule({ id, produk, varian, hpp }) {
  produk = clean(produk); varian = clean(varian); hpp = Number(hpp);
  if (norm(produk).length < 2) throw Object.assign(new Error('Isi kata pada judul produk (minimal 2 huruf/angka), contoh: accuro.'), { status: 400 });
  if (!Number.isFinite(hpp) || hpp < 0 || hpp > 1e9) throw Object.assign(new Error('Modal harus berupa angka (Rp), 0 atau lebih.'), { status: 400 });
  if (id) { const r = await db.run('UPDATE hpp_rules SET produk=?, varian=?, hpp=? WHERE id=? RETURNING id', [produk, varian, hpp, Number(id)]); if (!r.rows.length) throw Object.assign(new Error('Aturan tidak ditemukan.'), { status: 404 }); }
  else {
    if (await db.get('SELECT 1 AS x FROM hpp_rules WHERE th_norm(produk)=th_norm(?) AND th_norm(varian)=th_norm(?)', [produk, varian])) throw Object.assign(new Error('Aturan untuk produk dan variasi itu sudah ada. Ubah yang lama.'), { status: 409 });
    id = (await db.run('INSERT INTO hpp_rules(produk, varian, hpp) VALUES(?,?,?) RETURNING id', [produk, varian, hpp])).rows[0].id;
  }
  await applyHppRules(); return { id: Number(id) };
}
export async function deleteHppRule(id) { await db.run('DELETE FROM hpp_rules WHERE id=?', [Number(id)]); await applyHppRules(); }
