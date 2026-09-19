import React, { useState, useEffect } from 'react';
import {
  Calendar as CalendarIcon,
  List,
  Plus,
  Bot,
  Server,
  Bell,
  Cake,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  RefreshCw,
  Send,
  LogOut,
  User as UserIcon,
  ShieldAlert,
  Clock
} from 'lucide-react';
import { BirthdayPerson, TelegramSettings, UserData } from './types';
import {
  subscribeToBirthdays,
  addBirthday,
  updateBirthday,
  deleteBirthday,
  getTelegramSettings,
  saveTelegramSettings,
  isAuthenticated,
  logout,
  getMe
} from './firebase';
import { CalendarView } from './components/CalendarView';
import { UpcomingListView } from './components/UpcomingListView';
import { AddPersonModal } from './components/AddPersonModal';
import { TelegramSettingsModal } from './components/TelegramSettingsModal';
import { PersonDetailModal } from './components/PersonDetailModal';
import { DokployGuideModal } from './components/DokployGuideModal';
import { AuthModal } from './components/AuthModal';
import { AdminPanel } from './components/AdminPanel';
import {
  getDaysUntilBirthday,
  isBirthdayToday
} from './utils/birthday';
import {
  checkAndDispatchNotifications,
  compileBirthdayMessage,
  sendTelegramMessage
} from './utils/telegram';

