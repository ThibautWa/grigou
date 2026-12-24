// Encryption of personal data at rest: AES-256-GCM, with a key kept outside the database.
// Stealing the database, or a backup of it, is not enough to read what is encrypted here.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'crypto';
import { readFileSync } from 'fs';

/** Start of every encrypted value. The number changes if the key or the algorithm does. */
export const PREFIX = 'enc:v1:';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** Values are padded to a multiple of this size: their length says little about them. */
const BLOCK = 16;

let keys: { encryption: Buffer; index: Buffer } | null = null;

function masterKey(): string {
  if (process.env.DATA_KEY_FILE) return readFileSync(process.env.DATA_KEY_FILE, 'utf8').trim();
  if (process.env.DATA_KEY) return process.env.DATA_KEY.trim();
  // `npm run dev` works without any setup. Never in production.
  if (process.env.NODE_ENV !== 'production') return '0'.repeat(64);
  throw new Error('DATA_KEY_FILE is not set: personal data cannot be read or written');
}

function getKeys() {
  if (!keys) {
    const hex = masterKey();
    if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('The data key must be 64 hexadecimal characters (openssl rand -hex 32)');
    const derive = (use: string) => Buffer.from(hkdfSync('sha256', Buffer.from(hex, 'hex'), '', `grigou:${use}`, 32));
    keys = { encryption: derive('encryption'), index: derive('index') };
  }
  return keys;
}

export const isEncrypted = (value: unknown): value is string => typeof value === 'string' && value.startsWith(PREFIX);

export function encrypt(value: string): string;
export function encrypt(value: string | null | undefined): string | null;
export function encrypt(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = Buffer.from(value, 'utf8');
  // 0x80 then zeros up to the next block
  const padded = Buffer.alloc((Math.floor(text.length / BLOCK) + 1) * BLOCK);
  text.copy(padded);
  padded[text.length] = 0x80;
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', getKeys().encryption, nonce);
  const body = Buffer.concat([cipher.update(padded), cipher.final()]);
  return PREFIX + Buffer.concat([nonce, body, cipher.getAuthTag()]).toString('base64');
}

/** Throws if the value was altered, or encrypted with another key. */
export function decrypt(value: string): string {
  const data = Buffer.from(value.slice(PREFIX.length), 'base64');
  if (data.length < NONCE_BYTES + BLOCK + TAG_BYTES) throw new Error('Encrypted value is truncated');
  const decipher = createDecipheriv('aes-256-gcm', getKeys().encryption, data.subarray(0, NONCE_BYTES), { authTagLength: TAG_BYTES });
  decipher.setAuthTag(data.subarray(-TAG_BYTES));
  const padded = Buffer.concat([decipher.update(data.subarray(NONCE_BYTES, -TAG_BYTES)), decipher.final()]);
  return padded.subarray(0, padded.lastIndexOf(0x80)).toString('utf8');
}

/** Same input, same result, and useless without the key: finds a value without storing it. */
const fingerprint = (use: string, value: string) => createHmac('sha256', getKeys().index).update(`${use}:${value}`).digest('hex');

/** What users are looked up by, their e-mail being encrypted. */
export const emailIndex = (email: string) => fingerprint('email', email.toLowerCase().trim());

/** Start of a bank operation's fingerprint once protected by the key. */
export const REF_PREFIX = 'h1:';
export const importIndex = (ref: string) => REF_PREFIX + fingerprint('import', ref);
