import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response } from 'express';

function jwtSecret(): string {
  const value = process.env.JWT_SECRET;
  if (!value || !value.trim()) {
    throw new Error('JWT_SECRET ortam değişkeni tanımlı değil. Sunucuyu başlatmadan önce güçlü bir JWT_SECRET ayarlayın.');
  }
  return value;
}

function appSecret(): string {
  const value = process.env.APP_SECRET || process.env.JWT_SECRET;
  if (!value || !value.trim()) {
    throw new Error('APP_SECRET ortam değişkeni tanımlı değil. Sunucuyu başlatmadan önce güçlü bir APP_SECRET ayarlayın.');
  }
  return value;
}

export const COOKIE_NAME = 'ps_session';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const IMPERSONATION_TTL_MS = 60 * 60 * 1000;

export type ImpersonationInfo = {
  adminId: string;
  adminEmail: string;
  exp: number;
};

export type SessionPayload = {
  userId: string;
  tenantId: string;
  role: 'super_admin' | 'owner' | 'staff';
  sv?: number;
  imp?: ImpersonationInfo;
};

// ---------- JWT + cookie ----------

export function signSession(payload: SessionPayload): string {
  if (payload.imp) {
    const remainingSec = Math.max(1, Math.floor((payload.imp.exp - Date.now()) / 1000));
    return jwt.sign(payload, jwtSecret(), { expiresIn: Math.min(remainingSec, IMPERSONATION_TTL_MS / 1000) });
  }
  return jwt.sign(payload, jwtSecret(), { expiresIn: '30d' });
}

export function verifySession(token: string): SessionPayload | null {
  const secret = jwtSecret();
  try {
    const payload = jwt.verify(token, secret) as SessionPayload;
    if (!payload || typeof payload.userId !== 'string') return null;
    if (payload.imp) {
      const imp = payload.imp;
      if (
        typeof imp !== 'object' ||
        typeof imp.adminId !== 'string' ||
        typeof imp.adminEmail !== 'string' ||
        typeof imp.exp !== 'number' ||
        imp.exp <= Date.now()
      ) {
        return null;
      }
    }
    return payload;
  } catch {
    return null;
  }
}

export function setSessionCookie(
  req: Request,
  res: Response,
  payload: SessionPayload,
  opts?: { maxAgeMs?: number },
): string {
  const token = signSession(payload);
  const impMaxAge = payload.imp ? Math.max(0, Math.min(payload.imp.exp - Date.now(), IMPERSONATION_TTL_MS)) : SESSION_TTL_MS;
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https',
    sameSite: 'strict',
    maxAge: opts?.maxAgeMs ?? impMaxAge,
    path: '/',
  });
  return token;
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function readSession(req: Request): SessionPayload | null {
  // Bearer token takes precedence (useful for tooling), then HttpOnly cookie.
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const fromHeader = verifySession(auth.slice(7));
    if (fromHeader) return fromHeader;
  }
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  return verifySession(token);
}

// ---------- Encryption for stored secrets ----------

function secretKey(): Buffer {
  return crypto.createHash('sha256').update(appSecret()).digest();
}

export function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, data]).toString('base64');
}

export function decryptJson<T = Record<string, unknown>>(blob: string | null | undefined): T {
  if (!blob) return {} as T;
  try {
    const raw = Buffer.from(blob, 'base64');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(out) as T;
  } catch {
    return {} as T;
  }
}

const SECRET_PREFIX = 'enc:v1:';

/** Encrypts a single secret string for storage at rest. */
export function encryptSecret(plain: string): string {
  if (!plain) return '';
  return SECRET_PREFIX + encryptJson(plain);
}

/** Decrypts a stored secret; legacy plaintext values are returned transparently. */
export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) return '';
  if (!stored.startsWith(SECRET_PREFIX)) return stored;
  const value = decryptJson<unknown>(stored.slice(SECRET_PREFIX.length));
  return typeof value === 'string' ? value : '';
}

/** Never send decrypted secrets to the browser; show only a masked preview. */
export function maskSecret(value: string | undefined | null): string {
  if (!value) return '';
  if (value.startsWith(SECRET_PREFIX)) return '••••••••';
  const s = String(value);
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 2)}••••••${s.slice(-2)}`;
}

// ---------- CAPTCHA (built-in SVG, no external dependency) ----------

type CaptchaEntry = { answer: string; expires: number };
const captchaStore = new Map<string, CaptchaEntry>();
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

function randomCode(len = 5): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] as string,
  );
}

export function createCaptcha(): { id: string; svg: string } {
  const id = crypto.randomUUID();
  const code = randomCode();
  captchaStore.set(id, { answer: code, expires: Date.now() + CAPTCHA_TTL_MS });

  // Cleanup expired entries opportunistically.
  for (const [key, entry] of captchaStore) {
    if (entry.expires < Date.now()) captchaStore.delete(key);
  }

  const width = 160;
  const height = 54;
  const chars = code
    .split('')
    .map((ch, i) => {
      const x = 20 + i * 26;
      const y = 36 + (crypto.randomInt(9) - 4);
      const rot = crypto.randomInt(30) - 15;
      return `<text x="${x}" y="${y}" font-size="26" font-family="monospace" font-weight="700" fill="#0f172a" transform="rotate(${rot} ${x} ${y})">${escapeXml(ch)}</text>`;
    })
    .join('');

  const noise = Array.from({ length: 6 })
    .map(() => {
      const x1 = crypto.randomInt(width);
      const y1 = crypto.randomInt(height);
      const x2 = crypto.randomInt(width);
      const y2 = crypto.randomInt(height);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-width="1.2" opacity="0.6"/>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="captcha">
  <rect width="${width}" height="${height}" fill="#e2e8f0"/>
  ${noise}
  ${chars}
</svg>`;

  return { id, svg };
}

export function verifyCaptcha(id: string | undefined, answer: string | undefined): boolean {
  if (!id || !answer) return false;
  const entry = captchaStore.get(id);
  if (!entry) return false;
  captchaStore.delete(id); // single use
  if (entry.expires < Date.now()) return false;
  return entry.answer.toUpperCase() === answer.trim().toUpperCase();
}

// ---------- Cloudflare Turnstile (env ile otomatik aktif) ----------

export function turnstileConfigured(): boolean {
  return !!(process.env.TURNSTILE_SECRET_KEY && (process.env.TURNSTILE_SITE_KEY || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY));
}

export function turnstileSiteKey(): string | undefined {
  return process.env.TURNSTILE_SITE_KEY || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined;
}

export async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !token) return false;
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (ip && ip !== 'unknown') form.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

/** Turnstile yapılandırılmışsa onu, değilse yerleşik SVG CAPTCHA'yı doğrular. */
export async function checkCaptcha(req: Request): Promise<boolean> {
  const body = (req.body || {}) as Record<string, unknown>;
  if (turnstileConfigured()) {
    return verifyTurnstile(typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined, clientIp(req));
  }
  return verifyCaptcha(
    typeof body.captchaId === 'string' ? body.captchaId : undefined,
    typeof body.captcha === 'string' ? body.captcha : undefined,
  );
}

// ---------- Rate limiting (in-memory, per key) ----------

type Bucket = { count: number; reset: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

export function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

// ---------- Input hygiene ----------

/** Prefix spreadsheet-dangerous leading characters to prevent CSV formula injection. */
export function sanitizeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

export function cleanString(value: unknown, max = 5000): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, max);
}
