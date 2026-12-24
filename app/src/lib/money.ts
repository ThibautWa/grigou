// Amounts are encrypted in the database, which can no longer add them up: sums are made here,
// in whole cents so that they are exact.
import { encrypt } from '@/lib/crypto';

export const toCents = (amount: string | number) => Math.round(Number(amount) * 100);

/** Rounded to the cent, halves away from zero, as numeric(…, 2) did. */
function toMoney(value: string | number, max: number): string {
  const n = Number(value);
  const cents = Math.sign(n) * Math.round(Number(`${Math.abs(n)}e2`));
  if (!Number.isFinite(cents) || Math.abs(cents) > max) throw new RangeError('Amount out of range');
  return (cents / 100).toFixed(2);
}

/** A transaction's amount, ready to be stored. Always positive: the type says which way it goes. */
export function encryptAmount(amount: string | number): string {
  const money = toMoney(amount, 99_999_999_99);
  if (Number(money) <= 0) throw new RangeError('Amount must be positive');
  return encrypt(money);
}

/** A wallet's initial balance, ready to be stored. */
export const encryptBalance = (balance: string | number) => encrypt(toMoney(balance, 999_999_999_999_999));

export interface Movement {
  type: 'income' | 'outcome';
  amount: string | number;
}

export function totals(rows: Movement[]): { income: number; outcome: number; net: number } {
  let income = 0;
  let outcome = 0;
  for (const row of rows) {
    if (row.type === 'income') income += toCents(row.amount);
    else outcome += toCents(row.amount);
  }
  return { income: income / 100, outcome: outcome / 100, net: (income - outcome) / 100 };
}

export const addMoney = (...amounts: (string | number)[]) => amounts.reduce<number>((sum, a) => sum + toCents(a), 0) / 100;
