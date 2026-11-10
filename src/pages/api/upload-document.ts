import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';

export const prerender = false;

const MAX_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

// Convert any image format (JPG, PNG, WEBP, etc.) to a PDF buffer
async function imageToPdf(buffer: Buffer): Promise<Buffer> {
  const pngBuffer = await sharp(buffer).png().toBuffer();
  const pdfDoc = await PDFDocument.create();
  const pngImage = await pdfDoc.embedPng(pngBuffer);
  const page = pdfDoc.addPage([pngImage.width, pngImage.height]);
  page.drawImage(pngImage, { x: 0, y: 0, width: pngImage.width, height: pngImage.height });
  return Buffer.from(await pdfDoc.save());
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const formData = await request.formData();

    const clientIdRaw   = formData.get('client_id');
    const domainIdRaw   = formData.get('domain_id');
    const domainNameRaw = formData.get('domain_name');
    const docType       = (formData.get('doc_type') as string | null) ?? 'cin';
    const label         = (formData.get('label') as string | null) ?? null;
    const file          = formData.get('file') as File | null;

    if (!file) {
      return json({ success: false, error: 'No file provided.' }, 400);
    }

    if (file.size > MAX_SIZE_BYTES) {
      return json({ success: false, error: `File too large (max 15 MB). File size: ${(file.size / 1024 / 1024).toFixed(1)} MB.` }, 400);
    }

    const db = getDb();

    let clientId = clientIdRaw ? Number(clientIdRaw) : null;
    let domainId = domainIdRaw ? Number(domainIdRaw) : null;
    let domainName = '';

    // Resolve domainName and client/domain IDs
    if (domainId) {
      const dRow = db.prepare('SELECT domain_name, client_id FROM domains WHERE id = ?').get(domainId) as any;
      if (dRow) {
        domainName = dRow.domain_name;
        clientId = clientId || dRow.client_id;
      }
    }

    if (!domainName && domainNameRaw) {
      domainName = String(domainNameRaw).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    }

    if (!domainId && domainName) {
      const foundDomain = db.prepare('SELECT id, client_id FROM domains WHERE domain_name = ?').get(domainName) as any;
      if (foundDomain) {
        domainId = foundDomain.id;
        clientId = clientId || foundDomain.client_id;
      }
    }

    if (!clientId && domainId) {
      const found = db.prepare('SELECT client_id FROM domains WHERE id = ?').get(domainId) as any;
      if (found) clientId = found.client_id;
    }

    if (!clientId) {
      return json({ success: false, error: 'Could not resolve client_id. Please paste/save the domain first.' }, 400);
    }

    // ── Document Name: domain name + (cin or rc..) + .pdf ────────────────────
    const cleanDocType = String(docType || 'cin').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'cin';
    const cleanDomain = domainName
      ? domainName.trim().toLowerCase().replace(/[^a-z0-9.-]/g, '')
      : 'domain';

    const baseName = `${cleanDomain}_${cleanDocType}`;

    // ── Convert to PDF if non-PDF ─────────────────────────────────────────────
    const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
    let fileBuffer = Buffer.from(await file.arrayBuffer());
    let convertedToPdf = false;

    if (!isPdf) {
      fileBuffer = await imageToPdf(fileBuffer);
      convertedToPdf = true;
    }

    // ── Save PDF locally to data/uploads/ as domain_type.pdf ─────────────────
    const uploadsDir = resolve('data/uploads');
    await mkdir(uploadsDir, { recursive: true });

    let finalFileName = `${baseName}.pdf`;
    let safeName = `${baseName}.pdf`;
    let counter = 1;

    // Check if filename already exists on disk or in DB to avoid collision
    const { existsSync } = await import('node:fs');
    while (
      existsSync(join(uploadsDir, safeName)) ||
      db.prepare('SELECT id FROM documents WHERE file_path = ?').get(`uploads/${safeName}`)
    ) {
      counter++;
      safeName = `${baseName}_${counter}.pdf`;
      finalFileName = `${baseName}_${counter}.pdf`;
    }

    const absPath = join(uploadsDir, safeName);
    const relPath = `uploads/${safeName}`;

    await writeFile(absPath, fileBuffer);

    // ── Insert document record with status 'waiting_srs' ──────────────────────
    const result = db.prepare(`
      INSERT INTO documents (client_id, domain_id, type, label, file_name, file_path, mime_type, verification_status)
      VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', 'waiting_srs')
    `).run(clientId, domainId, docType, label || finalFileName, finalFileName, relPath);

    const newDocId = Number(result.lastInsertRowid);
    const savedDoc = db.prepare('SELECT * FROM documents WHERE id = ?').get(newDocId);

    // Fetch updated list of documents for this domain
    const allDocs = domainId
      ? db.prepare('SELECT * FROM documents WHERE domain_id = ? ORDER BY uploaded_at DESC').all(domainId)
      : db.prepare('SELECT * FROM documents WHERE client_id = ? ORDER BY uploaded_at DESC').all(clientId);

    return json({
      success: true,
      documentId: newDocId,
      document: savedDoc,
      documents: allDocs,
      filePath: relPath,
      fileName: finalFileName,
      convertedToPdf,
      status: 'waiting_srs',
      message: `Document saved locally as PDF in data/${relPath} with status "waiting_srs".`
    });
  } catch (err: any) {
    console.error('[upload-document]', err);
    return json({ success: false, error: err.message ?? 'Internal error' }, 500);
  }
};

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
