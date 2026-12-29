// Monta todas as versões da marca a partir dos vetores-mestre em brand/fonte.
// Uso: npm run brand:build
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { optimize } from 'svgo';
import sharp from 'sharp';
import opentype from 'opentype.js';
import { fontSource } from './lib/fonts.mjs';

const C = { esmeralda: '#0B5D3B', folha: '#169B62', ouro: '#D7A83D', creme: '#FFF8E5', profundo: '#123528', contorno: '#062A1B' };
const read = (n) => {
  const s = readFileSync(`brand/fonte/${n}.svg`, 'utf8');
  const [, , , w, h] = s.match(/viewBox="(\S+) (\S+) (\S+) (\S+)"/);
  return { w: +w, h: +h, body: s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '') };
};
const rosto = read('rosto'), mascote = read('mascote'), lettering = read('lettering');
const font = (n) => opentype.parse(fontSource(n));
const sora = font('SORA_700'), inter = font('INTER_600');

const place = (o, x, y, h, body = o.body) => `<g transform="translate(${x} ${y}) scale(${h / o.h})">${body}</g>`;
const width = (o, h) => (o.w * h) / o.h;
const text = (f, s, x, y, size, fill) => `<path fill="${fill}" d="${f.getPath(s, x, y, size).toPathData(2)}"/>`;
const measure = (f, s, size) => f.getAdvanceWidth(s, size);
const recolor = (o, fill) => o.body.replace(/fill="#[0-9a-fA-F]{6}"/g, `fill="${fill}"`);
// Monocromático: silhueta com as áreas douradas e os olhos vazados.
const mono = (o, fill) => {
  const layer = (hex, f) => [...o.body.matchAll(new RegExp(`<path fill="${hex}"[^>]* d="([^"]+)"`, 'gi'))].map((m) => `<path fill="${f}" fill-rule="evenodd" d="${m[1]}"/>`).join('');
  const golds = layer('#c08f2b', '#000') || layer('#d7a83d', '#000');
  return `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${o.w}" height="${o.h}">${layer('#062a1b', '#fff')}${golds}</mask><path fill="${fill}" mask="url(#m)" d="M0 0H${o.w}V${o.h}H0Z"/>`;
};
const swoosh = (x, y, w) => `<path fill="${C.ouro}" d="M${x} ${y + w * 0.13}C${x + w * 0.3} ${y - w * 0.02} ${x + w * 0.72} ${y - w * 0.05} ${x + w * 0.97} ${y + w * 0.05}Q${x + w} ${y + w * 0.065} ${x + w} ${y + w * 0.1}C${x + w * 0.78} ${y + w * 0.005} ${x + w * 0.36} ${y + w * 0.01} ${x} ${y + w * 0.13}Z"/>`;
const leaf = 'M0 -4C-6 -14 -26 -22 -30 -38C-33 -52 -14 -60 0 -46C14 -60 33 -52 30 -38C26 -22 6 -14 0 -4Z';
export const trevo = (fill, stem = fill) =>
  `<g>${[45, 135, 225, 315].map((a) => `<path fill="${fill}" transform="rotate(${a})" d="${leaf}"/>`).join('')}<path fill="${stem}" d="M-3 2C2 20 0 42 -10 58L0 62C10 44 10 20 4 2Z"/></g>`;

const svg = (w, h, body, title) =>
  optimize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h)}" role="img"><title>${title}</title>${body}</svg>`, {
    multipass: true, floatPrecision: 1, plugins: [{ name: 'preset-default' }],
  }).data;
const png = (s, w) => new Resvg(s, { fitTo: { mode: 'width', value: w } }).render().asPng();

const themes = {
  claro: { nome: C.profundo, sub: C.esmeralda, cat: (o) => o.body },
  escuro: { nome: C.creme, sub: C.creme, cat: (o) => `<g stroke="${C.creme}" stroke-width="14" stroke-linejoin="round">${o.body.match(/<path[^>]*\/>/)[0]}</g>${o.body}` },
  mono: { nome: C.profundo, sub: C.profundo, cat: (o) => mono(o, C.profundo) },
};
const variants = { '': [], '-descritor': ['d'], '-assinatura': ['a'], '-completo': ['d', 'a'] };

