# Atualização de snapshots — contrato de integração

`payday_engine.refresh.refit_snapshot(targets, dates, *, template_snapshot, output_directory, history_sha256=None)` recebe todos os concursos 1..N. A linha i contém 60 indicadores binários e exatamente seis dezenas sorteadas. As datas são strings civis `YYYY-MM-DD`, em ordem cronológica. A história do snapshot de referência deve permanecer como prefixo exato; resultados antigos não podem ser corrigidos silenciosamente neste fluxo.

O novo snapshot usa os hiperparâmetros e a calibração existentes. Ajusta Bayes, Markov, Reservoir e a rede temporal no histórico completo, mantendo a rotina original de cada modelo. Reinicia o ensemble no prior declarado, com zero observações após o refit. Não realiza busca de hiperparâmetros, backtest ou teste de superioridade. O fluxo preserva a separação entre refit para o próximo concurso e os modelos utilizados nas avaliações históricas.

As dez variáveis exógenas são recalculadas pelo código original. Para o prefixo existente, a maior diferença absoluta em relação às variáveis armazenadas deve ser no máximo `1e-9`. Pequenas diferenças de serialização ficam registradas. A convenção lunar é 12h em `America/Sao_Paulo`, com `ephem==4.2.1`, e não o horário real de um sorteio.

O diretório de saída deve ser novo. O módulo cria um lock exclusivo ao lado do destino, escreve em um diretório temporário e recarrega os modelos com `TrainedLotteryEnsemble.load` antes de publicar. O aplicativo deve serializar atualizações e respeitar o lock; não deve criar o mesmo diretório por outro caminho enquanto o treinamento está em andamento. Uma interrupção abrupta do processo pode deixar lock e diretório temporário; a remoção deve ocorrer somente após confirmar que o processo terminou.

O módulo aceita um refit com os mesmos concursos para verificar reprodução. Na utilização normal, acrescente apenas resultados já conhecidos e verificados. O cliente deve fornecer a data anunciada para o concurso N+1. A função não consulta a internet, não completa concursos ausentes e não realiza apostas. A aceitação de dados oficiais e a substituição de um snapshot ativo pertencem à integração da aplicação.

O treinamento neural usa CPU e os controles determinísticos já existentes (o treinador original fixa uma thread). As demais operações ficam sob limite de duas threads BLAS; a contagem Torch anterior é restaurada. Equivalência bit a bit entre sistemas, bibliotecas e arquiteturas diferentes não é prometida. As versões, hashes, corte de treinamento e número de novas observações ficam em `model_card.json` e `refresh_run.json`.

## Verificação entregue pelo componente

`test_refresh.py` cobre validação do prefixo, datas, conteúdo 6/60, hashes e preservação de diretórios existentes sem precisar treinar. Estes testes não substituem a integração com Torch e os modelos reais. Para o teste integrado, execute uma vez com o snapshot completo fornecido, recarregue a saída e compare a distribuição do próximo concurso com a referência, respeitando a tolerância numérica registrada pelo pacote.

O módulo mantém a configuração original e evita duplicar `neural_fit/neural_set.pt`; grava o checkpoint único `nhits_adapted.pt` e um log JSON de treinamento. O campo legado `ticket_size=9` do card permanece por proveniência do treinamento v0.4; a escolha de 6..20 dezenas ocorre na camada de decisão externa e não muda a cardinalidade seis do resultado físico.
