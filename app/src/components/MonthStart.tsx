'use client';

import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ArrowRight, CalendarCheck, ChevronDown } from 'lucide-react';
import Modal from './Modal';
import { saveMonthStart } from '@/hooks/useMonthStart';
import type { MonthSettings } from '@/lib/month-start';
import { MAX_SHIFT, MonthConfig, addDaysYmd, daysBetween, monthKeyOf, monthRange, monthStart, usualStart } from '@/lib/period';

const dayMonth = (day: string) => format(parseISO(day), 'd MMMM', { locale: fr }).replace(/^1 /, '1er ');
const dayName = (d: number) => (d === 1 ? '1er' : String(d));
const today = () => format(new Date(), 'yyyy-MM-dd');

/** "du 20 au 19" */
export const usualMonth = (day: number) => (day === 1 ? 'du 1er au dernier jour' : `du ${day} au ${dayName(day - 1)}`);

/** Runs a save, with its state for the buttons and its error. */
function useSave() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (run: () => Promise<unknown>) => {
    setSaving(true);
    setError('');
    try {
      await run();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue');
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, save, error: error && <p className="text-sm text-negative" role="alert">{error}</p> };
}

function MonthPreview({ label, start, end }: { label: string; start: string; end: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 rounded-lg bg-accent/10 px-3 py-2.5 text-sm text-fg" aria-live="polite">
      {label} :
      <span className="inline-flex items-center gap-1.5 font-semibold">
        {dayMonth(start)} <ArrowRight className="h-3.5 w-3.5 text-fg-subtle" aria-label="au" /> {dayMonth(end)}
      </span>
    </p>
  );
}

/** « Quel jour recevez-vous votre paie ? »: the usual first day of the month. */
export function PayDayField({ id, value, onChange, disabled, payName, hideLabel }: {
  id: string;
  value: number | null;
  onChange: (day: number) => void;
  disabled?: boolean;
  /** Recurring pay that sets the day, if any. */
  payName?: string | null;
  /** The question is already written above. */
  hideLabel?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'field-label'}>Quel jour recevez-vous votre paie ?</label>
      <div className="flex items-center gap-3">
        <select id={id} className="field h-11 !w-auto min-w-28 !py-1 font-medium" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}>
          {value === null && <option value="" disabled>Choisir</option>}
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Le {dayName(d)}</option>)}
        </select>
        <span className="text-sm text-fg-muted">de chaque mois</span>
      </div>
      {(payName || (value ?? 0) > 28) && (
        <p className="mt-1.5 text-xs text-fg-muted">
          {payName ? `Suit la récurrence « ${payName} ». ` : ''}
          {(value ?? 0) > 28 ? 'Le dernier jour du mois quand il est plus court.' : ''}
        </p>
      )}
    </div>
  );
}

function Card({ title, text, children, className }: { title: string; text: string; children: React.ReactNode; className: string }) {
  return (
    <section className="card mb-6 p-5 md:flex md:items-center md:justify-between md:gap-10">
      <div className="flex gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
          <CalendarCheck className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-base font-semibold text-fg">{title}</h2>
          <p className="mt-1 max-w-xl text-sm text-fg-muted">{text}</p>
        </div>
      </div>
      <div className={`mt-4 space-y-3 md:mt-0 md:shrink-0 ${className}`}>{children}</div>
    </section>
  );
}

/** Asked once, until the user answers. */
export function PayDayQuestion({ guess }: { guess: number | null }) {
  const [day, setDay] = useState(guess);
  const { saving, save, error } = useSave();
  const cfg: MonthConfig | null = day ? { day, starts: {} } : null;
  return (
    <Card className="md:w-[25rem]" title="Quel jour recevez-vous votre paie ?" text="Grigou comptera vos mois d’une paie à la suivante, pour voir ce que vous dépensez avec chacune.">
      <PayDayField id="pay-day-question" value={day} onChange={setDay} disabled={saving} hideLabel />
      {cfg && <MonthPreview label="Votre mois en cours" {...monthRange(cfg, monthKeyOf(cfg, today()))} />}
      <div className="flex gap-2">
        <button type="button" className="btn-primary h-11 flex-1" disabled={!day || saving} onClick={() => save(() => saveMonthStart('PATCH', { day }))}>Valider</button>
        <button type="button" className="btn-secondary h-11 flex-1 whitespace-nowrap" disabled={saving} onClick={() => save(() => saveMonthStart('PATCH', { day: 1 }))}>Garder le 1er</button>
      </div>
      {error}
    </Card>
  );
}

