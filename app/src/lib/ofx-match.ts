// Compares a bank statement with what the wallet already holds: finds duplicates,
// links recurrences, and suggests a description and a category from past entries.
import { addDays, differenceInCalendarDays, parseISO } from 'date-fns';
import { OfxAccount, OfxTransaction, parseDate } from './ofx';
import { occurrencesBetween, toDay, ymd } from './recurrence';

/** The bank often books an operation a few days after the day it was entered for. */
const WINDOW_DAYS = 5;

export interface ExistingTransaction {
  id: number;
  type: 'income' | 'outcome';
  amount: number;
  description: string | null;
  category_id: number | null;
  date: string;
  is_recurring?: boolean;
  recurrence_type?: string | null;
  recurrence_end_date?: string | null;
  import_ref?: string | null;
}

interface CategoryLike {
  id: number;
  name: string;
  type: 'income' | 'outcome' | 'both';
}

export interface ImportLine {
  ref: string;
  date: string;
  type: 'income' | 'outcome';
  amount: number;
  /** Text given by the bank */
  bankLabel: string;
  description: string;
  categoryId: number | null;
  /** new: to import; similar: same amount a few days apart; present: already in the wallet */
  status: 'new' | 'similar' | 'present';
  /** The transaction it duplicates, or seems to */
  match: { description: string | null; date: string } | null;
  /** Date of the recurrence this operation corresponds to */
  recurrence: string | null;
}

/**
 * Fingerprint of each operation, the same from one export to the next. It holds more than
 * the bank's identifier, which some banks leave empty or repeat; identical operations are numbered.
 */
