-- O painel passa a pedir só e-mail e senha. As colunas do autenticador ficam sem uso, para poder voltar atrás.
alter table gs.admins alter column totp_sealed drop not null;
