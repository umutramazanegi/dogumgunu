import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Cake,
  CalendarClock,
  Check,
  ChevronDown,
  Crown,
  Gift,
  Globe2,
  HeartHandshake,
  Layers,
  Mail,
  MessageCircle,
  MessagesSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { navigate } from '../lib/router';
import { api, type PublicSite } from '../lib/api';
import { PLANS, PLAN_ORDER, type PlanDef, type PlanId } from '../shared/plans';
import { Badge, Button, cn } from '../components/ui';

const MODULES = [
  {
    icon: MessageCircle,
    tone: 'text-emerald-600 bg-emerald-50',
    title: 'Otomatik WhatsApp',
    desc: 'Meta Cloud API, Evolution, Waha, Green-API ya da kendi webhook’unuz. Her sabah kutlamalar kendiliğinden gider.',
    tag: 'En çok kazandıran',
  },
  {
    icon: Ticket,
    tone: 'text-amber-600 bg-amber-50',
    title: 'Kupon & kampanya takibi',
    desc: 'Her mesaja özel indirim kodu ekleyin; kimin kullandığını, ne kadar ciro getirdiğini panelde görün.',
    tag: 'Ciro',
  },
  {
    icon: Star,
    tone: 'text-yellow-600 bg-yellow-50',
    title: 'Google yorum toplayıcı',
    desc: 'Memnun müşteriden tek tıkla Google yorumu isteyin. Haritada üst sıralara çıkın, yeni müşteri kazanın.',
    tag: 'Yeni müşteri',
  },
  {
    icon: UserPlus,
    tone: 'text-indigo-600 bg-indigo-50',
    title: 'Arkadaşını getir',
    desc: 'Her müşteriye özel davet kodu. Getirdiği arkadaş ilk alışverişini yapınca ikisi de kazanır.',
    tag: 'Viral büyüme',
  },
  {
    icon: Gift,
    tone: 'text-rose-600 bg-rose-50',
    title: 'Sadakat puanı',
    desc: 'Her ziyarette puan verin, puanla indirim sunun. Müşteri başka yere gitmek yerine size döner.',
    tag: 'Elde tutma',
  },
  {
    icon: RefreshCw,
    tone: 'text-sky-600 bg-sky-50',
    title: 'Geri kazanım (win-back)',
    desc: '60 gündür gelmeyen müşteriye otomatik "sizi özledik" kampanyası. Kaybedilmiş ciro geri gelir.',
    tag: 'Kurtarma',
  },
  {
    icon: MessagesSquare,
    tone: 'text-teal-600 bg-teal-50',
    title: 'Memnuniyet anketi (NPS)',
    desc: '0-10 puanlama ile hizmet kalitesini ölçün. Düşük puanlıyı hemen arayın, yüksek puanlıdan yorum isteyin.',
    tag: 'Kalite',
  },
  {
    icon: CalendarClock,
    tone: 'text-violet-600 bg-violet-50',
    title: 'Randevu hatırlatma',
    desc: 'Randevudan 24 saat önce otomatik hatırlatma. Gelmeyen (no-show) oranı belirgin düşer.',
    tag: 'Kayıp önleme',
  },
  {
    icon: Sparkles,
    tone: 'text-fuchsia-600 bg-fuchsia-50',
    title: 'Akıllı şablonlar',
    desc: '{ad_soyad}, {yas}, {isletme_adi}, {kupon_kodu}, {puan}, {referans_kodu} değişkenleriyle kişisel mesaj.',
    tag: 'Kişiselleştirme',
  },
  {
    icon: CalendarClock,
    tone: 'text-orange-600 bg-orange-50',
    title: 'Özel gün motoru',
    desc: 'Doğum günü, evlilik yıl dönümü, üyelik yıl dönümü, VIP, personel ve öğrenci kayıtları tek yerde.',
    tag: 'Otomasyon',
  },
  {
    icon: Upload,
    tone: 'text-slate-600 bg-slate-100',
    title: 'Toplu Excel/CSV',
    desc: 'Binlerce kişiyi tek tıkla yükleyin; tarih formatlarını otomatik algılar, hatalı satırı atlar.',
    tag: 'Hız',
  },
  {
    icon: BarChart3,
    tone: 'text-blue-600 bg-blue-50',
    title: 'ROI & ciro raporu',
    desc: 'Kullanılan kupon, gelen müşteri ve tamamlanan randevudan tahmini ciro etkisini tek ekranda görün.',
    tag: 'Ölçüm',
  },
];

