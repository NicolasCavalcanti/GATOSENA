import { readFileSync } from 'node:fs';
export const URL_TESTE = 'http://localhost:4401', TOKEN_TESTE = 'credencial-do-teste-de-navegador';
export const officialDraws = () => readFileSync('motor/pacote/assets/data/history.csv', 'utf8').trim().split('\r\n').slice(1).map((l) => {
  const [n, date, ...x] = l.split(','); return { number: Number(n), date: date!, numbers: x.map(Number) };
});
/** Carrega os 3.099 concursos oficiais, para a conferência histórica usar dados reais, e grava o concurso futuro de teste. */
export default async function setup() {
  const r = await fetch(`${URL_TESTE}/api/internal/motor`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN_TESTE}`, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'bootstrap', results: officialDraws() }) });
  if (!r.ok) throw new Error(`carga dos concursos de teste: ${r.status} ${await r.text()}`);
  const u = await fetch(`${URL_TESTE}/api/v1/draws/upcoming`);
  if (!u.ok) throw new Error(`concurso futuro de teste: ${u.status}`);
}