export async function importRefs(account: Pick<OfxAccount, 'id' | 'transactions'>): Promise<string[]> {
  const seen = new Map<string, number>();
  return Promise.all(account.transactions.map(async (t) => {
    const key = [account.id, t.fitid || t.label, t.date, t.type, t.amount.toFixed(2)].join('|');
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${key}|${n}`));
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  }));
}

/** Words that describe the payment, not who was paid. */
const NOISE = new Set([
  'paiement', 'achat', 'carte', 'cb', 'psc', 'mob', 'vir', 'virement', 'virt', 'inst', 'instantane', 'sepa', 'prlv', 'prelevement',
  'retrait', 'dab', 'cheque', 'recu', 'de', 'du', 'des', 'la', 'le', 'les', 'a', 'et', 'en', 'au', 'par', 'pour', 'sur', 'eur', 'euros', 'mensuel',
]);

const words = (text: string): string[] =>
  text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !NOISE.has(w) && !/\d/.test(w));

const CARD_PAYMENT = /^(?:PAIEMENT|ACHAT)\s+(?:CB|PSC|MOB|CARTE)\b/i;

/**
 * Text shown for a new operation: "PRLV SEPA EDF" → "EDF". Card payments often come as
 * "PAIEMENT CB 1912 PARIS" + "DELIVEROO CARTE 1234": the shop is on the second line.
 */
export function cleanLabel({ label, memo }: Pick<OfxTransaction, 'label' | 'memo'>): string {
  const cleaned = (memo && CARD_PAYMENT.test(label) ? memo : label)
    .replace(/^\s*(?:PAIEMENT|ACHAT)\s+(?:CB|PSC|MOB|CARTE)\b(?:\s+\d{4}\b|\s+\d{2}\/\d{2}(?:\/\d{2,4})?)?/i, '')
    .replace(/\bCARTE\s+[\dX*]{4,}\b/gi, '')
    .replace(/^\s*(?:PRLV|PRELEVEMENT|VIR(?:EMENT)?)\s+(?:SEPA|INST(?:ANTANE)?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || label;
}

/** Day of a card payment, written as ddMM in "PAIEMENT CB 3110 PARIS": up to a week before it is booked. */
export function purchaseDay(label: string, booked: string): string | null {
  const m = /^(?:PAIEMENT|ACHAT|RETRAIT)\s+(?:CB|PSC|MOB|CARTE|DAB)\s+(\d{2})\/?(\d{2})\b/i.exec(label);
  if (!m) return null;
  const year = Number(booked.slice(0, 4));
  for (const y of [year, year - 1]) {
    const day = parseDate(`${y}${m[2]}${m[1]}`);
    if (!day) continue;
    const gap = differenceInCalendarDays(parseISO(booked), parseISO(day));
    if (gap >= 0 && gap <= 31) return day;
  }
  return null;
}

/**
 * Common French merchants, for wallets without history, tried in order. Names of system categories.
 * Matched on the bank's text without accents, digits nor the words of NOISE.
 */
const EXPENSES: [RegExp, string][] = [
  [/\b(assurances?|maif|macif|matmut|groupama)\b/, 'Factures'],
  [/\b(brico leclerc|leroy merlin|castorama|bricomarche|brico depot|electro depot|action(?! logement)|gifi|centrakor)\b/, 'Shopping'],
  [/\b(relais total|total access|totalenergies|esso|shell|petro|station service|avia)\b/, 'Transport'],
  [/\b(carrefour|crf|leclerc|auchan|lidl|aldi|intermarche|monoprix|franprix|casino|super u|hyper u|picard|biocoop|naturalia|cora|netto|supermarches?|alimentation|alim|boissons|bofrost|thiriet|boucherie|epicerie|primeur)\b/, 'Alimentation'],
  [/\b(deliveroo|uber eats|ubereats|mcdonald s|mcdonalds|burger king|kfc|restaurant|boulangerie|brasserie|pizzeria)\b/, 'Restaurant'],
  [/\b(sncf|ratp|navigo|uber|blablacar|parking|autoroutes?|vinci|sanef|aprr|garage|norauto|feu vert|speedy|oscaro|auto diagnostic|controle technique|bip ?and ?go|pneus?|\w*tyres\w*)\b/, 'Transport'],
  [/\b(loyer|foncia|syndic)\b/, 'Logement'],
  [/\b(edf|engie|veolia|antargaz|orange|sfr|bouygues|free|sosh|ftth|finances publiques|impots?|cotis|cotisation|eurocompte)\b/, 'Factures'],
  [/\b(pharmacie|docteur?|dr|dentiste|opticien|laboratoire|mutuelle|cpam)\b/, 'Santé'],
  [/\b(netflix|spotify|deezer|disney|prime|icloud|canal|audible)\b/, 'Abonnements'],
  [/\b(amazon|fnac|darty|zara|decathlon|ikea|zalando|vinted|paypal|cdiscount)\b/, 'Shopping'],
  [/\b(fdj|cinema|republicain lorrain?)\b/, 'Loisirs'],
];

const INCOME: [RegExp, string][] = [
  [/\b(salaire|paie)\b/, 'Salaire'],
  [/\b(caf|france travail|pole emploi)\b/, 'Allocations'],
  [/\b(cpam|mutuelle|prestations sante)\b/, 'Remboursement'],
];

export function buildLines(
  transactions: OfxTransaction[],
  refs: string[],
  existing: ExistingTransaction[],
  categories: CategoryLike[],
): ImportLine[] {
  const adjustment = categories.find((c) => c.name === 'Ajustement')?.id;
  const rows = existing.map((t) => ({
    t,
    day: ymd(toDay(t.date)),
    cents: Math.round(Number(t.amount) * 100),
    words: words(t.description ?? ''),
  }));
  const usable = (id: number | null) => categories.some((c) => c.id === id);

  const purchaseDays = transactions.map((t) => purchaseDay(t.label, t.date));

  // 1. Same fingerprint: imported before
  const byRef = new Map(rows.filter((r) => r.t.import_ref).map((r) => [r.t.import_ref!, r]));
  const matches = new Map<number, (typeof rows)[number]>();
  refs.forEach((ref, i) => {
    const row = byRef.get(ref);
    if (row) matches.set(i, row);
  });

  // 2. Same amount around the same day. Each existing row stands for one operation only,
  //    closest dates first: two identical purchases are not mistaken for one.
  const used = new Set(Array.from(matches.values(), (r) => r.t.id));
  const pairs: { i: number; row: (typeof rows)[number]; gap: number }[] = [];
  transactions.forEach((t, i) => {
    if (matches.has(i)) return;
    const bought = purchaseDays[i];
    for (const row of rows) {
      if (used.has(row.t.id) || row.t.type !== t.type || row.cents !== Math.round(t.amount * 100)) continue;
      if (row.t.category_id != null && row.t.category_id === adjustment) continue;
      const away = (day: string) => Math.abs(differenceInCalendarDays(parseISO(row.day), parseISO(day)));
      // Entered by hand: on the day of the purchase or of the debit. Imported: always the bank's date
      const gap = bought && !row.t.import_ref ? Math.min(away(t.date), away(bought)) : away(t.date);
      if (gap <= (row.t.import_ref ? 0 : WINDOW_DAYS)) pairs.push({ i, row, gap });
    }
  });
  pairs.sort((a, b) => a.gap - b.gap);
  for (const { i, row } of pairs) {
    if (matches.has(i) || used.has(row.t.id)) continue;
    matches.set(i, row);
    used.add(row.t.id);
  }

  // Past entries used for suggestions, latest first
  const history = rows
    .filter((r) => r.words.join('').length >= 3 && r.t.category_id !== adjustment && usable(r.t.category_id))
    .sort((a, b) => b.day.localeCompare(a.day));

  const taken = new Set<string>(); // recurrence dates already linked to an operation

  return transactions.map((t, i) => {
    const match = matches.get(i);
    const cents = Math.round(t.amount * 100);
    const labelWords = words(t.label);
    const labelSet = new Set(labelWords);

    // A recurrence only counts once its operation is entered: it gives the text, not a reason to skip
    let recurring: { row: (typeof rows)[number]; date: string } | null = null;
    if (!match) {
      const day = parseISO(t.date);
      for (const row of rows) {
        if (!row.t.is_recurring || row.t.type !== t.type || row.cents !== cents) continue;
        const date = occurrencesBetween(row.t.date, row.t.recurrence_type || 'monthly', addDays(day, -WINDOW_DAYS), addDays(day, WINDOW_DAYS), row.t.recurrence_end_date)
          .map(ymd)
          .find((d) => d !== row.day && !taken.has(`${row.t.id}|${d}`));
        if (date) {
          recurring = { row, date };
          taken.add(`${row.t.id}|${date}`);
          break;
        }
      }
    }

    // Most specific past description whose words are all in the bank's text
    let past: (typeof rows)[number] | null = null;
    for (const row of history) {
      if (row.t.type !== t.type || !row.words.every((w) => labelSet.has(w))) continue;
      if (!past || row.words.length > past.words.length) past = row;
    }

    const source = recurring?.row ?? past;
    const merchant = (t.type === 'income' ? INCOME : EXPENSES).find(([pattern]) => pattern.test(labelWords.join(' ')))?.[1];
    const byName = (name: string | undefined) => categories.find((c) => c.name === name && (c.type === t.type || c.type === 'both'))?.id;
    const other = byName(t.type === 'income' ? 'Autre revenu' : 'Autre dépense') ?? null;
    const known = source && usable(source.t.category_id) ? source.t.category_id : null;
    // "Autre…" on a past entry says nothing: a known merchant is a better guess
    const categoryId = (known !== other ? known : null) ?? byName(merchant) ?? other;

    const present = match && (match.t.import_ref || match.day === t.date || match.day === purchaseDays[i]);
    return {
      ref: refs[i],
      date: t.date,
      type: t.type,
      amount: t.amount,
      bankLabel: t.label,
      description: source?.t.description || cleanLabel(t),
      categoryId,
      status: present ? 'present' : match ? 'similar' : 'new',
      match: match ? { description: match.t.description, date: match.day } : null,
      recurrence: recurring?.date ?? null,
    };
  });
}

/** Day of the latest manual balance adjustment: older operations are already part of it. */
export function lastAdjustment(existing: ExistingTransaction[], categories: CategoryLike[]): string | null {
  const id = categories.find((c) => c.name === 'Ajustement')?.id;
  const days = existing.filter((t) => id !== undefined && t.category_id === id).map((t) => ymd(toDay(t.date)));
  return days.sort().pop() ?? null;
}
