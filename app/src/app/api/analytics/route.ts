// app/api/analytics/route.ts
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { addMoney, toCents, totals } from '@/lib/money';
import { requireUserId } from '@/lib/auth';
import { canReadWallet } from '@/lib/auth/wallet-permissions';
import { addDays, isBefore, isAfter, format, startOfDay } from 'date-fns';
import { getMonthSettings } from '@/lib/month-start';
import { MonthConfig, keyDiff, monthKeyOf, monthLabel, monthRange, monthTick, shiftKey } from '@/lib/period';
import { nthOccurrence } from '@/lib/recurrence';

/** Longest period served at once (10 years, ~3 650 daily points). */
const MAX_MONTHS = 120;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** 'yyyy-MM-dd' (local midnight) or null when the day does not exist (e.g. 2026-02-30). */
function parseDay(s: string): Date | null {
    if (!DAY_RE.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getMonth() === m - 1 ? date : null;
}

// ─── Prediction helpers ───────────────────────────────────────────────────────

type RecurrenceType = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'yearly';

interface RecurringTx {
    id: number;
    type: 'income' | 'outcome';
    amount: string;
    description: string;
    category: string | null;
    date: string;
    recurrence_type: RecurrenceType;
    recurrence_end_date: string | null;
}

/** A transaction as read from the wallet, with the name shown for its category. */
interface WalletTx {
    date: string;
    type: 'income' | 'outcome';
    amount: string;
    category: string | null;
    is_recurring: boolean;
    category_name: string;
    icon: string;
    color: string;
}

type TxEntry = { date: string; type: 'income' | 'outcome'; amount: number; category: string | null };

function generatePredictionsForRange(
    tx: RecurringTx,
    rangeStart: Date,
    rangeEnd: Date,
): TxEntry[] {
    const results: TxEntry[] = [];
    const first = parseLocalDate(tx.date);
    const limit = tx.recurrence_end_date
        ? (isBefore(parseLocalDate(tx.recurrence_end_date), rangeEnd)
            ? parseLocalDate(tx.recurrence_end_date)
            : rangeEnd)
        : rangeEnd;

    for (let n = 1; ; n++) {
        const cur = nthOccurrence(first, tx.recurrence_type, n);
        if (isAfter(cur, limit)) break;
        if (cur >= rangeStart && cur <= rangeEnd) {
            results.push({
                date: format(cur, 'yyyy-MM-dd'),
                type: tx.type,
                amount: parseFloat(tx.amount),
                category: tx.category,
            });
        }
    }
    return results;
}

// ─── Bucket builders ─────────────────────────────────────────────────────────

interface Bucket {
    label: string;       // display label
    range?: string;      // full label of a month (tooltips)
    key: string;         // sort key
    start: Date;
    end: Date;
    income: number;
    outcome: number;
    balance: number;
    cumulative: number;
    predicted_income: number;
    predicted_outcome: number;
    is_future: boolean;
}

function buildMonthlyBuckets(cfg: MonthConfig, firstKey: string, totalMonths: number, currentKey: string): Bucket[] {
    const buckets: Bucket[] = [];
    for (let i = 0; i < totalMonths; i++) {
        const key = shiftKey(firstKey, i);
        const { start, end } = monthRange(cfg, key);
        buckets.push({
            label: monthTick(cfg, key),
            range: monthLabel(cfg, key),
            key,
            start: parseLocalDate(start),
            end: parseLocalDate(end),
            income: 0, outcome: 0, balance: 0, cumulative: 0,
            predicted_income: 0, predicted_outcome: 0,
            is_future: key > currentKey,
        });
    }
    return buckets;
}

function buildDailyBuckets(periodStart: Date, rangeEnd: Date, now: Date): Bucket[] {
    const buckets: Bucket[] = [];
    let day = startOfDay(periodStart);
    const futureThreshold = startOfDay(now);

    while (day <= rangeEnd) {
        const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999);
        buckets.push({
            label: format(day, 'dd MMM'),
            key: format(day, 'yyyy-MM-dd'),
            start: new Date(day),
            end: dayEnd,
            income: 0, outcome: 0, balance: 0, cumulative: 0,
            predicted_income: 0, predicted_outcome: 0,
            is_future: day > futureThreshold,
        });
        day = addDays(day, 1);
    }
    return buckets;
}

