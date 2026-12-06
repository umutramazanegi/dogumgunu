import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  Gift,
  MessageCircle,
  RefreshCw,
  Star,
  Ticket,
  UserPlus,
} from 'lucide-react';
import { api, type Contact, type Me } from '../lib/api';
import { Badge, Button, Card, Input, Label, Select, cn } from '../components/ui';

type Notify = (m: string, type?: 'ok' | 'err') => void;

interface CouponPerf {
  id: string;
  code: string;
  discount: string | null;
  expires_at: string | null;
  used_count: number;
  max_uses: number | null;
  is_active: number;
  redemptions: number;
  revenue: number;
}

interface Roi {
  avg_basket: number;
  coupon_redemptions: number;
  coupon_revenue: number;
  review_clicks: number;
  referrals_rewarded: number;
  appointments_completed: number;
  nps_responses: number;
  nps_score: number | null;
  messages_sent: number;
  estimated_revenue: number;
}

interface GrowthSettings {
  name?: string;
  google_review_url?: string | null;
  avg_basket?: number;
  referral_reward?: string | null;
}

const SEGMENTS = [
  { id: 'all', label: 'Tüm kişiler' },
  { id: 'birthday_month', label: 'Bu ay doğanlar' },
  { id: 'silent_60', label: '60 gündür gelmeyenler' },
  { id: 'vip', label: 'VIP (100+ puan)' },
  { id: 'has_phone', label: 'Telefonu olanlar' },
  { id: 'has_email', label: 'E-postası olanlar' },
];

