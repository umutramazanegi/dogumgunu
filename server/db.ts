import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';

export type DB = Database.Database;

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'dogumgunu.db');

let db: DB | null = null;

export function getDb(): DB {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new Database(DB_FILE);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

export function nowIso(): string {
  return new Date().toISOString();
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_email TEXT,
  extra_contacts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'owner',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_licenses_tenant ON licenses(tenant_id, status);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  birth_date TEXT,
  phone TEXT,
  email TEXT,
  telegram_chat_id TEXT,
  group_name TEXT,
  special_type TEXT DEFAULT 'birthday',
  notes TEXT,
  is_vip INTEGER NOT NULL DEFAULT 0,
  last_notified_year INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_tenant ON contacts(tenant_id);

CREATE TABLE IF NOT EXISTS special_days (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  type TEXT NOT NULL,
  event_date TEXT NOT NULL,
  title TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_special_tenant ON special_days(tenant_id);

CREATE TABLE IF NOT EXISTS message_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  body TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_templates_tenant ON message_templates(tenant_id);

CREATE TABLE IF NOT EXISTS channel_settings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  provider TEXT,
  config TEXT,
  is_enabled INTEGER NOT NULL DEFAULT 0,
  auto_send INTEGER NOT NULL DEFAULT 0,
  send_time TEXT NOT NULL DEFAULT '09:00',
  reminder_days INTEGER NOT NULL DEFAULT 3,
  updated_at TEXT NOT NULL,
  UNIQUE(tenant_id, channel)
);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  discount TEXT,
  expires_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coupons_tenant ON coupons(tenant_id);

CREATE TABLE IF NOT EXISTS send_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  contact_id TEXT,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_tenant ON send_logs(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'verify',
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS upgrade_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  requested_plan TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT,
  created_at TEXT NOT NULL,
  handled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_upgrade_requests ON upgrade_requests(tenant_id, status);

CREATE TABLE IF NOT EXISTS public_messages (
  id TEXT PRIMARY KEY,
  name TEXT,
  email TEXT,
  message TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
`;

const DEFAULT_SITE_SETTINGS: Record<string, string> = {
  brand_name: 'Polimersoft',
  whatsapp_number: '905000000000',
  support_email: 'info@polimersoft.com',
  about_text:
    'Polimersoft, işletmelerin müşteri ilişkilerini güçlendirmesi için özel gün otomasyonu geliştirir.',
  contact_text: 'Bize info@polimersoft.com adresinden veya WhatsApp üzerinden ulaşabilirsiniz.',
  smtp_host: '',
  smtp_port: '587',
  smtp_user: '',
  smtp_pass: '',
  smtp_from: 'info@polimersoft.com',
  smtp_secure: 'false',
  plan_prices: '{}',
  kvkk_text: '',
  cookie_policy_text: '',
  privacy_policy_text: '',
  terms_text: '',
};

export function getSiteSetting(key: string, fallback = ''): string {
  const row = getDb().prepare('SELECT value FROM site_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? fallback;
}

export function setSiteSetting(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .run(key, value);
}

export function getSiteSettings(): Record<string, string> {
  const rows = getDb().prepare('SELECT key, value FROM site_settings').all() as {
    key: string;
    value: string;
  }[];
  const out: Record<string, string> = { ...DEFAULT_SITE_SETTINGS };
  for (const r of rows) out[r.key] = r.value ?? '';
  return out;
}

function seed(): void {
  const database = getDb();

  // Site settings defaults (only fill missing keys).
  const insertSetting = database.prepare(
    'INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING',
  );
  for (const [k, v] of Object.entries(DEFAULT_SITE_SETTINGS)) insertSetting.run(k, v);

  // Platform tenant + super admin.
  const superUsername = process.env.SUPER_ADMIN_USER || 'admin';
  const superPassword = process.env.SUPER_ADMIN_PASSWORD || 'Admin.2587';
  const existing = database
    .prepare('SELECT id FROM users WHERE role = ? LIMIT 1')
    .get('super_admin') as { id: string } | undefined;

  if (!existing) {
    const platformTenantId = 'platform';
    database
      .prepare('INSERT OR IGNORE INTO tenants (id, name, owner_email, created_at) VALUES (?,?,?,?)')
      .run(platformTenantId, 'Polimersoft', DEFAULT_SITE_SETTINGS.support_email, nowIso());

    const userId = 'super-admin';
    const hash = bcrypt.hashSync(superPassword, 10);
    database
      .prepare(
        'INSERT INTO users (id, tenant_id, username, password, email, email_verified, role, is_active, created_at) VALUES (?,?,?,?,?,1,?,1,?)',
      )
      .run(userId, platformTenantId, superUsername, hash, DEFAULT_SITE_SETTINGS.support_email, 'super_admin', nowIso());

    const start = new Date();
    const end = new Date();
    end.setFullYear(end.getFullYear() + 10);
    database
      .prepare(
        'INSERT INTO licenses (id, tenant_id, plan, status, start_date, end_date, created_at) VALUES (?,?,?,?,?,?,?)',
      )
      .run('lic-platform', platformTenantId, 'yearly', 'active', start.toISOString(), end.toISOString(), nowIso());

    console.log(`[DB] Super admin created: ${superUsername} / ${superPassword}`);
  }

  database
    .prepare('INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?,?)')
    .run('2026_12_saas_v1', nowIso());
}

// Columns we may add to existing installs. Safe no-ops on fresh databases.
function migrate(): void {
  const database = getDb();
  const ensureColumn = (table: string, column: string, ddl: string) => {
    const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      console.log(`[DB] migrated: ${table}.${column}`);
    }
  };
  ensureColumn('contacts', 'special_type', "special_type TEXT DEFAULT 'birthday'");
  ensureColumn('contacts', 'is_vip', 'is_vip INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'email_verified', 'email_verified INTEGER NOT NULL DEFAULT 0');
  ensureColumn('channel_settings', 'reminder_days', 'reminder_days INTEGER NOT NULL DEFAULT 3');
  ensureColumn('tenants', 'extra_contacts', 'extra_contacts INTEGER NOT NULL DEFAULT 0');
}

export function initDb(): void {
  const database = getDb();
  database.exec(SCHEMA);
  migrate();
  seed();
  console.log(`[DB] SQLite ready at ${DB_FILE}`);
}

export { DB_FILE, DATA_DIR };
