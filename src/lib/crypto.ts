import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { CompactEncrypt, compactDecrypt } from 'jose';
import { env } from './env';

export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const keyed = (v: string) => createHmac('sha256', env.secret).update(v).digest('hex');
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(sha256(a)), y = Buffer.from(sha256(b));
  return timingSafeEqual(x, y);
};

const key = () => new Uint8Array(hkdfSync('sha256', env.secret, 'gatosena', 'seal-v1', 32));
/** Cifra autenticada (JWE A256GCM, biblioteca jose). */
export const seal = (v: string) =>
  new CompactEncrypt(new TextEncoder().encode(v)).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).encrypt(key());
export const unseal = async (v: string) => new TextDecoder().decode((await compactDecrypt(v, key())).plaintext);
