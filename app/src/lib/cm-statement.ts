// Crédit Mutuel PDF statements: the monthly « Relevé et informations bancaires ».
//
// A PDF only holds pieces of text and their position, so lines and columns are rebuilt
// from them. The statement gives the balance before and after its operations: if they do
// not add up to the cent, something was misread and the file is refused.
import { OfxAccount, OfxTransaction, StatementError, joinLabel, parseAmount, parseDate } from './ofx';

/** Piece of text on a page; `y` grows upwards, as in PDF files. */
export interface PdfText {
  text: string;
  x: number;
  y: number;
  width: number;
}

const DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const AMOUNT = /^\d{1,3}(?:\.\d{3})*,\d{2}$/;
const BALANCE = /SOLDE (CREDITEUR|DEBITEUR) AU (\d{2})\/(\d{2})\/(\d{4})/;

const UNREADABLE = "Ce relevé n'a pas pu être lu de façon sûre : le total des opérations ne correspond pas aux soldes. Rien n'a été importé.";

const cents = (amount: number) => Math.round(amount * 100);

/** Lines of a page, from top to bottom, each from left to right. */
function toLines(items: PdfText[]): PdfText[][] {
  const lines: PdfText[][] = [];
  for (const item of items.filter((i) => i.text.trim()).sort((a, b) => b.y - a.y)) {
    const line = lines[lines.length - 1];
    if (line && line[0].y - item.y < 2) line.push(item);
    else lines.push([item]);
  }
  return lines.map((line) => line.sort((a, b) => a.x - b.x));
}

const textOf = (items: PdfText[]) => items.map((i) => i.text.trim()).join(' ').replace(/\s+/g, ' ');

interface Open {
  account: OfxAccount;
  /** Balance worked out so far, in cents */
  total: number;
}

export function parseCreditMutuel(pages: PdfText[][]): OfxAccount[] {
  const accounts: OfxAccount[] = [];
  let number = '';
  let open: Open | null = null;

  for (const page of pages) {
    let creditFrom: number | null = null; // left edge of the « Crédit » column
    // Operation whose second line may follow
    let last: { t: OfxTransaction; x: number; y: number } | null = null;

    for (const line of toLines(page)) {
      const text = textOf(line);

      const heading = /N° ?(\d{8,}) en euros/i.exec(text);
      if (heading) number = heading[1];
      const credit = line.find((i) => /^Crédit EUROS$/i.test(i.text.trim()));
      if (credit) {
        creditFrom = credit.x;
        continue;
      }

      const end = line[line.length - 1];
      const hasAmount = AMOUNT.test(end.text.trim());
      const amount = hasAmount ? parseAmount(end.text) : NaN;

      const balance = BALANCE.exec(text);
      if (balance) {
        if (!hasAmount || !number) throw new StatementError(UNREADABLE);
        const signed: number = balance[1] === 'DEBITEUR' ? -amount : amount;
        const date = parseDate(`${balance[4]}${balance[3]}${balance[2]}`);
        last = null;
        if (!open) {
          open = {
            account: { id: `CM|${number}`, shortId: number.slice(-4), isCard: false, currency: 'EUR', balance: null, transactions: [] },
            total: cents(signed),
          };
        } else {
          if (open.total !== cents(signed)) throw new StatementError(UNREADABLE);
          open.account.balance = { amount: signed, date };
          accounts.push(open.account);
          open = null;
        }
        continue;
      }
      if (!open) continue; // other tables of the statement: savings, loans, fees to come

      const day = DATE.exec(line[0].text.trim());
      if (day && line.length >= 4 && DATE.test(line[1].text.trim()) && hasAmount) {
        const date = parseDate(`${day[3]}${day[2]}${day[1]}`);
        if (!date || creditFrom === null) throw new StatementError(UNREADABLE);
        const type = end.x + end.width > creditFrom ? 'income' : 'outcome';
        open.total += type === 'income' ? cents(amount) : -cents(amount);
        const label = textOf(line.slice(2, -1));
        const t: OfxTransaction = { fitid: '', date, type, amount, label, memo: '' };
        open.account.transactions.push(t);
        last = { t, x: line[2].x, y: line[0].y };
      } else if (last && Math.abs(line[0].x - last.x) < 2 && last.y - line[0].y < 15) {
        // Further lines of the operation, right below its label
        last.t.memo = `${last.t.memo} ${text}`.trim();
        last.t.label = joinLabel(last.t.label, text);
        last.y = line[0].y;
      } else {
        last = null;
      }
    }
  }

  if (open) throw new StatementError(UNREADABLE);
  if (accounts.length === 0) {
    throw new StatementError("Ce PDF n'est pas un relevé de compte du Crédit Mutuel. Pour une autre banque, téléchargez vos opérations au format OFX.");
  }
  return accounts;
}
