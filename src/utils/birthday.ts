import { ZodiacSign } from '../types';

export const TURKISH_MONTHS = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
];

export const TURKISH_DAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

export function parseDate(dateStr: string): { year: number; month: number; day: number } {
  const parts = dateStr.split('-');
  return {
    year: parseInt(parts[0], 10),
    month: parseInt(parts[1], 10) - 1, // 0-indexed
    day: parseInt(parts[2], 10),
  };
}

export function formatBirthdayTurkish(dateStr: string): string {
  if (!dateStr) return '';
  const { month, day } = parseDate(dateStr);
  return `${day} ${TURKISH_MONTHS[month] || ''}`;
}

export function calculateAge(birthDateStr: string, atDate: Date = new Date()): number {
  if (!birthDateStr) return 0;
  const { year, month, day } = parseDate(birthDateStr);
  let age = atDate.getFullYear() - year;
  const currentMonth = atDate.getMonth();
  const currentDay = atDate.getDate();

  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age--;
  }
  return Math.max(0, age);
}

export function calculateTurningAge(birthDateStr: string, now: Date = new Date()): number {
  if (!birthDateStr) return 0;
  const { year } = parseDate(birthDateStr);
  const nextBirthday = getNextBirthdayDate(birthDateStr, now);
  return nextBirthday.getFullYear() - year;
}

export function getNextBirthdayDate(birthDateStr: string, now: Date = new Date()): Date {
  const { month, day } = parseDate(birthDateStr);
  const currentYear = now.getFullYear();
  let nextDate = new Date(currentYear, month, day);

  // Set to midnight for accurate day difference
  nextDate.setHours(0, 0, 0, 0);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (nextDate.getTime() < today.getTime()) {
    nextDate = new Date(currentYear + 1, month, day);
  }
  return nextDate;
}

export function getDaysUntilBirthday(birthDateStr: string, now: Date = new Date()): number {
  const nextDate = getNextBirthdayDate(birthDateStr, now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffTime = nextDate.getTime() - today.getTime();
  return Math.round(diffTime / (1000 * 60 * 60 * 24));
}

export function isBirthdayToday(birthDateStr: string, now: Date = new Date()): boolean {
  if (!birthDateStr) return false;
  const { month, day } = parseDate(birthDateStr);
  return now.getMonth() === month && now.getDate() === day;
}

export function getZodiacSign(birthDateStr: string): ZodiacSign {
  if (!birthDateStr) return { name: 'Bilinmiyor', symbol: '✨', element: 'Hava' };
  const { month, day } = parseDate(birthDateStr);
  // month is 0-indexed: 0 = Jan, 11 = Dec

  if ((month === 2 && day >= 21) || (month === 3 && day <= 19)) {
    return { name: 'Koç', symbol: '♈', element: 'Ateş' };
  } else if ((month === 3 && day >= 20) || (month === 4 && day <= 20)) {
    return { name: 'Boğa', symbol: '♉', element: 'Toprak' };
  } else if ((month === 4 && day >= 21) || (month === 5 && day <= 20)) {
    return { name: 'İkizler', symbol: '♊', element: 'Hava' };
  } else if ((month === 5 && day >= 21) || (month === 6 && day <= 22)) {
    return { name: 'Yengeç', symbol: '♋', element: 'Su' };
  } else if ((month === 6 && day >= 23) || (month === 7 && day <= 22)) {
    return { name: 'Aslan', symbol: '♌', element: 'Ateş' };
  } else if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) {
    return { name: 'Başak', symbol: '♍', element: 'Toprak' };
  } else if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) {
    return { name: 'Terazi', symbol: '♎', element: 'Hava' };
  } else if ((month === 9 && day >= 23) || (month === 10 && day <= 21)) {
    return { name: 'Akrep', symbol: '♏', element: 'Su' };
  } else if ((month === 10 && day >= 22) || (month === 11 && day <= 21)) {
    return { name: 'Yay', symbol: '♐', element: 'Ateş' };
  } else if ((month === 11 && day >= 22) || (month === 0 && day <= 19)) {
    return { name: 'Oğlak', symbol: '♑', element: 'Toprak' };
  } else if ((month === 0 && day >= 20) || (month === 1 && day <= 18)) {
    return { name: 'Kova', symbol: '♒', element: 'Hava' };
  } else {
    return { name: 'Balık', symbol: '♓', element: 'Su' };
  }
}
