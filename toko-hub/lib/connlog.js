// Catatan koneksi marketplace (60 kejadian terakhir, disimpan di database agar sama di semua instance). Tidak pernah mencatat kunci/token.
import { db } from './db.js';

const redact = s => String(s ?? '').replace(/[A-Za-z0-9_\-]{28,}/g, '***').slice(0, 400);
export async function logEvent(src, step, ok, msg = '') {
  const m = redact(msg);
  console.log(`[${src}] ${step}: ${ok ? 'OK' : 'GAGAL'} ${m}`);
  try {
    await db.run(`WITH ins AS (INSERT INTO conn_events(t,src,step,ok,msg) VALUES(?,?,?,?,?) RETURNING id)
                  DELETE FROM conn_events WHERE id <= (SELECT id FROM ins) - 60`, [new Date().toISOString(), src, step, ok ? 1 : 0, m]);
  } catch (e) { console.error('connlog:', e.message); }   // gagal mencatat tidak boleh menggagalkan pekerjaan utama
}
export const events = async () => (await db.all('SELECT t, src, step, ok, msg FROM conn_events ORDER BY id DESC LIMIT 60')).map(e => ({ ...e, ok: !!e.ok }));
