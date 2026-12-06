// Shared plan catalogue. Used by both the server (feature gating) and the
// client (pricing table). Keep it data-only so it can be bundled anywhere.

export type PlanId = 'trial' | 'monthly' | 'quarterly' | 'semiannual' | 'yearly';

export interface PlanFeatures {
  /** Manual one-click wa.me link from today's list. */
  manualWhatsapp: boolean;
  /** Automated WhatsApp via API/webhook inside the cron worker. */
  autoWhatsapp: boolean;
  /** Automated Telegram inside the cron worker. */
  autoTelegram: boolean;
  /** Automated SMTP e-mail inside the cron worker. */
  autoEmail: boolean;
  /** Discount coupon / campaign code generator. */
  coupon: boolean;
  /** Personalised digital celebration card image. */
  celebrationCard: boolean;
  /** Bulk Excel/CSV import + export. */
  bulkImport: boolean;
  /** Extra special-day types (anniversary, membership, student...). */
  specialTypes: boolean;
  /** Detailed delivery analytics. */
  analytics: boolean;
  prioritySupport: boolean;
}

export interface PlanDef {
  id: PlanId;
  days: number;
  /** null = unlimited */
  maxContacts: number | null;
  /** null = unlimited */
  maxTemplates: number | null;
  popular: boolean;
  features: PlanFeatures;
}

const BASE_OFF: PlanFeatures = {
  manualWhatsapp: false,
  autoWhatsapp: false,
  autoTelegram: false,
  autoEmail: false,
  coupon: false,
  celebrationCard: false,
  bulkImport: false,
  specialTypes: false,
  analytics: false,
  prioritySupport: false,
};

export const PLANS: Record<PlanId, PlanDef> = {
  trial: {
    id: 'trial',
    days: 7,
    maxContacts: 15,
    maxTemplates: 2,
    popular: false,
    features: { ...BASE_OFF, manualWhatsapp: true },
  },
  monthly: {
    id: 'monthly',
    days: 30,
    maxContacts: 150,
    maxTemplates: 10,
    popular: false,
    features: { ...BASE_OFF, manualWhatsapp: true, autoTelegram: true, autoEmail: true },
  },
  quarterly: {
    id: 'quarterly',
    days: 90,
    maxContacts: 500,
    maxTemplates: 25,
    popular: true,
    features: {
      ...BASE_OFF,
      manualWhatsapp: true,
      autoTelegram: true,
      autoEmail: true,
      autoWhatsapp: true,
      bulkImport: true,
      specialTypes: true,
      prioritySupport: true,
    },
  },
  semiannual: {
    id: 'semiannual',
    days: 180,
    maxContacts: 2000,
    maxTemplates: null,
    popular: false,
    features: {
      manualWhatsapp: true,
      autoTelegram: true,
      autoEmail: true,
      autoWhatsapp: true,
      bulkImport: true,
      specialTypes: true,
      prioritySupport: true,
      coupon: true,
      celebrationCard: true,
      analytics: true,
    },
  },
  yearly: {
    id: 'yearly',
    days: 365,
    maxContacts: null,
    maxTemplates: null,
    popular: false,
    features: {
      manualWhatsapp: true,
      autoTelegram: true,
      autoEmail: true,
      autoWhatsapp: true,
      bulkImport: true,
      specialTypes: true,
      prioritySupport: true,
      coupon: true,
      celebrationCard: true,
      analytics: true,
    },
  },
};

export const PLAN_ORDER: PlanId[] = ['trial', 'monthly', 'quarterly', 'semiannual', 'yearly'];

export const CHANNELS = ['whatsapp', 'telegram', 'email'] as const;
export type ChannelId = (typeof CHANNELS)[number];

export const SPECIAL_TYPES = [
  'birthday',
  'anniversary',
  'membership',
  'vip',
  'employee',
  'student',
] as const;
export type SpecialType = (typeof SPECIAL_TYPES)[number];

export function planDef(id: string | null | undefined): PlanDef {
  return PLANS[(id as PlanId) ?? 'trial'] ?? PLANS.trial;
}

export function isFeatureAllowed(plan: PlanId, feature: keyof PlanFeatures): boolean {
  return planDef(plan).features[feature] === true;
}
