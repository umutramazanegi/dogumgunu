import React, { useState, useEffect } from 'react';
import { X, Calendar, User, Bell, Tag, FileText, Check, AlertCircle } from 'lucide-react';
import { BirthdayPerson } from '../types';
import { calculateAge, getZodiacSign, formatBirthdayTurkish } from '../utils/birthday';

interface AddPersonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (personData: Omit<BirthdayPerson, 'id'>) => Promise<void>;
  initialDate?: string;
  initialPerson?: BirthdayPerson | null;
}

export const AddPersonModal: React.FC<AddPersonModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialDate,
  initialPerson,
}) => {
  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [reminderDaysBefore, setReminderDaysBefore] = useState<number>(3);
  const [notifyOnBirthday, setNotifyOnBirthday] = useState<boolean>(true);
  const [category, setCategory] = useState<'Aile' | 'Arkadaş' | 'İş' | 'Akraba' | 'Diğer'>('Arkadaş');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (initialPerson) {
      setName(initialPerson.name || '');
      setBirthDate(initialPerson.birthDate || '');
      setTelegramChatId(initialPerson.telegramChatId || '');
      setReminderDaysBefore(initialPerson.reminderDaysBefore ?? 3);
      setNotifyOnBirthday(initialPerson.notifyOnBirthday ?? true);
      setCategory(initialPerson.category || 'Arkadaş');
      setNotes(initialPerson.notes || '');
    } else {
      setName('');
      setBirthDate(initialDate || '1998-05-15');
      setTelegramChatId('');
      setReminderDaysBefore(3);
      setNotifyOnBirthday(true);
      setCategory('Arkadaş');
      setNotes('');
    }
    setErrorMessage('');
  }, [isOpen, initialPerson, initialDate]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMessage('Lütfen kişinin adını ve soyadını girin.');
      return;
    }
    if (!birthDate) {
      setErrorMessage('Lütfen geçerli bir doğum tarihi seçin.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      await onSave({
        name: name.trim(),
        birthDate,
        telegramChatId: telegramChatId.trim(),
        reminderDaysBefore,
        notifyOnBirthday,
        category,
        notes: notes.trim(),
        createdAt: initialPerson ? initialPerson.createdAt : new Date().toISOString(),
      });
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Kayıt sırasında bir sorun oluştu.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewAge = birthDate ? calculateAge(birthDate) : null;
  const previewZodiac = birthDate ? getZodiacSign(birthDate) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {initialPerson ? 'Kişiyi Düzenle' : 'Yeni Doğum Günü Ekle'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Doğum günü geldiğinde ve yaklaştığında Telegram bildirimi ayarlanır.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Ad Soyad */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Ad Soyad <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Örn: Elif Aksoy"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              />
            </div>
          </div>

          {/* Doğum Tarihi */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Doğum Tarihi <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="date"
                required
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              />
            </div>
            {birthDate && previewZodiac && (
              <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                <span className="font-medium text-slate-700">
                  {formatBirthdayTurkish(birthDate)}
                </span>
                <span>•</span>
                <span>Mevcut Yaş: <strong className="text-slate-800">{previewAge}</strong></span>
                <span>•</span>
                <span className="text-blue-600 font-medium">{previewZodiac.symbol} {previewZodiac.name} Burcu</span>
              </div>
            )}
          </div>

          {/* Kategori */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Kategori / Yakınlık
            </label>
            <div className="grid grid-cols-5 gap-2">
              {(['Aile', 'Arkadaş', 'İş', 'Akraba', 'Diğer'] as const).map((cat) => (
                <button
                  type="button"
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`py-1.5 text-xs font-medium rounded-xl border transition-all ${
                    category === cat
                      ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Bildirim Tercihleri */}
          <div className="bg-blue-50/50 p-3.5 rounded-xl border border-blue-100 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-blue-600" />
                Telegram Hatırlatma Süresi
              </span>
              <select
                value={reminderDaysBefore}
                onChange={(e) => setReminderDaysBefore(Number(e.target.value))}
                className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value={1}>1 gün önce</option>
                <option value={3}>3 gün önce</option>
                <option value={7}>1 hafta önce</option>
                <option value={0}>Sadece doğum günü günü</option>
              </select>
            </div>

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={notifyOnBirthday}
                onChange={(e) => setNotifyOnBirthday(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded-sm border-slate-300 focus:ring-blue-500"
              />
              <span className="text-xs text-slate-700 font-medium">
                Doğum günü geldiğinde saat 00:00'da Telegram'a kutlama mesajı gönder
              </span>
            </label>
          </div>

          {/* Özel Telegram Chat ID */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Özel Telegram Chat ID <span className="text-slate-400 font-normal">(İsteğe bağlı)</span>
            </label>
            <input
              type="text"
              value={telegramChatId}
              onChange={(e) => setTelegramChatId(e.target.value)}
              placeholder="Boş bırakılırsa genel bot chat ID kullanılır"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Bu kişiye özel bir Telegram grubuna veya belirli bir kullanıcıya bildirim gitmesi için Chat ID girebilirsiniz.
            </p>
          </div>

          {/* Notlar & Hediye Fikirleri */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Notlar & Hediye Fikirleri
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Örn: Parfüm veya kitap hediye edilebilir, doğum günü yemeği planlanacak..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all resize-none"
            />
          </div>

          {/* Modal Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm disabled:opacity-50 flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              {isSubmitting ? 'Kaydediliyor...' : initialPerson ? 'Güncelle' : 'Kişiyi Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