export default function App() {
  const [isAuth, setIsAuth] = useState(isAuthenticated());
  const [user, setUser] = useState<UserData | null>(null);
  const [birthdays, setBirthdays] = useState<BirthdayPerson[]>([]);
  const [settings, setSettings] = useState<TelegramSettings>({
    botToken: '',
    defaultChatId: '',
    birthdayTemplate: '',
    reminderTemplate: '',
    autoNotifyEnabled: true
  });
  const [activeTab, setActiveTab] = useState<'calendar' | 'list' | 'admin'>('calendar');

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalInitialDate, setAddModalInitialDate] = useState<string | undefined>(undefined);
  const [editingPerson, setEditingPerson] = useState<BirthdayPerson | null>(null);

  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState(false);
  const [isDokployModalOpen, setIsDokployModalOpen] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<BirthdayPerson | null>(null);

  // Status message / toast
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [isCheckingNotifications, setIsCheckingNotifications] = useState(false);

  // Initial data fetch
  useEffect(() => {
    if (!isAuth) return;

    const loadData = async () => {
      try {
        const [userData, s] = await Promise.all([
          getMe(),
          getTelegramSettings()
        ]);
        setUser(userData);
        setSettings(s);
      } catch (err) {
        console.error('Failed to load initial data:', err);
      }
    };
    loadData();

    const unsubscribe = subscribeToBirthdays((list) => {
      setBirthdays(list);
    });
    return () => unsubscribe();
  }, [isAuth]);

  if (!isAuth) {
    return <AuthModal onSuccess={() => {
      setIsAuth(true);
    }} />;
  }

  const isExpired = user && user.role !== 'admin' && new Date(user.licenseExpiresAt) < new Date();

  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Add or Update Person
  const handleSavePerson = async (personData: Omit<BirthdayPerson, 'id'>) => {
    try {
      if (editingPerson) {
        await updateBirthday(editingPerson.id, personData);
        showToast(`${personData.name} bilgileri başarıyla güncellendi!`);
      } else {
        await addBirthday(personData);
        showToast(`${personData.name} başarıyla kaydedildi!`);
      }
      setEditingPerson(null);
      setIsAddModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Kaydedilirken hata oluştu', 'error');
    }
  };

  // Delete Person
  const handleDeletePerson = async (id: string) => {
    try {
      await deleteBirthday(id);
      showToast('Kişi listeden silindi.');
      setSelectedPerson(null);
    } catch (err: any) {
      showToast('Silinirken hata oluştu', 'error');
    }
  };

  // Save Telegram Settings
  const handleSaveSettings = async (newSettings: TelegramSettings) => {
    try {
      await saveTelegramSettings(newSettings);
      setSettings(newSettings);
      showToast('Telegram ayarları kaydedildi!');
    } catch (err: any) {
      showToast('Ayarlar kaydedilemedi: ' + err.message, 'error');
      throw err;
    }
  };

  // Manual trigger to check and dispatch notifications immediately
  const handleManualCheck = async () => {
    setIsCheckingNotifications(true);
    try {
      const response = await fetch('/api/telegram/check-now', { method: 'POST' });
      if (response.ok) {
        showToast('Doğum günü bildirimleri başarıyla kontrol edildi ve gönderildi.');
      } else {
        showToast('Bildirim kontrolü başarısız oldu.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Bildirim kontrolü sırasında hata oluştu', 'error');
    } finally {
      setIsCheckingNotifications(false);
    }
  };

  // Quick Send from card
  const handleQuickSend = async (person: BirthdayPerson) => {
    const targetChatId = person.telegramChatId || settings.defaultChatId;
    if (!settings.botToken || !targetChatId) {
      showToast('Telegram Bot bilgileri eksik. Lütfen Ayarlar sekmesini açın.', 'error');
      setIsTelegramModalOpen(true);
      return;
    }

    const isToday = isBirthdayToday(person.birthDate);
    const days = getDaysUntilBirthday(person.birthDate);
    const text = compileBirthdayMessage(
      isToday ? settings.birthdayTemplate : settings.reminderTemplate,
      person,
      days
    );

    const res = await sendTelegramMessage(settings.botToken, targetChatId, text);
    if (res.success) {
      showToast(`${person.name} için Telegram mesajı başarıyla gönderildi!`);
    } else {
      showToast(`Gönderilemedi: ${res.message}`, 'error');
    }
  };

  // Stats calculation
  const todayBirthdays = birthdays.filter(b => isBirthdayToday(b.birthDate));
  const next7DaysBirthdays = birthdays.filter(b => {
    const d = getDaysUntilBirthday(b.birthDate);
    return d > 0 && d <= 7;
  });

  return (
    <div className="min-h-screen bg-slate-100/70 text-slate-900 pb-16">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div
            className={`px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 text-xs font-semibold ${
              toast.type === 'success'
                ? 'bg-emerald-900 text-white border-emerald-700'
                : toast.type === 'error'
                ? 'bg-rose-900 text-white border-rose-700'
                : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* Navigation Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Logo & Title */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Cake className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-none">
                Doğum Günü Takipçisi
              </h1>
              <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Otomatik Telegram Bildirim Sistemi
              </p>
            </div>
          </div>

          {/* Center Tabs: Takvim vs Liste */}
          <div className="hidden sm:flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              onClick={() => setActiveTab('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'calendar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="w-4 h-4 text-blue-600" />
              Takvim
            </button>
            <button
              onClick={() => setActiveTab('list')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'list'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-4 h-4 text-indigo-600" />
              Geri Sayım
            </button>
            {user?.role === 'admin' && (
              <button
                onClick={() => setActiveTab('admin')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'admin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-rose-600 hover:text-rose-900'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
                Admin Paneli
              </button>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            {/* License Info for Users */}
            {user?.role === 'user' && (
              <div className={`hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[10px] font-bold uppercase ${
                isExpired ? 'bg-rose-50 border-rose-200 text-rose-600' : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}>
                <Clock className="w-3.5 h-3.5" />
                {isExpired ? 'Lisans Doldu' : `${new Date(user.licenseExpiresAt).toLocaleDateString('tr-TR')} bitiş`}
              </div>
            )}
            <button
              onClick={() => setIsTelegramModalOpen(true)}
              title="Telegram Bot Ayarları"
              className={`p-2 sm:px-3 sm:py-2 text-xs font-semibold rounded-xl border transition-colors flex items-center gap-1.5 ${
                settings.botToken
                  ? 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
              }`}
            >
              <Bot className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="hidden md:inline">
                {settings.botToken ? 'Telegram Ayarları' : 'Telegram Bağla'}
              </span>
            </button>

            {/* Dokploy Guide */}
            <button
              onClick={() => setIsDokployModalOpen(true)}
              title="Dokploy Sunucu Kurulum Rehberi"
              className="p-2 sm:px-3 sm:py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl transition-colors flex items-center gap-1.5"
            >
              <Server className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="hidden md:inline">Dokploy Deploy</span>
            </button>

            {/* Add Person Button */}
            <button
              onClick={() => {
                setEditingPerson(null);
                setAddModalInitialDate(undefined);
                setIsAddModalOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Kişi Ekle</span>
            </button>

            {/* User & Logout */}
            <div className="h-8 w-[1px] bg-slate-200 mx-1 hidden md:block" />
            
            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
              <UserIcon className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-[11px] font-bold text-slate-700">{user?.username}</span>
            </div>

            <button
              onClick={() => logout()}
              title="Çıkış Yap"
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {isExpired && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-rose-600" />
            <div>
              <p className="text-sm font-bold">Lisans Süreniz Doldu!</p>
              <p className="text-xs">Uygulamayı kullanmaya devam etmek için lütfen yönetici ile iletişime geçin ve lisansınızı yenileyin.</p>
            </div>
          </div>
        )}

        {/* Mobile View Switcher */}
        <div className="flex sm:hidden items-center bg-slate-200/80 p-1 rounded-xl border border-slate-200">
          <button
            onClick={() => setActiveTab('calendar')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${
              activeTab === 'calendar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Takvim
          </button>
          <button
            onClick={() => setActiveTab('list')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${
              activeTab === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Liste
          </button>
          {user?.role === 'admin' && (
            <button
              onClick={() => setActiveTab('admin')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${
                activeTab === 'admin' ? 'bg-white text-rose-600 shadow-xs' : 'text-rose-600'
              }`}
            >
              Admin
            </button>
          )}
        </div>

        {activeTab === 'admin' && user?.role === 'admin' ? (
          <AdminPanel />
        ) : (
          <>
            {/* Dashboard Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Total Birthdays */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-500 font-medium">Toplam Kayıtlı Kişi</span>
              <div className="text-2xl font-bold text-slate-900 mt-0.5">{birthdays.length}</div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <CalendarIcon className="w-5 h-5" />
            </div>
          </div>

          {/* Card 2: Today's Birthdays */}
          <div
            className={`p-4 rounded-2xl border shadow-2xs flex items-center justify-between ${
              todayBirthdays.length > 0
                ? 'bg-rose-50/70 border-rose-200 text-rose-950'
                : 'bg-white border-slate-200'
            }`}
          >
            <div>
              <span className="text-xs font-medium text-slate-500">Bugün Doğanlar</span>
              <div className="text-2xl font-bold mt-0.5 text-rose-600">
                {todayBirthdays.length > 0 ? `${todayBirthdays.length} Kişi 🎉` : '0'}
              </div>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                todayBirthdays.length > 0
                  ? 'bg-rose-500 text-white'
                  : 'bg-slate-100 text-slate-400'
              }`}
            >
              <Cake className="w-5 h-5" />
            </div>
          </div>

          {/* Card 3: Next 7 Days */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-500 font-medium">Bu Hafta Yaklaşanlar</span>
              <div className="text-2xl font-bold text-amber-600 mt-0.5">
                {next7DaysBirthdays.length} Kişi
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
          </div>

          {/* Card 4: Telegram Status & Quick Check */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-500 font-medium">Telegram Bot Durumu</span>
              <div className="flex items-center gap-1.5 mt-1">
                <span
                  className={`w-2 h-2 rounded-full ${
                    settings.botToken ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="text-xs font-bold text-slate-800">
                  {settings.botToken ? 'Bağlı & Hazır' : 'Yapılandırılmadı'}
                </span>
              </div>
            </div>
            <button
              onClick={handleManualCheck}
              disabled={isCheckingNotifications}
              title="Doğum günü bildirimlerini hemen denetle ve gönder"
              className="p-2 text-blue-600 hover:bg-blue-50 rounded-xl transition-colors border border-blue-100"
            >
              <RefreshCw className={`w-4 h-4 ${isCheckingNotifications ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Today's Special Celebration Banner (if any today) */}
        {todayBirthdays.length > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-500 to-amber-500 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
                <Cake className="w-6 h-6 animate-bounce" />
              </div>
              <div>
                <h3 className="text-base font-bold">
                  Bugün {todayBirthdays.map(b => b.name).join(', ')} için doğum günü! 🎂
                </h3>
                <p className="text-xs text-white/90 mt-0.5">
                  Telegram kutlama mesajını hemen tek tıkla gönderebilirsiniz.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {todayBirthdays.map(person => (
                <button
                  key={person.id}
                  onClick={() => handleQuickSend(person)}
                  className="px-4 py-2 bg-white text-rose-600 hover:bg-white/90 text-xs font-bold rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  {person.name}'a Telegram Gönder
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Dynamic View: Calendar or List */}
        {activeTab === 'calendar' ? (
          <CalendarView
            birthdays={birthdays}
            onSelectPerson={(person) => setSelectedPerson(person)}
            onAddNewOnDate={(dateStr) => {
              setEditingPerson(null);
              setAddModalInitialDate(dateStr);
              setIsAddModalOpen(true);
            }}
            onSendWish={handleQuickSend}
          />
        ) : (
          <UpcomingListView
            birthdays={birthdays}
            onSelectPerson={(person) => setSelectedPerson(person)}
            onAddNew={() => {
              setEditingPerson(null);
              setAddModalInitialDate(undefined);
              setIsAddModalOpen(true);
            }}
            onSendWish={handleQuickSend}
          />
        )}
      </>
    )}
  </main>

      {/* Modals */}
      <AddPersonModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingPerson(null);
        }}
        onSave={handleSavePerson}
        initialDate={addModalInitialDate}
        initialPerson={editingPerson}
      />

      <TelegramSettingsModal
        isOpen={isTelegramModalOpen}
        onClose={() => setIsTelegramModalOpen(false)}
        settings={settings}
        onSave={handleSaveSettings}
      />

      <DokployGuideModal
        isOpen={isDokployModalOpen}
        onClose={() => setIsDokployModalOpen(false)}
      />

      <PersonDetailModal
        isOpen={!!selectedPerson}
        onClose={() => setSelectedPerson(null)}
        person={selectedPerson}
        settings={settings}
        onEdit={(person) => {
          setSelectedPerson(null);
          setEditingPerson(person);
          setIsAddModalOpen(true);
        }}
        onDelete={handleDeletePerson}
      />
    </div>
  );
}
