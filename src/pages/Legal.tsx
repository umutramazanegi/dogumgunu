import React, { useEffect, useState } from 'react';
import { ArrowLeft, Cake } from 'lucide-react';
import { useI18n } from '../i18n';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { navigate } from '../lib/router';
import { api, type PublicSite } from '../lib/api';
import { Button } from '../components/ui';

type LegalKind = 'kvkk' | 'cerez-politikasi' | 'gizlilik-politikasi' | 'kullanim-kosullari';

const TITLES: Record<LegalKind, string> = {
  kvkk: 'KVKK Aydınlatma Metni',
  'cerez-politikasi': 'Çerez Politikası',
  'gizlilik-politikasi': 'Gizlilik Politikası',
  'kullanim-kosullari': 'Kullanım Koşulları',
};

const DEFAULTS: Record<LegalKind, string> = {
  kvkk: `Veri Sorumlusu: Polimersoft

Polimersoft, 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") kapsamında veri sorumlusu olarak hareket eder. Bu metin, hizmetlerimiz kapsamında kişisel verilerinizin nasıl işlendiğini açıklar.

1. İşlenen Veriler
• Hesap bilgileri: kullanıcı adı, e-posta adresi.
• İşletme verileri: müşteri adı, doğum tarihi, telefon, e-posta, Telegram bilgisi ve notlar.
• Kullanım verileri: gönderim kayıtları ve hata günlükleri.

2. İşleme Amaçları
• Özel gün ve doğum günü otomasyonunun çalıştırılması.
• Hesap güvenliği, e-posta doğrulama ve kötüye kullanımın önlenmesi.
• Yasal yükümlülüklerin yerine getirilmesi.

3. Hukuki Sebep
Veriler, sözleşmenin ifası ve meşru menfaat hukuki sebeplerine dayanarak işlenir. Pazarlama iletileri yalnızca açık rızanız ile gönderilir.

4. Saklama Yeri ve Süresi
Veriler, Türkiye'de bulunan hizmet aldığımız sunucu altyapısında saklanır. Hesap ve işletme verileri üyelik süresi boyunca ve hesap kapatıldıktan sonra en fazla 2 yıl, pazarlama iznine ilişkin kayıtlar izin geri alınana kadar saklanır; yasal saklama süreleri bunun dışındadır. Sürenin sonunda veriler silinir, yok edilir veya anonim hâle getirilir.

5. Aktarım ve Güvenlik
Veriler yasal yükümlülükler dışında üçüncü kişilerle paylaşılmaz ve reklam amacıyla satılmaz. Yurt dışına aktarım yapılması hâlinde KVKK'nın ilgili hükümlerine uyulur. Erişim işletme bazında izole edilir; API anahtarları şifreli saklanır, parolalar geri döndürülemez biçimde hash'lenir. Sitemizde kullanılan Cloudflare Turnstile (CAPTCHA) ve WhatsApp gibi üçüncü taraf hizmetler, hizmetin çalışması için teknik verileri (IP adresi, tarayıcı bilgileri ve çerezler gibi) yurt dışındaki sağlayıcılara aktarabilir; bu aktarımlar KVKK'nın yurt dışına aktarım ve güvenlik önlemlerine ilişkin hükümlerine uygun olarak yapılır ve gerekli idari/teknik tedbirler uygulanır.

6. Haklarınız ve Başvuru
KVKK madde 11 kapsamında bilgi talebi, düzeltme, silme, yok etme ve itiraz haklarınızı info@polimersoft.com adresine yazılı olarak iletebilirsiniz; başvurular en geç 30 gün içinde yanıtlanır.

7. Ön Bilgilendirme ve Abonelik Koşulları
Paket fiyatları KDV dahildir ve Türk lirası cinsindendir. Hizmet dijitaldir; ödeme onaylandığında lisans hesabınıza elektronik olarak tanımlanır ve panel erişiminiz açılır. 6502 sayılı Kanun m.15/1-ğ ve Mesafeli Sözleşmeler Yönetmeliği uyarınca dijital hizmetin ifasına başlandığı anda cayma hakkı kullanılamaz; ifaya başlanmamışsa 14 gün içinde iade edilir. Abonelik süre sonunda otomatik yenilenmez; süre bitiminde yenileme talebiniz üzerine uzatılır.`,
  'cerez-politikasi': `Bu politika, Polimersoft hizmetlerinde kullanılan çerezleri açıklar.

1. Zorunlu Çerezler
Oturum yönetimi, güvenlik ve tercih hatırlama için gereklidir. Bu çerezler olmadan hizmet çalışmaz.

2. Analitik Çerezler
Sayfaların nasıl kullanıldığını anlamak ve deneyimi iyileştirmek için kullanılır. Yalnızca onayınızla etkinleşir.

3. Tercih Çerezleri
Dil ve çerez onayı gibi ayarlarınızı saklar.

4. Yönetim
Çerez banner'ındaki "Sadece zorunlu çerezler" seçeneğiyle analitik çerezleri kapatabilirsiniz. Tarayıcı ayarlarınızdan çerezleri silebilir veya engelleyebilirsiniz.`,
  'gizlilik-politikasi': `Polimersoft olarak gizliliğinizi önemsiyoruz.

1. Toplanan Bilgiler
Hizmeti kullanabilmeniz için gereken minimum bilgiyi toplarız: hesap bilgileri ve işletmenize ait müşteri kayıtları.

2. Kullanım
Bilgiler yalnızca hizmeti sunmak, güvenliği sağlamak ve destek vermek için kullanılır. Pazarlama amacıyla üçüncü taraflarla paylaşılmaz.

3. İzolasyon
Her işletmenin verisi kendi hesabı altında izole edilir. Bir işletme başka bir işletmenin kayıtlarına erişemez.

4. Saklama
Kayıtlar hizmet ilişkisi boyunca saklanır; hesap kapatıldığında makul süre içinde silinir.

5. İletişim
Gizlilikle ilgili sorularınız için info@polimersoft.com adresine yazabilirsiniz.`,
  'kullanim-kosullari': `Polimersoft Doğum Günü ve Özel Gün Otomasyonu hizmetini kullanarak aşağıdaki koşulları kabul edersiniz.

1. Hizmetin Kapsamı
Hizmet, işletmenizin müşteri ve personel kayıtlarına dayalı otomatik kutlama mesajları göndermenizi sağlar.

2. Hesap Güvenliği
Kullanıcı adı ve şifrenizin gizliliğinden siz sorumlusunuz. Yetkisiz erişimi fark ettiğinizde derhal bildirin.

3. Kabul Edilebilir Kullanım
Spam, yanıltıcı içerik veya izinsiz ileti gönderimi yasaktır. Kayıtların hukuka uygun toplandığından işletme sorumludur.

4. Lisans ve Ödeme
Paket süreleri ve limitleri satın aldığınız plana göre belirlenir. Süre bitiminde otomatik gönderim durur.

5. Sorumluluk
Üçüncü taraf mesajlaşma sağlayıcılarından kaynaklanan kesintilerden Polimersoft sorumlu tutulamaz.

6. Değişiklikler
Koşullar güncellenebilir; önemli değişiklikler e-posta ile bildirilir.`,
};

