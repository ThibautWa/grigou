// Grouping of transactions by calendar day, shared by every transaction list.
import { format, isSameYear, isToday, isYesterday } from 'date-fns';
import { fr } from 'date-fns/locale';
import { toDay, ymd } from './recurrence';

export interface DayGroup<T> {
  /** 'yyyy-MM-dd', local time */
  key: string;
  day: Date;
  items: T[];
  /** Income minus expenses of the day */
  net: number;
}

/** Splits already sorted items into days, keeping their order. */
export function groupByDay<T extends { date: string; type: 'income' | 'outcome'; amount: number | string }>(items: T[]): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>();
  for (const item of items) {
    const day = toDay(item.date);
    const key = ymd(day);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, day, items: [], net: 0 }));
    group.items.push(item);
    group.net += (item.type === 'income' ? 1 : -1) * Number(item.amount);
  }
  return Array.from(groups.values());
}

/** "Aujourd'hui · 23 déc.", "Lundi 21 décembre", "Mardi 30 décembre 2025" */
export function dayTitle(day: Date): string {
  const label = format(day, isSameYear(day, new Date()) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy', { locale: fr });
  if (isToday(day)) return `Aujourd'hui · ${format(day, 'd MMM', { locale: fr })}`;
  if (isYesterday(day)) return `Hier · ${format(day, 'd MMM', { locale: fr })}`;
  return label.charAt(0).toUpperCase() + label.slice(1);
}