// Parse "yyyy-MM-dd" sans décalage UTC (minuit heure locale)
function parseLocalDate(dateStr: string): Date {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function fillBuckets(
    buckets: Bucket[],
    realTxs: TxEntry[],
    predictions: TxEntry[],
    anchorBalance: number,
    keyOf: (day: string) => string,
) {
    const byKey = new Map(buckets.map(b => [b.key, b]));

    // Assign real transactions
    for (const tx of realTxs) {
        const bucket = byKey.get(keyOf(tx.date));
        if (!bucket) continue;
        if (tx.type === 'income') bucket.income += tx.amount;
        else bucket.outcome += tx.amount;
    }

    // Assign predictions
    for (const pred of predictions) {
        const bucket = byKey.get(keyOf(pred.date));
        if (!bucket) continue;
        if (pred.type === 'income') bucket.predicted_income += pred.amount;
        else bucket.predicted_outcome += pred.amount;
    }

    // Compute net balance and running cumulative.
    // On somme toujours réel + prévisions récurrentes. Les prédictions ne sont
    // générées que pour des dates strictement postérieures à aujourd'hui et les
    // occurrences futures ne sont jamais stockées en base : aucun double comptage.
    let cumulative = anchorBalance;
    for (const b of buckets) {
        b.balance = (b.income - b.outcome) + (b.predicted_income - b.predicted_outcome);
        cumulative += b.balance;
        b.cumulative = cumulative;
    }
}

// ─── Main handler ─────────────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
    try {
        let userId: number;
        try {
            userId = await requireUserId();
        } catch {
            return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
        }

        const { searchParams } = request.nextUrl;
        const walletId = searchParams.get('walletId');
        const fromParam = searchParams.get('from');   // 'yyyy-MM', 'yyyy-MM-dd' or 'all'
        const toParam = searchParams.get('to');       // 'yyyy-MM' or 'yyyy-MM-dd'
        const monthsBack = Math.min(Math.max(parseInt(searchParams.get('months') || '12') || 12, 1), MAX_MONTHS);

        if (!walletId) {
            return NextResponse.json({ error: 'walletId requis' }, { status: 400 });
        }

        const hasAccess = await canReadWallet(parseInt(walletId), userId);
        if (!hasAccess) {
            return NextResponse.json({ error: 'Accès refusé' }, { status: 403 });
        }

        const now = new Date();
        const today = format(now, 'yyyy-MM-dd');
        // The user's months (they start on their pay day, see lib/period.ts)
        const months = await getMonthSettings(userId);
        const currentKey = monthKeyOf(months, today);

        // ── 0. Period: [from, to], in whole months ('yyyy-MM') or exact days
        // ('yyyy-MM-dd'). Defaults to the last `months` months + 3 months of
        // forecast. `from=all` starts at the first transaction.
        // `periodStartStr` is the first day counted; `firstKey` is its month
        // (monthly buckets are whole months, the first and last ones only count
        // the days inside the period).
        let periodStartStr = monthRange(months, shiftKey(currentKey, 1 - monthsBack)).start;
        if (fromParam === 'all') {
            const first = await pool.query(
                `SELECT MIN(date)::text AS d FROM transactions WHERE wallet_id = $1`,
                [parseInt(walletId)],
            );
            if (first.rows[0]?.d) periodStartStr = monthRange(months, monthKeyOf(months, first.rows[0].d)).start;
        } else if (fromParam && MONTH_RE.test(fromParam)) {
            periodStartStr = monthRange(months, fromParam).start;
        } else if (fromParam && parseDay(fromParam)) {
            periodStartStr = fromParam;
        }
        let rangeEndStr = toParam && MONTH_RE.test(toParam)
            ? monthRange(months, toParam).end
            : toParam && parseDay(toParam)
                ? toParam
                : monthRange(months, shiftKey(currentKey, 3)).end;
        if (rangeEndStr < periodStartStr) rangeEndStr = monthRange(months, monthKeyOf(months, periodStartStr)).end;
        const lastKey = monthKeyOf(months, rangeEndStr);
        let firstKey = monthKeyOf(months, periodStartStr);
        let totalMonths = keyDiff(firstKey, lastKey) + 1;
        if (totalMonths > MAX_MONTHS) {
            // Keep the end, drop the oldest months
            firstKey = shiftKey(lastKey, 1 - MAX_MONTHS);
            periodStartStr = monthRange(months, firstKey).start;
            totalMonths = MAX_MONTHS;
        }
        const periodStart = parseLocalDate(periodStartStr);
        const rangeEnd = parseLocalDate(rangeEndStr);
        // Recurrences are projected up to the end of the period (nothing if it is in the past)
        const forecastEnd = rangeEnd;

        // ── 1. Real transactions ──────────────────────────────────────────────────
        // The whole wallet at once: amounts are encrypted, so every sum below is made here
        const [txResult, walletResult] = await Promise.all([
            pool.query<WalletTx>(
                `SELECT t.date::text, t.type, t.amount, t.category, t.is_recurring,
                  COALESCE(c.name, t.category, 'Sans catégorie') AS category_name,
                  COALESCE(c.icon, '')                           AS icon,
                  COALESCE(c.color, '#94a3b8')                   AS color
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           WHERE t.wallet_id = $1
           ORDER BY t.date ASC, t.id ASC`,
                [parseInt(walletId)],
            ),
            pool.query(`SELECT initial_balance FROM wallets WHERE id = $1`, [parseInt(walletId)]),
        ]);
        const allTxs = txResult.rows;
        const between = (from: string, to: string) => allTxs.filter(t => t.date >= from && t.date <= to);
        const initialBalance = walletResult.rows[0]?.initial_balance ?? 0;

        // On va jusqu'à la fin de la période pour inclure les transactions
        // saisies manuellement avec une date dans le futur proche (même mois)
        const realTxs: TxEntry[] = between(periodStartStr, rangeEndStr).map(t => ({ ...t, amount: parseFloat(t.amount) }));

        // ── 2. Anchor balance (everything before periodStart) ─────────────────────
        // Inclut initial_balance du wallet + toutes les transactions avant periodStart
        const anchorBalance = addMoney(initialBalance, totals(allTxs.filter(t => t.date < periodStartStr)).net);

        // ── 3. Current balance (for KPI) ─────────────────────────────────────────
        const currentBalance = addMoney(initialBalance, totals(allTxs).net);

        // ── 4. Recurring transactions → future predictions ────────────────────────
        const recurResult = await pool.query<RecurringTx>(
            `SELECT t.id, t.type, t.amount, t.description,
              COALESCE(c.name, t.category, 'Sans catégorie') AS category,
              t.date::text, t.recurrence_type, t.recurrence_end_date::text
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.wallet_id = $1
         AND t.is_recurring = TRUE
         AND t.date <= $2
         AND (t.recurrence_end_date IS NULL OR t.recurrence_end_date >= $3)`,
            [parseInt(walletId), rangeEndStr, periodStartStr],
        );

        // Les prédictions couvrent toutes les occurrences récurrentes strictement
        // postérieures à aujourd'hui. Les occurrences passées/du jour sont déjà des
        // lignes réelles (ancrage) ; les occurrences futures ne sont jamais stockées.
        const predictionStart = startOfDay(addDays(now, 1));
        const periodPredictionStart = periodStart > predictionStart ? periodStart : predictionStart;
        const allPredictions: TxEntry[] = [];
        for (const tx of recurResult.rows) {
            allPredictions.push(...generatePredictionsForRange(tx, periodPredictionStart, forecastEnd));
        }

        // ── 5. Build monthly buckets ──────────────────────────────────────────────
        const monthlyBuckets = buildMonthlyBuckets(months, firstKey, totalMonths, currentKey);
        fillBuckets(monthlyBuckets, realTxs, allPredictions, anchorBalance, (day) => monthKeyOf(months, day));

        const monthly = monthlyBuckets.map(b => ({
            month: b.label,
            range: b.range,
            monthKey: b.key,
            income: b.income,
            outcome: b.outcome,
            balance: b.balance,
            cumulative: b.cumulative,
            predicted_income: b.predicted_income,
            predicted_outcome: b.predicted_outcome,
            is_future: b.is_future,
        }));

        // ── 6. Build daily buckets (same anchor: they start exactly at periodStart)
        const weeklyBuckets = buildDailyBuckets(periodStart, rangeEnd, now);
        fillBuckets(weeklyBuckets, realTxs, allPredictions, anchorBalance, (day) => day);

        const weekly = weeklyBuckets.map(b => ({
            month: b.label,   // reuse field name so frontend is identical
            monthKey: b.key,
            cumulative: b.cumulative,
            balance: b.balance,
            is_future: b.is_future,
        }));

        // ── 7. Category breakdown ─────────────────────────────────────────────────
        const categoryTotals = (from: string, to: string) => {
            const groups = new Map<string, { category: string; icon: string; color: string; type: 'income' | 'outcome'; total: number; recurring: number }>();
            for (const t of between(from, to)) {
                const key = JSON.stringify([t.category_name, t.icon, t.color, t.type]);
                let g = groups.get(key);
                if (!g) { g = { category: t.category_name, icon: t.icon, color: t.color, type: t.type, total: 0, recurring: 0 }; groups.set(key, g); }
                g.total += toCents(t.amount);
                if (t.is_recurring) g.recurring += toCents(t.amount);
            }
            const rows = Array.from(groups.values())
                .map(g => ({ ...g, total: g.total / 100, recurring: g.recurring / 100 }))
                .sort((a, b) => b.total - a.total);

            const categoryBreakdown: {
                outcome: { category: string; icon: string; color: string; total: number; recurring: number; percentage: number }[];
                income: { category: string; icon: string; color: string; total: number; recurring: number; percentage: number }[];
            } = { outcome: [], income: [] };

            const byType = totals(rows.map(r => ({ type: r.type, amount: r.total })));
            for (const row of rows) {
                const t = byType[row.type] || 1;
                categoryBreakdown[row.type].push({
                    category: row.category,
                    icon: row.icon,
                    color: row.color,
                    total: row.total,
                    recurring: row.recurring,   // part coming from recurring transactions
                    percentage: Math.round((row.total / t) * 100),
                });
            }

            return categoryBreakdown;
        };
        // Nothing after today: the breakdown shows what was really spent or received
        const currentMonth = monthRange(months, currentKey);
        const categoryBreakdown = categoryTotals(periodStartStr, rangeEndStr < today ? rangeEndStr : today);
        const categoryBreakdownMonth = categoryTotals(currentMonth.start, today);

        // ── 7b. This month vs monthly average, per expense category ─────────────
        // Average over the previous months of the period that have any spending
        // (a wallet younger than the period is not diluted by empty months).
        const pastMonths = new Set<string>();
        const byCat = new Map<string, { category: string; color: string; current: number; pastTotal: number; planned: number }>();
        const catEntry = (category: string, color = '#94a3b8') => {
            let e = byCat.get(category);
            if (!e) { e = { category, color, current: 0, pastTotal: 0, planned: 0 }; byCat.set(category, e); }
            return e;
        };
        for (const t of between(monthRange(months, firstKey < currentKey ? firstKey : currentKey).start, today)) {
            if (t.type !== 'outcome' || t.category_name === 'Ajustement') continue; // balance corrections, not spending
            const e = catEntry(t.category_name, t.color);
            const month = monthKeyOf(months, t.date);
            if (month === currentKey) e.current = addMoney(e.current, t.amount);
            else if (month >= firstKey && month <= lastKey) { e.pastTotal = addMoney(e.pastTotal, t.amount); pastMonths.add(month); }
        }
        // Recurring expenses still to come this month (predictions start tomorrow)
        const curMonthPredictions: TxEntry[] = [];
        for (const tx of recurResult.rows) {
            curMonthPredictions.push(...generatePredictionsForRange(tx, predictionStart, parseLocalDate(currentMonth.end)));
        }
        for (const pred of curMonthPredictions) {
            if (pred.type !== 'outcome') continue;
            catEntry(pred.category ?? 'Sans catégorie').planned += pred.amount;
        }
        const pastCount = pastMonths.size;
        const monthVsAverage = {
            pastMonths: pastCount,
            categories: Array.from(byCat.values()).map(e => ({
                category: e.category,
                color: e.color,
                current: e.current,
                planned: e.planned,
                average: pastCount > 0 ? e.pastTotal / pastCount : 0,
            })),
        };

        // ── 8. Summary KPIs ───────────────────────────────────────────────────────
        const monthTotals = ({ start, end }: { start: string; end: string }) => {
            const { income, outcome, net } = totals(between(start, end));
            return { income, outcome, balance: net };
        };
        const curMonth = monthTotals(currentMonth);
        const prevMonth = monthTotals(monthRange(months, shiftKey(currentKey, -1)));

        const totalIncome = realTxs.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
        const totalOutcome = realTxs.filter(t => t.type === 'outcome').reduce((s, t) => s + t.amount, 0);
        const savingsRate = totalIncome > 0 ? Math.round(((totalIncome - totalOutcome) / totalIncome) * 100) : 0;

        return NextResponse.json({
            monthly,
            weekly,
            categoryBreakdown,
            categoryBreakdownMonth,
            currentMonth: { key: currentKey, start: currentMonth.start, end: currentMonth.end, label: monthLabel(months, currentKey) },
            monthVsAverage,
            period: {
                from: firstKey,
                to: lastKey,
                fromDate: periodStartStr,
                toDate: rangeEndStr,
                months: totalMonths,
                historyMonths: Math.max(0, Math.min(totalMonths, keyDiff(firstKey, currentKey) + 1)),
            },
            summary: {
                currentBalance,
                currentMonth: curMonth,
                prevMonth,
                savingsRate,
                periodIncome: totalIncome,
                periodOutcome: totalOutcome,
            },
        });
    } catch (error) {
        console.error('Analytics error:', error);
        return NextResponse.json({ error: 'Erreur analytics' }, { status: 500 });
    }
}