import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { resolve } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';

export const prerender = false;

// ---------------------------------------------------------------------------
// Minimal ZIP builder (Node built-in zlib — no external deps)
// ---------------------------------------------------------------------------
function u16le(n: number) { const b = Buffer.allocUnsafe(2); b.writeUInt16LE(n, 0); return b; }
function u32le(n: number) { const b = Buffer.allocUnsafe(4); b.writeUInt32LE(n, 0); return b; }

function crc32(data: Buffer): number {
  const T: number[] = [];
  for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[i] = c; }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = T[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry { name: string; data: Buffer; }

function buildZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.data, { level: 6 });
    const crc = crc32(entry.data);
    const local = Buffer.concat([
      Buffer.from([0x50,0x4b,0x03,0x04]), u16le(20), u16le(0), u16le(8),
      u16le(0), u16le(0x5600), u32le(crc), u32le(compressed.length),
      u32le(entry.data.length), u16le(name.length), u16le(0), name, compressed,
    ]);
    const central = Buffer.concat([
      Buffer.from([0x50,0x4b,0x01,0x02]), u16le(20), u16le(20), u16le(0), u16le(8),
      u16le(0), u16le(0x5600), u32le(crc), u32le(compressed.length),
      u32le(entry.data.length), u16le(name.length), u16le(0), u16le(0),
      u16le(0), u16le(0), u32le(0), u32le(offset), name,
    ]);
    locals.push(local); centrals.push(central); offset += local.length;
  }
  const cdStart = offset;
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.concat([
    Buffer.from([0x50,0x4b,0x05,0x06]), u16le(0), u16le(0),
    u16le(entries.length), u16le(entries.length), u32le(cdSize), u32le(cdStart), u16le(0),
  ]);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

// ---------------------------------------------------------------------------
// Helper: resolve the absolute path for a file_path stored in DB.
// file_path is stored as "uploads/xxx.pdf" (relative to data/).
// ---------------------------------------------------------------------------
function resolveFilePath(filePath: string): string {
  // filePath may be "uploads/xxx.pdf" or just "xxx.pdf"
  if (filePath.startsWith('uploads/') || filePath.startsWith('uploads\\')) {
    return resolve('data', filePath);
  }
  // Try data/uploads/ first, then data/ as fallback
  const a = resolve('data/uploads', filePath);
  if (existsSync(a)) return a;
  return resolve('data', filePath);
}

// ---------------------------------------------------------------------------
// Helper: wrap any image (jpg/jpeg/png/gif/webp) in a PDF page using pdf-lib
// ---------------------------------------------------------------------------
async function wrapImageAsPdf(imageBytes: Buffer, ext: string, fileName: string): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  let img;
  const lext = ext.toLowerCase();
  if (lext === 'jpg' || lext === 'jpeg') {
    img = await pdfDoc.embedJpg(imageBytes);
  } else if (lext === 'png') {
    img = await pdfDoc.embedPng(imageBytes);
  } else {
    // Can't embed — just return raw bytes as PDF/octet-stream
    return imageBytes;
  }
  const { width, height } = img.scale(1);
  const page = pdfDoc.addPage([width, height]);
  page.drawImage(img, { x: 0, y: 0, width, height });
  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

// ---------------------------------------------------------------------------
// GET /api/download-documents?id=<docId>  → single file (always as PDF)
// POST /api/download-documents            → ZIP of multiple docs
// ---------------------------------------------------------------------------

