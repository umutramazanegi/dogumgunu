import crypto from 'crypto';
import type { Request } from 'express';

export const GOOGLE_STATE_COOKIE = 'g_oauth_state';

export type GoogleConfig = { clientId: string; clientSecret: string };

export type GoogleProfile = {
  sub: string;
  email: string;
  name: string;
  picture: string;
};

export type GoogleExchangeResult = {
  ok: boolean;
  profile?: GoogleProfile;
  error?: 'token' | 'email';
};

/** Google akışı yalnızca iki env değişkeni de tanımlıysa açıktır. */
export function googleConfig(): GoogleConfig | null {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function firstHeader(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw || '').split(',')[0].trim();
}

/** APP_URL varsa onu, yoksa istek başlıklarından (proxy dahil) origin türetir. */
export function requestOrigin(req: Request): string {
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) return appUrl;
  const proto = firstHeader(req.headers['x-forwarded-proto']) || req.protocol || 'https';
  const host = firstHeader(req.headers['x-forwarded-host']) || firstHeader(req.headers.host);
  return `${proto}://${host}`;
}

export function googleRedirectUri(req: Request): string {
  return `${requestOrigin(req)}/api/auth/google/callback`;
}

export function createOAuthState(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function oauthStateMatches(cookieValue: string | undefined, queryValue: string | undefined): boolean {
  if (!cookieValue || !queryValue) return false;
  const a = Buffer.from(cookieValue);
  const b = Buffer.from(queryValue);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function isSecureRequest(req: Request): boolean {
  return req.protocol === 'https' || firstHeader(req.headers['x-forwarded-proto']) === 'https';
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: params.state,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`;
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return part.slice(idx + 1).trim();
    }
  }
  return undefined;
}

/** Authorization code'u token ile değiştirir ve id_token içeriğini okur. */
export async function exchangeGoogleCode(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<GoogleExchangeResult> {
  let idToken = '';
  try {
    const body = new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return { ok: false, error: 'token' };
    const data = (await res.json()) as { id_token?: string };
    idToken = typeof data.id_token === 'string' ? data.id_token : '';
    if (!idToken) return { ok: false, error: 'token' };
  } catch {
    return { ok: false, error: 'token' };
  }

  try {
    const part = idToken.split('.')[1];
    if (!part) return { ok: false, error: 'token' };
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!payload.sub || !email || payload.email_verified !== true) {
      return { ok: false, error: 'email' };
    }
    return {
      ok: true,
      profile: {
        sub: String(payload.sub),
        email,
        name: typeof payload.name === 'string' ? payload.name.trim() : '',
        picture: typeof payload.picture === 'string' ? payload.picture.trim() : '',
      },
    };
  } catch {
    return { ok: false, error: 'token' };
  }
}

/** E-posta local-part'ından kurallara uygun benzersiz kullanıcı adı üretir. */
export function uniqueUsername(rawLocalPart: string, isTaken: (candidate: string) => boolean): string {
  let base = rawLocalPart
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '');
  base = base.slice(0, 48);
  if (base.length < 3) base = `user${base}`;
  let candidate = base;
  for (let i = 0; i < 60; i++) {
    if (!isTaken(candidate)) return candidate;
    candidate = `${base}${crypto.randomInt(1000, 9999)}`;
  }
  return `${base}${crypto.randomBytes(3).toString('hex')}`;
}

/** Google ile açılan hesaplar için hiçbir parolayla eşleşmeyen rastgele hash. */
export function unusablePasswordHash(): string {
  return crypto.randomBytes(32).toString('hex');
}
