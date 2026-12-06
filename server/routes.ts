import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { getDb, getSiteSettings, nowIso, setSiteSetting } from './db';
import {
  cleanString,
  clearSessionCookie,
  clientIp,
  createCaptcha,
  decryptJson,
  encryptJson,
  maskSecret,
  rateLimit,
  readSession,
  sanitizeCsvCell,
  setSessionCookie,
  verifyCaptcha,
  type SessionPayload,
} from './security';
import {
  contactLimit,
  contactLimitBreakdown,
  featureEnabled,
  getActiveLicense,
  licenseStatus,
  monthDayOf,
  tenantPlan,
  templateLimit,
  generateCouponCode,
  fillTemplate,
  istanbulNow,
  ageTurning,
} from './domain';
import { PLANS, planDef, PLAN_ORDER, type PlanId } from '../src/shared/plans';
import { sendEmail, sendTelegram, sendWhatsApp, waMeLink } from './channels';
import { runTenantCampaign } from './scheduler';

type Authed = Request & { session: SessionPayload };

const uuid = () => crypto.randomUUID();

function fail(res: Response, status: number, error: string, code?: string) {
  return res.status(status).json({ error, code });
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (!session) return fail(res, 401, 'Giriş yapmanız gerekiyor.');
  (req as Authed).session = session;
  next();
}

function requireSuper(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (!session) return fail(res, 401, 'Giriş yapmanız gerekiyor.');
  if (session.role !== 'super_admin') return fail(res, 403, 'Bu alan için yetkiniz yok.');
  (req as Authed).session = session;
  next();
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
      pass: site.smtp_pass,
      from: site.smtp_from,
      secure: site.smtp_secure === 'true',
    },
    email,
    'Polimersoft doğrulama kodunuz',
    `Doğrulama kodunuz: ${code}\n\nKod 10 dakika geçerlidir.`,
    `<p>Doğrulama kodunuz: <b style="font-size:22px">${code}</b></p><p>Kod 10 dakika geçerlidir.</p>`,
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

