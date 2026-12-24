'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_MONTHS } from '@/lib/period';
import type { MonthSettings } from '@/lib/month-start';

const CHANGED = 'grigou:month-start';
const FALLBACK: MonthSettings = { ...DEFAULT_MONTHS, chosen: true, recurring: null, labels: {}, payDayGuess: null, latePay: null };

/** Calls /api/month-start and tells every screen using the hook about the new settings. */
export async function saveMonthStart(method: 'PATCH' | 'POST', body: object): Promise<MonthSettings> {
  const res = await fetch('/api/month-start', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erreur lors du réglage du début de mois');
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: data }));
  return data;
}

/** Reads the settings again: a pay just added, changed or deleted may move a month. */
export async function refreshMonthStart() {
  const res = await fetch('/api/month-start');
  if (res.ok) window.dispatchEvent(new CustomEvent(CHANGED, { detail: await res.json() }));
}

/** The user's months; null while loading. */
export function useMonthStart() {
  const [settings, setSettings] = useState<MonthSettings | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/month-start');
      if (!res.ok) throw new Error(String(res.status));
      setSettings(await res.json());
    } catch (error) {
      console.error('Error loading month settings:', error);
      setSettings((s) => s ?? FALLBACK);
    }
  }, []);

  useEffect(() => {
    reload();
    // Same settings: keep the same object, so that the screens don't load their data again
    const onChange = (e: Event) => {
      const next = (e as CustomEvent<MonthSettings>).detail;
      setSettings((s) => (JSON.stringify(s) === JSON.stringify(next) ? s : next));
    };
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [reload]);

  return { months: settings, reloadMonths: reload };
}
