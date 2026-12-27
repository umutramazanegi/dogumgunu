import React, { useEffect, useState } from 'react';
import { BellRing, Cake, CheckCircle2, Clock, Copy, Crown, KeyRound, LogOut, Mail, MessageCircle, RefreshCw, Settings, ShieldCheck, Sparkles, Trash2, UserCheck, Users } from 'lucide-react';
import { api, type Me, type SuperTenant, type UpgradeRequest } from '../lib/api';
import { navigate } from '../lib/router';
import { Badge, Button, Card, Input, Label, Modal, Select, Textarea, cn } from '../components/ui';
import { PLANS, PLAN_ORDER, type PlanId } from '../shared/plans';

const SITE_KEYS: { key: string; label: string; type?: 'text' | 'textarea' }[] = [
  { key: 'brand_name', label: 'Marka adı' },
  { key: 'whatsapp_number', label: 'WhatsApp numarası (905XXXXXXXXX)' },
  { key: 'support_email', label: 'Destek e-postası' },
  { key: 'plan_prices', label: 'Paket fiyatları (JSON: {"monthly":"₺299"})' },
  { key: 'about_text', label: 'Hakkımızda', type: 'textarea' },
  { key: 'contact_text', label: 'İletişim metni', type: 'textarea' },
  { key: 'smtp_host', label: 'SMTP Host' },
  { key: 'smtp_port', label: 'SMTP Port' },
  { key: 'smtp_user', label: 'SMTP Kullanıcı' },
  { key: 'smtp_pass', label: 'SMTP Şifre' },
  { key: 'smtp_from', label: 'SMTP Gönderen' },
  { key: 'kvkk_text', label: 'KVKK metni', type: 'textarea' },
  { key: 'cookie_policy_text', label: 'Çerez politikası', type: 'textarea' },
  { key: 'privacy_policy_text', label: 'Gizlilik politikası', type: 'textarea' },
  { key: 'terms_text', label: 'Kullanım koşulları', type: 'textarea' },
  { key: 'maintenance_message', label: 'Bakım modu mesajı', type: 'textarea' },
];

