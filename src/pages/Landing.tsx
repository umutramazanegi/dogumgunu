import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Cake,
  Check,
  Crown,
  Globe2,
  Layers,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket,
  Upload,
  Users,
  X,
  CalendarHeart,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { navigate } from '../lib/router';
import { api, type PublicSite } from '../lib/api';
import { PLANS, PLAN_ORDER, type PlanDef, type PlanId } from '../shared/plans';
import { Badge, Button, cn } from '../components/ui';

const MODULES = [
  { icon: MessageCircle, tone: 'text-emerald-600 bg-emerald-50', t: 'm1.t', d: 'm1.d' },
  { icon: Send, tone: 'text-sky-600 bg-sky-50', t: 'm2.t', d: 'm2.d' },
  { icon: Ticket, tone: 'text-amber-600 bg-amber-50', t: 'm3.t', d: 'm3.d' },
  { icon: Sparkles, tone: 'text-violet-600 bg-violet-50', t: 'm4.t', d: 'm4.d' },
  { icon: CalendarHeart, tone: 'text-rose-600 bg-rose-50', t: 'm5.t', d: 'm5.d' },
  { icon: Upload, tone: 'text-indigo-600 bg-indigo-50', t: 'm6.t', d: 'm6.d' },
  { icon: BarChart3, tone: 'text-teal-600 bg-teal-50', t: 'm7.t', d: 'm7.d' },
  { icon: Layers, tone: 'text-slate-600 bg-slate-100', t: 'm8.t', d: 'm8.d' },
];

