# Revisão técnica independente — motor PayDay

Revisão do código existente em 29/12/2026. Este documento descreve contratos de integração e limites verificados no código; não introduz um novo modelo estatístico.

## 1. Mínimo para inferência real do ensemble

Copiar os módulos `inference.py`, `environment.py`, `evaluation.py`, `regime_models.py`, `reservoir_set.py`, `neural_set.py`, `training_features.py`, `set_distribution.py` e `ticket_selection.py`, preservando seus imports relativos e os arquivos `__init__.py` do pacote. `inference_nine.py` não é necessário para uma API genérica: essa classe fixa nove dezenas e seu objetivo no retorno. O seletor `TicketSelector` aceita tamanho genérico.

Dependências da cadeia de imports: NumPy, SciPy, OpenPyXL, PyTorch, `ephem==4.2.1`, base de fusos IANA (pacote `tzdata` para instalações sem essa base, especialmente Windows). OpenPyXL é importado no topo de `training_features.py`, embora o modo de inferência não abra uma planilha. Pandas, Statsmodels, Matplotlib e Markdown2 não são necessários para essa cadeia de inferência. A reprodução do script de avaliação existente também usa Pandas.

Do snapshot `runs/megasena_nine_v04/refit_through_3099/`, manter:

- `model_card.json`;
- `observed_history.npz`;
- `bayes_frequency.json`;
- `markov_switching.json`;
- `reservoir.npz`;
- `nhits_adapted.pt`;
- `nhits_calibration.json`;
- `ensemble_initial_state.json`.

O diretório `neural_fit/` guarda outro checkpoint de aproximadamente 4,9 MB e um log; não é necessário para carregar ou executar a inferência. Os oito arquivos acima somam aproximadamente 5,6 MB antes de compressão. Não é preciso transportar os coletores, arquivos de clima, banco SQL, relatórios ou planilhas originais para inferir com esse snapshot.

## 2. Carregamento e validade temporal

`TrainedLotteryEnsemble.load(directory)` valida resultados binários 6/60, histórico contíguo de concursos começando em 1, datas em ordem, dez variáveis exógenas finitas, corte comum dos modelos e histórico, configurações dos modelos e estatísticas suficientes do Bayes. O carregamento PyTorch usa `weights_only=True`, CPU e parâmetros estritos; preservar esse comportamento.

`predict_distribution(draw_date, contest_number)` somente aceita o concurso imediatamente posterior ao corte do snapshot e uma data civil posterior à última data observada. O snapshot incluído termina no concurso 3099, em 15/12/2026, portanto aceita apenas 3100. Ele não consulta a CAIXA, não confirma a agenda, não incorpora resultados e não treina. Chamadas repetidas não avançam o estado. O código acrescenta uma linha de alvo composta por NaN, cujas dezenas não são usadas, e calcula as variáveis causais para o novo instante.

Uma API de produto precisa rejeitar um concurso 3101 com esse snapshot. Alterar o nome de uma pasta, o número no JSON ou o metadado não atualiza o modelo. Tampouco se deve reutilizar uma distribuição congelada para outra data: calendário e Lua fazem parte do ensemble. No modo de reprodução congelada, exigir o mesmo concurso e a mesma data registrados. No modo de inferência, receber explicitamente a data anunciada.

## 3. Mistura e probabilidades

Há cinco especialistas, na ordem `uniform`, `bayes_frequency`, `reservoir`, `nhits_adapted`, `markov_switching`. O Markov tem dois estados, totalizando seis componentes na distribuição final. O peso de um estado é multiplicado pelo peso do especialista; os componentes são uma mistura de distribuições sobre conjuntos de exatamente seis dezenas. Não calcular a média dos logits.

O snapshot de refit reinicia o ensemble em 80% uniforme e 5% para cada outro especialista, com zero observações após o refit. Isso é distinto dos pesos adaptativos utilizados durante o backtest. Preservar os dois contextos nos metadados.

A redução dos logits neurais por 0,05 é aplicada uma vez pelo wrapper, a partir do cartão do modelo. O Reservoir já aplica sua redução ao retornar logits; não reduzi-lo novamente. Os logits de cada componente não são probabilidades marginais independentes: a normalização é condicional à cardinalidade seis. As marginais corretas vêm de `SetMixturePrediction`/`inclusion_probabilities` e somam seis.

O seletor calcula exatamente a probabilidade *interna ao modelo* de os seis sorteados caberem no conjunto escolhido. Essa probabilidade não é uma comprovação de vantagem real. Ridge produz marginais e consenso produz uma pontuação Borda; nenhum dos dois fornece uma distribuição conjunta. Seus campos de probabilidade conjunta devem ficar nulos, com interpretação explícita. A chance combinatória uniforme é um campo separado e bem definido para todos os métodos.

## 4. Seleção das dezenas

Para o ensemble, chamar `TicketSelector(weights, component_logits, draw_size=6).select(...)`. O tamanho aceito pelo módulo genérico vai de seis a sessenta, mas a interface Mega-Sena deve restringir seis a vinte. A regra utilizada nas avaliações do projeto é: semente 20261229; permutação NumPy `SeedSequence([seed, contest_number, ticket_size])`; 25 iterações; tolerância de melhora no logaritmo da probabilidade igual a 1e-12.

Um componente isolado é resolvido exatamente pelas maiores pontuações. Uma mistura usa busca local determinística com múltiplos pontos iniciais e trocas de uma dezena. Preservar os campos `local_optimum_verified`, `global_optimum_guaranteed`, limite superior e diferença de otimização. Esse limite não é um intervalo de confiança estatístico. O cartão do snapshot foi originalmente registrado para nove dezenas; a interface genérica deve explicitar que reutiliza a distribuição v0.4 e aplica uma decisão de tamanho diferente, sem rebatizar a calibração como um novo treinamento.

