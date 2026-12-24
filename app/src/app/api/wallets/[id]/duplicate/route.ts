import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { encrypt } from '@/lib/crypto';
import { encryptAmount, encryptBalance } from '@/lib/money';
import { requireUserId } from '@/lib/auth';
import { requireWalletAccess } from '@/lib/auth/wallet-permissions';
import { canCreateWallet } from '@/lib/auth/user-role';

interface RouteParams {
    params: Promise<{ id: string }>;
}

interface DuplicateOptions {
    newName: string;
    copyRecurringTransactions?: boolean;
    copyInitialBalance?: boolean;
    copyDescription?: boolean;
    setAsDefault?: boolean;
}

export async function POST(
    request: NextRequest,
    { params }: RouteParams
) {
    let userId: number;
    try {
        userId = await requireUserId();
    } catch {
        return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const client = await pool.connect();

    try {
        const { id } = await params;
        const walletId = parseInt(id);

        if (isNaN(walletId)) {
            return NextResponse.json(
                { error: 'Invalid wallet ID' },
                { status: 400 }
            );
        }

        const body: DuplicateOptions = await request.json();

        if (!body.newName || body.newName.trim() === '') {
            return NextResponse.json(
                { error: 'Le nom du nouveau portefeuille est obligatoire' },
                { status: 400 }
            );
        }

        const access = await requireWalletAccess(walletId, userId, 'read');
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: 403 });
        }

        // La copie compte dans la limite de portefeuilles, comme une création
        const walletCheck = await canCreateWallet(userId);
        if (!walletCheck.allowed) {
            return NextResponse.json(
                { error: walletCheck.reason, code: 'WALLET_LIMIT_REACHED', limit: walletCheck.limit },
                { status: 403 }
            );
        }

        // Démarrer une transaction
        await client.query('BEGIN');

        // Récupérer le portefeuille source
        const sourceWalletResult = await client.query(
            'SELECT * FROM wallets WHERE id = $1',
            [walletId]
        );

        if (sourceWalletResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return NextResponse.json(
                { error: 'Source wallet not found' },
                { status: 404 }
            );
        }

        const sourceWallet = sourceWalletResult.rows[0];

        // Si on veut définir comme défaut, retirer le statut des autres
        if (body.setAsDefault) {
            await client.query('UPDATE wallets SET is_default = FALSE WHERE user_id = $1', [userId]);
        }

        // Créer le nouveau portefeuille
        const newWalletResult = await client.query(
            `INSERT INTO wallets (user_id, name, description, initial_balance, is_default) 
       VALUES ($1, $2, $3, $4, $5) 
       RETURNING *`,
            [
                userId,
                encrypt(body.newName.trim()),
                body.copyDescription ? encrypt(sourceWallet.description) : null,
                encryptBalance(body.copyInitialBalance ? sourceWallet.initial_balance : 0),
                body.setAsDefault || false,
            ]
        );

        const newWallet = newWalletResult.rows[0];

        // Variable pour stocker le nombre de transactions récurrentes copiées
        let recurringTransactionsCopied = 0;

        // Copier les transactions récurrentes si demandé
        if (body.copyRecurringTransactions) {
            const recurringTransactions = await client.query(
                `SELECT type, amount, description, category, category_id, date, 
                recurrence_type, recurrence_end_date
         FROM transactions 
         WHERE wallet_id = $1 AND is_recurring = TRUE`,
                [walletId]
            );

            recurringTransactionsCopied = recurringTransactions.rows.length;

            for (const transaction of recurringTransactions.rows) {
                await client.query(
                    `INSERT INTO transactions 
           (wallet_id, type, amount, description, category, category_id, date, 
            is_recurring, recurrence_type, recurrence_end_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [
                        newWallet.id,
                        transaction.type,
                        encryptAmount(transaction.amount),
                        encrypt(transaction.description),
                        encrypt(transaction.category),
                        transaction.category_id,
                        transaction.date,
                        true,
                        transaction.recurrence_type,
                        transaction.recurrence_end_date,
                    ]
                );
            }
        }

        // Valider la transaction
        await client.query('COMMIT');

        // Retourner le nouveau portefeuille avec les infos de duplication
        const result = {
            ...newWallet,
            initial_balance: parseFloat(newWallet.initial_balance),
            duplicated_from: sourceWallet.name,
            recurring_transactions_copied: recurringTransactionsCopied,
        };

        return NextResponse.json(result, { status: 201 });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error duplicating wallet:', error);
        return NextResponse.json(
            { error: 'Impossible de dupliquer le portefeuille' },
            { status: 500 }
        );
    } finally {
        client.release();
    }
}