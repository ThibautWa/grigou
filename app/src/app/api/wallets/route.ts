// app/api/wallets/route.ts
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { encrypt } from '@/lib/crypto';
import { Movement, addMoney, encryptBalance, totals } from '@/lib/money';
import { CreateWalletDto } from '@/types/wallet';
import { requireUserId } from '@/lib/auth';
import { canCreateWallet } from '@/lib/auth/user-role';

// GET /api/wallets - Récupérer tous les portefeuilles accessibles par l'utilisateur
export async function GET(request: NextRequest) {
  try {
    // Vérifier l'authentification
    let userId: number;
    try {
      userId = await requireUserId();
    } catch (error) {
      return NextResponse.json(
        { error: 'Non autorisé' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const includeArchived = searchParams.get('includeArchived') === 'true';
    const includeStats = searchParams.get('includeStats') === 'true';

    // Requête pour récupérer les wallets possédés ET les wallets partagés
    let query = `
      SELECT 
        w.*,
        CASE 
          WHEN w.user_id = $1 THEN 'owner'
          ELSE ws.permission
        END as permission,
        owner.first_name as owner_first_name,
        owner.last_name as owner_last_name,
        owner.email as owner_email
        ${includeStats ? `, 
          (SELECT COUNT(*) FROM transactions t WHERE t.wallet_id = w.id) as transaction_count,
          (SELECT MAX(t.date) FROM transactions t WHERE t.wallet_id = w.id) as last_transaction_date
        ` : ''}
      FROM wallets w
      LEFT JOIN wallet_shares ws ON ws.wallet_id = w.id AND ws.user_id = $1 AND ws.accepted_at IS NOT NULL
      LEFT JOIN users owner ON owner.id = w.user_id
      WHERE (w.user_id = $1 OR (ws.user_id = $1 AND ws.accepted_at IS NOT NULL))
    `;

    const params: any[] = [userId];

    if (!includeArchived) {
      query += ' AND w.archived = FALSE';
    }

    query += ' ORDER BY w.user_id = $1 DESC, w.is_default DESC, w.created_at ASC';

    const result = await pool.query(query, params);

    // Amounts are encrypted: balances are computed here
    const movements = new Map<number, Movement[]>();
    if (includeStats) {
      const all = await pool.query(
        'SELECT wallet_id, type, amount FROM transactions WHERE wallet_id = ANY($1::int[])',
        [result.rows.map((w) => w.id)]
      );
      for (const t of all.rows) {
        const list = movements.get(t.wallet_id);
        if (list) list.push(t);
        else movements.set(t.wallet_id, [t]);
      }
    }

    // Convertir les strings en numbers pour les montants
    const wallets = result.rows.map(({ owner_first_name, owner_last_name, ...row }) => ({
      ...row,
      owner_name: row.permission === 'owner' ? null : `${owner_first_name} ${owner_last_name}`,
      initial_balance: parseFloat(row.initial_balance),
      current_balance: includeStats ? addMoney(row.initial_balance, totals(movements.get(row.id) ?? []).net) : undefined,
      transaction_count: row.transaction_count ? parseInt(row.transaction_count) : undefined,
    }));

    return NextResponse.json(wallets);
  } catch (error) {
    console.error('Error fetching wallets:', error);
    return NextResponse.json(
      { error: 'Failed to fetch wallets' },
      { status: 500 }
    );
  }
}

// POST /api/wallets - Créer un nouveau portefeuille pour l'utilisateur
export async function POST(request: NextRequest) {
  try {
    let userId: number;
    try {
      userId = await requireUserId();
    } catch {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    // ── Vérification de la limite de portefeuilles ──
    const walletCheck = await canCreateWallet(userId);
    if (!walletCheck.allowed) {
      return NextResponse.json(
        {
          error: walletCheck.reason,
          code: 'WALLET_LIMIT_REACHED',
          limit: walletCheck.limit,
        },
        { status: 403 },
      );
    }

    const body: CreateWalletDto = await request.json();

    if (!body.name || body.name.trim() === '') {
      return NextResponse.json(
        { error: 'Le nom du portefeuille est obligatoire' },
        { status: 400 }
      );
    }

    // Vérifier si c'est le premier portefeuille de l'utilisateur
    const existingWallets = await pool.query(
      'SELECT COUNT(*) as count FROM wallets WHERE user_id = $1',
      [userId]
    );
    const isFirstWallet = parseInt(existingWallets.rows[0].count) === 0;

    const result = await pool.query(
      `INSERT INTO wallets (user_id, name, description, initial_balance, is_default) 
       VALUES ($1, $2, $3, $4, $5) 
       RETURNING *`,
      [
        userId,
        encrypt(body.name.trim()),
        encrypt(body.description || null),
        encryptBalance(body.initial_balance || 0),
        isFirstWallet, // Le premier portefeuille est automatiquement le défaut
      ]
    );

    const wallet = {
      ...result.rows[0],
      initial_balance: parseFloat(result.rows[0].initial_balance),
      permission: 'owner',
    };

    return NextResponse.json(wallet, { status: 201 });
  } catch (error) {
    console.error('Error creating wallet:', error);
    return NextResponse.json(
      { error: 'Impossible de créer le portefeuille' },
      { status: 500 }
    );
  }
}
