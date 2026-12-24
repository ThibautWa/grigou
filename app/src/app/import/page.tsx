'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { addDays, format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { AlertCircle, CheckCircle2, ChevronDown, FileUp, Loader2, Repeat, Wallet } from 'lucide-react';
import AppHeader from '@/components/layout/AppHeader';
import WalletSelector from '@/components/WalletSelector';
import WalletManager from '@/components/WalletManager';
import { useWallet } from '@/hooks/useWallet';
import { dayTitle, groupByDay } from '@/lib/days';
import { formatEUR, formatEURSigned } from '@/lib/format';
import { OfxAccount, StatementError, decodeOfx, parseOfx } from '@/lib/ofx';
import { parseCreditMutuel } from '@/lib/cm-statement';
import { readPdf } from '@/lib/pdf-text';
import { ExistingTransaction, ImportLine, buildLines, importRefs, lastAdjustment } from '@/lib/ofx-match';
import type { Category } from '@/types/category';

/** OFX file, or PDF statement of the Crédit Mutuel (told apart by content: phones may rename files) */
async function readStatement(bytes: ArrayBuffer): Promise<OfxAccount[]> {
  const isPdf = new TextDecoder('latin1').decode(bytes.slice(0, 1024)).includes('%PDF-');
  return isPdf ? parseCreditMutuel(await readPdf(bytes)) : parseOfx(decodeOfx(bytes));
}

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const shortDay = (day: string) => format(parseISO(day), 'd MMM', { locale: fr });
const longDay = (day: string) => format(parseISO(day), 'd MMMM yyyy', { locale: fr });
const count = (n: number) => `${n} opération${n > 1 ? 's' : ''}`;
const accountName = (a: OfxAccount) => `${a.isCard ? 'Carte' : 'Compte'}${a.shortId ? ` •••${a.shortId}` : ''}`;

interface WalletData {
  walletId: number;
  existing: ExistingTransaction[];
  categories: Category[];
}

interface Preview {
  walletId: number;
  lines: ImportLine[];
  /** Latest manual balance adjustment of the wallet, when the statement goes back before it */
  adjustedOn: string | null;
}

interface Result {
  /** First and last day of the imported operations */
  first: string;
  last: string;
  imported: number;
  skipped: number;
  bank: { amount: number; date: string } | null;
  grigou: number | null;
}

type Edit = Partial<{ selected: boolean; description: string; categoryId: number; /** Picked on this very line */ ownCategory: boolean }>;

async function getJson(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

function LineRow({ line, edit, categories, onEdit, onCategory }: { line: ImportLine; edit: Edit; categories: Category[]; onEdit: (e: Edit) => void; onCategory: (id: number) => void }) {
  const selected = edit.selected ?? line.status === 'new';
  const description = edit.description ?? line.description;
  const name = description || line.bankLabel || 'opération';
  return (
    <li className={`flex items-start gap-1 py-2 pl-2 pr-4 sm:pl-3 sm:pr-5 ${selected ? '' : 'opacity-70'}`}>
      <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center sm:h-9 sm:w-9">
        <input type="checkbox" className="h-5 w-5 rounded border-line-strong sm:h-4 sm:w-4" checked={selected} onChange={(e) => onEdit({ selected: e.target.checked })} aria-label={`Importer ${name}`} />
      </label>
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_12rem_7rem]">
        <input
          type="text"
          value={description}
          maxLength={500}
          onChange={(e) => onEdit({ description: e.target.value })}
          className="field h-11 !border-transparent !bg-transparent !px-2 text-base font-medium hover:!border-line-strong focus:!border-accent sm:h-9 sm:text-sm"
          aria-label="Description"
          placeholder="Sans description"
        />
        <span className={`amount whitespace-nowrap text-right sm:order-2 ${line.type === 'income' ? 'text-positive' : 'text-fg'}`}>
          {line.type === 'income' ? '+' : '−'}{formatEUR(line.amount)}
        </span>
        <select
          value={edit.categoryId ?? line.categoryId ?? ''}
          onChange={(e) => onCategory(Number(e.target.value))}
          className="field col-span-2 h-11 !py-1 text-base sm:order-1 sm:col-span-1 sm:h-9 sm:text-sm"
          aria-label={`Catégorie de ${name}`}
        >
          {categories.filter((c) => c.type === line.type || c.type === 'both').map((c) => (
            <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
          ))}
        </select>
        <div className="col-span-full space-y-0.5 sm:order-3 px-2 text-xs text-fg-subtle empty:hidden">
          {line.match && (
            <p className={line.status === 'similar' ? 'font-medium text-fg' : ''}>
              {line.status === 'similar' ? 'Même montant dans Grigou' : 'Dans Grigou'} : {line.match.description || 'sans description'}, le {shortDay(line.match.date)}
            </p>
          )}
          {line.recurrence && (
            <p className="flex items-center gap-1"><Repeat className="h-3 w-3 shrink-0" aria-hidden />Récurrence prévue le {shortDay(line.recurrence)}</p>
          )}
          {line.bankLabel && line.bankLabel !== description && <p className="break-words">{line.bankLabel}</p>}
        </div>
      </div>
    </li>
  );
}

