import React, { useState } from 'react';
import {
  X,
  Cake,
  Calendar,
  Send,
  Edit2,
  Trash2,
  Bell,
  MessageSquare,
  Sparkles,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { BirthdayPerson, TelegramSettings } from '../types';
import {
  calculateAge,
  calculateTurningAge,
  formatBirthdayTurkish,
  getDaysUntilBirthday,
  getZodiacSign,
  isBirthdayToday
} from '../utils/birthday';
import { compileBirthdayMessage, sendTelegramMessage } from '../utils/telegram';

interface PersonDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  person: BirthdayPerson | null;
  settings: TelegramSettings;
  onEdit: (person: BirthdayPerson) => void;
  onDelete: (id: string) => Promise<void>;
}

export const PersonDetailModal: React.FC<PersonDetailModalProps> = ({
  isOpen,
  onClose,
  person,
  settings,
  onEdit,
  onDelete,
}) => {
  const [isSending, setIsSending] = useState(false);
  const [sendStatus, setSendStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  if (!isOpen || !person) return null;

  const currentAge = calculateAge(person.birthDate);
  const turningAge = calculateTurningAge(person.birthDate);
  const daysUntil = getDaysUntilBirthday(person.birthDate);
  const zodiac = getZodiacSign(person.birthDate);
  const isToday = isBirthdayToday(person.birthDate);

  const handleSendWishNow = async () => {
    const targetChatId = person.telegramChatId || settings.defaultChatId;
    if (!settings.botToken || !targetChatId) {
      setSendStatus({
        type: 'error',
        text: 'Telegram Bot Token veya Chat ID tanımlı değil. Lütfen Ayarlar sekmesinden belirleyin.',
      });
      return;
    }

    setIsSending(true);
    setSendStatus(null);

    const message = compileBirthdayMessage(
      isToday ? settings.birthdayTemplate : settings.reminderTemplate,
      person,
      daysUntil
    );

    const result = await sendTelegramMessage(settings.botToken, targetChatId, message);

    if (result.success) {
      setSendStatus({
        type: 'success',
        text: `Telegram mesajı başarıyla iletildi! (${person.name})`,
      });
    } else {
      setSendStatus({
        type: 'error',
        text: `Gönderim başarısız: ${result.message}`,
      });
    }
    setIsSending(false);
  };

  const handleDelete = async () => {
    await onDelete(person.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold text-lg shadow-xs">
              {person.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                {person.name}
                {person.category && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 bg-blue-100 text-blue-700 rounded-md">
                    {person.category}
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                <Calendar className="w-3.5 h-3.5" />
                {formatBirthdayTurkish(person.birthDate)} ({person.birthDate})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Info */}
        <div className="p-6 space-y-4 text-xs">
          {/* Status highlight */}
          <div
            className={`p-3.5 rounded-xl border flex items-center justify-between ${
              isToday
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : daysUntil <= 7
                ? 'bg-blue-50 border-blue-200 text-blue-900'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Cake className={`w-5 h-5 ${isToday ? 'text-rose-500 animate-bounce' : 'text-blue-600'}`} />
              <div>
                <div className="font-bold text-sm">
                  {isToday ? '🎉 Bugün Doğum Günü!' : `${daysUntil} gün kaldı`}
                </div>
                <div className="text-[11px] opacity-80">
                  {isToday ? `${turningAge}. yaşına girdi!` : `${turningAge}. yaşına basacak (Şu an ${currentAge})`}
                </div>
              </div>
            </div>

            <div className="text-right">
              <span className="text-sm font-bold block">{zodiac.symbol} {zodiac.name}</span>
              <span className="text-[10px] opacity-70">{zodiac.element} Grubu</span>
            </div>
          </div>

          {/* Details */}
          <div className="space-y-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-slate-700">
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-blue-600" />
                Telegram Hatırlatma:
              </span>
              <span className="font-semibold text-slate-800">
                {person.reminderDaysBefore ? `${person.reminderDaysBefore} gün önce` : 'Doğum gününde'}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                00:00 Doğum Günü Kutlaması:
              </span>
              <span className={`font-semibold ${person.notifyOnBirthday ? 'text-emerald-600' : 'text-slate-400'}`}>
                {person.notifyOnBirthday ? 'Aktif' : 'Pasif'}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-slate-500 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                Özel Telegram Chat:
              </span>
              <span className="font-mono text-slate-800">
                {person.telegramChatId || 'Varsayılan Chat ID'}
              </span>
            </div>

            {person.notes && (
              <div className="pt-2 border-t border-slate-200/60 text-slate-600">
                <span className="font-semibold block mb-0.5 text-slate-700">Notlar & Hediye:</span>
                <p className="italic bg-white p-2 rounded-lg border border-slate-200">
                  {person.notes}
                </p>
              </div>
            )}
          </div>

          {/* Send Status Alert */}
          {sendStatus && (
            <div
              className={`p-3 rounded-xl flex items-center gap-2 ${
                sendStatus.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {sendStatus.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{sendStatus.text}</span>
            </div>
          )}

          {/* Telegram Direct Send Action */}
          <button
            onClick={handleSendWishNow}
            disabled={isSending}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {isSending ? 'Gönderiliyor...' : 'Şimdi Telegram Bildirimi Gönder'}
          </button>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-100 flex items-center justify-between bg-slate-50">
          {!isConfirmingDelete ? (
            <>
              <button
                onClick={() => setIsConfirmingDelete(true)}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center gap-1.5 text-xs font-medium"
              >
                <Trash2 className="w-4 h-4" />
                Sil
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    onClose();
                    onEdit(person);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Düzenle
                </button>
                <button
                  onClick={onClose}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-xl transition-colors"
                >
                  Kapat
                </button>
              </div>
            </>
          ) : (
            <div className="w-full flex items-center justify-between">
              <span className="text-xs text-rose-600 font-semibold">Silmek istediğinize emin misiniz?</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsConfirmingDelete(false)}
                  className="px-3 py-1 text-xs text-slate-600 hover:bg-slate-200 rounded-lg"
                >
                  İptal
                </button>
                <button
                  onClick={handleDelete}
                  className="px-3 py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-2xs"
                >
                  Evet, Sil
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
