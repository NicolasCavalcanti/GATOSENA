-- Método "selecao": escolhe, entre as candidatas dos modelos, a de melhor histórico (motor/selecao.py).
alter table gs.predictions drop constraint predictions_method_check;
alter table gs.predictions add constraint predictions_method_check check (method in ('uniform','ridge','ensemble','consensus','selecao'));
alter table gs.predictions add constraint predictions_selecao_model_check check (method <> 'selecao' or model_sha256 is not null);
