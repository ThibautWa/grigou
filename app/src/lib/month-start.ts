// Reads the user's month settings from the database (server side).
import pool from '@/lib/db';
import { MAX_SHIFT, MonthConfig, addDaysYmd, daysBetween, usualStart } from '@/lib/period';

export interface MonthSettings extends MonthConfig {
  /** False until the user chooses a day (months then start on the 1st). */
  chosen: boolean;
  /** Recurring pay carrying the « Début de mois » label: it sets the usual day. */
  recurring: { id: number; description: string | null } | null;
  /** One-off pays carrying the label, by month. */
  labels: Record<string, number>;
}

export async function getMonthSettings(userId: number): Promise<MonthSettings> {
  const [user, months] = await Promise.all([
    pool.query(
      `SELECT u.month_start_day, t.id, t.description, EXTRACT(DAY FROM t.date)::int AS pay_day
       FROM users u
       LEFT JOIN transactions t ON t.id = u.month_start_transaction_id AND t.is_recurring
       WHERE u.id = $1`,
      [userId]
    ),
    pool.query(
      `SELECT to_char(m.month, 'YYYY-MM') AS key, m.transaction_id, m.shift_days, t.date::text AS pay_date
       FROM month_starts m
       LEFT JOIN transactions t ON t.id = m.transaction_id
       WHERE m.user_id = $1`,
      [userId]
    ),
  ]);
  const u = user.rows[0];
  const day: number = u?.pay_day ?? u?.month_start_day ?? 1;
  const starts: Record<string, string> = {};
  const labels: Record<string, number> = {};
  for (const m of months.rows) {
    const start = addDaysYmd(m.pay_date ?? usualStart(day, m.key), m.shift_days);
    // The usual day or the pay's date may have changed since: too far, the label no longer applies
    if (Math.abs(daysBetween(usualStart(day, m.key), start)) > MAX_SHIFT) continue;
    starts[m.key] = start;
    if (m.transaction_id) labels[m.key] = m.transaction_id;
  }
  return {
    day,
    starts,
    labels,
    chosen: u?.month_start_day != null,
    recurring: u?.id ? { id: u.id, description: u.description } : null,
  };
}
