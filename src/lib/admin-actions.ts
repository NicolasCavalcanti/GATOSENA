import { randomUUID } from 'node:crypto';
import { db } from './db';
import { applySource, refreshSource } from './draws';
import { publishEngine, verifyEngine } from './engine/configs';
import { METHODS } from './engine/predictions';
import { importHistory, publishHistory } from './history';
import { cleanup } from './maintenance';
import { normalizeNumbers } from './numbers';
import { audit, FLAGS, type Flag } from './settings';
import { parseCaixa } from './source/caixa';
import { supportProvider } from './support';
import { isIsoDate, spDate, spInstant } from './time';

type Fields = (name: string) => string;
type Action = (f: Fields, actor: string) => Promise<string>;
const need = (v: string, what: string) => { if (!v) throw new Error(`Informe ${what}.`); return v; };
const int = (v: string, what: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new Error(`${what} inválido.`); return n; };
const parse = (v: string) => { try { return JSON.parse(v); } catch { throw new Error('O conteúdo não é um JSON válido.'); } };

export const ACTIONS: Record<string, Action> = {
  atualizar_fonte: async () => ({ updated: 'Fonte atualizada.', skipped: 'Aguarde o intervalo mínimo entre consultas.', failed: 'A fonte falhou. Veja o erro no painel.' })[await refreshSource(true)],

  async confirmar_concurso(f, actor) {
    const number = int(f('numero'), 'Concurso'), date = f('data'), time = f('hora');
    if (!isIsoDate(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Data ou horário inválido.');
    const at = spInstant(date, time);
    if (+at <= Date.now()) throw new Error('O horário já passou.');
    const reason = need(f('motivo'), 'a fonte oficial consultada');
    await (await db()).tx(async (q) => {
      await applySource(q, { results: [], next: { number, date, scheduledAt: at } }, 'admin', actor);
      await audit(q, actor, 'concurso_confirmado', { target: String(number), reason, detail: { date, time } });
    });
    return `Concurso ${number} confirmado.`;
  },

  /** Resposta oficial copiada por uma pessoa: grava resultado, rateio, próximo concurso e valores de uma vez. */
  async importar_caixa(f, actor) {
    const { result, next, money } = parseCaixa(parse(f('json'))), time = f('hora');
    if (result.date > spDate()) throw new Error('O resultado tem data futura.');
    if (time && !/^\d{2}:\d{2}$/.test(time)) throw new Error('Horário inválido.');
    const at = next && time ? spInstant(next.date, time) : undefined;
    if (at && +at <= Date.now()) throw new Error('O horário já passou. Copie a resposta mais recente.');
    const d = await db();
    const [known] = await d.query<{ n: number | null }>(`select max(number) n from gs.draws where status = 'drawn' and source <> 'demo'`);
    if ((known?.n ?? 0) > result.number) throw new Error(`Esta resposta é antiga: o concurso ${known!.n} já está gravado.`);
    if (known?.n && result.number > known.n + 1) throw new Error(`Faltam resultados: grave primeiro o concurso ${known.n + 1}.`);
    await d.tx(async (q) => {
      await applySource(q, { results: [result], next: next && { ...next, scheduledAt: at }, money }, 'admin', actor);
      await audit(q, actor, 'resposta_caixa_importada', { target: String(result.number), reason: 'resposta oficial copiada do navegador', detail: { proximo: next?.number, hora: time || null } });
    });
    const [n] = next ? await d.query('select scheduled_at from gs.draws where number = $1', [next.number]) : [];
    return `Concurso ${result.number} gravado.${next ? ` Próximo: ${next.number}${n?.scheduled_at ? '.' : ', falta confirmar o horário.'}` : ' A resposta não traz o próximo concurso.'}`;
  },

  async importar_resultados(f, actor) {
    const list = parse(f('json')), reason = need(f('motivo'), 'a origem dos dados');
    if (!Array.isArray(list) || !list.length) throw new Error('Envie uma lista de resultados.');
    const results = list.map((r: any) => {
      const numbers = normalizeNumbers(r?.numbers, 6);
      if (!Number.isInteger(r?.number) || r.number < 1 || !isIsoDate(r?.date) || r.date > spDate() || !numbers) throw new Error(`Resultado inválido: concurso ${r?.number ?? '?'}.`);
      return { number: r.number as number, date: r.date as string, numbers };
    });
    await (await db()).tx(async (q) => {
      await applySource(q, { results, next: null }, 'admin', actor);
      await audit(q, actor, 'resultados_importados', { reason, detail: { quantidade: results.length } });
    });
    return `${results.length} resultados conferidos.`;
  },

  async cadastrar_motor(f, actor) {
    const version = need(f('versao'), 'a versão'), adapter = f('adaptador');
    if (!['registro', 'http', 'process'].includes(adapter)) throw new Error('Adaptador inválido.');
    const params = f('parametros') ? parse(f('parametros')) : {};
    if (adapter === 'registro') {
      if (!METHODS.includes(f('metodo') as any)) throw new Error('Escolha o método.');
      params.method = f('metodo');
    }
    await (await db()).tx(async (q) => {
      const r = await q.query('insert into gs.engine_configs (id, version, adapter, params) values ($1,$2,$3,$4) on conflict do nothing returning id', [randomUUID(), version, adapter, JSON.stringify(params)]);
      if (!r.length) throw new Error('Esta versão já existe. Uma mudança no motor exige uma versão nova.');
      await audit(q, actor, 'motor_cadastrado', { target: version });
    });
    return `Versão ${version} cadastrada. Homologue antes de publicar.`;
  },
  async homologar_motor(f, actor) {
    const [d] = await (await db()).query(`select number, date from gs.draws where status = 'upcoming' order by date limit 1`);
    if (!d) throw new Error('Confirme um concurso futuro antes de homologar.');
    const m = await verifyEngine(f('id'), d as any, actor);
    const ok = m.filter((x) => x.ok).length;
    return `${ok} de 15 tamanhos homologados.`;
  },
  async publicar_motor(f, actor) { await (await db()).tx((q) => publishEngine(q, f('id'), actor)); return 'Configuração publicada.'; },
  async despublicar_motor(f, actor) {
    const reason = need(f('motivo'), 'o motivo');
    await (await db()).tx(async (q) => { await q.query('update gs.engine_configs set published = false where id = $1', [f('id')]); await audit(q, actor, 'motor_despublicado', { target: f('id'), reason }); });
    return 'Configuração retirada. Novas gerações ficam indisponíveis.';
  },

  async adicionar_consenso(f, actor) {
    const size = int(f('tamanho'), 'Tamanho do jogo'), candidates = int(f('candidatos'), 'Quantidade de candidatos');
    if (size < 6 || candidates > 20 || candidates <= size) throw new Error('Use de 6 a 20 dezenas, com mais candidatos que dezenas finais.');
    await (await db()).tx(async (q) => {
      const r = await q.query('insert into gs.consensus_combos (ticket_size, candidate_size, created_by) values ($1,$2,$3) on conflict do nothing returning 1', [size, candidates, actor]);
      if (!r.length) throw new Error('Esta combinação já está na lista.');
      await audit(q, actor, 'consenso_adicionado', { target: `${size} de ${candidates}` });
    });
    return `Consenso de ${size} dezenas com ${candidates} candidatos por modelo. Será calculado na próxima rodada do motor.`;
  },

  async importar_historico(f, actor) { await (await db()).tx((q) => importHistory(q, parse(f('json')), actor)); return 'Avaliação conferida e importada. Falta torná-la vigente.'; },
  async publicar_historico(f, actor) { await (await db()).tx((q) => publishHistory(q, f('id'), actor)); return 'Avaliação vigente alterada.'; },
  async despublicar_historico(f, actor) {
    const reason = need(f('motivo'), 'o motivo');
    await (await db()).tx(async (q) => { await q.query('update gs.history_snapshots set published = false where id = $1', [f('id')]); await audit(q, actor, 'historico_despublicado', { target: f('id'), reason }); });
    return 'Avaliação retirada.';
  },

  async alterar_chave(f, actor) {
    const key = f('chave') as Flag, on = f('valor') === 'true';
    if (!FLAGS.includes(key)) throw new Error('Chave inválida.');
    if (on && key === 'support_enabled' && !supportProvider) throw new Error('Defina o prestador e o beneficiário antes de ativar o apoio.');
    if (on && key === 'ads_enabled') throw new Error('Nenhum fornecedor de anúncios foi configurado.');
    await (await db()).tx(async (q) => {
      await q.query('update gs.settings set value = $2, updated_at = now(), updated_by = $3 where key = $1', [key, JSON.stringify(on), actor]);
      await audit(q, actor, 'chave_alterada', { target: key, detail: { valor: on } });
    });
    return `${key}: ${on ? 'ativada' : 'desativada'}.`;
  },

  async revogar_link(f, actor) {
    const id = f('id').trim().split('/').at(-1)!, reason = need(f('motivo'), 'o motivo e como a titularidade foi verificada');
    await (await db()).tx(async (q) => {
      const [s] = await q.query('update gs.shares set revoked_at = now(), revoked_by = $2 where public_id = $1 and revoked_at is null returning id', [id, actor]);
      if (!s) throw new Error('Link não encontrado ou já removido.');
      await q.query('delete from gs.card_cache where share_id = $1', [s.id]);
      await q.query('update gs.idempotency set sealed = null where share_id = $1', [s.id]);
      await audit(q, actor, 'link_revogado', { target: id, reason });
    });
    return 'Link removido.';
  },
  async invalidar_resultado(f, actor) {
    const reason = need(f('motivo'), 'o motivo');
    await (await db()).tx(async (q) => {
      const [r] = await q.query(`update gs.numerical_results set invalidated_at = now(), invalidated_reason = $2 where id = $1 and status = 'ready' and invalidated_at is null returning id`, [f('id').trim(), reason]);
      if (!r) throw new Error('Resultado não encontrado ou já invalidado.');
      await q.query('delete from gs.card_cache where share_id in (select id from gs.shares where result_id = $1) or execution_id in (select id from gs.executions where result_id = $1)', [r.id]);
      await audit(q, actor, 'resultado_invalidado', { target: r.id, reason });
    });
    return 'Resultado invalidado. Os links ligados a ele agora informam o problema.';
  },
  async aplicar_retencao(_, actor) {
    const r = await cleanup();
    await audit(await db(), actor, 'retencao_aplicada', { detail: r });
    return 'Retenção aplicada.';
  },
};
