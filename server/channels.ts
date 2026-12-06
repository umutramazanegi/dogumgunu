import axios from 'axios';
import nodemailer from 'nodemailer';

export interface SendResult {
  success: boolean;
  detail: string;
}

export type WhatsAppConfig = {
  provider?: 'meta' | 'evolution' | 'waha' | 'greenapi' | 'custom';
  phoneNumberId?: string;
  accessToken?: string;
  baseUrl?: string;
  apiKey?: string;
  instance?: string;
  session?: string;
  idInstance?: string;
  apiToken?: string;
  webhookUrl?: string;
};

export type TelegramConfig = {
  botToken?: string;
  defaultChatId?: string;
};

export type EmailConfig = {
  host?: string;
  port?: number | string;
  user?: string;
  pass?: string;
  from?: string;
  secure?: boolean;
};

const HTTP_TIMEOUT = 20000;

/** Digits only, no leading '+', used by wa.me links. */
export function normalizePhone(raw: string | null | undefined): string {
  return (raw || '').replace(/[^\d]/g, '');
}

export function waMeLink(phone: string, text: string): string {
  const n = normalizePhone(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  return axios.post(url, body, {
    timeout: HTTP_TIMEOUT,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export async function sendWhatsApp(
  config: WhatsAppConfig,
  to: string,
  text: string,
): Promise<SendResult> {
  const phone = normalizePhone(to);
  if (!phone) return { success: false, detail: 'Telefon numarası yok' };

  const provider = config.provider || 'meta';
  try {
    switch (provider) {
      case 'meta': {
        if (!config.phoneNumberId || !config.accessToken) {
          return { success: false, detail: 'Meta: phoneNumberId / accessToken eksik' };
        }
        await postJson(
          `https://graph.facebook.com/v20.0/${config.phoneNumberId}/messages`,
          { messaging_product: 'whatsapp', to: phone, type: 'text', text: { body: text } },
          { Authorization: `Bearer ${config.accessToken}` },
        );
        return { success: true, detail: 'Meta Cloud API ile gönderildi' };
      }
      case 'evolution': {
        if (!config.baseUrl || !config.apiKey || !config.instance) {
          return { success: false, detail: 'Evolution: baseUrl / apiKey / instance eksik' };
        }
        await postJson(
          `${config.baseUrl.replace(/\/$/, '')}/message/sendText/${config.instance}`,
          { number: phone, text },
          { apikey: config.apiKey },
        );
        return { success: true, detail: 'Evolution API ile gönderildi' };
      }
      case 'waha': {
        if (!config.baseUrl || !config.apiKey) {
          return { success: false, detail: 'Waha: baseUrl / apiKey eksik' };
        }
        await postJson(
          `${config.baseUrl.replace(/\/$/, '')}/api/sendText`,
          { session: config.session || 'default', chatId: `${phone}@c.us`, text },
          { 'X-Api-Key': config.apiKey },
        );
        return { success: true, detail: 'Waha ile gönderildi' };
      }
      case 'greenapi': {
        if (!config.baseUrl || !config.idInstance || !config.apiToken) {
          return { success: false, detail: 'Green-API: baseUrl / idInstance / apiToken eksik' };
        }
        await postJson(
          `${config.baseUrl.replace(/\/$/, '')}/waInstance${config.idInstance}/sendMessage/${config.apiToken}`,
          { chatId: `${phone}@c.us`, message: text },
        );
        return { success: true, detail: 'Green-API ile gönderildi' };
      }
      case 'custom': {
        if (!config.webhookUrl) return { success: false, detail: 'Webhook URL eksik' };
        await postJson(
          config.webhookUrl,
          { to: phone, text },
          config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
        );
        return { success: true, detail: 'Özel webhook ile gönderildi' };
      }
      default:
        return { success: false, detail: `Bilinmeyen sağlayıcı: ${provider}` };
    }
  } catch (error) {
    return { success: false, detail: describeAxiosError(error) };
  }
}

export async function sendTelegram(
  config: TelegramConfig,
  chatId: string | null | undefined,
  text: string,
): Promise<SendResult> {
  const token = (config.botToken || '').trim();
  const target = (chatId || config.defaultChatId || '').trim();
  if (!token) return { success: false, detail: 'Telegram bot token yok' };
  if (!target) return { success: false, detail: 'Telegram chat ID yok' };
  try {
    const res = await postJson(`https://api.telegram.org/bot${token}/sendMessage`, {
      chat_id: target,
      text,
    });
    if (res.data?.ok === false) {
      return { success: false, detail: res.data?.description || 'Telegram reddetti' };
    }
    return { success: true, detail: 'Telegram ile gönderildi' };
  } catch (error) {
    return { success: false, detail: describeAxiosError(error) };
  }
}

export async function sendEmail(
  config: EmailConfig,
  to: string,
  subject: string,
  text: string,
  html?: string,
): Promise<SendResult> {
  if (!config.host || !config.user) return { success: false, detail: 'SMTP yapılandırması eksik' };
  if (!to) return { success: false, detail: 'Alıcı e-posta yok' };
  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: Number(config.port || 587),
      secure: config.secure === true,
      auth: { user: config.user, pass: config.pass || '' },
      connectionTimeout: HTTP_TIMEOUT,
    });
    await transporter.sendMail({
      from: config.from || config.user,
      to,
      subject,
      text,
      html: html || undefined,
    });
    return { success: true, detail: 'E-posta gönderildi' };
  } catch (error) {
    return { success: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

export async function testChannel(
  channel: string,
  config: Record<string, unknown>,
  to: string,
  text: string,
): Promise<SendResult> {
  if (channel === 'whatsapp') return sendWhatsApp(config as WhatsAppConfig, to, text);
  if (channel === 'telegram') return sendTelegram(config as TelegramConfig, to, text);
  if (channel === 'email')
    return sendEmail(config as EmailConfig, to, 'Polimersoft test', text);
  return { success: false, detail: 'Bilinmeyen kanal' };
}

function describeAxiosError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    if (data && typeof data === 'object') {
      const anyData = data as Record<string, unknown>;
      const msg =
        (anyData.error as { message?: string } | undefined)?.message ||
        (anyData.message as string | undefined) ||
        JSON.stringify(data);
      return `HTTP ${error.response?.status}: ${msg}`.slice(0, 300);
    }
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