const STEPS = [
  { n: '1', title: 'Kayıt olun', desc: 'E-posta ile 2 dakikada açılır. Kredi kartı istenmez, 7 gün ücretsiz.' },
  { n: '2', title: 'Kişileri yükleyin', desc: 'Excel/CSV ile müşterilerinizi aktarın veya tek tek ekleyin. Doğum günleri otomatik algılanır.' },
  { n: '3', title: 'Kutlama ve kampanya başlasın', desc: 'E-posta ve WhatsApp hemen hazır. Saati siz seçin, sistem her gün kendisi gönderir.' },
];

const SECTORS = [
  { icon: Cake, name: 'Kuaför & güzellik', gain: 'Doğum günü kuponu ile boş saatleri doldurun' },
  { icon: HeartHandshake, name: 'Klinik & diş', gain: 'Kontrol hatırlatması + Google yorumu' },
  { icon: TrendingUp, name: 'Spor salonu', gain: 'Üyelik yıl dönümü yenileme kampanyası' },
  { icon: Users, name: 'Eğitim & kurs', gain: 'Öğrenci doğum günü + veli NPS anketi' },
  { icon: Layers, name: 'E-ticaret', gain: 'Terk eden müşteriye win-back kuponu' },
  { icon: Crown, name: 'Otel & restoran', gain: 'VIP müşteriye özel davet ve sadakat puanı' },
];

const FAQ = [
  { q: 'Kurulum için teknik bilgi gerekiyor mu?', a: 'Hayır. E-posta ve WhatsApp hiçbir ayar yapmadan çalışır. Telegram isterseniz 2 alan doldurmanız yeterli, rehber panelin içinde.' },
  { q: 'Kupon gerçekten işe yarıyor mu?', a: 'Kupon bir teşekkür değil, geri çağırma aracıdır: müşteri doğum gününde %20 indirim aldığında geri döner. Panelde kaç kişinin kullandığını ve ne kadar ciro getirdiğini görürsünüz.' },
  { q: 'WhatsApp hesabım kapanır mı?', a: 'Varsayılan mod tek tık linkidir; ban riski yoktur. Otomatik gönderimde resmi sağlayıcıları (Meta Cloud API, Evolution, Waha, Green-API) kullanırsınız ve mesajlar arasına rastgele gecikme konur.' },
  { q: 'Verilerim güvende mi?', a: 'Her işletmenin verisi kendi alanında izole edilir. API anahtarları şifreli saklanır. Girişler e-posta OTP ve CAPTCHA ile korunur.' },
  { q: 'Kişi limitim dolarsa ne olur?', a: 'Paketinizi değiştirmek zorunda değilsiniz; aynı pakette cüzi bir ücretle ek kişi kontenjanı tanımlanır.' },
  { q: 'Yükseltme nasıl oluyor?', a: 'Panelden talep gönderirsiniz, ekibimiz sizinle iletişime geçer. Ödeme onaylandıktan sonra lisansınız anında güncellenir.' },
];

