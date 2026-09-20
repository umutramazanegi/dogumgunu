export interface BirthdayPerson {
  id: string;
  name: string;
  birthDate: string; // YYYY-MM-DD
  telegramChatId?: string; 
  reminderDaysBefore: number; 
  notifyOnBirthday: boolean;
  notes?: string;
  category?: 'Aile' | 'Arkadaş' | 'İş' | 'Akraba' | 'Diğer';
  createdAt: string;
}

export interface TelegramSettings {
  botToken: string;
  defaultChatId: string;
  birthdayTemplate: string;
  reminderTemplate: string;
  autoNotifyEnabled: boolean;
  birthdayNotifyTime?: string; // HH:mm
  reminderNotifyTime?: string; // HH:mm
}

export interface ZodiacSign {
  name: string;
  symbol: string;
  element: string;
}

export interface AuthResponse {
  token: string;
  userId: string;
  username: string;
}

export interface UserData {
  id: string;
  username: string;
  email?: string;
  role: 'admin' | 'user';
  licenseType: 'demo' | 'monthly' | 'quarterly' | 'yearly';
  licenseExpiresAt: string;
  isActive: boolean;
  createdAt: string;
}
