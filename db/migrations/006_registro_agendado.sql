-- Registro feito pela tarefa agendada, com valores da CAIXA publicados por outros veículos. "via" diz quais.
alter table gs.draw_money add column via text;

create function gs.registrar_resultado(p jsonb) returns text language plpgsql set search_path = gs, pg_temp as $$
declare
  num int := (p->>'numero')::int; dia date := (p->>'data')::date; dez int[]; atual gs.draws; ultimo int;
  prox int := num + 1; prox_dia date := (p->>'proxima_data')::date; prox_hora timestamptz; origem text := nullif(trim(p->>'via'), '');
  faixa jsonb := coalesce(p->'rateio', '{}');
begin
  if origem is null or jsonb_array_length(coalesce(p->'links', '[]')) < 2 then raise exception 'informe a origem e ao menos dois links'; end if;
  select array_agg(x::int order by x::int) into dez from jsonb_array_elements_text(p->'dezenas') x;
  if cardinality(dez) is distinct from 6 or (select count(distinct x) from unnest(dez) x) <> 6 or dez[1] < 1 or dez[6] > 60 then raise exception 'dezenas inválidas'; end if;
  select max(number) into ultimo from gs.draws where status = 'drawn' and source <> 'demo';
  if ultimo is null or num not in (ultimo, ultimo + 1) then raise exception 'esperado o concurso %, recebido %', ultimo + 1, num; end if;
  select * into atual from gs.draws where number = num for update;
  if not found then raise exception 'concurso % não estava cadastrado', num; end if;
  if atual.date <> dia then raise exception 'data diverge da cadastrada: %', atual.date; end if;
  if atual.status = 'drawn' then
    if atual.numbers <> dez then raise exception 'concurso % diverge do resultado gravado', num; end if;
  else
    if atual.scheduled_at is null or atual.scheduled_at > now() then raise exception 'o sorteio ainda não aconteceu'; end if;
    update gs.draws set status = 'drawn', numbers = dez, source = 'admin', confirmed_at = now(), updated_at = now() where number = num;
  end if;
  insert into gs.draw_money (number, collected, quina_winners, quina_value, quadra_winners, quadra_value, source, via)
    values (num, (p->>'arrecadacao')::numeric, (faixa->>'quina_ganhadores')::int, (faixa->>'quina_valor')::numeric, (faixa->>'quadra_ganhadores')::int, (faixa->>'quadra_valor')::numeric, 'admin', origem)
    on conflict (number) do update set collected = coalesce(excluded.collected, gs.draw_money.collected), quina_winners = coalesce(excluded.quina_winners, gs.draw_money.quina_winners),
      quina_value = coalesce(excluded.quina_value, gs.draw_money.quina_value), quadra_winners = coalesce(excluded.quadra_winners, gs.draw_money.quadra_winners), quadra_value = coalesce(excluded.quadra_value, gs.draw_money.quadra_value),
      source = 'admin', via = excluded.via, as_of = now();
  if prox_dia is not null then
    if p->>'proxima_hora' !~ '^\d{2}:\d{2}$' then raise exception 'horário do próximo concurso inválido'; end if;
    prox_hora := (prox_dia + (p->>'proxima_hora')::time) at time zone 'America/Sao_Paulo';
    if prox_dia < dia or prox_dia > dia + 21 or prox_hora <= now() then raise exception 'próximo concurso incoerente'; end if;
    insert into gs.draws (number, date, scheduled_at, status, source, confirmed_at, time_confirmed_by) values (prox, prox_dia, prox_hora, 'upcoming', 'admin', now(), 'tarefa agendada')
      on conflict (number) do update set date = excluded.date, scheduled_at = excluded.scheduled_at, source = 'admin', confirmed_at = now(), time_confirmed_by = 'tarefa agendada', updated_at = now() where gs.draws.status = 'upcoming';
    if (p->>'estimativa') is not null or (p->>'acumulado') is not null then
      insert into gs.draw_money (number, estimated, accumulated, source, via) values (prox, (p->>'estimativa')::numeric, (p->>'acumulado')::numeric, 'admin', origem)
        on conflict (number) do update set estimated = coalesce(excluded.estimated, gs.draw_money.estimated), accumulated = coalesce(excluded.accumulated, gs.draw_money.accumulated), source = 'admin', via = excluded.via, as_of = now();
    end if;
  end if;
  insert into gs.audit_events (actor, action, target, reason, detail) values ('tarefa agendada', 'resultado_registrado', num::text, origem, p);
  return format('concurso %s gravado: %s', num, array_to_string(dez, ' '));
end $$;
revoke all on function gs.registrar_resultado(jsonb) from public;

alter function gs.protect_result() set search_path = gs, pg_temp;
alter function gs.prediction_before_draw() set search_path = gs, pg_temp;
alter function gs.immutable_row() set search_path = gs, pg_temp;
