import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';

export const prerender = false;

// GET: Retrieve locally saved domain, client & attached documents OR list domains by ticket badge
export const GET: APIRoute = async ({ url }) => {
  try {
    const db = getDb();
    const ticketBadgeQuery = url.searchParams.get('ticket_badge');

    // Bulk query: retrieve all domains that need tickets due to NXDOMAIN / missing documents
    if (ticketBadgeQuery) {
      const domainsWithBadge = db.prepare(`
        SELECT d.*, c.full_name as client_name, c.email as client_email
        FROM domains d
        LEFT JOIN clients c ON d.client_id = c.id
        WHERE d.ticket_badge = ?
        ORDER BY d.updated_at DESC
      `).all(ticketBadgeQuery);

      return json({
        success: true,
        count: domainsWithBadge.length,
        domains: domainsWithBadge
      });
    }

    const domainName = url.searchParams.get('domain');
    if (!domainName) {
      return json({ success: false, error: 'Domain or ticket_badge parameter is required' }, 400);
    }

    const cleanDomain = domainName.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];

    const domain = db.prepare('SELECT * FROM domains WHERE domain_name = ?').get(cleanDomain) as any;
    if (!domain) {
      return json({ success: true, saved: false, message: 'Domain not yet saved in database.' });
    }

    const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(domain.client_id) as any;
    const documents = db.prepare('SELECT * FROM documents WHERE domain_id = ? OR (client_id = ? AND domain_id IS NULL) ORDER BY uploaded_at DESC').all(domain.id, domain.client_id) as any[];

    return json({
      success: true,
      saved: true,
      domain,
      client,
      documents
    });
  } catch (err: any) {
    console.error('[get-domain]', err);
    return json({ success: false, error: err.message ?? 'Internal error' }, 500);
  }
};