export function GrowthPanel({ me, contacts, notify }: { me: Me | null; contacts: Contact[]; notify: Notify }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [roi, setRoi] = useState<Roi | null>(null);
  const [coupons, setCoupons] = useState<CouponPerf[]>([]);
  const [settings, setSettings] = useState<GrowthSettings>({});
  const [loyalty, setLoyalty] = useState<{ id: string; full_name: string; points: number; referral_code: string | null }[]>([]);
  const [referrals, setReferrals] = useState<{ referrals: { id: string; status: string; code: string; referrer_name?: string; created_at: string }[]; top: { full_name: string; referral_code: string; invited: number }[] }>({ referrals: [], top: [] });
  const [appointments, setAppointments] = useState<{ id: string; full_name?: string; title?: string; starts_at: string; status: string }[]>([]);
  const [nps, setNps] = useState<{ responses: { id: string; full_name?: string; score: number | null; comment: string | null; created_at: string }[]; avg_score: number | null; answered: number }>({ responses: [], avg_score: null, answered: 0 });
  const [segment, setSegment] = useState('all');
  const [campaignMsg, setCampaignMsg] = useState('{hitap}, sizi özledik! Bir sonraki alışverişinizde geçerli %15 indirim: {kupon_kodu}. — {isletme_adi}');
  const [campaignChannel, setCampaignChannel] = useState('whatsapp');
  const [apptContact, setApptContact] = useState('');
  const [apptDate, setApptDate] = useState('');
  const [pointContact, setPointContact] = useState('');
  const [pointDelta, setPointDelta] = useState('10');

  const features = me?.features;
  const f = (k: string) => Boolean(features ? (features as unknown as Record<string, boolean>)[k] : false);

  const load = useCallback(async () => {
    const tasks: Promise<void>[] = [];
    tasks.push(api.get<GrowthSettings>('/tenant/growth-settings').then(setSettings).catch(() => {}));
    tasks.push(api.get<CouponPerf[]>('/coupons/performance').then(setCoupons).catch(() => {}));
    tasks.push(api.get<{ contacts: typeof loyalty }>('/loyalty').then((r) => setLoyalty(r.contacts)).catch(() => {}));
    tasks.push(api.get<typeof referrals>('/referrals').then(setReferrals).catch(() => {}));
    tasks.push(api.get<typeof appointments>('/appointments').then(setAppointments).catch(() => {}));
    tasks.push(api.get<typeof nps>('/nps').then(setNps).catch(() => {}));
    tasks.push(api.get<Roi>('/roi').then(setRoi).catch(() => setRoi(null)));
    await Promise.all(tasks);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const guard = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const saveSettings = () =>
    guard('settings', async () => {
      await api.put('/tenant/growth-settings', settings);
      notify('Ayarlar kaydedildi.');
    });

  const redeemCoupon = (id: string, code: string) =>
    guard(`redeem-${id}`, async () => {
      const amount = Number(prompt(`${code} kullanıldı. Tutar (₺):`, String(settings.avg_basket || 0)) || 0);
      await api.post(`/coupons/${id}/redeem`, { amount });
      notify('Kupon kullanımı kaydedildi, ciroya eklendi.');
    });

  const sendReviews = () =>
    guard('reviews', async () => {
      const r = await api.post<{ sent: number }>('/reviews/send', { segment });
      notify(`Google yorum isteği gönderildi: ${r.sent}`);
    });

  const sendNps = () =>
    guard('nps', async () => {
      const r = await api.post<{ sent: number }>('/nps/send', { segment });
      notify(`Anket gönderildi: ${r.sent}`);
    });

  const addPoints = () =>
    guard('points', async () => {
      if (!pointContact) throw new Error('Kişi seçin.');
      await api.post('/loyalty/points', { contact_id: pointContact, delta: Number(pointDelta) || 0 });
      notify('Puan güncellendi.');
    });

  const addAppointment = () =>
    guard('appt', async () => {
      if (!apptContact || !apptDate) throw new Error('Kişi ve tarih gerekli.');
      await api.post('/appointments', { contact_id: apptContact, starts_at: new Date(apptDate).toISOString(), title: 'Randevu' });
      notify('Randevu eklendi.');
    });

  const runCampaign = (kind: string) =>
    guard(`camp-${kind}`, async () => {
      const r = await api.post<{ sent: number; targeted: number }>('/campaigns', {
        kind,
        channel: campaignChannel,
        segment,
        message: campaignMsg,
        name: kind === 'winback' ? 'Geri kazanım' : 'Kampanya',
      });
      notify(`${r.sent} / ${r.targeted} kişiye gönderildi.`);
    });

  const money = (n: number) => `${new Intl.NumberFormat('tr-TR').format(Math.round(n))} ₺`;

  return (
    <div className="space-y-5 fade-in">
      {/* ROI */}
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><BarChart3 className="h-4 w-4 text-brand-600" /> Ciro etkisi</h2>
          {!f('analytics') && <Badge tone="amber">6 aylık ve üzeri paketlerde</Badge>}
        </div>
        {roi ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { l: 'Tahmini ciro', v: money(roi.estimated_revenue), tone: 'bg-emerald-50 text-emerald-700' },
                { l: 'Kupon kullanımı', v: String(roi.coupon_redemptions), tone: 'bg-amber-50 text-amber-700' },
                { l: 'Gönderilen mesaj', v: String(roi.messages_sent), tone: 'bg-brand-50 text-brand-700' },
                { l: 'NPS', v: roi.nps_score !== null ? `${roi.nps_score}/10` : '—', tone: 'bg-slate-100 text-slate-700' },
              ].map((x) => (
                <div key={x.l} className={cn('rounded-xl p-3', x.tone)}>
                  <p className="text-[11px] opacity-80">{x.l}</p>
                  <p className="mt-0.5 text-lg font-extrabold">{x.v}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-slate-500">
              Google yorum tıklaması: {roi.review_clicks} · Kazanılan referans: {roi.referrals_rewarded} · Tamamlanan randevu: {roi.appointments_completed}
            </p>
          </>
        ) : (
          <p className="mt-3 text-xs text-slate-500">Analiz paketinizde kapalı. Yine de kupon ve gönderim verileriniz aşağıda.</p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Google yorum bağlantınız</Label>
            <Input value={settings.google_review_url || ''} onChange={(e) => setSettings({ ...settings, google_review_url: e.target.value })} placeholder="https://g.page/r/.../review" />
          </div>
          <div>
            <Label>Ortalama sepet (₺) — ciro hesabı için</Label>
            <Input type="number" value={String(settings.avg_basket ?? 0)} onChange={(e) => setSettings({ ...settings, avg_basket: Number(e.target.value) })} />
          </div>
        </div>
        <Button size="sm" className="mt-3" onClick={saveSettings} disabled={busy === 'settings'}>Kaydet</Button>
      </Card>

      {/* Segment seçimi (ortak) */}
      <Card className="p-4">
        <Label>Hedef kitle</Label>
        <Select value={segment} onChange={(e) => setSegment(e.target.value)}>
          {SEGMENTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </Select>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Google yorum */}
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Star className="h-4 w-4 text-amber-500" /> Google yorum toplama</h3>
          <p className="mt-1 text-xs text-slate-500">Seçili kitleye tek tıkla yorum isteği gönderin. Müşteri linke dokununca Google yorum sayfanız açılır.</p>
          <Button className="mt-3" size="sm" onClick={sendReviews} disabled={busy === 'reviews' || !f('reviewBoost')}>
            {busy === 'reviews' ? 'Gönderiliyor…' : 'Yorum isteği gönder'}
          </Button>
          {!f('reviewBoost') && <p className="mt-2 text-[11px] text-amber-700">Aylık ve üzeri paketlerde açık.</p>}
        </Card>

        {/* NPS */}
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><MessageCircle className="h-4 w-4 text-teal-600" /> Memnuniyet anketi (NPS)</h3>
          <p className="mt-1 text-xs text-slate-500">Ortalama puan: <b>{nps.avg_score ?? '—'}</b> · Yanıt: {nps.answered}</p>
          <Button className="mt-3" size="sm" onClick={sendNps} disabled={busy === 'nps' || !f('nps')}>
            {busy === 'nps' ? 'Gönderiliyor…' : 'Anket gönder'}
          </Button>
          {!f('nps') && <p className="mt-2 text-[11px] text-amber-700">Aylık ve üzeri paketlerde açık.</p>}
        </Card>

        {/* Kupon takibi */}
        <Card className="p-5 lg:col-span-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Ticket className="h-4 w-4 text-amber-600" /> Kupon performansı</h3>
          <p className="mt-1 text-xs text-slate-500">Kupon anlamsız değil: kimin kullandığını ve ne kadar ciro getirdiğini burada görürsünüz. Mesaj gönderildikten sonra müşteri kuponu kullanınca “Kullanıldı”ya basın.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-400">
                <tr><th className="py-2">Kod</th><th className="py-2">İndirim</th><th className="py-2">Kullanım</th><th className="py-2">Ciro</th><th className="py-2"></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {coupons.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-xs text-slate-500">Henüz kupon yok. Kuponlar sekmesinden üretin.</td></tr>}
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 font-mono font-bold text-amber-700">{c.code}</td>
                    <td className="py-2 text-slate-600">{c.discount || '—'}</td>
                    <td className="py-2 text-slate-600">{c.used_count}{c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                    <td className="py-2 font-semibold text-emerald-700">{money(c.revenue)}</td>
                    <td className="py-2 text-right">
                      <Button size="sm" variant="secondary" onClick={() => redeemCoupon(c.id, c.code)} disabled={busy === `redeem-${c.id}`}>Kullanıldı</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Sadakat */}
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Gift className="h-4 w-4 text-rose-600" /> Sadakat puanı</h3>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[160px] flex-1">
              <Label>Kişi</Label>
              <Select value={pointContact} onChange={(e) => setPointContact(e.target.value)}>
                <option value="">Seçin…</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </Select>
            </div>
            <div className="w-24">
              <Label>Puan</Label>
              <Input type="number" value={pointDelta} onChange={(e) => setPointDelta(e.target.value)} />
            </div>
            <Button size="sm" onClick={addPoints} disabled={busy === 'points' || !f('loyalty')}>Ekle</Button>
          </div>
          {!f('loyalty') && <p className="mt-2 text-[11px] text-amber-700">3 aylık ve üzeri paketlerde açık.</p>}
          <div className="mt-3 max-h-40 overflow-y-auto text-xs">
            {[...loyalty].sort((a, b) => b.points - a.points).slice(0, 10).map((l) => (
              <div key={l.id} className="flex items-center justify-between border-b border-slate-50 py-1.5">
                <span className="text-slate-700">{l.full_name}</span>
                <span className="font-bold text-rose-600">{l.points} puan</span>
              </div>
            ))}
            {loyalty.length === 0 && <p className="text-slate-500">Henüz puan yok.</p>}
          </div>
        </Card>

        {/* Referans */}
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><UserPlus className="h-4 w-4 text-indigo-600" /> Arkadaşını getir</h3>
          <p className="mt-1 text-xs text-slate-500">Her kişinin davet kodu otomatik oluşur.</p>
          {!f('referral') && <p className="mt-2 text-[11px] text-amber-700">6 aylık ve üzeri paketlerde açık.</p>}
          <div className="mt-3 max-h-40 overflow-y-auto text-xs">
            {referrals.top.length === 0 && <p className="text-slate-500">Henüz davet yok.</p>}
            {referrals.top.map((r, i) => (
              <div key={r.referral_code + i} className="flex items-center justify-between border-b border-slate-50 py-1.5">
                <span className="text-slate-700">{r.full_name}</span>
                <span className="font-mono text-[11px] text-indigo-600">{r.referral_code}</span>
                <span className="font-bold text-slate-800">{r.invited}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Randevular */}
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><CalendarClock className="h-4 w-4 text-violet-600" /> Randevular</h3>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[140px] flex-1">
              <Label>Kişi</Label>
              <Select value={apptContact} onChange={(e) => setApptContact(e.target.value)}>
                <option value="">Seçin…</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </Select>
            </div>
            <div>
              <Label>Tarih</Label>
              <Input type="datetime-local" value={apptDate} onChange={(e) => setApptDate(e.target.value)} />
            </div>
            <Button size="sm" onClick={addAppointment} disabled={busy === 'appt' || !f('appointments')}>Ekle</Button>
          </div>
          {!f('appointments') && <p className="mt-2 text-[11px] text-amber-700">Aylık ve üzeri paketlerde açık.</p>}
          <div className="mt-3 max-h-36 overflow-y-auto text-xs">
            {appointments.slice(0, 8).map((a) => (
              <div key={a.id} className="flex items-center justify-between border-b border-slate-50 py-1.5">
                <span className="text-slate-700">{a.full_name || '—'}</span>
                <span className="text-slate-500">{new Date(a.starts_at).toLocaleString('tr-TR')}</span>
                <Badge tone={a.status === 'completed' ? 'green' : a.status === 'cancelled' ? 'rose' : 'slate'}>{a.status}</Badge>
              </div>
            ))}
            {appointments.length === 0 && <p className="text-slate-500">Randevu yok.</p>}
          </div>
        </Card>

        {/* Kampanya */}
        <Card className="p-5 lg:col-span-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><RefreshCw className="h-4 w-4 text-sky-600" /> Kampanya gönder</h3>
          <p className="mt-1 text-xs text-slate-500">Seçili kitleye toplu mesaj. Değişkenler: {'{hitap} {ad_soyad} {isletme_adi} {kupon_kodu} {puan} {referans_kodu}'}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
            <textarea
              value={campaignMsg}
              onChange={(e) => setCampaignMsg(e.target.value)}
              rows={3}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            <div className="flex flex-col gap-2">
              <Select value={campaignChannel} onChange={(e) => setCampaignChannel(e.target.value)}>
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
                <option value="email">E-posta</option>
              </Select>
              <Button size="sm" onClick={() => runCampaign('custom')} disabled={busy === 'camp-custom'}>Gönder</Button>
              <Button size="sm" variant="secondary" onClick={() => runCampaign('winback')} disabled={busy === 'camp-winback' || !f('winback')}>Geri kazanım</Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
