-- Esquema próprio: não fica exposto por APIs automáticas que publicam o esquema public.
create schema if not exists gs;

create table gs.draws (
  number int primary key check (number > 0),
  date date not null,
  scheduled_at timestamptz,
  status text not null check (status in ('upcoming','drawn')),
  numbers int[],
  source text not null check (source in ('caixa','admin','demo')),
  confirmed_at timestamptz not null,
  time_confirmed_by text,
  updated_at timestamptz not null default now(),
  check (status = 'upcoming' or numbers is not null)
);
create index on gs.draws (status, date);

create table gs.source_state (
  id int primary key check (id = 1),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  failures int not null default 0,
  last_error text,
  lease_until timestamptz not null default 'epoch'
);
insert into gs.source_state (id) values (1);

create table gs.data_snapshots (
  id uuid primary key,
  hash text not null unique,
  last_draw int not null,
  draw_count int not null,
  results jsonb not null,
  created_at timestamptz not null default now()
);

create table gs.engine_configs (
  id uuid primary key,
  version text not null unique,
  adapter text not null check (adapter in ('http','process','test-double')),
  params jsonb not null default '{}',
  supported int[] not null default '{}',
  verification jsonb,
  verified_at timestamptz,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  check (not published or verified_at is not null)
);
create unique index engine_one_published on gs.engine_configs (published) where published;

create table gs.numerical_results (
  id uuid primary key,
  draw_number int not null references gs.draws(number),
  number_count int not null check (number_count between 6 and 20),
  engine_config_id uuid not null references gs.engine_configs(id),
  snapshot_id uuid not null references gs.data_snapshots(id),
  status text not null check (status in ('pending','ready','failed')),
  attempt int not null default 1,
  deadline_at timestamptz not null,
  numbers int[],
  seed text,
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  invalidated_at timestamptz,
  invalidated_reason text,
  unique (draw_number, number_count, engine_config_id, snapshot_id),
  check (status <> 'ready' or cardinality(numbers) = number_count)
);

-- Um resultado emitido nunca é reescrito; só pode ser marcado como invalidado.
create function gs.protect_result() returns trigger language plpgsql as $$
begin
  if old.status = 'ready' and (new.numbers is distinct from old.numbers or new.status <> 'ready'
     or new.number_count <> old.number_count or new.draw_number <> old.draw_number) then
    raise exception 'resultado emitido é imutável';
  end if;
  return new;
end $$;
create trigger numerical_results_immutable before update on gs.numerical_results
  for each row execute function gs.protect_result();

create table gs.history_snapshots (
  id uuid primary key,
  engine_config_id uuid not null references gs.engine_configs(id),
  number_count int not null check (number_count between 6 and 20),
  protocol text not null,
  evaluation_type text not null check (evaluation_type in ('pre_draw','retrospective','exploratory')),
  period_start date not null,
  period_end date not null,
  sample_size int not null check (sample_size > 0),
  matches int[] not null check (cardinality(matches) = 7),
  published boolean not null default false,
  created_at timestamptz not null default now(),
  check (period_start <= period_end),
  check (matches[1]+matches[2]+matches[3]+matches[4]+matches[5]+matches[6]+matches[7] = sample_size)
);
create unique index history_one_published on gs.history_snapshots (engine_config_id, number_count) where published;

create table gs.history_draws (
  history_id uuid not null references gs.history_snapshots(id) on delete cascade,
  draw_number int not null,
  draw_date date not null,
  selection int[] not null,
  official int[] not null,
  matches int not null check (matches between 0 and 6),
  data_cutoff date,
  primary key (history_id, draw_number)
);

create table gs.sessions (
  id uuid primary key,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on gs.sessions (expires_at);

create table gs.executions (
  id uuid primary key,
  session_id uuid not null references gs.sessions(id) on delete cascade,
  result_id uuid not null references gs.numerical_results(id),
  attempt int not null,
  history_id uuid references gs.history_snapshots(id),
  status text not null check (status in ('pending','ready','failed')),
  draw jsonb not null,
  number_count int not null,
  error_code text,
  created_at timestamptz not null default now(),
  generated_at timestamptz,
  expires_at timestamptz not null
);
create index on gs.executions (result_id, attempt) where status = 'pending';
create index on gs.executions (expires_at);
create index on gs.executions (session_id);

create table gs.shares (
  id uuid primary key,
  public_id text not null unique,
  session_id uuid references gs.sessions(id) on delete set null,
  execution_id uuid references gs.executions(id) on delete set null,
  result_id uuid not null references gs.numerical_results(id),
  snapshot jsonb not null,
  token_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by text
);
create unique index share_one_active on gs.shares (execution_id) where revoked_at is null;
create index on gs.shares (expires_at);

create table gs.idempotency (
  session_id uuid not null references gs.sessions(id) on delete cascade,
  route text not null,
  key_hash text not null,
  payload_hash text not null,
  execution_id uuid references gs.executions(id) on delete cascade,
  share_id uuid references gs.shares(id) on delete cascade,
  sealed text,
  expires_at timestamptz not null,
  primary key (session_id, route, key_hash)
);
create index on gs.idempotency (expires_at);

create table gs.card_cache (
  execution_id uuid references gs.executions(id) on delete cascade,
  share_id uuid references gs.shares(id) on delete cascade,
  format text not null,
  png bytea not null,
  created_at timestamptz not null default now(),
  check ((execution_id is null) <> (share_id is null))
);
create unique index on gs.card_cache (execution_id, format) where execution_id is not null;
create unique index on gs.card_cache (share_id, format) where share_id is not null;

create table gs.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'sistema'
);
insert into gs.settings (key, value) values
  ('simulation_enabled','true'), ('sharing_enabled','true'),
  ('support_enabled','false'), ('ads_enabled','false');

create table gs.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  count int not null default 1,
  primary key (bucket, window_start)
);

create table gs.metrics_daily (
  day date not null,
  event text not null,
  dim text not null default '',
  count int not null default 0,
  primary key (day, event, dim)
);
create table gs.event_dedup (
  execution_id uuid not null references gs.executions(id) on delete cascade,
  event text not null,
  primary key (execution_id, event)
);

create table gs.admins (
  id uuid primary key,
  email text not null unique,
  password_hash text not null,
  totp_sealed text not null,
  last_totp_step bigint not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table gs.admin_sessions (
  token_hash text primary key,
  admin_id uuid not null references gs.admins(id) on delete cascade,
  expires_at timestamptz not null
);

create table gs.audit_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  target text,
  reason text,
  detail jsonb
);
create index on gs.audit_events (at desc);

create table gs.support_payments (
  id uuid primary key,
  provider text not null,
  provider_ref text not null,
  amount_cents int not null check (amount_cents > 0),
  currency text not null,
  status text not null check (status in ('confirmed','refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_ref)
);
create table gs.support_events (
  provider text not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