mkdirSync('brand/svg', { recursive: true }); mkdirSync('brand/png', { recursive: true }); mkdirSync('public/brand', { recursive: true });
const out = {};
for (const [t, th] of Object.entries(themes)) {
  for (const [suffix, parts] of Object.entries(variants)) {
    const lines = [parts.includes('d') && 'Simulador da Mega-Sena', parts.includes('a') && 'Vai que é o seu dia.'].filter(Boolean);
    { // horizontal
      const H = 200, nh = 96, x = width(rosto, H) + 22, nw = width(lettering, nh);
      const top = lines.length === 2 ? 6 : lines.length ? 24 : 42;
      let b = place(rosto, 6, 6, H - 12, th.cat(rosto)) + place(lettering, x, top, nh, recolor(lettering, th.nome));
      lines.forEach((l, i) => { b += text(inter, l, x + 2, top + nh + 38 + i * 42, 34, th.sub); });
      if (!lines.length && t !== 'mono') b += swoosh(x + nw * 0.06, top + nh + 14, nw * 0.88);
      out[`horizontal-${t}${suffix}`] = svg(x + nw + 6, H, b, 'GatoSena');
    }
    { // composição com o mascote completo
      const H = 560, mw = width(mascote, H - 12), nh = 150, x = mw + 46, nw = width(lettering, nh);
      const top = 190 - lines.length * 26;
      let b = place(mascote, 6, 6, H - 12, th.cat(mascote)) + place(lettering, x, top, nh, recolor(lettering, th.nome));
      lines.forEach((l, i) => { const s = 48; b += text(sora, l, x + (nw - measure(sora, l, s)) / 2, top + nh + 78 + i * 70, s, th.sub); });
      if (!lines.length && t !== 'mono') b += swoosh(x + nw * 0.06, top + nh + 24, nw * 0.88);
      out[`mascote-${t}${suffix}`] = svg(x + nw + 6, H, b, 'GatoSena');
    }
  }
}
// Ícone detalhado (>= 48 px) e simplificado (16/32 px)
const tile = (body) => `<rect width="512" height="512" rx="104" fill="${C.esmeralda}"/>${body}`;
out.icone = svg(512, 512, tile(place(rosto, (512 - width(rosto, 350)) / 2, 84, 350, themes.escuro.cat(rosto))), 'GatoSena');
const simples = `<path fill="${C.creme}" d="M70 64Q84 36 112 58L204 132Q256 120 308 132L400 58Q428 36 442 64L462 236Q474 262 494 280Q470 432 256 452Q42 432 18 280Q38 262 50 236Z"/>
<path fill="${C.folha}" d="M94 84L198 164Q256 148 314 164L418 84L436 244L464 288Q436 408 256 424Q76 408 48 288L76 244Z"/>
<path fill="${C.ouro}" d="M106 124L170 172L110 214ZM406 124L342 172L402 214Z"/>
<path fill="${C.ouro}" d="M256 280Q330 262 420 318Q380 402 256 410Q132 402 92 318Q182 262 256 280Z"/>
<path fill="${C.contorno}" d="M112 236Q168 200 220 262Q160 292 112 236ZM400 236Q344 200 292 262Q352 292 400 236ZM222 300H290L256 338Z"/>`;
out['icone-simplificado'] = svg(512, 512, tile(`<g transform="translate(18 18) scale(.93)">${simples}</g>`), 'GatoSena');
out.rosto = svg(rosto.w, rosto.h, rosto.body, 'GatoSena');
out['rosto-mono'] = svg(rosto.w, rosto.h, mono(rosto, C.profundo), 'GatoSena');
out.mascote = svg(mascote.w, mascote.h, mascote.body, 'Gato verde e dourado, mascote do GatoSena');
out.trevo = svg(150, 150, `<g transform="translate(75 72) scale(1.05)">${trevo(C.folha)}</g>`, 'Trevo de quatro folhas');

