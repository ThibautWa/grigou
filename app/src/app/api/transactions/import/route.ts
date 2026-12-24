import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { encrypt, importIndex } from '@/lib/crypto';
import { encryptAmount } from '@/lib/money';
import { requireUserId } from '@/lib/auth';
import { canWriteWallet } from '@/lib/auth/wallet-permissions';
import { parseDate } from '@/lib/ofx';

const MAX_LINES = 5000;
const MAX_AMOUNT = 99999999.99; // numeric(10,2)

interface Line {
  ref: string;
  type: 'income' | 'outcome';
  amount: number;
  date: string;
  description: string | null;
  category_id: number;
}

/** Checked line, or null if anything is off. */
function readLine(raw: any): Line | null {
  if (!raw || typeof raw !== 'object') return null;
  const { ref, type, amount, date, description, category_id } = raw;
  if (typeof ref !== 'string' || !/^[0-9a-f]{64}$/.test(ref)) return null;
  if (type !== 'income' && type !== 'outcome') return null;
  if (typeof amount !== 'number' || !(amount >= 0.01 && amount <= MAX_AMOUNT)) return null;
  if (typeof date !== 'string' || parseDate(date.replace(/-/g, '')) !== date) return null;
  if (!Number.isInteger(category_id)) return null;
  if (description != null && typeof description !== 'string') return null;
  return { ref, type, amount, date, description: description?.trim().slice(0, 500) || null, category_id };
}

/** Adds the operations of a bank statement, all or none. Those imported before are left out. */
export async function POST(request: NextRequest) {
  let userId: number;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => null);
    const walletId = body?.wallet_id;
    if (!Number.isInteger(walletId) || !Array.isArray(body.transactions)) {
      return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
    }
    if (!(await canWriteWallet(walletId, userId))) {
      return NextResponse.json({ error: 'Vous ne pouvez pas ajouter de transactions dans ce portefeuille' }, { status: 403 });
    }
    if (body.transactions.length === 0 || body.transactions.length > MAX_LINES) {
      return NextResponse.json({ error: `Importez entre 1 et ${MAX_LINES} opérations à la fois` }, { status: 400 });
    }
    const lines: (Line | null)[] = body.transactions.map(readLine);
    if (lines.includes(null)) {
      return NextResponse.json({ error: "Une opération est invalide. Rien n'a été importé." }, { status: 400 });
    }

    // Same rule as a single transaction: the category must be one of the user's or a system one
    const categoryIds = Array.from(new Set((lines as Line[]).map((l) => l.category_id)));
    const allowed = await pool.query(
      `SELECT id FROM categories
       WHERE id = ANY($1::int[]) AND (is_system = TRUE OR user_id = $2) AND is_active = TRUE`,
      [categoryIds, userId]
    );
    if (allowed.rows.length !== categoryIds.length) {
      return NextResponse.json({ error: "Une catégorie est invalide. Rien n'a été importé." }, { status: 400 });
    }

    const result = await pool.query(
      `INSERT INTO transactions (wallet_id, type, amount, description, category_id, date, is_recurring, import_ref)
       SELECT $1, l.type, l.amount, l.description, l.category_id, l.date, FALSE, l.ref
       FROM jsonb_to_recordset($2::jsonb)
         AS l(ref text, type text, amount text, description text, category_id int, date date)
       ON CONFLICT (wallet_id, import_ref) WHERE import_ref IS NOT NULL DO NOTHING`,
      [walletId, JSON.stringify((lines as Line[]).map((l) => ({ ...l, ref: importIndex(l.ref), amount: encryptAmount(l.amount), description: encrypt(l.description) })))]
    );
    const imported = result.rowCount ?? 0;
    return NextResponse.json({ imported, skipped: lines.length - imported }, { status: 201 });
  } catch (error) {
    console.error('Error importing transactions:', error);
    return NextResponse.json({ error: "Erreur lors de l'import. Rien n'a été importé." }, { status: 500 });
  }
}
