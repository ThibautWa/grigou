// app/api/wallets/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { encrypt } from '@/lib/crypto';
import { addMoney, encryptBalance, totals } from '@/lib/money';
import { UpdateWalletDto } from '@/types/wallet';
import { requireUserId } from '@/lib/auth';
import { requireWalletAccess, isWalletOwner } from '@/lib/auth/wallet-permissions';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// GET /api/wallets/[id] - Récupérer un portefeuille spécifique
export async function GET(
    request: NextRequest,
    { params }: RouteParams
) {
    try {
        // Vérifier l'authentification
        let userId: number;
        try {
            userId = await requireUserId();
        } catch (error) {
            return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
        }

        const { id } = await params;
        const walletId = parseInt(id);

        if (isNaN(walletId)) {
            return NextResponse.json(
                { error: 'Invalid wallet ID' },
                { status: 400 }
            );
        }

        // Vérifier l'accès au wallet
        const access = await requireWalletAccess(walletId, userId, 'read');
        if (!access.allowed) {
            return NextResponse.json(
                { error: access.error },
                { status: 403 }
            );
        }

        const result = await pool.query(
            `SELECT w.*,
                COUNT(DISTINCT t.id) as transaction_count,
                MAX(t.date) as last_transaction_date
             FROM wallets w
             LEFT JOIN transactions t ON t.wallet_id = w.id
             WHERE w.id = $1
             GROUP BY w.id`,
            [walletId]
        );

        if (result.rows.length === 0) {
            return NextResponse.json(
                { error: 'Wallet not found' },
                { status: 404 }
            );
        }

        const movements = await pool.query('SELECT type, amount FROM transactions WHERE wallet_id = $1', [walletId]);

        const wallet = {
            ...result.rows[0],
            initial_balance: parseFloat(result.rows[0].initial_balance),
            current_balance: addMoney(result.rows[0].initial_balance, totals(movements.rows).net),
            transaction_count: parseInt(result.rows[0].transaction_count),
            permission: access.permission, // Inclure la permission dans la réponse
        };

        return NextResponse.json(wallet);
    } catch (error) {
        console.error('Error fetching wallet:', error);
        return NextResponse.json(
            { error: 'Failed to fetch wallet' },
            { status: 500 }
        );
    }
}

// PATCH /api/wallets/[id] - Mettre à jour un portefeuille
export async function PATCH(
    request: NextRequest,
    { params }: RouteParams
) {
    try {
        // Vérifier l'authentification
        let userId: number;
        try {
            userId = await requireUserId();
        } catch (error) {
            return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
        }

        const { id } = await params;
        const walletId = parseInt(id);

        if (isNaN(walletId)) {
            return NextResponse.json(
                { error: 'Invalid wallet ID' },
                { status: 400 }
            );
        }

        // Vérifier l'accès admin au wallet
        const access = await requireWalletAccess(walletId, userId, 'admin');
        if (!access.allowed) {
            return NextResponse.json(
                { error: access.error },
                { status: 403 }
            );
        }

        const body: UpdateWalletDto = await request.json();

        // Construire la requête UPDATE dynamiquement
        const updates: string[] = [];
        const values: any[] = [];
        let paramIndex = 1;

        if (body.name !== undefined) {
            if (body.name.trim() === '') {
                return NextResponse.json(
                    { error: 'Wallet name cannot be empty' },
                    { status: 400 }
                );
            }
            updates.push(`name = $${paramIndex++}`);
            values.push(encrypt(body.name.trim()));
        }

        if (body.description !== undefined) {
            updates.push(`description = $${paramIndex++}`);
            values.push(encrypt(body.description || null));
        }

        if (body.initial_balance !== undefined) {
            updates.push(`initial_balance = $${paramIndex++}`);
            values.push(encryptBalance(body.initial_balance));
        }

        if (body.is_default !== undefined) {
            if (body.is_default) {
                // Retirer le statut de tous les autres wallets de l'utilisateur
                await pool.query(
                    'UPDATE wallets SET is_default = FALSE WHERE user_id = $1',
                    [userId]
                );
            }
            updates.push(`is_default = $${paramIndex++}`);
            values.push(body.is_default);
        }

        if (body.archived !== undefined) {
            updates.push(`archived = $${paramIndex++}`);
            values.push(body.archived);
        }

        if (updates.length === 0) {
            return NextResponse.json(
                { error: 'No valid fields to update' },
                { status: 400 }
            );
        }

        values.push(walletId);

        const query = `
            UPDATE wallets
            SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP
            WHERE id = $${paramIndex}
            RETURNING *
        `;

        const result = await pool.query(query, values);

        if (result.rows.length === 0) {
            return NextResponse.json(
                { error: 'Wallet not found' },
                { status: 404 }
            );
        }

        const updatedWallet = {
            ...result.rows[0],
            initial_balance: parseFloat(result.rows[0].initial_balance),
        };

        return NextResponse.json(updatedWallet);
    } catch (error) {
        console.error('Error updating wallet:', error);
        return NextResponse.json(
            { error: 'Failed to update wallet' },
            { status: 500 }
        );
    }
}

