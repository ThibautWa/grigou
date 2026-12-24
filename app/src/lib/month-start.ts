// Reads the user's month settings from the database (server side).
import pool from '@/lib/db';
import { format } from 'date-fns';
import { MAX_SHIFT, MonthConfig, addDaysYmd, daysBetween, monthKeyOf, nearestMonth, shiftKey, usualStart } from '@/lib/period';

export interface MonthSettings extends MonthConfig {
  /** False until the user chooses a day (months then start on the 1st). */
  chosen: boolean;
  /** Recurring pay carrying the « Début de mois » label: it sets the usual day. */
  recurring: { id: number; description: string | null } | null;
  /** One-off pays carrying the label, by month. */
  labels: Record<string, number>;
  /** Until a day is chosen: the day the pay seems to come, if any. */
  payDayGuess: number | null;
  /** Pay received a few days off the usual day, while the user hasn't said what to do with it. */
  latePay: { transactionId: number; month: string; date: string } | null;
}

/** Further than this from the usual day, an income is not taken for the pay. */
const PAY_WINDOW = 5;

export async function getMonthSettings(userId: number): Promise<MonthSettings> {
  const [user, months] = await Promise.all([
    pool.query(
      `SELECT u.month_start_day, t.id, t.description, EXTRACT(DAY FROM t.date)::int AS pay_day
       FROM users u
       LEFT JOIN transactions t ON t.id = u.month_start_transaction_id AND t.is_recurring
         AND t.type = 'income' AND t.recurrence_type = 'monthly'
       WHERE u.id = $1`,
      [userId]
    ),
    pool.query(
      `SELECT to_char(m.month, 'YYYY-MM') AS key, m.transaction_id, m.shift_days, t.date::text AS pay_date
       FROM month_starts m
       LEFT JOIN transactions t ON t.id = m.transaction_id AND t.type = 'income'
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
    if (m.pay_date) labels[m.key] = m.transaction_id;
  }
  const chosen = u?.month_start_day != null;
  return {
    day,
    starts,
    labels,
    chosen,
    payDayGuess: chosen ? null : await guessPayDay(userId),
    latePay: chosen ? await findLatePay(userId, { day, starts }) : null,
    recurring: u?.id ? { id: u.id, description: u.description } : null,
  };
}

/** Day of the user's salary: the recurring one first, else the last one received. */
async function guessPayDay(userId: number): Promise<number | null> {
  const { rows } = await pool.query(
    `SELECT EXTRACT(DAY FROM t.date)::int AS day
     FROM transactions t
     JOIN wallets w ON w.id = t.wallet_id AND w.user_id = $1
     JOIN categories c ON c.id = t.category_id AND c.user_id IS NULL AND c.name = 'Salaire'
     WHERE t.type = 'income' AND (NOT t.is_recurring OR t.recurrence_type = 'monthly')
     ORDER BY t.is_recurring DESC, t.date DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0]?.day ?? null;
}

/**
 * The pay is an income in « Salaire », or in the category of a monthly income due on
 * the usual day. Only the current month and the next one (early pay) are looked at.
 */
async function findLatePay(userId: number, cfg: MonthConfig): Promise<MonthSettings['latePay']> {
  // From the 1st: calendar months, not tied to a pay
  if (cfg.day === 1) return null;
  const today = format(new Date(), 'yyyy-MM-dd');
  const current = monthKeyOf(cfg, today);
  const months = [shiftKey(current, 1), current].filter((key) => !cfg.starts[key]);
  if (!months.length) return null;

  const { rows } = await pool.query(
    `SELECT t.id, t.date::text AS date
     FROM transactions t
     JOIN wallets w ON w.id = t.wallet_id AND w.user_id = $1
     JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'income' AND NOT COALESCE(t.is_recurring, false) AND t.date BETWEEN $2 AND $3
       AND ((c.user_id IS NULL AND c.name = 'Salaire') OR (
         NOT (c.user_id IS NULL AND c.name IN ('Remboursement', 'Ajustement'))
         AND EXISTS (
           SELECT 1 FROM transactions r
           WHERE r.wallet_id = t.wallet_id AND r.category_id = t.category_id AND r.type = 'income'
             AND r.is_recurring AND r.recurrence_type = 'monthly' AND EXTRACT(DAY FROM r.date) = $4
         )))
     ORDER BY t.date, t.id`,
    [userId, addDaysYmd(usualStart(cfg.day, current), -PAY_WINDOW), today, cfg.day]
  );
  for (const month of months) {
    const usual = usualStart(cfg.day, month);
    const gap = (date: string) => Math.abs(daysBetween(usual, date));
    const pays = rows
      .filter((t) => nearestMonth(cfg.day, t.date) === month && gap(t.date) <= PAY_WINDOW)
      .sort((a, b) => gap(a.date) - gap(b.date));
    // One came on the usual day: nothing to move
    if (pays.length && gap(pays[0].date) > 0) return { transactionId: pays[0].id, month, date: pays[0].date };
  }
  return null;
}
