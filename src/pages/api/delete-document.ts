import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    let documentId: number | null = null;
    let domainId: number | null = null;
    let clientId: number | null = null;

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await request.json();
      documentId = body.documentId ? Number(body.documentId) : null;
      domainId = body.domainId ? Number(body.domainId) : null;
      clientId = body.clientId ? Number(body.clientId) : null;
    } else {
      const formData = await request.formData();
      const docIdRaw = formData.get('documentId');
      if (docIdRaw) documentId = Number(docIdRaw);
      const domIdRaw = formData.get('domainId');
      if (domIdRaw) domainId = Number(domIdRaw);
      const cliIdRaw = formData.get('clientId');
      if (cliIdRaw) clientId = Number(cliIdRaw);
    }

    if (!documentId) {
      return json({ success: false, error: 'Missing documentId' }, 400);
    }

    const db = getDb();
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as any;

    if (!doc) {
      return json({ success: false, error: 'Document not found' }, 404);
    }

    const targetDomainId = domainId || doc.domain_id;
    const targetClientId = clientId || doc.client_id;

    // Delete local file on disk if it exists
    if (doc.file_path) {
      const fullPath = resolve('data', doc.file_path);
      if (existsSync(fullPath)) {
        try {
          await unlink(fullPath);
        } catch (e) {
          console.warn('[delete-document] Could not unlink file:', fullPath, e);
        }
      }
    }

    // Delete record from database
    db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);

    // Return updated documents list
    const remainingDocs = targetDomainId
      ? db.prepare('SELECT * FROM documents WHERE domain_id = ? ORDER BY uploaded_at DESC').all(targetDomainId)
      : targetClientId
      ? db.prepare('SELECT * FROM documents WHERE client_id = ? ORDER BY uploaded_at DESC').all(targetClientId)
      : [];

    return json({
      success: true,
      deletedId: documentId,
      documents: remainingDocs,
      message: 'Document deleted successfully',
    });
  } catch (err: any) {
    console.error('[delete-document]', err);
    return json({ success: false, error: err.message ?? 'Internal error' }, 500);
  }
};

export const DELETE: APIRoute = POST;

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
