// The user's months: usual first day, « Début de mois » label on a pay, and the
// months moved by a few days. Personal settings: nothing here changes a transaction.
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { requireUserId } from '@/lib/auth';
import { canReadWallet } from '@/lib/auth/wallet-permissions';
import { getMonthSettings } from '@/lib/month-start';
import { MAX_SHIFT, daysBetween, nearestMonth, usualStart } from '@/lib/period';

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function handle(run: (userId: number) => Promise<NextResponse>) {
  let userId: number;
  try {
    userId = await requireUserId();
  } catch {
    return fail('Non autorisé', 401);
  }
  try {
    return await run(userId);
  } catch (error) {
    console.error('Month start error:', error);
    return fail('Erreur lors du réglage du début de mois', 500);
  }
}

const settings = async (userId: number) => NextResponse.json(await getMonthSettings(userId));

export async function GET() {
  return handle(settings);
}

/** { day: 1-31 } sets the usual day; { month: 'yyyy-MM', start: 'yyyy-MM-dd' | null } moves one month (null: back to normal). */
export async function PATCH(request: NextRequest) {
  return handle(async (userId) => {
    const { day, month, start } = await request.json();

    if (day !== undefined) {
      if (!Number.isInteger(day) || day < 1 || day > 31) return fail('Le jour doit être compris entre 1 et 31');
      // Chosen by hand: the day no longer follows a recurring pay
      await pool.query('UPDATE users SET month_start_day = $1, month_start_transaction_id = NULL WHERE id = $2', [day, userId]);
      return settings(userId);
    }

    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail('Mois invalide');
    if (start === null) {
      await pool.query('DELETE FROM month_starts WHERE user_id = $1 AND month = $2', [userId, `${month}-01`]);
      return settings(userId);
    }
    if (typeof start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(start) || isNaN(new Date(start).getTime())) return fail('Date invalide');
    const current = await getMonthSettings(userId);
    const usual = usualStart(current.day, month);
    if (Math.abs(daysBetween(usual, start)) > MAX_SHIFT) {
      return fail(`Le début du mois ne peut pas s'éloigner de plus de ${MAX_SHIFT} jours du jour habituel`);
    }
    const label = current.labels[month];
    const pay = label ? await pool.query('SELECT date::text AS date FROM transactions WHERE id = $1', [label]) : null;
    const shift = daysBetween(pay?.rows[0]?.date ?? usual, start);
    await pool.query(
      `INSERT INTO month_starts (user_id, month, transaction_id, shift_days) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, month) DO UPDATE SET transaction_id = EXCLUDED.transaction_id, shift_days = EXCLUDED.shift_days`,
      [userId, `${month}-01`, label ?? null, shift]
    );
    return settings(userId);
  });
}

/** { transaction_id }: puts the « Début de mois » label on a pay. */
export async function POST(request: NextRequest) {
  return handle(async (userId) => {
    const { transaction_id } = await request.json();
    const found = await pool.query(
      'SELECT id, wallet_id, type, date::text AS date, is_recurring, recurrence_type FROM transactions WHERE id = $1',
      [Number(transaction_id) || 0]
    );
    const tx = found.rows[0];
    if (!tx || !(await canReadWallet(tx.wallet_id, userId))) return fail('Transaction non trouvée', 404);
    if (tx.type !== 'income') return fail('Seul un revenu peut marquer le début du mois');
    const payDay = Number(tx.date.slice(8));

    // A recurring pay keeps its own dates: every month starts on them
    if (tx.is_recurring) {
      if (tx.recurrence_type !== 'monthly') return fail('Seul un revenu mensuel peut marquer le début du mois');
      await pool.query('UPDATE users SET month_start_day = $1, month_start_transaction_id = $2 WHERE id = $3', [payDay, tx.id, userId]);
      return settings(userId);
    }

    const current = await getMonthSettings(userId);
    const day = current.chosen ? current.day : payDay;
    const month = nearestMonth(day, tx.date);
    if (Math.abs(daysBetween(usualStart(day, month), tx.date)) > MAX_SHIFT) {
      return fail(`Cette date est à plus de ${MAX_SHIFT} jours de votre début de mois habituel (le ${day}). Changez d'abord ce jour dans « Mon profil ».`);
    }
    if (!current.chosen) await pool.query('UPDATE users SET month_start_day = $1 WHERE id = $2', [day, userId]);
    await pool.query('DELETE FROM month_starts WHERE user_id = $1 AND transaction_id = $2', [userId, tx.id]);
    await pool.query(
      `INSERT INTO month_starts (user_id, month, transaction_id, shift_days) VALUES ($1, $2, $3, 0)
       ON CONFLICT (user_id, month) DO UPDATE SET transaction_id = EXCLUDED.transaction_id, shift_days = 0`,
      [userId, `${month}-01`, tx.id]
    );
    return settings(userId);
  });
}

/** ?transaction_id=: takes the label off. The usual day is kept. */
export async function DELETE(request: NextRequest) {
  return handle(async (userId) => {
    const id = Number(request.nextUrl.searchParams.get('transaction_id')) || 0;
    await pool.query('UPDATE users SET month_start_transaction_id = NULL WHERE id = $1 AND month_start_transaction_id = $2', [userId, id]);
    await pool.query('DELETE FROM month_starts WHERE user_id = $1 AND transaction_id = $2', [userId, id]);
    return settings(userId);
  });
}
