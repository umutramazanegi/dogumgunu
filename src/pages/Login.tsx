import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Cake, MessageCircle, ShieldCheck, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { Captcha } from '../components/Captcha';
import { Button, Input, Label } from '../components/ui';
import { navigate } from '../lib/router';
import { api } from '../lib/api';

type Mode = 'login' | 'register';

const OAUTH_ERROR_KEYS: Record<string, string> = {
  disabled: 'login.googleErrDisabled',
  denied: 'login.googleErrDenied',
  state: 'login.googleErrState',
  token: 'login.googleErrToken',
  email: 'login.googleErrEmail',
  inactive: 'login.googleErrInactive',
  signup: 'login.googleErrSignup',
  license: 'login.googleErrLicense',
};

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.69 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.05l3.01-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}

export function Login() {
  const { t } = useI18n();
  const [oauthErrorCode] = useState(() => new URLSearchParams(window.location.search).get('oauth_error'));
  const oauthErrorMessage = oauthErrorCode ? t(OAUTH_ERROR_KEYS[oauthErrorCode] || 'login.googleErrGeneric') : '';
  const kvkkNoteParts = t('login.googleKvkk').split('{kvkk}');
  const [mode, setMode] = useState<Mode>(() => (window.location.search.includes('register=1') ? 'register' : 'login'));
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const [kvkk, setKvkk] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Giriş · Polimersoft';
  }, []);

  const onCaptcha = (v: { id: string; answer: string; token: string }) => {
    setCaptchaId(v.id);
    setCaptchaAnswer(v.answer);
    setCaptchaToken(v.token);
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await api.post<{ role: string; mustChangePassword?: boolean }>('/auth/login', {
          username, password, captchaId, captcha: captchaAnswer, turnstileToken: captchaToken,
        });
        navigate(res.role === 'super_admin' && !res.mustChangePassword ? '/super-admin' : '/app');
      } else {
        if (!kvkk) {
          setError("KVKK Aydınlatma Metni'ni okuduğunuzu işaretlemeniz gerekir.");
          return;
        }
        const res = await api.post<{ pending?: boolean; verified?: boolean; devCode?: string }>('/auth/register', {
          username, email, password, kvkk, marketing, captchaId, captcha: captchaAnswer, turnstileToken: captchaToken,
        });
        if (res.verified) {
          navigate('/app');
          return;
        }
        setStep('otp');
        setInfo(res.devCode ? `Geliştirme kodu: ${res.devCode}` : 'E-postanıza gönderilen kodu girin.');
      }
    } catch (err) {
      const e2 = err as Error & { code?: string };
      if (e2.code === 'EMAIL_UNVERIFIED') {
        setStep('otp');
        setInfo('E-posta doğrulaması gerekiyor. Kodu girin veya tekrar gönderin.');
      } else {
        setError(e2.message);
      }
      setCaptchaReset((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const submitOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post('/auth/verify', { username, code });
      navigate('/app');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError('');
    try {
      const res = await api.post<{ devCode?: string; verified?: boolean }>('/auth/resend', { username });
      if (res.verified) {
        navigate('/app');
        return;
      }
      setInfo(res.devCode ? `Geliştirme kodu: ${res.devCode}` : 'Yeni kod gönderildi.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Left / brand */}
      <div className="relative hidden overflow-hidden bg-slate-900 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 opacity-30 grid-dots" />
        <div className="relative">
          <a href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500"><Cake className="h-5 w-5" /></span>
            <span className="text-lg font-extrabold">Polimersoft</span>
          </a>
          <h2 className="mt-16 max-w-md text-4xl font-extrabold leading-tight">
            Müşterinizi unutmayın.<br />Cironuzu artırın.
          </h2>
          <p className="mt-4 max-w-md text-sm text-slate-300">
            WhatsApp, Telegram ve e-posta ile otomatik kutlama. Kupon ekleyin, müşteri geri kazanın.
          </p>
          <div className="mt-8 space-y-3">
            {['7 gün ücretsiz deneme', 'Otomatik gönderim altyapısı', 'KVKK uyumlu veri izolasyonu'].map((x) => (
              <div key={x} className="flex items-center gap-2 text-sm text-slate-200">
                <Check className="h-4 w-4 text-emerald-400" /> {x}
              </div>
            ))}
          </div>
        </div>
        <div className="relative rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center gap-2 text-xs text-emerald-300"><Sparkles className="h-4 w-4" /> Canlı otomasyon</div>
          <div className="mt-3 rounded-xl bg-slate-800/70 p-3 text-xs leading-relaxed text-slate-200">
            Merhaba Ayşe, doğum günün kutlu olsun! 🎉
            <div className="mt-2 inline-block rounded-md bg-amber-400/20 px-2 py-1 font-mono text-[11px] text-amber-300">DOGUM20-A7F3</div>
          </div>
        </div>
      </div>

      {/* Right / form */}
      <div className="flex flex-col bg-white">
        <div className="flex items-center justify-between px-5 py-4">
          <button onClick={() => navigate('/')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900">
            <ArrowLeft className="h-4 w-4 rtl-flip" /> {t('common.back')}
          </button>
          <LanguageSwitcher />
        </div>

        <div className="flex flex-1 items-center justify-center px-5 pb-12">
          <div className="w-full max-w-sm fade-in">
            <div className="lg:hidden">
              <div className="mb-6 flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Cake className="h-5 w-5" /></span>
                <span className="text-lg font-extrabold text-slate-900">Polimersoft</span>
              </div>
            </div>

            {step === 'form' ? (
              <>
                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                  {mode === 'login' ? t('login.title') : t('login.registerBtn')}
                </h1>
                <p className="mt-1 text-sm text-slate-500">{t('login.sub')}</p>

                {oauthErrorMessage && (
                  <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{oauthErrorMessage}</p>
                )}

                <a
                  href="/api/auth/google"
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-6 py-3 text-base font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2"
                >
                  <GoogleIcon /> {t('login.google')}
                </a>
                <p className="mt-2 text-center text-[11px] leading-relaxed text-slate-400">
                  {kvkkNoteParts[0]}
                  <a href="/kvkk" target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
                    {t('legal.kvkk')}
                  </a>
                  {kvkkNoteParts[1] ?? ''}
                </p>

                <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <span className="h-px flex-1 bg-slate-200" />
                  {t('login.or')}
                  <span className="h-px flex-1 bg-slate-200" />
                </div>

                <form onSubmit={submitForm} className="space-y-4">
                  <div>
                    <Label>{t('login.username')}</Label>
                    <Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="username" placeholder="isletme_adi" />
                  </div>
                  {mode === 'register' && (
                    <div>
                      <Label>{t('login.email')}</Label>
                      <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="ornek@isletme.com" />
                    </div>
                  )}
                  <div>
                    <Label>{t('login.password')}</Label>
                    <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="••••••••" minLength={mode === 'register' ? 8 : undefined} />
                  </div>
                  <Captcha onChange={onCaptcha} resetSignal={captchaReset} />

                  {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
                  {info && <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs font-medium text-brand-700">{info}</p>}

                  {mode === 'register' && (
                    <>
                      <label className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                        <input type="checkbox" checked={kvkk} onChange={(e) => setKvkk(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-500" />
                        <span>
                          <a href="/kvkk" target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">KVKK Aydınlatma Metni</a>&apos;ni okudum, aydınlatıldım.
                        </span>
                      </label>
                      <label className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                        <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-500" />
                        <span>Ürün, kampanya ve duyurular hakkında e-posta veya SMS ile bilgilendirilmek istiyorum. Bu izni dilediğim zaman geri alabileceğimi biliyorum.</span>
                      </label>
                    </>
                  )}
                  <Button type="submit" full size="lg" disabled={busy}>
                    {busy ? t('common.loading') : mode === 'login' ? t('login.btn') : t('login.registerBtn')}
                  </Button>
                </form>

                <p className="mt-4 text-center text-xs text-slate-500">
                  {mode === 'login' ? (
                    <button onClick={() => { setMode('register'); setError(''); }} className="font-semibold text-brand-600 hover:underline">{t('login.toRegister')}</button>
                  ) : (
                    <button onClick={() => { setMode('login'); setError(''); }} className="font-semibold text-brand-600 hover:underline">{t('login.toLogin')}</button>
                  )}
                </p>
                <p className="mt-5 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t('login.terms')}
                </p>
              </>
            ) : (
              <>
                <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <MessageCircle className="h-6 w-6" />
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{t('login.otpTitle')}</h1>
                <p className="mt-1 text-sm text-slate-500">{t('login.otpSub')}</p>

                <form onSubmit={submitOtp} className="mt-6 space-y-4">
                  <div>
                    <Label>Doğrulama kodu</Label>
                    <Input value={code} onChange={(e) => setCode(e.target.value)} required inputMode="numeric" maxLength={6} placeholder="123456" className="text-center font-mono text-lg tracking-[0.4em]" />
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                      E-posta gelmediyse spam / gereksiz klasörünü kontrol etmeyi unutmayın.
                    </p>
                  </div>
                  {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
                  {info && <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs font-medium text-brand-700">{info}</p>}
                  <Button type="submit" full size="lg" disabled={busy}>{busy ? t('common.loading') : t('login.verify')}</Button>
                  <Button type="button" variant="ghost" full onClick={resend}>{t('login.resend')}</Button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
