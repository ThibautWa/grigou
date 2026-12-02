// app/api/analytics/route.ts
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { requireUserId } from '@/lib/auth';
import { canReadWallet } from '@/lib/auth/wallet-permissions';
import {
    addDays, addWeeks, addMonths, addYears,
    isBefore, isAfter, format,
    startOfMonth, endOfMonth,
    subMonths, startOfDay, differenceInCalendarMonths,
} from 'date-fns';

/** Longest period served at once (10 years, ~3 650 daily points). */
const MAX_MONTHS = 120;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function parseMonth(ym: string): Date {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m - 1, 1);
}
/** 'yyyy-MM-dd' (local midnight) or null when the day does not exist (e.g. 2026-02-30). */
function parseDay(s: string): Date | null {
    if (!DAY_RE.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getMonth() === m - 1 ? date : null;
}

// ─── Prediction helpers ───────────────────────────────────────────────────────

type RecurrenceType = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'yearly';

function getNextOccurrence(date: Date, type: RecurrenceType): Date {
    switch (type) {
        case 'daily': return addDays(date, 1);
        case 'weekly': return addWeeks(date, 1);
        case 'biweekly': return addWeeks(date, 2);
        case 'monthly': return addMonths(date, 1);
        case 'bimonthly': return addMonths(date, 2);
        case 'quarterly': return addMonths(date, 3);
        case 'yearly': return addYears(date, 1);
        default: return addMonths(date, 1);
    }
}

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

type TxEntry = { date: string; type: 'income' | 'outcome'; amount: number; category: string | null };

function generatePredictionsForRange(
    tx: RecurringTx,
    rangeStart: Date,
    rangeEnd: Date,
): TxEntry[] {
    const results: TxEntry[] = [];
    let cur = new Date(tx.date);
    const limit = tx.recurrence_end_date
        ? (isBefore(new Date(tx.recurrence_end_date), rangeEnd)
            ? new Date(tx.recurrence_end_date)
            : rangeEnd)
        : rangeEnd;

    while (true) {
        cur = getNextOccurrence(cur, tx.recurrence_type);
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

function buildMonthlyBuckets(historyStart: Date, totalMonths: number, now: Date): Bucket[] {
    const buckets: Bucket[] = [];
    for (let i = 0; i < totalMonths; i++) {
        const d = addMonths(historyStart, i);
        const start = startOfMonth(d);
        const end = endOfMonth(d);
        buckets.push({
            label: format(d, 'MMM yy'),
            key: format(d, 'yyyy-MM'),
            start, end,
            income: 0, outcome: 0, balance: 0, cumulative: 0,
            predicted_income: 0, predicted_outcome: 0,
            is_future: startOfMonth(d) > startOfMonth(now),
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
) {
    // Buckets are keyed 'yyyy-MM' or 'yyyy-MM-dd': look them up by date prefix
    const keyLen = buckets[0]?.key.length ?? 7;
    const byKey = new Map(buckets.map(b => [b.key, b]));

    // Assign real transactions
    for (const tx of realTxs) {
        const bucket = byKey.get(tx.date.slice(0, keyLen));
        if (!bucket) continue;
        if (tx.type === 'income') bucket.income += tx.amount;
        else bucket.outcome += tx.amount;
    }

    // Assign predictions
    for (const pred of predictions) {
        const bucket = byKey.get(pred.date.slice(0, keyLen));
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

        // ── 0. Period: [from, to], in whole months ('yyyy-MM') or exact days
        // ('yyyy-MM-dd'). Defaults to the last `months` months + 3 months of
        // forecast. `from=all` starts at the first transaction.
        // `periodStart` is the first day counted; `historyStart` is the start of its
        // month (monthly buckets are whole calendar months, the first and last ones
        // only count the days inside the period).
        let periodStart = startOfMonth(subMonths(now, monthsBack - 1));
        if (fromParam === 'all') {
            const first = await pool.query(
                `SELECT MIN(date)::text AS d FROM transactions WHERE wallet_id = $1`,
                [parseInt(walletId)],
            );
            if (first.rows[0]?.d) periodStart = startOfMonth(parseLocalDate(first.rows[0].d));
        } else if (fromParam && MONTH_RE.test(fromParam)) {
            periodStart = parseMonth(fromParam);
        } else if (fromParam && parseDay(fromParam)) {
            periodStart = parseDay(fromParam)!;
        }
        let rangeEnd = toParam && MONTH_RE.test(toParam)
            ? endOfMonth(parseMonth(toParam))
            : toParam && parseDay(toParam)
                ? parseDay(toParam)!
                : endOfMonth(addMonths(now, 3));
        if (rangeEnd < periodStart) rangeEnd = endOfMonth(periodStart);
        let historyStart = startOfMonth(periodStart);
        let totalMonths = differenceInCalendarMonths(rangeEnd, historyStart) + 1;
        if (totalMonths > MAX_MONTHS) {
            // Keep the end, drop the oldest months
            historyStart = startOfMonth(subMonths(rangeEnd, MAX_MONTHS - 1));
            periodStart = historyStart;
            totalMonths = MAX_MONTHS;
        }
        const periodStartStr = format(periodStart, 'yyyy-MM-dd');
        // Recurrences are projected up to the end of the period (nothing if it is in the past)
        const forecastEnd = rangeEnd;

        // ── 1. Real transactions ──────────────────────────────────────────────────
        const txResult = await pool.query(
            `SELECT date::text, type, amount::float, category, description, is_recurring
       FROM transactions
       WHERE wallet_id = $1
         AND date >= $2
         AND date <= $3
       ORDER BY date ASC`,
            // On charge jusqu'à la fin du mois courant pour inclure les transactions
            // saisies manuellement avec une date dans le futur proche (même mois)
            [parseInt(walletId), periodStartStr, format(rangeEnd, 'yyyy-MM-dd')],
        );
        const realTxs = txResult.rows as TxEntry[];

        // ── 2. Anchor balance (everything before periodStart) ─────────────────────
        // Inclut initial_balance du wallet + toutes les transactions avant periodStart
        const anchorResult = await pool.query(
            `SELECT (
         (SELECT COALESCE(initial_balance, 0) FROM wallets WHERE id = $1)
         + COALESCE((
             SELECT SUM(CASE WHEN type='income' THEN amount ELSE -amount END)
             FROM transactions WHERE wallet_id = $1 AND date < $2
           ), 0)
       )::float AS balance`,
            [parseInt(walletId), periodStartStr],
        );
        const anchorBalance: number = parseFloat(anchorResult.rows[0]?.balance ?? '0');

        // ── 3. Current balance (for KPI) ─────────────────────────────────────────
        const balResult = await pool.query(
            `SELECT (
         (SELECT COALESCE(initial_balance, 0) FROM wallets WHERE id = $1)
         + COALESCE((
             SELECT SUM(CASE WHEN type='income' THEN amount ELSE -amount END)
             FROM transactions WHERE wallet_id = $1
           ), 0)
       )::float AS balance`,
            [parseInt(walletId)],
        );
        const currentBalance: number = parseFloat(balResult.rows[0]?.balance ?? '0');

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
            [parseInt(walletId), format(forecastEnd, 'yyyy-MM-dd'), periodStartStr],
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
        const monthlyBuckets = buildMonthlyBuckets(historyStart, totalMonths, now);
        fillBuckets(monthlyBuckets, realTxs, allPredictions, anchorBalance);

        const monthly = monthlyBuckets.map(b => ({
            month: b.label,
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
        fillBuckets(weeklyBuckets, realTxs, allPredictions, anchorBalance);

        const weekly = weeklyBuckets.map(b => ({
            month: b.label,   // reuse field name so frontend is identical
            monthKey: b.key,
            cumulative: b.cumulative,
            balance: b.balance,
            is_future: b.is_future,
        }));

        // ── 7. Category breakdown ─────────────────────────────────────────────────
        const catResult = await pool.query(
            `SELECT
         COALESCE(c.name, t.category, 'Sans catégorie') AS category,
         COALESCE(c.icon, '')                            AS icon,
         COALESCE(c.color, '#94a3b8')                   AS color,
         t.type,
         SUM(t.amount)::float                           AS total,
         COALESCE(SUM(t.amount) FILTER (WHERE t.is_recurring), 0)::float AS recurring
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.wallet_id = $1
         AND t.date >= $2
         AND t.date <= $3
       GROUP BY COALESCE(c.name, t.category, 'Sans catégorie'), c.icon, c.color, t.type
       ORDER BY total DESC`,
            [parseInt(walletId), periodStartStr, format(rangeEnd < now ? rangeEnd : now, 'yyyy-MM-dd')],
        );

        const categoryBreakdown: {
            outcome: { category: string; icon: string; color: string; total: number; recurring: number; percentage: number }[];
            income: { category: string; icon: string; color: string; total: number; recurring: number; percentage: number }[];
        } = { outcome: [], income: [] };

        const totals = { income: 0, outcome: 0 };
        for (const row of catResult.rows) totals[row.type as 'income' | 'outcome'] += row.total;
        for (const row of catResult.rows) {
            const t = totals[row.type as 'income' | 'outcome'] || 1;
            categoryBreakdown[row.type as 'income' | 'outcome'].push({
                category: row.category,
                icon: row.icon,
                color: row.color,
                total: row.total,
                recurring: row.recurring,   // part coming from recurring transactions
                percentage: Math.round((row.total / t) * 100),
            });
        }

        // ── 7b. This month vs monthly average, per expense category ─────────────
        // Average over the previous months of the period that have any spending
        // (a wallet younger than the period is not diluted by empty months).
        const currentMonthStart = format(startOfMonth(now), 'yyyy-MM-dd');
        const catMonthResult = await pool.query(
            `SELECT
         COALESCE(c.name, t.category, 'Sans catégorie') AS category,
         COALESCE(c.color, '#94a3b8')                   AS color,
         to_char(t.date, 'YYYY-MM')                      AS month,
         SUM(t.amount)::float                           AS total
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.wallet_id = $1
         AND t.type = 'outcome'
         AND t.date >= $2
         AND t.date <= $3
       GROUP BY 1, 2, 3`,
            [parseInt(walletId), format(historyStart < startOfMonth(now) ? historyStart : startOfMonth(now), 'yyyy-MM-dd'), format(now, 'yyyy-MM-dd')],
        );
        const curKey = format(now, 'yyyy-MM');
        const periodFirstKey = format(historyStart, 'yyyy-MM');
        const periodLastKey = format(rangeEnd, 'yyyy-MM');
        const pastMonths = new Set<string>();
        const byCat = new Map<string, { category: string; color: string; current: number; pastTotal: number; planned: number }>();
        const catEntry = (category: string, color = '#94a3b8') => {
            let e = byCat.get(category);
            if (!e) { e = { category, color, current: 0, pastTotal: 0, planned: 0 }; byCat.set(category, e); }
            return e;
        };
        for (const row of catMonthResult.rows) {
            if (row.category === 'Ajustement') continue; // balance corrections, not spending
            const e = catEntry(row.category, row.color);
            if (row.month === curKey) e.current += row.total;
            else if (row.month >= periodFirstKey && row.month <= periodLastKey) { e.pastTotal += row.total; pastMonths.add(row.month); }
        }
        // Recurring expenses still to come this month (predictions start tomorrow)
        const currentMonthEnd = format(endOfMonth(now), 'yyyy-MM-dd');
        const curMonthPredictions: TxEntry[] = [];
        for (const tx of recurResult.rows) {
            curMonthPredictions.push(...generatePredictionsForRange(tx, predictionStart, endOfMonth(now)));
        }
        for (const pred of curMonthPredictions) {
            if (pred.type !== 'outcome' || pred.date > currentMonthEnd || pred.date < currentMonthStart) continue;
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
        const currentMonthKey = format(now, 'yyyy-MM');
        const prevMonthKey = format(subMonths(now, 1), 'yyyy-MM');
        const kpiResult = await pool.query(
            `SELECT to_char(date, 'YYYY-MM') AS month,
              COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0)::float AS income,
              COALESCE(SUM(CASE WHEN type = 'outcome' THEN amount END), 0)::float AS outcome
       FROM transactions
       WHERE wallet_id = $1 AND date >= $2 AND date <= $3
       GROUP BY 1`,
            [parseInt(walletId), format(startOfMonth(subMonths(now, 1)), 'yyyy-MM-dd'), format(endOfMonth(now), 'yyyy-MM-dd')],
        );
        const curMonth = kpiResult.rows.find(r => r.month === currentMonthKey);
        const prevMonth = kpiResult.rows.find(r => r.month === prevMonthKey);

        const totalIncome = realTxs.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
        const totalOutcome = realTxs.filter(t => t.type === 'outcome').reduce((s, t) => s + t.amount, 0);
        const savingsRate = totalIncome > 0 ? Math.round(((totalIncome - totalOutcome) / totalIncome) * 100) : 0;

        return NextResponse.json({
            monthly,
            weekly,
            categoryBreakdown,
            monthVsAverage,
            period: {
                from: format(historyStart, 'yyyy-MM'),
                to: format(rangeEnd, 'yyyy-MM'),
                fromDate: periodStartStr,
                toDate: format(rangeEnd, 'yyyy-MM-dd'),
                months: totalMonths,
                historyMonths: Math.max(0, Math.min(totalMonths, differenceInCalendarMonths(now, historyStart) + 1)),
            },
            summary: {
                currentBalance,
                currentMonth: {
                    income: curMonth?.income ?? 0,
                    outcome: curMonth?.outcome ?? 0,
                    balance: (curMonth?.income ?? 0) - (curMonth?.outcome ?? 0),
                },
                prevMonth: {
                    income: prevMonth?.income ?? 0,
                    outcome: prevMonth?.outcome ?? 0,
                    balance: (prevMonth?.income ?? 0) - (prevMonth?.outcome ?? 0),
                },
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