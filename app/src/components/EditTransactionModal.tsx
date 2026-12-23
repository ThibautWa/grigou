'use client';

import { useState, useEffect } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { format } from 'date-fns';
import CategorySelector from './CategorySelector';
import CategoryManager from './CategoryManager';
import { MonthLabelField } from './MonthStart';
import { hasMonthLabel, setMonthLabel, useMonthStart } from '@/hooks/useMonthStart';

interface Transaction {
    id: number;
    type: 'income' | 'outcome';
    amount: number;
    description: string | null;
    category: string | null;
    category_id: number | null;
    date: string;
    is_recurring?: boolean;
    recurrence_type?: string;
    recurrence_end_date?: string | null;
}

interface EditTransactionModalProps {
    transaction: Transaction;
    onClose: () => void;
    onUpdated: () => void;
}

export default function EditTransactionModal({
    transaction,
    onClose,
    onUpdated,
}: EditTransactionModalProps) {
    const [formData, setFormData] = useState({
        type: transaction.type,
        amount: transaction.amount.toString(),
        description: transaction.description || '',
        category_id: transaction.category_id,
        date: format(new Date(transaction.date), 'yyyy-MM-dd'),
        is_recurring: transaction.is_recurring || false,
        recurrence_type: transaction.recurrence_type || 'monthly',
        recurrence_end_date: transaction.recurrence_end_date
            ? format(new Date(transaction.recurrence_end_date), 'yyyy-MM-dd')
            : '',
    });

    // « Début de mois »: null until the user touches the box
    const { months } = useMonthStart();
    const labelled = hasMonthLabel(months, transaction.id);
    const [opensMonth, setOpensMonth] = useState<boolean | null>(null);
    const canOpenMonth = formData.type === 'income' && (!formData.is_recurring || formData.recurrence_type === 'monthly');

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [showCategoryManager, setShowCategoryManager] = useState(false);

    // Fermer avec Escape
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !showCategoryManager) onClose();
        };
        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [onClose, showCategoryManager]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        // Validation de la catégorie (obligatoire)
        if (!formData.category_id) {
            setError('Veuillez sélectionner une catégorie');
            setLoading(false);
            return;
        }

        try {
            const response = await fetch(`/api/transactions/${transaction.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    type: formData.type,
                    amount: parseFloat(formData.amount),
                    description: formData.description.trim() || null,
                    category_id: formData.category_id,
                    date: formData.date,
                    is_recurring: formData.is_recurring,
                    recurrence_type: formData.is_recurring ? formData.recurrence_type : null,
                    recurrence_end_date: formData.is_recurring && formData.recurrence_end_date
                        ? formData.recurrence_end_date
                        : null,
                }),
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Erreur lors de la mise à jour');
            }

            const wanted = canOpenMonth && (opensMonth ?? labelled);
            const recurrenceChanged = formData.is_recurring !== (transaction.is_recurring || false);
            if (labelled && (!wanted || recurrenceChanged)) await setMonthLabel(transaction.id, false);
            // Also when the date changed: it may now open another month
            if (wanted && (!labelled || recurrenceChanged || formData.date !== format(new Date(transaction.date), 'yyyy-MM-dd'))) {
                await setMonthLabel(transaction.id, true);
            }

            onUpdated();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Une erreur est survenue');
        } finally {
            setLoading(false);
        }
    };

    // Réinitialiser la catégorie quand le type change
    const handleTypeChange = (newType: 'income' | 'outcome') => {
        if (newType !== formData.type) {
            setFormData({
                ...formData,
                type: newType,
                category_id: null, // Reset la catégorie car elle dépend du type
            });
        }
    };

    const getRecurrenceLabel = (type: string) => {
        const labels: Record<string, string> = {
            daily: 'Quotidien',
            weekly: 'Hebdomadaire',
            biweekly: 'Bi-hebdomadaire (2 semaines)',
            monthly: 'Mensuel',
            bimonthly: 'Bimestriel (2 mois)',
            quarterly: 'Trimestriel',
            yearly: 'Annuel',
        };
        return labels[type] || type;
    };

    return (
        <>
            <div className="modal-backdrop">
                <div className="modal-panel max-w-lg w-full max-h-[90vh] overflow-hidden flex flex-col">
                    {/* Header */}
                    <div className="px-6 py-4 border-b border-line flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-fg flex items-center gap-2">
                            <svg className="w-6 h-6 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                            Modifier la transaction
                        </h2>
                        <button
                            onClick={onClose}
                            className="text-fg-subtle hover:text-fg transition-colors"
                            disabled={loading}
                        >
                            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>

                    {/* Content */}
                    <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6">
                        {error && (
                            <div className="mb-4 bg-negative/10 border border-negative/30 text-negative px-4 py-3 rounded-lg flex items-center gap-2">
                                <svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                                </svg>
                                {error}
                            </div>
                        )}

                        <div className="space-y-4">
                            {/* Type */}
                            <div>
                                <label className="field-label">
                                    Type de transaction
                                </label>
                                <div className="segmented grid w-full grid-cols-2" role="group" aria-label="Type de transaction">
                                    <button type="button" aria-pressed={formData.type === 'outcome'} onClick={() => handleTypeChange('outcome')} className="justify-center">
                                        <ArrowDownRight className={`h-4 w-4 ${formData.type === 'outcome' ? 'text-negative' : ''}`} aria-hidden />
                                        Dépense
                                    </button>
                                    <button type="button" aria-pressed={formData.type === 'income'} onClick={() => handleTypeChange('income')} className="justify-center">
                                        <ArrowUpRight className={`h-4 w-4 ${formData.type === 'income' ? 'text-positive' : ''}`} aria-hidden />
                                        Revenu
                                    </button>
                                </div>
                            </div>

                            {/* Montant */}
                            <div>
                                <label className="field-label">
                                    Montant (€)
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    required
                                    value={formData.amount}
                                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                                    className="field"
                                    placeholder="0.00"
                                />
                            </div>

                            {/* Catégorie (obligatoire) */}
                            <div>
                                <label className="field-label">
                                    Catégorie
                                </label>
                                <CategorySelector
                                    value={formData.category_id}
                                    onChange={(categoryId) => setFormData({ ...formData, category_id: categoryId })}
                                    type={formData.type}
                                    required={true}
                                    onManageCategories={() => setShowCategoryManager(true)}
                                />
                            </div>

                            {/* Description (optionnel) */}
                            <div>
                                <label className="field-label">
                                    Description <span className="text-fg-subtle font-normal">(facultatif)</span>
                                </label>
                                <input
                                    type="text"
                                    value={formData.description}
                                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                    className="field"
                                    placeholder="Ex: Courses au supermarché..."
                                />
                            </div>

                            {/* Date */}
                            <div>
                                <label className="field-label">
                                    Date
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={formData.date}
                                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                                    className="field"
                                />
                            </div>

                            {/* Transaction récurrente */}
                            <div className="border-t border-line pt-4">
                                <label className="flex items-center gap-3 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={formData.is_recurring}
                                        onChange={(e) => setFormData({ ...formData, is_recurring: e.target.checked })}
                                        className="w-5 h-5 text-accent border-line-strong rounded focus:ring-accent/25"
                                    />
                                    <div>
                                        <span className="text-sm font-medium text-fg">
                                            Transaction récurrente
                                        </span>
                                        <p className="text-xs text-fg-muted">
                                            Cette transaction se répète automatiquement
                                        </p>
                                    </div>
                                </label>
                            </div>

                            {/* Options de récurrence */}
                            {formData.is_recurring && (
                                <div className="bg-accent/10 border border-accent/30 rounded-lg p-4 space-y-4">
                                    <h4 className="font-medium text-fg flex items-center gap-2">
                                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                                            <path fillRule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clipRule="evenodd" />
                                        </svg>
                                        Options de récurrence
                                    </h4>

                                    {/* Fréquence */}
                                    <div>
                                        <label className="field-label">
                                            Fréquence
                                        </label>
                                        <select
                                            value={formData.recurrence_type}
                                            onChange={(e) => setFormData({ ...formData, recurrence_type: e.target.value })}
                                            className="field"
                                        >
                                            <option value="daily">Quotidien</option>
                                            <option value="weekly">Hebdomadaire</option>
                                            <option value="biweekly">Bi-hebdomadaire (2 semaines)</option>
                                            <option value="monthly">Mensuel</option>
                                            <option value="bimonthly">Bimestriel (2 mois)</option>
                                            <option value="quarterly">Trimestriel</option>
                                            <option value="yearly">Annuel</option>
                                        </select>
                                    </div>

                                    {/* Date de fin */}
                                    <div>
                                        <label className="field-label">
                                            Date de fin <span className="text-fg-subtle font-normal">(facultatif)</span>
                                        </label>
                                        <input
                                            type="date"
                                            value={formData.recurrence_end_date}
                                            onChange={(e) => setFormData({ ...formData, recurrence_end_date: e.target.value })}
                                            min={formData.date}
                                            className="field"
                                        />
                                        <p className="text-xs text-fg-muted mt-1">
                                            Laisser vide pour une récurrence sans fin
                                        </p>
                                    </div>

                                    {/* Aperçu */}
                                    <div className="bg-surface border border-accent/20 rounded p-3">
                                        <p className="text-sm text-fg">
                                            <span className="font-medium">Aperçu :</span>{' '}
                                            {formData.type === 'income' ? 'Revenu' : 'Dépense'} de{' '}
                                            <span className={formData.type === 'income' ? 'text-positive font-medium' : 'text-negative font-medium'}>
                                                {parseFloat(formData.amount || '0').toFixed(2)} €
                                            </span>{' '}
                                            {getRecurrenceLabel(formData.recurrence_type).toLowerCase()} à partir du{' '}
                                            {formData.date ? new Date(formData.date).toLocaleDateString('fr-FR') : '...'}
                                            {formData.recurrence_end_date && (
                                                <> jusqu'au {new Date(formData.recurrence_end_date).toLocaleDateString('fr-FR')}</>
                                            )}
                                        </p>
                                    </div>
                                </div>
                            )}

                            {canOpenMonth && months && (
                                <div className="border-t border-line pt-4">
                                    <MonthLabelField checked={opensMonth ?? labelled} onChange={setOpensMonth} recurring={formData.is_recurring} />
                                </div>
                            )}
                        </div>
                    </form>

                    {/* Footer */}
                    <div className="px-6 py-4 border-t border-line bg-surface-2 flex gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="btn-secondary flex-1"
                        >
                            Annuler
                        </button>
                        <button
                            type="submit"
                            onClick={handleSubmit}
                            disabled={loading}
                            className="btn-primary flex-1"
                        >
                            {loading ? (
                                <>
                                    <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    Enregistrement...
                                </>
                            ) : (
                                <>
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                    </svg>
                                    Enregistrer
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>

            {/* Modal de gestion des catégories */}
            {showCategoryManager && (
                <CategoryManager
                    onClose={() => setShowCategoryManager(false)}
                    initialType={formData.type}
                />
            )}
        </>
    );
}