// Pekerjaan lanjutan setelah respons dikirim. Di Vercel fungsi bisa dibekukan begitu respons selesai, jadi harus lewat waitUntil.
import { waitUntil } from '@vercel/functions';
import { cfg } from './env.js';
export function bg(p) {
  const safe = Promise.resolve(p).catch(e => console.error('latar belakang:', e.message));
  if (cfg.onVercel) { try { waitUntil(safe); } catch (e) { console.error('waitUntil:', e.message); } }
  return safe;
}
