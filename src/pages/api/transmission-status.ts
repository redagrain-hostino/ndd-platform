import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const { docId, target, status } = body as {
      docId: number;
      target: 'SRS' | 'ANRT';
      status: string;
    };

    if (!docId || !target || !status) {
      return json({ success: false, error: 'Missing docId, target, or status' }, 400);
    }

    const db = getDb();
    const isSent = (status === 'sent' || status === 'uploaded') ? 1 : 0;
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

    if (target === 'SRS') {
      db.prepare(`
        UPDATE documents SET srs_sent = ?, srs_sent_at = ?, updated_at = ?
        WHERE id = ?
      `).run(isSent, isSent ? now : null, now, docId);
    } else {
      db.prepare(`
        UPDATE documents SET anrt_sent = ?, anrt_sent_at = ?, updated_at = ?
        WHERE id = ?
      `).run(isSent, isSent ? now : null, now, docId);
    }

    return json({ success: true, docId, target, status });
  } catch (err: any) {
    console.error('[transmission-status]', err);
    return json({ success: false, error: err.message ?? 'Internal error' }, 500);
  }
};

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
