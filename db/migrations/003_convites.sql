-- Convite de uso único para criar o acesso de um administrador pela própria pessoa.
create table gs.admin_invites (
  token_hash text primary key,
  email text not null,
  totp_sealed text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
insert into gs.settings (key, value) values ('manual_confirmation_long','false');
