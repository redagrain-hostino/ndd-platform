import Database from 'better-sqlite3';
import { resolve } from 'path';

const DB_PATH = resolve('data/ndd.sqlite');

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    initSchema(_db);
    runMigrations(_db);
  }
  return _db;
}

// Add new columns to existing databases without breaking anything
function runMigrations(db: Database.Database) {
  const cols = (db.prepare("PRAGMA table_info(documents)").all() as any[]).map(c => c.name);
  if (!cols.includes('srs_sent'))     db.exec("ALTER TABLE documents ADD COLUMN srs_sent INTEGER NOT NULL DEFAULT 0");
  if (!cols.includes('anrt_sent'))    db.exec("ALTER TABLE documents ADD COLUMN anrt_sent INTEGER NOT NULL DEFAULT 0");
  if (!cols.includes('srs_sent_at'))  db.exec("ALTER TABLE documents ADD COLUMN srs_sent_at TEXT");
  if (!cols.includes('anrt_sent_at')) db.exec("ALTER TABLE documents ADD COLUMN anrt_sent_at TEXT");
}

function initSchema(db: Database.Database) {
  db.exec(`
    -- ─────────────────────────────────────────────
    -- CLIENTS  (WHOIS registrant data)
    -- ─────────────────────────────────────────────
    CREATE TABLE IF NOT EXISTS clients (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,

      -- Identity
      type                TEXT NOT NULL CHECK(type IN ('individual', 'organization')),
      full_name           TEXT NOT NULL,          -- Registrant Name
      organization        TEXT,                   -- Registrant Organization (RC holder)
      cin                 TEXT,                   -- Carte d'Identité Nationale (individuals)
      rc                  TEXT,                   -- Registre du Commerce (organizations)
      ice                 TEXT,                   -- Identifiant Commun de l'Entreprise

      -- Contact
      email               TEXT NOT NULL UNIQUE,
      phone               TEXT,
      fax                 TEXT,

      -- Address (WHOIS)
      address             TEXT,
      city                TEXT,
      state               TEXT,
      postal_code         TEXT,
      country             TEXT DEFAULT 'MA',

      -- Meta
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );

    -- ─────────────────────────────────────────────
    -- DOMAINS
    -- ─────────────────────────────────────────────
    CREATE TABLE IF NOT EXISTS domains (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id           INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,

      -- Domain info
      domain_name         TEXT NOT NULL UNIQUE,   -- e.g. example.ma
      tld                 TEXT NOT NULL,           -- e.g. .ma | .co.ma | .net.ma
      
      -- WHOIS dates
      registered_at       TEXT,
      expires_at          TEXT,
      updated_at_whois    TEXT,

      -- Status
      status              TEXT NOT NULL DEFAULT 'active'
                            CHECK(status IN ('active', 'suspended', 'expired', 'pending', 'cancelled')),
      anrt_status         TEXT NOT NULL DEFAULT 'compliant'
                            CHECK(anrt_status IN ('compliant', 'at_risk', 'suspended')),

      -- Nameservers (stored as JSON array)
      nameservers         TEXT,

      -- Badge for domains needing ticket (e.g. NXDOMAIN blocked due to missing documents)
      ticket_badge        TEXT,

      -- Meta
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );

    -- ─────────────────────────────────────────────
    -- DOCUMENTS  (ID cards, RC, etc. stored locally)
    -- ─────────────────────────────────────────────
    CREATE TABLE IF NOT EXISTS documents (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id           INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      domain_id           INTEGER REFERENCES domains(id) ON DELETE SET NULL,

      -- Document info
      type                TEXT NOT NULL,
      label               TEXT,                   -- optional human-readable label
      file_name           TEXT NOT NULL,          -- original filename
      file_path           TEXT NOT NULL UNIQUE,   -- local path relative to /data/uploads/
      mime_type           TEXT,

      -- Verification & Transmission status
      verification_status TEXT NOT NULL DEFAULT 'waiting_srs'
                            CHECK(verification_status IN ('waiting_srs', 'uploaded_srs', 'pending', 'under_review', 'approved', 'rejected')),
      reviewed_by         TEXT,                   -- admin username
      reviewed_at         TEXT,
      rejection_reason    TEXT,

      -- Transmission tracking
      srs_sent            INTEGER NOT NULL DEFAULT 0,  -- 0 = pending, 1 = sent
      anrt_sent           INTEGER NOT NULL DEFAULT 0,  -- 0 = pending, 1 = sent
      srs_sent_at         TEXT,
      anrt_sent_at        TEXT,

      -- Meta
      uploaded_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );

    -- ─────────────────────────────────────────────
    -- TRIGGERS: keep updated_at fresh
    -- ─────────────────────────────────────────────
    CREATE TRIGGER IF NOT EXISTS clients_updated_at
      AFTER UPDATE ON clients
      BEGIN
        UPDATE clients SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = NEW.id;
      END;

    CREATE TRIGGER IF NOT EXISTS domains_updated_at
      AFTER UPDATE ON domains
      BEGIN
        UPDATE domains SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = NEW.id;
      END;

    CREATE TRIGGER IF NOT EXISTS documents_updated_at
      AFTER UPDATE ON documents
      BEGIN
        UPDATE documents SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = NEW.id;
      END;

    -- ─────────────────────────────────────────────
    -- INDEXES
    -- ─────────────────────────────────────────────
    CREATE INDEX IF NOT EXISTS idx_domains_client_id    ON domains(client_id);
    CREATE INDEX IF NOT EXISTS idx_documents_client_id  ON documents(client_id);
    CREATE INDEX IF NOT EXISTS idx_documents_domain_id  ON documents(domain_id);
    CREATE INDEX IF NOT EXISTS idx_documents_status     ON documents(verification_status);
    CREATE INDEX IF NOT EXISTS idx_domains_status       ON domains(status);
    CREATE INDEX IF NOT EXISTS idx_domains_expires_at   ON domains(expires_at);
  `);

  // ── Auto-Migrations for existing databases ─────────────────────────────────
  try {
    const domainCols = db.prepare(`PRAGMA table_info(domains)`).all() as any[];
    if (!domainCols.some(c => c.name === 'ticket_badge')) {
      db.exec(`ALTER TABLE domains ADD COLUMN ticket_badge TEXT`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_domains_ticket_badge ON domains(ticket_badge)`);
  } catch (err) {
    console.error('Error adding ticket_badge column:', err);
  }

  try {
    const docCols = db.prepare(`PRAGMA table_info(documents)`).all() as any[];
    if (!docCols.some(c => c.name === 'srs_sent')) {
      db.exec(`ALTER TABLE documents ADD COLUMN srs_sent INTEGER NOT NULL DEFAULT 0`);
    }
    if (!docCols.some(c => c.name === 'anrt_sent')) {
      db.exec(`ALTER TABLE documents ADD COLUMN anrt_sent INTEGER NOT NULL DEFAULT 0`);
    }
    if (!docCols.some(c => c.name === 'srs_sent_at')) {
      db.exec(`ALTER TABLE documents ADD COLUMN srs_sent_at TEXT`);
    }
    if (!docCols.some(c => c.name === 'anrt_sent_at')) {
      db.exec(`ALTER TABLE documents ADD COLUMN anrt_sent_at TEXT`);
    }
    if (!docCols.some(c => c.name === 'downloaded')) {
      db.exec(`ALTER TABLE documents ADD COLUMN downloaded INTEGER NOT NULL DEFAULT 0`);
    }
    if (!docCols.some(c => c.name === 'downloaded_at')) {
      db.exec(`ALTER TABLE documents ADD COLUMN downloaded_at TEXT`);
    }
  } catch (err) {
    console.error('Error adding document transmission/download columns:', err);
  }

  try {
    const docTableSql = (db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='documents'`).get() as any)?.sql || '';
    if (docTableSql && !docTableSql.includes('waiting_srs')) {
      db.exec(`
        PRAGMA foreign_keys = OFF;
        ALTER TABLE documents RENAME TO _documents_old;
        CREATE TABLE documents (
          id                  INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id           INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
          domain_id           INTEGER REFERENCES domains(id) ON DELETE SET NULL,
          type                TEXT NOT NULL,
          label               TEXT,
          file_name           TEXT NOT NULL,
          file_path           TEXT NOT NULL UNIQUE,
          mime_type           TEXT,
          verification_status TEXT NOT NULL DEFAULT 'waiting_srs'
                                CHECK(verification_status IN ('waiting_srs', 'uploaded_srs', 'pending', 'under_review', 'approved', 'rejected')),
          reviewed_by         TEXT,
          reviewed_at         TEXT,
          rejection_reason    TEXT,
          uploaded_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
          updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        );
        INSERT INTO documents (id, client_id, domain_id, type, label, file_name, file_path, mime_type, verification_status, reviewed_by, reviewed_at, rejection_reason, uploaded_at, updated_at)
        SELECT id, client_id, domain_id, type, label, file_name, file_path, mime_type, 
               CASE WHEN verification_status = 'pending' THEN 'waiting_srs' ELSE verification_status END,
               reviewed_by, reviewed_at, rejection_reason, uploaded_at, updated_at 
        FROM _documents_old;
        DROP TABLE _documents_old;
        PRAGMA foreign_keys = ON;
      `);
    }
  } catch (err) {
    console.error('Error migrating documents table:', err);
  }
}