export function registerRoutes(app: Express): void {
  const db = getDb();

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: nowIso() }));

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

  app.post('/api/public/contact', (req, res) => {
    if (!rateLimit(`contact:${clientIp(req)}`, 5, 10 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla istek. Lütfen daha sonra tekrar deneyin.');
    }
    const { name, email, message, captchaId, captcha } = req.body || {};
    if (!verifyCaptcha(captchaId, captcha)) return fail(res, 400, 'Güvenlik doğrulaması hatalı.');
    db.prepare('INSERT INTO public_messages (id, name, email, message, ip, created_at) VALUES (?,?,?,?,?,?)')
      .run(uuid(), cleanString(name, 120), cleanString(email, 160), cleanString(message, 4000), clientIp(req), nowIso());
    res.json({ success: true });
  });

  app.get('/api/auth/captcha', (_req, res) => {
    const { id, svg } = createCaptcha();
    res.json({ id, svg });
  });

  // ---------- AUTH ----------

  app.post('/api/auth/register', (req, res) => {
    if (!rateLimit(`register:${clientIp(req)}`, 8, 15 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla kayıt denemesi. Lütfen sonra tekrar deneyin.');
    }
    const { username, password, email, captchaId, captcha } = req.body || {};
    if (!verifyCaptcha(captchaId, captcha)) return fail(res, 400, 'Güvenlik doğrulaması hatalı.');
    const uname = cleanString(username, 60);
    const mail = cleanString(email, 160).toLowerCase();
    if (uname.length < 3) return fail(res, 400, 'Kullanıcı adı en az 3 karakter olmalıdır.');
    if (!password || String(password).length < 8) return fail(res, 400, 'Şifre en az 8 karakter olmalıdır.');
    if (!mail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return fail(res, 400, 'Geçerli bir e-posta girin.');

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
        'INSERT INTO users (id, tenant_id, username, password, email, email_verified, role, is_active, created_at) VALUES (?,?,?,?,?,0,?,1,?)',
      ).run(userId, tenantId, uname, hash, mail, 'owner', now);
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
      const payload: SessionPayload = { userId, tenantId, role: 'owner' };
      setSessionCookie(req, res, payload);
      return res.json({ verified: true });
    }
    res.json({ pending: true, email: mail, ...otp });
  });

  app.post('/api/auth/verify', (req, res) => {
    if (!rateLimit(`verify:${clientIp(req)}`, 15, 10 * 60 * 1000)) return fail(res, 429, 'Çok fazla deneme.');
    const { username, code } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanString(username, 60)) as
      | { id: string; tenant_id: string; role: SessionPayload['role']; email_verified: number }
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

    const payload: SessionPayload = { userId: user.id, tenantId: user.tenant_id, role: user.role };
    setSessionCookie(req, res, payload);
    res.json({ success: true });
  });

  app.post('/api/auth/resend', (req, res) => {
    if (!rateLimit(`resend:${clientIp(req)}`, 3, 10 * 60 * 1000)) return fail(res, 429, 'Çok fazla istek. 1 dakika bekleyin.');
    const { username } = req.body || {};
    const user = db.prepare('SELECT id, email, tenant_id, role FROM users WHERE username = ?').get(cleanString(username, 60)) as
      | { id: string; email: string | null; tenant_id: string; role: SessionPayload['role'] }
      | undefined;
    if (!user) return fail(res, 400, 'Kullanıcı bulunamadı.');
    const otp = sendOtp(user.id, user.email);
    if (otp.autoVerified) {
      setSessionCookie(req, res, { userId: user.id, tenantId: user.tenant_id, role: user.role });
      return res.json({ success: true, verified: true });
    }
    res.json({ success: true, ...otp });  });

  app.post('/api/auth/login', (req, res) => {
    if (!rateLimit(`login:${clientIp(req)}`, 10, 10 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla giriş denemesi. Lütfen 10 dakika sonra deneyin.');
    }
    const { username, password, captchaId, captcha } = req.body || {};
    if (!verifyCaptcha(captchaId, captcha)) return fail(res, 400, 'Güvenlik doğrulaması hatalı.');

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanString(username, 60)) as
      | { id: string; tenant_id: string; username: string; password: string; role: SessionPayload['role']; is_active: number; email_verified: number }
      | undefined;
    if (!user || !bcrypt.compareSync(String(password || ''), user.password)) {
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

    const payload: SessionPayload = { userId: user.id, tenantId: user.tenant_id, role: user.role };
    setSessionCookie(req, res, payload);
    res.json({ success: true, role: user.role });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ success: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const user = db
      .prepare('SELECT id, username, email, role, tenant_id, is_active, created_at FROM users WHERE id = ?')
      .get(session.userId) as Record<string, unknown> | undefined;
    if (!user) return fail(res, 401, 'Oturum geçersiz.');
    const tenant = db.prepare('SELECT id, name FROM tenants WHERE id = ?').get(session.tenantId) as
      | { id: string; name: string }
      | undefined;
    const status = licenseStatus(session.tenantId);
    res.json({
      user: { ...user, email_verified: true },
      tenant,
      license: status,
      plan: tenantPlan(session.tenantId),
      features: planDef(tenantPlan(session.tenantId)).features,
      limits: contactLimitBreakdown(session.tenantId),
    });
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
    db.prepare(
      'INSERT INTO contacts (id, tenant_id, full_name, birth_date, phone, email, telegram_chat_id, group_name, special_type, notes, is_vip, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    ).run(
      id, session.tenantId, name, birth, cleanString(b.phone, 40), cleanString(b.email, 160),
      cleanString(b.telegram_chat_id, 60), cleanString(b.group_name, 80),
      b.special_type || 'birthday', cleanString(b.notes, 2000), b.is_vip ? 1 : 0, nowIso(),
    );
    res.json({ success: true, id });
  });

  app.put('/api/contacts/:id', requireAuth, (req, res) => {
    const { session } = req as Authed;
    const b = req.body || {};
    const existing = db.prepare('SELECT id FROM contacts WHERE id = ? AND tenant_id = ?').get(req.params.id, session.tenantId);
    if (!existing) return fail(res, 404, 'Kişi bulunamadı.');
    const birth = b.birth_date ? normalizeDate(String(b.birth_date)) : null;
    db.prepare(
      `UPDATE contacts SET full_name=?, birth_date=?, phone=?, email=?, telegram_chat_id=?, group_name=?, special_type=?, notes=?, is_vip=? WHERE id=? AND tenant_id=?`,
    ).run(
      cleanString(b.full_name, 160), birth, cleanString(b.phone, 40), cleanString(b.email, 160),
      cleanString(b.telegram_chat_id, 60), cleanString(b.group_name, 80), b.special_type || 'birthday',
      cleanString(b.notes, 2000), b.is_vip ? 1 : 0, req.params.id, session.tenantId,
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
      'INSERT INTO contacts (id, tenant_id, full_name, birth_date, phone, email, group_name, special_type, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    );
    const tx = db.transaction(() => {
      for (const row of rows.slice(1)) {
        if (limit !== null && count >= limit) break;
        const name = (row[0] || '').trim();
        if (!name) { skipped++; continue; }
        const birth = normalizeDate(row[1] || '');
        insert.run(uuid(), session.tenantId, name.slice(0, 160), birth, (row[2] || '').slice(0, 40), (row[3] || '').slice(0, 160), (row[4] || '').slice(0, 80), 'birthday', nowIso());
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
          pass: (cfg.pass as string) || site.smtp_pass,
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
        { host: site.smtp_host, port: site.smtp_port, user: site.smtp_user, pass: site.smtp_pass, from: site.smtp_from, secure: site.smtp_secure === 'true' },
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
    res.json({
      ...status,
      plan: tenantPlan(session.tenantId),
      features: planDef(tenantPlan(session.tenantId)).features,
      limits: contactLimitBreakdown(session.tenantId),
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
    if (!rateLimit(`upgrade:${session.tenantId}`, 5, 60 * 60 * 1000)) {
      return fail(res, 429, 'Çok fazla talep gönderdiniz. Lütfen bir süre sonra tekrar deneyin.');
    }
    const plan = String(req.body?.plan || '') as PlanId;
    if (!PLANS[plan]) return fail(res, 400, 'Geçerli bir paket seçin.');
    const note = cleanString(req.body?.note, 1000);

    const pending = db
      .prepare("SELECT id FROM upgrade_requests WHERE tenant_id = ? AND status = 'pending' LIMIT 1")
      .get(session.tenantId) as { id: string } | undefined;

    if (pending) {
      db.prepare('UPDATE upgrade_requests SET requested_plan = ?, note = ?, created_at = ? WHERE id = ?')
        .run(plan, note, nowIso(), pending.id);
    } else {
      db.prepare(
        'INSERT INTO upgrade_requests (id, tenant_id, requested_plan, note, status, created_at) VALUES (?,?,?,?,?,?)',
      ).run(uuid(), session.tenantId, plan, note, 'pending', nowIso());
    }
    res.json({ success: true });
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
    const status = String(req.body?.status || '');
    if (!['pending', 'contacted', 'closed'].includes(status)) return fail(res, 400, 'Geçersiz durum.');
    const adminNote = cleanString(req.body?.admin_note, 1000);
    const existing = db.prepare('SELECT id FROM upgrade_requests WHERE id = ?').get(req.params.id);
    if (!existing) return fail(res, 404, 'Talep bulunamadı.');
    db.prepare('UPDATE upgrade_requests SET status = ?, admin_note = ?, handled_at = ? WHERE id = ?')
      .run(status, adminNote, status === 'pending' ? null : nowIso(), req.params.id);
    res.json({ success: true });
  });

  // ---------- SUPER ADMIN ----------

  app.get('/api/super/tenants', requireSuper, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT t.id, t.name, t.owner_email, t.extra_contacts, t.created_at,
                (SELECT u.username FROM users u WHERE u.tenant_id = t.id ORDER BY u.created_at LIMIT 1) AS owner_username,
                (SELECT COUNT(*) FROM contacts c WHERE c.tenant_id = t.id) AS contact_count,
                (SELECT l.plan FROM licenses l WHERE l.tenant_id = t.id AND l.status='active' ORDER BY l.end_date DESC LIMIT 1) AS plan,
                (SELECT l.end_date FROM licenses l WHERE l.tenant_id = t.id AND l.status='active' ORDER BY l.end_date DESC LIMIT 1) AS end_date
         FROM tenants t WHERE t.id != 'platform' ORDER BY t.created_at DESC`,
      )
      .all();
    res.json(rows);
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

    const now = new Date();
    const days = PLANS[plan].days;
    const active = getActiveLicense(tenantId);

    const tx = db.transaction(() => {
      let start = now;
      if (mode === 'extend' && active) {
        // Append to the current end date; replace the active row.
        const currentEnd = new Date(active.end_date);
        start = currentEnd > now ? currentEnd : now;
        db.prepare("UPDATE licenses SET status='superseded' WHERE tenant_id = ? AND status='active'").run(tenantId);
      } else {
        db.prepare("UPDATE licenses SET status='superseded' WHERE tenant_id = ? AND status='active'").run(tenantId);
      }
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      db.prepare('INSERT INTO licenses (id, tenant_id, plan, status, start_date, end_date, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(uuid(), tenantId, plan, 'active', start.toISOString(), end.toISOString(), nowIso());
    });
    tx();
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
    const tx = db.transaction(() => {
      const userIds = db.prepare('SELECT id FROM users WHERE tenant_id = ?').all(tenantId) as { id: string }[];
      for (const u of userIds) {
        db.prepare('DELETE FROM otp_codes WHERE user_id = ?').run(u.id);
      }
      for (const table of ['send_logs', 'coupons', 'message_templates', 'special_days', 'contacts', 'channel_settings', 'licenses', 'users']) {
        db.prepare(`DELETE FROM ${table} WHERE tenant_id = ?`).run(tenantId);
      }
      db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
    });
    tx();
    res.json({ success: true });
  });

  app.get('/api/super/site-settings', requireSuper, (_req, res) => {
    res.json(getSiteSettings());
  });

  app.put('/api/super/site-settings', requireSuper, (req, res) => {
    const allowed = [
      'brand_name', 'whatsapp_number', 'support_email', 'about_text', 'contact_text',
      'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure',
      'plan_prices', 'kvkk_text', 'cookie_policy_text', 'privacy_policy_text', 'terms_text',
    ];
    const body = req.body || {};
    for (const key of allowed) {
      if (typeof body[key] === 'string') setSiteSetting(key, body[key]);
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