export function Legal({ kind }: { kind: LegalKind }) {
  const { t } = useI18n();
  const [site, setSite] = useState<PublicSite | null>(null);

  useEffect(() => {
    api.get<PublicSite>('/public/site').then(setSite).catch(() => setSite(null));
    document.title = `${TITLES[kind]} · Polimersoft`;
  }, [kind]);

  const map: Record<LegalKind, string | undefined> = {
    kvkk: site?.kvkk_text,
    'cerez-politikasi': site?.cookie_policy_text,
    'gizlilik-politikasi': site?.privacy_policy_text,
    'kullanim-kosullari': site?.terms_text,
  };
  const body = (map[kind] && map[kind]!.trim()) || DEFAULTS[kind];

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-slate-100">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <a href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white"><Cake className="h-4 w-4" /></span>
            <span className="font-extrabold text-slate-900">Polimersoft</span>
          </a>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>{t('nav.login')}</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-10">
        <button onClick={() => navigate('/')} className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4 rtl-flip" /> {t('common.back')}
        </button>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">{TITLES[kind]}</h1>
        <p className="mt-1 text-xs text-slate-400">Son güncelleme: {new Date().toLocaleDateString('tr-TR')} · Veri sorumlusu: Polimersoft</p>
        <article className="prose prose-slate mt-8 max-w-none whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{body}</article>
      </main>
      <footer className="border-t border-slate-100 px-4 py-6 text-center text-[11px] text-slate-500">
        Polimersoft · Gaziosmanpaşa, İstanbul · +90 543 507 33 42 · info@polimersoft.com
      </footer>
    </div>
  );
}
