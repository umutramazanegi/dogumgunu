import { BirthdayPerson, TelegramSettings, AuthResponse, UserData } from './types';

const API_BASE = '/api';

// Helper to get token
const getAuthHeaders = () => {
  const token = localStorage.getItem('birthday_app_token');
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`
  };
};

// --- AUTH API ---
export const login = async (username: string, password: string): Promise<AuthResponse> => {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Giriş yapılamadı.');
  }
  const data = await response.json();
  localStorage.setItem('birthday_app_token', data.token);
  localStorage.setItem('birthday_app_username', data.username);
  return data;
};

export const register = async (username: string, password: string, email?: string): Promise<AuthResponse> => {
  const response = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, email }),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Kayıt olunamadı.');
  }
  const data = await response.json();
  localStorage.setItem('birthday_app_token', data.token);
  localStorage.setItem('birthday_app_username', data.username);
  return data;
};

export const logout = () => {
  localStorage.removeItem('birthday_app_token');
  localStorage.removeItem('birthday_app_username');
  window.location.reload();
};

export const getMe = async (): Promise<UserData> => {
  const response = await fetch(`${API_BASE}/auth/me`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error('Oturum geçersiz.');
  return await response.json();
};

export const isAuthenticated = () => !!localStorage.getItem('birthday_app_token');

// --- BIRTHDAY API ---
export const subscribeToBirthdays = (onUpdate: (birthdays: BirthdayPerson[]) => void) => {
  const fetchBirthdays = async () => {
    try {
      const response = await fetch(`${API_BASE}/birthdays`, {
        headers: getAuthHeaders(),
      });
      if (response.ok) {
        const data = await response.json();
        const formattedData = data.map((item: any) => ({
          ...item,
          notifyOnBirthday: item.notifyOnBirthday === true || item.notifyOnBirthday === 1
        }));
        onUpdate(formattedData);
      } else if (response.status === 401 || response.status === 403) {
        // Token expired or invalid
        logout();
      }
    } catch (error) {
      console.error('Error fetching birthdays:', error);
    }
  };

  fetchBirthdays();
  const interval = setInterval(fetchBirthdays, 10000); // Poll every 10s
  return () => clearInterval(interval);
};

export const addBirthday = async (person: Omit<BirthdayPerson, 'id'>): Promise<string> => {
  const response = await fetch(`${API_BASE}/birthdays`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(person),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Ekleme başarısız.');
  }
  const data = await response.json();
  return data.id;
};

export const updateBirthday = async (id: string, person: Partial<BirthdayPerson>): Promise<void> => {
  const response = await fetch(`${API_BASE}/birthdays/${id}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(person),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Güncelleme başarısız.');
  }
};

export const deleteBirthday = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE}/birthdays/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Silme başarısız.');
  }
};

// --- SETTINGS API ---
export const getTelegramSettings = async (): Promise<TelegramSettings> => {
  const response = await fetch(`${API_BASE}/settings`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error('Ayarlar alınamadı.');
  const data = await response.json();
  return {
    ...data,
    autoNotifyEnabled: data.autoNotifyEnabled === true || data.autoNotifyEnabled === 1
  };
};

export const saveTelegramSettings = async (settings: TelegramSettings): Promise<void> => {
  const response = await fetch(`${API_BASE}/settings`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(settings),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Kaydetme başarısız.');
  }
};

// --- ADMIN API ---
export const getAllUsers = async (): Promise<UserData[]> => {
  const response = await fetch(`${API_BASE}/admin/users`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error('Kullanıcı listesi alınamadı.');
  return await response.json();
};

export const updateUserLicense = async (
  userId: string, 
  data: { licenseType: string, expiresAt: string, isActive: boolean }
): Promise<void> => {
  const response = await fetch(`${API_BASE}/admin/users/${userId}/license`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Lisans güncellenemedi.');
};

export const adminDeleteUser = async (userId: string): Promise<void> => {
  const response = await fetch(`${API_BASE}/admin/users/${userId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error('Kullanıcı silinemedi.');
};

export const adminUpdateUserPassword = async (userId: string, password: string): Promise<void> => {
  const response = await fetch(`${API_BASE}/admin/users/${userId}/password`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ password }),
  });
  if (!response.ok) throw new Error('Şifre güncellenemedi.');
};