export const GET: APIRoute = async ({ url }) => {
  const idParam = url.searchParams.get('id');
  if (!idParam) return new Response('Missing id', { status: 400 });
  const docId = Number(idParam);
  if (isNaN(docId)) return new Response('Invalid id', { status: 400 });

  try {
    const db = getDb();
    const doc = db.prepare(`
      SELECT doc.file_name, doc.file_path, d.domain_name
      FROM documents doc
      LEFT JOIN domains d ON doc.domain_id = d.id
      WHERE doc.id = ?
    `).get(docId) as { file_name: string; file_path: string; domain_name: string } | undefined;

    if (!doc) return new Response('Document not found', { status: 404 });

    const absPath = resolveFilePath(doc.file_path);
    if (!existsSync(absPath)) {
      console.error('[download] File not found:', absPath, '| file_path in DB:', doc.file_path);
      return new Response(`File not found on disk: ${doc.file_path}`, { status: 404 });
    }

    const rawBytes = readFileSync(absPath);
    const ext = (doc.file_name.split('.').pop() ?? '').toLowerCase();

    let fileBytes: Buffer;
    let downloadName: string;

    if (ext === 'pdf') {
      fileBytes = rawBytes;
      downloadName = doc.file_name;
    } else {
      // Wrap image in PDF
      fileBytes = await wrapImageAsPdf(rawBytes, ext, doc.file_name);
      downloadName = doc.file_name.replace(/\.[^.]+$/, '.pdf');
    }

    // Mark as downloaded in DB
    try {
      db.prepare(`UPDATE documents SET downloaded = 1, downloaded_at = ? WHERE id = ?`)
        .run(new Date().toISOString(), docId);
    } catch {}

    return new Response(fileBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(downloadName)}"`,
        'Content-Length': String(fileBytes.length),
      },
    });
  } catch (e: any) {
    console.error('[download GET]', e);
    return new Response(`Error: ${e.message}`, { status: 500 });
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const docIds: number[] = Array.isArray(body.docIds)
      ? body.docIds.map(Number).filter((n: number) => !isNaN(n))
      : [];
    if (docIds.length === 0) return new Response('No docIds provided', { status: 400 });

    const db = getDb();
    const placeholders = docIds.map(() => '?').join(',');
    const docs = db.prepare(`
      SELECT doc.id, doc.file_name, doc.file_path, doc.type AS doc_type, d.domain_name
      FROM documents doc
      LEFT JOIN domains d ON doc.domain_id = d.id
      WHERE doc.id IN (${placeholders})
    `).all(...docIds) as { id: number; file_name: string; file_path: string; doc_type: string; domain_name: string }[];

    if (docs.length === 0) return new Response('No matching documents', { status: 404 });

    // Single file → direct PDF download
    if (docs.length === 1) {
      const doc = docs[0];
      const absPath = resolveFilePath(doc.file_path);
      if (!existsSync(absPath)) return new Response('File not found on disk', { status: 404 });
      const rawBytes = readFileSync(absPath);
      const ext = (doc.file_name.split('.').pop() ?? '').toLowerCase();
      let fileBytes: Buffer;
      let downloadName: string;
      if (ext === 'pdf') {
        fileBytes = rawBytes;
        downloadName = doc.file_name;
      } else {
        fileBytes = await wrapImageAsPdf(rawBytes, ext, doc.file_name);
        downloadName = doc.file_name.replace(/\.[^.]+$/, '.pdf');
      }
      try { db.prepare(`UPDATE documents SET downloaded = 1, downloaded_at = ? WHERE id = ?`).run(new Date().toISOString(), doc.id); } catch {}
      return new Response(fileBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(downloadName)}"`,
        },
      });
    }

    // Multiple files → ZIP, organised by domain folder (each file as PDF)
    const entries: ZipEntry[] = [];
    const usedNames = new Map<string, number>();

    for (const doc of docs) {
      const absPath = resolveFilePath(doc.file_path);
      if (!existsSync(absPath)) { console.warn('[zip] missing file:', absPath); continue; }
      const rawBytes = readFileSync(absPath);
      const ext = (doc.file_name.split('.').pop() ?? '').toLowerCase();

      let fileBytes: Buffer;
      let baseName: string;
      if (ext === 'pdf') {
        fileBytes = rawBytes;
        baseName = doc.file_name;
      } else {
        fileBytes = await wrapImageAsPdf(rawBytes, ext, doc.file_name);
        baseName = doc.file_name.replace(/\.[^.]+$/, '.pdf');
      }

      const folder = (doc.domain_name ?? 'unknown').replace(/[/\\:*?"<>|]/g, '_');
      let zipName = `${folder}/${baseName}`;

      const key = zipName.toLowerCase();
      const count = usedNames.get(key) ?? 0;
      if (count > 0) {
        const parts = baseName.split('.');
        const zipExt = parts.length > 1 ? `.${parts.pop()}` : '';
        zipName = `${folder}/${parts.join('.')}_(${count})${zipExt}`;
      }
      usedNames.set(key, count + 1);
      entries.push({ name: zipName, data: fileBytes });
    }

    if (entries.length === 0) return new Response('No files found on disk', { status: 404 });

    const zipBuffer = buildZip(entries);
    const ts = new Date().toISOString().slice(0, 10);

    // Mark all as downloaded
    try {
      const now = new Date().toISOString();
      db.prepare(`UPDATE documents SET downloaded = 1, downloaded_at = ? WHERE id IN (${placeholders})`).run(now, ...docIds);
    } catch {}

    return new Response(zipBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="SRS_Documents_${ts}.zip"`,
        'Content-Length': String(zipBuffer.length),
      },
    });
  } catch (e: any) {
    console.error('[download POST]', e);
    return new Response(`Error: ${e.message}`, { status: 500 });
  }
};
