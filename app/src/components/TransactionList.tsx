'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useState } from 'react';
import EditTransactionModal from './EditTransactionModal';
import { Inbox, Loader2, Pencil, Repeat, Trash2 } from 'lucide-react';
import { formatEUR } from '@/lib/format';
import { dayTitle, groupByDay } from '@/lib/days';
import { CategoryLabel, SortHeader, useTransactionSort } from './sortable';
import { MonthBadge, MonthStartModal } from './MonthStart';
import { toDay, ymd } from '@/lib/recurrence';
import { nearestMonth } from '@/lib/period';
import type { MonthSettings } from '@/lib/month-start';

export interface Transaction {
  id: number;
  type: 'income' | 'outcome';
  amount: number;
  description: string | null;
  category: string | null;
  category_id: number | null;
  category_name?: string | null;
  category_icon?: string | null;
  category_color?: string | null;
  date: string;
  is_recurring?: boolean;
  recurrence_type?: string;
  recurrence_end_date?: string | null;
}

interface TransactionListProps {
  transactions: Transaction[];
  onTransactionDeleted: () => void;
  onTransactionUpdated?: () => void;
  /** The user's months, to show the « Début de mois » label. */
  months?: MonthSettings | null;
}

export default function TransactionList({
  transactions,
  onTransactionDeleted,
  onTransactionUpdated,
  months,
}: TransactionListProps) {
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [movingMonth, setMovingMonth] = useState<string | null>(null);

  /** Month opened by this pay, if it carries the label. */
  const openedMonth = (t: Transaction): string | null => {
    if (!months || t.type !== 'income') return null;
    const own = Object.keys(months.labels).find((key) => months.labels[key] === t.id);
    if (own) return own;
    // Recurring pay (or one of its coming dates): the real pay of that month takes over once labelled
    const source = (t as any).original_transaction_id ?? t.id;
    if (months.recurring?.id !== source) return null;
    const key = nearestMonth(months.day, ymd(toDay(t.date)));
    return months.labels[key] ? null : key;
  };
  const { sorted, sort, toggle } = useTransactionSort(transactions);

  const handleDelete = async (id: number) => {
    if (!confirm('Êtes-vous sûr de vouloir supprimer cette transaction ?')) {
      return;
    }

    setDeletingId(id);

    try {
      const response = await fetch(`/api/transactions/${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Erreur lors de la suppression');
      }

      onTransactionDeleted();
    } catch (error) {
      console.error('Error deleting transaction:', error);
      alert('Erreur lors de la suppression de la transaction');
    } finally {
      setDeletingId(null);
    }
  };

  const handleEdit = (transaction: Transaction) => {
    setEditingTransaction(transaction);
  };

  const handleUpdated = () => {
    if (onTransactionUpdated) {
      onTransactionUpdated();
    } else {
      onTransactionDeleted(); // Fallback pour rafraîchir la liste
    }
  };

  const getRecurrenceLabel = (type: string) => {
    const labels: Record<string, string> = {
      daily: 'Quotidien',
      weekly: 'Hebdomadaire',
      biweekly: 'Bi-hebdomadaire',
      monthly: 'Mensuel',
      bimonthly: 'Bi-mensuel',
      quarterly: 'Trimestriel',
      yearly: 'Annuel',
    };
    return labels[type] || type;
  };

  // Day blocks only make sense while the list is in date order
  const byDay = sort.key === 'date';

  const renderRow = (transaction: Transaction) => {
    const predicted = (transaction as any).is_predicted === true;
    const isIncome = transaction.type === 'income';
    const categoryName = transaction.category_name || transaction.category;
    const opened = openedMonth(transaction);
    return (
      <tr key={transaction.id} className="group transition-colors hover:bg-surface-2">
        <td className="py-3 pl-4 pr-2 sm:px-5">
          <div className="flex min-w-0 flex-col">
            {/* Bank labels hold long references without spaces */}
            <span className="font-medium text-fg [overflow-wrap:anywhere]">
              {transaction.description || <span className="font-normal italic text-fg-subtle">Sans description</span>}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-subtle [overflow-wrap:anywhere]">
              {!byDay && <span className="sm:hidden">{format(new Date(transaction.date), 'd MMM', { locale: fr })}</span>}
              {opened && <MonthBadge onClick={() => setMovingMonth(opened)} />}
              {categoryName && <span className="md:hidden">{categoryName}</span>}
              {transaction.is_recurring && (
                <span className="inline-flex items-center gap-1">
                  <Repeat className="h-3 w-3" aria-hidden />
                  {predicted ? 'Récurrence à venir' : getRecurrenceLabel(transaction.recurrence_type || '')}
                  {transaction.recurrence_end_date && ` · jusqu'au ${format(new Date(transaction.recurrence_end_date), 'dd/MM/yyyy')}`}
                </span>
              )}
            </span>
          </div>
        </td>
        <td className="hidden px-3 py-3 md:table-cell">
          <CategoryLabel t={transaction} />
        </td>
        <td className="hidden whitespace-nowrap px-3 py-3 text-fg-muted sm:table-cell">
          {format(new Date(transaction.date), 'd MMM yyyy', { locale: fr })}
        </td>
        <td className={`amount whitespace-nowrap px-2 py-3 sm:px-3 text-right ${isIncome ? 'text-positive' : 'text-fg'}`}>
          {isIncome ? '+' : '−'}{formatEUR(transaction.amount)}
        </td>
        <td className="py-3 pl-0 pr-2 sm:px-3">
          {predicted ? (
            <div className="flex justify-end md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">
              <Link href="/recurrences" className="btn-icon h-10 w-10 sm:h-8 sm:w-8" title="Modifier la récurrence" aria-label="Modifier la récurrence">
                <Pencil className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
              <button onClick={() => handleEdit(transaction)} className="btn-icon" title="Modifier" aria-label="Modifier la transaction">
                <Pencil className="h-4 w-4" />
              </button>
              <button
                onClick={() => handleDelete(transaction.id)}
                disabled={deletingId === transaction.id}
                className="btn-icon hover:!bg-negative/10 hover:!text-negative disabled:opacity-50"
                title="Supprimer"
                aria-label="Supprimer la transaction"
              >
                {deletingId === transaction.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              </button>
            </div>
          )}
        </td>
      </tr>
    );
  };

  if (transactions.length === 0) {
    return (
      <div className="px-5 py-14 text-center">
        <span className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2 text-fg-subtle">
          <Inbox className="h-5 w-5" aria-hidden />
        </span>
        <p className="text-sm font-medium text-fg">Aucune transaction sur cette période</p>
        <p className="mt-1 text-sm text-fg-muted">Les opérations que vous ajoutez apparaîtront ici.</p>
      </div>
    );
  }

  return (
    <>
      {/* relative: keeps the hidden texts of the table inside it, they would widen the page */}
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-fg-subtle">
              <SortHeader label="Opération" column="description" sort={sort} onSort={toggle} className="py-2.5 pl-4 pr-2 sm:px-5" />
              <SortHeader label="Catégorie" column="category" sort={sort} onSort={toggle} className="hidden px-3 py-2.5 md:table-cell" />
              <SortHeader label="Date" column="date" sort={sort} onSort={toggle} className="hidden px-3 py-2.5 sm:table-cell" />
              <SortHeader label="Montant" column="amount" sort={sort} onSort={toggle} align="right" className="px-2 py-2.5 sm:px-3" />
              <th scope="col" className="w-10 py-2.5 pl-0 pr-2 sm:w-20 sm:px-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {byDay ? (
            groupByDay(sorted).map(({ key, day, items, net }) => (
              <tbody key={key} className="divide-y divide-line border-t border-line-strong first-of-type:border-t-0">
                <tr className="bg-surface-2">
                  {/* The day's total stays next to the date, out of the amount column: it is not a transaction */}
                  <th scope="rowgroup" colSpan={5} className="px-4 sm:px-5 py-2 text-left text-xs font-semibold text-fg">
                    {dayTitle(day)}
                    {items.length > 1 && (
                      <span className="ml-2 inline-block whitespace-nowrap font-normal tabular-nums text-fg-subtle">
                        total du jour {net >= 0 ? '+' : '−'}{formatEUR(Math.abs(net))}
                      </span>
                    )}
                  </th>
                </tr>
                {items.map(renderRow)}
              </tbody>
            ))
          ) : (
            <tbody className="divide-y divide-line">{sorted.map(renderRow)}</tbody>
          )}
        </table>
      </div>

      {movingMonth && months && (
        <MonthStartModal months={months} monthKey={movingMonth} onClose={() => setMovingMonth(null)} />
      )}

      {editingTransaction && (
        <EditTransactionModal
          transaction={editingTransaction}
          onClose={() => setEditingTransaction(null)}
          onUpdated={handleUpdated}
        />
      )}
    </>
  );
}
