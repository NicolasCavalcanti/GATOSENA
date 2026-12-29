# PayDay — 20 dezenas para conter as seis: protocolo de 29/12/2026

Este protocolo é registrado antes de observar as métricas do teste com 20 dezenas. É uma análise exploratória de previsões históricas e resultados que o projeto já examinou. Não é um teste confirmatório independente nem uma nova rodada de treinamento.

## Objetivo e política principal

Medir o número de concursos em que as seis sorteadas estão contidas nas 20 escolhidas antes do sorteio. Aplicar a metodologia de combinação das duas últimas previsões, preservando pesos iguais entre ensemble v0.4 e Ridge. O consenso será a política principal de aplicação futura, independentemente de qual método apresentar o melhor resultado retrospectivo.

Comparar quatro regras com o mesmo tamanho de aposta: (1) ensemble v0.4 com decisão de cobertura conjunta, (2) Ridge isolado com as 20 maiores pontuações marginais, (3) consenso equilibrado entre essas duas listas, (4) seleção uniforme reprodutível. Não ajustar pesos, parâmetros, critérios ou dezenas depois de examinar os acertos.

## Dados e recorte

Usar a interseção dos períodos de teste dos dois modelos: concursos 2480–3099, 620 concursos, de 11/05/2022 a 15/12/2026. O v0.4 tem 699 previsões de avaliação, mas seus primeiros 79 concursos não entram na comparação principal. O Ridge conserva seus parâmetros e a cadência original de reajuste a cada 50 concursos. As probabilidades históricas são as previamente salvas fora da amostra, sem retreinamento nesta tarefa.

Conferir os identificadores e os seis resultados nos dois arquivos de previsões. As limitações de contexto temporal do experimento original permanecem: datas históricas registradas não são um arquivo dos anúncios disponíveis antes de cada sorteio. A amostra contém concursos regulares e especiais; não é uma validação exclusiva da Mega da Virada.

## Regra do ensemble e do Ridge

O ensemble usa sua distribuição conjunta 6/60 e a busca por várias soluções iniciais, com trocas de uma dezena, até 25 iterações por início e tolerância 1e-12. Mudar apenas o tamanho da seleção para 20. Prioridade de empate: permutação gerada por SeedSequence([20261229, concurso, 20]). A cobertura de cada conjunto é calculada exatamente sob a distribuição estimada; a busca não garante ótimo global da mistura. O resultado deve ser pelo menos tão bom, nesse objetivo interno, quanto o top20 marginal.

O Ridge utiliza apenas seus escores marginais, com o desempate original SeedSequence([20261228, concurso]). Não converter esses escores em uma nova distribuição conjunta, não multiplicar marginais e não atribuir uma probabilidade de Sena modelada ao consenso.

## Generalização do consenso para 20

Recalcular a lista de 20 de cada modelo. Preservar todas as dezenas comuns. Entre as exclusivas, dividir as vagas restantes da forma mais equilibrada possível: metade para cada origem; quando o número de vagas for ímpar, avaliar as duas orientações da quota.

Ordenar as mesmas candidatas da união pelas marginais de cada modelo. Em um universo de M candidatas, o Borda de cada modelo é M menos a posição, com posições médias em empates exatos. O escore de consenso é a média dos dois Bordas. Maximizar sua soma; em empate, maximizar o menor total de Borda entre os dois modelos; por último, escolher o conjunto ordenado lexicograficamente menor.

A busca do consenso deve ser exata dentro dessas restrições. Preservar comuns e equilibrar origens são escolhas de composição, não condições comprovadas para aumentar a chance real de ganhar. Pontos Borda não são probabilidades. O critério é o mesmo aplicado à combinação anterior de sete, generalizado para listas de 20 e possível número ímpar de vagas.

## Referência e simulação

Sob sorteios independentes e uniformes, H segue P(H=k)=C(20,k) C(40,6-k) / C(60,6), para k=0,...,6. Sua média é 2 e a probabilidade de seis acertos é C(20,6)/C(60,6). A unidade de análise é um concurso, não cada uma das 38.760 combinações simples cobertas por uma aposta de 20.

Executar 100.000 réplicas Monte Carlo de 620 concursos, semente 20261229, por sorteio multinomial das contagens 0–6. Essa simulação de contagens é equivalente, para as métricas agregadas, a simular 620 resultados hipergeométricos por réplica. Usar a referência analítica como resultado principal e a simulação como ilustração da variabilidade.

Desfecho principal: contagem de seis acertos. Calcular cauda binomial unilateral e ajuste de Holm entre ensemble, Ridge e consenso para esse desfecho. Métricas secundárias: histograma 0–6, total/média de acertos, concursos com pelo menos quatro ou cinco e multiplicidades de prêmios. Eventuais p-valores secundários são exploratórios e ajustes separados não constituem uma correção global de todas as análises já realizadas no projeto.

Relatar concursos com exatamente 4, 5 e 6 separadamente das combinações premiadas. Para k acertos e prêmio de r acertos, a multiplicidade é C(k,r) C(20-k,6-r).

## Aplicação futura e custo

Confirmar o último e o próximo concurso na API oficial. Reutilizar as distribuições futuras previamente salvas somente se não houver resultados intermediários e a data informada para o concurso for a mesma; caso contrário, atualizar o histórico/modelo antes de aplicar. Não selecionar o método futuro pelo melhor resultado deste backtest.

Usar o preço oficial atual de R$232.560 para ilustrar o custo de uma aposta completa de 20 e do desenho hipotético de 620 apostas aos preços atuais. Não calcular lucro ou retorno histórico sem preços e rateios históricos. Uma lista de 20 usada para um desdobramento parcial não equivale à cobertura integral da aposta completa.

## Verificação e entrega

Verificar integridade das fontes, alinhamento dos concursos/targets, 20 dezenas válidas e únicas, reconstrução independente dos acertos, quotas do consenso, coerência de probabilidades e ausência de mudanças nos arquivos originais. Registrar as combinações completas, as métricas, os experimentos simulados, a previsão futura, o protocolo, o código e um relatório reproduzível.
