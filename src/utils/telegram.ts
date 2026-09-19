import { BirthdayPerson, TelegramSettings } from '../types';
import {
  calculateTurningAge,
  formatBirthdayTurkish,
  getDaysUntilBirthday,
  getZodiacSign,
  isBirthdayToday
} from './birthday';

export interface TelegramSendResult {
  success: boolean;
  message: string;
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<TelegramSendResult> {
  const cleanToken = botToken?.trim();
  const cleanChatId = chatId?.trim();

  if (!cleanToken) {
    return { success: false, message: 'Telegram Bot Token girilmemiş!' };
  }
  if (!cleanChatId) {
    return { success: false, message: 'Telegram Chat ID girilmemiş!' };
  }

  try {
    const url = `https://api.telegram.org/bot${cleanToken}/sendMessage`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text: text,
        parse_mode: 'HTML',
      }),
    });

    const data = await response.json();
    if (data.ok) {
      return { success: true, message: 'Mesaj Telegram üzerinden başarıyla gönderildi!' };
    } else {
      return {
        success: false,
        message: data.description || 'Telegram API hata döndürdü (Chat ID veya Token geçersiz olabilir).'
      };
    }
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Telegram sunucusuna bağlanılamadı. İnternet bağlantınızı kontrol edin.'
    };
  }
}

export function compileBirthdayMessage(
  template: string,
  person: BirthdayPerson,
  daysLeft: number
): string {
  const turningAge = calculateTurningAge(person.birthDate);
  const zodiac = getZodiacSign(person.birthDate);
  const formattedDate = formatBirthdayTurkish(person.birthDate);

  let msg = template
    .replace(/\{isim\}/g, person.name)
    .replace(/\{tarih\}/g, formattedDate)
    .replace(/\{yas\}/g, turningAge.toString())
    .replace(/\{kalan_gun\}/g, daysLeft === 0 ? 'Bugün' : `${daysLeft}`)
    .replace(/\{burc\}/g, `${zodiac.symbol} ${zodiac.name}`);

  if (person.notes) {
    msg += `\n\n📌 <b>Not:</b> ${person.notes}`;
  }

  return msg;
}

export async function checkAndDispatchNotifications(
  birthdays: BirthdayPerson[],
  settings: TelegramSettings
): Promise<{ sentCount: number; details: string[] }> {
  if (!settings.botToken) {
    return { sentCount: 0, details: ['Bot Token ayarlanmamış, bildirim gönderilmedi.'] };
  }

  let sentCount = 0;
  const details: string[] = [];

  for (const person of birthdays) {
    const targetChatId = person.telegramChatId || settings.defaultChatId;
    if (!targetChatId) continue;

    const daysLeft = getDaysUntilBirthday(person.birthDate);
    const isToday = isBirthdayToday(person.birthDate);

    // Case 1: Birthday today
    if (isToday && person.notifyOnBirthday) {
      const text = compileBirthdayMessage(settings.birthdayTemplate, person, 0);
      const res = await sendTelegramMessage(settings.botToken, targetChatId, text);
      if (res.success) {
        sentCount++;
        details.push(`🎉 ${person.name} için doğum günü mesajı gönderildi.`);
      } else {
        details.push(`❌ ${person.name} için gönderilemedi: ${res.message}`);
      }
    }
    // Case 2: Reminder for upcoming birthday
    else if (daysLeft > 0 && daysLeft <= (person.reminderDaysBefore || 3)) {
      const text = compileBirthdayMessage(settings.reminderTemplate, person, daysLeft);
      const res = await sendTelegramMessage(settings.botToken, targetChatId, text);
      if (res.success) {
        sentCount++;
        details.push(`🔔 ${person.name} için ${daysLeft} gün kala hatırlatması gönderildi.`);
      } else {
        details.push(`❌ ${person.name} için hatırlatma gönderilemedi: ${res.message}`);
      }
    }
  }

  return { sentCount, details };
}