/** The pay came a few days early or late: offers to start that month on it. */
export function LatePayCard({ day, pay }: { day: number; pay: NonNullable<MonthSettings['latePay']> }) {
  const { saving, save, error } = useSave();
  const paid = dayName(Number(pay.date.slice(8)));
  const usual = dayName(Number(usualStart(day, pay.month).slice(8)));
  return (
    <Card className="md:w-72" title={`Votre paie est arrivée le ${dayMonth(pay.date)}`} text={`D’habitude, c’est le ${usual}. Faire commencer ce mois-ci le ${paid}\u00a0? Les mois suivants ne changent pas.`}>
      <div className="flex gap-2">
        <button type="button" className="btn-primary h-11 flex-1 whitespace-nowrap" disabled={saving} onClick={() => save(() => saveMonthStart('POST', { transaction_id: pay.transactionId }))}>Oui, le {paid}</button>
        <button type="button" className="btn-secondary h-11 flex-1 whitespace-nowrap" disabled={saving} onClick={() => save(() => saveMonthStart('PATCH', { month: pay.month, start: null }))}>Garder le {usual}</button>
      </div>
      {error}
    </Card>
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

/** Changes the usual pay day, or the first day of one month; transactions keep their dates. */
export function MonthStartModal({ months, monthKey, onClose }: { months: MonthSettings; monthKey: string; onClose: () => void }) {
  const { saving, save, error } = useSave();
  const [day, setDay] = useState(months.day);
  // First day picked for this month only; null: not touched
  const [picked, setPicked] = useState<string | null>(null);
  const before = monthRange(months, monthKey);
  const isCurrent = monthKey === monthKeyOf(months, today());
  const [showMove, setShowMove] = useState(!isCurrent || before.start !== usualStart(months.day, monthKey));

  // With another usual day, only the months opened by a pay keep their own start (as on the server)
  const cfg: MonthConfig = day === months.day ? months : {
    day,
    starts: Object.fromEntries(Object.entries(months.starts).filter(([key, start]) =>
      months.labels[key] && Math.abs(daysBetween(usualStart(day, key), start)) <= MAX_SHIFT)),
  };
  const key = day === months.day ? monthKey : monthKeyOf(cfg, isCurrent ? today() : before.start);
  const usual = usualStart(day, key);
  const start = picked ?? monthStart(cfg, key);
  const { end } = monthRange({ day, starts: { ...cfg.starts, [key]: start } }, key);

  const submit = async () => {
    const saved = await save(async () => {
      if (day !== months.day) await saveMonthStart('PATCH', { day });
      if (start !== monthStart(cfg, key)) await saveMonthStart('PATCH', { month: key, start: start === usual ? null : start });
    });
    if (saved) onClose();
  };

  return (
    <Modal title="Votre mois" onClose={onClose}>
      <div className="space-y-4 p-5">
        <PayDayField
          id="month-start-day"
          value={day}
          disabled={saving}
          payName={day === months.day ? months.recurring?.description : null}
          onChange={(d) => { setDay(d); setPicked(null); }}
        />
        <MonthPreview label={isCurrent ? 'Votre mois en cours' : 'Ce mois'} start={start} end={end} />
        <div className="border-t border-line pt-1">
          <button type="button" aria-expanded={showMove} onClick={() => setShowMove(!showMove)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm text-fg-muted hover:text-fg">
            La paie est arrivée un autre jour {isCurrent ? 'ce mois-ci' : 'ce mois-là'}&nbsp;?
            <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${showMove ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {showMove && (
            <div className="pb-1">
              <label htmlFor="month-start-move" className="field-label">Faire commencer ce mois le</label>
              <select id="month-start-move" className="field h-11 !py-1" value={start} disabled={saving} onChange={(e) => setPicked(e.target.value)}>
                {Array.from({ length: 2 * MAX_SHIFT + 1 }, (_, i) => addDaysYmd(usual, i - MAX_SHIFT)).map((d) => (
                  <option key={d} value={d}>{format(parseISO(d), 'EEEE', { locale: fr })} {dayMonth(d)}{d === usual ? ' (jour habituel)' : ''}</option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-fg-muted">Les autres mois ne changent pas. Vos transactions gardent leur date.</p>
            </div>
          )}
        </div>
        {error}
        <button type="button" className="btn-primary h-11 w-full" disabled={saving} onClick={submit}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </Modal>
  );
}
