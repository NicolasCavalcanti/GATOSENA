-- Previsões calculadas pelo processo do motor, sempre antes do sorteio.
create table gs.predictions (
  id uuid primary key,
  draw_number int not null references gs.draws(number),
  draw_date date not null,
  method text not null check (method in ('uniform','ridge','ensemble','consensus')),
  mode text not null check (mode = 'snapshot'),
  ticket_size int not null check (ticket_size between 6 and 20),
  candidate_size int not null check (candidate_size between ticket_size and 20),
  engine_version text not null,
  snapshot_id uuid not null references gs.data_snapshots(id),
  history_sha256 text not null,
  package_sha256 text not null,
  model_sha256 text,
  numbers int[] not null,
  response text not null, -- resposta inteira do motor, byte a byte como foi calculada
  response_sha256 text not null,
  runtime jsonb not null,
  created_at timestamptz not null default now(),
  check (cardinality(numbers) = ticket_size),
  check (method = 'consensus' or candidate_size = ticket_size),
  check (method not in ('ensemble','consensus') or model_sha256 is not null),
  unique (draw_number, draw_date, method, ticket_size, candidate_size, engine_version, package_sha256, snapshot_id)
);

create function gs.prediction_before_draw() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from gs.draws d where d.number = new.draw_number and d.date = new.draw_date and d.status = 'upcoming'
     and coalesce(d.scheduled_at, d.date::timestamp at time zone 'America/Sao_Paulo') > clock_timestamp()) then
    raise exception 'previsão só pode ser registrada antes do sorteio';
  end if;
  new.created_at := clock_timestamp();
  return new;
end $$;
create trigger predictions_before_draw before insert on gs.predictions for each row execute function gs.prediction_before_draw();

create function gs.immutable_row() returns trigger language plpgsql as $$
begin raise exception 'registro imutável'; end $$;
create trigger predictions_immutable before update or delete on gs.predictions for each row execute function gs.immutable_row();

create table gs.prediction_scores (
  prediction_id uuid primary key references gs.predictions(id),
  actual int[] not null check (cardinality(actual) = 6),
  hits int not null check (hits between 0 and 6),
  prize_counts jsonb not null,
  scored_at timestamptz not null default now()
);
create trigger prediction_scores_immutable before update or delete on gs.prediction_scores for each row execute function gs.immutable_row();

-- Consensos extras, em que os candidatos de cada modelo são mais numerosos que o jogo final.
create table gs.consensus_combos (
  ticket_size int not null check (ticket_size between 6 and 20),
  candidate_size int not null check (candidate_size <= 20),
  error text,
  error_snapshot uuid,
  created_by text not null default 'sistema',
  created_at timestamptz not null default now(),
  primary key (ticket_size, candidate_size),
  check (candidate_size > ticket_size)
);
insert into gs.consensus_combos (ticket_size, candidate_size) values (7, 9);

create table gs.engine_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  draw_number int not null,
  ok boolean not null,
  detail jsonb not null
);

alter table gs.engine_configs drop constraint engine_configs_adapter_check;
alter table gs.engine_configs add constraint engine_configs_adapter_check check (adapter in ('registro','http','process','test-double'));
alter table gs.numerical_results add column prediction_id uuid references gs.predictions(id);
