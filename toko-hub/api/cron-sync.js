// Fungsi PRIVAT yang hanya bisa dipanggil oleh penjadwal Vercel (lihat "schedules" di vercel.json). Tidak punya alamat publik.
// Menggantikan setInterval di server lama: sinkron semua toko lalu bersih-bersih data sementara.
import { handleSchedule } from '@vercel/schedules';
import { syncAll, housekeeping } from '../lib/sync.js';

export const POST = handleSchedule(async meta => {
  console.log(`jadwal ${meta.name} (${meta.executionId}) untuk ${meta.scheduledAt.toISOString()}`);
  const results = await syncAll();   // aman dijalankan ganda: kunci pinjaman di database mencegah tumpang tindih, dan hasilnya idempoten
  const gagal = results.filter(r => !r.ok);
  console.log(`sinkron: ${results.length} toko, ${gagal.length} bermasalah`);
  console.log('bersih-bersih:', JSON.stringify(await housekeeping()));
});
