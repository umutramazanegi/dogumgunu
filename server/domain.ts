import { getDb, nowIso } from './db';
import { planDef, type PlanId, type PlanFeatures } from '../src/shared/plans';
import crypto from 'crypto';

export interface LicenseRow {
  id: string;
  tenant_id: string;
  plan: PlanId;
  status: 'active' | 'superseded' | 'expired';
  start_date: string;
  end_date: string;
  temp_full_access_until?: string | null;
  temp_full_access_granted_by?: string | null;
  temp_full_access_reason?: string | null;
  created_at: string;
}

/**
 * Etkin geçici tam erişim bitiş zamanı (ISO). Süre dolduysa null döner;
 * böylece ek cron/müdahale olmadan otomatik olarak orijinal plana dönülür.
 */
export function tempFullAccessUntil(tenantId: string, at: number = Date.now()): string | null {
  const rows = getDb()
    .prepare("SELECT temp_full_access_until FROM licenses WHERE tenant_id = ? AND temp_full_access_until IS NOT NULL AND temp_full_access_until != ''")
    .all(tenantId) as { temp_full_access_until: string }[];
  let until: string | null = null;
  let untilMs = at;
  for (const row of rows) {
    const ms = new Date(row.temp_full_access_until).getTime();
    if (Number.isFinite(ms) && ms > untilMs) {
      untilMs = ms;
      until = row.temp_full_access_until;
    }
  }
  return until;
}

export function hasFullAccess(tenantId: string): boolean {
  return tempFullAccessUntil(tenantId) !== null;
}

/**
 * Returns the single currently-active license for a tenant.
 * Active means status='active' and start_date <= now <= end_date.
 * Geçici tam erişim aktifken süresi dolmuş olsa bile son lisans döner ki
 * giriş, otomasyon ve lisans kontrolleri çalışmaya devam etsin.
 */
export function getActiveLicense(tenantId: string): LicenseRow | null {
  const now = nowIso();
  const row = getDb()
    .prepare(
      `SELECT * FROM licenses
       WHERE tenant_id = ? AND status = 'active'
         AND start_date <= ? AND end_date >= ?
       ORDER BY end_date DESC LIMIT 1`,
    )
    .get(tenantId, now, now) as LicenseRow | undefined;
  if (row) return row;
  if (tempFullAccessUntil(tenantId)) return getLatestLicense(tenantId);
  return null;
}

export function getLatestLicense(tenantId: string): LicenseRow | null {
  const row = getDb()
    .prepare('SELECT * FROM licenses WHERE tenant_id = ? ORDER BY end_date DESC LIMIT 1')
    .get(tenantId) as LicenseRow | undefined;
  return row ?? null;
}

export interface LicenseStatus {
  license: LicenseRow | null;
  daysLeft: number | null;
  state: 'active' | 'expiring' | 'expired' | 'none';
}

export function licenseStatus(tenantId: string): LicenseStatus {
  const license = getActiveLicense(tenantId);
  const tempUntil = tempFullAccessUntil(tenantId);
  if (!license) {
    const latest = getLatestLicense(tenantId);
    if (latest) return { license: latest, daysLeft: 0, state: 'expired' };
    return { license: null, daysLeft: null, state: 'none' };
  }
  const end = new Date(license.end_date).getTime();
  if (tempUntil) {
    const rawDaysLeft = Number.isFinite(end) ? Math.ceil((end - Date.now()) / (1000 * 60 * 60 * 24)) : 0;
    return { license, daysLeft: Math.max(0, rawDaysLeft), state: 'active' };
  }
  const daysLeft = Number.isFinite(end) ? Math.ceil((end - Date.now()) / (1000 * 60 * 60 * 24)) : 0;
  const state = daysLeft <= 5 ? 'expiring' : 'active';
  return { license, daysLeft, state };
}

export function tenantPlan(tenantId: string): PlanId {
  return (getActiveLicense(tenantId)?.plan as PlanId) || 'trial';
}

