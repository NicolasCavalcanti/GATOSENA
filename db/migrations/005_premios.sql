-- Valores divulgados pela CAIXA: estimativa e acumulado do próximo concurso, arrecadação e rateio dos já sorteados.
create table gs.draw_money (
  number int primary key check (number > 0),
  estimated numeric(14,2) check (estimated >= 0),
  accumulated numeric(14,2) check (accumulated >= 0),
  collected numeric(14,2) check (collected >= 0),
  quina_winners int check (quina_winners >= 0),
  quina_value numeric(14,2) check (quina_value >= 0),
  quadra_winners int check (quadra_winners >= 0),
  quadra_value numeric(14,2) check (quadra_value >= 0),
  source text not null check (source in ('caixa','admin','demo')),
  as_of timestamptz not null default now()
);
