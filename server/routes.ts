import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { getDb, getSiteSettings, nowIso, setSiteSetting, writeAdminAuditLog, writeAuditLog } from './db';
import {
  cleanString,
  clearSessionCookie,
  checkCaptcha,
  clientIp,
  createCaptcha,
  decryptJson,
  decryptSecret,
  encryptJson,
  encryptSecret,
  maskSecret,
  rateLimit,
  readSession,
  sanitizeCsvCell,
  setSessionCookie,
  turnstileConfigured,
  turnstileSiteKey,
  verifyCaptcha,
  type SessionPayload,
} from './security';
import {
  contactLimit,
  contactLimitBreakdown,
  featureEnabled,
  getActiveLicense,
  getLicenseAccess,
  licenseStatus,
  monthDayOf,
  tempFullAccessUntil,
  tenantPlan,
  templateLimit,
  generateCouponCode,
  fillTemplate,
  istanbulNow,
  ageTurning,
} from './domain';
import {
  GOOGLE_STATE_COOKIE,
  buildGoogleAuthUrl,
  createOAuthState,
  exchangeGoogleCode,
  googleConfig,
  googleRedirectUri,
  isSecureRequest,
  oauthStateMatches,
  readCookie,
  requestOrigin,
  uniqueUsername,
  unusablePasswordHash,
} from './googleAuth';
import { PLANS, planDef, PLAN_ORDER, type PlanId } from '../src/shared/plans';
import { sendEmail, sendTelegram, sendWhatsApp, waMeLink } from './channels';
import { runTenantCampaign } from './scheduler';
import {
  canUse,
  personalise,
  randToken,
  roiSummary,
  segmentContacts,
  sendToContact,
  type ContactLite,
  type Segment,
} from './growth';

type UserRow = {
  id: string;
  tenant_id: string | null;
  username: string;
  password: string;
  email: string | null;
  role: SessionPayload['role'];
  is_active: number;
  must_change_password: number;
  session_version: number;
};

type Authed = Request & { session: SessionPayload; user: UserRow };

type TargetUser = {
  id: string;
  tenant_id: string | null;
  username: string;
  email: string | null;
  role: SessionPayload['role'];
  session_version: number;
  must_change_password: number;
  is_active: number;
};

const LOGIN_URL = 'https://dogumgunu.polimersoft.com';

function pickChar(chars: string): string {
  return chars[crypto.randomInt(chars.length)];
}

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+?';
  const all = upper + lower + digits + symbols;
  const len = Math.min(14, Math.max(12, length));
  const chars = [pickChar(upper), pickChar(lower), pickChar(digits), pickChar(symbols)];
  while (chars.length < len) chars.push(pickChar(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function escapeHtmlText(value: string): string {
  return value.replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

const uuid = () => crypto.randomUUID();

function fail(res: Response, status: number, error: string, code?: string) {
  return res.status(status).json({ error, code });
}

function findSessionUser(session: SessionPayload): UserRow | undefined {
  return getDb()
    .prepare(
      'SELECT id, tenant_id, username, password, email, role, is_active, must_change_password, session_version FROM users WHERE id = ?',
    )
    .get(session.userId) as UserRow | undefined;
}

const MUST_CHANGE_ALLOWED_PATHS = new Set(['/api/auth/change-password', '/api/auth/logout', '/api/auth/me']);

function sessionInvalidReason(session: SessionPayload, user: UserRow | undefined): string | null {
  if (session.imp && session.imp.exp <= Date.now()) return 'Oturum süresi doldu.';
  if (!user || !user.is_active) return 'Oturum geçersiz.';
  if ((user.session_version ?? 0) !== (session.sv ?? 0)) return 'Oturum geçersiz. Lütfen tekrar giriş yapın.';
  return null;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (!session) return fail(res, 401, 'Giriş yapmanız gerekiyor.');
  const user = findSessionUser(session);
  const invalid = sessionInvalidReason(session, user);
  if (invalid || !user) return fail(res, 401, invalid || 'Oturum geçersiz.');
  if (!session.imp && user.must_change_password) {
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    if (!MUST_CHANGE_ALLOWED_PATHS.has(path)) {
      return fail(res, 403, 'MUST_CHANGE_PASSWORD', 'MUST_CHANGE_PASSWORD');
    }
  }
  (req as Authed).session = session;
  (req as Authed).user = user;
  next();
}

function requireSuper(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (!session) return fail(res, 401, 'Giriş yapmanız gerekiyor.');
  if (session.imp || session.role !== 'super_admin') return fail(res, 403, 'Bu alan için yetkiniz yok.');
  const user = findSessionUser(session);
  const invalid = sessionInvalidReason(session, user);
  if (invalid || !user) return fail(res, 401, invalid || 'Oturum geçersiz.');
  if (user.role !== 'super_admin') return fail(res, 403, 'Bu alan için yetkiniz yok.');
  if (user.must_change_password) return fail(res, 403, 'MUST_CHANGE_PASSWORD', 'MUST_CHANGE_PASSWORD');
  (req as Authed).session = session;
  (req as Authed).user = user;
  next();
}

// ---------- Account deletion helpers ----------

const TENANT_SCOPED_TABLES = [
  'contacts',
  'special_days',
  'message_templates',
  'channel_settings',
  'coupons',
  'coupon_redemptions',
  'reviews',
  'nps_responses',
  'appointments',
  'campaigns',
  'referrals',
  'send_logs',
  'upgrade_requests',
  'licenses',
  'audit_logs',
];

function purgeTenantData(tenantId: string): void {
  const db = getDb();
  const tx = db.transaction(() => {
    const userIds = db.prepare('SELECT id FROM users WHERE tenant_id = ?').all(tenantId) as { id: string }[];
    for (const u of userIds) {
      db.prepare('DELETE FROM otp_codes WHERE user_id = ?').run(u.id);
    }
    for (const table of TENANT_SCOPED_TABLES) {
      db.prepare(`DELETE FROM ${table} WHERE tenant_id = ?`).run(tenantId);
    }
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  });
  tx();
}

function planChangeType(current: string | null | undefined, requested: PlanId): 'upgrade' | 'downgrade' | 'same' {
  const cur = PLAN_ORDER.indexOf((current as PlanId) || 'trial');
  const req = PLAN_ORDER.indexOf(requested);
  if (req === cur) return 'same';
  return req > cur ? 'upgrade' : 'downgrade';
}

function grantLicense(tenantId: string, plan: PlanId, mode: 'extend' | 'supersede'): void {
  const db = getDb();
  const now = new Date();
  const days = PLANS[plan].days;
  const active = getActiveLicense(tenantId);
  const tx = db.transaction(() => {
    let start = now;
    if (mode === 'extend' && active) {
      const currentEnd = new Date(active.end_date);
      start = currentEnd > now ? currentEnd : now;
    }
    db.prepare("UPDATE licenses SET status='superseded' WHERE tenant_id = ? AND status='active'").run(tenantId);
    const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    db.prepare('INSERT INTO licenses (id, tenant_id, plan, status, start_date, end_date, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(uuid(), tenantId, plan, 'active', start.toISOString(), end.toISOString(), nowIso());
  });
  tx();
}

// ---------- OTP helpers ----------

function sendOtp(userId: string, email: string | null): { delivered: boolean; devCode?: string; autoVerified?: boolean } {
  const code = String(crypto.randomInt(100000, 1000000));
  const hash = bcrypt.hashSync(code, 10);
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const db = getDb();
  db.prepare('DELETE FROM otp_codes WHERE user_id = ?').run(userId);
  db.prepare(
    'INSERT INTO otp_codes (id, user_id, code_hash, purpose, expires_at, attempts, created_at) VALUES (?,?,?,?,?,0,?)',
  ).run(uuid(), userId, hash, 'verify', expires, nowIso());

  const site = getSiteSettings();
  if (!email || !site.smtp_host) {
    // No SMTP configured: auto-verify and log. Keeps the product usable out of the box.
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
    console.warn(`[OTP] SMTP yok, ${email || userId} otomatik doğrulandı. Kod: ${code}`);
    return { delivered: false, autoVerified: true, devCode: process.env.NODE_ENV !== 'production' ? code : undefined };
  }

  void sendEmail(
    {
      host: site.smtp_host,
      port: site.smtp_port,
      user: site.smtp_user,
      pass: decryptSecret(site.smtp_pass),
      from: site.smtp_from,
      secure: site.smtp_secure === 'true',
    },
    email,
    'Polimersoft doğrulama kodunuz',
    `Doğrulama kodunuz: ${code}\n\nKod 10 dakika geçerlidir.\n\nE-postayı gelen kutunuzda göremiyorsanız spam / gereksiz klasörünü kontrol etmeyi unutmayın. Gönderen adresini (info@polimersoft.com) güvenli listeye ekleyebilirsiniz.`,
    `<p>Doğrulama kodunuz: <b style="font-size:22px">${code}</b></p><p>Kod 10 dakika geçerlidir.</p><p style="font-size:12px;color:#64748b;margin-top:16px">E-postayı gelen kutunuzda göremiyorsanız spam / gereksiz klasörünü kontrol etmeyi unutmayın. Gönderen adresini (info@polimersoft.com) güvenli listeye ekleyebilirsiniz.</p>`,
  ).then((r) => {
    if (!r.success) console.error('[OTP] e-posta gönderilemedi:', r.detail);
  });
  return { delivered: true };
}

// ---------- CSV helpers ----------

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim().length));
}

/** Accepts 2024-05-01, 01.05.2024, 01/05/2024, 2024/05/01. Turkish context is day-first. */
function normalizeDate(input: string): string | null {
  const s = (input || '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (m) {
    let day = Number(m[1]);
    let month = Number(m[2]);
    if (month > 12 && day <= 12) { const t = day; day = month; month = t; }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

// ---------- Route registration ----------

async function sendSiteContactEmail(p: { name: string; email: string; message: string }): Promise<void> {
  const host = process.env.SMTP_HOST || 'email.polimersoft.com';
  const user = process.env.SMTP_USER || 'info@polimersoft.com';
  const pass = process.env.SMTP_PASS || '';
  if (!pass) return;
  const nodemailer = (await import('nodemailer')).default;
  const port = Number(process.env.SMTP_PORT || 587);
  const t = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: port === 587, auth: { user, pass } });
  await t.sendMail({
    from: `Polimersoft <${user}>`,
    to: 'info@polimersoft.com',
    replyTo: p.email,
    subject: 'Iletisim Formu — ' + p.name,
    text: `Ad: ${p.name}\nE-posta: ${p.email}\n\n${p.message}`,
  });
}

function parseExcludeMatcher(rawValue: unknown): ((email: string) => boolean) | null {
  if (rawValue === undefined || rawValue === null) return null;
  let raw = '';
  if (typeof rawValue === 'string') raw = rawValue;
  else if (Array.isArray(rawValue) && rawValue.every((v) => typeof v === 'string')) raw = rawValue.join(',');
  else throw new Error('Invalid exclude_emails');
  const items = raw
    .slice(0, 8000)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 500);
  if (items.length === 0) return null;

  const exact = new Set<string>();
  const domains = new Set<string>();
  for (const item of items) {
    if (item.startsWith('*@')) {
      const d = item.slice(2).replace(/^\.+/, '');
      if (!d) throw new Error('Invalid exclude_emails rule');
      domains.add(d);
    } else if (item.startsWith('@')) {
      const d = item.slice(1).replace(/^\.+/, '');
      if (!d) throw new Error('Invalid exclude_emails rule');
      domains.add(d);
    } else if (item.includes('@')) {
      exact.add(item);
    } else {
      domains.add(item);
    }
  }
  if (exact.size === 0 && domains.size === 0) return null;

  return (email: string): boolean => {
    const e = email.trim().toLowerCase();
    if (!e) return false;
    if (exact.has(e)) return true;
    const at = e.lastIndexOf('@');
    if (at < 0) return false;
    const domain = e.slice(at + 1);
    for (const d of domains) {
      if (domain === d || domain.endsWith('.' + d)) return true;
    }
    return false;
  };
}

