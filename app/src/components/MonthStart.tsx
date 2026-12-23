'use client';

import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import Modal from './Modal';
import { saveMonthStart } from '@/hooks/useMonthStart';
import type { MonthSettings } from '@/lib/month-start';
import { MAX_SHIFT, addDaysYmd, daysBetween, monthRange, usualStart } from '@/lib/period';

const long = (day: string) => format(parseISO(day), 'EEEE d MMMM', { locale: fr });
export const dayName = (d: number) => (d === 1 ? '1er' : String(d));

/** Usual first day of the month (pay day). */
export function MonthDayField({ id, value, onChange, disabled, payName }: {
  id: string;
  value: number;
  onChange: (day: number) => void;
  disabled?: boolean;
  /** Recurring pay that sets the day, if any. */
  payName?: string | null;
}) {
  return (
    <div>
      <label htmlFor={id} className="field-label">Jour habituel de votre paie</label>
      <select id={id} className="field" value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Le {dayName(d)} du mois</option>)}
      </select>
      <p className="mt-1 text-xs text-fg-muted">
        {payName ? `Suit la récurrence « ${payName} ». ` : ''}
        {value === 1
          ? 'Vos mois vont du 1er au dernier jour du mois.'
          : value > 28
            ? `Vos mois commencent le ${value}, ou le dernier jour des mois plus courts.`
            : `Vos mois vont du ${value} au ${dayName(value - 1)}.`}
      </p>
    </div>
  );
}

/** « Début de mois » tick box, for an income. */
export function MonthLabelField({ checked, onChange, recurring }: { checked: boolean; onChange: (on: boolean) => void; recurring: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-line-strong text-accent focus:ring-accent/25" />
      <span>
        <span className="block text-sm font-medium text-fg">Début de mois</span>
        <span className="block text-xs text-fg-muted">
          {recurring
            ? 'Chaque mois commence à la date de cette récurrence, qui ne change pas'
            : 'Cette paie ouvre un nouveau mois, à sa date'}
        </span>
      </span>
    </label>
  );
}

/** Label shown on the pay that opens a month; opens the window to move it. */
export function MonthBadge({ onClick }: { onClick?: () => void }) {
  const className = 'inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent';
  const content = <><CalendarCheck className="h-3 w-3" aria-hidden />Début de mois</>;
  if (!onClick) return <span className={className}>{content}</span>;
  return (
    // The padding gives a finger-sized target around the small label
    <button type="button" onClick={onClick} title="Décaler le début du mois" className="-my-2 py-2 sm:-my-1 sm:py-1">
      <span className={`${className} transition-colors hover:bg-accent/20`}>{content}</span>
    </button>
  );
}

/** Moves the start of one month a day earlier or later; transactions keep their dates. */
export function MonthStartModal({ months, monthKey, onClose }: { months: MonthSettings; monthKey: string; onClose: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { start, end } = monthRange(months, monthKey);
  const usual = usualStart(months.day, monthKey);
  const offset = daysBetween(usual, start);

  const save = async (body: object) => {
    setSaving(true);
    setError('');
    try {
      await saveMonthStart('PATCH', body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue');
    } finally {
      setSaving(false);
    }
  };
  const move = (n: number) => save({ month: monthKey, start: addDaysYmd(start, n) });

  return (
    <Modal title="Début de mois" onClose={onClose}>
      <div className="space-y-5 p-5">
        <div className="rounded-lg bg-surface-2 px-4 py-4 text-center" aria-live="polite">
          <p className="text-sm text-fg-muted">Ce mois commence le</p>
          <p className="mt-0.5 text-lg font-semibold text-fg">{long(start)}</p>
          <p className="mt-0.5 text-sm text-fg-muted">et finit le {long(end)}</p>
        </div>
        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          <button type="button" className="btn-secondary h-11 !px-2" disabled={saving || offset <= -MAX_SHIFT} onClick={() => move(-1)}>
            <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden />Un jour plus tôt
          </button>
          <button type="button" className="btn-secondary h-11 !px-2" disabled={saving || offset >= MAX_SHIFT} onClick={() => move(1)}>
            Un jour plus tard<ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
          </button>
        </div>
        <p className="text-xs text-fg-muted">
          Seul ce mois est décalé. Vos transactions et vos récurrences gardent leur date.
          {offset !== 0 && !months.labels[monthKey] && (
            <button type="button" className="ml-1 py-1 font-medium text-accent hover:underline" disabled={saving} onClick={() => save({ month: monthKey, start: null })}>
              Revenir au {dayName(Number(usual.slice(8)))}
            </button>
          )}
        </p>
        <div className="border-t border-line pt-4">
          <MonthDayField id="month-start-day" value={months.day} disabled={saving} payName={months.recurring?.description} onChange={(day) => save({ day })} />
        </div>
        {error && <p className="text-sm text-negative" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