Ridge mantém sua própria semente e regra de desempate (20261228 e vetor de números aleatórios por concurso). Usar a semente/permutação do ensemble no Ridge altera o protocolo.

## 5. Consenso e dois tamanhos distintos

`combine_consensus` recebe duas listas de mesmo comprimento, suas marginais de 60 posições e um tamanho de saída. A API precisa distinguir:

- `candidate_size`: quantidade selecionada individualmente por ensemble e Ridge;
- `ticket_size`: quantidade no resultado final do consenso.

Reproduzir o caso anterior de sete dezenas exige `candidate_size=9` e `ticket_size=7`. Duas listas de sete dezenas combinadas em sete configuram outro problema e podem produzir outro conjunto. Para vinte dezenas, ambos os tamanhos são vinte.

A regra mantém todas as dezenas comuns, reparte as vagas restantes igualmente entre os exclusivos de cada modelo e avalia ambas as orientações quando a divisão é ímpar. Os pontos Borda são calculados dentro da união, com média de ranks nos empates exatos. O objetivo é maximizar a soma média dos pontos, em seguida maximizar o menor total por modelo e finalmente escolher a lista ordenada lexicograficamente menor. O módulo usa programação dinâmica e resolve exatamente esse problema restrito de composição, não a probabilidade real de acerto.

É necessário rejeitar pedidos cujo tamanho seja menor que a interseção ou maior que a união. Não reduzir a interseção nem relaxar cotas silenciosamente. Exemplo: listas idênticas de nove dezenas não podem produzir sete mantendo todas as comuns. O módulo já emite `ValueError`; converter em erro claro de contrato, sem substituir por um conjunto aleatório.

## 6. Contrato sugerido

Uma requisição deve conter versão de contrato, método (`uniform`, `ridge`, `ensemble`, `consensus`), tamanho final, concurso e data civil; consenso também aceita tamanho candidato explícito. O chamador escolhe modo congelado ou inferência, sem fallback silencioso entre eles. Preço unitário e data de referência do preço, se informados, são parâmetros de orçamento; não alteram as dezenas.

O retorno precisa distinguir: dezenas ordenadas e únicas; tipo e versão dos modelos; corte das informações; corte do treinamento dos parâmetros Ridge; data/competição alvo; modo de execução; semente/regra de desempate; marginais quando existentes; pontuação de composição quando existente; probabilidade conjunta interna ao ensemble quando existente; probabilidades e combinatória uniformes; diagnóstico de otimização; hashes dos arquivos de entrada; estado de evidência estatística.

Aceitar apenas inteiros reais para concursos/tamanhos/dezenas, excluindo booleanos. Rejeitar datas com horário ou formatos não canônicos. Validar todos os vetores, inclusive valores não finitos, pesos negativos, formas diferentes de 60 e entradas duplicadas. A lógica não deve depender de variável global aleatória, horário atual ou histórico de requisições. Usar `allow_nan=False` ao serializar JSON.

O motor não precisa fazer chamadas de rede para funcionar com os dados incluídos. A integração HTTP pode mapear erros de validação para 400/422 e corte incompatível para um erro específico de atualização obrigatória; não retornar sucesso com outro concurso ou método.

## 7. Refit não é atualização automática já pronta

O código original `train_experiment.refit_all` fixa a pasta `refit_through_3099`, e `train_nine` também assume um experimento com corte final conhecido. Para uma operação genérica, corrigir explicitamente o destino com o concurso real, validar a continuidade do histórico e manter os hiperparâmetros congelados. Alterações de hiperparâmetros exigem nova versão e avaliação temporal separada.

Um refit completo reinicia os pesos do ensemble; atualizar apenas Bayes/Markov/ensemble depois de cada sorteio é outro procedimento operacional e precisa de checkpoint próprio, cuja lógica não é implementada pelo wrapper de inferência incluído. Não escrever “aprendizado automático contínuo” como capacidade entregue sem implementar e testar esse fluxo.

## 8. Verificações prioritárias

1. Reproduzir as listas douradas: ensemble9, Ridge9, consenso9→7 e consenso20→20, com seus dados e sementes originais.
2. Comparar inferência do ensemble carregado com a distribuição congelada, sob a mesma data alvo, com tolerância numérica explícita.
3. Verificar `sum(marginals)=6`, normalização da distribuição de acertos e igualdade das probabilidades uniformes com a hipergeométrica exata.
4. Exercitar rejeição de datas/concursos incompatíveis, números duplicados, tipos booleanos, NaN e consenso inviável.
5. Recalcular os acertos do backtest a partir dos conjuntos congelados; não treinar nos 3099 resultados e alegar que esse refit previu os concursos passados.
6. Verificar o manifesto de hashes e a instalação do pacote em diretório separado, sem dependência de caminhos da conversa.

## Fontes internas inspecionadas

- `recovered/v04/PayDay/src/payday/lottery/inference.py`, `inference_nine.py`, `ticket_selection.py`, `set_distribution.py`.
- `recovered/v04/PayDay/src/payday/lottery/training_features.py`, `environment.py`, `evaluation.py`, `regime_models.py`, `reservoir_set.py`, `neural_set.py`, `train_experiment.py`, `train_nine.py`.
- `recovered/v04/PayDay/runs/megasena_nine_v04/refit_through_3099/model_card.json`.
- `work/twenty_consensus.py`, `work/run_twenty.py`, `twenty_inputs/source_ensemble.json`, `twenty_inputs/source_ridge.json`.
