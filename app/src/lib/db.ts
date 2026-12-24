import { Pool, types } from 'pg';
import { decrypt, isEncrypted } from '@/lib/crypto';

const TEXT = 25;
const VARCHAR = 1043;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Encrypted values are decrypted as they are read, whatever the query calls them.
  // Writing is explicit: see encrypt() in lib/crypto.ts.
  types: {
    getTypeParser: ((oid: number, format?: any) => {
      const parse = types.getTypeParser(oid, format);
      if ((oid !== TEXT && oid !== VARCHAR) || format === 'binary') return parse;
      return (value: string) => (isEncrypted(value) ? decrypt(value) : parse(value as any));
    }) as typeof types.getTypeParser,
  },
});

export default pool;

export interface Transaction {
  id: number;
  type: 'income' | 'outcome';
  amount: number;
  description: string;
  category: string | null;
  date: string;
  created_at: Date;
  updated_at: Date;
}
