// Programa de teste para o adaptador "process". Não é o motor do GatoSena e seus números não têm significado.
import { appendFileSync } from 'node:fs';
let raw = ''; for await (const c of process.stdin) raw += c;
const i = JSON.parse(raw), m = i.params.modo;
if (i.params.registro) appendFileSync(i.params.registro, `${i.draw.number}:${i.numberCount}:${i.data.lastDraw}\n`);
if (m === 'falha') process.exit(3);
if (m === 'lento') await new Promise((r) => setTimeout(r, 2600));
const base = Array.from({ length: i.numberCount }, (_, k) => 60 - k * 2);
if (m === 'repetido') base[0] = base[1];
if (m === 'curto') base.pop();
console.log(JSON.stringify({ numbers: base, seed: 'semente-secreta' }));
