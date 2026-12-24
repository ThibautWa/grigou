'use client';

import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { format, addDays, addMonths, isValid, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  CalendarCheck, CalendarClock, CalendarRange, ChevronDown, ChevronLeft, ChevronRight,
  Clock, FileUp, Loader2, Plus, TrendingDown, TrendingUp, Wallet as WalletIcon,
} from 'lucide-react';
import TransactionForm from '@/components/TransactionForm';
import Modal from '@/components/Modal';
import TransactionList, { Transaction } from '@/components/TransactionList';
import StatsCard from '@/components/StatsCard';
import WalletSelector from '@/components/WalletSelector';
import WalletManager from '@/components/WalletManager';
import InvitationsList from '@/components/InvitationsList';
import BalanceAdjuster from '@/components/BalanceAdjuster';
import AppHeader from '@/components/layout/AppHeader';
import UpcomingRecurring from '@/components/recurring/UpcomingRecurring';
import { LatePayCard, MonthStartModal, PayDayQuestion, usualMonth } from '@/components/MonthStart';
import { useWallet } from '@/hooks/useWallet';
import { refreshMonthStart, useMonthStart } from '@/hooks/useMonthStart';
import { formatEUR } from '@/lib/format';
import { groupByDay } from '@/lib/days';
import { toDay, ymd } from '@/lib/recurrence';
import { DEFAULT_MONTHS, Range, addDaysYmd, monthKeyOf, monthLabel, monthOfRange, monthRange, shiftKey, usualStart } from '@/lib/period';
import { CategoryLabel, SortHeader, useTransactionSort } from '@/components/sortable';

interface PredictedTransaction {
  id: string;
  type: 'income' | 'outcome';
  amount: number;
  description: string;
  category: string | null;
  date: string;
  is_predicted: boolean;
  original_transaction_id: number;
}

interface Stats {
  totalIncome: number;
  totalOutcome: number;
  balance: number;
  cumulativeIncome: number;
  cumulativeOutcome: number;
  cumulativeBalance: number;
  monthlyData: Array<{
    month: string;
    income: number;
    outcome: number;
    balance: number;
    cumulative: number;
    predicted_income?: number;
    predicted_outcome?: number;
  }>;
}

type ViewMode = 'current' | 'period' | 'prediction';

/** Where the forecast detail starts: today, or further back on request. */
type ForecastFrom = 'today' | 'month' | 'previous' | 'all';

// ============================================================
// Composant bloc dépliable de détail des calculs
// ============================================================
interface CalcDetailProps {
  title: string;
  transactions: Transaction[];
  totalIncome: number;
  totalOutcome: number;
  balance: number;
  /** Forecast mode: from the balance the list starts from to the forecast one. */
  forecast?: { startLabel: string; startBalance: number; endLabel: string; endBalance: number };
  /** Extra control shown above the lists. */
  controls?: ReactNode;
}

