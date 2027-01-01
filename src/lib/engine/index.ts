import { spawn } from 'node:child_process';
import { sha256 } from '../crypto';
import { db } from '../db';
import { env } from '../env';
import { findPrediction } from './predictions';
import type { EngineAdapter, EngineOutput } from './types';

/** Motor existente publicado como serviço HTTP interno. */
const http: EngineAdapter = {
  async generate(input, signal) {
    const r = await fetch(env.engineUrl!, {
      method: 'POST', signal, redirect: 'error',
      headers: { 'content-type': 'application/json', ...(env.engineToken ? { authorization: `Bearer ${env.engineToken}` } : {}) },
      body: JSON.stringify(input),
    });
    if (!r.ok) throw new Error(`motor respondeu ${r.status}`);
    return (await r.json()) as EngineOutput;
  },
};

/** Motor existente como programa local: recebe JSON na entrada padrão e devolve JSON na saída. */
const process_: EngineAdapter = {
  generate: (input, signal) => new Promise((resolve, reject) => {
    const [cmd, ...args] = env.engineCommand!.split(/\s+/);
    const p = spawn(cmd!, args, { signal, stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH ?? '' } });
    let out = '';
    p.stdout.on('data', (c) => { out += c; if (out.length > 100_000) p.kill(); });
    p.on('error', reject);
    p.stdin.on('error', () => {});
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`motor terminou com código ${code}`));
      try { resolve(JSON.parse(out)); } catch { reject(new Error('saída do motor não é JSON')); }
    });
    p.stdin.end(JSON.stringify(input));
  }),
};

/** Motor de cálculo em processo separado: usa a previsão já registrada para o mesmo concurso e histórico. */
const registro: EngineAdapter = {
  async generate(i) {
    const method = String(i.params.method), extra = (i.params.candidateSizes ?? {}) as Record<string, number>;
    const p = await findPrediction(await db(), { draw: i.draw, method, ticketSize: i.numberCount, candidateSize: extra[i.numberCount] ?? i.numberCount, snapshotId: i.data.snapshotId });
    if (!p) throw new Error('previsão ainda não calculada para este concurso');
    return { numbers: p.numbers, predictionId: p.id };
  },
};

/** Double de teste. NÃO é um motor: só existe para exercitar a interface fora de produção. */
const testDouble: EngineAdapter = {
  async generate(i) {
    const order = Array.from({ length: 60 }, (_, n) => n + 1).sort((a, b) =>
      sha256(`double|${i.draw.number}|${i.numberCount}|${a}`).localeCompare(sha256(`double|${i.draw.number}|${i.numberCount}|${b}`)));
    return { numbers: order.slice(0, i.numberCount) };
  },
};

export function engineAdapter(kind: string): EngineAdapter | null {
  if (kind === 'registro') return registro;
  if (kind === 'http') return env.engineUrl ? http : null;
  if (kind === 'process') return env.engineCommand ? process_ : null;
  if (kind === 'test-double') return env.testDouble ? testDouble : null;
  return null;
}
