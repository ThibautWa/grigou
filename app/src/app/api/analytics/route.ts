// app/api/analytics/route.ts
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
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
        const txResult = await pool.query(
            `SELECT date::text, type, amount::float, category, description, is_recurring
       FROM transactions
       WHERE wallet_id = $1
         AND date >= $2
         AND date <= $3
       ORDER BY date ASC`,
            // On charge jusqu'à la fin du mois courant pour inclure les transactions
            // saisies manuellement avec une date dans le futur proche (même mois)
            [parseInt(walletId), periodStartStr, rangeEndStr],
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
        const categoryTotals = async (from: string, to: string) => {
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
                [parseInt(walletId), from, to],
            );

            const categoryBreakdown: {
                outcome: { category: string; icon: string; color: string; total: number; recurring: number; percentage: number }[];
                income: { category: string; icon: string; color: string; total: number; recurring: number; percentage: number }[];
            } = { outcome: [], income: [] };

            // The same name encrypted twice gives two different values: the database cannot group them all
            const byName = new Map<string, any>();
            for (const row of catResult.rows) {
                const key = JSON.stringify([row.category, row.icon, row.color, row.type]);
                const same = byName.get(key);
                if (!same) byName.set(key, row);
                else { same.total += row.total; same.recurring += row.recurring; }
            }
            const rows = Array.from(byName.values()).sort((a, b) => b.total - a.total);

            const totals = { income: 0, outcome: 0 };
            for (const row of rows) totals[row.type as 'income' | 'outcome'] += row.total;
            for (const row of rows) {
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

            return categoryBreakdown;
        };
        // Nothing after today: the breakdown shows what was really spent or received
        const currentMonth = monthRange(months, currentKey);
        const [categoryBreakdown, categoryBreakdownMonth] = await Promise.all([
            categoryTotals(periodStartStr, rangeEndStr < today ? rangeEndStr : today),
            categoryTotals(currentMonth.start, today),
        ]);

        // ── 7b. This month vs monthly average, per expense category ─────────────
        // Average over the previous months of the period that have any spending
        // (a wallet younger than the period is not diluted by empty months).
        const catMonthResult = await pool.query(
            `SELECT
         COALESCE(c.name, t.category, 'Sans catégorie') AS category,
         COALESCE(c.color, '#94a3b8')                   AS color,
         t.date::text                                   AS day,
         SUM(t.amount)::float                           AS total
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.wallet_id = $1
         AND t.type = 'outcome'
         AND t.date >= $2
         AND t.date <= $3
       GROUP BY 1, 2, 3`,
            [parseInt(walletId), monthRange(months, firstKey < currentKey ? firstKey : currentKey).start, today],
        );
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
            const month = monthKeyOf(months, row.day);
            if (month === currentKey) e.current += row.total;
            else if (month >= firstKey && month <= lastKey) { e.pastTotal += row.total; pastMonths.add(month); }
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
        const monthTotals = async ({ start, end }: { start: string; end: string }) => {
            const { rows } = await pool.query(
                `SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0)::float AS income,
              COALESCE(SUM(CASE WHEN type = 'outcome' THEN amount END), 0)::float AS outcome
       FROM transactions
       WHERE wallet_id = $1 AND date >= $2 AND date <= $3`,
                [parseInt(walletId), start, end],
            );
            const { income, outcome } = rows[0] as { income: number; outcome: number };
            return { income, outcome, balance: income - outcome };
        };
        const [curMonth, prevMonth] = await Promise.all([
            monthTotals(currentMonth),
            monthTotals(monthRange(months, shiftKey(currentKey, -1))),
        ]);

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