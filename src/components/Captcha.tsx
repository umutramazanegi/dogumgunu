import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { Input } from './ui';

export function Captcha({ onChange }: { onChange: (id: string, answer: string) => void }) {
  const { t } = useI18n();
  const [svg, setSvg] = useState('');
  const [id, setId] = useState('');
  const [answer, setAnswer] = useState('');

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/captcha', { credentials: 'include' });
      const data = await res.json();
      setId(data.id);
      setSvg(data.svg);
      setAnswer('');
      onChange(data.id, '');
    } catch {
      setSvg('');
    }
  }, [onChange]);

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">{t('login.captcha')}</label>
      <div className="flex items-center gap-3">
        <div
          className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
          dangerouslySetInnerHTML={{ __html: svg }}
          aria-hidden="true"
        />
        <button type="button" onClick={refresh} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Yenile" aria-label="Kodu yenile">
          ↻
        </button>
        <Input
          value={answer}
          onChange={(e) => {
            setAnswer(e.target.value);
            onChange(id, e.target.value);
          }}
          placeholder="Kod"
          autoComplete="off"
          className="max-w-[120px] text-center font-mono tracking-widest uppercase"
          required
        />
      </div>
    </div>
  );
}
