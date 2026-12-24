import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { importIndex } from '@/lib/crypto';
import { requireUserId } from '@/lib/auth';
import { canReadWallet } from '@/lib/auth/wallet-permissions';

const MAX_REFS = 5000;

/**
 * { wallet_id, refs }: which operations of a statement were imported before, as { transaction id: ref }.
 * The database only holds their fingerprint protected by the key, which the browser cannot compute.
 */
export async function POST(request: NextRequest) {
  let userId: number;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }
  try {
    const body = await request.json().catch(() => null);
    const refs = body?.refs;
    if (!Number.isInteger(body?.wallet_id) || !Array.isArray(refs) || refs.length > MAX_REFS || !refs.every((r) => typeof r === 'string' && /^[0-9a-f]{64}$/.test(r))) {
      return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
    }
    if (!(await canReadWallet(body.wallet_id, userId))) {
      return NextResponse.json({ error: 'Accès au wallet refusé' }, { status: 403 });
    }
    const byIndex = new Map((refs as string[]).map((ref) => [importIndex(ref), ref]));
    const { rows } = await pool.query(
      'SELECT id, import_ref FROM transactions WHERE wallet_id = $1 AND import_ref = ANY($2::text[])',
      [body.wallet_id, Array.from(byIndex.keys())]
    );
    return NextResponse.json(Object.fromEntries(rows.map((r) => [r.id, byIndex.get(r.import_ref)])));
  } catch (error) {
    console.error('Error comparing imported transactions:', error);
    return NextResponse.json({ error: 'Erreur lors de la comparaison du relevé' }, { status: 500 });
  }
}
