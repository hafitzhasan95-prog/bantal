// Pembaca .xlsx tanpa dependensi (zip + XML). Hanya membaca nilai sel, tidak menjalankan apa pun dari file.
// File dianggap TIDAK tepercaya: ada batas ukuran & jumlah entri, dan tidak ada yang ditulis ke disk.
import zlib from 'node:zlib';

const MAX_ENTRIES = 3000, MAX_UNZIPPED = 150 * 1024 * 1024;

function unzip(buf) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Bukan file Excel (.xlsx) yang valid.');
  const total = buf.readUInt16LE(e + 10);
  if (total > MAX_ENTRIES) throw new Error('File Excel tidak wajar (terlalu banyak bagian).');
  let p = buf.readUInt32LE(e + 16), used = 0;
  const files = new Map();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('File Excel rusak.');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)) continue;
    used += usize; if (used > MAX_UNZIPPED) throw new Error('File Excel terlalu besar setelah dibuka.');
    const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(ds, ds + csize);
    files.set(name, (method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: MAX_UNZIPPED })).toString('utf8'));
  }
  return files;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const dec = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, k) => k[0] === '#' ? String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)) : ENT[k]).replace(/_x000D_/g, '');
const attrs = tag => { const o = {}; for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) o[m[1]] = dec(m[2]); return o; };
const textOf = x => [...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => dec(m[1])).join('');
const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export function readXlsx(buf) {
  const f = unzip(buf);
  if (!f.has('xl/workbook.xml')) throw new Error('Bukan file Excel (.xlsx) yang valid.');
  const shared = f.has('xl/sharedStrings.xml') ? [...f.get('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1])) : [];
  const rels = {};
  for (const m of (f.get('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)) { const a = attrs(m[0]); rels[a.Id] = a.Target; }
  const sheets = [];
  for (const m of f.get('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const a = attrs(m[0]); let t = rels[a['r:id']]; if (!t) continue;
    t = t.startsWith('/') ? t.slice(1) : 'xl/' + t;
    const xml = f.get(t); if (!xml) continue;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = Number(attrs(rm[1]).r) - 1; const row = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ca = attrs(cm[1]); if (!ca.r) continue;
        const inner = cm[2] || ''; const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (ca.t === 's') val = shared[Number(v)] ?? '';
        else if (ca.t === 'inlineStr') val = textOf(inner);
        else if (ca.t === 'str' || ca.t === 'e') val = v == null ? '' : dec(v);
        else if (ca.t === 'b') val = v === '1';
        else if (v != null && v !== '') { const num = Number(v); val = Number.isFinite(num) ? num : dec(v); }
        row[colIdx(ca.r)] = val;
      }
      for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
      rows[Number.isFinite(rn) ? rn : rows.length] = row;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets.push({ name: a.name, rows });
  }
  return sheets;
}
