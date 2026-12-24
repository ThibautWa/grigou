// OFX bank statement parser (runs in the browser: the file never leaves the device).
//
// Banks export either OFX 1 (SGML: values without closing tags, often windows-1252)
// or OFX 2 (XML). Only the few fields we need are read, so one tolerant reader
// covers both.

export interface OfxTransaction {
  /** Identifier given by the bank. Not always present, unique or stable. */
  fitid: string;
  /** 'yyyy-MM-dd' */
  date: string;
  type: 'income' | 'outcome';
  /** Always positive */
  amount: number;
  label: string;
  /** Second line of the operation, '' when it only repeats the first */
  memo: string;
}

export interface OfxAccount {
  /** Bank and account number, only used to tell accounts apart */
  id: string;
  /** Last 4 characters of the account number */
  shortId: string;
  isCard: boolean;
  currency: string;
  /** Balance announced by the bank */
  balance: { amount: number; date: string } | null;
  transactions: OfxTransaction[];
}

/** Problem with the file, worded for the user. */
export class StatementError extends Error {}

/** UTF-8 when the bytes are valid UTF-8, windows-1252 otherwise (headers are often wrong). */
export function decodeOfx(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function unescape(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** Value of the first `tag` in `block`: up to the next tag or the end of the line. */
function field(block: string, tag: string): string {
  const m = new RegExp(`<${tag}>[ \\t]*([^<\\r\\n]*)`, 'i').exec(block);
  return m ? unescape(m[1]).replace(/\s+/g, ' ').trim() : '';
}

/** "-12.50", "-12,50", "1 234,56", "1.234,56", "1,234.56" → number (NaN if unreadable) */
export function parseAmount(raw: string): number {
  let s = raw.replace(/[\s\u00a0\u202f]/g, '');
  const decimal = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (decimal >= 0) s = `${s.slice(0, decimal).replace(/[.,]/g, '')}.${s.slice(decimal + 1)}`;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}

/** "20261219", "20261219120000.000[+1:CET]" → "2026-12-19" ('' if unreadable) */
export function parseDate(raw: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(raw);
  if (!m) return '';
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(date) ? date : '';
}

/** Banks cut NAME short and often repeat it in MEMO: keep the fuller text once. */
export function joinLabel(name: string, memo: string): string {
  const a = name.toLowerCase();
  const b = memo.toLowerCase();
  if (!memo || a.includes(b)) return name;
  if (b.includes(a)) return memo;
  return `${name} ${memo}`;
}

export function parseOfx(text: string): OfxAccount[] {
  if (!/<OFX>/i.test(text)) {
    throw new StatementError("Ce fichier n'est pas un relevé OFX. Choisissez le format « OFX » ou « Money » sur le site de votre banque, ou un relevé PDF du Crédit Mutuel.");
  }

  const accounts = new Map<string, OfxAccount>();
  // One section per account: STMTRS (bank account) or CCSTMTRS (card)
  for (const section of text.split(/<(?=(?:CC)?STMTRS>)/i).slice(1)) {
    const isCard = /^CC/i.test(section);
    const [head] = section.split(/<BANKTRANLIST>/i);
    const number = field(head, 'ACCTID');
    const id = [field(head, 'BANKID'), field(head, 'BRANCHID'), number].join('|');
    const ledger = section.split(/<LEDGERBAL>/i)[1] ?? '';
    const balance = parseAmount(field(ledger, 'BALAMT'));
    const balanceDate = parseDate(field(ledger, 'DTASOF'));

    let account = accounts.get(id);
    if (!account) {
      account = {
        id,
        shortId: number.slice(-4),
        isCard,
        currency: (field(head, 'CURDEF') || 'EUR').toUpperCase(),
        balance: null,
        transactions: [],
      };
      accounts.set(id, account);
    }
    if (Number.isFinite(balance) && balanceDate) account.balance = { amount: balance, date: balanceDate };

    for (const chunk of section.split(/<STMTTRN>/i).slice(1)) {
      const block = chunk.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<LEDGERBAL>/i)[0];
      const amount = parseAmount(field(block, 'TRNAMT'));
      const date = parseDate(field(block, 'DTPOSTED'));
      // Never skip silently: a missing line would go unnoticed
      if (!Number.isFinite(amount) || !date) {
        throw new StatementError('Une opération du fichier est illisible (date ou montant). Rien n\'a été importé.');
      }
      if (amount === 0) continue; // information lines
      const name = field(block, 'NAME');
      const memo = field(block, 'MEMO');
      const label = joinLabel(name, memo);
      account.transactions.push({
        fitid: field(block, 'FITID'),
        date,
        type: amount > 0 ? 'income' : 'outcome',
        amount: Math.abs(Math.round(amount * 100)) / 100,
        label,
        memo: label === name || label === memo ? '' : memo,
      });
    }
  }
  return Array.from(accounts.values());
}
