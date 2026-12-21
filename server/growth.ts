import crypto from 'crypto';
import { getDb, nowIso, getSiteSettings } from './db';
import { decryptJson, decryptSecret } from './security';
import { fillTemplate, featureEnabled, getActiveLicense, istanbulNow } from './domain';
import { planDef } from '../src/shared/plans';
import { sendEmail, sendTelegram, sendWhatsApp, normalizePhone } from './channels';

export const uuid = () => crypto.randomUUID();
export const randToken = () => crypto.randomBytes(12).toString('hex');

export type ContactLite = {
  id: string;
  tenant_id: string;
  full_name: string;
  birth_date: string | null;
  phone: string | null;
  email: string | null;
  telegram_chat_id: string | null;
  points: number;
  last_visit_at: string | null;
  referral_code: string | null;
  consent_marketing?: number;
  unsubscribe_token?: string | null;
  unsubscribed_at?: string | null;
};

export const SENDER_CONTACT = 'Polimersoft · Gaziosmanpaşa, İstanbul · info@polimersoft.com';

export function unsubscribeUrlFor(contact: { unsubscribe_token?: string | null }): string {
  if (!contact.unsubscribe_token) return '';
  const base = (process.env.PUBLIC_URL || process.env.APP_URL || '').replace(/\/$/, '');
  return base ? `${base}/api/unsubscribe?token=${contact.unsubscribe_token}` : '';
}

type ChannelRow = {
  channel: 'whatsapp' | 'telegram' | 'email';
  provider: string | null;
  config: string | null;
  is_enabled: number;
};

export async function sendToContact(
  tenantId: string,
  contact: ContactLite,
  channel: string,
  text: string,
  opts: { recordLog?: boolean; logDetail?: string } = {},
): Promise<{ success: boolean; detail: string; mode?: string }> {
  const db = getDb();
  const site = getSiteSettings();
  const row = db
    .prepare('SELECT channel, provider, config, is_enabled FROM channel_settings WHERE tenant_id = ? AND channel = ?')
    .get(tenantId, channel) as ChannelRow | undefined;
  const cfg = decryptJson<Record<string, unknown>>(row?.config);
  const unsubscribeUrl = unsubscribeUrlFor(contact);
  const optOutText = unsubscribeUrl
    ? `Çıkmak için: ${unsubscribeUrl}`
    : 'Çıkmak için: info@polimersoft.com';
  const textWithFooter = `${text}\n\n— ${SENDER_CONTACT}\n${optOutText}`;

  let result: { success: boolean; detail: string; mode?: string };
  if (channel === 'email') {
    const footerHtml = `<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 10px"><p style="font-size:12px;color:#64748b;line-height:1.5">${SENDER_CONTACT}<br>${unsubscribeUrl ? `<a href="${unsubscribeUrl}">Pazarlama e-postalarından çıkın</a>` : 'Çıkmak için info@polimersoft.com adresine yazın.'}</p>`;
    result = await sendEmail(
      {
        host: (cfg.host as string) || site.smtp_host,
        port: (cfg.port as string) || site.smtp_port,
        user: (cfg.user as string) || site.smtp_user,
        pass: (cfg.pass as string) || decryptSecret(site.smtp_pass),
        from: (cfg.from as string) || site.smtp_from,
        secure: String(cfg.secure ?? site.smtp_secure) === 'true',
      },
      contact.email || '',
      'Polimersoft',
      textWithFooter,
      `<div style="font-family:system-ui,sans-serif;line-height:1.6">${text.replace(/\n/g, '<br/>')}${footerHtml}</div>`,
    );
    result.mode = 'email';
  } else if (channel === 'telegram') {
    result = await sendTelegram(cfg as never, contact.telegram_chat_id, textWithFooter);
    result.mode = 'telegram';
  } else {
    const hasApi = Boolean(cfg.accessToken || cfg.apiKey || cfg.webhookUrl);
    if (hasApi && normalizePhone(contact.phone)) {
      result = await sendWhatsApp(cfg as never, contact.phone || '', textWithFooter);
      result.mode = 'api';
    } else if (contact.phone) {
      const link = `https://wa.me/${normalizePhone(contact.phone)}?text=${encodeURIComponent(textWithFooter)}`;
      result = { success: true, detail: 'Tek tık linki hazır', mode: 'link' };
      (result as { link?: string }).link = link;
    } else {
      result = { success: false, detail: 'Telefon numarası yok', mode: 'none' };
    }
  }

  if (opts.recordLog !== false) {
    db.prepare(
      'INSERT INTO send_logs (id, tenant_id, contact_id, channel, status, detail, created_at) VALUES (?,?,?,?,?,?,?)',
    ).run(
      uuid(),
      tenantId,
      contact.id,
      channel,
      result.success ? 'sent' : 'failed',
      String(opts.logDetail || result.detail).slice(0, 400),
      nowIso(),
    );
  }
  return result;
}

/** Segments used by campaigns. */
export type Segment = 'all' | 'birthday_month' | 'silent_60' | 'vip' | 'has_email' | 'has_phone' | 'top_points';