export function SuperAdmin() {
  const [me, setMe] = useState<Me | null>(null);
  const [tenants, setTenants] = useState<SuperTenant[]>([]);
  const [stats, setStats] = useState<{ tenants: number; contacts: number; sent: number; activeLicenses: number; pendingRequests: number } | null>(null);
  const [tab, setTab] = useState<'tenants' | 'requests' | 'site'>('tenants');
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [licenseModal, setLicenseModal] = useState<SuperTenant | null>(null);
  const [extraModal, setExtraModal] = useState<SuperTenant | null>(null);
  const [tempModal, setTempModal] = useState<SuperTenant | null>(null);
  const [resetModal, setResetModal] = useState<SuperTenant | null>(null);
  const [impersonating, setImpersonating] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const notify = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const load = async () => {
    try {
      const meRes = await api.get<Me>('/auth/me');
      if (meRes.user.role !== 'super_admin') { navigate('/login'); return; }
      setMe(meRes);
      const [t, s, cfg] = await Promise.all([
        api.get<SuperTenant[]>('/super/tenants'),
        api.get<{ tenants: number; contacts: number; sent: number; activeLicenses: number; pendingRequests: number }>('/super/stats'),
        api.get<Record<string, string>>('/super/site-settings'),
      ]);
      setTenants(t);
      setStats(s);
      setSettings(cfg);
      try {
        setRequests(await api.get<UpgradeRequest[]>('/super/requests'));
      } catch {
        setRequests([]);
      }
    } catch {
      navigate('/login');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { document.title = 'Süper Admin · Polimersoft'; load(); }, []);

  const logout = async () => { await api.post('/auth/logout'); navigate('/login'); };

  const updateRequest = async (id: string, status: 'pending' | 'contacted' | 'closed') => {
    try {
      await api.put(`/super/requests/${id}`, { status });
      setRequests(await api.get<UpgradeRequest[]>('/super/requests'));
      const s = await api.get<{ pendingRequests: number }>('/super/stats');
      setStats((prev) => (prev ? { ...prev, pendingRequests: s.pendingRequests } : prev));
      notify('Talep güncellendi.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const approveRequest = async (id: string) => {
    if (!confirm('Bu talep onaylanacak ve müşterinin lisansı istenen pakete göre güncellenecek. Devam edilsin mi?')) return;
    try {
      await api.put(`/super/requests/${id}`, { status: 'closed', apply: true });
      setRequests(await api.get<UpgradeRequest[]>('/super/requests'));
      const s = await api.get<{ pendingRequests: number }>('/super/stats');
      setStats((prev) => (prev ? { ...prev, pendingRequests: s.pendingRequests } : prev));
      notify('Talep onaylandı ve lisans uygulandı.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const saveSettings = async () => {
    try {
      await api.put('/super/site-settings', settings);
      notify('Site ayarları kaydedildi.');
    } catch (e) { notify((e as Error).message); }
  };

  const closeTempAccess = async (t: SuperTenant) => {
    if (!confirm(`${t.name} için geçici tam erişim kapatılsın mı? Müşteri kendi paket limitlerine dönecek.`)) return;
    try {
      await api.del(`/super/tenants/${t.id}/temp-access`);
      notify('VIP demo kapatıldı.');
      load();
    } catch (e) { notify((e as Error).message); }
  };

  const impersonate = async (t: SuperTenant) => {
    if (!confirm(`${t.name} hesabına kullanıcı olarak giriş yapılacak. 1 saat boyunca müşteri panelini süper admin olarak görüntüleyeceksiniz. Devam edilsin mi?`)) return;
    setImpersonating(t.id);
    try {
      await api.post(`/super/tenants/${t.id}/impersonate`);
      window.location.assign('/app');
    } catch (e) {
      notify((e as Error).message);
      setImpersonating(null);
    }
  };

  const toggleMaintenance = async () => {
    const next = settings.maintenance_mode === '1' ? '0' : '1';
    try {
      await api.put('/super/site-settings', {
        maintenance_mode: next,
        maintenance_message: settings.maintenance_message || '',
      });
      setSettings({ ...settings, maintenance_mode: next });
      notify(next === '1' ? 'Bakım modu açıldı. Ziyaretçiler bakım ekranı görüyor.' : 'Bakım modu kapatıldı. Site yeniden yayında.');
    } catch (e) { notify((e as Error).message); }
  };

  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Yükleniyor…</div>;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {toast && <div className="fixed bottom-6 right-6 z-[80] rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-lg">{toast}</div>}
      <header className="border-b border-white/10 bg-slate-900">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500"><ShieldCheck className="h-5 w-5" /></span>
            <div>
              <p className="text-sm font-extrabold leading-none">Polimersoft Süper Admin</p>
              <p className="mt-1 text-[11px] text-slate-400">{me?.user.username}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" className="text-slate-300 hover:bg-white/10" onClick={logout}><LogOut className="h-4 w-4" /> Çıkış</Button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6">
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: 'İşletme', value: stats?.tenants ?? 0, icon: Cake },
            { label: 'Toplam kişi', value: stats?.contacts ?? 0, icon: Users },
            { label: 'Gönderilen', value: stats?.sent ?? 0, icon: RefreshCw },
            { label: 'Aktif lisans', value: stats?.activeLicenses ?? 0, icon: Crown },
            { label: 'Bekleyen talep', value: stats?.pendingRequests ?? 0, icon: BellRing },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="flex items-center justify-between">
                <div><p className="text-xs text-slate-400">{s.label}</p><p className="mt-1 text-2xl font-extrabold">{s.value}</p></div>
                <s.icon className="h-5 w-5 text-brand-400" />
              </div>
            </div>
          ))}
        </div>

        <div className="mb-4 flex gap-1 rounded-xl bg-white/5 p-1">
            {([
              ['tenants', 'İşletmeler'],
              ['requests', `Talepler${stats?.pendingRequests ? ` (${stats.pendingRequests})` : ''}`],
              ['site', 'Site ayarları'],
            ] as const).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold', tab === id ? 'bg-white text-slate-900' : 'text-slate-300')}>{label}</button>
          ))}
        </div>

        {tab === 'tenants' && (
          <div className="space-y-3">
            <p className="text-[11px] text-slate-400">
              Kişi sütunundaki <span className="font-semibold text-emerald-400">+N</span> değeri, paket limitinin üzerine verilen ücretli ek kontenjandır.
            </p>
            <div className="overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="bg-white/5 text-xs uppercase text-slate-400">
                <tr><th className="px-4 py-3">İşletme</th><th className="px-4 py-3">Sahip</th><th className="px-4 py-3">Kişi</th><th className="px-4 py-3">Paket</th><th className="px-4 py-3">Bitiş</th><th className="px-4 py-3"></th></tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {tenants.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Henüz işletme yok.</td></tr>}
                {tenants.map((t) => {
                  const tempUntilMs = t.temp_full_access_until ? new Date(t.temp_full_access_until).getTime() : 0;
                  const tempActive = tempUntilMs > now;
                  const remainingHours = tempActive ? Math.max(1, Math.ceil((tempUntilMs - now) / 3600000)) : 0;
                  return (
                    <tr key={t.id} className={cn('hover:bg-white/5', tempActive && 'bg-emerald-500/5')}>
                      <td className="px-4 py-3 font-semibold">{t.name}</td>
                      <td className="px-4 py-3 text-slate-300">{t.owner_username || '—'}<br /><span className="text-[11px] text-slate-500">{t.owner_email}</span></td>
                      <td className="px-4 py-3">
                        <span className="font-semibold">{t.contact_count}</span>
                        {t.extra_contacts > 0 && <span className="ml-1 text-[11px] text-emerald-400">+{t.extra_contacts}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {t.plan ? <Badge tone="brand">{PLANS[t.plan as PlanId] ? t.plan : t.plan}</Badge> : <Badge>yok</Badge>}
                          {tempActive && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                              <Sparkles className="h-3 w-3" /> VIP Demo Aktif ({remainingHours} saat kaldı)
                            </span>
                          )}
                        </div>
                        {tempActive && t.temp_full_access_until && (
                          <p className="mt-1 text-[11px] text-emerald-400/80">
                            Bitiş: {new Date(t.temp_full_access_until).toLocaleString('tr-TR')}
                            {t.temp_full_access_reason ? ` · ${t.temp_full_access_reason}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">{t.end_date ? new Date(t.end_date).toLocaleDateString('tr-TR') : '—'}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => setResetModal(t)}
                          className="mr-2 inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-400/20"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Şifre Sıfırla
                        </button>
                        <button
                          onClick={() => impersonate(t)}
                          disabled={impersonating === t.id}
                          className="mr-2 inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-400/10 px-2.5 py-1 text-xs font-semibold text-violet-300 hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <UserCheck className="h-3.5 w-3.5" /> {impersonating === t.id ? 'Açılıyor…' : 'Kullanıcı Olarak Giriş Yap'}
                        </button>
                        {tempActive ? (
                          <button onClick={() => closeTempAccess(t)} className="mr-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20">Erken Kapat</button>
                        ) : (
                          <button onClick={() => setTempModal(t)} className="mr-2 inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"><Sparkles className="h-3.5 w-3.5" /> Tüm Özellikleri Aç</button>
                        )}
                        <button onClick={() => setLicenseModal(t)} className="mr-2 rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-700">Lisans</button>
                        <button onClick={() => setExtraModal(t)} className="mr-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20">+Kişi</button>
                        <button onClick={async () => { if (confirm('İşletme tamamen silinsin mi?')) { await api.del(`/super/tenants/${t.id}`); load(); } }} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/10"><Trash2 className="h-4 w-4" /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {tab === 'requests' && (
          <div className="space-y-3">
            <p className="text-[11px] text-slate-400">
              Müşteri paketini yükseltmek veya düşürmek istediğinde buraya düşer. Ödemeyi aldıktan sonra “Onayla ve uygula” ile lisansı güncelleyebilir ya da “Lisans” ekranından özel süre tanımlayabilirsiniz.
            </p>
            <div className="overflow-x-auto rounded-2xl border border-white/10">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-white/5 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">İşletme</th>
                    <th className="px-4 py-3">İstenen paket</th>
                    <th className="px-4 py-3">Mevcut</th>
                    <th className="px-4 py-3">Not</th>
                    <th className="px-4 py-3">Tarih</th>
                    <th className="px-4 py-3">Durum</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {requests.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Henüz talep yok.</td></tr>
                  )}
                  {requests.map((r) => (
                    <tr key={r.id} className="hover:bg-white/5">
                      <td className="px-4 py-3">
                        <p className="font-semibold">{r.tenant_name}</p>
                        <p className="text-[11px] text-slate-500">{r.owner_username} · {r.owner_email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="brand">{r.requested_plan}</Badge>
                          <Badge tone={r.request_type === 'downgrade' ? 'slate' : 'green'}>
                            {r.request_type === 'downgrade' ? 'Düşürme' : 'Yükseltme'}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">{r.current_plan || '—'}</td>
                      <td className="max-w-[220px] px-4 py-3 text-xs text-slate-400">{r.note || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-400">{new Date(r.created_at).toLocaleString('tr-TR')}</td>
                      <td className="px-4 py-3">
                        <Badge tone={r.status === 'pending' ? 'amber' : r.status === 'contacted' ? 'brand' : 'slate'}>
                          {r.status === 'pending' ? 'Bekliyor' : r.status === 'contacted' ? 'İletişimde' : 'Kapatıldı'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {r.status !== 'closed' && (
                          <button
                            onClick={() => approveRequest(r.id)}
                            className="mr-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                          >
                            Onayla ve uygula
                          </button>
                        )}
                        {r.status !== 'contacted' && r.status !== 'closed' && (
                          <button
                            onClick={() => updateRequest(r.id, 'contacted')}
                            className="mr-1 rounded-lg border border-brand-500/40 bg-brand-500/10 px-2 py-1 text-[11px] font-semibold text-brand-300 hover:bg-brand-500/20"
                          >
                            İletişime geçtim
                          </button>
                        )}
                        {r.status !== 'closed' && (
                          <button
                            onClick={() => updateRequest(r.id, 'closed')}
                            className="rounded-lg border border-slate-500/40 bg-slate-500/10 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-500/20"
                          >
                            Kapat
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'site' && (
          <Card className="p-5 text-slate-900">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold"><Settings className="h-4 w-4" /> Site ve vitrin ayarları</h2>
            <div className={`mb-5 rounded-2xl border p-4 ${settings.maintenance_mode === '1' ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    Bakım Modu
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${settings.maintenance_mode === '1' ? 'bg-red-600 text-white' : 'bg-emerald-100 text-emerald-700'}`}>
                      {settings.maintenance_mode === '1' ? 'AÇIK' : 'KAPALI'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">Açıkken ziyaretçiler bakım ekranı görür; süper admin paneli etkilenmez.</p>
                </div>
                <Button variant={settings.maintenance_mode === '1' ? 'primary' : 'success'} onClick={toggleMaintenance}>
                  {settings.maintenance_mode === '1' ? 'Bakım Modunu Kapat' : 'Bakım Modunu Aç'}
                </Button>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {SITE_KEYS.map((f) => (
                <div key={f.key} className={f.type === 'textarea' ? 'md:col-span-2' : ''}>
                  <Label>{f.label}</Label>
                  {f.type === 'textarea' ? (
                    <Textarea rows={3} value={settings[f.key] || ''} onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })} />
                  ) : (
                    <Input value={settings[f.key] || ''} onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })} />
                  )}
                </div>
              ))}
            </div>
            <Button className="mt-4" onClick={saveSettings}>Kaydet</Button>
          </Card>
        )}
      </div>

      <LicenseModal tenant={licenseModal} onClose={() => setLicenseModal(null)} onSaved={() => { setLicenseModal(null); notify('Lisans güncellendi.'); load(); }} />
      <ExtraContactsModal tenant={extraModal} onClose={() => setExtraModal(null)} onSaved={() => { setExtraModal(null); notify('Ek kişi kontenjanı güncellendi.'); load(); }} />
      <TempAccessModal tenant={tempModal} onClose={() => setTempModal(null)} onSaved={() => { setTempModal(null); notify('VIP demo açıldı.'); load(); }} />
      <ResetPasswordModal tenant={resetModal} onClose={() => setResetModal(null)} onReset={() => load()} />
    </div>
  );
}

function generatePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+?';
  const all = upper + lower + digits + symbols;
  const randInt = (max: number) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  };
  const pick = (s: string) => s[randInt(s.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 14) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function ResetPasswordModal({ tenant, onClose, onReset }: { tenant: SuperTenant | null; onClose: () => void; onReset: () => void }) {
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [forceChange, setForceChange] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<{ password: string; message: string; emailSent?: boolean; emailDetail?: string } | null>(null);

  useEffect(() => {
    if (tenant) {
      setPassword('');
      setPhone('');
      setForceChange(true);
      setBusy(false);
      setSendingEmail(false);
      setError('');
      setCopied(false);
      setResult(null);
    }
  }, [tenant]);

  if (!tenant) return null;

  const locked = busy || sendingEmail;
  const activePassword = result?.password || password;
  const waMessage = `Merhaba, Polimersoft Doğum Günü hesabınızın şifresi sıfırlandı. Geçici şifreniz: ${activePassword}. İlk girişte şifrenizi değiştirmeniz gerekiyor. Giriş: https://dogumgunu.polimersoft.com`;

  const copyPassword = async () => {
    if (!activePassword) return;
    try {
      await navigator.clipboard.writeText(activePassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Panoya kopyalanamadı. Şifreyi elle seçip kopyalayın.');
    }
  };

  const submit = async (sendEmailFlag: boolean) => {
    setError('');
    const chosen = password.trim();
    if (chosen && chosen.length < 8) {
      setError('Şifre en az 8 karakter olmalıdır.');
      return;
    }
    if (sendEmailFlag) setSendingEmail(true);
    else setBusy(true);
    try {
      const res = await api.post<{
        ok: boolean;
        password: string;
        mustChangePassword: boolean;
        emailSent?: boolean;
        emailDetail?: string;
      }>(`/super/tenants/${tenant.id}/reset-password`, {
        password: chosen || undefined,
        mustChangePassword: forceChange,
        sendEmail: sendEmailFlag,
      });
      setPassword(res.password);
      setResult({
        password: res.password,
        emailSent: res.emailSent,
        emailDetail: res.emailDetail,
        message: sendEmailFlag
          ? res.emailSent
            ? 'Şifre sıfırlandı ve yeni şifre e-posta ile gönderildi.'
            : `Şifre sıfırlandı ancak e-posta gönderilemedi: ${res.emailDetail || 'bilinmeyen hata'}`
          : 'Şifre sıfırlandı. Aşağıdaki geçici şifreyi kullanıcıya iletebilirsiniz.',
      });
      onReset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setSendingEmail(false);
    }
  };

  const sendWhatsApp = () => {
    if (!result?.password) return;
    const raw = phone.replace(/\D/g, '');
    if (!raw) {
      setError('WhatsApp için telefon numarası girin.');
      return;
    }
    const intl = raw.startsWith('0') ? `90${raw.slice(1)}` : raw;
    window.open(`https://wa.me/${intl}?text=${encodeURIComponent(waMessage)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <Modal open={!!tenant} onClose={() => !locked && onClose()} title={`Şifre Sıfırla · ${tenant.name}`}>
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Sahip: <b>{tenant.owner_username || '—'}</b>
          {tenant.owner_email ? ` · ${tenant.owner_email}` : ''}
        </div>

        <div>
          <Label>Yeni şifre</Label>
          <div className="flex gap-2">
            <Input
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setResult(null);
                setError('');
              }}
              placeholder="Boş bırakırsanız güvenli şifre üretilir"
              className="font-mono"
              disabled={locked}
            />
            <Button type="button" variant="secondary" size="sm" onClick={copyPassword} disabled={!activePassword || locked} className="shrink-0">
              <Copy className="h-3.5 w-3.5" /> {copied ? 'Kopyalandı' : 'Kopyala'}
            </Button>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => {
              setPassword(generatePassword());
              setResult(null);
              setError('');
            }}
            disabled={locked}
          >
            <Sparkles className="h-3.5 w-3.5" /> Otomatik Güvenli Şifre Oluştur
          </Button>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            En az 12 karakter; 0/O/o/l/I/1 benzeri karakterler kullanılmaz. Büyük harf, küçük harf, rakam ve sembol garantilidir.
          </p>
        </div>

        <div>
          <Label>Telefon (WhatsApp)</Label>
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="905XXXXXXXXX"
            inputMode="tel"
            disabled={locked}
          />
          <p className="mt-1 text-[11px] text-slate-400">Ülke koduyla girin (ör. 905XXXXXXXXX).</p>
        </div>

        <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
          <input
            type="checkbox"
            checked={forceChange}
            onChange={(e) => setForceChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-500"
          />
          <span>
            <b>İlk girişte şifresini değiştirmeye zorla</b>
            <br />
            <span className="text-slate-500">Kullanıcı giriş yaptığında önce yeni şifre belirlemek zorunda kalır.</span>
          </span>
        </label>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

        {result && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="flex items-start gap-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{result.message}</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2">
              <code className="select-all break-all font-mono text-sm font-bold text-slate-900">{result.password}</code>
              <button type="button" onClick={copyPassword} className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" title="Kopyala">
                <Copy className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="button" variant="success" onClick={() => submit(false)} disabled={locked}>
            <KeyRound className="h-4 w-4" /> {busy ? 'Sıfırlanıyor…' : result ? 'Yeniden Sıfırla' : 'Şifreyi Sıfırla'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => submit(true)} disabled={locked}>
            <Mail className="h-4 w-4" /> {sendingEmail ? 'Gönderiliyor…' : 'E-posta ile Gönder'}
          </Button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="success" onClick={sendWhatsApp} disabled={!result?.password || locked} className="flex-1">
            <MessageCircle className="h-4 w-4" /> WhatsApp&apos;tan Gönder
          </Button>
          <Button type="button" variant="ghost" onClick={onClose} disabled={locked} className="sm:w-28">
            Kapat
          </Button>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-400">
          Şifre düz metin olarak saklanmaz. Sıfırlama, kullanıcının mevcut oturumlarını geçersiz kılar. WhatsApp butonu yalnızca sıfırlama tamamlandıktan sonra kullanılabilir.
        </p>
      </div>
    </Modal>
  );
}

function ExtraContactsModal({ tenant, onClose, onSaved }: { tenant: SuperTenant | null; onClose: () => void; onSaved: () => void }) {
  const [extra, setExtra] = useState('0');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (tenant) setExtra(String(tenant.extra_contacts || 0));
  }, [tenant]);

  if (!tenant) return null;
  const base = PLANS[(tenant.plan as PlanId)]?.maxContacts ?? null;
  const total = base === null ? 'Sınırsız' : `${base + (Number(extra) || 0)} kişi`;

  const submit = async () => {
    setBusy(true);
    try {
      await api.put(`/super/tenants/${tenant.id}/extra-contacts`, { extra: Number(extra) || 0 });
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!tenant} onClose={onClose} title={`Ek kişi kontenjanı · ${tenant.name}`}>
      <div className="space-y-3">
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Paket: <b>{tenant.plan || 'yok'}</b> · {base === null ? 'sınırsız' : `${base} kişi`} · Kullanılan: <b>{tenant.contact_count}</b>
        </div>
        <div>
          <Label>Ek kişi sayısı (paket limitine eklenir)</Label>
          <Input type="number" min={0} max={100000} value={extra} onChange={(e) => setExtra(e.target.value)} />
          <p className="mt-1 text-[11px] text-slate-400">Yeni toplam limit: {total}</p>
        </div>
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          Aynı pakette kalan müşteriler için cüzi ücretle ek kontenjan verin; bu değer yeni pakete geçilince sıfırlanmaz, siz istediğinizde güncellersiniz.
        </p>
        <Button full onClick={submit} disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Button>
      </div>
    </Modal>
  );
}

function TempAccessModal({ tenant, onClose, onSaved }: { tenant: SuperTenant | null; onClose: () => void; onSaved: () => void }) {
  const PRESETS = [2, 24, 48, 72];
  const [preset, setPreset] = useState<number | null>(24);
  const [customHours, setCustomHours] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (tenant) {
      setPreset(24);
      setCustomHours('');
      setNote('');
      setError('');
    }
  }, [tenant]);

  if (!tenant) return null;

  const effectiveHours = customHours.trim() !== '' ? Number(customHours) : preset;
  const valid = effectiveHours !== null && Number.isFinite(effectiveHours) && effectiveHours > 0 && effectiveHours <= 2160;

  const submit = async () => {
    if (!valid) {
      setError('Geçerli bir süre girin (0 ile 2160 saat arasında).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.post(`/super/tenants/${tenant.id}/temp-access`, { hours: effectiveHours, note });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!tenant} onClose={onClose} title={`Tüm Özellikleri Aç · ${tenant.name}`}>
      <div className="space-y-3">
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Mevcut paket: <b>{tenant.plan || 'yok'}</b>
          {tenant.end_date ? ` · Bitiş: ${new Date(tenant.end_date).toLocaleDateString('tr-TR')}` : ''}
        </div>

        <div>
          <Label>Hazır süre</Label>
          <div className="grid grid-cols-4 gap-2">
            {PRESETS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => { setPreset(h); setCustomHours(''); setError(''); }}
                className={cn(
                  'rounded-xl border px-2 py-2 text-xs font-semibold transition-colors',
                  customHours.trim() === '' && preset === h
                    ? 'border-brand-500 bg-brand-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {h} Saat
              </button>
            ))}
          </div>
        </div>

        <div>
          <Label>Özel süre (saat)</Label>
          <div className="relative">
            <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="number"
              min={0.5}
              max={2160}
              step={0.5}
              placeholder="Örn. 6 (en fazla 2160 saat)"
              className="pl-9"
              value={customHours}
              onChange={(e) => { setCustomHours(e.target.value); setError(''); }}
            />
          </div>
          {customHours.trim() !== '' && (
            <p className="mt-1 text-[11px] text-slate-500">Seçili süre: {valid ? `${effectiveHours} saat` : 'geçersiz'}</p>
          )}
        </div>

        <div>
          <Label>Not (opsiyonel)</Label>
          <Textarea rows={2} placeholder="Örn. Demo görüşmesi için 48 saat açıldı" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Müşterinin mevcut paketi, bitiş tarihi ve deneme süresi değiştirilmez. Süre boyunca tüm özellikler açık ve tüm sayısal limitler sınırsız olur; süre dolunca otomatik olarak eski paket limitlerine döner.
        </p>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

        <Button full onClick={submit} disabled={busy || !valid}>{busy ? 'Açılıyor…' : 'Onayla ve Aç'}</Button>
      </div>
    </Modal>
  );
}

function LicenseModal({ tenant, onClose, onSaved }: { tenant: SuperTenant | null; onClose: () => void; onSaved: () => void }) {
  const [plan, setPlan] = useState<PlanId>('yearly');
  const [mode, setMode] = useState<'extend' | 'supersede'>('supersede');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (tenant) { setPlan((tenant.plan as PlanId) || 'yearly'); } }, [tenant]);
  if (!tenant) return null;

  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/super/tenants/${tenant.id}/license`, { plan, mode });
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!tenant} onClose={onClose} title={`Lisans yönetimi · ${tenant.name}`}>
      <div className="space-y-3">
        <div><Label>Paket</Label>
          <Select value={plan} onChange={(e) => setPlan(e.target.value as PlanId)}>
            {PLAN_ORDER.map((p) => <option key={p} value={p}>{p} ({PLANS[p].days} gün)</option>)}
          </Select>
        </div>
        <div><Label>Uygulama şekli</Label>
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'extend' | 'supersede')}>
            <option value="extend">Mevcut bitişe ekle (uzat)</option>
            <option value="supersede">Eski paketi geçersiz kıl, bugünden başlat</option>
          </Select>
        </div>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">Aynı anda yalnızca bir aktif lisans geçerli olur; önceki aktif lisans otomatik "superseded" olur.</p>
        <Button full onClick={submit} disabled={busy}>{busy ? 'Kaydediliyor…' : 'Lisansı uygula'}</Button>
      </div>
    </Modal>
  );
}
