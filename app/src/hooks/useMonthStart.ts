'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_MONTHS } from '@/lib/period';
import type { MonthSettings } from '@/lib/month-start';

const CHANGED = 'grigou:month-start';
const FALLBACK: MonthSettings = { ...DEFAULT_MONTHS, chosen: false, recurring: null, labels: {} };

/** Calls /api/month-start and tells every screen using the hook about the new settings. */
export async function saveMonthStart(method: 'PATCH' | 'POST' | 'DELETE', body?: object, query = ''): Promise<MonthSettings> {
  const res = await fetch(`/api/month-start${query}`, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erreur lors du réglage du début de mois');
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: data }));
  return data;
}

/** Puts the « Début de mois » label on a transaction, or takes it off. */
export const setMonthLabel = (transactionId: number, on: boolean) =>
  on ? saveMonthStart('POST', { transaction_id: transactionId }) : saveMonthStart('DELETE', undefined, `?transaction_id=${transactionId}`);

/** Transaction carrying the label: the recurring pay, or the pay of one month. */
export const hasMonthLabel = (s: MonthSettings | null, transactionId: number) =>
  !!s && (s.recurring?.id === transactionId || Object.values(s.labels).includes(transactionId));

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
    const onChange = (e: Event) => setSettings((e as CustomEvent<MonthSettings>).detail);
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [reload]);

  return { months: settings, reloadMonths: reload };
}
