import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { Input } from './ui';

export interface CaptchaValue {
  id: string;
  answer: string;
  token: string;
}

interface TurnstileWidget {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileWidget;
  }
}

let turnstileScript: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScript) return turnstileScript;
  turnstileScript = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('turnstile'));
    document.head.appendChild(s);
  });
  return turnstileScript;
}

/**
 * Turnstile anahtarları tanımlıysa Cloudflare Turnstile, değilse yerleşik SVG
 * CAPTCHA'yı gösterir. Sonuç onChange ile döner: Turnstile'da token, SVG'de id+answer.
 */
export function Captcha({ onChange, resetSignal = 0 }: { onChange: (value: CaptchaValue) => void; resetSignal?: number }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'loading' | 'turnstile' | 'svg'>('loading');
  const [siteKey, setSiteKey] = useState('');
  const [svg, setSvg] = useState('');
  const [id, setId] = useState('');
  const [answer, setAnswer] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const cbRef = useRef(onChange);
  cbRef.current = onChange;

  useEffect(() => {
    let alive = true;
    fetch('/api/captcha-config', { credentials: 'include' })
      .then((r) => r.json())
      .then((c: { enabled?: boolean; siteKey?: string }) => {
        if (!alive) return;
        if (c.enabled && c.siteKey) {
          setSiteKey(c.siteKey);
          setMode('turnstile');
        } else {
          setMode('svg');
        }
      })
      .catch(() => {
        if (alive) setMode('svg');
      });
    return () => {
      alive = false;
    };
  }, []);

  const refreshSvg = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/captcha', { credentials: 'include' });
      const data = await res.json();
      setId(data.id);
      setSvg(data.svg);
      setAnswer('');
      cbRef.current({ id: data.id, answer: '', token: '' });
    } catch {
      setSvg('');
    }
  }, []);

  useEffect(() => {
    if (mode === 'svg') refreshSvg();
  }, [mode, refreshSvg]);

  useEffect(() => {
    if (mode !== 'turnstile' || !siteKey) return;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !boxRef.current || !window.turnstile) return;
        boxRef.current.innerHTML = '';
        widgetId.current = window.turnstile.render(boxRef.current, {
          sitekey: siteKey,
          language: (typeof navigator !== 'undefined' && navigator.language ? navigator.language.slice(0, 2) : 'tr'),
          callback: (token: string) => cbRef.current({ id: '', answer: '', token }),
          'expired-callback': () => cbRef.current({ id: '', answer: '', token: '' }),
          'error-callback': () => cbRef.current({ id: '', answer: '', token: '' }),
        });
      })
      .catch(() => cbRef.current({ id: '', answer: '', token: '' }));
    return () => {
      cancelled = true;
    };
  }, [mode, siteKey]);

  useEffect(() => {
    if (resetSignal === 0) return;
    if (mode === 'turnstile') {
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.reset(widgetId.current);
        } catch {
          /* ignore */
        }
      }
      cbRef.current({ id: '', answer: '', token: '' });
    } else if (mode === 'svg') {
      refreshSvg();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  const label = (
    <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{t('login.captcha')}</label>
  );

  if (mode === 'turnstile') {
    return (
      <div>
        {label}
        <div ref={boxRef} className="cf-turnstile" />
      </div>
    );
  }

  return (
    <div>
      {label}
      <div className="flex items-center gap-2.5">
        <div className="overflow-hidden rounded-xl border border-sand" dangerouslySetInnerHTML={{ __html: svg }} aria-hidden="true" />
        <button type="button" onClick={refreshSvg} className="rounded-full p-2 text-muted hover:bg-cream" title="Yenile" aria-label="Kodu yenile">↻</button>
        <Input
          value={answer}
          onChange={(e) => {
            setAnswer(e.target.value);
            cbRef.current({ id, answer: e.target.value, token: '' });
          }}
          placeholder="Kod"
          autoComplete="off"
          required
          className="max-w-[110px] text-center font-mono tracking-[0.2em] uppercase"
        />
      </div>
    </div>
  );
}
