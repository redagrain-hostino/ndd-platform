import { getDb } from './db';

// ─── Types ───────────────────────────────────────────────────────────────────

export type ClientType = 'individual' | 'organization';
export type DomainStatus = 'active' | 'suspended' | 'expired' | 'pending' | 'cancelled';
export type AnrtStatus = 'compliant' | 'at_risk' | 'suspended';
export type DocumentType = 'cin' | 'rc' | 'passport' | 'other';
export type VerificationStatus = 'waiting_srs' | 'uploaded_srs' | 'pending' | 'under_review' | 'approved' | 'rejected';

export interface Client {
  id: number;
  type: ClientType;
  full_name: string;
  organization: string | null;
  cin: string | null;
  rc: string | null;
  ice: string | null;
  email: string;
  phone: string | null;
  fax: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string;
  created_at: string;
  updated_at: string;
}

export interface Domain {
  id: number;
  client_id: number;
  domain_name: string;
  tld: string;
  registered_at: string | null;
  expires_at: string | null;
  updated_at_whois: string | null;
  status: DomainStatus;
  anrt_status: AnrtStatus;
  nameservers: string | null; // JSON array string
  ticket_badge: string | null; // e.g. 'NXDOMAIN_NO_DOCS'
  created_at: string;
  updated_at: string;
}

export interface Document {
  id: number;
  client_id: number;
  domain_id: number | null;
  type: DocumentType;
  label: string | null;
  file_name: string;
  file_path: string;
  mime_type: string | null;
  verification_status: VerificationStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  uploaded_at: string;
  updated_at: string;
}

// ─── Client Queries ───────────────────────────────────────────────────────────

export const clientQueries = {
  getAll: () =>
    getDb().prepare('SELECT * FROM clients ORDER BY created_at DESC').all() as Client[],

  getById: (id: number) =>
    getDb().prepare('SELECT * FROM clients WHERE id = ?').get(id) as Client | undefined,

  getByEmail: (email: string) =>
    getDb().prepare('SELECT * FROM clients WHERE email = ?').get(email) as Client | undefined,

  create: (data: Omit<Client, 'id' | 'created_at' | 'updated_at'>) => {
    const stmt = getDb().prepare(`
      INSERT INTO clients (type, full_name, organization, cin, rc, ice, email, phone, fax, address, city, state, postal_code, country)
      VALUES (@type, @full_name, @organization, @cin, @rc, @ice, @email, @phone, @fax, @address, @city, @state, @postal_code, @country)
    `);
    return stmt.run(data);
  },

  update: (id: number, data: Partial<Omit<Client, 'id' | 'created_at' | 'updated_at'>>) => {
    const fields = Object.keys(data).map(k => `${k} = @${k}`).join(', ');
    return getDb().prepare(`UPDATE clients SET ${fields} WHERE id = @id`).run({ ...data, id });
  },

  delete: (id: number) =>
    getDb().prepare('DELETE FROM clients WHERE id = ?').run(id),
};

// ─── Domain Queries ───────────────────────────────────────────────────────────

export const domainQueries = {
  getAll: () =>
    getDb().prepare('SELECT * FROM domains ORDER BY created_at DESC').all() as Domain[],

  getById: (id: number) =>
    getDb().prepare('SELECT * FROM domains WHERE id = ?').get(id) as Domain | undefined,

  getByClientId: (clientId: number) =>
    getDb().prepare('SELECT * FROM domains WHERE client_id = ? ORDER BY domain_name').all(clientId) as Domain[],

  getExpiringSoon: (days = 30) =>
    getDb().prepare(`
      SELECT * FROM domains
      WHERE expires_at BETWEEN strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
                           AND strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+${days} days')
      ORDER BY expires_at ASC
    `).all() as Domain[],

  getWithTicketBadge: (badge = 'NXDOMAIN_NO_DOCS') =>
    getDb().prepare('SELECT * FROM domains WHERE ticket_badge = ? ORDER BY domain_name ASC').all(badge) as Domain[],

  create: (data: Omit<Domain, 'id' | 'created_at' | 'updated_at'>) => {
    const stmt = getDb().prepare(`
      INSERT INTO domains (client_id, domain_name, tld, registered_at, expires_at, updated_at_whois, status, anrt_status, nameservers, ticket_badge)
      VALUES (@client_id, @domain_name, @tld, @registered_at, @expires_at, @updated_at_whois, @status, @anrt_status, @nameservers, @ticket_badge)
    `);
    return stmt.run(data);
  },

  updateStatus: (id: number, status: DomainStatus) =>
    getDb().prepare('UPDATE domains SET status = ? WHERE id = ?').run(status, id),

  updateTicketBadge: (id: number, badge: string | null) =>
    getDb().prepare('UPDATE domains SET ticket_badge = ? WHERE id = ?').run(badge, id),

  delete: (id: number) =>
    getDb().prepare('DELETE FROM domains WHERE id = ?').run(id),
};

// ─── Document Queries ─────────────────────────────────────────────────────────

export const documentQueries = {
  getAll: () =>
    getDb().prepare('SELECT * FROM documents ORDER BY uploaded_at DESC').all() as Document[],

  getById: (id: number) =>
    getDb().prepare('SELECT * FROM documents WHERE id = ?').get(id) as Document | undefined,

  getByClientId: (clientId: number) =>
    getDb().prepare('SELECT * FROM documents WHERE client_id = ? ORDER BY uploaded_at DESC').all(clientId) as Document[],

  getByStatus: (status: VerificationStatus) =>
    getDb().prepare('SELECT * FROM documents WHERE verification_status = ? ORDER BY uploaded_at DESC').all(status) as Document[],

  getWaitingSrs: () =>
    getDb().prepare("SELECT * FROM documents WHERE verification_status = 'waiting_srs' ORDER BY uploaded_at DESC").all() as Document[],

  create: (data: Omit<Document, 'id' | 'uploaded_at' | 'updated_at'>) => {
    const stmt = getDb().prepare(`
      INSERT INTO documents (client_id, domain_id, type, label, file_name, file_path, mime_type, verification_status, reviewed_by, reviewed_at, rejection_reason)
      VALUES (@client_id, @domain_id, @type, @label, @file_name, @file_path, @mime_type, @verification_status, @reviewed_by, @reviewed_at, @rejection_reason)
    `);
    return stmt.run(data);
  },

  updateVerification: (id: number, status: VerificationStatus, reviewedBy?: string, rejectionReason?: string) =>
    getDb().prepare(`
      UPDATE documents
      SET verification_status = ?, reviewed_by = ?, reviewed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), rejection_reason = ?
      WHERE id = ?
    `).run(status, reviewedBy ?? null, rejectionReason ?? null, id),

  delete: (id: number) =>
    getDb().prepare('DELETE FROM documents WHERE id = ?').run(id),
};