function waLink(number: string, planName: string): string {
  const text = `Merhaba, Polimersoft Doğum Günü ve Özel Gün Otomasyonu için ${planName} paketi hakkında bilgi almak ve lisans satın almak istiyorum.`;
  return `https://wa.me/${(number || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

function FeatureLine({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      {ok ? (
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      ) : (
        <X className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
      )}
      <span className={ok ? 'text-slate-700' : 'text-slate-400'}>{children}</span>
    </li>
  );
}

function planFeatures(plan: PlanDef): { key: string; ok: boolean }[] {
  const f = plan.features;
  return [
    { key: 'feat.manualWa', ok: f.manualWhatsapp },
    { key: 'feat.autoWa', ok: f.autoWhatsapp },
    { key: 'feat.autoTg', ok: f.autoTelegram },
    { key: 'feat.autoEmail', ok: f.autoEmail },
    { key: 'feat.coupon', ok: f.coupon },
    { key: 'feat.card', ok: f.celebrationCard },
    { key: 'feat.import', ok: f.bulkImport },
    { key: 'feat.special', ok: f.specialTypes },
    { key: 'feat.analytics', ok: f.analytics },
    { key: 'feat.support', ok: f.prioritySupport },
  ];
}

export function Landing() {
  const { t } = useI18n();
  const [site, setSite] = useState<PublicSite | null>(null);

  useEffect(() => {
    api.get<PublicSite>('/public/site').then(setSite).catch(() => setSite(null));
    document.title = 'Polimersoft · Doğum Günü ve Özel Gün Otomasyonu';
  }, []);

  const whatsapp = site?.whatsapp_number || '';
  const hasWhatsapp = /\d{6,}/.test(whatsapp);
  const supportEmail = site?.support_email || 'info@polimersoft.com';
  const prices = site?.plan_prices || {};
  const quoteLink = (planName: string) =>
    `mailto:${supportEmail}?subject=${encodeURIComponent(`Polimersoft ${planName} paketi hakkında bilgi`)}`;

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <a href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
              <Cake className="h-5 w-5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">
              Polimersoft
            </span>
          </a>
          <nav className="hidden items-center gap-7 md:flex">
            <a href="#modules" className="text-sm font-medium text-slate-600 hover:text-slate-900">{t('nav.modules')}</a>
            <a href="#pricing" className="text-sm font-medium text-slate-600 hover:text-slate-900">{t('nav.pricing')}</a>
            <a href="#security" className="text-sm font-medium text-slate-600 hover:text-slate-900">{t('nav.features')}</a>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>{t('nav.login')}</Button>
            <Button size="sm" onClick={() => navigate('/login?register=1')}>{t('nav.start')}</Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="grid-dots absolute inset-0 opacity-60" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8 lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <Sparkles className="h-3.5 w-3.5" /> {t('hero.badge')}
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
              {t('hero.title1')}
              <span className="block text-brand-600">{t('hero.title2')}</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">{t('hero.subtitle')}</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button size="lg" onClick={() => navigate('/login?register=1')}>
                {t('hero.cta')} <ArrowRight className="h-4 w-4 rtl-flip" />
              </Button>
              <a href={hasWhatsapp ? waLink(whatsapp, 'Deneme') : quoteLink('Deneme')} target="_blank" rel="noreferrer">
                <Button size="lg" variant="secondary">
                  {hasWhatsapp ? <MessageCircle className="h-4 w-4 text-emerald-600" /> : <Mail className="h-4 w-4 text-brand-600" />}
                  {hasWhatsapp ? t('hero.cta2') : 'E-posta ile yaz'}
                </Button>
              </a>
            </div>
            <p className="mt-4 text-xs font-medium text-slate-500">{t('hero.note')}</p>
            <div className="mt-8 flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-brand-500" /> OTP + CAPTCHA</span>
              <span className="inline-flex items-center gap-1.5"><Globe2 className="h-4 w-4 text-brand-500" /> 5 dil</span>
              <span className="inline-flex items-center gap-1.5"><Users className="h-4 w-4 text-brand-500" /> Çoklu işletme</span>
            </div>
          </div>

          {/* Live preview card */}
          <div className="relative mx-auto w-full max-w-md">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-tr from-brand-100 via-white to-emerald-50 blur-2xl" />
            <div className="relative rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <MessageCircle className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{site?.brand_name || 'İşletmeniz'}</p>
                    <p className="text-[11px] text-emerald-600">● çevrimiçi</p>
                  </div>
                </div>
                <Badge tone="green">{t('preview.chat')}</Badge>
              </div>
              <div className="rounded-2xl rounded-tl-sm bg-slate-100 p-3.5 text-sm leading-relaxed text-slate-800">
                {t('preview.msg')}
                <div className="mt-2.5 rounded-xl border border-dashed border-amber-400 bg-amber-50 px-3 py-2">
                  <p className="font-mono text-sm font-bold tracking-wider text-amber-700">{t('preview.coupon')}</p>
                  <p className="mt-0.5 text-[11px] text-amber-600">{t('preview.couponNote')}</p>
                </div>
                <p className="mt-2 text-right text-[10px] text-slate-400">09:00 ✓✓</p>
              </div>
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-700">
                <Check className="h-4 w-4" /> WhatsApp · Telegram · E-posta otomatik gönderildi
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Modules */}
      <section id="modules" className="border-t border-slate-100 bg-slate-50 py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{t('modules.title')}</h2>
            <p className="mt-3 text-base text-slate-600">{t('modules.sub')}</p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((m) => (
              <div key={m.t} className="group rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:-translate-y-1 hover:shadow-lg">
                <span className={cn('inline-flex h-11 w-11 items-center justify-center rounded-xl', m.tone)}>
                  <m.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-sm font-bold text-slate-900">{t(m.t)}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{t(m.d)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{t('pricing.title')}</h2>
            <p className="mt-3 text-base text-slate-600">{t('pricing.sub')}</p>
            <p className="mx-auto mt-2 max-w-xl text-xs text-slate-500">
              Kişi limitiniz dolduğunda paketinizi değiştirmek zorunda değilsiniz: aynı pakette cüzi bir ücretle ek kişi kontenjanı tanımlanır.
            </p>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
            {PLAN_ORDER.map((id: PlanId) => {
              const p = PLANS[id];
              const price = prices[id];
              return (
                <div
                  key={id}
                  className={cn(
                    'relative flex flex-col rounded-2xl border bg-white p-5',
                    p.popular ? 'border-brand-400 shadow-xl ring-2 ring-brand-100' : 'border-slate-200 shadow-sm',
                  )}
                >
                  {p.popular && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-brand-600 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                      {t('pricing.popular')}
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    {id === 'yearly' ? <Crown className="h-4 w-4 text-amber-500" /> : <Cake className="h-4 w-4 text-brand-500" />}
                    <h3 className="text-sm font-bold text-slate-900">{t(`plan.${id}`)}</h3>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{p.days} {t('pricing.day')}</p>
                  <div className="mt-3 text-2xl font-extrabold text-slate-900">
                    {price ? price : <span className="text-base font-semibold text-slate-400">{t('pricing.ask')}</span>}
                  </div>
                  <div className="mt-3 space-y-1 border-y border-slate-100 py-3 text-xs">
                    <p className="flex justify-between"><span className="text-slate-500">{t('feat.contacts')}</span><span className="font-bold text-slate-800">{p.maxContacts ?? t('feat.unlimited')}</span></p>
                    <p className="flex justify-between"><span className="text-slate-500">{t('feat.templates')}</span><span className="font-bold text-slate-800">{p.maxTemplates ?? t('feat.unlimited')}</span></p>
                  </div>
                  <ul className="mt-3 flex-1 space-y-1.5">
                    {planFeatures(p).map((f) => (
                      <FeatureLine key={f.key} ok={f.ok}>{t(f.key)}</FeatureLine>
                    ))}
                  </ul>
                  <a href={hasWhatsapp ? waLink(whatsapp, t(`plan.${id}`)) : quoteLink(t(`plan.${id}`))} target="_blank" rel="noreferrer" className="mt-4">
                    <Button full size="sm" variant={p.popular ? 'primary' : 'secondary'}>
                      {hasWhatsapp ? <MessageCircle className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                      {hasWhatsapp ? t('pricing.cta') : t('pricing.contactOnly')}
                    </Button>
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className="border-t border-slate-100 bg-slate-900 py-16 text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight">{t('security.title')}</h2>
              <p className="mt-3 max-w-lg text-sm text-slate-300">
                Şifreler, API anahtarları ve kişisel veriler için katmanlı koruma. Her işletmenin verisi ayrı tutulur; bir işletme diğerinin kaydına erişemez.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {['security.d1', 'security.d2', 'security.d3', 'security.d4'].map((k) => (
                <div key={k} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" /> {t(k)}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
            {/* Brand + description + badges */}
            <div className="sm:col-span-2 lg:col-span-4">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Cake className="h-5 w-5" /></span>
                <span className="text-lg font-extrabold tracking-tight text-slate-900">Polimersoft</span>
              </div>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600">
                {site?.about_text || 'İşletmelerin müşteri sadakatini güçlendiren çok kanallı özel gün otomasyonu.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> KVKK uyumlu
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  <Globe2 className="h-3.5 w-3.5 text-brand-500" /> 5 dil
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-500" /> Otomatik gönderim
                </span>
              </div>
            </div>

            {/* Product */}
            <div className="lg:col-span-2">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900">{t('footer.product')}</p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li><a className="hover:text-brand-600" href="#modules">{t('nav.modules')}</a></li>
                <li><a className="hover:text-brand-600" href="#pricing">{t('nav.pricing')}</a></li>
                <li><a className="hover:text-brand-600" href="#security">{t('nav.features')}</a></li>
                <li><button className="hover:text-brand-600" onClick={() => navigate('/login?register=1')}>{t('hero.cta')}</button></li>
              </ul>
            </div>

            {/* Legal */}
            <div className="lg:col-span-3">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900">{t('footer.legal')}</p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li><a className="hover:text-brand-600" href="/kvkk">{t('footer.kvkk')}</a></li>
                <li><a className="hover:text-brand-600" href="/cerez-politikasi">{t('footer.cookie')}</a></li>
                <li><a className="hover:text-brand-600" href="/gizlilik-politikasi">{t('footer.privacy')}</a></li>
                <li><a className="hover:text-brand-600" href="/kullanim-kosullari">{t('footer.terms')}</a></li>
              </ul>
            </div>

            {/* Contact */}
            <div className="sm:col-span-2 lg:col-span-3">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900">{t('footer.contact')}</p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-slate-400" />
                  <a className="hover:text-brand-600" href={`mailto:${supportEmail}`}>{supportEmail}</a>
                </li>
                {hasWhatsapp && (
                  <li className="flex items-center gap-2">
                    <MessageCircle className="h-4 w-4 text-emerald-500" />
                    <a className="hover:text-emerald-600" href={waLink(whatsapp, 'Destek')} target="_blank" rel="noreferrer">WhatsApp destek</a>
                  </li>
                )}
                <li className="flex items-center gap-2">
                  <RefreshCw className="h-4 w-4 text-slate-400" />
                  <span>Hafta içi 09:00–18:00 (GMT+3)</span>
                </li>
              </ul>
              {!hasWhatsapp && (
                <a href={quoteLink('Bilgi')} className="mt-4 inline-block">
                  <Button size="sm" variant="secondary"><Mail className="h-3.5 w-3.5" /> Teklif al</Button>
                </a>
              )}
            </div>
          </div>

          <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-slate-200 pt-6 text-[11px] text-slate-500 sm:flex-row">
            <p>© {new Date().getFullYear()} Polimersoft. {t('footer.rights')}</p>
            <div className="flex items-center gap-4">
              <a className="hover:text-brand-600" href="/kvkk">{t('footer.kvkk')}</a>
              <a className="hover:text-brand-600" href="/kullanim-kosullari">{t('footer.terms')}</a>
            </div>
          </div>
        </div>
      </footer>

      {/* Fixed WhatsApp support */}
      {hasWhatsapp && (
        <a
          href={waLink(whatsapp, 'Destek')}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition-transform hover:scale-105"
          aria-label="WhatsApp destek"
        >
          <MessageCircle className="h-7 w-7" />
        </a>
      )}
    </div>
  );
}
