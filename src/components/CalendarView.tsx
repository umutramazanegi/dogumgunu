import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Cake,
  Plus,
  Sparkles,
  User,
  Clock,
  Send
} from 'lucide-react';
import { BirthdayPerson } from '../types';
import {
  TURKISH_MONTHS,
  TURKISH_DAYS_SHORT,
  parseDate,
  calculateTurningAge,
  getZodiacSign,
  getDaysUntilBirthday
} from '../utils/birthday';

interface CalendarViewProps {
  birthdays: BirthdayPerson[];
  onSelectPerson: (person: BirthdayPerson) => void;
  onAddNewOnDate: (dateStr: string) => void;
  onSendWish: (person: BirthdayPerson) => void;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  birthdays,
  onSelectPerson,
  onAddNewOnDate,
  onSendWish,
}) => {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState<number>(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(today.getMonth()); // 0-11
  const [selectedDayInfo, setSelectedDayInfo] = useState<{ day: number; month: number } | null>(null);

  // Navigate months
  const goToPrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((prev) => prev - 1);
    } else {
      setCurrentMonth((prev) => prev - 1);
    }
  };

  const goToNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((prev) => prev + 1);
    } else {
      setCurrentMonth((prev) => prev + 1);
    }
  };

  const goToToday = () => {
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
  };

  // Calendar calculations
  const firstDayOfMonth = new Date(currentYear, currentMonth, 1);
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

  // JavaScript getDay(): 0 is Sunday, 1 is Monday.
  // We want Monday as index 0, Sunday as index 6.
  const startingDayIndex = (firstDayOfMonth.getDay() + 6) % 7;

  // Find birthdays in current month
  const getBirthdaysOnDay = (day: number) => {
    return birthdays.filter((b) => {
      if (!b.birthDate) return false;
      const { month: bMonth, day: bDay } = parseDate(b.birthDate);
      return bMonth === currentMonth && bDay === day;
    });
  };

  // Total birthday count in this month
  const totalThisMonth = birthdays.filter(b => {
    if (!b.birthDate) return false;
    const { month: bMonth } = parseDate(b.birthDate);
    return bMonth === currentMonth;
  }).length;

  const isCurrentToday = (day: number) => {
    return (
      today.getFullYear() === currentYear &&
      today.getMonth() === currentMonth &&
      today.getDate() === day
    );
  };

  const selectedDayBirthdays = selectedDayInfo
    ? birthdays.filter(b => {
        const { month, day } = parseDate(b.birthDate);
        return month === selectedDayInfo.month && day === selectedDayInfo.day;
      })
    : [];

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      {/* Calendar Header */}
      <div className="p-4 sm:p-6 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {TURKISH_MONTHS[currentMonth]} {currentYear}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Bu ay kutlanacak <span className="font-semibold text-blue-600">{totalThisMonth}</span> doğum günü var
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={goToToday}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
          >
            Bugün
          </button>
          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
            <button
              onClick={goToPrevMonth}
              aria-label="Önceki Ay"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-slate-200" />
            <button
              onClick={goToNextMonth}
              aria-label="Sonraki Ay"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-100/70 text-center text-xs font-semibold text-slate-600 py-2.5">
        {TURKISH_DAYS_SHORT.map((day, idx) => (
          <div key={day} className={idx >= 5 ? 'text-rose-500' : ''}>
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-100 bg-slate-50/20">
        {/* Empty cells before 1st of month */}
        {Array.from({ length: startingDayIndex }).map((_, index) => (
          <div
            key={`empty-${index}`}
            className="min-h-[90px] sm:min-h-[110px] bg-slate-50/50 p-1.5 opacity-40 select-none"
          />
        ))}

        {/* Days of current month */}
        {Array.from({ length: daysInMonth }).map((_, index) => {
          const day = index + 1;
          const dayBirthdays = getBirthdaysOnDay(day);
          const isToday = isCurrentToday(day);
          const hasBirthdays = dayBirthdays.length > 0;

          return (
            <div
              key={`day-${day}`}
              onClick={() => setSelectedDayInfo({ day, month: currentMonth })}
              className={`min-h-[90px] sm:min-h-[115px] p-1.5 sm:p-2 transition-all cursor-pointer relative group flex flex-col justify-between ${
                isToday
                  ? 'bg-blue-50/50 hover:bg-blue-50'
                  : hasBirthdays
                  ? 'bg-amber-50/20 hover:bg-amber-50/40'
                  : 'bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex items-center justify-center text-xs font-medium w-6 h-6 rounded-full ${
                    isToday
                      ? 'bg-blue-600 text-white font-bold shadow-sm'
                      : hasBirthdays
                      ? 'text-amber-700 font-bold bg-amber-100'
                      : 'text-slate-700'
                  }`}
                >
                  {day}
                </span>

                {/* Quick Add Button on Hover */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const monthStr = String(currentMonth + 1).padStart(2, '0');
                    const dayStr = String(day).padStart(2, '0');
                    onAddNewOnDate(`${currentYear}-${monthStr}-${dayStr}`);
                  }}
                  title="Bu güne doğum günü ekle"
                  className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-blue-600 hover:bg-white rounded transition-opacity"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Birthdays in this day */}
              <div className="space-y-1 mt-1 overflow-y-auto max-h-[60px] sm:max-h-[75px] scrollbar-none">
                {dayBirthdays.map((person) => {
                  const turningAge = calculateTurningAge(person.birthDate);
                  return (
                    <div
                      key={person.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPerson(person);
                      }}
                      className="text-[11px] leading-tight px-1.5 py-1 rounded-md bg-gradient-to-r from-amber-100 to-rose-100 text-amber-900 border border-amber-200/70 font-medium flex items-center justify-between gap-1 shadow-2xs hover:scale-[1.02] transition-transform"
                      title={`${person.name} (${turningAge}. Yaş)`}
                    >
                      <div className="flex items-center gap-1 truncate">
                        <Cake className="w-3 h-3 text-rose-500 shrink-0" />
                        <span className="truncate">{person.name}</span>
                      </div>
                      <span className="text-[10px] bg-white/80 px-1 rounded text-slate-700 font-bold shrink-0">
                        {turningAge}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Subtle indicator for days with birthdays */}
              {hasBirthdays && (
                <div className="flex items-center gap-1 text-[10px] text-amber-700 font-medium mt-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  <span className="hidden sm:inline">{dayBirthdays.length} kişi</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Selected Day Drawer / Modal */}
      {selectedDayInfo && (
        <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Cake className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold text-slate-900">
                {selectedDayInfo.day} {TURKISH_MONTHS[selectedDayInfo.month]} Doğum Günleri
              </h3>
              <span className="text-xs px-2 py-0.5 bg-slate-200 text-slate-700 rounded-full font-medium">
                {selectedDayBirthdays.length} Kayıtlı Kişi
              </span>
            </div>
            {selectedDayBirthdays.length === 0 ? (
              <p className="text-sm text-slate-500 mt-1">
                Bu gün için henüz kayıtlı bir doğum günü bulunmuyor.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 mt-2">
                {selectedDayBirthdays.map((person) => {
                  const turningAge = calculateTurningAge(person.birthDate);
                  const zodiac = getZodiacSign(person.birthDate);
                  const daysUntil = getDaysUntilBirthday(person.birthDate);

                  return (
                    <div
                      key={person.id}
                      className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center gap-3 shadow-2xs"
                    >
                      <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs">
                        {person.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                          {person.name}
                          <span className="text-xs text-amber-600 font-normal">
                            ({turningAge} Yaşında)
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 flex items-center gap-2">
                          <span>{zodiac.symbol} {zodiac.name}</span>
                          <span>•</span>
                          <span className="text-blue-600 font-medium">
                            {daysUntil === 0 ? 'Bugün!' : `${daysUntil} gün kaldı`}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 ml-2">
                        <button
                          onClick={() => onSendWish(person)}
                          title="Telegram Kutlama Gönder"
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => onSelectPerson(person)}
                          className="px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                        >
                          Detay
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                const monthStr = String(selectedDayInfo.month + 1).padStart(2, '0');
                const dayStr = String(selectedDayInfo.day).padStart(2, '0');
                onAddNewOnDate(`${currentYear}-${monthStr}-${dayStr}`);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Bu Güne Kişi Ekle
            </button>
            <button
              onClick={() => setSelectedDayInfo(null)}
              className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors"
            >
              Kapat
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