/** One column of the calculation detail (income or expenses), sortable. */
const DetailList = ({ items, sign, empty }: { items: Transaction[]; sign: '+' | '−'; empty: string }) => {
  const { sorted, sort, toggle } = useTransactionSort(items, { key: 'date', dir: 'asc' });
  if (items.length === 0) return <p className="py-1 text-fg-subtle">{empty}</p>;
  // In date order, one block per day: the date is written once, on its first line
  const blocks = sort.key === 'date' ? groupByDay(sorted) : [{ key: 'all', items: sorted }];
  return (
    <table className="w-full table-fixed">
      <thead>
        <tr className="text-xs text-fg-subtle">
          <SortHeader label="Date" column="date" sort={sort} onSort={toggle} className="w-14 pb-1.5" />
          <SortHeader label="Opération" column="description" sort={sort} onSort={toggle} className="pb-1.5" />
          <SortHeader label="Catégorie" column="category" sort={sort} onSort={toggle} className="hidden w-[32%] pb-1.5 pl-3 sm:table-cell" />
          <SortHeader label="Montant" column="amount" sort={sort} onSort={toggle} align="right" className="w-24 pb-1.5 pl-3" />
        </tr>
      </thead>
      {blocks.map((block) => (
        <tbody key={block.key} className="border-t border-line">
          {block.items.map((t, i) => (
            <tr key={t.id ?? i}>
              <td className="amount py-1 align-baseline text-fg-subtle">
                <span className={sort.key === 'date' && i > 0 ? 'sr-only' : ''}>{format(new Date(t.date), 'dd/MM', { locale: fr })}</span>
              </td>
              <td className="truncate py-1 align-baseline text-fg-muted">
                {t.description || <span className="italic text-fg-subtle">Sans description</span>}
              </td>
              <td className="hidden py-1 pl-3 align-baseline sm:table-cell"><CategoryLabel t={t} className="max-w-full" /></td>
              <td className={`amount whitespace-nowrap py-1 pl-3 text-right align-baseline ${sign === '+' ? 'text-positive' : 'text-negative'}`}>
                {sign}{formatEUR(t.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
};

function CalcDetail({
  title,
  transactions,
  totalIncome,
  totalOutcome,
  balance,
  forecast,
  controls,
}: CalcDetailProps) {
  const [open, setOpen] = useState(false);

  const incomeTransactions = transactions.filter(t => t.type === 'income');
  const outcomeTransactions = transactions.filter(t => t.type === 'outcome');

  const Total = ({ label, value, className = '' }: { label: string; value: string; className?: string }) => (
    <div className={`mt-1 flex justify-between border-t border-line pt-2 font-semibold ${className}`}>
      <span>{label}</span>
      <span className="amount">{value}</span>
    </div>
  );

  return (
    <div className="card mb-8 overflow-hidden text-sm">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3 text-left text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <span className="font-medium">{title}</span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="grid gap-6 border-t border-line px-5 py-4 md:grid-cols-2">
          {controls && <div className="md:col-span-2">{controls}</div>}
          <div>
            <p className="eyebrow mb-2">Revenus</p>
            <DetailList items={incomeTransactions} sign="+" empty="Aucun revenu" />
            <Total label="Total revenus" value={`+${formatEUR(totalIncome)}`} className="text-positive" />
          </div>

          <div>
            <p className="eyebrow mb-2">Dépenses</p>
            <DetailList items={outcomeTransactions} sign="−" empty="Aucune dépense" />
            <Total label="Total dépenses" value={`−${formatEUR(totalOutcome)}`} className="text-negative" />
          </div>

          {forecast ? (
            <div className="space-y-1.5 rounded-lg bg-surface-2 px-4 py-3 md:col-span-2">
              <div className="flex justify-between gap-3"><span className="text-fg-muted">{forecast.startLabel}</span><span className="amount text-fg">{formatEUR(forecast.startBalance)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-fg-muted">Revenus</span><span className="amount text-positive">+{formatEUR(totalIncome)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-fg-muted">Dépenses</span><span className="amount text-negative">−{formatEUR(totalOutcome)}</span></div>
              <Total
                label={forecast.endLabel}
                value={formatEUR(forecast.endBalance)}
                className={`text-base ${forecast.endBalance >= 0 ? 'text-fg' : 'text-negative'}`}
              />
            </div>
          ) : (
            <div className="md:col-span-2">
              <div className="flex items-baseline justify-between rounded-lg bg-surface-2 px-4 py-3 text-base font-semibold">
                <span className="text-fg">Flux net de la période</span>
                <span className={`amount ${balance >= 0 ? 'text-positive' : 'text-negative'}`}>
                  {balance >= 0 ? '+' : ''}{formatEUR(balance)}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// Dashboard principal
// ============================================================
export default function Home() {
  const { selectedWalletId, selectWallet, isInitialized } = useWallet();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [predictions, setPredictions] = useState<PredictedTransaction[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string; icon: string; color: string }>>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [monthlyStats, setMonthlyStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true); // first load only
  const [refreshing, setRefreshing] = useState(false);
  const [loadedMode, setLoadedMode] = useState<ViewMode | null>(null); // mode the data on screen was loaded for
  const [showWalletManager, setShowWalletManager] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('current');

  // "+" button: shown while the form is off screen (it comes after the whole list on phones)
  const [formHidden, setFormHidden] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const closeAddModal = useCallback(() => setShowAddModal(false), []);
  const formRef = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    // Margins: the sticky header at the top, the button itself at the bottom
    const observer = new IntersectionObserver(
      ([entry]) => setFormHidden(!entry.isIntersecting),
      { rootMargin: '-100px 0px -80px 0px' }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      setFormHidden(false);
    };
  }, []);

  // Everything works by month, from the user's pay day to the day before the next one
  const { months: monthSettings } = useMonthStart();
  const months = monthSettings ?? DEFAULT_MONTHS;
  const todayYmd = format(new Date(), 'yyyy-MM-dd');
  const currentKey = monthKeyOf(months, todayYmd);
  const currentMonth = monthRange(months, currentKey);
  const [showMonthStart, setShowMonthStart] = useState<string | null>(null);

  // Null until the user picks other dates: the current month, and its last day
  const [customRange, setDateRange] = useState<Range | null>(null);
  const dateRange = customRange ?? currentMonth;
  const [customPredictionDate, setCustomPredictionDate] = useState<string | null>(null);
  // A forecast never ends before today
  const setPredictionDate = (day: string) => setCustomPredictionDate(day < todayYmd ? todayYmd : day);
  const predictionDate = customPredictionDate ?? currentMonth.end;
  const predictionKey = monthKeyOf(months, predictionDate);
  const predictionMonth = monthRange(months, predictionKey);
  const [forecastFrom, setForecastFrom] = useState<ForecastFrom>('today');

  useEffect(() => {
    if (selectedWalletId && isInitialized && monthSettings) {
      fetchData();
    }
  }, [selectedWalletId, isInitialized, viewMode, monthSettings, dateRange.start, dateRange.end, predictionDate]);

  // Link to given dates (?du=…&au=…), from the import of a statement
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const [start, end] = [params.get('du') ?? '', params.get('au') ?? ''];
    const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && isValid(parseISO(d));
    if (!isDay(start) || !isDay(end) || start > end) return;
    setDateRange({ start, end });
    setViewMode('period');
  }, []);

  // Latest request wins: quick successive changes (dates, mode, wallet) must not
  // let an older, slower response overwrite a newer one.
  const requestId = useRef(0);

  /**
   * Loads everything the dashboard shows, in parallel, and applies it in one go.
   * Only the very first load shows the full-page spinner; later refreshes keep
   * the current content on screen (see `refreshing`).
   */
  const fetchData = async () => {
    if (!selectedWalletId) return;
    const id = ++requestId.current;
    setRefreshing(true);

    const w = selectedWalletId;
    const today = todayYmd;
    const { start: monthStart, end: monthEnd } = currentMonth;
    // Recurrences count from tomorrow on: past ones are entered as real transactions
    const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    const upcomingUrl = (start: string, end: string) => {
      const from = start > tomorrow ? start : tomorrow;
      return from <= end ? `/api/predictions?walletId=${w}&startDate=${from}&endDate=${end}` : null;
    };

    let txUrl = `/api/transactions?walletId=${w}`;
    let statsUrl = `/api/stats?walletId=${w}`;
    let predUrl: string | null = null;
    let monthUrl: string | null = null;

    if (viewMode === 'period') {
      txUrl += `&startDate=${dateRange.start}&endDate=${dateRange.end}`;
      // Recurring occurrences still to come in the period count in its income / expenses
      statsUrl += `&startDate=${dateRange.start}&endDate=${dateRange.end}&includePredictions=true`;
      predUrl = upcomingUrl(dateRange.start, dateRange.end);
    } else if (viewMode === 'prediction') {
      txUrl += `&endDate=${predictionDate}`;
      statsUrl += `&endDate=${predictionDate}&includePredictions=true`;
      predUrl = upcomingUrl(today, predictionDate);
    } else {
      // Up to the end of the month, like its totals: some are entered ahead of time
      txUrl += `&startDate=${monthStart}&endDate=${monthEnd}`;
      statsUrl += `&endDate=${today}&includePredictions=false`;
      predUrl = upcomingUrl(monthStart, monthEnd);
      monthUrl = `/api/stats?walletId=${w}&startDate=${monthStart}&endDate=${monthEnd}&includePredictions=true`;
    }

    const getJson = async (url: string | null) => {
      if (!url) return null;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return res.json();
    };

    try {
      const [tx, st, pred, month, cats] = await Promise.all([
        getJson(txUrl),
        getJson(statsUrl),
        getJson(predUrl),
        getJson(monthUrl),
        getJson('/api/categories'),
      ]);
      if (id !== requestId.current) return; // a newer request is on its way
      setLoadedMode(viewMode);
      setTransactions(tx ?? []);
      setStats(st);
      setPredictions(pred ?? []);
      setMonthlyStats(month);
      setCategories(cats ?? []);
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      if (id === requestId.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  };

  const handleTransactionAdded = () => {
    fetchData();
    refreshMonthStart().catch((error) => console.error('Error loading month settings:', error));
  };
  const handleTransactionDeleted = handleTransactionAdded;

  const handleInvitationAccepted = (walletId: number) => {
    // @ts-ignore
    if (window.refreshWalletSelector) window.refreshWalletSelector();
    selectWallet(walletId);
  };

  const adjustDateRange = (n: number) => {
    // A whole month steps to the next whole month; other dates move by one month
    const key = monthOfRange(months, dateRange);
    setDateRange(key ? monthRange(months, shiftKey(key, n)) : {
      start: format(addMonths(parseISO(dateRange.start), n), 'yyyy-MM-dd'),
      end: format(addMonths(parseISO(dateRange.end), n), 'yyyy-MM-dd'),
    });
  };

  const adjustPredictionDate = (n: number) => {
    setPredictionDate(predictionDate === predictionMonth.end
      ? monthRange(months, shiftKey(predictionKey, n)).end
      : format(addMonths(parseISO(predictionDate), n), 'yyyy-MM-dd'));
  };

  // Transactions fusionnées : réelles + prédites (current / period / prediction)
  const mergedTransactions: Transaction[] =
    (viewMode === 'current' || viewMode === 'period' || viewMode === 'prediction')
      ? [
        ...transactions,
        ...predictions.map((p, index) => {
          const cat = categories.find(c => c.id === (p as any).category_id) ?? categories.find(c => c.name === p.category);
          return {
            id: -(index + 1),
            type: p.type,
            amount: p.amount,
            description: p.description,
            category: p.category,
            category_id: cat?.id ?? null,
            category_name: cat?.name ?? p.category,
            category_icon: cat?.icon ?? null,
            category_color: cat?.color ?? null,
            date: p.date,
            is_recurring: true,
            recurrence_type: 'Mensuel',
            is_predicted: true,
            original_transaction_id: p.original_transaction_id,
          } as Transaction;
        }),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      : transactions;

  // Forecast: what separates today's balance from the balance at the chosen date.
  // Today's real transactions are already in the current balance.
  const isPredicted = (t: Transaction) => (t as any).is_predicted === true;
  const sumOf = (items: Transaction[]) => {
    const total = (type: Transaction['type']) => items.reduce((sum, t) => (t.type === type ? sum + Number(t.amount) : sum), 0);
    const totalIncome = total('income');
    const totalOutcome = total('outcome');
    return { totalIncome, totalOutcome, balance: totalIncome - totalOutcome };
  };
  const upcoming = viewMode === 'prediction'
    ? mergedTransactions.filter(t => isPredicted(t) || ymd(toDay(t.date)) > todayYmd)
    : [];
  const upcomingTotals = sumOf(upcoming);

  // Detail of the forecast: the same, or more history on request
  const forecastStart = forecastFrom === 'month'
    ? currentMonth.start
    : forecastFrom === 'previous' ? monthRange(months, shiftKey(currentKey, -1)).start : null;
  const forecastItems = viewMode !== 'prediction' || forecastFrom === 'today'
    ? upcoming
    : mergedTransactions.filter(t => !forecastStart || isPredicted(t) || ymd(toDay(t.date)) >= forecastStart);
  const forecastTotals = sumOf(forecastItems);
  const forecastStartLabel = forecastFrom === 'today'
    ? 'Solde actuel'
    : forecastStart ? `Solde au ${format(parseISO(addDaysYmd(forecastStart, -1)), 'dd/MM/yyyy')}` : 'Solde initial';

  const displayedMonthlyStats = viewMode === 'period' ? stats : viewMode === 'prediction' ? upcomingTotals : monthlyStats;

  // Label du titre de la section flux
  const periodKey = monthOfRange(months, dateRange);
  const fluxTitle = viewMode === 'current'
    ? monthLabel(months, currentKey)
    : viewMode === 'prediction'
      ? `Prévision au ${format(parseISO(predictionDate), 'd MMMM yyyy', { locale: fr })}`
      : periodKey
        ? monthLabel(months, periodKey)
      : `Du ${format(new Date(dateRange.start), 'd MMM yyyy', { locale: fr })} au ${format(new Date(dateRange.end), 'd MMM yyyy', { locale: fr })}`;

  // Label du titre du bloc dépliable flux
  const calcFluxTitle = `Détail du calcul · ${monthLabel(months, currentKey)}`;

  const header = (
    <AppHeader
      actions={
        <WalletSelector
          selectedWalletId={selectedWalletId}
          onWalletChange={selectWallet}
          onManageWallets={() => setShowWalletManager(true)}
        />
      }
    />
  );

  const walletManager = showWalletManager && (
    <WalletManager
      onClose={() => setShowWalletManager(false)}
      onWalletsChanged={() => {
        // @ts-ignore
        if (window.refreshWalletSelector) window.refreshWalletSelector();
      }}
    />
  );

  const Spinner = ({ label }: { label: string }) => (
    <div className="flex h-64 items-center justify-center gap-3 text-fg-muted" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-accent" aria-hidden />
      <span className="text-sm">{label}</span>
    </div>
  );

  if (!isInitialized) {
    return (
      <div className="min-h-screen">
        {header}
        <Spinner label="Chargement…" />
      </div>
    );
  }

  // New account: no wallet yet
  if (!selectedWalletId) {
    return (
      <div className="min-h-screen">
        {header}
        <main className="mx-auto max-w-7xl px-4 py-16 md:px-6">
          <InvitationsList onInvitationAccepted={handleInvitationAccepted} />
          <div className="card mx-auto max-w-md p-8 text-center">
            <span className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <WalletIcon className="h-5 w-5" aria-hidden />
            </span>
            <h1 className="text-lg font-semibold">Créez votre premier portefeuille</h1>
            <p className="mt-1.5 text-sm text-fg-muted">
              Un portefeuille regroupe les transactions d&apos;un compte : compte courant, épargne, budget commun…
            </p>
            <button onClick={() => setShowWalletManager(true)} className="btn-primary mt-6">
              <Plus className="h-4 w-4" aria-hidden />
              Créer un portefeuille
            </button>
          </div>
        </main>
        {walletManager}
      </div>
    );
  }

  const MODES: { value: ViewMode; label: string; Icon: typeof Clock }[] = [
    { value: 'current', label: 'Ce mois-ci', Icon: Clock },
    { value: 'period', label: 'Période', Icon: CalendarRange },
    { value: 'prediction', label: 'Prévision', Icon: CalendarClock },
  ];

  const StepButtons = ({ onStep }: { onStep: (m: number) => void }) => (
    <div className="flex">
      <button onClick={() => onStep(-1)} className="btn-icon h-9 w-9" aria-label="Mois précédent" title="Mois précédent">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button onClick={() => onStep(1)} className="btn-icon h-9 w-9" aria-label="Mois suivant" title="Mois suivant">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );

  const balanceTone = (v: number) => (v >= 0 ? 'positive' : 'negative') as 'positive' | 'negative';

  return (
    <div className="min-h-screen">
      {header}

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6 md:py-8">
        <InvitationsList onInvitationAccepted={handleInvitationAccepted} />

        {monthSettings && !monthSettings.chosen && <PayDayQuestion guess={monthSettings.payDayGuess} />}
        {monthSettings?.latePay && <LatePayCard day={monthSettings.day} pay={monthSettings.latePay} />}

        {/* Page title + view mode */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow mb-1">Tableau de bord</p>
            <h1 className="text-2xl font-semibold first-letter:uppercase">{fluxTitle}</h1>
            {viewMode === 'current' && monthSettings?.chosen && (
              <button type="button" onClick={() => setShowMonthStart(currentKey)} className="-ml-1 mt-0.5 inline-flex min-h-10 items-center gap-1.5 rounded-md px-1 text-sm text-fg-muted transition-colors hover:text-fg sm:min-h-8">
                <CalendarCheck className="h-4 w-4" aria-hidden />
                <span>
                  {currentMonth.start === usualStart(months.day, currentKey) ? 'Mois' : 'D’habitude'} {usualMonth(months.day)} · <span className="font-medium text-accent">Modifier</span>
                </span>
              </button>
            )}
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
            {viewMode === 'period' && (
              <div className="flex flex-wrap items-center gap-2">
                {/* The range can't be inverted: moving one bound past the other moves it too (any date, past or future) */}
                <input
                  type="date"
                  aria-label="Date de début"
                  value={dateRange.start}
                  onChange={(e) => {
                    const start = e.target.value;
                    if (!start) return;
                    // Start after the end (e.g. a future month): the end moves to the end of that month
                    setDateRange({ start, end: start > dateRange.end ? monthRange(months, monthKeyOf(months, start)).end : dateRange.end });
                  }}
                  className="field h-9 w-auto !py-1"
                />
                <span className="text-sm text-fg-subtle">→</span>
                <input
                  type="date"
                  aria-label="Date de fin"
                  value={dateRange.end}
                  onChange={(e) => {
                    const end = e.target.value;
                    if (!end) return;
                    // End before the start: the start moves to the beginning of that month
                    setDateRange({ start: end < dateRange.start ? monthRange(months, monthKeyOf(months, end)).start : dateRange.start, end });
                  }}
                  className="field h-9 w-auto !py-1"
                />
                <StepButtons onStep={adjustDateRange} />
              </div>
            )}
            {viewMode === 'prediction' && (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="prediction-date" className="text-sm text-fg-muted">Solde prévu au</label>
                <input id="prediction-date" type="date" value={predictionDate} onChange={(e) => e.target.value && setPredictionDate(e.target.value)} min={format(new Date(), 'yyyy-MM-dd')} className="field h-9 w-auto !py-1" />
                <StepButtons onStep={adjustPredictionDate} />
              </div>
            )}

            <div className="segmented max-w-full overflow-x-auto" role="group" aria-label="Mode d'affichage">
              {MODES.map(({ value, label, Icon }) => (
                <button key={value} type="button" aria-pressed={viewMode === value} onClick={() => setViewMode(value)}>
                  <Icon className="hidden h-4 w-4 sm:block" aria-hidden />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Background refresh: thin bar under the header, content stays in place */}
        {refreshing && !loading && (
          <div className="pointer-events-none fixed inset-x-0 top-14 z-30 h-0.5 animate-pulse bg-accent/70" role="progressbar" aria-label="Mise à jour" />
        )}

        {/* Another mode's data would give a wrong current balance in the forecast */}
        {loading || (viewMode === 'prediction' && loadedMode !== 'prediction') ? (
          <Spinner label="Chargement des données…" />
        ) : (
          <>
            {/* KPIs */}
            {stats && displayedMonthlyStats && (
              <div className="mb-4 grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
                {viewMode === 'current' && (
                  <div className="card col-span-2 p-4 md:p-5 lg:col-span-1">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-fg-muted">Solde actuel</p>
                      <span className="text-xs text-fg-subtle">au {format(new Date(), 'd MMM', { locale: fr })}</span>
                    </div>
                    <div className="mt-2">
                      <BalanceAdjuster walletId={selectedWalletId} currentBalance={stats.cumulativeBalance} onBalanceAdjusted={fetchData} />
                    </div>
                    <p className="mt-1 text-xs text-fg-subtle">Cliquez sur le montant pour l&apos;ajuster</p>
                  </div>
                )}

                {viewMode === 'period' && (
                  <StatsCard
                    className="col-span-2 lg:col-span-1"
                    title="Solde en fin de période"
                    amount={stats.cumulativeBalance}
                    tone={stats.cumulativeBalance >= 0 ? 'neutral' : 'negative'}
                    hint={`au ${format(new Date(dateRange.end), 'd MMM yyyy', { locale: fr })}`}
                  />
                )}

                {viewMode === 'prediction' && (
                  <StatsCard
                    className="col-span-2 lg:col-span-1"
                    title="Solde prévisionnel"
                    amount={stats.cumulativeBalance}
                    tone={stats.cumulativeBalance >= 0 ? 'neutral' : 'negative'}
                    hint={`au ${format(parseISO(predictionDate), 'd MMM yyyy', { locale: fr })} · solde actuel ${formatEUR(stats.cumulativeBalance - upcomingTotals.balance)}`}
                  />
                )}

                <StatsCard
                  title={viewMode === 'prediction' ? 'Revenus à venir' : viewMode === 'period' ? 'Revenus de la période' : 'Revenus du mois'}
                  amount={displayedMonthlyStats.totalIncome}
                  tone="positive"
                  icon={<TrendingUp className="h-4 w-4" aria-hidden />}
                />
                <StatsCard
                  title={viewMode === 'prediction' ? 'Dépenses à venir' : viewMode === 'period' ? 'Dépenses de la période' : 'Dépenses du mois'}
                  amount={displayedMonthlyStats.totalOutcome}
                  tone="negative"
                  icon={<TrendingDown className="h-4 w-4" aria-hidden />}
                />
                <StatsCard
                  title="Flux net"
                  amount={displayedMonthlyStats.balance}
                  tone={balanceTone(displayedMonthlyStats.balance)}
                  hint={viewMode === 'prediction' ? "D'aujourd'hui à la date choisie" : displayedMonthlyStats.balance >= 0 ? 'Vous épargnez sur la période' : 'Vous dépensez plus que vous ne gagnez'}
                />
              </div>
            )}

            {/* Calculation details */}
            {displayedMonthlyStats && viewMode === 'current' && (
              <CalcDetail
                title={calcFluxTitle}
                transactions={mergedTransactions}
                totalIncome={displayedMonthlyStats.totalIncome}
                totalOutcome={displayedMonthlyStats.totalOutcome}
                balance={displayedMonthlyStats.balance}
              />
            )}
            {stats && viewMode === 'prediction' && (
              <CalcDetail
                title={`Détail du calcul · solde au ${format(parseISO(predictionDate), 'dd/MM/yyyy')}`}
                transactions={forecastItems}
                {...forecastTotals}
                forecast={{
                  startLabel: forecastStartLabel,
                  startBalance: stats.cumulativeBalance - forecastTotals.balance,
                  endLabel: `Solde prévu au ${format(parseISO(predictionDate), 'dd/MM/yyyy')}`,
                  endBalance: stats.cumulativeBalance,
                }}
                controls={
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <label htmlFor="forecast-from" className="text-fg-muted">Afficher depuis</label>
                    <select
                      id="forecast-from"
                      value={forecastFrom}
                      onChange={(e) => setForecastFrom(e.target.value as ForecastFrom)}
                      className="field h-11 w-full !py-1 sm:h-9 sm:w-auto"
                    >
                      <option value="today">Aujourd&apos;hui</option>
                      <option value="month">Le début du mois ({format(parseISO(currentMonth.start), 'd MMM', { locale: fr })})</option>
                      <option value="previous">Le mois précédent ({format(parseISO(monthRange(months, shiftKey(currentKey, -1)).start), 'd MMM', { locale: fr })})</option>
                      <option value="all">Tout l&apos;historique</option>
                    </select>
                  </div>
                }
              />
            )}

            {/* Transactions + form */}
            {viewMode !== 'prediction' && (
              <div className={`grid items-start gap-6 ${viewMode === 'current' ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : ''}`}>
                <section className="card min-w-0" aria-labelledby="history-title">
                  <div className="card-header">
                    <h2 id="history-title" className="card-title">Transactions</h2>
                    <span className="ml-auto hidden whitespace-nowrap text-xs text-fg-subtle min-[380px]:inline">{mergedTransactions.length} opération{mergedTransactions.length > 1 ? 's' : ''}</span>
                    <Link href="/import" className="btn-secondary -my-1.5 min-h-10 sm:min-h-0 sm:py-1.5" title="Importer un relevé bancaire">
                      <FileUp className="h-4 w-4" aria-hidden />
                      Importer
                    </Link>
                  </div>
                  <TransactionList
                    transactions={mergedTransactions}
                    onTransactionDeleted={handleTransactionDeleted}
                    onTransactionUpdated={handleTransactionDeleted}
                    months={monthSettings}
                  />
                </section>

                {viewMode === 'current' && (
                  <div className="follow-column min-w-0">
                    <section
                      ref={formRef}
                      className="card"
                      aria-labelledby="new-tx-title"
                    >
                      <div className="card-header lg:py-3">
                        <h2 id="new-tx-title" className="card-title">Nouvelle transaction</h2>
                      </div>
                      <div className="p-5 lg:py-4">
                        <TransactionForm onTransactionAdded={handleTransactionAdded} selectedWalletId={selectedWalletId} />
                      </div>
                    </section>
                    <UpcomingRecurring walletId={selectedWalletId} days={10} refreshKey={transactions.length} />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {formHidden && !showAddModal && (
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="fixed bottom-5 right-4 z-30 inline-flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-fg shadow-lg transition-colors hover:bg-accent-hover md:right-6"
          aria-label="Ajouter une transaction"
          title="Ajouter une transaction"
        >
          <Plus className="h-6 w-6" aria-hidden />
        </button>
      )}

      {showAddModal && (
        <Modal title="Nouvelle transaction" onClose={closeAddModal}>
          <div className="max-h-[calc(100dvh-7rem)] overflow-y-auto p-5">
            <TransactionForm
              selectedWalletId={selectedWalletId}
              onTransactionAdded={() => {
                closeAddModal();
                handleTransactionAdded();
              }}
            />
          </div>
        </Modal>
      )}

      {showMonthStart && monthSettings && (
        <MonthStartModal months={monthSettings} monthKey={showMonthStart} onClose={() => setShowMonthStart(null)} />
      )}

      {walletManager}
    </div>
  );
}
