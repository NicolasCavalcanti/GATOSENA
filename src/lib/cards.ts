import { Resvg } from '@resvg/resvg-js';
import * as ot from 'opentype.js';
import { db } from './db';
import { env } from './env';
import { ApiError } from './errors';
import { INTER_600, INTER_700, SORA_700 } from './generated/fonts';
import { LETTERING, MASCOTE, TREVO } from './generated/brand';
import { track } from './metrics';
import { pad } from './numbers';
import { brDate } from './time';

export const FORMATS = { story: [1080, 1920], portrait: [1080, 1350], preview: [1200, 630] } as const;
export type CardFormat = keyof typeof FORMATS;
export interface CardData { draw: { number: number; date: string }; numberCount: number; numbers: number[] }

const parse: (b: ArrayBuffer) => any = (ot as any).parse ?? (ot as any).default.parse;
const load = (b64: string) => { const b = Buffer.from(b64, 'base64'); return parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
let fonts: Record<'sora' | 'inter' | 'num', any> | undefined;
const F = () => (fonts ??= { sora: load(SORA_700), inter: load(INTER_600), num: load(INTER_700) });

const ESM = '#0B5D3B', PROF = '#123528', OURO = '#D7A83D', CREME = '#FFF8E5';
type Anchor = 'start' | 'middle';
const text = (f: 'sora' | 'inter' | 'num', s: string, x: number, y: number, size: number, fill: string, anchor: Anchor = 'middle') => {
  const font = F()[f], w = font.getAdvanceWidth(s, size);
  return `<path fill="${fill}" d="${font.getPath(s, anchor === 'middle' ? x - w / 2 : x, y, size).toPathData(1)}"/>`;
};
const place = (o: { w: number; h: number; body: string }, x: number, y: number, h: number) => `<g transform="translate(${x} ${y}) scale(${h / o.h})">${o.body}</g>`;
const clover = (x: number, y: number, s: number, r: number, o = 0.55) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" opacity="${o}">${TREVO}</g>`;

/** Distribui as dezenas em linhas equilibradas dentro da área. */
function grid(numbers: number[], cols: number, cx: number, top: number, maxW: number, maxH: number, maxR: number) {
  const rows = Math.ceil(numbers.length / cols), gap = 0.26;
  const r = Math.min(maxR, maxW / (cols * 2 + (cols - 1) * gap * 2), maxH / (rows * 2 + (rows - 1) * gap * 2));
  const step = r * 2 * (1 + gap), used = rows * 2 * r + (rows - 1) * gap * 2 * r, y0 = top + (maxH - used) / 2 + r;
  const base = Math.floor(numbers.length / rows), extra = numbers.length % rows;
  let i = 0, out = '';
  for (let row = 0; row < rows; row++) {
    const n = base + (row < extra ? 1 : 0);
    for (let c = 0; c < n; c++, i++) {
      const x = cx + (c - (n - 1) / 2) * step, y = y0 + row * step;
      out += `<circle cx="${x}" cy="${y}" r="${r}" fill="${CREME}" stroke="${OURO}" stroke-width="${r * 0.07}"/>${text('num', pad(numbers[i]!), x, y + r * 0.345, r * 0.95, PROF)}`;
    }
  }
  return out;
}

export function cardSvg(d: CardData, format: CardFormat, o: { host?: string; fictitious?: boolean } = {}) {
  const [W, H] = FORMATS[format], n = d.numbers.length;
  const facts = `Concurso ${d.draw.number} · ${brDate(d.draw.date)}`, count = `${d.numberCount} dezenas`;
  const note = 'Simulação. Não registra aposta nem garante acerto.', tag = 'Vai que é o seu dia.';
  let b = `<rect width="${W}" height="${H}" fill="${ESM}"/>`;
  const wave = (y: number) => `<path fill="${PROF}" d="M0 ${y}C${W * 0.3} ${y + 90} ${W * 0.65} ${y - 70} ${W} ${y + 50}V${H}H0Z"/><path fill="${OURO}" d="M0 ${y}C${W * 0.3} ${y + 90} ${W * 0.65} ${y - 70} ${W} ${y + 50}V${y + 60}C${W * 0.65} ${y - 58} ${W * 0.3} ${y + 104} 0 ${y + 14}Z"/>`;
  const pill = (x: number, y: number, size: number) => {
    const s = 'Simulação da Mega-Sena', w = F().inter.getAdvanceWidth(s, size) + size * 1.8;
    return `<rect x="${x - w / 2}" y="${y - size * 1.25}" width="${w}" height="${size * 1.9}" rx="${size}" fill="${OURO}"/>${text('inter', s, x, y + size * 0.06, size, PROF)}`;
  };
  if (format === 'preview') {
    const cx = 780, lh = 74;
    b += wave(500) + clover(1130, 80, 0.85, 12) + place(MASCOTE, 34, 118, 470);
    b += place(LETTERING, 34, 30, lh) + text('sora', 'Minha combinação', cx, 88, 46, CREME) + pill(cx, 144, 25) + text('inter', `${facts} · ${count}`, cx, 204, 28, CREME);
    b += grid(d.numbers, n <= 6 ? 6 : n <= 10 ? 5 : n <= 12 ? 6 : n <= 15 ? 5 : n <= 18 ? 6 : 7, cx, 226, 730, 268, 62);
    b += text('inter', [tag, o.host].filter(Boolean).join('  '), cx, 566, 28, CREME) + text('inter', note, cx, 604, 23, CREME);
  } else {
    const story = format === 'story', cx = W / 2, y = story ? 230 : 76, lh = story ? 128 : 96, lw = (LETTERING.w * lh) / LETTERING.h;
    const wy = story ? 1390 : 1000;
    b += wave(wy) + clover(W - 110, story ? 170 : 96, story ? 1.25 : 1, 14) + clover(96, story ? 560 : 330, 0.8, -18, 0.4);
    b += place(LETTERING, cx - lw / 2, y, lh);
    const t = y + lh + (story ? 110 : 78);
    b += text('sora', 'Minha combinação', cx, t, story ? 74 : 62, CREME) + pill(cx, t + (story ? 84 : 70), story ? 36 : 32);
    b += text('inter', facts, cx, t + (story ? 172 : 140), story ? 44 : 38, CREME) + text('inter', count, cx, t + (story ? 230 : 188), story ? 38 : 34, CREME);
    const top = t + (story ? 268 : 212);
    b += grid(d.numbers, n <= 6 ? 3 : n <= 9 ? 3 : n <= 12 ? 4 : 5, cx, top, W - 200, wy - top - (story ? 30 : 26), story ? 118 : 98);
    const mh = story ? 350 : 270, mx = 70, my = wy + (story ? 24 : 36), tx = mx + (MASCOTE.w * mh) / MASCOTE.h + 44;
    b += place(MASCOTE, mx, my, mh);
    b += text('sora', tag, tx, my + mh * (story ? 0.52 : 0.42), story ? 56 : 52, CREME, 'start');
    if (o.host) b += text('inter', o.host, tx, my + mh * (story ? 0.52 : 0.42) + (story ? 66 : 58), story ? 40 : 36, OURO, 'start');
    b += story ? text('inter', note, cx, 1806, 34, CREME) : text('inter', note, tx, my + mh - 14, 29, CREME, 'start');
  }
  if (o.fictitious) b += `<rect y="0" width="${W}" height="${format === 'preview' ? 26 : 56}" fill="${OURO}"/>${text('inter', 'AMBIENTE DE TESTE: NÚMEROS FICTÍCIOS', W / 2, format === 'preview' ? 20 : 39, format === 'preview' ? 18 : 30, PROF)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${b}</svg>`;
}
export const renderCard = (d: CardData, f: CardFormat, o?: Parameters<typeof cardSvg>[2]) =>
  new Resvg(cardSvg(d, f, o), { font: { loadSystemFonts: false } }).render().asPng();

/** O domínio só entra no card quando o endereço definitivo está configurado em produção. */
const options = () => ({ host: env.isProduction ? new URL(env.siteUrl).host : undefined, fictitious: env.testDouble });

export async function cachedCard(owner: { executionId: string } | { shareId: string }, data: CardData, format: CardFormat): Promise<Uint8Array> {
  const d = await db();
  const [col, id] = 'shareId' in owner ? ['share_id', owner.shareId] : ['execution_id', owner.executionId];
  const [hit] = await d.query<{ png: Uint8Array }>(`select png from gs.card_cache where ${col} = $1 and format = $2`, [id, format]);
  if (hit) return hit.png;
  const png = renderCard(data, format, options());
  await d.query(`insert into gs.card_cache (${col}, format, png) values ($1,$2,$3) on conflict do nothing`, [id, format, png]);
  await track('card_rendered', format);
  return png;
}
export function parseFormat(v: string | null, allowed: CardFormat[]): CardFormat {
  if (!v || !allowed.includes(v as CardFormat)) throw new ApiError('INVALID_INPUT', { fields: { format: `Use ${allowed.join(', ')}.` } });
  return v as CardFormat;
}
