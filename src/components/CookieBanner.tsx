import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { Button } from './ui';

const KEY = 'ps_cookie_consent';

export function CookieBanner() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(() => !localStorage.getItem(KEY));
  const [showSettings, setShowSettings] = useState(false);
  const [analytics, setAnalytics] = useState(false);

  const decide = (value: 'all' | 'essential' | 'custom') => {
    const consent = value === 'custom' ? { essential: true, analytics } : { essential: true, analytics: value === 'all' };
    localStorage.setItem(KEY, JSON.stringify(consent));
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-[70] p-3 sm:p-4">
      <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-2xl backdrop-blur-md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-bold text-slate-900">{t('cookie.title')}</p>
            <p className="mt-0.5 text-xs text-slate-600">{t('cookie.desc')}</p>
            {showSettings && (
              <label className="mt-2 flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
                Analitik çerezler
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setShowSettings((s) => !s)}>
              {t('cookie.settings')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => decide(showSettings ? 'custom' : 'essential')}>
              {t('cookie.essential')}
            </Button>
            <Button size="sm" onClick={() => decide('all')}>
              {t('cookie.accept')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
