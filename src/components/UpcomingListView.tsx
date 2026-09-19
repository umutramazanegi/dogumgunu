import React, { useState, useMemo } from 'react';
import {
  Search,
  Filter,
  Cake,
  Calendar,
  Send,
  User,
  Plus,
  ArrowUpDown,
  Tag
} from 'lucide-react';
import { BirthdayPerson } from '../types';
import {
  calculateTurningAge,
  calculateAge,
  formatBirthdayTurkish,
  getDaysUntilBirthday,
  getZodiacSign,
  isBirthdayToday
} from '../utils/birthday';

interface UpcomingListViewProps {
  birthdays: BirthdayPerson[];
  onSelectPerson: (person: BirthdayPerson) => void;
  onAddNew: () => void;
  onSendWish: (person: BirthdayPerson) => void;
}

export const UpcomingListView: React.FC<UpcomingListViewProps> = ({
  birthdays,
  onSelectPerson,
  onAddNew,
  onSendWish,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Tümü');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'month' | 'quarter'>('all');

  const categories = ['Tümü', 'Aile', 'Arkadaş', 'İş', 'Akraba', 'Diğer'];

  // Filter and sort by closest birthday
  const sortedAndFiltered = useMemo(() => {
    return birthdays
      .filter((person) => {
        const matchesSearch = person.name.toLowerCase().includes(searchQuery.toLowerCase());
        const matchesCategory =
          selectedCategory === 'Tümü' || person.category === selectedCategory;

        const days = getDaysUntilBirthday(person.birthDate);
        let matchesTime = true;
        if (timeFilter === 'today') {
          matchesTime = isBirthdayToday(person.birthDate);
        } else if (timeFilter === 'month') {
          matchesTime = days <= 30;
        } else if (timeFilter === 'quarter') {
          matchesTime = days <= 90;
        }

        return matchesSearch && matchesCategory && matchesTime;
      })
      .sort((a, b) => {
        return getDaysUntilBirthday(a.birthDate) - getDaysUntilBirthday(b.birthDate);
      });
  }, [birthdays, searchQuery, selectedCategory, timeFilter]);

  return (
    <div className="space-y-4">
      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="İsim ile doğum günü ara..."
            className="w-full pl-10 pr-4 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
          />
        </div>

        {/* Time Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          <button
            onClick={() => setTimeFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors shrink-0 ${
              timeFilter === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Tüm Tarihler
          </button>
          <button
            onClick={() => setTimeFilter('today')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors shrink-0 ${
              timeFilter === 'today'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            🎉 Bugün
          </button>
          <button
            onClick={() => setTimeFilter('month')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors shrink-0 ${
              timeFilter === 'month'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
            }`}
          >
            Bu Ay (30 Gün)
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors shrink-0 ${
                selectedCategory === cat
                  ? 'bg-blue-100 text-blue-800 font-semibold'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grid of Birthday Cards */}
      {sortedAndFiltered.length === 0 ? (
        <div className="bg-white p-12 text-center rounded-2xl border border-slate-200">
          <Cake className="w-12 h-12 mx-auto text-slate-300 mb-3" />
          <h3 className="text-sm font-bold text-slate-700">Doğum Günü Bulunamadı</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Arama kriterlerinize uygun kayıt yok veya henüz kişi eklemediniz.
          </p>
          <button
            onClick={onAddNew}
            className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Yeni Kişi Ekle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {sortedAndFiltered.map((person) => {
            const daysLeft = getDaysUntilBirthday(person.birthDate);
            const isToday = isBirthdayToday(person.birthDate);
            const turningAge = calculateTurningAge(person.birthDate);
            const currentAge = calculateAge(person.birthDate);
            const zodiac = getZodiacSign(person.birthDate);
            const formattedDate = formatBirthdayTurkish(person.birthDate);

            return (
              <div
                key={person.id}
                onClick={() => onSelectPerson(person)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer bg-white hover:shadow-md relative group flex flex-col justify-between ${
                  isToday
                    ? 'border-amber-400 ring-2 ring-amber-300/40 bg-gradient-to-br from-amber-50/50 to-rose-50/30'
                    : daysLeft <= 7
                    ? 'border-blue-300 hover:border-blue-400'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div>
                  {/* Top Bar */}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shadow-2xs ${
                          isToday
                            ? 'bg-rose-500 text-white'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {person.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                          {person.name}
                        </h4>
                        <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3 h-3" />
                          <span>{formattedDate}</span>
                          {person.category && (
                            <>
                              <span>•</span>
                              <span className="text-slate-600 font-medium">{person.category}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Badge for Days left */}
                    <span
                      className={`text-xs px-2.5 py-1 rounded-full font-bold shrink-0 ${
                        isToday
                          ? 'bg-rose-600 text-white shadow-xs animate-pulse'
                          : daysLeft <= 3
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : daysLeft <= 14
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {isToday
                        ? '🎉 BUGÜN!'
                        : daysLeft === 1
                        ? 'Yarın!'
                        : `${daysLeft} gün kaldı`}
                    </span>
                  </div>

                  {/* Middle Info */}
                  <div className="flex items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-100">
                    <span className="flex items-center gap-1 font-medium">
                      <span>{zodiac.symbol}</span>
                      <span>{zodiac.name}</span>
                    </span>
                    <span className="font-semibold text-slate-800">
                      {isToday ? `${turningAge}. Yaşında` : `${turningAge}. Yaşına basacak`}
                    </span>
                  </div>

                  {person.notes && (
                    <p className="mt-2 text-[11px] text-slate-500 line-clamp-1 italic bg-slate-50 p-1.5 rounded-lg border border-slate-100">
                      {person.notes}
                    </p>
                  )}
                </div>

                {/* Card Bottom Actions */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    {person.reminderDaysBefore} gün önce hatırlat
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onSendWish(person);
                    }}
                    title="Telegram Mesajı Gönder"
                    className="px-2.5 py-1 text-xs font-semibold text-blue-600 hover:text-white hover:bg-blue-600 border border-blue-200 hover:border-transparent rounded-lg transition-all flex items-center gap-1 shadow-2xs"
                  >
                    <Send className="w-3 h-3" />
                    Telegram
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
