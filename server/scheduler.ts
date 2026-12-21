import cron from 'node-cron';
import crypto from 'crypto';
import { getDb, nowIso, getSiteSettings } from './db';
import { decryptJson, decryptSecret } from './security';
import { SENDER_CONTACT, unsubscribeUrlFor } from './growth';
import {
  ageTurning,
  featureEnabled,
  fillTemplate,
  getActiveLicense,
  istanbulNow,
  monthDayOf,
  tenantPlan,
} from './domain';
import { planDef } from '../src/shared/plans';
import { sendEmail, sendTelegram, sendWhatsApp } from './channels';

type ChannelRow = {
  tenant_id: string;
  channel: 'whatsapp' | 'telegram' | 'email';
  provider: string | null;
  config: string | null;
  is_enabled: number;
  auto_send: number;
  send_time: string;
  reminder_days: number;
};

type ContactRow = {
  id: string;
  tenant_id: string;
  full_name: string;
  birth_date: string | null;
  phone: string | null;
  email: string | null;
  telegram_chat_id: string | null;
  consent_marketing: number;
  unsubscribe_token: string | null;
  unsubscribed_at: string | null;
};

type TenantRow = { id: string; name: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const randomDelay = () => 3000 + Math.floor(Math.random() * 5000); // 3-8s

let running = false;

function istanbulDayStartIso(): string {
  const { year, month, day } = istanbulNow();
  // Istanbul is UTC+3 all year. Day starts 3 hours before UTC midnight.
  const utcMidnight = Date.UTC(year, month - 1, day);
  return new Date(utcMidnight - 3 * 60 * 60 * 1000).toISOString();
}

function pickTemplate(
  tenantId: string,
  channel: string,
  businessName: string,
): string {
  const row = getDb()
    .prepare(
      'SELECT body FROM message_templates WHERE tenant_id = ? AND channel = ? AND is_active = 1 ORDER BY created_at ASC LIMIT 1',
    )
    .get(tenantId, channel) as { body: string } | undefined;
  if (row?.body) return row.body;
  if (channel === 'telegram') return '🎉 {ad_soyad} için bugün özel bir gün! {isletme_adi} olarak kutlarız.';
  if (channel === 'email') return 'Merhaba {ad_soyad},\n\n{isletme_adi} olarak bugününüzü kutlarız.';
  return 'Merhaba {hitap}, bugününüz kutlu olsun! 🎉 — {isletme_adi}';
}

function pickCoupon(tenantId: string): { code: string; expiry: string } | null {
  const row = getDb()
    .prepare(
      `SELECT code, expires_at FROM coupons WHERE tenant_id = ? AND is_active = 1
       AND (expires_at IS NULL OR expires_at >= ?) ORDER BY created_at DESC LIMIT 1`,
    )
    .get(tenantId, nowIso()) as { code: string; expires_at: string | null } | undefined;
  if (!row) return null;
  return {
    code: row.code,
    expiry: row.expires_at ? new Date(row.expires_at).toLocaleDateString('tr-TR') : '',
  };
}

function alreadySentToday(tenantId: string, contactId: string, channel: string): boolean {
  const row = getDb()
    .prepare(
      `SELECT 1 FROM send_logs WHERE tenant_id = ? AND contact_id = ? AND channel = ?
       AND status = 'sent' AND created_at >= ? LIMIT 1`,
    )
    .get(tenantId, contactId, channel, istanbulDayStartIso());
  return Boolean(row);
}

function log(tenantId: string, contactId: string | null, channel: string, status: string, detail: string) {
  getDb()
    .prepare(
      'INSERT INTO send_logs (id, tenant_id, contact_id, channel, status, detail, created_at) VALUES (?,?,?,?,?,?,?)',
    )
    .run(crypto.randomUUID(), tenantId, contactId, channel, status, detail.slice(0, 500), nowIso());
}

const FEATURE_BY_CHANNEL: Record<string, 'autoWhatsapp' | 'autoTelegram' | 'autoEmail'> = {
  whatsapp: 'autoWhatsapp',
  telegram: 'autoTelegram',
  email: 'autoEmail',
};

async function deliver(
  tenant: TenantRow,
  contact: ContactRow,
  channel: ChannelRow,
  site: Record<string, string>,
  businessName: string,
  opts: { force?: boolean } = {},
): Promise<void> {
  const feature = FEATURE_BY_CHANNEL[channel.channel];
  if (!opts.force && (!feature || !featureEnabled(tenant.id, feature))) return;
  if (contact.unsubscribed_at) return;
  if (alreadySentToday(tenant.id, contact.id, channel.channel)) return;

  const vars = {
    full_name: contact.full_name,
    hitap: contact.full_name.split(' ')[0],
    age: ageTurning(contact.birth_date, istanbulNow().year) ?? '',
    business_name: businessName,
    coupon_code: '',
    coupon_expiry: '',
  };

  const plan = tenantPlan(tenant.id);
  if (planDef(plan).features.coupon) {
    const coupon = pickCoupon(tenant.id);
    if (coupon) {
      vars.coupon_code = coupon.code;
      vars.coupon_expiry = coupon.expiry;
    }
  }

  const template = pickTemplate(tenant.id, channel.channel, businessName);
  const baseText = fillTemplate(template, vars);
  const unsubscribeUrl = unsubscribeUrlFor(contact);
  const optOutText = unsubscribeUrl ? `Çıkmak için: ${unsubscribeUrl}` : 'Çıkmak için: info@polimersoft.com';
  const text = `${baseText}\n\n— ${SENDER_CONTACT}\n${optOutText}`;
  const config = decryptJson<Record<string, unknown>>(channel.config);

  let result = { success: false, detail: 'kanal devre dışı' };
  if (channel.channel === 'whatsapp') {
    result = await sendWhatsApp(config as never, contact.phone || '', text);
  } else if (channel.channel === 'telegram') {
    result = await sendTelegram(config as never, contact.telegram_chat_id, text);
  } else if (channel.channel === 'email') {
    const subject = `${businessName} — Özel gün kutlaması`;
    const footerHtml = `<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 10px"><p style="font-size:12px;color:#64748b;line-height:1.5">${SENDER_CONTACT}<br>${unsubscribeUrl ? `<a href="${unsubscribeUrl}">Pazarlama e-postalarından çıkın</a>` : 'Çıkmak için info@polimersoft.com adresine yazın.'}</p>`;
    result = await sendEmail(
      {
        host: (config.host as string) || site.smtp_host,
        port: (config.port as string) || site.smtp_port,
        user: (config.user as string) || site.smtp_user,
        pass: (config.pass as string) || decryptSecret(site.smtp_pass),
        from: (config.from as string) || site.smtp_from,
        secure: String(config.secure ?? site.smtp_secure) === 'true',
      },
      contact.email || '',
      subject,
      text,
      `<div style="font-family:system-ui,sans-serif;line-height:1.6">${baseText.replace(/\n/g, '<br/>')}${footerHtml}</div>`,
    );
  }

  log(tenant.id, contact.id, channel.channel, result.success ? 'sent' : 'failed', result.detail);
}

function contactsWithEventToday(tenantId: string, year: number, month: number, day: number) {
  const contacts = getDb()
    .prepare('SELECT * FROM contacts WHERE tenant_id = ?')
    .all(tenantId) as ContactRow[];
  const due: ContactRow[] = [];
  for (const c of contacts) {
    if (c.unsubscribed_at) continue;
    const md = monthDayOf(c.birth_date);
    if (md && md.month === month && md.day === day) {
      due.push(c);
      continue;
    }
    const special = getDb()
      .prepare(
        `SELECT 1 FROM special_days WHERE tenant_id = ? AND contact_id = ? LIMIT 1`,
      )
      .get(tenantId, c.id);
    if (special) {
      const days = getDb()
        .prepare('SELECT event_date FROM special_days WHERE tenant_id = ? AND contact_id = ?')
        .all(tenantId, c.id) as { event_date: string }[];
      if (days.some((s) => { const m = monthDayOf(s.event_date); return m && m.month === month && m.day === day; })) {
        due.push(c);
      }
    }
  }
  return due;
}

/** Runs the automated queue for a single tenant, optionally ignoring the send-time gate. */
export async function runTenantCampaign(tenantId: string, opts: { ignoreTime?: boolean; force?: boolean } = {}) {
  if (!getActiveLicense(tenantId)) return { sent: 0, skipped: 'no-active-license' };
  const tenant = getDb().prepare('SELECT id, name FROM tenants WHERE id = ?').get(tenantId) as TenantRow | undefined;
  if (!tenant) return { sent: 0, skipped: 'no-tenant' };

  const site = getSiteSettings();
  const businessName = tenant.name;
  const { year, month, day, hhmm } = istanbulNow();
  const due = contactsWithEventToday(tenantId, year, month, day);

  const channels = getDb()
    .prepare('SELECT * FROM channel_settings WHERE tenant_id = ? AND is_enabled = 1 AND auto_send = 1')
    .all(tenantId) as ChannelRow[];

  let sent = 0;
  for (const channel of channels) {
    if (!opts.ignoreTime && channel.send_time !== hhmm) continue;
    for (const contact of due) {
      await deliver(tenant, contact, channel, site, businessName, { force: opts.force });
      sent += 1;
      await sleep(randomDelay());
    }
  }
  return { sent };
}

export function startScheduler(): void {
  // Check every minute in Istanbul time.
  cron.schedule(
    '* * * * *',
    async () => {
      if (running) return;
      running = true;
      try {
        const { hhmm } = istanbulNow();
        const tenants = getDb()
          .prepare(
            `SELECT DISTINCT t.id, t.name FROM tenants t
             JOIN channel_settings c ON c.tenant_id = t.id AND c.is_enabled = 1 AND c.auto_send = 1
             JOIN licenses l ON l.tenant_id = t.id AND l.status = 'active'
             WHERE c.send_time = ?`,
          )
          .all(hhmm) as TenantRow[];
        for (const tenant of tenants) {
          await runTenantCampaign(tenant.id, { ignoreTime: true });
        }
      } catch (error) {
        console.error('[Scheduler] error', error);
      } finally {
        running = false;
      }
    },
    { timezone: 'Europe/Istanbul' },
  );
  console.log('[Scheduler] started (Europe/Istanbul)');
}