export default function ImportPage() {
  const { selectedWalletId, selectWallet, isInitialized } = useWallet();
  const [showWalletManager, setShowWalletManager] = useState(false);
  const [accounts, setAccounts] = useState<OfxAccount[] | null>(null);
  const [accountId, setAccountId] = useState('');
  const [data, setData] = useState<WalletData | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [from, setFrom] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const account = accounts?.find((a) => a.id === accountId) ?? null;

  const reset = () => {
    setAccounts(null);
    setPreview(null);
    setResult(null);
    setError('');
  };

  const readFile = async (file: File | undefined) => {
    if (!file || reading) return;
    reset();
    setReading(true);
    try {
      if (file.size > MAX_FILE_SIZE) throw new StatementError('Ce fichier est trop volumineux (10 Mo maximum).');
      const found = (await readStatement(await file.arrayBuffer())).filter((a) => a.transactions.length > 0);
      if (found.length === 0) throw new StatementError('Ce relevé ne contient aucune opération.');
      const usable = found.filter((a) => a.currency === 'EUR');
      if (usable.length === 0) throw new StatementError(`Ce relevé est en ${found[0].currency}. Grigou ne gère que les comptes en euros.`);
      setAccounts(usable);
      setAccountId(usable[0].id);
    } catch (e) {
      setError(e instanceof StatementError ? e.message : 'Impossible de lire ce fichier.');
    } finally {
      setReading(false);
    }
  };

  // Everything the wallet holds: needed to spot duplicates and to suggest categories
  const loadWallet = useCallback(async (walletId: number) => {
    try {
      const [existing, categories] = await Promise.all([
        getJson(`/api/transactions?walletId=${walletId}`),
        getJson('/api/categories'),
      ]);
      setData({ walletId, existing, categories });
    } catch {
      setError('Impossible de charger les transactions du portefeuille. Rechargez la page.');
    }
  }, []);

  useEffect(() => {
    if (accounts && selectedWalletId && data?.walletId !== selectedWalletId) loadWallet(selectedWalletId);
  }, [accounts, selectedWalletId, data, loadWallet]);

  useEffect(() => {
    if (!account || !data || data.walletId !== selectedWalletId) return;
    let stale = false;
    importRefs(account).then((refs) => {
      if (stale) return;
      const lines = buildLines(account.transactions, refs, data.existing, data.categories);
      const first = lines.reduce((min, l) => (l.date < min ? l.date : min), lines[0].date);
      const adjusted = lastAdjustment(data.existing, data.categories);
      const adjustedOn = adjusted && adjusted >= first ? adjusted : null;
      setPreview({ walletId: data.walletId, lines, adjustedOn });
      setEdits({});
      // Operations up to an adjustment are already in the balance: adding them would count them twice
      setFrom(adjustedOn ? format(addDays(parseISO(adjustedOn), 1), 'yyyy-MM-dd') : first);
    });
    return () => { stale = true; };
  }, [account, data, selectedWalletId]);

  const ready = preview && preview.walletId === selectedWalletId ? preview : null;

  const { visible, groups, chosen } = useMemo(() => {
    const visible = (ready?.lines ?? [])
      .filter((l) => !from || l.date >= from)
      .sort((a, b) => b.date.localeCompare(a.date));
    return {
      visible,
      groups: {
        similar: visible.filter((l) => l.status === 'similar'),
        new: visible.filter((l) => l.status === 'new'),
        present: visible.filter((l) => l.status === 'present'),
      },
      chosen: visible.filter((l) => edits[l.ref]?.selected ?? l.status === 'new'),
    };
  }, [ready, from, edits]);

  const editLine = (ref: string, e: Edit) => setEdits((all) => ({ ...all, [ref]: { ...all[ref], ...e } }));

  /** The category picked for an operation also goes to the others of the same name, unless they have their own. */
  const editCategory = (line: ImportLine, categoryId: number) => setEdits((all) => {
    const next = { ...all, [line.ref]: { ...all[line.ref], categoryId, ownCategory: true } };
    for (const l of preview?.lines ?? []) {
      if (l.ref === line.ref || l.type !== line.type || l.description !== line.description || !l.description || all[l.ref]?.ownCategory) continue;
      next[l.ref] = { ...all[l.ref], categoryId };
    }
    return next;
  });

  const submit = async () => {
    if (!ready || !account || chosen.length === 0) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/transactions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wallet_id: ready.walletId,
          transactions: chosen.map((l) => ({
            ref: l.ref,
            type: l.type,
            amount: l.amount,
            date: l.date,
            description: edits[l.ref]?.description ?? l.description,
            category_id: edits[l.ref]?.categoryId ?? l.categoryId,
          })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Erreur lors de l'import. Rien n'a été importé.");

      // The import is done: a failure here only hides the comparison
      const stats = account.balance
        ? await getJson(`/api/stats?walletId=${ready.walletId}&endDate=${account.balance.date}&includePredictions=false`).catch(() => null)
        : null;
      const days = chosen.map((l) => l.date).sort();
      setResult({ ...body, first: days[0], last: days[days.length - 1], bank: account.balance, grigou: stats?.cumulativeBalance ?? null });
      setData(null);
      setPreview(null);
      window.scrollTo(0, 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Une erreur est survenue');
    } finally {
      setSaving(false);
    }
  };

  const unclear = groups.new.filter((l) => {
    const id = edits[l.ref]?.categoryId ?? l.categoryId;
    return /^Autre (dépense|revenu)$/.test(data?.categories.find((c) => c.id === id)?.name ?? '');
  }).length;

  const renderLines = (lines: ImportLine[]) =>
    groupByDay(lines).map((group) => (
      <div key={group.key}>
        <h3 className="border-b border-line bg-surface-2 px-5 py-1.5 text-xs font-medium text-fg-muted">{dayTitle(group.day)}</h3>
        <ul className="divide-y divide-line border-b border-line">
          {group.items.map((l) => (
            <LineRow key={l.ref} line={l} edit={edits[l.ref] ?? {}} categories={data?.categories ?? []} onEdit={(e) => editLine(l.ref, e)} onCategory={(id) => editCategory(l, id)} />
          ))}
        </ul>
      </div>
    ));

  const gap = result?.bank && result.grigou !== null ? Math.round((result.grigou - result.bank.amount) * 100) / 100 : null;

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader
        actions={
          <WalletSelector selectedWalletId={selectedWalletId} onWalletChange={selectWallet} onManageWallets={() => setShowWalletManager(true)} />
        }
      />

      <main className="mx-auto max-w-4xl px-4 py-6 md:px-6 md:py-8">
        <div className="mb-6">
          <p className="eyebrow">Import</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg">Importer un relevé bancaire</h1>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-negative/30 bg-negative/10 px-3 py-2.5 text-sm text-negative" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </div>
        )}

        {isInitialized && !selectedWalletId ? (
          <div className="card px-5 py-14 text-center">
            <Wallet className="mx-auto mb-3 h-6 w-6 text-fg-subtle" aria-hidden />
            <p className="text-sm text-fg-muted">Créez d&apos;abord un portefeuille depuis le tableau de bord.</p>
          </div>
        ) : result ? (
          <div className="card p-6 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-positive" aria-hidden />
            <h2 className="text-lg font-semibold text-fg">{count(result.imported)} importée{result.imported > 1 ? 's' : ''}</h2>
            {result.skipped > 0 && <p className="mt-1 text-sm text-fg-muted">{count(result.skipped)} déjà importée{result.skipped > 1 ? 's' : ''} auparavant, laissée{result.skipped > 1 ? 's' : ''} de côté.</p>}
            {result.bank && gap !== null && (
              <div className="mx-auto mt-5 max-w-sm space-y-1.5 rounded-lg bg-surface-2 px-4 py-3 text-left text-sm">
                <p className="eyebrow mb-2">Solde au {longDay(result.bank.date)}</p>
                <div className="flex justify-between"><span className="text-fg-muted">À la banque</span><span className="amount">{formatEUR(result.bank.amount)}</span></div>
                <div className="flex justify-between"><span className="text-fg-muted">Dans Grigou</span><span className="amount">{formatEUR(result.grigou)}</span></div>
                <div className="flex justify-between border-t border-line pt-1.5 font-semibold">
                  <span>Écart</span>
                  <span className={`amount ${gap === 0 ? 'text-positive' : ''}`}>{gap === 0 ? 'Aucun' : formatEURSigned(gap)}</span>
                </div>
              </div>
            )}
            <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
              <button className="btn-secondary min-h-11 sm:min-h-0" onClick={reset}>Importer un autre relevé</button>
              {/* On the dates of the statement: the dashboard opens on the current month, often a later one */}
              <Link href={`/dashboard?du=${result.first}&au=${result.last}`} className="btn-primary min-h-11 sm:min-h-0">Voir ces opérations</Link>
            </div>
          </div>
        ) : !accounts ? (
          <>
            <div
              className={`card flex flex-col items-center border-2 border-dashed px-5 py-12 text-center transition-colors ${dragging ? '!border-accent bg-accent/5' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); readFile(e.dataTransfer.files[0]); }}
            >
              <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-accent/10 text-accent">
                <FileUp className="h-5 w-5" aria-hidden />
              </span>
              {/* No `accept`: phones do not know the .ofx type and would grey the file out */}
              <input ref={fileInput} type="file" className="sr-only" tabIndex={-1} aria-label="Relevé bancaire" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button className="btn-primary min-h-11" disabled={reading} onClick={() => fileInput.current?.click()}>
                {reading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {reading ? 'Lecture du relevé…' : 'Choisir un relevé'}
              </button>
              <p className="mt-2 text-xs text-fg-subtle">Fichier OFX, ou relevé PDF du Crédit Mutuel</p>
              <p className="mt-3 hidden text-sm text-fg-muted md:block">ou déposez-le ici</p>
              <p className="mt-4 max-w-md text-sm text-fg-muted">Vous vérifiez les opérations avant de les ajouter. Le fichier est lu sur votre appareil, il n&apos;est pas envoyé à Grigou.</p>
            </div>
            <section className="card mt-6 p-5 text-sm text-fg-muted">
              <h2 className="card-title mb-3">Où trouver ce fichier ?</h2>
              <dl className="space-y-3">
                <div>
                  <dt className="font-medium text-fg">Toutes les banques : fichier OFX</dt>
                  <dd>Sur le site web de votre banque (l&apos;application mobile le propose rarement), cherchez « Télécharger » ou « Exporter les opérations », puis le format OFX, parfois appelé Money.</dd>
                </div>
                <div>
                  <dt className="font-medium text-fg">Crédit Mutuel : relevé PDF</dt>
                  <dd>L&apos;extrait de compte mensuel convient aussi. Il est dans les documents de votre espace client, sur le site ou dans l&apos;application.</dd>
                </div>
              </dl>
            </section>
          </>
        ) : !ready ? (
          !error && <div className="flex justify-center py-20" role="status"><Loader2 className="h-6 w-6 animate-spin text-fg-subtle" aria-label="Chargement" /></div>
        ) : (
          <>
            <div className="card mb-6 p-5">
              <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
                <div>
                  {accounts.length > 1 ? (
                    <>
                      <label htmlFor="import-account" className="field-label">Compte du relevé</label>
                      <select id="import-account" className="field h-11 sm:h-10" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                        {accounts.map((a) => <option key={a.id} value={a.id}>{accountName(a)} · {count(a.transactions.length)}</option>)}
                      </select>
                    </>
                  ) : (
                    <>
                      <p className="field-label">Compte du relevé</p>
                      <p className="py-2 text-sm text-fg-muted">{accountName(accounts[0])} · {count(accounts[0].transactions.length)}</p>
                    </>
                  )}
                </div>
                <div>
                  <label htmlFor="import-from" className="field-label">À partir du</label>
                  <input id="import-from" type="date" className="field h-11 sm:h-10" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <button className="btn-secondary h-11 sm:h-10" onClick={reset}>Changer de fichier</button>
              </div>
              {ready.adjustedOn && (
                <p className="mt-4 text-sm text-fg-muted">
                  Vous avez ajusté le solde de ce portefeuille le {longDay(ready.adjustedOn)}. Les opérations jusqu&apos;à cette date sont déjà comprises dedans, elles sont donc masquées.
                </p>
              )}
            </div>

            {visible.length === 0 && <p className="card px-5 py-10 text-center text-sm text-fg-muted">Aucune opération à partir de cette date.</p>}

            {groups.similar.length > 0 && (
              <section className="card mb-6 overflow-hidden" aria-labelledby="similar-title">
                <div className="px-5 py-4">
                  <h2 id="similar-title" className="card-title">À vérifier ({groups.similar.length})</h2>
                  <p className="mt-1 text-sm text-fg-muted">Une transaction du même montant existe à quelques jours près. Cochez seulement celles qui manquent dans Grigou.</p>
                </div>
                <div className="border-t border-line">{renderLines(groups.similar)}</div>
              </section>
            )}

            {groups.new.length > 0 && (
              <section className="card mb-6 overflow-hidden" aria-labelledby="new-title">
                <div className="border-b border-line px-5 py-4">
                  <h2 id="new-title" className="card-title">Nouvelles opérations ({groups.new.length})</h2>
                  {unclear > 0 && (
                    <p className="mt-1 text-sm text-fg-muted">
                      {unclear} sans catégorie précise. Celle que vous choisissez s&apos;applique aussi aux autres opérations du même nom, et Grigou la reprendra au prochain relevé.
                    </p>
                  )}
                </div>
                {renderLines(groups.new)}
              </section>
            )}

            {groups.present.length > 0 && (
              <details className="card group/present mb-6 overflow-hidden">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-5 py-3 text-sm font-medium text-fg-muted hover:text-fg">
                  Déjà dans Grigou ({groups.present.length})
                  <ChevronDown className="h-4 w-4 transition-transform group-open/present:rotate-180" aria-hidden />
                </summary>
                <div className="border-t border-line">{renderLines(groups.present)}</div>
              </details>
            )}

            {visible.length > 0 && (
              <div className="sticky bottom-0 z-30 -mx-4 border-t border-line bg-surface px-4 py-3 md:mx-0 md:mb-4 md:rounded-xl md:border">
                <button className="btn-primary min-h-11 w-full" disabled={saving || chosen.length === 0} onClick={submit}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  {chosen.length === 0 ? 'Aucune opération cochée' : `Importer ${count(chosen.length)}`}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {showWalletManager && (
        <WalletManager
          onClose={() => setShowWalletManager(false)}
          onWalletsChanged={() => {
            // @ts-ignore
            if (window.refreshWalletSelector) window.refreshWalletSelector();
          }}
        />
      )}
    </div>
  );
}