export function segmentContacts(tenantId: string, segment: Segment): ContactLite[] {
  const db = getDb();
  const all = db
    .prepare(
      'SELECT id, tenant_id, full_name, birth_date, phone, email, telegram_chat_id, points, last_visit_at, referral_code, consent_marketing, unsubscribe_token, unsubscribed_at FROM contacts WHERE tenant_id = ?',
    )
    .all(tenantId) as ContactLite[];
  const { month } = istanbulNow();
  switch (segment) {
    case 'birthday_month':
      return all.filter((c) => c.birth_date && Number(c.birth_date.split('-')[1]) === month);
    case 'silent_60':
      return all.filter((c) => {
        if (!c.last_visit_at) return true;
        const days = (Date.now() - new Date(c.last_visit_at).getTime()) / 86400000;
        return days >= 60;
      });
    case 'vip':
      return all.filter((c) => c.points >= 100);
    case 'has_email':
      return all.filter((c) => Boolean(c.email));
    case 'has_phone':
      return all.filter((c) => Boolean(c.phone));
    case 'top_points':
      return [...all].sort((a, b) => b.points - a.points).slice(0, 100);
    default:
      return all;
  }
}

export function personalise(tenantId: string, body: string, contact: ContactLite, extra: Record<string, string> = {}): string {
  const db = getDb();
  const tenant = db.prepare('SELECT name, referral_reward FROM tenants WHERE id = ?').get(tenantId) as
    | { name: string; referral_reward: string | null }
    | undefined;
  const site = getSiteSettings();
  const coupon = db
    .prepare(
      `SELECT code, expires_at FROM coupons WHERE tenant_id = ? AND is_active = 1
       AND (expires_at IS NULL OR expires_at >= ?) ORDER BY created_at DESC LIMIT 1`,
    )
    .get(tenantId, nowIso()) as { code: string; expires_at: string | null } | undefined;

  return fillTemplate(body, {
    full_name: contact.full_name,
    hitap: contact.full_name.split(' ')[0],
    business_name: tenant?.name || site.brand_name,
    coupon_code: coupon?.code || '',
    coupon_expiry: coupon?.expires_at ? new Date(coupon.expires_at).toLocaleDateString('tr-TR') : '',
    ...extra,
  }).replace(/\{puan\}/g, String(contact.points ?? 0))
    .replace(/\{referans_kodu\}/g, contact.referral_code || '')
    .replace(/\{yorum_linki\}/g, extra.yorum_linki || '')
    .replace(/\{anket_linki\}/g, extra.anket_linki || '')
    .replace(/\{randevu_saat\}/g, extra.randevu_saat || '');
}

export function canUse(tenantId: string, feature: Parameters<typeof featureEnabled>[1]): boolean {
  if (!getActiveLicense(tenantId)) return false;
  return featureEnabled(tenantId, feature);
}

export function planOf(tenantId: string) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT plan FROM licenses WHERE tenant_id = ? AND status='active' AND start_date <= ? AND end_date >= ?
       ORDER BY end_date DESC LIMIT 1`,
    )
    .get(tenantId, nowIso(), nowIso()) as { plan: string } | undefined;
  return planDef(row?.plan || 'trial');
}

/** Estimated revenue attributed to marketing actions. */
export function roiSummary(tenantId: string) {
  const db = getDb();
  const tenant = db.prepare('SELECT avg_basket FROM tenants WHERE id = ?').get(tenantId) as
    | { avg_basket: number }
    | undefined;
  const basket = Number(tenant?.avg_basket || 0);

  const redemptions = db
    .prepare('SELECT COUNT(*) AS c, COALESCE(SUM(amount),0) AS total FROM coupon_redemptions WHERE tenant_id = ?')
    .get(tenantId) as { c: number; total: number };

  const reviews = db
    .prepare('SELECT COUNT(*) AS c FROM reviews WHERE tenant_id = ? AND clicked_at IS NOT NULL')
    .get(tenantId) as { c: number };

  const referrals = db
    .prepare("SELECT COUNT(*) AS c FROM referrals WHERE tenant_id = ? AND status = 'rewarded'")
    .get(tenantId) as { c: number };

  const appointments = db
    .prepare("SELECT COUNT(*) AS c FROM appointments WHERE tenant_id = ? AND status = 'completed'")
    .get(tenantId) as { c: number };

  const nps = db
    .prepare('SELECT COUNT(*) AS c, COALESCE(AVG(score),0) AS avg FROM nps_responses WHERE tenant_id = ? AND score IS NOT NULL')
    .get(tenantId) as { c: number; avg: number };

  const sent = db
    .prepare("SELECT COUNT(*) AS c FROM send_logs WHERE tenant_id = ? AND status='sent'")
    .get(tenantId) as { c: number };

  // Conservative attribution: redeemed coupons + completed appointments +
  // referrals, each valued at the tenant's average basket.
  const attributedCount = redemptions.c + appointments.c + referrals.c;
  const estimatedRevenue = redemptions.total > 0 ? redemptions.total + basket * (appointments.c + referrals.c) : basket * attributedCount;

  return {
    avg_basket: basket,
    coupon_redemptions: redemptions.c,
    coupon_revenue: redemptions.total,
    review_clicks: reviews.c,
    referrals_rewarded: referrals.c,
    appointments_completed: appointments.c,
    nps_responses: nps.c,
    nps_score: nps.avg ? Math.round(nps.avg * 10) / 10 : null,
    messages_sent: sent.c,
    estimated_revenue: Math.round(estimatedRevenue),
    currency: 'TRY',
  };
}
