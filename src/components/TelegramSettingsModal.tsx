import React, { useState } from 'react';
import {
  X,
  Send,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  ExternalLink,
  Bot,
  Key,
  MessageSquare,
  Sparkles
} from 'lucide-react';
import { TelegramSettings } from '../types';
import { sendTelegramMessage } from '../utils/telegram';

interface TelegramSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: TelegramSettings;
  onSave: (newSettings: TelegramSettings) => Promise<void>;
}

export const TelegramSettingsModal: React.FC<TelegramSettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSave,
}) => {
  const [botToken, setBotToken] = useState(settings.botToken || '');
  const [defaultChatId, setDefaultChatId] = useState(settings.defaultChatId || '');
  const [birthdayTemplate, setBirthdayTemplate] = useState(settings.birthdayTemplate);
  const [reminderTemplate, setReminderTemplate] = useState(settings.reminderTemplate);
  const [autoNotifyEnabled, setAutoNotifyEnabled] = useState(settings.autoNotifyEnabled);
  const [birthdayNotifyTime, setBirthdayNotifyTime] = useState(settings.birthdayNotifyTime || '00:00');
  const [reminderNotifyTime, setReminderNotifyTime] = useState(settings.reminderNotifyTime || '09:00');

  const [testingStatus, setTestingStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [showGuide, setShowGuide] = useState(false);

  if (!isOpen) return null;

  const handleTestSend = async () => {
    if (!botToken.trim() || !defaultChatId.trim()) {
      setTestingStatus('error');
      setStatusMessage('Lütfen önce Telegram Bot Token ve Chat ID alanlarını doldurun.');
      return;
    }

    setTestingStatus('loading');
    setStatusMessage('Telegram botuna test mesajı gönderiliyor...');

    const testText = `🤖 <b>Doğum Günü Takipçisi - Bağlantı Başarılı!</b>\n\n🎉 Tebrikler! Telegram botunuz başarıyla sisteme bağlandı.\n\n📅 Doğum günleri yaklaştığında ve doğum günü geldiğinde bildirimleriniz ayarladığınız saatlerde bu sohbete otomatik olarak iletilecektir.`;

    const result = await sendTelegramMessage(botToken, defaultChatId, testText);

    if (result.success) {
      setTestingStatus('success');
      setStatusMessage('✅ Harika! Test mesajı Telegram hesabınıza başarıyla ulaştı.');
    } else {
      setTestingStatus('error');
      setStatusMessage(`❌ Hata: ${result.message}`);
    }
  };

  const handleSave = async () => {
    try {
      await onSave({
        botToken: botToken.trim(),
        defaultChatId: defaultChatId.trim(),
        birthdayTemplate,
        reminderTemplate,
        autoNotifyEnabled,
        birthdayNotifyTime,
        reminderNotifyTime
      });
      onClose();
    } catch (err: any) {
      setTestingStatus('error');
      setStatusMessage(`Kaydetme Hatası: ${err.message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-blue-50 to-indigo-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Telegram Bot & Bildirim Ayarları
              </h3>
              <p className="text-xs text-slate-500">
                Doğum günü yaklaştığında ve geldiğinde otomatik bildirim alacağınız bot ayarları
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-white/60 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Quick Guide Toggle */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <button
              type="button"
              onClick={() => setShowGuide(!showGuide)}
              className="w-full flex items-center justify-between text-xs font-semibold text-blue-700 hover:text-blue-800"
            >
              <span className="flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4" />
                Telegram Bot Token ve Chat ID Nasıl Alınır? (1 Dakikalık Rehber)
              </span>
              <span>{showGuide ? 'Gizle' : 'Göster'}</span>
            </button>

            {showGuide && (
              <div className="mt-3 pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-2">
                <p>
                  <strong>1. Bot Oluşturma:</strong> Telegram uygulamasında{' '}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 underline font-medium inline-flex items-center gap-0.5"
                  >
                    @BotFather <ExternalLink className="w-3 h-3" />
                  </a>{' '}
                  botunu açın. <code>/newbot</code> komutunu gönderip bir isim verin. Size verilen API Token'ı aşağıdaki alana yapıştırın.
                </p>
                <p>
                  <strong>2. Botu Başlatma:</strong> Oluşturduğunuz botun linkine tıklayın ve <code>/start</code> butonuna basın. (Botun size mesaj gönderebilmesi için bu adım zorunludur).
                </p>
                <p>
                  <strong>3. Chat ID Bulma:</strong> Kendi Telegram Chat ID numaranızı öğrenmek için{' '}
                  <a
                    href="https://t.me/userinfobot"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 underline font-medium inline-flex items-center gap-0.5"
                  >
                    @userinfobot <ExternalLink className="w-3 h-3" />
                  </a>{' '}
                  botuna <code>/start</code> gönderin. Size gelen <code>Id: 123456789</code> numarasını aşağıdaki alana yapıştırın.
                </p>
              </div>
            )}
          </div>

          {/* Bot Token Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Telegram Bot Token
            </label>
            <div className="relative">
              <Key className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="password"
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder="Örn: 7123456789:AAFn_XXXXXXX..."
                className="w-full pl-9 pr-3 py-2 text-xs font-mono border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              />
            </div>
          </div>

          {/* Default Chat ID */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Varsayılan Telegram Chat ID (Veya Grup ID'si)
            </label>
            <div className="relative">
              <MessageSquare className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={defaultChatId}
                onChange={(e) => setDefaultChatId(e.target.value)}
                placeholder="Örn: 123456789 veya -100123456789"
                className="w-full pl-9 pr-3 py-2 text-xs font-mono border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              />
            </div>
          </div>

          {/* Notification Times */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kutlama Saati (00:00)
              </label>
              <input
                type="time"
                value={birthdayNotifyTime}
                onChange={(e) => setBirthdayNotifyTime(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Hatırlatma Saati (09:00)
              </label>
              <input
                type="time"
                value={reminderNotifyTime}
                onChange={(e) => setReminderNotifyTime(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              />
            </div>
          </div>

          {/* Test Button & Status */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-600 font-medium">
                Girdiğiniz bilgilerin çalıştığını hemen doğrulayın:
              </span>
              <button
                type="button"
                onClick={handleTestSend}
                disabled={testingStatus === 'loading'}
                className="px-3.5 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {testingStatus === 'loading' ? 'Gönderiliyor...' : 'Test Mesajı Gönder'}
              </button>
            </div>

            {statusMessage && (
              <div
                className={`p-2.5 rounded-lg text-xs flex items-start gap-2 ${
                  testingStatus === 'success'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : testingStatus === 'error'
                    ? 'bg-rose-50 border border-rose-200 text-rose-800'
                    : 'bg-blue-50 border border-blue-200 text-blue-800'
                }`}
              >
                {testingStatus === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                )}
                <span>{statusMessage}</span>
              </div>
            )}
          </div>

          {/* Message Templates */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Mesaj Şablonları (HTML Destekli)
            </h4>
            <div className="text-[11px] text-slate-500">
              Kullanılabilir Değişkenler: <code>{'{isim}'}</code>, <code>{'{tarih}'}</code>, <code>{'{yas}'}</code>, <code>{'{kalan_gun}'}</code>, <code>{'{burc}'}</code>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Doğum Günü Kutlama Mesajı:
              </label>
              <textarea
                rows={2}
                value={birthdayTemplate}
                onChange={(e) => setBirthdayTemplate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none resize-none font-sans"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Yaklaşan Doğum Günü Hatırlatma Mesajı:
              </label>
              <textarea
                rows={2}
                value={reminderTemplate}
                onChange={(e) => setReminderTemplate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none resize-none font-sans"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/60 rounded-xl transition-colors"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm"
          >
            Ayarları Kaydet
          </button>
        </div>
      </div>
    </div>
  );
};
