import React, { useState } from 'react';
import { 
  Lock, 
  User, 
  Mail, 
  ShieldCheck, 
  ArrowRight, 
  Loader2, 
  Cake, 
  Bell, 
  Smartphone, 
  Database, 
  MessageSquare,
  CheckCircle,
  Star,
  Zap,
  Shield
} from 'lucide-react';
import { login, register } from '../firebase';

interface AuthModalProps {
  onSuccess: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onSuccess }) => {
  const [showAuth, setShowAuth] = useState(false);
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    username: '',
    password: '',
    email: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (isLogin) {
        await login(formData.username, formData.password);
      } else {
        await register(formData.username, formData.password, formData.email);
      }
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Bir hata oluştu.');
    } finally {
      setLoading(false);
    }
  };

  if (!showAuth) {
    return (
      <div className="min-h-screen bg-white text-slate-900 font-sans selection:bg-blue-100">
        {/* Navbar */}
        <nav className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-200">
              <Cake className="w-5 h-5" />
            </div>
            <span className="font-bold text-xl tracking-tight">B-Day Tracker <span className="text-blue-600">Pro</span></span>
          </div>
          <button 
            onClick={() => { setIsLogin(true); setShowAuth(true); }}
            className="px-6 py-2.5 bg-slate-900 text-white text-sm font-bold rounded-full hover:bg-slate-800 transition-all shadow-md"
          >
            Giriş Yap
          </button>
        </nav>

        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-24 grid lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-8">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-blue-50 text-blue-700 rounded-full text-xs font-bold uppercase tracking-wider">
              <Star className="w-3 h-3 fill-current" />
              Sektörün En Gelişmiş Doğum Günü Takip Sistemi
            </div>
            <h1 className="text-5xl lg:text-7xl font-extrabold leading-[1.1] tracking-tight text-slate-900">
              Sevdiklerinizi <br /> 
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">Asla Unutmayın.</span>
            </h1>
            <p className="text-lg text-slate-600 leading-relaxed max-w-lg">
              Kişisel asistanınız sizin yerinize takip etsin. Telegram entegrasyonu ile otomatik kutlama mesajları ve hatırlatmalar cebinize gelsin.
            </p>
            <div className="flex flex-col sm:flex-row gap-4">
              <button 
                onClick={() => { setIsLogin(false); setShowAuth(true); }}
                className="px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-xl shadow-blue-200 transition-all flex items-center justify-center gap-2 group"
              >
                7 Günlük Demo Başlat
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </button>
              <a 
                href="https://t.me/BotFather" 
                target="_blank" 
                rel="noreferrer"
                className="px-8 py-4 bg-white border-2 border-slate-200 hover:border-slate-300 text-slate-700 font-bold rounded-2xl transition-all flex items-center justify-center gap-2"
              >
                Kendi Botunu Kur
                <MessageSquare className="w-5 h-5 text-blue-500" />
              </a>
            </div>
            <div className="flex items-center gap-6 pt-4">
              <div className="flex -space-x-3">
                {[1,2,3,4].map(i => (
                  <div key={i} className="w-10 h-10 rounded-full border-2 border-white bg-slate-200" />
                ))}
              </div>
              <div className="text-sm font-medium text-slate-500">
                <span className="text-slate-900 font-bold">500+</span> kişi bu sistemi kullanıyor
              </div>
            </div>
          </div>

          {/* Feature Illustration / Image */}
          <div className="relative">
            <div className="absolute -inset-4 bg-gradient-to-tr from-blue-500 to-indigo-500 rounded-[3rem] opacity-10 blur-3xl" />
            <div className="relative bg-white border border-slate-200 rounded-[2.5rem] shadow-2xl p-6 overflow-hidden">
              <div className="flex items-center justify-between mb-8">
                <div className="flex gap-1.5">
                  <div className="w-3 h-3 rounded-full bg-rose-400" />
                  <div className="w-3 h-3 rounded-full bg-amber-400" />
                  <div className="w-3 h-3 rounded-full bg-emerald-400" />
                </div>
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Live Dashboard Preview</div>
              </div>
              <div className="space-y-4">
                <div className="h-12 bg-slate-50 rounded-xl border border-slate-100 flex items-center px-4 justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xs">M</div>
                    <span className="text-xs font-bold">Mustafa Yılmaz</span>
                  </div>
                  <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold">Bugün!</span>
                </div>
                <div className="h-12 bg-slate-50 rounded-xl border border-slate-100 flex items-center px-4 justify-between opacity-60">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-xs">A</div>
                    <span className="text-xs font-bold">Ayşe Demir</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-bold">3 Gün Kaldı</span>
                </div>
              </div>
              <div className="mt-8 pt-8 border-t border-slate-100">
                <div className="bg-blue-600 rounded-2xl p-4 text-white">
                  <div className="flex items-center gap-2 mb-2">
                    <MessageSquare className="w-4 h-4 fill-white/20" />
                    <span className="text-[10px] font-bold uppercase">Telegram Bot Bildirimi</span>
                  </div>
                  <p className="text-xs leading-relaxed font-medium">
                    "🎂 Bugün Mustafa için doğum günü! Hatırlatma mesajı başarıyla gönderildi."
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Benefits Section */}
        <section className="bg-slate-50 py-24">
          <div className="max-w-7xl mx-auto px-6 text-center mb-16 space-y-4">
            <h2 className="text-3xl font-extrabold text-slate-900">Neden B-Day Tracker Pro?</h2>
            <p className="text-slate-500 max-w-2xl mx-auto">Sıradan bir takvimden çok daha fazlası. Tamamen otomatik, güvenli ve size özel.</p>
          </div>
          <div className="max-w-7xl mx-auto px-6 grid md:grid-cols-3 gap-8">
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow group">
              <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Zap className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold mb-3">Tam Otomasyon</h3>
              <p className="text-sm text-slate-500 leading-relaxed">
                Kişileri bir kez ekleyin, gerisini bize bırakın. Saat 00:00'da kutlama, 09:00'da hatırlatma mesajları otomatik gider.
              </p>
            </div>
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow group">
              <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Shield className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold mb-3">Kişiye Özel Bot</h3>
              <p className="text-sm text-slate-500 leading-relaxed">
                Kendi Telegram botunuzu saniyeler içinde bağlayın. Bildirimler sizin seçtiğiniz isim ve ikonla gönderilsin.
              </p>
            </div>
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow group">
              <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Database className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold mb-3">Güvenli MSSQL</h3>
              <p className="text-sm text-slate-500 leading-relaxed">
                Verileriniz size özel MSSQL veritabanında saklanır. Kimse sizin eklediğiniz özel tarihleri ve notları göremez.
              </p>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="py-24 max-w-7xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <div className="space-y-6">
              <h2 className="text-4xl font-extrabold text-slate-900 leading-tight">Müşterilerinize Profesyonel <br /> Bir Hizmet Sunun</h2>
              <div className="space-y-6 pt-4">
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold shrink-0">1</div>
                  <div>
                    <h4 className="font-bold text-slate-900">Hesabınızı Oluşturun</h4>
                    <p className="text-sm text-slate-500 mt-1">Saniyeler içinde kayıt olun ve 7 günlük ücretsiz demo süresini başlatın.</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold shrink-0">2</div>
                  <div>
                    <h4 className="font-bold text-slate-900">Telegram Botunu Bağlayın</h4>
                    <p className="text-sm text-slate-500 mt-1">@BotFather üzerinden aldığınız API anahtarını panele girin, bildirimleri özelleştirin.</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold shrink-0">3</div>
                  <div>
                    <h4 className="font-bold text-slate-900">Özel Günleri Ekleyin</h4>
                    <p className="text-sm text-slate-500 mt-1">Sınırsız kişi ekleyin, notlar alın ve kategorize edin. Gerisini sistem halletsin.</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="bg-slate-900 rounded-[3rem] p-12 text-white space-y-8 relative overflow-hidden">
               <div className="absolute top-0 right-0 w-64 h-64 bg-blue-600/20 blur-[100px] rounded-full" />
               <h3 className="text-3xl font-bold">Hemen Satın Almak İçin</h3>
               <p className="text-slate-400">Kurumsal lisans veya sınırsız paketler için bizimle Telegram üzerinden iletişime geçin.</p>
               <div className="space-y-4">
                 <div className="flex items-center gap-3 bg-white/5 p-4 rounded-2xl border border-white/10">
                   <CheckCircle className="w-5 h-5 text-emerald-400" />
                   <span className="text-sm font-medium">Ömür Boyu Lisans Seçeneği</span>
                 </div>
                 <div className="flex items-center gap-3 bg-white/5 p-4 rounded-2xl border border-white/10">
                   <CheckCircle className="w-5 h-5 text-emerald-400" />
                   <span className="text-sm font-medium">7/24 Teknik Destek</span>
                 </div>
                 <div className="flex items-center gap-3 bg-white/5 p-4 rounded-2xl border border-white/10">
                   <CheckCircle className="w-5 h-5 text-emerald-400" />
                   <span className="text-sm font-medium">Yüksek Güvenlikli MSSQL Altyapısı</span>
                 </div>
               </div>
               <a 
                 href="https://t.me/umutramazanegi" 
                 target="_blank" 
                 rel="noreferrer"
                 className="w-full py-4 bg-white text-slate-900 font-bold rounded-2xl hover:bg-slate-100 transition-all flex items-center justify-center gap-2"
               >
                 Satış Ekibiyle Görüş <MessageSquare className="w-4 h-4" />
               </a>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer className="border-t border-slate-100 py-12 text-center text-sm text-slate-500">
           © 2024 B-Day Tracker Pro. Tüm Hakları Saklıdır.
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background Decor */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-100/50 rounded-full blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-indigo-100/50 rounded-full blur-[120px]" />
      </div>

      <div className="w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl border border-slate-200 overflow-hidden relative z-10 animate-in fade-in zoom-in-95 duration-300">
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 p-8 text-white text-center relative overflow-hidden">
          <button 
            onClick={() => setShowAuth(false)}
            className="absolute left-4 top-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-all"
          >
            <ArrowRight className="w-4 h-4 rotate-180" />
          </button>
          <div className="w-16 h-16 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg border border-white/30">
            <Cake className="w-8 h-8 text-white animate-pulse" />
          </div>
          <h2 className="text-2xl font-bold">{isLogin ? 'Tekrar Hoş Geldiniz' : 'Aramıza Katılın'}</h2>
          <p className="text-blue-100 text-sm mt-2 opacity-90">
            {isLogin ? 'Lütfen bilgilerinizle giriş yapın.' : 'Ücretsiz deneme hesabınızı oluşturun.'}
          </p>
        </div>

        <div className="p-8">
          <div className="flex bg-slate-100 p-1 rounded-2xl mb-8">
            <button
              onClick={() => setIsLogin(true)}
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all ${
                isLogin ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Giriş Yap
            </button>
            <button
              onClick={() => setIsLogin(false)}
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all ${
                !isLogin ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Kayıt Ol
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 ml-1">Kullanıcı Adı</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <input
                  type="text"
                  required
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="kullanıcıadınız"
                />
              </div>
            </div>

            {!isLogin && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 ml-1">E-posta (Opsiyonel)</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                    placeholder="email@example.com"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 ml-1">Şifre</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <input
                  type="password"
                  required
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="••••••••"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 text-[11px] font-bold flex items-center gap-2 animate-shake">
                <ShieldCheck className="w-4 h-4" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-xl shadow-blue-200 transition-all flex items-center justify-center gap-2 mt-4 disabled:opacity-70"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  {isLogin ? 'Giriş Yap' : 'Hemen Başla'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <p className="mt-8 text-center text-[10px] text-slate-400 leading-relaxed font-medium uppercase tracking-wider">
            {isLogin ? 'Şifrenizi mi unuttunuz? Destek ekibiyle görüşün.' : 'Kayıt olarak kullanım şartlarını kabul etmiş sayılırsınız.'}
          </p>
        </div>
      </div>
    </div>
  );
};