export interface LicenseAccess {
  license: LicenseRow | null;
  plan: PlanId;
  features: PlanFeatures;
  limits: { base: number | null; extra: number; total: number | null };
  templateLimit: number | null;
  active: boolean;
  hasFullAccess: boolean;
  temp_full_access_until: string | null;
}

const ALL_FEATURES_ON = Object.fromEntries(
  Object.keys(planDef('trial').features).map((k) => [k, true]),
) as unknown as PlanFeatures;

/**
 * Merkezi lisans değerlendirmesi. Tüm limit ve özellik kontrolleri buradan okur.
 * temp_full_access_until > şimdi ise: tüm özellikler açık, sayısal limitler sınırsız.
 * temp_full_access_until <= şimdi ise: orijinal plan/deneme limitleri geçerli.
 */
export function getLicenseAccess(tenantId: string): LicenseAccess {
  const tempUntil = tempFullAccessUntil(tenantId);
  const hasFull = tempUntil !== null;
  const license = getActiveLicense(tenantId);
  const plan = (license?.plan as PlanId) || 'trial';
  const def = planDef(plan);
  const extraRow = getDb()
    .prepare('SELECT extra_contacts FROM tenants WHERE id = ?')
    .get(tenantId) as { extra_contacts: number } | undefined;
  const extra = Math.max(0, Number(extraRow?.extra_contacts || 0));
  const base = hasFull ? null : def.maxContacts;
  return {
    license,
    plan,
    features: hasFull ? ALL_FEATURES_ON : def.features,
    limits: hasFull ? { base: null, extra: 0, total: null } : { base, extra, total: base === null ? null : base + extra },
    templateLimit: hasFull ? null : def.maxTemplates,
    active: Boolean(license),
    hasFullAccess: hasFull,
    temp_full_access_until: tempUntil,
  };
}

export function featureEnabled(tenantId: string, feature: keyof PlanFeatures): boolean {
  const access = getLicenseAccess(tenantId);
  if (!access.active) return false;
  return access.features[feature] === true;
}

export function contactLimit(tenantId: string): number | null {
  return getLicenseAccess(tenantId).limits.total;
}

export function contactLimitBreakdown(tenantId: string): { base: number | null; extra: number; total: number | null } {
  return getLicenseAccess(tenantId).limits;
}

export function templateLimit(tenantId: string): number | null {
  return getLicenseAccess(tenantId).templateLimit;
}

// ---------- Messaging helpers ----------

export interface TemplateVars {
  full_name: string;
  hitap?: string;
  age?: number | string;
  business_name?: string;
  coupon_code?: string;
  coupon_expiry?: string;
  days_left?: number | string;
}

/** Fill {ad_soyad}, {hitap}, {yas}, {isletme_adi}, {kupon_kodu}, {son_kullanim}, {kalan_gun}. */
export function fillTemplate(body: string, vars: TemplateVars): string {
  const map: Record<string, string> = {
    ad_soyad: vars.full_name || '',
    isim: vars.full_name || '',
    hitap: vars.hitap || vars.full_name || '',
    yas: String(vars.age ?? ''),
    isletme_adi: vars.business_name || '',
    kupon_kodu: vars.coupon_code || '',
    son_kullanim: vars.coupon_expiry || '',
    kalan_gun: String(vars.days_left ?? ''),
  };
  return body.replace(/\{([a-z_]+)\}/gi, (match, key: string) => {
    const v = map[key.toLowerCase()];
    return v !== undefined ? v : match;
  });
}

export function generateCouponCode(prefix = 'DOGUM'): string {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}20-${suffix}`;
}

// ---------- Date helpers (Europe/Istanbul) ----------

export function istanbulNow(): { year: number; month: number; day: number; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hhmm: `${get('hour')}:${get('minute')}`,
  };
}

export function monthDayOf(dateStr: string | null): { month: number; day: number } | null {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!m) return null;
  return { month: Number(m[2]), day: Number(m[3]) };
}

export function ageTurning(birthDate: string | null, year: number): number | null {
  if (!birthDate) return null;
  const y = /^(\d{4})/.exec(birthDate);
  if (!y) return null;
  return year - Number(y[1]);
}
