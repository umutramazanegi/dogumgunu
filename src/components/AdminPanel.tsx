import React, { useState, useEffect } from 'react';
import { 
  Users, 
  Search, 
  Calendar, 
  Shield, 
  Trash2, 
  RefreshCcw, 
  CheckCircle2, 
  XCircle,
  Clock,
  ExternalLink,
  ChevronRight
} from 'lucide-react';
import { UserData } from '../types';
import { getAllUsers, updateUserLicense, adminDeleteUser } from '../firebase';

export const AdminPanel: React.FC = () => {
  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [editingPasswordId, setEditingPasswordId] = useState<string | null>(null);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const data = await getAllUsers();
      setUsers(data);
    } catch (err) {
      console.error('Failed to fetch users:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleUpdateLicense = async (userId: string, type: string, days: number, active: boolean) => {
    setUpdatingId(userId);
    try {
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + days);
      
      await updateUserLicense(userId, {
        licenseType: type,
        expiresAt: expiresAt.toISOString(),
        isActive: active
      });
      await fetchUsers();
    } catch (err) {
      alert('Güncelleme hatası!');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDelete = async (userId: string) => {
    if (!window.confirm('Bu kullanıcıyı ve tüm verilerini (doğum günleri, ayarlar vb.) silmek istediğinize emin misiniz? Bu işlem geri alınamaz.')) return;
    try {
      await adminDeleteUser(userId);
      await fetchUsers();
    } catch (err) {
      alert('Silme hatası!');
    }
  };

  const handleUpdatePassword = async (userId: string) => {
    const newPassword = window.prompt('Yeni şifreyi giriniz (En az 4 karakter):');
    if (!newPassword) return;
    if (newPassword.length < 4) {
      alert('Şifre çok kısa!');
      return;
    }

    setUpdatingId(userId);
    try {
      const { adminUpdateUserPassword } = await import('../firebase');
      await adminUpdateUserPassword(userId, newPassword);
      alert('Şifre başarıyla güncellendi.');
    } catch (err: any) {
      alert('Şifre güncelleme hatası: ' + err.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredUsers = users.filter(u => 
    u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (u.email && u.email.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* Header & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-200">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Lisans Yönetim Paneli</h2>
            <p className="text-xs text-slate-500 mt-1">Tüm müşteri hesaplarını ve lisans sürelerini buradan yönetin.</p>
          </div>
        </div>

        <div className="relative max-w-xs w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Kullanıcı veya E-posta ara..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
          />
        </div>
      </div>

      {/* Users List */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/50 border-b border-slate-100">
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Müşteri</th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Lisans Tipi</th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Durum / Bitiş</th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Hızlı İşlemler</th>
                <th className="px-6 py-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-20 text-center">
                    <RefreshCcw className="w-8 h-8 text-indigo-500 animate-spin mx-auto mb-3" />
                    <span className="text-sm text-slate-500 font-medium">Kullanıcılar yükleniyor...</span>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-20 text-center text-slate-400">
                    <Users className="w-12 h-12 mx-auto mb-3 opacity-20" />
                    <p>Herhangi bir kullanıcı bulunamadı.</p>
                  </td>
                </tr>
              ) : filteredUsers.map((user) => {
                const isExpired = new Date(user.licenseExpiresAt) < new Date();
                return (
                  <tr key={user.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-indigo-600 font-bold text-xs uppercase border border-slate-200">
                          {user.username.substring(0, 2)}
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-900">{user.username}</div>
                          <div className="text-[10px] text-slate-500 uppercase font-semibold mt-0.5">{user.email || 'E-posta yok'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase ${
                        user.licenseType === 'yearly' ? 'bg-indigo-50 text-indigo-700' :
                        user.licenseType === 'monthly' ? 'bg-blue-50 text-blue-700' :
                        user.licenseType === 'demo' ? 'bg-emerald-50 text-emerald-700' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {user.licenseType === 'demo' ? 'DEMO (7 GÜN)' : 
                         user.licenseType === 'monthly' ? 'AYLIK' : 
                         user.licenseType === 'yearly' ? 'YILLIK' : user.licenseType}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          {user.isActive && !isExpired ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-rose-500" />
                          )}
                          <span className={`text-[11px] font-bold ${user.isActive && !isExpired ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {isExpired ? 'SÜRESİ DOLDU' : user.isActive ? 'AKTİF' : 'DONDURULDU'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-slate-500">
                          <Clock className="w-3 h-3" />
                          {new Date(user.licenseExpiresAt).toLocaleDateString('tr-TR')}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleUpdateLicense(user.id, 'demo', 7, true)}
                          disabled={updatingId === user.id}
                          className="px-2 py-1 bg-white border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50 text-[10px] font-bold rounded-lg transition-all"
                        >
                          7 Gün (Demo)
                        </button>
                        <button
                          onClick={() => handleUpdateLicense(user.id, 'monthly', 30, true)}
                          disabled={updatingId === user.id}
                          className="px-2 py-1 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50 text-[10px] font-bold rounded-lg transition-all"
                        >
                          +30 Gün
                        </button>
                        <button
                          onClick={() => handleUpdateLicense(user.id, 'yearly', 365, true)}
                          disabled={updatingId === user.id}
                          className="px-2 py-1 bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50 text-[10px] font-bold rounded-lg transition-all"
                        >
                          +1 Yıl
                        </button>
                        <button
                          onClick={() => handleUpdateLicense(user.id, user.licenseType, isExpired ? 30 : -30, !user.isActive)}
                          disabled={updatingId === user.id}
                          className={`px-2 py-1 border text-[10px] font-bold rounded-lg transition-all ${
                            user.isActive ? 'bg-white border-slate-200 hover:bg-amber-50 text-slate-600' : 'bg-emerald-50 border-emerald-100 text-emerald-700'
                          }`}
                        >
                          {user.isActive ? 'Dondur' : 'Aktif Et'}
                        </button>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => handleUpdatePassword(user.id)}
                          title="Şifreyi Değiştir"
                          disabled={updatingId === user.id}
                          className="p-2 text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                        >
                          <RefreshCcw className={`w-4 h-4 ${updatingId === user.id ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          onClick={() => handleDelete(user.id)}
                          title="Kullanıcıyı Sil"
                          disabled={updatingId === user.id}
                          className="p-2 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
