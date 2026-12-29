import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/lib/generated/fonts.ts', import.meta.url), 'utf8');
export function fontSource(name) {
  const b = Buffer.from(src.match(new RegExp(`${name} = '([^']+)'`))[1], 'base64');
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