for (const [n, s] of Object.entries(out)) {
  writeFileSync(`brand/svg/gatosena-${n}.svg`, s);
  writeFileSync(`brand/png/gatosena-${n}.png`, await sharp(png(s, 1200)).png({ palette: true, quality: 90 }).toBuffer());
}
// Aplicações usadas pelo site
for (const [from, to] of [['horizontal-claro', 'logo'], ['horizontal-escuro', 'logo-escuro'], ['icone', 'icone'], ['trevo', 'trevo']]) writeFileSync(`public/brand/${to}.svg`, out[from]);
for (const w of [240, 480]) await sharp(png(out.mascote, w * 2)).resize(w).webp({ quality: 82 }).toFile(`public/brand/mascote-${w}.webp`);
const icon = (s) => (s <= 32 ? out['icone-simplificado'] : out.icone);
const sizes = {};
for (const s of [16, 32, 48, 180, 192, 512]) {
  sizes[s] = await sharp(png(icon(s), s * 4)).resize(s).png().toBuffer();
  writeFileSync(`brand/png/icone-${s}.png`, sizes[s]);
}
// Ícones de instalação/iOS precisam de fundo sem transparência
const square = (s) => sharp(sizes[512]).resize(s).flatten({ background: C.esmeralda }).png({ palette: true }).toBuffer();
writeFileSync('public/apple-touch-icon.png', await square(180));
writeFileSync('public/icon-192.png', await square(192));
writeFileSync('public/icon-512.png', await square(512));
writeFileSync('public/favicon.svg', out['icone-simplificado']);
{ // favicon.ico multirresolução
  const list = [16, 32, 48]; const head = Buffer.alloc(6 + 16 * list.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(list.length, 4);
  let off = head.length;
  list.forEach((s, i) => { const p = 6 + 16 * i; head[p] = s; head[p + 1] = s; head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(sizes[s].length, p + 8); head.writeUInt32LE(off, p + 12); off += sizes[s].length; });
  writeFileSync('public/favicon.ico', Buffer.concat([head, ...list.map((s) => sizes[s])]));
}
{ // Imagem social padrão 1200x630
  const T = (s, x, y, z, f, fill) => text(f, s, x, y, z, fill);
  const nh = 120; const x = 470;
  const b = `<rect width="1200" height="630" fill="${C.esmeralda}"/><path fill="${C.profundo}" d="M0 630V470C300 560 760 420 1200 560V630Z"/><path fill="${C.ouro}" d="M0 470C300 560 760 420 1200 560V572C760 434 300 574 0 486Z"/>
  <g transform="translate(1095 105) rotate(12) scale(1.1)" opacity=".9">${trevo(C.folha)}</g>${place(mascote, 50, 40, 550, themes.escuro.cat(mascote))}
  ${place(lettering, x, 130, nh, recolor(lettering, C.creme))}${T('Simulador da Mega-Sena', x, 330, 50, sora, C.ouro)}${T('Gere sua combinação de 6 a 20 dezenas.', x, 392, 33, inter, C.creme)}${T('Vai que é o seu dia.', x, 446, 33, inter, C.creme)}${T('Simulação gratuita. Não registra aposta nem garante acerto.', x, 606, 22, inter, C.creme)}`;
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630">${b}</svg>`;
  writeFileSync('public/og-gatosena.png', await sharp(png(s, 1200)).png({ palette: true, quality: 92 }).toBuffer());
}
// Vetores usados pelo renderizador de cards no servidor
const min = (o, b) => optimize(`<svg xmlns="http://www.w3.org/2000/svg">${b}</svg>`, { floatPrecision: 1, plugins: ['preset-default'] }).data.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
writeFileSync('src/lib/generated/brand.ts', `// Gerado por scripts/brand-build.mjs. Não editar.\nexport const MASCOTE = ${JSON.stringify({ w: mascote.w, h: mascote.h, body: min(mascote, themes.escuro.cat(mascote)) })};\nexport const ROSTO = ${JSON.stringify({ w: rosto.w, h: rosto.h, body: min(rosto, themes.escuro.cat(rosto)) })};\nexport const LETTERING = ${JSON.stringify({ w: lettering.w, h: lettering.h, body: recolor(lettering, C.creme) })};\nexport const TREVO = ${JSON.stringify(trevo(C.folha))};\n`);
console.log(`${Object.keys(out).length} versões geradas.`);
