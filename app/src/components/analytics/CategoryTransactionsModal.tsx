'use client';

import { useEffect, useMemo } from 'react';
import { X, Repeat } from 'lucide-react';
import { formatEUR } from '@/lib/format';
import { dayTitle, groupByDay } from '@/lib/days';
import { RECURRENCE_LABELS, type RecurrenceType } from '@/lib/recurrence';

export interface CategoryTransaction {
    id: number;
    type: 'income' | 'outcome';
    amount: number;
    description: string | null;
    date: string;
    category: string | null;
    category_name?: string | null;
    category_icon?: string | null;
    category_color?: string | null;
    is_recurring?: boolean;
    recurrence_type?: string | null;
    recurrence_end_date?: string | null;
    created_at?: string | null;
}

/** Category label exactly as /api/analytics groups it. */
export const txCategory = (t: CategoryTransaction) => t.category_name ?? t.category ?? 'Sans catégorie';

/** Local 'yyyy-MM-dd' of a transaction date (the API sends ISO timestamps). */
export function txDay(date: string): string {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const frDay = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};

interface Props {
    /** Title: the category, or "Autres". */
    title: string;
    color: string;
    type: 'income' | 'outcome';
    /** Categories shown (several for "Autres"); null = every category but balance adjustments. */
    categories: string[] | null;
    /** Only recurring (true) or one-off (false) transactions; all when left out. */
    recurring?: boolean;
    /** Period, inclusive, as 'yyyy-MM-dd'. */
    from: string;
    to: string;
    periodText: string;
    transactions: CategoryTransaction[];
    onClose: () => void;
}

export default function CategoryTransactionsModal({ title, color, type, categories, recurring, from, to, periodText, transactions, onClose }: Props) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = overflow;
        };
    }, [onClose]);

    const rows = useMemo(() => {
        const wanted = categories ? new Set(categories) : null;
        return transactions
            .filter((t) => t.type === type && (wanted ? wanted.has(txCategory(t)) : txCategory(t) !== 'Ajustement'))
            .filter((t) => recurring === undefined || !!t.is_recurring === recurring)
            .map((t) => ({ ...t, day: txDay(t.date) }))
            .filter((t) => t.day >= from && t.day <= to)
            .sort((a, b) => (a.day === b.day ? Number(b.amount) - Number(a.amount) : a.day < b.day ? 1 : -1));
    }, [transactions, categories, recurring, type, from, to]);

    const total = rows.reduce((s, t) => s + Number(t.amount), 0);
    const showCategory = !categories || categories.length > 1;

    return (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div
                className="modal-panel flex max-h-[85vh] max-w-2xl flex-col"
                role="dialog"
                aria-modal="true"
                aria-labelledby="cat-tx-title"
            >
                <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
                    <div className="min-w-0">
                        <h2 id="cat-tx-title" className="flex items-center gap-2 text-base font-semibold text-fg">
                            <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: color }} />
                            <span className="truncate">{title}</span>
                        </h2>
                        <p className="mt-1 text-xs text-fg-muted">
                            {rows.length} {type === 'outcome' ? 'dépense' : 'revenu'}{rows.length > 1 ? 's' : ''} {periodText}
                            {' · '}
                            <span className="font-semibold text-fg">{formatEUR(total)}</span>
                        </p>
                    </div>
                    <button onClick={onClose} className="text-fg-subtle transition-colors hover:text-fg" aria-label="Fermer">
                        <X className="h-5 w-5" aria-hidden />
                    </button>
                </div>

                <div className="overflow-y-auto">
                    {rows.length === 0 ? (
                        <p className="px-5 py-10 text-center text-sm text-fg-muted">Aucune transaction sur cette période.</p>
                    ) : (
                        groupByDay(rows).map(({ key, day, items }, i) => (
                            <section key={key} aria-label={dayTitle(day)}>
                                <div className={`sticky top-0 z-10 flex items-baseline justify-between gap-3 border-b border-line bg-surface-2 px-5 py-2 text-xs font-semibold ${i > 0 ? 'border-t' : ''}`}>
                                    <h3 className="text-fg">{dayTitle(day)}</h3>
                                    {items.length > 1 && (
                                        <span className="tabular-nums text-fg-muted">
                                            <span className="sr-only">Total du jour : </span>
                                            {formatEUR(items.reduce((sum, t) => sum + Number(t.amount), 0))}
                                        </span>
                                    )}
                                </div>
                                <ul className="divide-y divide-line">
                                    {items.map((t) => {
                                        const rec = t.is_recurring && t.recurrence_type
                                            ? RECURRENCE_LABELS[t.recurrence_type as RecurrenceType] ?? t.recurrence_type
                                            : null;
                                        return (
                                            <li key={t.id} className="flex items-start gap-3 px-5 py-3">
                                                <div className="min-w-0 flex-1">
                                                    <p className="break-words text-sm text-fg">
                                                        {t.description?.trim() || <span className="italic text-fg-muted">Sans description</span>}
                                                    </p>
                                                    {(showCategory || rec) && (
                                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fg-muted">
                                                            {showCategory && (
                                                                <span className="inline-flex items-center gap-1">
                                                                    {t.category_icon && <span aria-hidden>{t.category_icon}</span>}
                                                                    {txCategory(t)}
                                                                </span>
                                                            )}
                                                            {rec && (
                                                                <span className="inline-flex items-center gap-1">
                                                                    <Repeat className="h-3 w-3" aria-hidden />
                                                                    {rec}
                                                                    {t.recurrence_end_date && ` jusqu'au ${frDay(txDay(t.recurrence_end_date))}`}
                                                                </span>
                                                            )}
                                                        </p>
                                                    )}
                                                </div>
                                                <div className={`flex-shrink-0 text-sm font-semibold tabular-nums ${type === 'outcome' ? 'text-negative' : 'text-positive'}`}>
                                                    {formatEUR(t.amount)}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}