// POST: Save or update domain & client in local database with NXDOMAIN ticket badge
export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const { whois, domain, anrtCompliance, statusInfo } = body;

    if (!domain || !whois) {
      return json({ success: false, error: 'Missing domain or whois data' }, 400);
    }

    const cleanDomain = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    const db = getDb();

    // ── Determine TLD ────────────────────────────────────────────────────────
    const tld = cleanDomain.includes('.co.ma') ? '.co.ma'
              : cleanDomain.includes('.net.ma') ? '.net.ma'
              : cleanDomain.includes('.org.ma') ? '.org.ma'
              : cleanDomain.includes('.gov.ma') ? '.gov.ma'
              : cleanDomain.endsWith('.ma') ? '.ma'
              : `.${cleanDomain.split('.').pop()}`;

    // ── Extract Client / WHOIS Contacts ──────────────────────────────────────
    const registrantName = (whois.registrantName || whois.adminName || '').trim();
    const adminName = (whois.adminName || '').trim();
    const adminEmail = (whois.adminEmail || whois.techEmail || '').trim();
    const adminPhone = (whois.adminPhone || whois.techPhone || '').trim();
    const registrar = (whois.registrar || '').trim();
    const registrarAddress = (whois.registrarAddress || '').trim();

    // Generate fallback identity if email is blank in WHOIS
    const clientEmail = adminEmail || `whois-${cleanDomain.replace(/\./g, '-')}@hostino.local`;
    const fullName = registrantName || adminName || `Registrant (${cleanDomain})`;

    // Determine type: if organization name or RC is indicated
    const isOrg = Boolean(registrar && !registrantName) || /sarl|sa|au|ste|societe|ltd|inc|corp/i.test(fullName);
    const clientType = isOrg ? 'organization' : 'individual';

    // ── Upsert client in local SQLite ─────────────────────────────────────────
    let clientId: number;
    const existingClient = db
      .prepare('SELECT id FROM clients WHERE email = ?')
      .get(clientEmail) as { id: number } | undefined;

    if (existingClient) {
      db.prepare(`
        UPDATE clients SET
          full_name = coalesce(nullif(?, ''), full_name),
          organization = coalesce(nullif(?, ''), organization),
          phone = coalesce(nullif(?, ''), phone),
          address = coalesce(nullif(?, ''), address),
          updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
        WHERE id = ?
      `).run(fullName, registrar, adminPhone, registrarAddress, existingClient.id);
      clientId = existingClient.id;
    } else {
      const result = db.prepare(`
        INSERT INTO clients (type, full_name, organization, email, phone, address, country)
        VALUES (?, ?, ?, ?, ?, ?, 'MA')
      `).run(clientType, fullName, registrar || null, clientEmail, adminPhone || null, registrarAddress || null);
      clientId = Number(result.lastInsertRowid);
    }

    // ── Evaluate Domain Status & NXDOMAIN Badge ───────────────────────────────
    const rawStatuses: string[] = whois.status ?? [];
    const hasServerHold = statusInfo?.hasServerHold ?? rawStatuses.some((s: string) => s.toLowerCase().includes('serverhold'));
    const isAnrtBlocked = statusInfo?.isAnrtBlocked ?? anrtCompliance?.isBlocked ?? false;
    const isNxDomain = Boolean(anrtCompliance?.isNxDomain || isAnrtBlocked);

    let domainStatus: 'active' | 'suspended' | 'expired' | 'pending' | 'cancelled' = 'active';
    if (hasServerHold || isAnrtBlocked) {
      domainStatus = 'suspended';
    }

    let anrtStatus: 'compliant' | 'at_risk' | 'suspended' = 'compliant';
    if (isAnrtBlocked) {
      anrtStatus = 'suspended';
    } else if (hasServerHold) {
      anrtStatus = 'at_risk';
    }

    // Badge in database: if domain has NXDomain (unvalidated/unuploaded documents)
    const ticketBadge = isNxDomain ? 'NXDOMAIN_NO_DOCS' : null;

    // ── Upsert domain in local SQLite ─────────────────────────────────────────
    const nsJson = whois.nameServers?.length ? JSON.stringify(whois.nameServers) : null;

    const existingDomain = db
      .prepare('SELECT id, ticket_badge FROM domains WHERE domain_name = ?')
      .get(cleanDomain) as { id: number; ticket_badge?: string } | undefined;

    let domainId: number;
    if (existingDomain) {
      db.prepare(`
        UPDATE domains SET
          client_id        = ?,
          tld              = ?,
          registered_at    = ?,
          expires_at       = ?,
          updated_at_whois = ?,
          status           = ?,
          anrt_status      = ?,
          nameservers      = ?,
          ticket_badge     = ?,
          updated_at       = strftime('%Y-%m-%dT%H:%M:%SZ','now')
        WHERE id = ?
      `).run(
        clientId,
        tld,
        whois.creationDate ?? null,
        whois.expiryDate ?? null,
        whois.updatedDate ?? null,
        domainStatus,
        anrtStatus,
        nsJson,
        ticketBadge,
        existingDomain.id
      );
      domainId = existingDomain.id;
    } else {
      const result = db.prepare(`
        INSERT INTO domains
          (client_id, domain_name, tld, registered_at, expires_at, updated_at_whois, status, anrt_status, nameservers, ticket_badge)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        clientId,
        cleanDomain,
        tld,
        whois.creationDate ?? null,
        whois.expiryDate ?? null,
        whois.updatedDate ?? null,
        domainStatus,
        anrtStatus,
        nsJson,
        ticketBadge
      );
      domainId = Number(result.lastInsertRowid);
    }

    const savedDomain = db.prepare('SELECT * FROM domains WHERE id = ?').get(domainId);
    const savedClient = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId);
    const documents = db.prepare('SELECT * FROM documents WHERE domain_id = ? OR client_id = ? ORDER BY uploaded_at DESC').all(domainId, clientId);

    return json({
      success: true,
      clientId,
      domainId,
      domain: savedDomain,
      client: savedClient,
      documents,
      ticketBadge,
      hasNxDomain: isNxDomain,
      message: `Domain ${cleanDomain} saved in database.${ticketBadge ? ' Marked with badge [' + ticketBadge + '].' : ''}`
    });
  } catch (err: any) {
    console.error('[save-domain]', err);
    return json({ success: false, error: err.message ?? 'Internal error' }, 500);
  }
};

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
