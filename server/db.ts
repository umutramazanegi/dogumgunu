import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { decryptSecret, encryptSecret } from './security';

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
  google_id TEXT,
  role TEXT NOT NULL DEFAULT 'owner',
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  temp_full_access_until TEXT,
  temp_full_access_granted_by TEXT,
  temp_full_access_reason TEXT,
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
  consent_marketing INTEGER NOT NULL DEFAULT 0,
  consent_at TEXT,
  consent_source TEXT,
  unsubscribe_token TEXT,
  unsubscribed_at TEXT,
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
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coupons_tenant ON coupons(tenant_id);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  coupon_id TEXT NOT NULL,
  contact_id TEXT,
  amount REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_redemptions_tenant ON coupon_redemptions(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  token TEXT NOT NULL UNIQUE,
  sent_at TEXT,
  clicked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_tenant ON reviews(tenant_id);

CREATE TABLE IF NOT EXISTS nps_responses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  score INTEGER,
  comment TEXT,
  sent_at TEXT,
  answered_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_nps_tenant ON nps_responses(tenant_id);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  title TEXT,
  starts_at TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  reminder_sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_appointments_tenant ON appointments(tenant_id, starts_at);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL,
  segment TEXT,
  message TEXT,
  target_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_tenant ON campaigns(tenant_id);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  referrer_contact_id TEXT NOT NULL,
  referred_contact_id TEXT,
  code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reward TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referrals_tenant ON referrals(tenant_id);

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
  request_type TEXT NOT NULL DEFAULT 'upgrade',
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
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs(tenant_id, created_at);
CREATE TABLE IF NOT EXISTS AdminAuditLogs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_email TEXT,
  target_id TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON AdminAuditLogs(created_at);
`;

export function writeAuditLog(tenantId: string | null, userId: string | null, action: string, detail: string, ip?: string | null): void {
  try {
    getDb()
      .prepare('INSERT INTO audit_logs (id, tenant_id, user_id, action, detail, ip, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(), tenantId || null, userId || null, action, String(detail || '').slice(0, 800), ip || null, nowIso());
  } catch {
    /* log yazımı işlemi engellemez */
  }
}

export function writeAdminAuditLog(entry: {
  actorId?: string | null;
  actorEmail?: string | null;
  targetId?: string | null;
  action: string;
  details?: string | Record<string, unknown> | null;
}): void {
  try {
    const details = typeof entry.details === 'string' ? entry.details : JSON.stringify(entry.details ?? {});
    getDb()
      .prepare('INSERT INTO AdminAuditLogs (id, actor_id, actor_email, target_id, action, details, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(
        crypto.randomUUID(),
        entry.actorId || null,
        entry.actorEmail || null,
        entry.targetId || null,
        entry.action,
        String(details || '').slice(0, 2000),
        nowIso(),
      );
  } catch {
    /* log yazımı işlemi engellemez */
  }
}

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
  let superPassword = (process.env.SUPER_ADMIN_PASSWORD || '').trim();
  let generated = false;
  if (!superPassword) {
    superPassword = crypto.randomBytes(18).toString('base64url');
    generated = true;
  }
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

    if (generated) {
      console.warn(`[DB] SUPER_ADMIN_PASSWORD is not set. Generated one-time super admin password for "${superUsername}": ${superPassword}`);
    } else {
      console.log(`[DB] Super admin created: ${superUsername}`);
    }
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
  ensureColumn('users', 'google_id', 'google_id TEXT');
  ensureColumn('users', 'must_change_password', 'must_change_password INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'session_version', 'session_version INTEGER NOT NULL DEFAULT 0');
  database.exec('CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id)');
  ensureColumn('channel_settings', 'reminder_days', 'reminder_days INTEGER NOT NULL DEFAULT 3');
  ensureColumn('tenants', 'extra_contacts', 'extra_contacts INTEGER NOT NULL DEFAULT 0');
  // Growth modules
  ensureColumn('contacts', 'points', 'points INTEGER NOT NULL DEFAULT 0');
  ensureColumn('contacts', 'last_visit_at', 'last_visit_at TEXT');
  ensureColumn('contacts', 'referral_code', 'referral_code TEXT');
  ensureColumn('tenants', 'avg_basket', 'avg_basket REAL NOT NULL DEFAULT 0');
  ensureColumn('tenants', 'google_review_url', 'google_review_url TEXT');
  ensureColumn('tenants', 'referral_reward', 'referral_reward TEXT');
  ensureColumn('tenants', 'nps_enabled', 'nps_enabled INTEGER NOT NULL DEFAULT 1');
  ensureColumn('campaigns', 'template_id', 'template_id TEXT');
  ensureColumn('upgrade_requests', 'request_type', "request_type TEXT NOT NULL DEFAULT 'upgrade'");
  // VIP Demo / geçici tam erişim (orijinal plan ve bitiş tarihi değiştirilmez)
  ensureColumn('licenses', 'temp_full_access_until', 'temp_full_access_until TEXT');
  ensureColumn('licenses', 'temp_full_access_granted_by', 'temp_full_access_granted_by TEXT');
  ensureColumn('licenses', 'temp_full_access_reason', 'temp_full_access_reason TEXT');
  // KVKK izin kayıtları
  ensureColumn('users', 'consent_marketing', 'consent_marketing INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'consent_at', 'consent_at TEXT');
  ensureColumn('users', 'consent_source', 'consent_source TEXT');
  ensureColumn('users', 'consent_ip', 'consent_ip TEXT');
  ensureColumn('users', 'unsubscribe_token', 'unsubscribe_token TEXT');
  ensureColumn('users', 'unsubscribed_at', 'unsubscribed_at TEXT');
  ensureColumn('public_messages', 'consent_marketing', 'consent_marketing INTEGER NOT NULL DEFAULT 0');
  ensureColumn('public_messages', 'consent_at', 'consent_at TEXT');
  ensureColumn('public_messages', 'consent_source', 'consent_source TEXT');
  ensureColumn('public_messages', 'consent_ip', 'consent_ip TEXT');
  ensureColumn('public_messages', 'unsubscribe_token', 'unsubscribe_token TEXT');
  ensureColumn('public_messages', 'unsubscribed_at', 'unsubscribed_at TEXT');
  // KVKK izin ve çıkış kayıtları (kişi/müşteri kayıtları)
  ensureColumn('contacts', 'consent_marketing', 'consent_marketing INTEGER NOT NULL DEFAULT 0');
  ensureColumn('contacts', 'consent_at', 'consent_at TEXT');
  ensureColumn('contacts', 'consent_source', 'consent_source TEXT');
  ensureColumn('contacts', 'unsubscribe_token', 'unsubscribe_token TEXT');
  ensureColumn('contacts', 'unsubscribed_at', 'unsubscribed_at TEXT');
  // Backfill referral codes for existing contacts.
  const missing = database
    .prepare("SELECT id FROM contacts WHERE referral_code IS NULL OR referral_code = ''")
    .all() as { id: string }[];
  if (missing.length) {
    const upd = database.prepare('UPDATE contacts SET referral_code = ? WHERE id = ?');
    for (const row of missing) upd.run(`PS${row.id.slice(0, 6).toUpperCase()}`, row.id);
  }
  // Backfill unsubscribe tokens so every contact has a working opt-out link.
  const noToken = database
    .prepare("SELECT id FROM contacts WHERE unsubscribe_token IS NULL OR unsubscribe_token = ''")
    .all() as { id: string }[];
  if (noToken.length) {
    const upd = database.prepare('UPDATE contacts SET unsubscribe_token = ? WHERE id = ?');
    for (const row of noToken) upd.run(crypto.randomBytes(16).toString('hex'), row.id);
  }
  // Encrypt any legacy plaintext SMTP password already stored in site_settings.
  const smtpPass = database.prepare("SELECT value FROM site_settings WHERE key = 'smtp_pass'").get() as
    | { value: string | null }
    | undefined;
  if (smtpPass?.value && !smtpPass.value.startsWith('enc:v1:')) {
    setSiteSetting('smtp_pass', encryptSecret(decryptSecret(smtpPass.value)));
    console.log('[DB] migrated site_settings.smtp_pass to encrypted storage');
  }
}

export function initDb(): void {
  const database = getDb();
  database.exec(SCHEMA);
  migrate();
  seed();
  console.log(`[DB] SQLite ready at ${DB_FILE}`);
}

export interface LibraryTemplate {
  name: string;
  channel: string;
  body: string;
  sector: string;
}

/** Ready-to-use, revenue-oriented templates. Seeded per tenant on signup. */
export const TEMPLATE_LIBRARY: LibraryTemplate[] = [
  {
    name: 'Doğum günü — kuponlu (kuaför/güzellik)',
    channel: 'whatsapp',
    sector: 'kuafor',
    body:
      'Merhaba {hitap}, doğum günün kutlu olsun! 🎉 {isletme_adi} olarak sana özel %20 indirim kuponun: {kupon_kodu} (son: {son_kullanim}). Bu hafta bekliyoruz!',
  },
  {
    name: 'Doğum günü — sıcak kutlama (klinik)',
    channel: 'whatsapp',
    sector: 'klinik',
    body:
      'Sayın {ad_soyad}, doğum gününüzü en içten dileklerimizle kutlarız. Sağlıklı, huzurlu bir yıl dileriz. — {isletme_adi}',
  },
  {
    name: 'Google yorum isteği',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      'Merhaba {hitap}, bizi tercih ettiğiniz için teşekkürler! Deneyiminizi 10 saniyede Google’da paylaşır mısınız? {yorum_linki}',
  },
  {
    name: 'Geri kazanım — sessiz müşteri',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      '{hitap}, sizi özledik! Uzun süredir görüşemedik. Bir sonraki alışverişinizde geçerli %15 indirim: {kupon_kodu}. — {isletme_adi}',
  },
  {
    name: 'Sadakat puanı hatırlatma',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      'Merhaba {hitap}, {puan} puanınız sizi bekliyor! Puanlarınızı {isletme_adi}’de indirime çevirebilirsiniz. 🎁',
  },
  {
    name: 'Arkadaşını getir',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      '{hitap}, arkadaşını getir kampanyası başladı! Arkadaşın ilk alışverişinde ikiniz de avantaj kazanıyorsunuz. Davet kodun: {referans_kodu}',
  },
  {
    name: 'Randevu hatırlatma (24 saat)',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      'Merhaba {hitap}, yarın {randevu_saat} randevunuz var. Gelmeyecekseniz lütfen haber verin. — {isletme_adi}',
  },
  {
    name: 'Memnuniyet anketi (NPS)',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      '{hitap}, hizmetimizi 0-10 arasında puanlar mısınız? Görüşünüz bizim için çok değerli: {anket_linki}',
  },
  {
    name: 'Evlilik yıl dönümü',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      'Sevgili {hitap}, evlilik yıl dönümünüz kutlu olsun! Mutluluğunuz daim olsun. — {isletme_adi}',
  },
  {
    name: 'VIP müşteriye özel davet',
    channel: 'whatsapp',
    sector: 'genel',
    body:
      'Sayın {ad_soyad}, siz bizim VIP misafirimizsiniz. Bu hafta size özel %25 indirim: {kupon_kodu}. — {isletme_adi}',
  },
];

export function seedTenantTemplates(tenantId: string): void {
  const db = getDatabaseSafe();
  const insert = db.prepare(
    'INSERT INTO message_templates (id, tenant_id, name, channel, body, is_active, created_at) VALUES (?,?,?,?,?,1,?)',
  );
  const count = (db.prepare('SELECT COUNT(*) AS c FROM message_templates WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
  // Respect plan template limits: only seed up to 2 for trial-sized tenants.
  const rows = count === 0 ? TEMPLATE_LIBRARY.slice(0, 2) : [];
  for (const t of rows) {
    insert.run(`tpl-${crypto.randomUUID()}`, tenantId, t.name, t.channel, t.body, nowIso());
  }
}

function getDatabaseSafe(): DB {
  return getDb();
}

export { DB_FILE, DATA_DIR };