export function registerRoutes(app: Express): void {
  const db = getDb();

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: nowIso() }));

  // ---------- HUB maintenance (server-to-server, secret protected) ----------
  app.get('/api/hub/maintenance', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = String(process.env.HUB_STATS_SECRET || '');
    const provided = String(req.header('x-hub-secret') || '');
    if (!expected || !provided) return res.status(401).json({ error: 'Unauthorized' });
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Unauthorized' });
    const s = getSiteSettings();
    res.json({ mode: s.maintenance_mode === '1', message: s.maintenance_message || '' });
  });
  app.post('/api/hub/maintenance', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = String(process.env.HUB_STATS_SECRET || '');
    const provided = String(req.header('x-hub-secret') || '');
    if (!expected || !provided) return res.status(401).json({ error: 'Unauthorized' });
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Unauthorized' });
    const body = req.body || {};
    const mode = body.mode === true || body.mode === '1' || body.mode === 1;
    const current = getSiteSettings();
    const message = String(body.message ?? current.maintenance_message ?? '').slice(0, 500) || current.maintenance_message || '';
    setSiteSetting('maintenance_mode', mode ? '1' : '0');
    if (message) setSiteSetting('maintenance_message', message);
    res.json({ ok: true, mode, message });
  });

  // ---------- HUB (server-to-server, secret protected) ----------

  app.get('/api/hub/stats', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = String(process.env.HUB_STATS_SECRET || '');
    const provided = String(req.header('x-hub-secret') || '');
    if (!expected) return res.status(401).json({ error: 'Unauthorized' });
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    if (!provided || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const empty = {
      project: 'dogumgunu',
      status: 'degraded',
      totalUsers: 0,
      activeLicenses: 0,
      trialUsers: 0,
      newUsers7d: 0,
      pendingRequests: 0,
      unreadMessages: 0,
      recentUsers: [] as { name: string; email: string; status: string; date: string }[],
      recentRequests: [] as { id: string | number; name: string; email: string; type: string; date: string; detail: string }[],
      recentMessages: [] as { id: string | number; name: string; email: string; subject: string; message: string; read: boolean; date: string }[],
      dailyTrend: [] as { date: string; count: number }[],
      excludedUsers: 0,
    };

    try {
      const isExcludedEmail = parseExcludeMatcher(req.query.exclude_emails);

      const tableExists = (name: string): boolean =>
        Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
      const tableColumns = (name: string): string[] =>
        (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => c.name);

      const now = nowIso();
      const customers = db
        .prepare(
          `SELECT id, name, owner_email, created_at FROM tenants
           WHERE id != 'platform'
             AND id NOT IN (SELECT COALESCE(tenant_id, '') FROM users WHERE role = 'super_admin')
           ORDER BY created_at DESC`,
        )
        .all() as { id: string; name: string; owner_email: string | null; created_at: string }[];

      const ownerOf = (tenantId: string): { email: string; username: string } | undefined =>
        db
          .prepare('SELECT email, username FROM users WHERE tenant_id = ? ORDER BY created_at LIMIT 1')
          .get(tenantId) as { email: string | null; username: string } | undefined;

      const ownerCache = new Map<string, { email: string; username: string } | undefined>();
      const getOwner = (tenantId: string): { email: string; username: string } | undefined => {
        if (!ownerCache.has(tenantId)) ownerCache.set(tenantId, ownerOf(tenantId));
        return ownerCache.get(tenantId);
      };

      const excludedTenantIds = new Set<string>();
      if (isExcludedEmail) {
        for (const t of customers) {
          const owner = getOwner(t.id);
          const candidates = [t.owner_email, owner?.email, owner?.username && owner.username.includes('@') ? owner.username : null];
          if (candidates.some((e) => Boolean(e) && isExcludedEmail(String(e)))) excludedTenantIds.add(t.id);
        }
      }
      const excludedUsers = excludedTenantIds.size;
      const visibleCustomers = excludedUsers > 0 ? customers.filter((t) => !excludedTenantIds.has(t.id)) : customers;

      const totalUsers = visibleCustomers.length;

      const activeLicenseTenants = db
        .prepare(
          `SELECT DISTINCT tenant_id FROM licenses
           WHERE tenant_id != 'platform'
             AND (
               (status = 'active' AND start_date <= ? AND end_date >= ?)
               OR (temp_full_access_until IS NOT NULL AND temp_full_access_until != '' AND temp_full_access_until > ?)
             )`,
        )
        .all(now, now, now) as { tenant_id: string }[];
      const activeLicenses = excludedUsers > 0
        ? activeLicenseTenants.filter((l) => !excludedTenantIds.has(l.tenant_id)).length
        : activeLicenseTenants.length;

      let trialUsers = 0;
      for (const t of visibleCustomers) {
        if (getLicenseAccess(t.id).plan === 'trial') trialUsers++;
      }

      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const newUsers7d = visibleCustomers.filter((t) => t.created_at >= sevenDaysAgo).length;

      const pendingRequests = tableExists('upgrade_requests')
        ? (db.prepare("SELECT COUNT(*) AS c FROM upgrade_requests WHERE status = 'pending'").get() as { c: number }).c
        : 0;

      const recentUsers = visibleCustomers.slice(0, 5).map((t) => {
        const owner = getOwner(t.id);
        return {
          name: cleanString(t.name, 160),
          email: cleanString(t.owner_email || owner?.email || owner?.username || '', 200),
          status: licenseStatus(t.id).state,
          date: t.created_at,
        };
      });

      let recentRequests: typeof empty.recentRequests = [];
      if (tableExists('upgrade_requests')) {
        const requestLimit = isExcludedEmail ? 200 : 5;
        const rows = db
          .prepare(
            `SELECT r.id, r.requested_plan, r.request_type, r.note, r.created_at,
                    t.name AS tenant_name, t.owner_email,
                    (SELECT u.email FROM users u WHERE u.tenant_id = t.id ORDER BY u.created_at LIMIT 1) AS owner_user_email
             FROM upgrade_requests r LEFT JOIN tenants t ON t.id = r.tenant_id
             ORDER BY r.created_at DESC LIMIT ?`,
          )
          .all(requestLimit) as {
          id: string;
          requested_plan: string;
          request_type: string;
          note: string | null;
          created_at: string;
          tenant_name: string | null;
          owner_email: string | null;
          owner_user_email: string | null;
        }[];
        recentRequests = rows
          .map((r) => ({
            id: r.id,
            name: cleanString(r.tenant_name || '', 160),
            email: cleanString(r.owner_email || r.owner_user_email || '', 200),
            type: cleanString(r.request_type || 'upgrade', 40),
            date: r.created_at,
            detail: cleanString(r.note ? `${r.requested_plan} · ${r.note}` : r.requested_plan, 500),
          }))
          .filter((r) => !isExcludedEmail || !isExcludedEmail(r.email))
          .slice(0, 5);
      }

      let unreadMessages = 0;
      let recentMessages: typeof empty.recentMessages = [];
      const msgTable = tableExists('contact_messages')
        ? 'contact_messages'
        : tableExists('public_messages')
          ? 'public_messages'
          : null;
      if (msgTable) {
        const cols = tableColumns(msgTable);
        const readCol = cols.find((c) => ['read', 'is_read', 'read_at'].includes(c));
        const subjectCol = cols.includes('subject') ? 'subject' : null;
        const readExpr = !readCol
          ? '0'
          : readCol === 'read_at'
            ? "(CASE WHEN read_at IS NOT NULL AND read_at != '' THEN 1 ELSE 0 END)"
            : `(CASE WHEN ${readCol} IS NOT NULL AND ${readCol} != 0 THEN 1 ELSE 0 END)`;
        unreadMessages = (db.prepare(`SELECT COUNT(*) AS c FROM ${msgTable} WHERE ${readExpr} = 0`).get() as { c: number }).c;
        const messageLimit = isExcludedEmail ? 200 : 5;
        const rows = db
          .prepare(
            `SELECT id, name, email, ${subjectCol ? 'subject' : "'' AS subject"}, message, ${readExpr} AS is_read, created_at
             FROM ${msgTable} ORDER BY created_at DESC LIMIT ?`,
          )
          .all(messageLimit) as {
          id: string;
          name: string | null;
          email: string | null;
          subject: string | null;
          message: string | null;
          is_read: number;
          created_at: string;
        }[];
        recentMessages = rows
          .map((m) => ({
            id: m.id,
            name: cleanString(m.name || '', 160),
            email: cleanString(m.email || '', 200),
            subject: cleanString(m.subject || '', 200),
            message: cleanString(m.message || '', 180),
            read: Boolean(m.is_read),
            date: m.created_at,
          }))
          .filter((m) => !isExcludedEmail || !isExcludedEmail(m.email))
          .slice(0, 5);
      }

      const dailyTrend: { date: string; count: number }[] = [];
      const dayMap = new Map<string, number>();
      for (const t of visibleCustomers) {
        const d = String(t.created_at || '').slice(0, 10);
        if (d) dayMap.set(d, (dayMap.get(d) || 0) + 1);
      }
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        dailyTrend.push({ date: d, count: dayMap.get(d) || 0 });
      }

      res.json({
        project: 'dogumgunu',
        status: 'online',
        totalUsers,
        activeLicenses,
        trialUsers,
        newUsers7d,
        pendingRequests,
        unreadMessages,
        recentUsers,
        recentRequests,
        recentMessages,
        dailyTrend,
        excludedUsers,
      });
    } catch {
      return res.status(200).json(empty);
    }
  });

  app.get('/api/unsubscribe', (req, res) => {
    const token = String(req.query.token || '');
    let ok = false;
    if (/^[a-f0-9]{32}$/.test(token)) {
      const now = nowIso();
      const u = db.prepare('UPDATE users SET consent_marketing = 0, unsubscribed_at = ? WHERE unsubscribe_token = ?').run(now, token);
      const p = db.prepare('UPDATE public_messages SET consent_marketing = 0, unsubscribed_at = ? WHERE unsubscribe_token = ?').run(now, token);
      const c = db.prepare('UPDATE contacts SET consent_marketing = 0, unsubscribed_at = ? WHERE unsubscribe_token = ?').run(now, token);
      ok = u.changes > 0 || p.changes > 0 || c.changes > 0;
      if (ok) writeAuditLog(null, null, 'consent.unsubscribe', 'Pazarlama izni kaldırıldı', clientIp(req));
    }
    const title = ok ? 'İzniniz kaldırıldı' : 'Bağlantı geçersiz';
    const message = ok
      ? 'Pazarlama amaçlı e-posta ve SMS gönderimlerinden çıkarıldınız. Teşekkür ederiz.'
      : 'Bu çıkış bağlantısı geçersiz veya daha önce kullanılmış.';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(ok ? 200 : 404).send(
      `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;background:#f4f7fb;color:#0a1628;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><div style="background:#fff;border-radius:16px;padding:32px;max-width:420px;text-align:center"><h1 style="font-size:20px;margin:0 0 12px">${title}</h1><p style="font-size:14px;line-height:1.6;margin:0">${message}</p></div></body></html>`
    );
  });

  // ---------- PUBLIC ----------

  app.get('/api/public/site', (_req, res) => {
    const s = getSiteSettings();
    let prices: Record<string, string> = {};
    try { prices = JSON.parse(s.plan_prices || '{}'); } catch { prices = {}; }
    res.json({
      brand_name: s.brand_name,
      whatsapp_number: s.whatsapp_number,
      support_email: s.support_email,
      about_text: s.about_text,
      contact_text: s.contact_text,
      plan_prices: prices,
      terms_text: s.terms_text,
      kvkk_text: s.kvkk_text,
      cookie_policy_text: s.cookie_policy_text,
      privacy_policy_text: s.privacy_policy_text,
    });
  });

  app.post('/api/public/contact', async (req, res) => {
    if (!rateLimit(`contact:${clientIp(req)}`, 5, 10 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla istek. Lütfen daha sonra tekrar deneyin.');
    }
    const { name, email, message } = req.body || {};
    if (!(await checkCaptcha(req))) return fail(res, 400, 'Güvenlik doğrulaması hatalı.');
    if (req.body?.kvkk !== true) return fail(res, 400, 'KVKK Aydınlatma Metni\'ni okuduğunuzu bildirmeniz gereklidir.');
    const marketing = req.body?.marketing === true;
    db.prepare('INSERT INTO public_messages (id, name, email, message, ip, created_at, consent_marketing, consent_at, consent_source, consent_ip, unsubscribe_token) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(uuid(), cleanString(name, 120), cleanString(email, 160), cleanString(message, 4000), clientIp(req), nowIso(), marketing ? 1 : 0, nowIso(), 'website_contact_form', clientIp(req), crypto.randomBytes(16).toString('hex'));
    sendSiteContactEmail({ name: cleanString(name, 120), email: cleanString(email, 160), message: cleanString(message, 4000) }).catch(() => {});
    res.json({ success: true });
  });

  app.get('/api/auth/captcha', (_req, res) => {
    const { id, svg } = createCaptcha();
    res.json({ id, svg });
  });

  app.get('/api/captcha-config', (_req, res) =>
    res.json({
      enabled: turnstileConfigured(),
      provider: turnstileConfigured() ? 'turnstile' : 'svg',
      siteKey: turnstileConfigured() ? turnstileSiteKey() : null,
    }),
  );

  // ---------- AUTH ----------

  // ---------- Google OAuth (giriş + kayıt) ----------

  const googleFailure = (res: Response, code: string) =>
    res.redirect(302, `/login?oauth_error=${encodeURIComponent(code)}`);

  app.get('/api/auth/google', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = googleConfig();
    if (!cfg) return googleFailure(res, 'disabled');
    if (!rateLimit(`google-start:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
      return googleFailure(res, 'rate');
    }
    const state = createOAuthState();
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      httpOnly: true,
      secure: isSecureRequest(req),
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
    });
    return res.redirect(
      302,
      buildGoogleAuthUrl({ clientId: cfg.clientId, redirectUri: googleRedirectUri(req), state }),
    );
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const clearState = () => res.clearCookie(GOOGLE_STATE_COOKIE, { path: '/' });
    const reject = (code: string) => {
      clearState();
      return res.redirect(302, `/login?oauth_error=${encodeURIComponent(code)}`);
    };

    if (!rateLimit(`google-cb:${clientIp(req)}`, 30, 10 * 60 * 1000)) return reject('rate');
    const cfg = googleConfig();
    if (!cfg) return reject('disabled');

    const stateCookie = readCookie(req, GOOGLE_STATE_COOKIE);
    const stateQuery = typeof req.query.state === 'string' ? req.query.state : undefined;
    clearState();
    if (req.query.error) return res.redirect(302, '/login?oauth_error=denied');
    if (!oauthStateMatches(stateCookie, stateQuery)) return res.redirect(302, '/login?oauth_error=state');

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code) return res.redirect(302, '/login?oauth_error=token');

    const result = await exchangeGoogleCode({
      code,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: googleRedirectUri(req),
    });
    if (!result.ok || !result.profile) return res.redirect(302, `/login?oauth_error=${result.error || 'token'}`);
    const profile = result.profile;

    type OAuthUserRow = {
      id: string;
      tenant_id: string;
      username: string;
      role: SessionPayload['role'];
      is_active: number;
      session_version?: number;
    };

    let existing = db.prepare('SELECT * FROM users WHERE google_id = ?').get(profile.sub) as OAuthUserRow | undefined;
    if (!existing) {
      existing = db
        .prepare('SELECT * FROM users WHERE lower(email) = ? ORDER BY created_at ASC LIMIT 1')
        .get(profile.email) as OAuthUserRow | undefined;
    }

    if (existing) {
      if (!existing.is_active) return res.redirect(302, '/login?oauth_error=inactive');
      db.prepare(
        "UPDATE users SET google_id = CASE WHEN google_id IS NULL OR google_id = '' THEN ? ELSE google_id END, email_verified = 1 WHERE id = ?",
      ).run(profile.sub, existing.id);
      if (existing.role !== 'super_admin' && !getActiveLicense(existing.tenant_id)) {
        return res.redirect(302, '/login?oauth_error=license');
      }
      setSessionCookie(req, res, { userId: existing.id, tenantId: existing.tenant_id, role: existing.role, sv: existing.session_version ?? 0 });
      writeAuditLog(existing.tenant_id, existing.id, 'auth.google.ok', `Google ile giriş: ${existing.username}`, clientIp(req));
      return res.redirect(302, existing.role === 'super_admin' ? '/super-admin' : '/app');
    }

    const localPart = profile.email.split('@')[0] || 'user';
    const displayName = profile.name || localPart;
    const username = uniqueUsername(localPart, (candidate) =>
      Boolean(db.prepare('SELECT 1 FROM users WHERE lower(username) = ?').get(candidate)),
    );
    const tenantId = uuid();
    const userId = uuid();
    const now = nowIso();
    const trialEnd = new Date(Date.now() + PLANS.trial.days * 24 * 60 * 60 * 1000).toISOString();
    const passwordHash = unusablePasswordHash();

    try {
      db.transaction(() => {
        db.prepare('INSERT INTO tenants (id, name, owner_email, created_at) VALUES (?,?,?,?)')
          .run(tenantId, `${displayName} işletmesi`, profile.email, now);
        db.prepare(
          'INSERT INTO users (id, tenant_id, username, password, email, email_verified, role, is_active, created_at, consent_marketing, consent_at, consent_source, consent_ip, unsubscribe_token, google_id) VALUES (?,?,?,?,?,1,?,1,?,?,?,?,?,?,?)',
        ).run(userId, tenantId, username, passwordHash, profile.email, 'owner', now, 0, nowIso(), 'google_oauth', clientIp(req), crypto.randomBytes(16).toString('hex'), profile.sub);
        db.prepare(
          'INSERT INTO licenses (id, tenant_id, plan, status, start_date, end_date, created_at) VALUES (?,?,?,?,?,?,?)',
        ).run(uuid(), tenantId, 'trial', 'active', now, trialEnd, now);
        const channels = ['whatsapp', 'telegram', 'email'] as const;
        for (const ch of channels) {
          const enabled = ch === 'email' ? 1 : 0;
          db.prepare(
            'INSERT INTO channel_settings (id, tenant_id, channel, is_enabled, auto_send, send_time, updated_at) VALUES (?,?,?,?,0,?,?)',
          ).run(uuid(), tenantId, ch, enabled, '09:00', now);
        }
        db.prepare(
          'INSERT INTO message_templates (id, tenant_id, name, channel, body, is_active, created_at) VALUES (?,?,?,?,?,1,?)',
        ).run(uuid(), tenantId, 'Doğum günü (WhatsApp)', 'whatsapp', 'Merhaba {hitap}, doğum gününüz kutlu olsun! 🎉 Sizi {isletme_adi} olarak kutlarız.', now);
        db.prepare(
          'INSERT INTO message_templates (id, tenant_id, name, channel, body, is_active, created_at) VALUES (?,?,?,?,?,1,?)',
        ).run(uuid(), tenantId, 'Doğum günü (E-posta)', 'email', 'Merhaba {ad_soyad},\n\nDoğum gününüzü {isletme_adi} olarak kutlarız.', now);
      })();
    } catch (error) {
      console.error('[Google OAuth] kayıt oluşturulamadı:', error instanceof Error ? error.message : 'bilinmeyen hata');
      return res.redirect(302, '/login?oauth_error=signup');
    }

    setSessionCookie(req, res, { userId, tenantId, role: 'owner', sv: 0 });
    writeAuditLog(tenantId, userId, 'auth.google.signup', `Google ile kayıt: ${username}`, clientIp(req));
    return res.redirect(302, '/app');
  });

  app.post('/api/auth/register', async (req, res) => {
    if (!rateLimit(`register:${clientIp(req)}`, 8, 15 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla kayıt denemesi. Lütfen sonra tekrar deneyin.');
    }
    const { username, password, email } = req.body || {};
    if (!(await checkCaptcha(req))) return fail(res, 400, 'Güvenlik doğrulaması hatalı.');
    const uname = cleanString(username, 60);
    const mail = cleanString(email, 160).toLowerCase();
    if (uname.length < 3) return fail(res, 400, 'Kullanıcı adı en az 3 karakter olmalıdır.');
    if (!password || String(password).length < 8) return fail(res, 400, 'Şifre en az 8 karakter olmalıdır.');
    if (!mail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return fail(res, 400, 'Geçerli bir e-posta girin.');
    if (req.body?.kvkk !== true) return fail(res, 400, 'KVKK Aydınlatma Metni\'ni okuduğunuzu bildirmeniz gereklidir.');
    const marketing = req.body?.marketing === true;

    const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(uname);
    if (exists) return fail(res, 400, 'Bu kullanıcı adı zaten alınmış.');

    const tenantId = uuid();
    const userId = uuid();
    const hash = bcrypt.hashSync(String(password), 10);
    const now = nowIso();
    const trialEnd = new Date(Date.now() + PLANS.trial.days * 24 * 60 * 60 * 1000).toISOString();

    const tx = db.transaction(() => {
      db.prepare('INSERT INTO tenants (id, name, owner_email, created_at) VALUES (?,?,?,?)')
        .run(tenantId, `${uname} işletmesi`, mail, now);
      db.prepare(
        'INSERT INTO users (id, tenant_id, username, password, email, email_verified, role, is_active, created_at, consent_marketing, consent_at, consent_source, consent_ip, unsubscribe_token) VALUES (?,?,?,?,?,0,?,1,?,?,?,?,?,?)',
      ).run(userId, tenantId, uname, hash, mail, 'owner', now, marketing ? 1 : 0, nowIso(), 'website_register', clientIp(req), crypto.randomBytes(16).toString('hex'));
      db.prepare(
        'INSERT INTO licenses (id, tenant_id, plan, status, start_date, end_date, created_at) VALUES (?,?,?,?,?,?,?)',
      ).run(uuid(), tenantId, 'trial', 'active', now, trialEnd, now);
      const channels = ['whatsapp', 'telegram', 'email'] as const;
      for (const ch of channels) {
        // E-posta kanalı platformun kendi SMTP'siyle hazır gelir; kullanıcı ek ayar yapmak zorunda kalmaz.
        const enabled = ch === 'email' ? 1 : 0;
        db.prepare(
          'INSERT INTO channel_settings (id, tenant_id, channel, is_enabled, auto_send, send_time, updated_at) VALUES (?,?,?,?,0,?,?)',
        ).run(uuid(), tenantId, ch, enabled, '09:00', now);
      }
      db.prepare(
        'INSERT INTO message_templates (id, tenant_id, name, channel, body, is_active, created_at) VALUES (?,?,?,?,?,1,?)',
      ).run(uuid(), tenantId, 'Doğum günü (WhatsApp)', 'whatsapp', 'Merhaba {hitap}, doğum gününüz kutlu olsun! 🎉 Sizi {isletme_adi} olarak kutlarız.', now);
      db.prepare(
        'INSERT INTO message_templates (id, tenant_id, name, channel, body, is_active, created_at) VALUES (?,?,?,?,?,1,?)',
      ).run(uuid(), tenantId, 'Doğum günü (E-posta)', 'email', 'Merhaba {ad_soyad},\n\nDoğum gününüzü {isletme_adi} olarak kutlarız.', now);
    });
    tx();

    const otp = sendOtp(userId, mail);
    if (otp.autoVerified) {
      const payload: SessionPayload = { userId, tenantId, role: 'owner', sv: 0 };
      setSessionCookie(req, res, payload);
      return res.json({ verified: true, mustChangePassword: false, impersonation: null });
    }
    res.json({ pending: true, email: mail, ...otp });
  });

  app.post('/api/auth/verify', (req, res) => {
    if (!rateLimit(`verify:${clientIp(req)}`, 15, 10 * 60 * 1000)) return fail(res, 429, 'Çok fazla deneme.');
    const { username, code } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanString(username, 60)) as
      | { id: string; tenant_id: string; username?: string; email?: string | null; role: SessionPayload['role']; email_verified: number; must_change_password?: number; session_version?: number }
      | undefined;
    if (!user) return fail(res, 400, 'Kullanıcı bulunamadı.');

    const otp = db.prepare('SELECT * FROM otp_codes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(user.id) as
      | { id: string; code_hash: string; expires_at: string; attempts: number }
      | undefined;
    if (!otp) return fail(res, 400, 'Doğrulama kodu bulunamadı. Tekrar gönderin.');
    if (otp.attempts >= 5) {
      db.prepare('DELETE FROM otp_codes WHERE id = ?').run(otp.id);
      return fail(res, 400, 'Çok fazla yanlış deneme. Yeni kod isteyin.');
    }
    if (new Date(otp.expires_at).getTime() < Date.now()) return fail(res, 400, 'Kodun süresi doldu.');

    const valid = bcrypt.compareSync(String(code || ''), otp.code_hash);
    if (!valid) {
      db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(otp.id);
      return fail(res, 400, 'Kod hatalı.');
    }
    db.prepare('DELETE FROM otp_codes WHERE id = ?').run(otp.id);
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);

    const payload: SessionPayload = { userId: user.id, tenantId: user.tenant_id, role: user.role, sv: user.session_version ?? 0 };
    setSessionCookie(req, res, payload);
    res.json({ success: true, mustChangePassword: Boolean(user.must_change_password), impersonation: null });
  });

  app.post('/api/auth/resend', (req, res) => {
    if (!rateLimit(`resend:${clientIp(req)}`, 3, 10 * 60 * 1000)) return fail(res, 429, 'Çok fazla istek. 1 dakika bekleyin.');
    const { username } = req.body || {};
    const user = db.prepare('SELECT id, email, tenant_id, role, must_change_password, session_version FROM users WHERE username = ?').get(cleanString(username, 60)) as
      | { id: string; email: string | null; tenant_id: string; role: SessionPayload['role']; must_change_password?: number; session_version?: number }
      | undefined;
    if (!user) return fail(res, 400, 'Kullanıcı bulunamadı.');
    const otp = sendOtp(user.id, user.email);
    if (otp.autoVerified) {
      setSessionCookie(req, res, { userId: user.id, tenantId: user.tenant_id, role: user.role, sv: user.session_version ?? 0 });
      return res.json({ success: true, verified: true, mustChangePassword: Boolean(user.must_change_password), impersonation: null });
    }
    res.json({ success: true, ...otp });  });

  // Polimersoft panelinden tek tıkla süper admin girişi (HMAC imzalı kısa ömürlü token)
  app.get('/api/sso/enter', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const secret = process.env.SSO_SHARED_SECRET || '';
      const token = String(req.query.token || '');
      if (secret.length < 16 || !token) return res.status(404).send('SSO kapalı');
      const [payload, sig] = token.split('.');
      if (!payload || !sig) return res.status(400).send('Geçersiz token');
      const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).send('Geçersiz imza');
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { aud?: string; exp?: number };
      const now = Math.floor(Date.now() / 1000);
      if (data.aud !== 'dogumgunu' || typeof data.exp !== 'number' || data.exp < now) return res.status(403).send('Token süresi dolmuş');
      const user = getDb().prepare("SELECT * FROM users WHERE role = 'super_admin' AND is_active = 1 LIMIT 1").get() as
        | { id: string; tenant_id: string; session_version?: number }
        | undefined;
      if (!user) return res.status(404).send('Süper admin bulunamadı');
      setSessionCookie(req, res, { userId: user.id, tenantId: user.tenant_id, role: 'super_admin', sv: user.session_version ?? 0 });
      writeAuditLog(user.tenant_id ?? null, user.id, 'auth.sso.ok', 'Polimersoft panelinden süper admin girişi', clientIp(req));
      return res.redirect(302, '/super-admin');
    } catch {
      return res.status(400).send('SSO hatası');
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!rateLimit(`login:${clientIp(req)}`, 10, 10 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla giriş denemesi. Lütfen 10 dakika sonra deneyin.');
    }
    const { username, password } = req.body || {};
    if (!(await checkCaptcha(req))) return fail(res, 400, 'Güvenlik doğrulaması hatalı.');

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanString(username, 60)) as
      | { id: string; tenant_id: string; username: string; password: string; email: string | null; role: SessionPayload['role']; is_active: number; email_verified: number; must_change_password?: number; session_version?: number }
      | undefined;
    if (!user || !bcrypt.compareSync(String(password || ''), user.password)) {
      writeAuditLog(user?.tenant_id ?? null, user?.id ?? null, 'auth.login.fail', `Başarısız giriş: ${String(username || '').slice(0, 60)}`, clientIp(req));
      return fail(res, 401, 'Kullanıcı adı veya şifre hatalı.');
    }
    if (!user.is_active) return fail(res, 403, 'Hesabınız dondurulmuştur. Yönetici ile iletişime geçin.', 'ACCOUNT_DISABLED');
    if (user.role !== 'super_admin' && !user.email_verified) {
      return fail(res, 403, 'E-posta doğrulaması gerekli. Lütfen gelen kodunuzu girin.', 'EMAIL_UNVERIFIED');
    }
    if (user.role !== 'super_admin') {
      const active = getActiveLicense(user.tenant_id);
      if (!active) return fail(res, 403, 'Lisans süreniz doldu. Yenilemek için info@polimersoft.com ile iletişime geçin.', 'LICENSE_EXPIRED');
    }

    const payload: SessionPayload = { userId: user.id, tenantId: user.tenant_id, role: user.role, sv: user.session_version ?? 0 };
    setSessionCookie(req, res, payload);
    writeAuditLog(user.tenant_id, user.id, 'auth.login.ok', `Giriş: ${user.username}`, clientIp(req));
    res.json({
      success: true,
      role: user.role,
      mustChangePassword: Boolean(user.must_change_password),
      impersonation: null,
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ success: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req, res) => {
    const { session, user } = req as Authed;
    if (session.imp) return fail(res, 403, 'Impersonation oturumunda şifre değiştirilemez.');
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 8) return fail(res, 400, 'Yeni şifre en az 8 karakter olmalıdır.');
    if (currentPassword && !bcrypt.compareSync(currentPassword, user.password)) {
      return fail(res, 400, 'Mevcut şifre hatalı.');
    }
    if (!user.must_change_password && !currentPassword) {
      return fail(res, 400, 'Mevcut şifrenizi girmeniz gerekiyor.');
    }
    const nextSv = (user.session_version ?? 0) + 1;
    const hash = bcrypt.hashSync(newPassword, 10);
    db.prepare('UPDATE users SET password = ?, must_change_password = 0, session_version = ? WHERE id = ?').run(
      hash,
      nextSv,
      user.id,
    );
    const payload: SessionPayload = {
      userId: user.id,
      tenantId: user.tenant_id || session.tenantId,
      role: user.role,
      sv: nextSv,
    };
    setSessionCookie(req, res, payload);
    writeAuditLog(user.tenant_id, user.id, 'auth.password.change', 'Şifre değiştirildi', clientIp(req));
    res.json({ success: true, mustChangePassword: false });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const user = db
      .prepare('SELECT id, username, email, role, tenant_id, is_active, must_change_password, created_at FROM users WHERE id = ?')
      .get(session.userId) as Record<string, unknown> | undefined;
    if (!user) return fail(res, 401, 'Oturum geçersiz.');
    const tenant = db.prepare('SELECT id, name, google_review_url, avg_basket, referral_reward FROM tenants WHERE id = ?').get(session.tenantId) as
      | { id: string; name: string; google_review_url: string | null; avg_basket: number; referral_reward: string | null }
      | undefined;
    const status = licenseStatus(session.tenantId);
    const access = getLicenseAccess(session.tenantId);
    const impersonation = session.imp
      ? {
          adminId: session.imp.adminId,
          adminEmail: session.imp.adminEmail,
          targetName: tenant?.name || String(user.username || ''),
          targetEmail: String(user.email || ''),
          expiresAt: new Date(session.imp.exp).toISOString(),
        }
      : null;
    res.json({
      user: {
        ...user,
        email_verified: true,
        must_change_password: session.imp ? 0 : user.must_change_password,
      },
      tenant,
      license: status,
      plan: access.plan,
      features: access.features,
      limits: access.limits,
      hasFullAccess: access.hasFullAccess,
      temp_full_access_until: access.temp_full_access_until,
      mustChangePassword: session.imp ? false : Boolean(user.must_change_password),
      impersonation,
    });
  });

  app.post('/api/impersonation/stop', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!session.imp) return fail(res, 400, 'Aktif impersonation oturumu yok.');
    if (session.imp.exp <= Date.now()) return fail(res, 401, 'Impersonation süresi doldu.');
    const admin = db
      .prepare('SELECT id, tenant_id, username, email, role, is_active, session_version FROM users WHERE id = ?')
      .get(session.imp.adminId) as
      | { id: string; tenant_id: string | null; username: string; email: string | null; role: SessionPayload['role']; is_active: number; session_version: number }
      | undefined;
    if (!admin || !admin.is_active || admin.role !== 'super_admin') {
      return fail(res, 401, 'Yönetici hesabı bulunamadı veya pasif.');
    }
    const target = db.prepare('SELECT id, username, email FROM users WHERE id = ?').get(session.userId) as
      | { id: string; username: string; email: string | null }
      | undefined;
    setSessionCookie(req, res, {
      userId: admin.id,
      tenantId: admin.tenant_id || 'platform',
      role: 'super_admin',
      sv: admin.session_version ?? 0,
    });
    writeAdminAuditLog({
      actorId: admin.id,
      actorEmail: admin.email || admin.username,
      targetId: session.userId,
      action: 'impersonation.stop',
      details: {
        tenant_id: session.tenantId,
        target_username: target?.username || null,
        target_email: target?.email || null,
        admin_email: admin.email || admin.username,
      },
    });
    res.json({ ok: true, redirect: '/super-admin' });
  });

  // ---------- ACCOUNT (self-service termination) ----------

  app.delete('/api/account', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (session.role !== 'owner') {
      return fail(res, 403, 'Hesabı yalnızca işletme sahibi sonlandırabilir.');
    }
    if (req.body?.confirm !== true) {
      return fail(res, 400, 'Silme işleminin geri alınamayacağını onaylamanız gerekiyor.');
    }
    if (session.tenantId === 'platform') {
      return fail(res, 400, 'Platform hesabı silinemez.');
    }
    const tenant = db.prepare('SELECT id FROM tenants WHERE id = ?').get(session.tenantId) as { id: string } | undefined;
    if (!tenant) return fail(res, 404, 'Hesap bulunamadı.');

    purgeTenantData(session.tenantId);
    writeAuditLog(null, null, 'account.delete', `Hesap kalıcı olarak silindi (tenant: ${session.tenantId})`, clientIp(req));
    clearSessionCookie(res);
    res.json({ success: true });
  });

  // ---------- CONTACTS ----------

  app.get('/api/contacts', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const q = cleanString(req.query.q, 120);
    const rows = q
      ? db
          .prepare('SELECT * FROM contacts WHERE tenant_id = ? AND (full_name LIKE ? OR phone LIKE ? OR email LIKE ?) ORDER BY full_name ASC')
          .all(session.tenantId, `%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare('SELECT * FROM contacts WHERE tenant_id = ? ORDER BY full_name ASC').all(session.tenantId);
    res.json(rows);
  });

  app.post('/api/contacts', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const limit = contactLimit(session.tenantId);
    const count = (db.prepare('SELECT COUNT(*) AS c FROM contacts WHERE tenant_id = ?').get(session.tenantId) as { c: number }).c;
    if (limit !== null && count >= limit) {
      return fail(
        res,
        403,
        `Bu paketteki kişi limitiniz (${limit}) doldu. Daha yüksek pakete geçebilir ya da aynı pakette cüzi bir ücretle ek kişi kontenjanı için info@polimersoft.com adresine yazabilirsiniz.`,
        'LIMIT_REACHED',
      );
    }
    const b = req.body || {};
    const name = cleanString(b.full_name, 160);
    if (!name) return fail(res, 400, 'Ad soyad zorunludur.');
    const birth = b.birth_date ? normalizeDate(String(b.birth_date)) : null;
    const id = uuid();
    const marketingConsent = b.consent_marketing === true || b.consent_marketing === 1 || b.consent_marketing === 'true';
    db.prepare(
      'INSERT INTO contacts (id, tenant_id, full_name, birth_date, phone, email, telegram_chat_id, group_name, special_type, notes, is_vip, consent_marketing, consent_at, consent_source, unsubscribe_token, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ).run(
      id, session.tenantId, name, birth, cleanString(b.phone, 40), cleanString(b.email, 160),
      cleanString(b.telegram_chat_id, 60), cleanString(b.group_name, 80),
      b.special_type || 'birthday', cleanString(b.notes, 2000), b.is_vip ? 1 : 0,
      marketingConsent ? 1 : 0, marketingConsent ? nowIso() : null, marketingConsent ? 'panel_contact_form' : null,
      crypto.randomBytes(16).toString('hex'), nowIso(),
    );
    res.json({ success: true, id });
  });

  app.put('/api/contacts/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const b = req.body || {};
    const existing = db.prepare('SELECT id, unsubscribe_token, consent_marketing, consent_at, consent_source, unsubscribed_at FROM contacts WHERE id = ? AND tenant_id = ?').get(req.params.id, session.tenantId) as
      | { id: string; unsubscribe_token: string | null; consent_marketing: number; consent_at: string | null; consent_source: string | null; unsubscribed_at: string | null }
      | undefined;
    if (!existing) return fail(res, 404, 'Kişi bulunamadı.');
    const birth = b.birth_date ? normalizeDate(String(b.birth_date)) : null;
    const hasConsentField = b.consent_marketing !== undefined;
    const marketingConsent = b.consent_marketing === true || b.consent_marketing === 1 || b.consent_marketing === 'true';
    const nextConsent = hasConsentField ? (marketingConsent ? 1 : 0) : existing.consent_marketing;
    const nextConsentAt = hasConsentField && marketingConsent ? nowIso() : existing.consent_at;
    const nextConsentSource = hasConsentField && marketingConsent ? 'panel_contact_form' : existing.consent_source;
    const nextUnsubscribedAt = hasConsentField && marketingConsent ? null : existing.unsubscribed_at;
    db.prepare(
      `UPDATE contacts SET full_name=?, birth_date=?, phone=?, email=?, telegram_chat_id=?, group_name=?, special_type=?, notes=?, is_vip=?, consent_marketing=?, consent_at=?, consent_source=?, unsubscribe_token=?, unsubscribed_at=? WHERE id=? AND tenant_id=?`,
    ).run(
      cleanString(b.full_name, 160), birth, cleanString(b.phone, 40), cleanString(b.email, 160),
      cleanString(b.telegram_chat_id, 60), cleanString(b.group_name, 80), b.special_type || 'birthday',
      cleanString(b.notes, 2000), b.is_vip ? 1 : 0,
      nextConsent, nextConsentAt, nextConsentSource,
      existing.unsubscribe_token || crypto.randomBytes(16).toString('hex'), nextUnsubscribedAt,
      req.params.id, session.tenantId,
    );
    res.json({ success: true });
  });

  app.delete('/api/contacts/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare('DELETE FROM contacts WHERE id = ? AND tenant_id = ?').run(req.params.id, session.tenantId);
    db.prepare('DELETE FROM special_days WHERE contact_id = ? AND tenant_id = ?').run(req.params.id, session.tenantId);
    res.json({ success: true });
  });

  app.get('/api/contacts/export', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const rows = db.prepare('SELECT * FROM contacts WHERE tenant_id = ? ORDER BY full_name').all(session.tenantId) as Record<string, unknown>[];
    const header = ['Ad Soyad', 'Doğum Tarihi', 'Telefon', 'E-posta', 'Telegram', 'Grup', 'Tip', 'VIP', 'Notlar'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push(
        [r.full_name, r.birth_date, r.phone, r.email, r.telegram_chat_id, r.group_name, r.special_type, r.is_vip ? 'evet' : 'hayir', r.notes]
          .map((v) => `"${String(sanitizeCsvCell(v ?? '')).replace(/"/g, '""')}"`)
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kisiler.csv"');
    res.send('\ufeff' + lines.join('\n'));
  });

  app.post('/api/contacts/import', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!featureEnabled(session.tenantId, 'bulkImport')) {
      return fail(res, 403, 'Toplu içe aktarma mevcut paketinizde kapalı.', 'FEATURE_LOCKED');
    }
    const csv = typeof req.body?.csv === 'string' ? req.body.csv : '';
    if (!csv) return fail(res, 400, 'CSV içeriği boş.');
    const rows = parseCsv(csv);
    if (rows.length < 2) return fail(res, 400, 'CSV en az bir başlık ve bir satır içermeli.');

    const limit = contactLimit(session.tenantId);
    let count = (db.prepare('SELECT COUNT(*) AS c FROM contacts WHERE tenant_id = ?').get(session.tenantId) as { c: number }).c;
    let imported = 0;
    let skipped = 0;
    const insert = db.prepare(
      'INSERT INTO contacts (id, tenant_id, full_name, birth_date, phone, email, group_name, special_type, consent_marketing, unsubscribe_token, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    );
    const tx = db.transaction(() => {
      for (const row of rows.slice(1)) {
        if (limit !== null && count >= limit) break;
        const name = (row[0] || '').trim();
        if (!name) { skipped++; continue; }
        const birth = normalizeDate(row[1] || '');
        insert.run(uuid(), session.tenantId, name.slice(0, 160), birth, (row[2] || '').slice(0, 40), (row[3] || '').slice(0, 160), (row[4] || '').slice(0, 80), 'birthday', 0, crypto.randomBytes(16).toString('hex'), nowIso());
        count++; imported++;
      }
    });
    tx();
    res.json({ success: true, imported, skipped, limitReached: limit !== null && count >= limit });
  });

  // ---------- SPECIAL DAYS ----------

  app.get('/api/special-days', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(db.prepare('SELECT * FROM special_days WHERE tenant_id = ? ORDER BY event_date').all(session.tenantId));
  });

  app.post('/api/special-days', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const b = req.body || {};
    const type = cleanString(b.type, 40) || 'anniversary';
    if (type !== 'birthday' && !featureEnabled(session.tenantId, 'specialTypes')) {
      return fail(res, 403, 'Ek özel gün türleri paketinizde kapalı.', 'FEATURE_LOCKED');
    }
    const event = normalizeDate(String(b.event_date || ''));
    if (!event) return fail(res, 400, 'Geçerli bir tarih girin.');
    const contact = db.prepare('SELECT id FROM contacts WHERE id = ? AND tenant_id = ?').get(b.contact_id, session.tenantId);
    if (!contact) return fail(res, 404, 'Kişi bulunamadı.');
    db.prepare('INSERT INTO special_days (id, tenant_id, contact_id, type, event_date, title, note, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(uuid(), session.tenantId, b.contact_id, type, event, cleanString(b.title, 120), cleanString(b.note, 1000), nowIso());
    res.json({ success: true });
  });

  app.delete('/api/special-days/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare('DELETE FROM special_days WHERE id = ? AND tenant_id = ?').run(req.params.id, session.tenantId);
    res.json({ success: true });
  });

  // ---------- TEMPLATES ----------

  app.get('/api/templates', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(db.prepare('SELECT * FROM message_templates WHERE tenant_id = ? ORDER BY created_at DESC').all(session.tenantId));
  });

  app.post('/api/templates', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const limit = templateLimit(session.tenantId);
    const count = (db.prepare('SELECT COUNT(*) AS c FROM message_templates WHERE tenant_id = ?').get(session.tenantId) as { c: number }).c;
    if (limit !== null && count >= limit) {
      return fail(res, 403, `Paketinizin şablon limiti (${limit}) doldu.`, 'LIMIT_REACHED');
    }
    const b = req.body || {};
    const name = cleanString(b.name, 120);
    const body = cleanString(b.body, 4000);
    if (!name || !body) return fail(res, 400, 'Şablon adı ve içeriği zorunludur.');
    const channel = ['whatsapp', 'telegram', 'email'].includes(b.channel) ? b.channel : 'whatsapp';
    db.prepare('INSERT INTO message_templates (id, tenant_id, name, channel, body, is_active, created_at) VALUES (?,?,?,?,?,1,?)')
      .run(uuid(), session.tenantId, name, channel, body, nowIso());
    res.json({ success: true });
  });

  app.put('/api/templates/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const b = req.body || {};
    const existing = db.prepare('SELECT id FROM message_templates WHERE id = ? AND tenant_id = ?').get(req.params.id, session.tenantId);
    if (!existing) return fail(res, 404, 'Şablon bulunamadı.');
    db.prepare('UPDATE message_templates SET name=?, channel=?, body=?, is_active=? WHERE id=? AND tenant_id=?')
      .run(cleanString(b.name, 120), b.channel || 'whatsapp', cleanString(b.body, 4000), b.is_active ? 1 : 0, req.params.id, session.tenantId);
    res.json({ success: true });
  });

  app.delete('/api/templates/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare('DELETE FROM message_templates WHERE id = ? AND tenant_id = ?').run(req.params.id, session.tenantId);
    res.json({ success: true });
  });

  // ---------- CHANNELS ----------

  app.get('/api/channels', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const rows = db.prepare('SELECT * FROM channel_settings WHERE tenant_id = ?').all(session.tenantId) as {
      channel: string; provider: string | null; config: string | null; is_enabled: number; auto_send: number; send_time: string; reminder_days: number;
    }[];
    const site = getSiteSettings();
    const platformEmailReady = Boolean(site.smtp_host && site.smtp_user);
    res.json(
      rows.map((r) => {
        const cfg = decryptJson<Record<string, unknown>>(r.config);
        const masked: Record<string, string> = {};
        for (const [k, v] of Object.entries(cfg)) {
          masked[k] = /token|key|pass|secret/i.test(k) ? maskSecret(String(v)) : String(v);
        }
        const hasOwnConfig = Object.keys(cfg).length > 0;
        // "Hazır" = kullanıcı hiçbir şey yapmadan çalışabiliyor.
        const platformReady =
          r.channel === 'email' ? platformEmailReady || hasOwnConfig : r.channel === 'whatsapp' ? true : hasOwnConfig;
        return {
          channel: r.channel,
          provider: r.provider,
          is_enabled: Boolean(r.is_enabled),
          auto_send: Boolean(r.auto_send),
          send_time: r.send_time,
          reminder_days: r.reminder_days,
          config: masked,
          has_config: hasOwnConfig,
          platform_ready: platformReady,
          mode:
            r.channel === 'email'
              ? platformEmailReady || hasOwnConfig ? 'platform' : 'none'
              : r.channel === 'whatsapp'
                ? hasOwnConfig ? 'api' : 'link'
                : hasOwnConfig ? 'api' : 'none',
        };
      }),
    );
  });

  app.put('/api/channels/:channel', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const channel = req.params.channel;
    if (!['whatsapp', 'telegram', 'email'].includes(channel)) return fail(res, 400, 'Geçersiz kanal.');
    const b = req.body || {};
    const existing = db.prepare('SELECT * FROM channel_settings WHERE tenant_id = ? AND channel = ?').get(session.tenantId, channel) as
      | { id: string; config: string | null }
      | undefined;

    // Merge: an empty field keeps the previously stored value (masked UI round-trip).
    const prev = decryptJson<Record<string, unknown>>(existing?.config);
    const incoming = (b.config && typeof b.config === 'object' ? b.config : {}) as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...prev };
    for (const [k, v] of Object.entries(incoming)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string' && v.includes('••••')) continue; // masked placeholder
      merged[k] = v;
    }

    const autoSendRequested = Boolean(b.auto_send);
    if (autoSendRequested) {
      const feature = channel === 'whatsapp' ? 'autoWhatsapp' : channel === 'telegram' ? 'autoTelegram' : 'autoEmail';
      if (!featureEnabled(session.tenantId, feature)) {
        return fail(res, 403, 'Bu kanal için otomatik gönderim paketinizde kapalı.', 'FEATURE_LOCKED');
      }
    }

    const now = nowIso();
    if (existing) {
      db.prepare(
        'UPDATE channel_settings SET provider=?, config=?, is_enabled=?, auto_send=?, send_time=?, reminder_days=?, updated_at=? WHERE id=?',
      ).run(
        cleanString(b.provider, 40) || 'meta', encryptJson(merged), b.is_enabled ? 1 : 0,
        autoSendRequested ? 1 : 0, cleanString(b.send_time, 5) || '09:00', Number(b.reminder_days ?? 3), now, existing.id,
      );
    } else {
      db.prepare(
        'INSERT INTO channel_settings (id, tenant_id, channel, provider, config, is_enabled, auto_send, send_time, reminder_days, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      ).run(uuid(), session.tenantId, channel, cleanString(b.provider, 40) || 'meta', encryptJson(merged), b.is_enabled ? 1 : 0, autoSendRequested ? 1 : 0, cleanString(b.send_time, 5) || '09:00', Number(b.reminder_days ?? 3), now);
    }
    res.json({ success: true });
  });

  app.post('/api/channels/:channel/test', requireAuth, async (req, res) => {
    const { session } = req as Authed;
    const channel = req.params.channel;
    const to = cleanString(req.body?.to, 160);
    const text = cleanString(req.body?.text, 500) || 'Polimersoft test mesajı.';
    const row = db.prepare('SELECT config FROM channel_settings WHERE tenant_id = ? AND channel = ?').get(session.tenantId, channel) as
      | { config: string | null }
      | undefined;
    const cfg = decryptJson<Record<string, unknown>>(row?.config);
    if (channel === 'whatsapp') {
      const result = await sendWhatsApp(cfg as never, to, text);
      return res.json(result);
    }
    if (channel === 'telegram') {
      const result = await sendTelegram(cfg as never, to, text);
      return res.json(result);
    }
    if (channel === 'email') {
      const site = getSiteSettings();
      const result = await sendEmail(
        {
          host: (cfg.host as string) || site.smtp_host,
          port: (cfg.port as string) || site.smtp_port,
          user: (cfg.user as string) || site.smtp_user,
          pass: (cfg.pass as string) || decryptSecret(site.smtp_pass),
          from: (cfg.from as string) || site.smtp_from,
          secure: String(cfg.secure ?? site.smtp_secure) === 'true',
        },
        to,
        'Polimersoft test',
        text,
      );
      return res.json(result);
    }
    fail(res, 400, 'Geçersiz kanal.');
  });

  // ---------- COUPONS ----------

  app.get('/api/coupons', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(db.prepare('SELECT * FROM coupons WHERE tenant_id = ? ORDER BY created_at DESC').all(session.tenantId));
  });

  app.post('/api/coupons', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!featureEnabled(session.tenantId, 'coupon')) {
      return fail(res, 403, 'Kupon üretici paketinizde kapalı.', 'FEATURE_LOCKED');
    }
    const b = req.body || {};
    const code = cleanString(b.code, 40) || generateCouponCode();
    const expires = b.expires_at ? normalizeDate(String(b.expires_at)) : null;
    db.prepare('INSERT INTO coupons (id, tenant_id, code, discount, expires_at, is_active, created_at) VALUES (?,?,?,?,?,1,?)')
      .run(uuid(), session.tenantId, code, cleanString(b.discount, 40), expires, nowIso());
    res.json({ success: true, code });
  });

  app.delete('/api/coupons/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare('DELETE FROM coupons WHERE id = ? AND tenant_id = ?').run(req.params.id, session.tenantId);
    res.json({ success: true });
  });

  // ---------- MANUAL SEND / TODAY ----------

  app.get('/api/today', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const { month, day } = istanbulNow();
    const rows = db.prepare('SELECT * FROM contacts WHERE tenant_id = ?').all(session.tenantId) as {
      id: string; full_name: string; birth_date: string | null; phone: string | null; email: string | null;
    }[];
    const today = rows.filter((c) => {
      const md = monthDayOf(c.birth_date);
      return md && md.month === month && md.day === day;
    });
    const business = getSiteSettings().brand_name;
    res.json(
      today.map((c) => ({
        id: c.id,
        full_name: c.full_name,
        phone: c.phone,
        email: c.email,
        age: ageTurning(c.birth_date, istanbulNow().year),
        wa_link: c.phone ? waMeLink(c.phone, `Merhaba ${c.full_name.split(' ')[0]}, doğum gününüz kutlu olsun! — ${business}`) : null,
      })),
    );
  });

  app.post('/api/send/manual', requireAuth, async (req, res) => {
    const { session } = req as Authed;
    const { contactId, channel = 'whatsapp' } = req.body || {};
    const contact = db.prepare('SELECT * FROM contacts WHERE id = ? AND tenant_id = ?').get(contactId, session.tenantId) as
      | { id: string; full_name: string; phone: string | null; email: string | null; birth_date: string | null; telegram_chat_id: string | null }
      | undefined;
    if (!contact) return fail(res, 404, 'Kişi bulunamadı.');
    const site = getSiteSettings();
    const tenant = db.prepare('SELECT name FROM tenants WHERE id = ?').get(session.tenantId) as { name: string } | undefined;
    const text = fillTemplate('Merhaba {hitap}, bugününüz kutlu olsun! 🎉 — {isletme_adi}', {
      full_name: contact.full_name,
      hitap: contact.full_name.split(' ')[0],
      business_name: tenant?.name || site.brand_name,
    });

    if (channel === 'whatsapp') {
      const row = db.prepare('SELECT config, is_enabled FROM channel_settings WHERE tenant_id = ? AND channel = ?').get(session.tenantId, 'whatsapp') as
        | { config: string | null; is_enabled: number } | undefined;
      const cfg = decryptJson<Record<string, unknown>>(row?.config);
      const canApi = Boolean(row?.is_enabled && (cfg.accessToken || cfg.apiKey || cfg.webhookUrl));
      if (canApi) {
        const result = await sendWhatsApp(cfg as never, contact.phone || '', text);
        return res.json({ ...result, mode: 'api' });
      }
      if (!contact.phone) return fail(res, 400, 'Kişinin telefon numarası yok.');
      return res.json({ success: true, mode: 'link', link: waMeLink(contact.phone, text) });
    }
    if (channel === 'email') {
      const result = await sendEmail(
        { host: site.smtp_host, port: site.smtp_port, user: site.smtp_user, pass: decryptSecret(site.smtp_pass), from: site.smtp_from, secure: site.smtp_secure === 'true' },
        contact.email || '', 'Özel gün kutlaması', text,
      );
      return res.json(result);
    }
    fail(res, 400, 'Bu kanal için manuel gönderim yok.');
  });

  app.post('/api/run-cron', requireAuth, async (req, res) => {
    const { session } = req as Authed;
    const result = await runTenantCampaign(session.tenantId, { ignoreTime: true });
    res.json({ success: true, ...result });
  });

  // ---------- GROWTH MODULES ----------

  // Kupon performansı + kullanım (gerçek kampanya takibi)
  app.get('/api/coupons/performance', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const rows = db
      .prepare(
        `SELECT c.id, c.code, c.discount, c.expires_at, c.max_uses, c.used_count, c.is_active, c.created_at,
                (SELECT COUNT(*) FROM coupon_redemptions r WHERE r.coupon_id = c.id) AS redemptions,
                (SELECT COALESCE(SUM(r.amount),0) FROM coupon_redemptions r WHERE r.coupon_id = c.id) AS revenue
         FROM coupons c WHERE c.tenant_id = ? ORDER BY c.created_at DESC`,
      )
      .all(session.tenantId);
    res.json(rows);
  });

  app.post('/api/coupons/:id/redeem', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const coupon = db
      .prepare('SELECT * FROM coupons WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, session.tenantId) as { id: string; used_count: number; max_uses: number | null } | undefined;
    if (!coupon) return fail(res, 404, 'Kupon bulunamadı.');
    const amount = Number(req.body?.amount || 0);
    const contactId = cleanString(req.body?.contact_id, 60) || null;
    db.transaction(() => {
      db.prepare(
        'INSERT INTO coupon_redemptions (id, tenant_id, coupon_id, contact_id, amount, created_at) VALUES (?,?,?,?,?,?)',
      ).run(uuid(), session.tenantId, coupon.id, contactId, Number.isFinite(amount) ? amount : 0, nowIso());
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(coupon.id);
    })();
    res.json({ success: true, coupon_revenue: roiSummary(session.tenantId).coupon_revenue });
  });

  // Google yorum toplayıcı
  app.get('/api/reviews', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(
      db
        .prepare(
          `SELECT r.*, c.full_name FROM reviews r LEFT JOIN contacts c ON c.id = r.contact_id
           WHERE r.tenant_id = ? ORDER BY r.created_at DESC LIMIT 200`,
        )
        .all(session.tenantId),
    );
  });

  app.post('/api/reviews/send', requireAuth, async (req, res) => {
    const { session } = req as Authed;
    if (!canUse(session.tenantId, 'reviewBoost')) {
      return fail(res, 403, 'Google yorum modülü paketinizde kapalı.', 'FEATURE_LOCKED');
    }
    const tenant = db.prepare('SELECT google_review_url FROM tenants WHERE id = ?').get(session.tenantId) as
      | { google_review_url: string | null }
      | undefined;
    const reviewUrl = (tenant?.google_review_url || '').trim();
    if (!reviewUrl) return fail(res, 400, 'Önce Google yorum bağlantınızı kaydedin.', 'NO_REVIEW_URL');

    const contactIds: string[] = Array.isArray(req.body?.contact_ids) ? req.body.contact_ids : [];
    const segment: string = req.body?.segment || '';
    let targets = db
      .prepare(
        'SELECT id, tenant_id, full_name, birth_date, phone, email, telegram_chat_id, points, last_visit_at, referral_code, consent_marketing, unsubscribe_token, unsubscribed_at FROM contacts WHERE tenant_id = ?',
      )
      .all(session.tenantId) as ContactLite[];
    if (contactIds.length) targets = targets.filter((c) => contactIds.includes(c.id));
    else if (segment) targets = segmentContacts(session.tenantId, segment as Segment);
    if (!targets.length) return fail(res, 400, 'Gönderilecek kişi bulunamadı.');

    let sent = 0;
    const details: string[] = [];
    for (const contact of targets.slice(0, 200)) {
      const token = randToken();
      db.prepare(
        'INSERT INTO reviews (id, tenant_id, contact_id, channel, token, sent_at, created_at) VALUES (?,?,?,?,?,?,?)',
      ).run(uuid(), session.tenantId, contact.id, 'whatsapp', token, nowIso(), nowIso());
      const url = `${req.protocol}://${req.get('host')}/r/${token}`;
      const text = `${contact.full_name.split(' ')[0]}, bizi tercih ettiğiniz için teşekkürler! Deneyiminizi 10 saniyede Google'da paylaşır mısınız? ${url}`;
      const r = await sendToContact(session.tenantId, contact, 'whatsapp', text, { logDetail: 'google-yorum' });
      if (r.success) sent += 1;
      details.push(`${contact.full_name}: ${r.detail}`);
    }
    res.json({ success: true, sent, details: details.slice(0, 20) });
  });

  // NPS anketi
  app.post('/api/nps/send', requireAuth, async (req, res) => {
    const { session } = req as Authed;
    if (!canUse(session.tenantId, 'nps')) return fail(res, 403, 'Anket modülü paketinizde kapalı.', 'FEATURE_LOCKED');
    const segment = (req.body?.segment || 'all') as Segment;
    const targets = segmentContacts(session.tenantId, segment).slice(0, 200);
    let sent = 0;
    for (const contact of targets) {
      const token = randToken();
      db.prepare(
        'INSERT INTO nps_responses (id, tenant_id, contact_id, token, sent_at, created_at) VALUES (?,?,?,?,?,?)',
      ).run(uuid(), session.tenantId, contact.id, token, nowIso(), nowIso());
      const url = `${req.protocol}://${req.get('host')}/n/${token}`;
      const text = `${contact.full_name.split(' ')[0]}, hizmetimizi 0-10 arasında puanlar mısınız? ${url}`;
      const r = await sendToContact(session.tenantId, contact, 'whatsapp', text, { logDetail: 'nps' });
      if (r.success) sent += 1;
    }
    res.json({ success: true, sent });
  });

  app.get('/api/nps', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const rows = db
      .prepare(
        `SELECT n.*, c.full_name FROM nps_responses n LEFT JOIN contacts c ON c.id = n.contact_id
         WHERE n.tenant_id = ? ORDER BY n.created_at DESC LIMIT 200`,
      )
      .all(session.tenantId) as Record<string, unknown>[];
    const answered = rows.filter((r) => r.score !== null && r.score !== undefined);
    const avg = answered.length
      ? answered.reduce((s, r) => s + Number(r.score), 0) / answered.length
      : null;
    res.json({ responses: rows, avg_score: avg ? Math.round(avg * 10) / 10 : null, answered: answered.length });
  });

  // Referans programı
  app.get('/api/referrals', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const rows = db
      .prepare(
        `SELECT r.*, c.full_name AS referrer_name FROM referrals r
         LEFT JOIN contacts c ON c.id = r.referrer_contact_id
         WHERE r.tenant_id = ? ORDER BY r.created_at DESC LIMIT 200`,
      )
      .all(session.tenantId);
    const top = db
      .prepare(
        `SELECT c.id, c.full_name, c.referral_code, COUNT(r.id) AS invited
         FROM contacts c LEFT JOIN referrals r ON r.referrer_contact_id = c.id AND r.status = 'rewarded'
         WHERE c.tenant_id = ? GROUP BY c.id ORDER BY invited DESC LIMIT 10`,
      )
      .all(session.tenantId);
    res.json({ referrals: rows, top });
  });

  app.post('/api/referrals', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!canUse(session.tenantId, 'referral')) return fail(res, 403, 'Referans modülü paketinizde kapalı.', 'FEATURE_LOCKED');
    const referrerId = cleanString(req.body?.referrer_contact_id, 60);
    const referredId = cleanString(req.body?.referred_contact_id, 60);
    const referrer = db.prepare('SELECT id, referral_code FROM contacts WHERE id = ? AND tenant_id = ?').get(referrerId, session.tenantId) as
      | { id: string; referral_code: string | null }
      | undefined;
    if (!referrer) return fail(res, 404, 'Davet eden kişi bulunamadı.');
    db.prepare(
      'INSERT INTO referrals (id, tenant_id, referrer_contact_id, referred_contact_id, code, status, reward, created_at) VALUES (?,?,?,?,?,?,?,?)',
    ).run(uuid(), session.tenantId, referrerId, referredId || null, referrer.referral_code || '', 'pending', '', nowIso());
    res.json({ success: true });
  });

  app.put('/api/referrals/:id/reward', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare("UPDATE referrals SET status = 'rewarded', reward = ? WHERE id = ? AND tenant_id = ?")
      .run(cleanString(req.body?.reward, 120), req.params.id, session.tenantId);
    res.json({ success: true });
  });

  // Sadakat puanı
  app.get('/api/loyalty', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const rows = db
      .prepare('SELECT id, full_name, points, referral_code, last_visit_at FROM contacts WHERE tenant_id = ? ORDER BY points DESC LIMIT 200')
      .all(session.tenantId);
    const total = db.prepare('SELECT COALESCE(SUM(points),0) AS s FROM contacts WHERE tenant_id = ?').get(session.tenantId) as { s: number };
    res.json({ contacts: rows, total_points: total.s });
  });

  app.post('/api/loyalty/points', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!canUse(session.tenantId, 'loyalty')) return fail(res, 403, 'Sadakat puanı modülü paketinizde kapalı.', 'FEATURE_LOCKED');
    const contactId = cleanString(req.body?.contact_id, 60);
    const delta = Math.round(Number(req.body?.delta || 0));
    if (!contactId || !Number.isFinite(delta) || delta === 0) return fail(res, 400, 'Geçerli kişi ve puan girin.');
    const contact = db.prepare('SELECT id FROM contacts WHERE id = ? AND tenant_id = ?').get(contactId, session.tenantId);
    if (!contact) return fail(res, 404, 'Kişi bulunamadı.');
    db.prepare('UPDATE contacts SET points = MAX(0, points + ?), last_visit_at = COALESCE(?, last_visit_at) WHERE id = ?')
      .run(delta, delta > 0 ? nowIso() : null, contactId);
    const row = db.prepare('SELECT points FROM contacts WHERE id = ?').get(contactId) as { points: number };
    res.json({ success: true, points: row.points });
  });

  // Randevular
  app.get('/api/appointments', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(
      db
        .prepare(
          `SELECT a.*, c.full_name FROM appointments a LEFT JOIN contacts c ON c.id = a.contact_id
           WHERE a.tenant_id = ? ORDER BY a.starts_at ASC LIMIT 200`,
        )
        .all(session.tenantId),
    );
  });

  app.post('/api/appointments', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!canUse(session.tenantId, 'appointments')) return fail(res, 403, 'Randevu modülü paketinizde kapalı.', 'FEATURE_LOCKED');
    const contactId = cleanString(req.body?.contact_id, 60);
    const startsAt = cleanString(req.body?.starts_at, 40);
    if (!contactId || !startsAt) return fail(res, 400, 'Kişi ve tarih zorunludur.');
    const contact = db.prepare('SELECT id FROM contacts WHERE id = ? AND tenant_id = ?').get(contactId, session.tenantId);
    if (!contact) return fail(res, 404, 'Kişi bulunamadı.');
    db.prepare(
      'INSERT INTO appointments (id, tenant_id, contact_id, title, starts_at, note, status, reminder_sent, created_at) VALUES (?,?,?,?,?,?,?,0,?)',
    ).run(uuid(), session.tenantId, contactId, cleanString(req.body?.title, 120), startsAt, cleanString(req.body?.note, 500), 'scheduled', nowIso());
    res.json({ success: true });
  });

  app.put('/api/appointments/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const status = ['scheduled', 'completed', 'cancelled'].includes(req.body?.status) ? req.body.status : null;
    if (!status) return fail(res, 400, 'Geçersiz durum.');
    db.prepare('UPDATE appointments SET status = ? WHERE id = ? AND tenant_id = ?').run(status, req.params.id, session.tenantId);
    res.json({ success: true });
  });

  app.delete('/api/appointments/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare('DELETE FROM appointments WHERE id = ? AND tenant_id = ?').run(req.params.id, session.tenantId);
    res.json({ success: true });
  });

  // Kampanyalar (win-back, toplu duyuru, yorum, anket)
  app.get('/api/campaigns', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(db.prepare('SELECT * FROM campaigns WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100').all(session.tenantId));
  });

  app.post('/api/campaigns', requireAuth, async (req, res) => {
    const { session } = req as Authed;
    const kind = String(req.body?.kind || 'custom');
    const featureByKind: Record<string, 'winback' | 'referral' | 'reviewBoost' | 'nps' | null> = {
      winback: 'winback',
      referral: 'referral',
      review: 'reviewBoost',
      nps: 'nps',
      custom: null,
    };
    const needed = featureByKind[kind];
    if (needed && !canUse(session.tenantId, needed)) {
      return fail(res, 403, 'Bu kampanya türü paketinizde kapalı.', 'FEATURE_LOCKED');
    }
    const channel = ['whatsapp', 'telegram', 'email'].includes(req.body?.channel) ? req.body.channel : 'whatsapp';
    const segment = (req.body?.segment || 'all') as Segment;
    const message = cleanString(req.body?.message, 4000);
    if (!message) return fail(res, 400, 'Mesaj metni gerekli.');

    const targets = segmentContacts(session.tenantId, segment).filter(
      (c) => Number(c.consent_marketing) === 1 && !c.unsubscribed_at,
    );
    const limit = contactLimit(session.tenantId);
    const ids = db.prepare('INSERT INTO campaigns (id, tenant_id, name, kind, channel, segment, message, target_count, sent_count, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)')
      .run(uuid(), session.tenantId, cleanString(req.body?.name, 120) || 'Kampanya', kind, channel, segment, message, targets.length, nowIso());
    const campaignId = (db.prepare('SELECT id FROM campaigns ORDER BY rowid DESC LIMIT 1').get() as { id: string }).id;

    let sent = 0;
    const details: { name: string; detail: string; link?: string }[] = [];
    const batch = targets.slice(0, limit === null ? 500 : Math.min(500, limit * 2));
    for (const contact of batch) {
      const text = personalise(session.tenantId, message, contact); // consent + unsubscribe footer appended in sendToContact
      const r = await sendToContact(session.tenantId, contact, channel, text, { logDetail: `kampanya:${campaignId}` });
      if (r.success) sent += 1;
      details.push({ name: contact.full_name, detail: r.detail, link: (r as { link?: string }).link });
    }
    db.prepare('UPDATE campaigns SET sent_count = ? WHERE id = ?').run(sent, campaignId);
    res.json({ success: true, campaign_id: campaignId, targeted: targets.length, sent, details: details.slice(0, 25) });
  });

  // ROI / ciro etkisi
  app.get('/api/roi', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (!canUse(session.tenantId, 'analytics')) {
      return fail(res, 403, 'Detaylı analiz paketinizde kapalı.', 'FEATURE_LOCKED');
    }
    res.json(roiSummary(session.tenantId));
  });

  app.put('/api/tenant/growth-settings', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const b = req.body || {};
    if (b.google_review_url !== undefined) {
      db.prepare('UPDATE tenants SET google_review_url = ? WHERE id = ?').run(cleanString(b.google_review_url, 400), session.tenantId);
    }
    if (b.avg_basket !== undefined) {
      db.prepare('UPDATE tenants SET avg_basket = ? WHERE id = ?').run(Number(b.avg_basket) || 0, session.tenantId);
    }
    if (b.referral_reward !== undefined) {
      db.prepare('UPDATE tenants SET referral_reward = ? WHERE id = ?').run(cleanString(b.referral_reward, 160), session.tenantId);
    }
    if (b.name !== undefined) {
      db.prepare('UPDATE tenants SET name = ? WHERE id = ?').run(cleanString(b.name, 120), session.tenantId);
    }
    res.json({ success: true });
  });

  app.get('/api/tenant/growth-settings', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const t = db.prepare('SELECT name, google_review_url, avg_basket, referral_reward FROM tenants WHERE id = ?').get(session.tenantId);
    res.json(t || {});
  });

  // ---------- STATS / LOGS / LICENSE ----------

  app.get('/api/stats', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const contacts = (db.prepare('SELECT COUNT(*) AS c FROM contacts WHERE tenant_id = ?').get(session.tenantId) as { c: number }).c;
    const sent = (db.prepare("SELECT COUNT(*) AS c FROM send_logs WHERE tenant_id = ? AND status = 'sent'").get(session.tenantId) as { c: number }).c;
    const failed = (db.prepare("SELECT COUNT(*) AS c FROM send_logs WHERE tenant_id = ? AND status = 'failed'").get(session.tenantId) as { c: number }).c;
    const templates = (db.prepare('SELECT COUNT(*) AS c FROM message_templates WHERE tenant_id = ?').get(session.tenantId) as { c: number }).c;
    const { month, day } = istanbulNow();
    const all = db.prepare('SELECT birth_date FROM contacts WHERE tenant_id = ?').all(session.tenantId) as { birth_date: string | null }[];
    const todayCount = all.filter((r) => { const md = monthDayOf(r.birth_date); return md && md.month === month && md.day === day; }).length;
    res.json({ contacts, sent, failed, templates, todayCount });
  });

  app.get('/api/logs', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const limit = Math.min(Number(req.query.limit || 100), 500);
    res.json(db.prepare('SELECT * FROM send_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').all(session.tenantId, limit));
  });

  app.get('/api/license', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const status = licenseStatus(session.tenantId);
    const access = getLicenseAccess(session.tenantId);
    res.json({
      ...status,
      plan: access.plan,
      features: access.features,
      limits: access.limits,
      hasFullAccess: access.hasFullAccess,
      temp_full_access_until: access.temp_full_access_until,
    });
  });

  // ---------- UPGRADE REQUESTS ----------

  app.get('/api/license/requests', requireAuth, (req, res) => {
    const { session } = req as Authed;
    res.json(
      db
        .prepare('SELECT * FROM upgrade_requests WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(session.tenantId),
    );
  });

  app.post('/api/license/request', requireAuth, (req, res) => {
    const { session } = req as Authed;
    if (session.role !== 'owner') {
      return fail(res, 403, 'Paket değişikliği talebini yalnızca işletme sahibi gönderebilir.');
    }
    if (!rateLimit(`upgrade:${session.tenantId}`, 5, 60 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla talep gönderdiniz. Lütfen bir süre sonra tekrar deneyin.');
    }
    const plan = String(req.body?.plan || '') as PlanId;
    if (!PLANS[plan]) return fail(res, 400, 'Geçerli bir paket seçin.');
    if (plan === 'trial') return fail(res, 400, 'Deneme paketine geri dönülemez.');
    const note = cleanString(req.body?.note, 1000);
    const currentPlan = tenantPlan(session.tenantId);
    const direction = planChangeType(currentPlan, plan);
    if (direction === 'same') return fail(res, 400, 'Zaten bu pakettesiniz.');

    const pending = db
      .prepare("SELECT id FROM upgrade_requests WHERE tenant_id = ? AND status = 'pending' LIMIT 1")
      .get(session.tenantId) as { id: string } | undefined;

    if (pending) {
      db.prepare('UPDATE upgrade_requests SET requested_plan = ?, request_type = ?, note = ?, created_at = ? WHERE id = ?')
        .run(plan, direction, note, nowIso(), pending.id);
    } else {
      db.prepare(
        'INSERT INTO upgrade_requests (id, tenant_id, requested_plan, request_type, note, status, created_at) VALUES (?,?,?,?,?,?,?)',
      ).run(uuid(), session.tenantId, plan, direction, note, 'pending', nowIso());
    }
    res.json({ success: true, request_type: direction });
  });

  app.delete('/api/license/request', requireAuth, (req, res) => {
    const { session } = req as Authed;
    db.prepare("DELETE FROM upgrade_requests WHERE tenant_id = ? AND status = 'pending'").run(session.tenantId);
    res.json({ success: true });
  });

  app.get('/api/super/requests', requireSuper, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, t.name AS tenant_name, t.owner_email,
                (SELECT u.username FROM users u WHERE u.tenant_id = t.id ORDER BY u.created_at LIMIT 1) AS owner_username,
                (SELECT l.plan FROM licenses l WHERE l.tenant_id = t.id AND l.status='active' ORDER BY l.end_date DESC LIMIT 1) AS current_plan
         FROM upgrade_requests r JOIN tenants t ON t.id = r.tenant_id
         ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END, r.created_at DESC
         LIMIT 200`,
      )
      .all();
    res.json(rows);
  });

  app.put('/api/super/requests/:id', requireSuper, (req, res) => {
    const adminNote = cleanString(req.body?.admin_note, 1000);
    const existing = db.prepare('SELECT * FROM upgrade_requests WHERE id = ?').get(req.params.id) as
      | { id: string; tenant_id: string; requested_plan: string; request_type: string }
      | undefined;
    if (!existing) return fail(res, 404, 'Talep bulunamadı.');

    if (req.body?.apply === true) {
      const plan = existing.requested_plan as PlanId;
      if (!PLANS[plan]) return fail(res, 400, 'Talepteki paket geçersiz.');
      if (existing.tenant_id === 'platform') return fail(res, 400, 'Platform hesabı değiştirilemez.');
      const mode = req.body?.mode === 'extend' ? 'extend' : 'supersede';
      grantLicense(existing.tenant_id, plan, mode);
      writeAuditLog(
        existing.tenant_id,
        null,
        'license.change',
        `Talep onayı: ${plan} (${existing.request_type || 'upgrade'}, ${mode})`,
        clientIp(req),
      );
      db.prepare("UPDATE upgrade_requests SET status = 'closed', admin_note = ?, handled_at = ? WHERE id = ?")
        .run(adminNote, nowIso(), req.params.id);
      return res.json({ success: true, applied: plan });
    }

    const status = String(req.body?.status || '');
    if (!['pending', 'contacted', 'closed'].includes(status)) return fail(res, 400, 'Geçersiz durum.');
    db.prepare('UPDATE upgrade_requests SET status = ?, admin_note = ?, handled_at = ? WHERE id = ?')
      .run(status, adminNote, status === 'pending' ? null : nowIso(), req.params.id);
    res.json({ success: true });
  });

  // ---------- SUPER ADMIN ----------

  const findTargetById = (id: string) =>
    db
      .prepare(
        "SELECT id, tenant_id, username, email, role, session_version, must_change_password, is_active FROM users WHERE id = ?",
      )
      .get(id) as TargetUser | undefined;

  const findTenantOwner = (tenantId: string) => {
    const owner = db
      .prepare(
        "SELECT id, tenant_id, username, email, role, session_version, must_change_password, is_active FROM users WHERE tenant_id = ? AND role = 'owner' ORDER BY created_at ASC LIMIT 1",
      )
      .get(tenantId) as TargetUser | undefined;
    if (owner) return owner;
    return db
      .prepare(
        'SELECT id, tenant_id, username, email, role, session_version, must_change_password, is_active FROM users WHERE tenant_id = ? ORDER BY created_at ASC LIMIT 1',
      )
      .get(tenantId) as TargetUser | undefined;
  };

  const isProtectedTarget = (target: TargetUser) =>
    target.role === 'super_admin' || target.tenant_id === 'platform';

  const performResetPassword = async (req: Request, res: Response, target: TargetUser | undefined) => {
    if (!target) return fail(res, 404, 'Kullanıcı bulunamadı.');
    if (isProtectedTarget(target)) return fail(res, 403, 'Süper admin hesabı için bu işlem yapılamaz.');
    const admin = (req as Authed).user;

    const manual = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (manual && manual.length < 8) return fail(res, 400, 'Şifre en az 8 karakter olmalıdır.');
    if (manual.length > 200) return fail(res, 400, 'Şifre çok uzun.');
    const password = manual || generateStrongPassword(14);
    const mustChange =
      req.body?.mustChangePassword === false || req.body?.mustChangePassword === 0 || req.body?.mustChangePassword === 'false'
        ? 0
        : 1;
    const wantEmail = req.body?.sendEmail === true;

    const hash = bcrypt.hashSync(password, 10);
    db.prepare(
      'UPDATE users SET password = ?, must_change_password = ?, session_version = session_version + 1 WHERE id = ?',
    ).run(hash, mustChange, target.id);

    let emailSent = false;
    let emailDetail = '';
    if (wantEmail) {
      const site = getSiteSettings();
      if (!target.email) {
        emailDetail = 'Kullanıcının e-posta adresi yok';
      } else if (!site.smtp_host || !site.smtp_user) {
        emailDetail = 'SMTP yapılandırması eksik';
      } else {
        const subject = 'Polimersoft Doğum Günü — Şifre Sıfırlama';
        const changeNote =
          mustChange === 1
            ? 'Güvenliğiniz için ilk girişte şifrenizi değiştirmeniz gerekiyor.'
            : 'Girişten sonra şifrenizi dilediğiniz zaman değiştirebilirsiniz.';
        const text = [
          `Merhaba ${target.username},`,
          '',
          'Polimersoft Doğum Günü hesabınızın şifresi sıfırlandı.',
          '',
          `Giriş adresi: ${LOGIN_URL}`,
          `Kullanıcı adı: ${target.username}`,
          `Geçici şifre: ${password}`,
          '',
          changeNote,
          '',
          'E-postayı gelen kutunuzda göremiyorsanız spam / gereksiz klasörünü kontrol etmeyi unutmayın. Gönderen adresini güvenli listeye ekleyebilirsiniz.',
        ].join('\n');
        const html = `<p>Merhaba <b>${escapeHtmlText(target.username)}</b>,</p>
<p>Polimersoft Doğum Günü hesabınızın şifresi sıfırlandı.</p>
<p>Giriş adresi: <a href="${LOGIN_URL}">${LOGIN_URL}</a><br/>Kullanıcı adı: <b>${escapeHtmlText(target.username)}</b><br/>Geçici şifre: <b style="font-size:18px;font-family:monospace">${escapeHtmlText(password)}</b></p>
<p>${escapeHtmlText(changeNote)}</p>
<p style="font-size:12px;color:#64748b">E-postayı gelen kutunuzda göremiyorsanız spam / gereksiz klasörünü kontrol etmeyi unutmayın. Gönderen adresini güvenli listeye ekleyebilirsiniz.</p>`;
        const result = await sendEmail(
          {
            host: site.smtp_host,
            port: site.smtp_port,
            user: site.smtp_user,
            pass: decryptSecret(site.smtp_pass),
            from: site.smtp_from,
            secure: site.smtp_secure === 'true',
          },
          target.email,
          subject,
          text,
          html,
        );
        emailSent = result.success;
        emailDetail = result.detail;
        if (!result.success) console.error('[Super] şifre sıfırlama e-postası gönderilemedi:', result.detail);
      }
    }

    writeAdminAuditLog({
      actorId: admin.id,
      actorEmail: admin.email || admin.username,
      targetId: target.id,
      action: 'password.reset',
      details: {
        tenant_id: target.tenant_id,
        username: target.username,
        target_email: target.email,
        must_change_password: mustChange,
        generated: !manual,
        email_requested: wantEmail,
        email_sent: emailSent,
        email_detail: emailDetail || null,
      },
    });
    writeAuditLog(
      target.tenant_id,
      admin.id,
      'password.reset',
      `Şifre sıfırlandı: ${target.username} (süper admin: ${admin.username})`,
      clientIp(req),
    );

    res.json({
      ok: true,
      password,
      mustChangePassword: Boolean(mustChange),
      emailSent,
      emailDetail,
      target: { id: target.id, username: target.username, email: target.email, tenantId: target.tenant_id },
    });
  };

  const performImpersonate = (req: Request, res: Response, target: TargetUser | undefined) => {
    if (!target) return fail(res, 404, 'Kullanıcı bulunamadı.');
    if (isProtectedTarget(target)) return fail(res, 403, 'Süper admin hesabı için bu işlem yapılamaz.');
    if (!target.is_active) return fail(res, 403, 'Kullanıcı hesabı pasif.');
    const admin = (req as Authed).user;
    const expiresAtMs = Date.now() + 60 * 60 * 1000;
    const adminEmail = admin.email || admin.username;
    const payload: SessionPayload = {
      userId: target.id,
      tenantId: target.tenant_id || '',
      role: target.role,
      sv: target.session_version ?? 0,
      imp: { adminId: admin.id, adminEmail, exp: expiresAtMs },
    };
    setSessionCookie(req, res, payload, { maxAgeMs: 60 * 60 * 1000 });
    const tenant = db.prepare('SELECT id, name FROM tenants WHERE id = ?').get(target.tenant_id) as
      | { id: string; name: string }
      | undefined;
    const targetName = tenant?.name || target.username;
    writeAdminAuditLog({
      actorId: admin.id,
      actorEmail: adminEmail,
      targetId: target.id,
      action: 'impersonation.start',
      details: {
        tenant_id: target.tenant_id,
        target_username: target.username,
        target_email: target.email,
        target_name: targetName,
        expires_at: new Date(expiresAtMs).toISOString(),
      },
    });
    writeAuditLog(
      target.tenant_id,
      admin.id,
      'impersonation.start',
      `Süper admin kullanıcı olarak giriş yaptı: ${target.username} (yönetici: ${admin.username})`,
      clientIp(req),
    );
    res.json({
      ok: true,
      impersonation: {
        adminId: admin.id,
        adminEmail,
        targetName,
        targetEmail: target.email || '',
        expiresAt: new Date(expiresAtMs).toISOString(),
      },
    });
  };

  app.post('/api/super/users/:id/reset-password', requireSuper, async (req, res) => {
    await performResetPassword(req, res, findTargetById(req.params.id));
  });

  app.post('/api/super/users/:id/impersonate', requireSuper, (req, res) => {
    performImpersonate(req, res, findTargetById(req.params.id));
  });

  app.post('/api/super/tenants/:id/users/:userId/reset-password', requireSuper, async (req, res) => {
    const target = findTargetById(req.params.userId);
    if (target && target.tenant_id !== req.params.id) return fail(res, 404, 'Kullanıcı bulunamadı.');
    await performResetPassword(req, res, target);
  });

  app.post('/api/super/tenants/:id/reset-password', requireSuper, async (req, res) => {
    await performResetPassword(req, res, findTenantOwner(req.params.id));
  });

  app.post('/api/super/tenants/:id/impersonate', requireSuper, (req, res) => {
    performImpersonate(req, res, findTenantOwner(req.params.id));
  });

  app.get('/api/super/tenants', requireSuper, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT t.id, t.name, t.owner_email, t.extra_contacts, t.created_at,
                (SELECT u.username FROM users u WHERE u.tenant_id = t.id ORDER BY u.created_at LIMIT 1) AS owner_username,
                (SELECT COUNT(*) FROM contacts c WHERE c.tenant_id = t.id) AS contact_count,
                (SELECT l.plan FROM licenses l WHERE l.tenant_id = t.id AND l.status='active' ORDER BY l.end_date DESC LIMIT 1) AS plan,
                (SELECT l.end_date FROM licenses l WHERE l.tenant_id = t.id AND l.status='active' ORDER BY l.end_date DESC LIMIT 1) AS end_date,
                (SELECT l.temp_full_access_granted_by FROM licenses l WHERE l.tenant_id = t.id AND l.temp_full_access_until IS NOT NULL ORDER BY l.temp_full_access_until DESC LIMIT 1) AS temp_full_access_granted_by,
                (SELECT l.temp_full_access_reason FROM licenses l WHERE l.tenant_id = t.id AND l.temp_full_access_until IS NOT NULL ORDER BY l.temp_full_access_until DESC LIMIT 1) AS temp_full_access_reason
         FROM tenants t WHERE t.id != 'platform' ORDER BY t.created_at DESC`,
      )
      .all() as Record<string, unknown>[];
    res.json(rows.map((row) => ({ ...row, temp_full_access_until: tempFullAccessUntil(String(row.id)) })));
  });

  // Grant extra contact slots within the same plan (paid top-up).
  app.put('/api/super/tenants/:id/extra-contacts', requireSuper, (req, res) => {
    const tenantId = req.params.id;
    const tenant = db.prepare('SELECT id FROM tenants WHERE id = ?').get(tenantId);
    if (!tenant) return fail(res, 404, 'İşletme bulunamadı.');
    const raw = Number(req.body?.extra ?? req.body?.extra_contacts ?? 0);
    if (!Number.isFinite(raw) || raw < 0 || raw > 100000) {
      return fail(res, 400, 'Geçerli bir ek kişi sayısı girin (0-100000).');
    }
    const extra = Math.floor(raw);
    db.prepare('UPDATE tenants SET extra_contacts = ? WHERE id = ?').run(extra, tenantId);
    res.json({ success: true, extra, limits: contactLimitBreakdown(tenantId) });
  });

  app.get('/api/super/tenants/:id', requireSuper, (req, res) => {
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.params.id);
    if (!tenant) return fail(res, 404, 'İşletme bulunamadı.');
    const users = db.prepare('SELECT id, username, email, role, is_active, created_at FROM users WHERE tenant_id = ?').all(req.params.id);
    const licenses = db.prepare('SELECT * FROM licenses WHERE tenant_id = ? ORDER BY end_date DESC').all(req.params.id);
    res.json({ tenant, users, licenses });
  });

  app.post('/api/super/tenants/:id/license', requireSuper, (req, res) => {
    const tenantId = req.params.id;
    const plan = String(req.body?.plan || '') as PlanId;
    const mode = req.body?.mode === 'extend' ? 'extend' : 'supersede';
    if (!PLANS[plan]) return fail(res, 400, 'Geçersiz paket.');
    const tenant = db.prepare('SELECT id FROM tenants WHERE id = ?').get(tenantId);
    if (!tenant) return fail(res, 404, 'İşletme bulunamadı.');

    grantLicense(tenantId, plan, mode);
    writeAuditLog(tenantId, null, 'license.change', `Lisans: ${plan} (${mode})`, clientIp(req));
    res.json({ success: true });
  });

  // VIP Demo / geçici tam erişim: orijinal plan, bitiş tarihi ve paket limitleri değişmez.
  app.post('/api/super/tenants/:id/temp-access', requireSuper, (req, res) => {
    const { session } = req as Authed;
    const tenantId = req.params.id;
    if (tenantId === 'platform') return fail(res, 400, 'Platform hesabı için geçici erişim verilemez.');
    const tenant = db.prepare('SELECT id, name FROM tenants WHERE id = ?').get(tenantId) as { id: string; name: string } | undefined;
    if (!tenant) return fail(res, 404, 'İşletme bulunamadı.');

    let durationMinutes: number | null = null;
    const hoursRaw = req.body?.hours;
    const minutesRaw = req.body?.minutes;
    if (hoursRaw !== undefined && hoursRaw !== null && hoursRaw !== '') {
      const hours = Number(hoursRaw);
      if (Number.isFinite(hours) && hours > 0) durationMinutes = Math.round(hours * 60);
    } else if (minutesRaw !== undefined && minutesRaw !== null && minutesRaw !== '') {
      const minutes = Number(minutesRaw);
      if (Number.isFinite(minutes) && minutes > 0) durationMinutes = Math.round(minutes);
    }
    if (!durationMinutes || durationMinutes < 1) {
      return fail(res, 400, 'Geçerli bir süre girin (saat veya dakika).');
    }
    if (durationMinutes > 60 * 24 * 90) {
      return fail(res, 400, 'En fazla 90 gün (2160 saat) geçici erişim verilebilir.');
    }
    const note = cleanString(req.body?.note, 500);

    const target = db
      .prepare(
        `SELECT id FROM licenses WHERE tenant_id = ?
         ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, end_date DESC LIMIT 1`,
      )
      .get(tenantId) as { id: string } | undefined;
    if (!target) return fail(res, 404, 'Bu işletmeye ait lisans kaydı bulunamadı.');

    const actor = db.prepare('SELECT id, username, email FROM users WHERE id = ?').get(session.userId) as
      | { id: string; username: string; email: string | null }
      | undefined;
    const actorId = actor?.id || session.userId;
    const actorEmail = actor?.email || actor?.username || session.userId;
    const until = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();

    db.transaction(() => {
      db.prepare(
        'UPDATE licenses SET temp_full_access_until = NULL, temp_full_access_granted_by = NULL, temp_full_access_reason = NULL WHERE tenant_id = ?',
      ).run(tenantId);
      db.prepare(
        'UPDATE licenses SET temp_full_access_until = ?, temp_full_access_granted_by = ?, temp_full_access_reason = ? WHERE id = ?',
      ).run(until, actorEmail, note || null, target.id);
    })();

    writeAdminAuditLog({
      actorId,
      actorEmail,
      targetId: tenantId,
      action: 'temp_full_access.grant',
      details: { tenant_id: tenantId, tenant_name: tenant.name, duration_minutes: durationMinutes, hours: Math.round((durationMinutes / 60) * 100) / 100, until, note },
    });
    writeAuditLog(tenantId, session.userId, 'temp_full_access.grant', `VIP demo açıldı: ${until} (${durationMinutes} dk)${note ? ` — ${note}` : ''}`, clientIp(req));
    res.json({ success: true, temp_full_access_until: until, duration_minutes: durationMinutes });
  });

  app.delete('/api/super/tenants/:id/temp-access', requireSuper, (req, res) => {
    const { session } = req as Authed;
    const tenantId = req.params.id;
    const tenant = db.prepare('SELECT id, name FROM tenants WHERE id = ?').get(tenantId) as { id: string; name: string } | undefined;
    if (!tenant) return fail(res, 404, 'İşletme bulunamadı.');
    const previousUntil = tempFullAccessUntil(tenantId);

    db.prepare(
      'UPDATE licenses SET temp_full_access_until = NULL, temp_full_access_granted_by = NULL, temp_full_access_reason = NULL WHERE tenant_id = ?',
    ).run(tenantId);

    const actor = db.prepare('SELECT id, username, email FROM users WHERE id = ?').get(session.userId) as
      | { id: string; username: string; email: string | null }
      | undefined;
    const actorId = actor?.id || session.userId;
    const actorEmail = actor?.email || actor?.username || session.userId;
    writeAdminAuditLog({
      actorId,
      actorEmail,
      targetId: tenantId,
      action: 'temp_full_access.close',
      details: { tenant_id: tenantId, tenant_name: tenant.name, previous_until: previousUntil },
    });
    writeAuditLog(tenantId, session.userId, 'temp_full_access.close', `VIP demo erken kapatıldı (önceki bitiş: ${previousUntil || 'yok'})`, clientIp(req));
    res.json({ success: true });
  });

  app.put('/api/super/tenants/:id/status', requireSuper, (req, res) => {
    const active = Boolean(req.body?.isActive);
    db.prepare('UPDATE users SET is_active = ? WHERE tenant_id = ?').run(active ? 1 : 0, req.params.id);
    res.json({ success: true });
  });

  app.delete('/api/super/tenants/:id', requireSuper, (req, res) => {
    const tenantId = req.params.id;
    if (tenantId === 'platform') return fail(res, 400, 'Platform işletmesi silinemez.');
    purgeTenantData(tenantId);
    writeAuditLog(null, null, 'tenant.delete', `İşletme silindi (tenant: ${tenantId})`, clientIp(req));
    res.json({ success: true });
  });

  app.get('/api/super/site-settings', requireSuper, (_req, res) => {
    const settings = getSiteSettings();
    res.json({ ...settings, smtp_pass: maskSecret(decryptSecret(settings.smtp_pass)) });
  });

  app.put('/api/super/site-settings', requireSuper, (req, res) => {
    const allowed = [
      'brand_name', 'whatsapp_number', 'support_email', 'about_text', 'contact_text',
      'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure',
      'plan_prices', 'kvkk_text', 'cookie_policy_text', 'privacy_policy_text', 'terms_text',
      'maintenance_mode', 'maintenance_message',
    ];
    const body = req.body || {};
    for (const key of allowed) {
      const value = body[key];
      if (typeof value !== 'string') continue;
      if (key === 'smtp_pass') {
        if (!value.trim() || value.includes('••••')) continue;
        setSiteSetting(key, encryptSecret(value));
        continue;
      }
      setSiteSetting(key, value);
    }
    res.json({ success: true });
  });

  app.get('/api/super/stats', requireSuper, (_req, res) => {
    const tenantsCount = (db.prepare("SELECT COUNT(*) AS c FROM tenants WHERE id != 'platform'").get() as { c: number }).c;
    const contactsCount = (db.prepare('SELECT COUNT(*) AS c FROM contacts').get() as { c: number }).c;
    const sentCount = (db.prepare("SELECT COUNT(*) AS c FROM send_logs WHERE status='sent'").get() as { c: number }).c;
    const activeLicenses = (db.prepare("SELECT COUNT(*) AS c FROM licenses WHERE status='active' AND end_date >= ?").get(nowIso()) as { c: number }).c;
    const pendingRequests = (db.prepare("SELECT COUNT(*) AS c FROM upgrade_requests WHERE status='pending'").get() as { c: number }).c;
    res.json({ tenants: tenantsCount, contacts: contactsCount, sent: sentCount, activeLicenses, pendingRequests });
  });
}
