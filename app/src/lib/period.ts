// The user's months: from pay day to the day before the next one.
//
// A month is named by a key 'yyyy-MM': the calendar month in which it usually
// starts (with the 20th, '2026-12' runs from 20 December to 19 January). The key
// stays the same when that month is moved by a few days, even across the 1st.
// Shared by the API and the UI; days are 'yyyy-MM-dd' strings, compared as text.
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';

export interface MonthConfig {
  /** Usual first day of the month, 1 to 31. */
  day: number;
  /** Real first day of the months that don't start on the usual day. */
  starts: Record<string, string>;
}

export interface Range { start: string; end: string }

export const DEFAULT_MONTHS: MonthConfig = { day: 1, starts: {} };

/** A month can't start further than this from its usual day (months never overlap). */
export const MAX_SHIFT = 10;

const ymd = (d: Date) => format(d, 'yyyy-MM-dd');
export const addDaysYmd = (day: string, n: number) => ymd(addDays(parseISO(day), n));
export const daysBetween = (from: string, to: string) => differenceInCalendarDays(parseISO(to), parseISO(from));

export function shiftKey(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  return format(new Date(y, m - 1 + n, 1), 'yyyy-MM');
}

/** Number of months from `a` to `b`. */
export function keyDiff(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + mb - ma;
}

/** Usual first day of a month: the last day of the calendar month when it is too short (31 → 28 Feb). */
export function usualStart(day: number, key: string): string {
  const [y, m] = key.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${key}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

export const monthStart = (cfg: MonthConfig, key: string) => cfg.starts[key] ?? usualStart(cfg.day, key);

export function monthRange(cfg: MonthConfig, key: string): Range {
  return { start: monthStart(cfg, key), end: addDaysYmd(monthStart(cfg, shiftKey(key, 1)), -1) };
}

/** Month containing a day. */
export function monthKeyOf(cfg: MonthConfig, day: string): string {
  let key = shiftKey(day.slice(0, 7), 1);
  while (monthStart(cfg, key) > day) key = shiftKey(key, -1);
  return key;
}

/** Month whose usual start is the closest to a day. */
export function nearestMonth(usualDay: number, day: string): string {
  const base = day.slice(0, 7);
  return [shiftKey(base, -1), base, shiftKey(base, 1)].reduce((best, key) =>
    Math.abs(daysBetween(usualStart(usualDay, key), day)) < Math.abs(daysBetween(usualStart(usualDay, best), day)) ? key : best
  );
}

/** Whole month matching a range exactly, or null. */
export function monthOfRange(cfg: MonthConfig, range: Range): string | null {
  const key = monthKeyOf(cfg, range.start);
  const r = monthRange(cfg, key);
  return r.start === range.start && r.end === range.end ? key : null;
}

const isCalendarMonth = (r: Range) =>
  r.start.endsWith('-01') && addDaysYmd(r.end, 1).endsWith('-01') && r.start.slice(0, 7) === r.end.slice(0, 7);

/** "décembre 2026" for a calendar month, "20 déc. – 19 janv." otherwise (with the year when it isn't the current one). */
export function monthLabel(cfg: MonthConfig, key: string, now = new Date()): string {
  const r = monthRange(cfg, key);
  const start = parseISO(r.start);
  const end = parseISO(r.end);
  if (isCalendarMonth(r)) return format(start, 'MMMM yyyy', { locale: fr });
  const recent = Math.abs(keyDiff(key, format(now, 'yyyy-MM'))) < 6;
  return `${format(start, 'd MMM', { locale: fr })} – ${format(end, recent ? 'd MMM' : 'd MMM yyyy', { locale: fr })}`;
}

/** Short label for a chart axis. */
export function monthTick(cfg: MonthConfig, key: string): string {
  const r = monthRange(cfg, key);
  return format(parseISO(r.start), isCalendarMonth(r) ? 'MMM yy' : 'd MMM yy', { locale: fr });
}