// DELETE /api/wallets/[id] - Supprimer un portefeuille
export async function DELETE(
    request: NextRequest,
    { params }: RouteParams
) {
    const client = await pool.connect();

    try {
        // Vérifier l'authentification
        let userId: number;
        try {
            userId = await requireUserId();
        } catch (error) {
            return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
        }

        const { id } = await params;
        const walletId = parseInt(id);

        if (isNaN(walletId)) {
            return NextResponse.json(
                { error: 'Invalid wallet ID' },
                { status: 400 }
            );
        }

        // Seul le propriétaire peut supprimer un wallet
        const isOwner = await isWalletOwner(walletId, userId);
        if (!isOwner) {
            return NextResponse.json(
                { error: 'Seul le propriétaire peut supprimer ce portefeuille' },
                { status: 403 }
            );
        }

        const url = new URL(request.url);
        const force = url.searchParams.get('force') === 'true';

        // Vérifier si c'est le portefeuille par défaut
        const checkDefault = await client.query(
            'SELECT is_default, name FROM wallets WHERE id = $1 AND user_id = $2',
            [walletId, userId]
        );

        if (checkDefault.rows.length === 0) {
            return NextResponse.json(
                { error: 'Wallet not found' },
                { status: 404 }
            );
        }

        const wallet = checkDefault.rows[0];

        if (wallet.is_default) {
            return NextResponse.json(
                { error: "Impossible de supprimer le portefeuille par défaut. Définissez d'abord un autre portefeuille par défaut." },
                { status: 400 }
            );
        }

        // Vérifier le nombre de transactions
        const transactionCheck = await client.query(
            'SELECT COUNT(*) as count FROM transactions WHERE wallet_id = $1',
            [walletId]
        );

        const transactionCount = parseInt(transactionCheck.rows[0].count);

        if (transactionCount > 0 && !force) {
            return NextResponse.json(
                {
                    error: `Ce portefeuille contient ${transactionCount} transaction(s).`,
                    transaction_count: transactionCount,
                    can_force: true,
                },
                { status: 400 }
            );
        }

        await client.query('BEGIN');

        // Supprimer les partages associés
        await client.query(
            'DELETE FROM wallet_shares WHERE wallet_id = $1',
            [walletId]
        );

        // Si force=true, supprimer les transactions
        if (transactionCount > 0) {
            await client.query(
                'DELETE FROM transactions WHERE wallet_id = $1',
                [walletId]
            );
        }

        // Supprimer le portefeuille
        await client.query('DELETE FROM wallets WHERE id = $1', [walletId]);

        await client.query('COMMIT');

        return NextResponse.json({
            message: 'Wallet deleted successfully',
            deleted: true,
            transactions_deleted: transactionCount,
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error deleting wallet:', error);
        return NextResponse.json(
            { error: 'Impossible de supprimer le portefeuille' },
            { status: 500 }
        );
    } finally {
        client.release();
    }
}