function waLink(number: string, planName: string): string {
  const text = `Merhaba, Polimersoft Doğum Günü ve Özel Gün Otomasyonu için ${planName} paketi hakkında bilgi almak ve lisans satın almak istiyorum.`;
  return `https://wa.me/${(number || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

const FEATURE_LINES: { key: keyof PlanDef['features']; label: string }[] = [
  { key: 'manualWhatsapp', label: 'Tek tık WhatsApp' },
  { key: 'autoWhatsapp', label: 'Otomatik WhatsApp API' },
  { key: 'autoTelegram', label: 'Otomatik Telegram' },
  { key: 'autoEmail', label: 'Otomatik e-posta' },
  { key: 'coupon', label: 'Kupon & kampanya takibi' },
  { key: 'reviewBoost', label: 'Google yorum toplayıcı' },
  { key: 'referral', label: 'Arkadaşını getir' },
  { key: 'loyalty', label: 'Sadakat puanı' },
  { key: 'winback', label: 'Geri kazanım kampanyası' },
  { key: 'nps', label: 'Memnuniyet anketi (NPS)' },
  { key: 'appointments', label: 'Randevu hatırlatma' },
  { key: 'bulkImport', label: 'Toplu Excel/CSV' },
  { key: 'specialTypes', label: 'Özel gün türleri' },
  { key: 'analytics', label: 'ROI & ciro raporu' },
  { key: 'prioritySupport', label: 'Öncelikli destek' },
];

function FeatureLine({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      {ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> : <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />}
      <span className={ok ? 'text-slate-700' : 'text-slate-400 line-through decoration-slate-300'}>{children}</span>
    </li>
  );
}

export function Landing() {
  const { t } = useI18n();
  const [site, setSite] = useState<PublicSite | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [customers, setCustomers] = useState(200);
  const [basket, setBasket] = useState(450);
  const [returnRate, setReturnRate] = useState(12);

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

  const roi = useMemo(() => {
    const returning = Math.round((customers * returnRate) / 100);
    const revenue = returning * basket;
    return { returning, revenue };
  }, [customers, basket, returnRate]);

  const fmt = (n: number) => new Intl.NumberFormat('tr-TR').format(n);

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <a href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Cake className="h-5 w-5" /></span>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">Polimersoft</span>
          </a>
          <nav className="hidden items-center gap-7 md:flex">
            <a href="#moduller" className="text-sm font-medium text-slate-600 hover:text-slate-900">Modüller</a>
            <a href="#nasil" className="text-sm font-medium text-slate-600 hover:text-slate-900">Nasıl çalışır</a>
            <a href="#roi" className="text-sm font-medium text-slate-600 hover:text-slate-900">Kazanç hesabı</a>
            <a href="#fiyatlar" className="text-sm font-medium text-slate-600 hover:text-slate-900">Paketler</a>
            <a href="#sss" className="text-sm font-medium text-slate-600 hover:text-slate-900">SSS</a>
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
              <Sparkles className="h-3.5 w-3.5" /> 7 gün ücretsiz · kredi kartı gerekmez
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
              Müşterinizi unutmayın.
              <span className="block text-brand-600">Cironuzu artırın.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Doğum günü, yıl dönümü ve özel günleri WhatsApp, Telegram ve e-posta ile otomatik kutlayın. Kuponla geri çağırın,
              Google yorumu toplayın, gelmeyen müşteriyi geri kazanın. Hepsi tek panelde.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button size="lg" onClick={() => navigate('/login?register=1')}>
                {t('hero.cta')} <ArrowRight className="h-4 w-4 rtl-flip" />
              </Button>
              <a href={hasWhatsapp ? waLink(whatsapp, 'Demo') : quoteLink('Demo')} target="_blank" rel="noreferrer">
                <Button size="lg" variant="secondary">
                  {hasWhatsapp ? <MessageCircle className="h-4 w-4 text-emerald-600" /> : <Mail className="h-4 w-4 text-brand-600" />}
                  {hasWhatsapp ? 'WhatsApp’tan yaz' : 'E-posta ile yaz'}
                </Button>
              </a>
            </div>
            <p className="mt-4 text-xs font-medium text-slate-500">Kurulum 2 dakika · E-posta & WhatsApp hazır · 5 dil desteği</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-brand-500" /> OTP + CAPTCHA</span>
              <span className="inline-flex items-center gap-1.5"><Globe2 className="h-4 w-4 text-brand-500" /> 5 dil</span>
              <span className="inline-flex items-center gap-1.5"><Users className="h-4 w-4 text-brand-500" /> Çoklu işletme</span>
              <span className="inline-flex items-center gap-1.5"><Star className="h-4 w-4 text-amber-500" /> Google yorum</span>
            </div>
          </div>

          {/* Live preview card */}
          <div className="relative mx-auto w-full max-w-md">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-tr from-brand-100 via-white to-emerald-50 blur-2xl" />
            <div className="relative rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white"><MessageCircle className="h-4.5 w-4.5" /></span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{site?.brand_name || 'İşletmeniz'}</p>
                    <p className="text-[11px] text-emerald-600">● çevrimiçi</p>
                  </div>
                </div>
                <Badge tone="green">Bugün, 09:00</Badge>
              </div>
              <div className="rounded-2xl rounded-tl-sm bg-slate-100 p-3.5 text-sm leading-relaxed text-slate-800">
                Merhaba Ayşe, doğum günün kutlu olsun! 🎉 Senin için %20 indirim kuponun:
                <div className="mt-2.5 rounded-xl border border-dashed border-amber-400 bg-amber-50 px-3 py-2">
                  <p className="font-mono text-sm font-bold tracking-wider text-amber-700">DOGUM20-A7F3</p>
                  <p className="mt-0.5 text-[11px] text-amber-600">Son kullanım: 31 Aralık</p>
                </div>
                <p className="mt-2 text-right text-[10px] text-slate-400">09:00 ✓✓</p>
              </div>
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-700">
                  <Check className="h-4 w-4" /> WhatsApp · Telegram · E-posta gönderildi
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-[11px] font-semibold text-brand-700">
                  <Star className="h-4 w-4" /> 2 saat sonra: Google yorum isteği
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-600">
                  <Gift className="h-4 w-4" /> Kupon kullanıldı → ciroya eklendi
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Value strip */}
      <section className="border-y border-slate-100 bg-slate-50/70">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-4 px-4 py-6 text-center sm:grid-cols-4 sm:px-6 lg:px-8">
          {[
            { k: '12', v: 'hazır modül' },
            { k: '3', v: 'mesaj kanalı' },
            { k: '%0', v: 'ek kurulum ücreti' },
            { k: '7/24', v: 'otomatik çalışma' },
          ].map((s) => (
            <div key={s.v}>
              <p className="text-2xl font-extrabold text-brand-600">{s.k}</p>
              <p className="mt-0.5 text-xs font-medium text-slate-500">{s.v}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Modules */}
      <section id="moduller" className="border-t border-slate-100 py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">Bir hatırlatıcı değil, büyüme motoru</h2>
            <p className="mt-3 text-base text-slate-600">
              Her modül tek bir amaca hizmet eder: müşteriyi geri getirmek, yorum toplamak ve ciro üretmek.
            </p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <div key={m.title} className="group relative rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:-translate-y-1 hover:shadow-lg">
                <div className="flex items-start justify-between">
                  <span className={cn('inline-flex h-11 w-11 items-center justify-center rounded-xl', m.tone)}>
                    <m.icon className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">{m.tag}</span>
                </div>
                <h3 className="mt-4 text-sm font-bold text-slate-900">{m.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{m.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="nasil" className="bg-slate-900 py-16 text-white lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Üç adımda çalışmaya başlar</h2>
            <p className="mt-3 text-sm text-slate-300">Kod yok, kurulum ekibi yok, bekleme yok.</p>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="rounded-2xl border border-white/10 bg-white/5 p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-500 text-base font-extrabold">{s.n}</span>
                <h3 className="mt-4 text-base font-bold">{s.title}</h3>
                <p className="mt-1.5 text-sm text-slate-300">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Sectors */}
      <section className="py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">Her işletmeye uyar</h2>
            <p className="mt-3 text-base text-slate-600">Sektörünüze göre en çok kazandıran kullanım şekli.</p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SECTORS.map((s) => (
              <div key={s.name} className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><s.icon className="h-5 w-5" /></span>
                <div>
                  <p className="text-sm font-bold text-slate-900">{s.name}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{s.gain}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ROI calculator */}
      <section id="roi" className="border-y border-slate-100 bg-brand-50/40 py-16 lg:py-24">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8">
          <div>
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">Ne kadar kazandıracağını hesaplayın</h2>
            <p className="mt-3 text-base text-slate-600">
              Doğum günü kuponu geri gelen müşterinin yalnızca bir kısmı kuponu kullanır. Muhafazakâr bir oranla bile aylık etkiyi görün.
            </p>
            <div className="mt-8 space-y-6">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-700">Müşteri sayınız</span>
                  <span className="font-bold text-brand-700">{fmt(customers)}</span>
                </div>
                <input type="range" min={50} max={2000} step={50} value={customers} onChange={(e) => setCustomers(Number(e.target.value))} className="w-full accent-brand-600" />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-700">Ortalama sepet (₺)</span>
                  <span className="font-bold text-brand-700">{fmt(basket)} ₺</span>
                </div>
                <input type="range" min={100} max={5000} step={50} value={basket} onChange={(e) => setBasket(Number(e.target.value))} className="w-full accent-brand-600" />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-700">Kuponla geri dönme oranı</span>
                  <span className="font-bold text-brand-700">%{returnRate}</span>
                </div>
                <input type="range" min={2} max={40} step={1} value={returnRate} onChange={(e) => setReturnRate(Number(e.target.value))} className="w-full accent-brand-600" />
              </div>
            </div>
          </div>
          <div className="rounded-3xl border border-brand-200 bg-white p-6 shadow-lg sm:p-8">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Aylık tahmini etki</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl bg-brand-50 p-4">
                <p className="text-xs text-slate-600">Geri dönen müşteri</p>
                <p className="mt-1 text-2xl font-extrabold text-brand-700">{fmt(roi.returning)}</p>
              </div>
              <div className="rounded-2xl bg-emerald-50 p-4">
                <p className="text-xs text-slate-600">Ek ciro</p>
                <p className="mt-1 text-2xl font-extrabold text-emerald-700">{fmt(roi.revenue)} ₺</p>
              </div>
            </div>
            <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
              Yıllık tahmini katkı: <b className="text-slate-900">{fmt(roi.revenue * 12)} ₺</b>. Bu hesap yalnızca doğum günü kuponunu
              içerir; yorum toplama, win-back ve referans modülleri bunun üzerine eklenir.
            </div>
            <Button full size="lg" className="mt-5" onClick={() => navigate('/login?register=1')}>
              Ücretsiz deneyin <ArrowRight className="h-4 w-4 rtl-flip" />
            </Button>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="fiyatlar" className="py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">Paketler</h2>
            <p className="mt-3 text-base text-slate-600">Dilediğiniz zaman yükseltin. Kişi limiti dolunca aynı pakette cüzi ücretle ek kontenjan alın.</p>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
            {PLAN_ORDER.map((id: PlanId) => {
              const p = PLANS[id];
              const price = prices[id];
              return (
                <div key={id} className={cn('relative flex flex-col rounded-2xl border bg-white p-5', p.popular ? 'border-brand-400 shadow-xl ring-2 ring-brand-100' : 'border-slate-200 shadow-sm')}>
                  {p.popular && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-brand-600 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                      En popüler
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    {id === 'yearly' ? <Crown className="h-4 w-4 text-amber-500" /> : <Cake className="h-4 w-4 text-brand-500" />}
                    <h3 className="text-sm font-bold text-slate-900">{t(`plan.${id}`)}</h3>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{p.days} gün</p>
                  <div className="mt-3 text-2xl font-extrabold text-slate-900">
                    {price ? price : <span className="text-base font-semibold text-slate-400">Fiyat için yazın</span>}
                  </div>
                  <div className="mt-3 space-y-1 border-y border-slate-100 py-3 text-xs">
                    <p className="flex justify-between"><span className="text-slate-500">Kişi</span><span className="font-bold text-slate-800">{p.maxContacts ?? 'Sınırsız'}</span></p>
                    <p className="flex justify-between"><span className="text-slate-500">Şablon</span><span className="font-bold text-slate-800">{p.maxTemplates ?? 'Sınırsız'}</span></p>
                  </div>
                  <ul className="mt-3 flex-1 space-y-1.5">
                    {FEATURE_LINES.map((f) => (
                      <FeatureLine key={f.key} ok={p.features[f.key]}>{f.label}</FeatureLine>
                    ))}
                  </ul>
                  <a href={hasWhatsapp ? waLink(whatsapp, t(`plan.${id}`)) : quoteLink(t(`plan.${id}`))} target="_blank" rel="noreferrer" className="mt-4">
                    <Button full size="sm" variant={p.popular ? 'primary' : 'secondary'}>
                      {hasWhatsapp ? <MessageCircle className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                      {hasWhatsapp ? 'WhatsApp’tan al' : 'Teklif al'}
                    </Button>
                  </a>
                </div>
              );
            })}
          </div>
          <div className="mx-auto mt-8 max-w-3xl rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-xs leading-relaxed text-slate-600">
            <strong className="text-slate-900">Ön Bilgilendirme:</strong> Paket fiyatlarına KDV dahildir; fiyatlar TL cinsindendir. Hizmet dijitaldir, ödeme onaylandığında lisans hesabınıza elektronik olarak tanımlanır. 6502 sayılı Kanun m.15/1-ğ uyarınca dijital hizmetin ifasına başlandığı anda cayma hakkı kullanılamaz; ifaya başlanmamışsa 14 gün içinde iade edilir. Abonelik süre sonunda otomatik yenilenmez; talebiniz üzerine uzatılır. Ayrıntılar için{' '}
            <a href="/kvkk" className="font-semibold text-brand-700 underline underline-offset-2">KVKK ve Ön Bilgilendirme</a> metnine bakın.
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="guvenlik" className="border-t border-slate-100 bg-slate-900 py-16 text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight">Güvenlik ciddiye alınır</h2>
              <p className="mt-3 max-w-lg text-sm text-slate-300">
                Şifreler, API anahtarları ve müşteri verileri için katmanlı koruma. Her işletmenin verisi ayrı tutulur; biri diğerinin kaydına erişemez.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {['E-posta OTP doğrulama', 'CAPTCHA koruması', 'Şifreli API anahtarları', 'İşletme bazlı veri izolasyonu'].map((x) => (
                <div key={x} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" /> {x}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="sss" className="py-16 lg:py-24">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">Sık sorulan sorular</h2>
          </div>
          <div className="mt-10 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {FAQ.map((f, i) => (
              <div key={f.q}>
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left">
                  <span className="text-sm font-semibold text-slate-900">{f.q}</span>
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', openFaq === i && 'rotate-180')} />
                </button>
                {openFaq === i && <p className="px-5 pb-4 text-sm leading-relaxed text-slate-600">{f.a}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-brand-600 py-14">
        <div className="mx-auto max-w-4xl px-4 text-center">
          <h2 className="text-2xl font-extrabold text-white sm:text-3xl">Bugün başlayın, ilk kutlamayı yarın gönderin</h2>
          <p className="mt-2 text-sm text-brand-100">7 gün ücretsiz · Kredi kartı gerekmez · Kurulum 2 dakika</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button size="lg" variant="secondary" onClick={() => navigate('/login?register=1')}>Ücretsiz deneyin</Button>
            <a href={hasWhatsapp ? waLink(whatsapp, 'Demo') : quoteLink('Demo')} target="_blank" rel="noreferrer">
              <Button size="lg" className="bg-white/10 text-white hover:bg-white/20">
                {hasWhatsapp ? <MessageCircle className="h-4 w-4" /> : <Mail className="h-4 w-4" />} Bize ulaşın
              </Button>
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
            <div className="sm:col-span-2 lg:col-span-4">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Cake className="h-5 w-5" /></span>
                <span className="text-lg font-extrabold tracking-tight text-slate-900">Polimersoft</span>
              </div>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600">
                {site?.about_text || 'İşletmelerin müşteri sadakatini güçlendiren çok kanallı özel gün ve pazarlama otomasyonu.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600"><ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> KVKK uyumlu</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600"><Globe2 className="h-3.5 w-3.5 text-brand-500" /> 5 dil</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600"><Send className="h-3.5 w-3.5 text-emerald-500" /> Otomatik gönderim</span>
              </div>
            </div>
            <div className="lg:col-span-2">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900">Ürün</p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li><a className="hover:text-brand-600" href="#moduller">Modüller</a></li>
                <li><a className="hover:text-brand-600" href="#nasil">Nasıl çalışır</a></li>
                <li><a className="hover:text-brand-600" href="#roi">Kazanç hesabı</a></li>
                <li><a className="hover:text-brand-600" href="#fiyatlar">Paketler</a></li>
                <li><button className="hover:text-brand-600" onClick={() => navigate('/login?register=1')}>Ücretsiz deneyin</button></li>
              </ul>
            </div>
            <div className="lg:col-span-3">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900">Yasal</p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li><a className="hover:text-brand-600" href="/kvkk">KVKK Aydınlatma</a></li>
                <li><a className="hover:text-brand-600" href="/cerez-politikasi">Çerez Politikası</a></li>
                <li><a className="hover:text-brand-600" href="/gizlilik-politikasi">Gizlilik Politikası</a></li>
                <li><a className="hover:text-brand-600" href="/kullanim-kosullari">Kullanım Koşulları</a></li>
              </ul>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900">İletişim</p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" /><a className="hover:text-brand-600" href={`mailto:${supportEmail}`}>{supportEmail}</a></li>
                {hasWhatsapp && <li className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-emerald-500" /><a className="hover:text-emerald-600" href={waLink(whatsapp, 'Destek')} target="_blank" rel="noreferrer">WhatsApp destek</a></li>}
                <li className="flex items-center gap-2"><RefreshCw className="h-4 w-4 text-slate-400" /><span>Hafta içi 09:00–18:00 (GMT+3)</span></li>
              </ul>
              {!hasWhatsapp && (
                <a href={quoteLink('Bilgi')} className="mt-4 inline-block">
                  <Button size="sm" variant="secondary"><Mail className="h-3.5 w-3.5" /> Teklif al</Button>
                </a>
              )}
            </div>
          </div>
          <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-slate-200 pt-6 text-[11px] text-slate-500 sm:flex-row">
            <p>© {new Date().getFullYear()} Polimersoft. Tüm hakları saklıdır.</p>
            <div className="flex items-center gap-4">
              <a className="hover:text-brand-600" href="/kvkk">KVKK</a>
              <a className="hover:text-brand-600" href="/kullanim-kosullari">Koşullar</a>
            </div>
          </div>
          <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-500">
            Polimersoft · Gaziosmanpaşa, İstanbul · +90 543 507 33 42 · info@polimersoft.com
          </p>
        </div>
      </footer>

      {/* Sticky mobile CTA */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        <Button full onClick={() => navigate('/login?register=1')}>7 gün ücretsiz başla <ArrowRight className="h-4 w-4 rtl-flip" /></Button>
      </div>
      <div className="h-16 sm:hidden" />

      {/* Floating support */}
      {hasWhatsapp && (
        <a
          href={waLink(whatsapp, 'Destek')}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-24 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition-transform hover:scale-105 sm:bottom-6"
          aria-label="WhatsApp destek"
        >
          <MessageCircle className="h-7 w-7" />
        </a>
      )}
    </div>
  );
}
