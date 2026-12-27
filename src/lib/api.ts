import type { PlanFeatures } from '../shared/plans';

export interface ImpersonationInfo {
  adminId?: string;
  adminEmail: string;
  targetName: string;
  targetEmail: string;
  expiresAt: string;
}

export interface Me {
  user: { id: string; username: string; email: string | null; role: string; tenant_id: string; must_change_password?: number };
  tenant: { id: string; name: string; google_review_url?: string | null; avg_basket?: number; referral_reward?: string | null } | null;
  license: { state: 'active' | 'expiring' | 'expired' | 'none'; daysLeft: number | null; license: { plan: string; end_date: string } | null };
  plan: string;
  features: PlanFeatures;
  limits: { base: number | null; extra: number; total: number | null };
  hasFullAccess?: boolean;
  temp_full_access_until?: string | null;
  mustChangePassword?: boolean;
  impersonation?: ImpersonationInfo | null;
}

export interface Contact {
  id: string;
  full_name: string;
  birth_date: string | null;
  phone: string | null;
  email: string | null;
  telegram_chat_id: string | null;
  group_name: string | null;
  special_type: string | null;
  notes: string | null;
  is_vip: number;
  consent_marketing?: number;
  unsubscribed_at?: string | null;
  created_at: string;
}

export interface Template {
  id: string;
  name: string;
  channel: string;
  body: string;
  is_active: number;
  created_at: string;
}

export interface ChannelSetting {
  channel: string;
  provider: string | null;
  is_enabled: boolean;
  auto_send: boolean;
  send_time: string;
  reminder_days: number;
  config: Record<string, string>;
  has_config: boolean;
  platform_ready: boolean;
  mode: 'platform' | 'api' | 'link' | 'none';
}

export interface UpgradeRequest {
  id: string;
  tenant_id: string;
  requested_plan: string;
  request_type?: 'upgrade' | 'downgrade';
  note: string | null;
  status: 'pending' | 'contacted' | 'closed';
  admin_note: string | null;
  created_at: string;
  handled_at: string | null;
  tenant_name?: string;
  owner_email?: string | null;
  owner_username?: string | null;
  current_plan?: string | null;
}

export interface Coupon {
  id: string;
  code: string;
  discount: string | null;
  expires_at: string | null;
  is_active: number;
  created_at: string;
}

export interface SendLog {
  id: string;
  contact_id: string | null;
  channel: string;
  status: string;
  detail: string | null;
  created_at: string;
}

export interface Stats {
  contacts: number;
  sent: number;
  failed: number;
  templates: number;
  todayCount: number;
}

export interface PublicSite {
  brand_name: string;
  whatsapp_number: string;
  support_email: string;
  about_text: string;
  contact_text: string;
  plan_prices: Record<string, string>;
  terms_text: string;
  kvkk_text: string;
  cookie_policy_text: string;
  privacy_policy_text: string;
}

export interface SuperTenant {
  id: string;
  name: string;
  owner_email: string | null;
  owner_username: string | null;
  contact_count: number;
  extra_contacts: number;
  plan: string | null;
  end_date: string | null;
  created_at: string;
  temp_full_access_until?: string | null;
  temp_full_access_granted_by?: string | null;
  temp_full_access_reason?: string | null;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const error = new Error(data.error || 'İstek başarısız') as Error & { code?: string; status?: number };
    error.code = data.code;
    error.status = res.status;
    throw error;
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body || {}) }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body || {}) }),
  del: <T>(path: string, body?: unknown) => request<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) }),
};
