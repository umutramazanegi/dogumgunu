import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Cake,
  Check,
  Download,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { api, type ChannelSetting, type Contact, type Coupon, type Me, type SendLog, type Stats, type Template, type UpgradeRequest } from '../lib/api';
import { navigate } from '../lib/router';
import { Badge, Button, Card, Input, Label, Modal, Select, Textarea, cn } from '../components/ui';
import { PLANS, PLAN_ORDER, planDef, type PlanId } from '../shared/plans';
import { GrowthPanel } from './GrowthPanel';

type Tab = 'overview' | 'contacts' | 'growth' | 'templates' | 'channels' | 'coupons' | 'logs' | 'license' | 'account';

const EMPTY_CONTACT = { full_name: '', birth_date: '', phone: '', email: '', telegram_chat_id: '', group_name: '', notes: '', consent_marketing: false };

export function Dashboard() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [channels, setChannels] = useState<ChannelSetting[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [logs, setLogs] = useState<SendLog[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [today, setToday] = useState<{ id: string; full_name: string; wa_link: string | null; age: number | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChannelSetting | null>(null);
  const [showTemplate, setShowTemplate] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [stopping, setStopping] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const notify = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = async () => {
    try {
      const meRes = await api.get<Me>('/auth/me');
      setMe(meRes);
      if (meRes.mustChangePassword) {
        setLoading(false);
        return;
      }
      const [c, tpl, ch, cp, lg, st, td] = await Promise.all([
        api.get<Contact[]>('/contacts'),
        api.get<Template[]>('/templates'),
        api.get<ChannelSetting[]>('/channels'),
        api.get<Coupon[]>('/coupons'),
        api.get<SendLog[]>('/logs?limit=100'),
        api.get<Stats>('/stats'),
        api.get<{ id: string; full_name: string; wa_link: string | null; age: number | null }[]>('/today'),
      ]);
      setContacts(c);
      setTemplates(tpl);
      setChannels(ch);
      setCoupons(cp);
      setLogs(lg);
      setStats(st);
      setToday(td);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 401) navigate('/login');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.title = 'Panel · Polimersoft';
    loadAll();
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!me?.impersonation) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [me?.impersonation]);

  const impersonation = me?.impersonation || null;
  const impExpiresMs = impersonation ? new Date(impersonation.expiresAt).getTime() : 0;
  const impRemainingMs = Math.max(0, impExpiresMs - now);
  const impRemainingMin = Math.ceil(impRemainingMs / 60000);

  const stopImpersonation = async () => {
    setStopping(true);
    try {
      const res = await api.post<{ ok: boolean; redirect?: string }>('/impersonation/stop');
      window.location.assign(res.redirect || '/super-admin');
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 401) {
        window.location.assign('/login');
        return;
      }
      notify(e.message, 'err');
      setStopping(false);
    }
  };

  const features = me?.features;
  const planKey = me?.plan || 'trial';
  const tempUntilMs = me?.temp_full_access_until ? new Date(me.temp_full_access_until).getTime() : 0;
  const tempActive = tempUntilMs > now;
  const remainingMs = tempActive ? Math.max(0, tempUntilMs - now) : 0;
  const remainingHours = Math.floor(remainingMs / 3600000);
  const remainingMinutes = Math.floor((remainingMs % 3600000) / 60000);

  useEffect(() => {
    if (me?.temp_full_access_until && now >= new Date(me.temp_full_access_until).getTime()) {
      loadAll();
    }
  }, [now, me?.temp_full_access_until]);

  const refreshAfter = async () => {
    await loadAll();
  };

  const logout = async () => {
    await api.post('/auth/logout');
    navigate('/login');
  };

  const runNow = async () => {
    try {
      const res = await api.post<{ sent: number }>('/run-cron');
      notify(`Otomasyon çalıştırıldı. Tetiklenen gönderim: ${res.sent}`);
      await refreshAfter();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const deleteContact = async (id: string) => {
    if (!confirm('Bu kişiyi silmek istediğinize emin misiniz?')) return;
    await api.del(`/contacts/${id}`);
    await refreshAfter();
  };

  const importCsv = async (file: File) => {
    const text = await file.text();
    try {
      const res = await api.post<{ imported: number; skipped: number }>('/contacts/import', { csv: text });
      notify(`${res.imported} kişi içe aktarıldı, ${res.skipped} satır atlandı.`);
      await refreshAfter();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const manualSend = async (contactId: string) => {
    try {
      const res = await api.post<{ success: boolean; mode?: string; link?: string; detail?: string }>('/send/manual', { contactId, channel: 'whatsapp' });
      if (res.link) window.open(res.link, '_blank', 'noopener');
      else notify(res.detail || 'Gönderildi');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('dash.overview') },
    { id: 'contacts', label: t('dash.contacts') },
    { id: 'growth', label: 'Büyüme' },
    { id: 'templates', label: t('dash.templates') },
    { id: 'channels', label: t('dash.channels') },
    { id: 'coupons', label: t('dash.coupons') },
    { id: 'logs', label: t('dash.logs') },
    { id: 'license', label: t('dash.license') },
    { id: 'account', label: 'Hesap' },
  ];

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">{t('common.loading')}</div>;
  }

  if (me?.mustChangePassword) {
    return (
      <SetPasswordScreen
        username={me.user.username}
        onDone={async () => {
          setLoading(true);
          await loadAll();
        }}
        onLogout={logout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {toast && (
        <div className={cn('fixed bottom-6 right-6 z-[80] rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg', toast.type === 'ok' ? 'bg-slate-900' : 'bg-rose-600')}>
          {toast.text}
        </div>
      )}

      <div className="sticky top-0 z-40">
        {impersonation && (
          <div className="border-b border-amber-300 bg-gradient-to-r from-amber-400 via-orange-400 to-amber-400 text-slate-950 shadow-sm">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <p className="font-bold">
                  Süper Admin olarak{' '}
                  <span className="underline decoration-2 underline-offset-2">{impersonation.targetName || impersonation.targetEmail}</span>{' '}
                  hesabını görüntülüyorsunuz.
                  <span className="ml-2 font-medium opacity-80">
                    ({impersonation.adminEmail}
                    {impRemainingMs > 0 ? ` · ${impRemainingMin} dk kaldı` : ' · süre doldu'})
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={stopImpersonation}
                disabled={stopping}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" /> {stopping ? 'Dönülüyor…' : 'Süper Admin Paneline Dön'}
              </button>
            </div>
          </div>
        )}
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Cake className="h-5 w-5" /></span>
              <div>
                <p className="text-sm font-extrabold leading-none text-slate-900">{me?.tenant?.name || 'İşletmem'}</p>
                <p className="mt-1 text-[11px] text-slate-500">{t(`plan.${planKey}`)} · {me?.license.daysLeft ?? 0} {t('pricing.day')}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {tempActive && (
                <span className="hidden items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 sm:inline-flex">
                  <Sparkles className="h-3 w-3" /> VIP Demo
                </span>
              )}
              {me?.license.state === 'expiring' && <Badge tone="amber">Lisans bitiyor</Badge>}
              <LanguageSwitcher />
              <Button variant="ghost" size="sm" onClick={logout}><LogOut className="h-4 w-4" /> {t('common.logout')}</Button>
            </div>
          </div>
        </header>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {tempActive && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 px-4 py-3 text-amber-900 shadow-sm">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-amber-700">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                Tüm özellikler sizin için geçici olarak açılmıştır — Kalan süre: {remainingHours} saat {remainingMinutes} dk.
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800/80">
                Süre dolduğunda mevcut paketinizin limitlerine otomatik olarak dönersiniz. Bitiş: {new Date(tempUntilMs).toLocaleString('tr-TR')}
              </p>
            </div>
            <Badge tone="amber">VIP Demo</Badge>
          </div>
        )}

        {me?.license.state === 'expired' && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            Lisans süreniz doldu. Yenilemek için info@polimersoft.com ile iletişime geçin.
          </div>
        )}

        <nav className="mb-6 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map((x) => (
            <button
              key={x.id}
              onClick={() => setTab(x.id)}
              className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', tab === x.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
            >
              {x.label}
            </button>
          ))}
        </nav>

        {tab === 'overview' && (
          <div className="space-y-6 fade-in">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label={t('dash.totalContacts')} value={stats?.contacts ?? 0} icon={Users} tone="text-brand-600 bg-brand-50" />
              <StatCard label={t('dash.todayCount')} value={stats?.todayCount ?? 0} icon={Cake} tone="text-rose-600 bg-rose-50" />
              <StatCard label={t('dash.sentTotal')} value={stats?.sent ?? 0} icon={Send} tone="text-emerald-600 bg-emerald-50" />
              <StatCard label={t('dash.failed')} value={stats?.failed ?? 0} icon={X} tone="text-amber-600 bg-amber-50" />
            </div>

            {me?.limits && (
              <Card className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">Kişi kotası</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {me.limits.total === null
                        ? `${me.limits.base === null ? 'Sınırsız' : me.limits.base} kişi — sınırsız paket`
                        : `${stats?.contacts ?? 0} / ${me.limits.total} kişi kullanılıyor`}
                      {me.limits.extra > 0 && ` (${me.limits.base ?? 'sınırsız'} + ${me.limits.extra} ek kontenjan)`}
                    </p>
                  </div>
                  {me.limits.total !== null && (
                    <div className="w-full sm:w-64">
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            (stats?.contacts ?? 0) >= me.limits.total ? 'bg-rose-500' : (stats?.contacts ?? 0) / me.limits.total > 0.8 ? 'bg-amber-500' : 'bg-emerald-500',
                          )}
                          style={{ width: `${Math.min(100, Math.round(((stats?.contacts ?? 0) / me.limits.total) * 100))}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
                {me.limits.total !== null && (stats?.contacts ?? 0) >= me.limits.total && (
                  <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    Kişi limitiniz doldu. Aynı pakette ek kişi kontenjanı için info@polimersoft.com adresine yazın.
                  </p>
                )}
              </Card>
            )}

            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">{t('dash.today')}</h2>
                <Button size="sm" variant="secondary" onClick={runNow}><RefreshCw className="h-3.5 w-3.5" /> {t('dash.runNow')}</Button>
              </div>
              {today.length === 0 ? (
                <p className="text-sm text-slate-500">Bugün kutlanacak kimse yok.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {today.map((p) => (
                    <li key={p.id} className="flex items-center justify-between py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-rose-600"><Cake className="h-4 w-4" /></span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{p.full_name}</p>
                          {p.age !== null && <p className="text-[11px] text-slate-500">{p.age} yaşında</p>}
                        </div>
                      </div>
                      {p.wa_link ? (
                        <a href={p.wa_link} target="_blank" rel="noreferrer">
                          <Button size="sm" variant="secondary"><MessageCircle className="h-3.5 w-3.5 text-emerald-600" /> {t('dash.waLink')}</Button>
                        </a>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => manualSend(p.id)}>{t('dash.send')}</Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="mb-1 text-sm font-bold text-slate-900">Otomatik gönderim durumu</h2>
              <p className="mb-3 text-xs text-slate-500">Kanalı etkinleştirip otomatik gönderimi açtığınızda her gün belirlediğiniz saatte kutlamalar gider.</p>
              <div className="grid gap-2 sm:grid-cols-3">
                {['whatsapp', 'telegram', 'email'].map((ch) => {
                  const c = channels.find((x) => x.channel === ch);
                  const on = Boolean(c?.is_enabled && c?.auto_send);
                  return (
                    <div key={ch} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs">
                      <span className="font-semibold capitalize text-slate-700">{ch === 'email' ? 'E-posta' : ch}</span>
                      <Badge tone={on ? 'green' : 'slate'}>{on ? 'Aktif' : 'Kapalı'}</Badge>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        )}

        {tab === 'contacts' && (
          <div className="space-y-4 fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">{t('dash.contacts')} <span className="text-slate-400">({contacts.length})</span></h2>
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
                <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} disabled={!features?.bulkImport}>
                  <Upload className="h-3.5 w-3.5" /> {t('dash.import')}
                </Button>
                <a href="/api/contacts/export"><Button size="sm" variant="secondary"><Download className="h-3.5 w-3.5" /> {t('dash.export')}</Button></a>
                <Button size="sm" onClick={() => setShowAdd(true)}><Plus className="h-3.5 w-3.5" /> {t('dash.addContact')}</Button>
              </div>
            </div>
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Ad Soyad</th>
                      <th className="px-4 py-2.5">Doğum Tarihi</th>
                      <th className="px-4 py-2.5">Telefon</th>
                      <th className="px-4 py-2.5">E-posta</th>
                      <th className="px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {contacts.length === 0 && (
                      <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">Henüz kişi eklenmedi.</td></tr>
                    )}
                    {contacts.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{c.full_name}{c.is_vip ? ' ⭐' : ''}</td>
                        <td className="px-4 py-2.5 text-slate-600">{c.birth_date || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-600">{c.phone || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-600">{c.email || '—'}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button onClick={() => manualSend(c.id)} className="mr-1 rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50" title={t('dash.waLink')}><MessageCircle className="h-4 w-4" /></button>
                          <button onClick={() => deleteContact(c.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" title={t('common.delete')}><Trash2 className="h-4 w-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {tab === 'growth' && <GrowthPanel me={me} contacts={contacts} notify={notify} />}

        {tab === 'templates' && (
          <div className="space-y-4 fade-in">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">{t('dash.templates')} ({templates.length})</h2>
              <Button size="sm" onClick={() => setShowTemplate(true)}><Plus className="h-3.5 w-3.5" /> {t('common.add')}</Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {templates.map((tpl) => (
                <Card key={tpl.id} className="p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-slate-900">{tpl.name}</p>
                    <div className="flex items-center gap-2">
                      <Badge tone="brand">{tpl.channel}</Badge>
                      <button onClick={async () => { await api.del(`/templates/${tpl.id}`); await refreshAfter(); }} className="rounded p-1 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{tpl.body}</p>
                </Card>
              ))}
            </div>
          </div>
        )}

        {tab === 'channels' && (
          <div className="space-y-4 fade-in">
            <div>
              <h2 className="text-sm font-bold text-slate-900">{t('dash.channels')}</h2>
              <p className="mt-1 text-xs text-slate-500">
                E-posta ve WhatsApp hiçbir ayar yapmadan çalışır. Otomatik gönderim istiyorsanız kanalı açın; Telegram için 2 dakikalık bağlama gerekir.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {channels.map((c) => {
                const title = c.channel === 'email' ? 'E-posta' : c.channel === 'whatsapp' ? 'WhatsApp' : 'Telegram';
                const ready = c.platform_ready;
                const modeLabel =
                  c.mode === 'platform' ? 'Platform e-postası ile hazır' :
                  c.mode === 'link' ? 'Tek tık WhatsApp linki hazır' :
                  c.mode === 'api' ? 'API bağlı' : 'Bağlı değil';
                return (
                  <Card key={c.channel} className="flex flex-col p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-bold text-slate-900">{title}</p>
                      <Badge tone={ready ? 'green' : 'slate'}>{ready ? 'Hazır' : 'Kurulum gerekli'}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{modeLabel}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Otomatik gönderim: {c.is_enabled && c.auto_send ? <b className="text-emerald-700">Açık</b> : 'Kapalı'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">Gönderim saati: {c.send_time}</p>
                    <div className="mt-auto pt-3">
                      <Button size="sm" variant={ready ? 'secondary' : 'primary'} className="w-full" onClick={() => setEditingChannel(c)}>
                        {ready ? 'Ayarları düzenle' : 'Bağla'}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>

            <Card className="p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Kanal kurulum rehberi</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-bold text-slate-800">E-posta</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Hiçbir şey yapmanız gerekmez; Polimersoft altyapısı üzerinden gönderilir. Kendi SMTP sunucunuzu kullanmak isterseniz alanları doldurun.
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-bold text-slate-800">WhatsApp</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Varsayılan olarak tek tık linkiyle çalışır (ücretsiz). Otomatik gönderim için Meta Cloud API, Evolution, Waha veya Green-API anahtarınızı ekleyin.
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-bold text-slate-800">Telegram</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    @BotFather’dan bot oluşturun, tokeni yapıştırın; sohbet ID’sini @userinfobot’tan alın. İki alan yeterli.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        )}

        {tab === 'coupons' && (
          <div className="space-y-4 fade-in">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">{t('dash.coupons')}</h2>
              <Button size="sm" disabled={!features?.coupon} onClick={async () => {
                try { const r = await api.post<{ code: string }>('/coupons', {}); notify(`Kupon: ${r.code}`); await refreshAfter(); } catch (e) { notify((e as Error).message, 'err'); }
              }}><Ticket className="h-3.5 w-3.5" /> Otomatik üret</Button>
            </div>
            {!features?.coupon && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">Kupon üretici mevcut paketinizde kapalı. 6 aylık ve üzeri paketlerde açılır.</p>}
            <Card className="overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-2.5">Kod</th><th className="px-4 py-2.5">İndirim</th><th className="px-4 py-2.5">Son kullanım</th><th className="px-4 py-2.5"></th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {coupons.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Kupon yok.</td></tr>}
                  {coupons.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono font-bold text-amber-700">{c.code}</td>
                      <td className="px-4 py-2.5">{c.discount || '—'}</td>
                      <td className="px-4 py-2.5">{c.expires_at || '—'}</td>
                      <td className="px-4 py-2.5 text-right"><button onClick={async () => { await api.del(`/coupons/${c.id}`); await refreshAfter(); }} className="rounded p-1 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-4 fade-in">
            <h2 className="text-sm font-bold text-slate-900">{t('dash.logs')}</h2>
            <Card className="overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-2.5">Tarih</th><th className="px-4 py-2.5">Kanal</th><th className="px-4 py-2.5">Durum</th><th className="px-4 py-2.5">Detay</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Henüz gönderim yok.</td></tr>}
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{new Date(l.created_at).toLocaleString('tr-TR')}</td>
                      <td className="px-4 py-2.5 capitalize">{l.channel}</td>
                      <td className="px-4 py-2.5"><Badge tone={l.status === 'sent' ? 'green' : 'rose'}>{l.status}</Badge></td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{l.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}

        {tab === 'license' && (
          <div className="space-y-4 fade-in">
            <Card className="p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><ShieldCheck className="h-6 w-6" /></span>
                <div>
                  <p className="text-sm font-bold text-slate-900">{t(`plan.${planKey}`)}</p>
                  <p className="text-xs text-slate-500">{me?.license.license?.plan ? `${me.license.daysLeft} gün kaldı` : 'Aktif lisans yok'}</p>
                </div>
              </div>
              {tempActive && (
                <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  VIP Demo aktif: tüm özellikler ve limitler geçici olarak açık. Kalan süre: {remainingHours} saat {remainingMinutes} dk.
                </p>
              )}
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                {Object.entries(me?.features || planDef(planKey).features).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-2 text-xs text-slate-700">
                    {v ? <Check className="h-4 w-4 text-emerald-600" /> : <X className="h-4 w-4 text-slate-300" />} {k}
                  </div>
                ))}
              </div>
              <p className="mt-5 text-xs text-slate-500">Yükseltmek için aşağıdan talep gönderin; ekibimiz sizinle iletişime geçer.</p>
            </Card>

            <UpgradeRequestCard currentPlan={planKey} onDone={() => refreshAfter()} notify={notify} />
          </div>
        )}

        {tab === 'account' && (
          <div className="space-y-4 fade-in">
            <Card className="p-5">
              <h2 className="text-sm font-bold text-slate-900">Hesap ve üyelik</h2>
              <p className="mt-1 text-xs text-slate-500">
                Mevcut paketiniz: <b>{t(`plan.${planKey}`)}</b>
                {me?.license.license?.end_date ? ` · Bitiş: ${new Date(me.license.license.end_date).toLocaleDateString('tr-TR')}` : ''}
                {me?.license.daysLeft !== null && me?.license.daysLeft !== undefined ? ` · Kalan: ${me.license.daysLeft} gün` : ''}
              </p>
              <p className="mt-1 text-xs text-slate-500">Paketinizi yükseltmek veya düşürmek için aşağıdan talep gönderebilirsiniz.</p>
            </Card>

            <UpgradeRequestCard currentPlan={planKey} onDone={() => refreshAfter()} notify={notify} />

            <AccountDangerZone role={me?.user.role} notify={notify} />
          </div>
        )}
      </div>

      <AddContactModal open={showAdd} onClose={() => setShowAdd(false)} maxHint={me?.limits.total ?? null} onSaved={async () => { setShowAdd(false); await refreshAfter(); notify('Kişi eklendi.'); }} onError={(m) => notify(m, 'err')} />
      <ChannelModal channel={editingChannel} onClose={() => setEditingChannel(null)} onSaved={async () => { setEditingChannel(null); await refreshAfter(); notify('Kanal kaydedildi.'); }} onError={(m) => notify(m, 'err')} features={features} />
      <TemplateModal open={showTemplate} onClose={() => setShowTemplate(false)} onSaved={async () => { setShowTemplate(false); await refreshAfter(); }} onError={(m) => notify(m, 'err')} />
    </div>
  );
}

function StatCard({ label, value, icon: Icon, tone }: { label: string; value: number; icon: React.ElementType; tone: string }) {
  return (
    <Card className="flex items-center justify-between p-4">
      <div>
        <p className="text-xs text-slate-500">{label}</p>
        <p className="mt-0.5 text-2xl font-extrabold text-slate-900">{value}</p>
      </div>
      <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', tone)}><Icon className="h-5 w-5" /></span>
    </Card>
  );
}

function AddContactModal({ open, onClose, onSaved, onError, maxHint }: { open: boolean; onClose: () => void; onSaved: () => void; onError: (m: string) => void; maxHint: number | null }) {
  const [form, setForm] = useState({ ...EMPTY_CONTACT });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/contacts', form);
      setForm({ ...EMPTY_CONTACT });
      onSaved();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Kişi ekle">
      <form onSubmit={submit} className="space-y-3">
        <div><Label>Ad Soyad *</Label><Input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Doğum tarihi</Label><Input type="date" value={form.birth_date} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} /></div>
          <div><Label>Telefon</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="905XXXXXXXXX" /></div>
        </div>
        <div><Label>E-posta</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Telegram Chat ID</Label><Input value={form.telegram_chat_id} onChange={(e) => setForm({ ...form, telegram_chat_id: e.target.value })} /></div>
          <div><Label>Grup</Label><Input value={form.group_name} onChange={(e) => setForm({ ...form, group_name: e.target.value })} /></div>
        </div>
        <div><Label>Not</Label><Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        <label className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
          <input type="checkbox" checked={form.consent_marketing} onChange={(e) => setForm({ ...form, consent_marketing: e.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-500" />
          <span>
            <a href="/kvkk" target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">KVKK Aydınlatma Metni</a>&apos;ni okudum, aydınlatıldım; kampanya ve kutlama iletileri için pazarlama izni veriyorum.
          </span>
        </label>
        {maxHint !== null && <p className="text-[11px] text-slate-400">Paket limiti: {maxHint} kişi</p>}
        <Button type="submit" full disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Button>
      </form>
    </Modal>
  );
}

const CHANNEL_FIELDS: Record<string, { key: string; label: string; type?: string }[]> = {
  whatsapp: [
    { key: 'phoneNumberId', label: 'Meta Phone Number ID' },
    { key: 'accessToken', label: 'Meta Access Token', type: 'password' },
    { key: 'baseUrl', label: 'Base URL (Evolution/Waha/Green)' },
    { key: 'apiKey', label: 'API Key', type: 'password' },
    { key: 'instance', label: 'Evolution Instance' },
    { key: 'session', label: 'Waha Session' },
    { key: 'idInstance', label: 'Green idInstance' },
    { key: 'apiToken', label: 'Green apiToken', type: 'password' },
    { key: 'webhookUrl', label: 'Özel Webhook URL' },
  ],
  telegram: [
    { key: 'botToken', label: 'Bot Token', type: 'password' },
    { key: 'defaultChatId', label: 'Varsayılan Chat ID' },
  ],
  email: [
    { key: 'host', label: 'SMTP Host' },
    { key: 'port', label: 'SMTP Port' },
    { key: 'user', label: 'SMTP Kullanıcı' },
    { key: 'pass', label: 'SMTP Şifre', type: 'password' },
    { key: 'from', label: 'Gönderen' },
  ],
};

function ChannelModal({ channel, onClose, onSaved, onError, features }: { channel: ChannelSetting | null; onClose: () => void; onSaved: () => void; onError: (m: string) => void; features?: Me['features'] }) {
  const [provider, setProvider] = useState('meta');
  const [config, setConfig] = useState<Record<string, string>>({});
  const [isEnabled, setIsEnabled] = useState(false);
  const [autoSend, setAutoSend] = useState(false);
  const [sendTime, setSendTime] = useState('09:00');
  const [testTo, setTestTo] = useState('');

  useEffect(() => {
    if (!channel) return;
    setProvider(channel.provider || 'meta');
    setConfig(channel.config || {});
    setIsEnabled(channel.is_enabled);
    setAutoSend(channel.auto_send);
    setSendTime(channel.send_time || '09:00');
  }, [channel]);

  if (!channel) return null;
  const featureKey = channel.channel === 'whatsapp' ? 'autoWhatsapp' : channel.channel === 'telegram' ? 'autoTelegram' : 'autoEmail';
  const autoAllowed = features ? (features as unknown as Record<string, boolean>)[featureKey] : true;

  const save = async () => {
    try {
      await api.put(`/channels/${channel.channel}`, {
        provider, config, is_enabled: isEnabled, auto_send: autoSend && autoAllowed, send_time: sendTime,
      });
      onSaved();
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const test = async () => {
    try {
      const res = await api.post<{ success: boolean; detail: string }>(`/channels/${channel.channel}/test`, { to: testTo, text: 'Polimersoft test mesajı.' });
      if (res.success) onError('Test başarılı: ' + res.detail);
      else onError('Test başarısız: ' + res.detail);
    } catch (err) {
      onError((err as Error).message);
    }
  };

  return (
    <Modal open={!!channel} onClose={onClose} title={`${channel.channel === 'email' ? 'E-posta' : channel.channel} yapılandırması`} wide>
      <div className="space-y-3">
        {channel.channel === 'whatsapp' && (
          <div>
            <Label>Sağlayıcı</Label>
            <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="meta">Meta Cloud API</option>
              <option value="evolution">Evolution API</option>
              <option value="waha">Waha</option>
              <option value="greenapi">Green-API</option>
              <option value="custom">Özel Webhook</option>
            </Select>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {CHANNEL_FIELDS[channel.channel]
            .filter((f) => channel.channel !== 'whatsapp' || providerFields(provider).includes(f.key))
            .map((f) => (
              <div key={f.key}>
                <Label>{f.label}</Label>
                <Input type={f.type || 'text'} value={config[f.key] || ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} placeholder={config[f.key]?.includes('••') ? '(kayıtlı)' : ''} />
              </div>
            ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={isEnabled} onChange={(e) => setIsEnabled(e.target.checked)} className="h-4 w-4 rounded" /> Kanal etkin</label>
          <label className={cn('flex items-center gap-2 text-sm', autoAllowed ? 'text-slate-700' : 'text-slate-400')}>
            <input type="checkbox" checked={autoSend} disabled={!autoAllowed} onChange={(e) => setAutoSend(e.target.checked)} className="h-4 w-4 rounded" /> Otomatik gönderim {!autoAllowed && '(paketinizde kapalı)'}
          </label>
        </div>
        <div><Label>Gönderim saati (Europe/Istanbul)</Label><Input type="time" value={sendTime} onChange={(e) => setSendTime(e.target.value)} /></div>
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
          <div className="flex-1"><Label>Test alıcısı</Label><Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Telefon / chat id / e-posta" /></div>
          <Button variant="secondary" onClick={test}>Test gönder</Button>
          <Button onClick={save}>Kaydet</Button>
        </div>
      </div>
    </Modal>
  );
}

function providerFields(provider: string): string[] {
  switch (provider) {
    case 'meta': return ['phoneNumberId', 'accessToken'];
    case 'evolution': return ['baseUrl', 'apiKey', 'instance'];
    case 'waha': return ['baseUrl', 'apiKey', 'session'];
    case 'greenapi': return ['baseUrl', 'idInstance', 'apiToken'];
    case 'custom': return ['webhookUrl', 'apiKey'];
    default: return ['phoneNumberId', 'accessToken'];
  }
}

function TemplateModal({ open, onClose, onSaved, onError }: { open: boolean; onClose: () => void; onSaved: () => void; onError: (m: string) => void }) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [body, setBody] = useState('Merhaba {hitap}, doğum gününüz kutlu olsun! 🎉 — {isletme_adi}');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/templates', { name, channel, body });
      setName('');
      onSaved();
    } catch (err) {
      onError((err as Error).message);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Yeni şablon" wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Ad</Label><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label>Kanal</Label><Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option><option value="email">E-posta</option></Select></div>
        </div>
        <div><Label>İçerik</Label><Textarea rows={5} required value={body} onChange={(e) => setBody(e.target.value)} /></div>
        <p className="text-[11px] text-slate-400">Değişkenler: {'{ad_soyad} {hitap} {yas} {isletme_adi} {kupon_kodu} {son_kullanim} {kalan_gun}'}</p>
        <Button type="submit" full>Kaydet</Button>
      </form>
    </Modal>
  );
}

function UpgradeRequestCard({
  currentPlan,
  onDone,
  notify,
}: {
  currentPlan: string;
  onDone: () => void;
  notify: (m: string, type?: 'ok' | 'err') => void;
}) {
  const [plan, setPlan] = useState('quarterly');
  const [note, setNote] = useState('');
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [busy, setBusy] = useState(false);

  const planLabel = (id: string) => PLAN_LABELS[id] || id;
  const rank = (id: string) => PLAN_ORDER.indexOf(id as PlanId);
  const direction = rank(plan) > rank(currentPlan) ? 'upgrade' : rank(plan) < rank(currentPlan) ? 'downgrade' : 'same';

  const load = async () => {
    try {
      setRequests(await api.get<UpgradeRequest[]>('/license/requests'));
    } catch {
      setRequests([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const pending = requests.find((r) => r.status === 'pending');

  const send = async () => {
    setBusy(true);
    try {
      await api.post('/license/request', { plan, note });
      notify('Talebiniz alındı. Ekibimiz kısa süre içinde sizinle iletişime geçecek.');
      setNote('');
      await load();
      onDone();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    try {
      await api.del('/license/request');
      notify('Talep iptal edildi.');
      await load();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const statusLabel: Record<string, string> = {
    pending: 'İnceleniyor',
    contacted: 'İletişime geçildi',
    closed: 'Kapatıldı',
  };

  return (
    <Card className="p-5">
      <h3 className="text-sm font-bold text-slate-900">Paket değişikliği talebi</h3>
      <p className="mt-1 text-xs text-slate-500">
        Paketinizi yükseltmek veya düşürmek için buradan talep bırakın. Talebiniz yönetim paneline düşer; ekibimiz size ulaşır ve onaydan sonra lisansınızı günceller.
      </p>

      {pending ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-amber-900">
            Talebiniz alındı: {planLabel(pending.requested_plan)} paketi
            <Badge tone={pending.request_type === 'downgrade' ? 'slate' : 'brand'}>
              {pending.request_type === 'downgrade' ? 'Düşürme' : 'Yükseltme'}
            </Badge>
          </p>
          <p className="mt-1 text-xs text-amber-800">
            Durum: <b>{statusLabel[pending.status] || pending.status}</b> · {new Date(pending.created_at).toLocaleString('tr-TR')}
          </p>
          {pending.note && <p className="mt-1 text-xs text-amber-800">Notunuz: {pending.note}</p>}
          <Button size="sm" variant="ghost" className="mt-2" onClick={cancel}>Talebi iptal et</Button>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{direction === 'downgrade' ? 'Düşürmek' : 'Yükseltmek'} istediğiniz paket</Label>
            <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
              {PLAN_ORDER.filter((p) => p !== 'trial').map((p) => (
                <option key={p} value={p} disabled={p === currentPlan}>
                  {planLabel(p)} ({planDef(p).maxContacts === null ? 'sınırsız' : `${planDef(p).maxContacts} kişi`}){p === currentPlan ? ' — mevcut' : ''}
                </option>
              ))}
            </Select>
            {direction !== 'same' && (
              <p className="mt-1 text-[11px] text-slate-500">
                Bu talep <b>{direction === 'upgrade' ? 'yükseltme' : 'düşürme'}</b> olarak yönetim paneline iletilir.
              </p>
            )}
          </div>
          <div>
            <Label>Not (opsiyonel)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. fatura bilgisi, kaç kişiye ihtiyacım var" />
          </div>
          <div className="sm:col-span-2">
            <Button full onClick={send} disabled={busy || direction === 'same'}>
              {busy ? 'Gönderiliyor…' : direction === 'downgrade' ? 'Düşürme talebi gönder' : 'Yükseltme talebi gönder'}
            </Button>
          </div>
        </div>
      )}

      {requests.length > 0 && (
        <div className="mt-5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Talep geçmişi</p>
          <ul className="mt-2 divide-y divide-slate-100 text-xs">
            {requests.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span className="text-slate-700">
                  {planLabel(r.requested_plan)} paketi
                  <span className="ml-1 text-slate-400">({r.request_type === 'downgrade' ? 'düşürme' : 'yükseltme'})</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={r.status === 'pending' ? 'amber' : r.status === 'contacted' ? 'brand' : 'slate'}>
                    {statusLabel[r.status] || r.status}
                  </Badge>
                  <span className="text-slate-400">{new Date(r.created_at).toLocaleDateString('tr-TR')}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

const PLAN_LABELS: Record<string, string> = {
  trial: 'Deneme',
  monthly: 'Aylık',
  quarterly: '3 Aylık',
  semiannual: '6 Aylık',
  yearly: 'Yıllık',
};

function AccountDangerZone({ role, notify }: { role?: string; notify: (m: string, type?: 'ok' | 'err') => void }) {
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);

  if (role && role !== 'owner') {
    return (
      <Card className="p-5">
        <h3 className="text-sm font-bold text-slate-900">Üyeliği sonlandırma</h3>
        <p className="mt-1 text-xs text-slate-500">Hesabı yalnızca işletme sahibi sonlandırabilir.</p>
      </Card>
    );
  }

  const terminate = async () => {
    setBusy(true);
    try {
      await api.del('/account', { confirm: true });
      navigate('/login');
    } catch (err) {
      notify((err as Error).message, 'err');
      setBusy(false);
    }
  };

  return (
    <Card className="border-rose-200 p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><AlertTriangle className="h-5 w-5" /></span>
        <div className="flex-1">
          <h3 className="text-sm font-bold text-rose-900">Üyeliğimi sonlandır</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Bu işlem hesabınızı ve tüm verilerinizi (kişiler, şablonlar, kampanyalar, kuponlar, gönderim kayıtları ve lisansınız) kalıcı olarak siler. Silinen hesap ve veriler geri getirilemez.
          </p>
          <Button variant="danger" size="sm" className="mt-3" onClick={() => { setAck(false); setOpen(true); }}>
            <Trash2 className="h-4 w-4" /> Üyeliğimi sonlandır
          </Button>
        </div>
      </div>

      <Modal open={open} onClose={() => !busy && setOpen(false)} title="Üyeliğinizi sonlandırmak üzeresiniz">
        <div className="space-y-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <p className="font-bold">Bu işlem geri alınamaz.</p>
            <p className="mt-1 text-xs leading-relaxed">
              Hesabınız, işletme bilgileriniz, kişileriniz, şablonlarınız, kampanyalarınız ve tüm kayıtlarınız kalıcı olarak silinecek. Onayladığınızda oturumunuz kapanacak ve bir daha bu hesapla giriş yapamayacaksınız.
            </p>
          </div>
          <label className="flex items-start gap-2 text-xs leading-relaxed text-slate-700">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
            <span>Hesabımın ve verilerimin kalıcı olarak silineceğini, bu işlemin geri dönüşü olmadığını anlıyorum.</span>
          </label>
          <div className="flex gap-2">
            <Button variant="secondary" full onClick={() => setOpen(false)} disabled={busy}>Vazgeç</Button>
            <Button variant="danger" full onClick={terminate} disabled={!ack || busy}>
              {busy ? 'Siliniyor…' : 'Onayla ve hesabımı sil'}
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

function SetPasswordScreen({ username, onDone, onLogout }: { username?: string; onDone: () => Promise<void>; onLogout: () => void }) {
  const [next, setNext] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (next.length < 8) {
      setError('Yeni şifre en az 8 karakter olmalıdır.');
      return;
    }
    if (next !== confirmPw) {
      setError('Şifreler eşleşmiyor.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/change-password', { newPassword: next });
      await onDone();
    } catch (err) {
      const e2 = err as Error & { status?: number };
      if (e2.status === 401) {
        window.location.assign('/login');
        return;
      }
      setError(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-white to-brand-50 px-4 py-10">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Yeni Şifreni Belirle</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
          {username ? (
            <>
              <b className="text-slate-700">{username}</b> hesabı için geçici bir şifreyle giriş yaptınız.{' '}
            </>
          ) : (
            'Geçici bir şifreyle giriş yaptınız. '
          )}
          Güvenliğiniz için devam etmeden önce yeni bir şifre belirlemeniz gerekiyor.
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <Label>Yeni şifre</Label>
            <Input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              required
              minLength={8}
              placeholder="En az 8 karakter"
            />
          </div>
          <div>
            <Label>Yeni şifre (tekrar)</Label>
            <Input
              type="password"
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              required
              minLength={8}
              placeholder="Şifreyi tekrar yazın"
            />
          </div>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
          <Button type="submit" full size="lg" disabled={busy}>
            {busy ? 'Kaydediliyor…' : 'Şifreyi Kaydet'}
          </Button>
          <Button type="button" variant="ghost" full onClick={onLogout}>
            Çıkış yap
          </Button>
        </form>
      </Card>
    </div>
  );
}
