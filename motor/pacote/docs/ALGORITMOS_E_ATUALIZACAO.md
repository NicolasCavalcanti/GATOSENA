# Motor PayDay: algoritmos, probabilidades e atualização

Este documento descreve o código entregue em `src/payday_engine` e os componentes preservados em `src/payday/lottery`. O motor calcula seleções de 6 a 20 dezenas, probabilidades combinatórias, resultados de jogos e avaliações reproduzíveis. Os modelos experimentais não demonstraram vantagem preditiva real na avaliação histórica disponível.

## 1. Contrato dos dados e da execução

- Universo: dezenas inteiras de 1 a 60; cada resultado possui exatamente seis dezenas distintas.
- Histórico: CSV completo, em ordem, com colunas `contest,date,n1,n2,n3,n4,n5,n6`; concursos consecutivos desde 1 e datas civis `YYYY-MM-DD`.
- Matrizes internas: uma linha por concurso, 60 indicadores binários; índice 0 corresponde à dezena 1.
- Uma previsão para o concurso `t` recebe somente resultados até `t-1`. O motor exige que `t` seja o próximo concurso do histórico carregado.
- A data do concurso é fornecida pelo chamador, deve ser posterior à última data conhecida e não é consultada automaticamente.
- Um `Engine` mantém entradas imutáveis e caches locais. Use uma instância por worker e recrie-a quando ativar outro histórico ou snapshot.

O pacote arquiva o histórico até o concurso 3099, de 15/12/2026. O concurso 3100 e a data `2027-01-01` pertencem à consulta e aos arquivos de referência de 29/12/2026; este empacotamento não fez uma nova consulta para confirmar a agenda. O histórico tem proveniência e verificações oficiais parciais documentadas; não se deve apresentar todos os concursos como individualmente revalidados aqui.

## 2. Duas formas de executar a seleção

| Modo | Cálculo realizado | Restrição |
|---|---|---|
| `snapshot` | Executa os pesos do ensemble e/ou ajusta o Ridge conforme a cadência congelada | Somente o próximo concurso; data anunciada fornecida pelo chamador |
| `replay` | Reutiliza as distribuições arquivadas e executa novamente a camada de seleção | Exatamente o concurso, a data e o histórico da previsão arquivada |

O modo `replay` não é uma atualização. Alterar apenas a data ou o número do concurso no JSON não transforma uma distribuição antiga em previsão nova. O modo `snapshot` admite uma data futura válida para calcular suas variáveis condicionais, mas isso não verifica se a data foi anunciada oficialmente.

Os métodos aceitos são `uniform`, `ridge`, `ensemble` e `consensus`. `ticket_size` indica o tamanho final. Para consenso, `candidate_size` indica quantas dezenas cada modelo oferece à combinação; seu padrão é igual ao tamanho final. Assim, `candidate_size=9,ticket_size=7` reproduz a combinação anterior das duas listas de nove, enquanto `candidate_size=20,ticket_size=20` reproduz o estudo de vinte.

## 3. Ridge: protocolo preservado

O vetor de entrada reúne os 60 indicadores dos três últimos resultados, do mais recente ao mais antigo: 180 variáveis. A regressão possui 60 saídas, uma por dezena. Calendário e Lua não entram neste modelo.

O ajuste minimiza a perda quadrática com penalização L2:

\[
\min_{B,b}\;\|Y-XB-\mathbf1b^\top\|_F^2+1000\|B\|_F^2.
\]

A implementação usa `Ridge(alpha=1000, fit_intercept=True, solver="cholesky")`. A documentação oficial do estimador está em [scikit-learn: Ridge](https://scikit-learn.org/stable/modules/generated/sklearn.linear_model.Ridge.html); o comportamento entregue é determinado pelo código e pelas versões fixadas no pacote.

Os primeiros 200 concursos formam o aquecimento. A primeira linha de treinamento prevê o concurso 201. Os coeficientes são ajustados em blocos de 50 concursos, com âncora fixa 2479. Para histórico conhecido até `N`:

\[
c(N)=2479+50\left\lfloor\frac{N-2479}{50}\right\rfloor.
\]

O treinamento usa os alvos 201 até `c(N)`, inclusive. A entrada da previsão usa sempre os três resultados mais recentes, até `N`. Para `N=3099`, o corte dos coeficientes é 3079, embora a entrada use 3099, 3098 e 3097. Ajustar silenciosamente até 3099 mudaria o protocolo original. O primeiro concurso suportado por essa versão congelada é 2480.

As saídas brutas são limitadas a `[1e-6,1-1e-6]`. Depois, um deslocamento comum nos logits, encontrado por 60 bisseções, força a soma das marginais a seis:

\[
p_i=\operatorname{sigmoid}(\operatorname{logit}(q_i)+\delta),\qquad \sum_{i=1}^{60}p_i=6.
\]

Essa transformação preserva a ordenação. A escolha usa as maiores marginais; empates exatos seguem `SeedSequence([20261228, contest])`. São marginais estimadas, não uma distribuição conjunta dos seis números. Por isso, `model_joint_probability` é `null` no Ridge: não multiplicar essas marginais para fabricar uma chance de sena.

## 4. Ensemble: modelos, distribuição e seleção

O snapshot preserva cinco especialistas. O Markov tem dois estados, de modo que a distribuição final contém seis componentes.

| Especialista | Configuração congelada principal |
|---|---|
| Uniforme | Todas as combinações de seis têm a mesma probabilidade |
| Frequência Bayesiana | `prior_strength=10000` |
| Markov | 2 estados; prior de emissão 3000; 15 iterações; seed 20261228 |
| Reservoir | 128 unidades; raio espectral 0,85; leak 0,3; input scale 0,15; burn-in 100; ridge 1000; shrink 0,05 |
| Rede temporal adaptada | lookback 64; horizonte de treino 3; width 64; dropout 0,1; 1 época; learning rate 0,001; weight decay 0,05; batch 128; seed 20261228 |

O ensemble adaptativo usa `eta=0.05`, `share=0.001` e prior uniforme de 0,8. Após o refit completo, os outros quatro especialistas recebem 0,05 cada e o contador de observações volta a zero. No backtest original, o estado adaptativo avançava somente depois de observar cada resultado; a inferência de um snapshot fixo não atualiza o estado entre chamadas.

O Reservoir utiliza 310 variáveis causais: último resultado, frequências nas janelas 5/20/100, intervalos desde a última ocorrência e dez variáveis exógenas. A rede temporal usa sua janela histórica e as variáveis exógenas. A referência lunar é 12h em `America/Sao_Paulo`, uma convenção de cálculo, não o horário observado do sorteio. Não há meteorologia ou medições físicas do equipamento neste motor.

Cada componente descreve conjuntos de cardinalidade fixa seis. Para logits `z`, pesos positivos `a_i=exp(z_i)` e conjunto sorteado `D`:

\[
P_j(D)=\frac{\prod_{i\in D}a_{ji}}{e_6(a_{j1},\ldots,a_{j60})},\quad |D|=6,
\qquad P(D)=\sum_j w_jP_j(D).
\]

`e_6` é o polinômio simétrico elementar de grau seis. O código o calcula por programação dinâmica em escala logarítmica, evitando enumerar as 50.063.860 combinações. A mistura combina probabilidades normalizadas, não uma média de logits.

Para um jogo `S` com `k` dezenas, a probabilidade interna de conter os seis números é:

\[
P(D\subseteq S)=\sum_jw_j\frac{e_6(a_{j,S})}{e_6(a_{j,1:60})}.
\]

A camada de seleção maximiza essa expressão: para um único componente, usa as maiores pontuações; para mistura, faz busca local com múltiplos inícios e trocas de uma dezena, até 25 iterações, com tolerância `1e-12`. Inclui o jogo formado pelas maiores marginais entre os pontos iniciais. A prioridade de empate usa `SeedSequence([20261229, contest, ticket_size])`.

O resultado informa o limite superior calculado e o intervalo até ele. A busca de mistura não promete ótimo global. `model_joint_probability` expressa a distribuição ajustada pelo modelo; não substitui a referência matemática de um sorteio justo nem comprova aumento real de chance. O shrink neural 0,05 é aplicado uma única vez; o Reservoir já aplica seu próprio shrink.

## 5. Consenso: combinação exata sob regras de composição

Sejam `E` e `R` as listas de candidatos do ensemble e do Ridge, `U=E∪R` e `C=E∩R`:

1. Preservar todas as dezenas comuns `C`.
2. Dividir as vagas restantes da forma mais equilibrada possível entre os exclusivos de `E` e de `R`.
3. Se o número de vagas for ímpar, avaliar as duas orientações das cotas.
4. Ordenar as dezenas de `U` pelas marginais de cada modelo, usando posto médio nos empates exatos.
5. Atribuir pontos Borda `|U|-posto` e maximizar a soma da média dos pontos dos dois modelos.
6. Em empate, maximizar o menor total Borda entre os modelos; persistindo, escolher a lista ordenada lexicograficamente menor.

O algoritmo resolve exatamente esse problema restrito, usando programação dinâmica nos empates de fronteira. Não é um otimizador da probabilidade real da sena. Os pontos Borda não são probabilidades. O consenso retorna `model_joint_probability=null` e não cria uma média artificial de marginais como previsão conjunta.

Se a interseção contiver mais dezenas que o tamanho final, o problema é inviável sob a regra de preservar todas as comuns. O motor retorna erro; a integração não deve remover comuns silenciosamente. Também não deve substituir `candidate_size=9,ticket_size=7` por duas listas de sete, porque isso muda o universo e a otimização.

## 6. Probabilidade exata, custo e expansão completa

Sob sorteios justos e independentes, o número de acertos `H` de qualquer jogo fixo com `k` dezenas segue:

\[
P(H=h)=\frac{\binom{k}{h}\binom{60-k}{6-h}}{\binom{60}{6}},\qquad
P(H=6)=\frac{\binom{k}{6}}{\binom{60}{6}},\qquad E[H]=\frac{6k}{60}.
\]

Para vinte dezenas: `C(20,6)=38.760` combinações simples, probabilidade de sena `38.760/50.063.860 = 102/131.747`, aproximadamente `0,0774211%` ou uma em `1.291,6373`. Todas as escolhas de vinte dezenas têm essa referência sob a hipótese de sorteio justo.

O comando `expand` exporta as 38.760 combinações, sem redução. Escolher vinte dezenas e registrar apenas `m` combinações simples distintas cobre `m/50.063.860` dos resultados possíveis. Condicionado aos seis sorteados estarem dentro das vinte, a cobertura desse subconjunto é `m/38.760`. A garantia condicional de cobertura total só vale quando todas as combinações estão cobertas.

Se o jogo completo de tamanho `k` tiver `h` acertos, a quantidade de combinações premiadas com exatamente `r` acertos é `C(h,r) × C(k-h,6-r)`, para `r=4,5,6`. Com vinte dezenas e seis acertos, são uma sena, 84 quinas e 1.365 quadras. Essas contagens não determinam valores de prêmios.

O custo é `C(k,6) × preço_unitário`. A API recebe o preço em centavos inteiros e exige uma data de referência. O valor de 600 centavos no arquivo de 29/12/2026 é um dado arquivado, não uma consulta de preço atual; sem preço explícito, `cost` fica `null`.

## 7. Simulação e backtest entregues

`simulate` gera uma referência de sorteios justos. Cada réplica amostra as contagens de 0 a 6 acertos por distribuição multinomial, equivalente a simular cada resultado hipergeométrico individualmente. O padrão é 100.000 réplicas de 620 concursos, seed 20261229. Isso mede variabilidade aleatória; não treina modelos nem descobre dezenas futuras.

`backtest` reproduz previsões cronológicas arquivadas para os concursos 2480–3099. As quatro seleções são calculadas antes de consultar o resultado de cada linha. O snapshot final ajustado até 3099 não é aplicado retrospectivamente aos concursos anteriores. O comando não refaz os treinamentos originais.

Na reprodução de vinte dezenas, ensemble, Ridge e consenso tiveram zero concursos com os seis números dentro do jogo. A trajetória uniforme teve um. As médias foram, respectivamente, 2,0548; 1,9597; 2,0081; e 2,0532 para uniforme. Esses dados não estabelecem superioridade preditiva. O teste de sena utiliza cauda binomial unilateral e ajuste Holm entre os três modelos; não é uma correção de todas as análises realizadas no projeto.

Alterar tamanhos ou critérios e observar de novo esse histórico continua sendo análise exploratória. Um resultado confirmatório exige previsões registradas antes de novos concursos e regras de avaliação definidas previamente.

## 8. Comandos de integração

Execute os exemplos a partir da raiz do pacote, após instalar as dependências descritas no README. `python -m payday_engine` usa o módulo instalado; em execução direta a partir do fonte, configure `PYTHONPATH=src`.

```bash
python -m payday_engine check-bundle --root .
python -m payday_engine theory --size 20
python -m payday_engine simulate --size 20 --contests 620 --replicates 100000 --seed 20261229
python -m payday_engine backtest --assets assets --size 20 --output-dir outputs/backtest20
```

Exemplo de arquivo `request.json` para reproduzir a seleção arquivada:

```json
{"contest":3100,"draw_date":"2027-01-01","method":"consensus","mode":"replay","ticket_size":20,"candidate_size":20}
```

```bash
python -m payday_engine predict --assets assets --request request.json --output outputs/replay20.json
```

Para executar os pesos sobre esse mesmo corte, use `mode="snapshot"` e as dependências completas. O pacote carrega oito arquivos do snapshot: card, histórico, Bayes, Markov, Reservoir, checkpoint neural, calibração neural e estado inicial do ensemble. O carregador neural utiliza `torch.load(..., map_location="cpu", weights_only=True)`, conforme a [documentação oficial do PyTorch](https://docs.pytorch.org/docs/2.16/generated/torch.load.html); mantenha a configuração e a verificação de integridade ao integrar.

## 9. Atualização após um resultado novo

1. Obter e verificar externamente o resultado oficial; acrescentar a linha ao CSV completo, sem lacunas, duplicações ou alterações silenciosas no prefixo.
2. Criar um novo snapshot, mantendo os hiperparâmetros congelados. O diretório de saída deve ser novo.
3. Validar o relatório `refresh_run.json` e o novo corte; carregar o histórico e snapshot correspondentes em uma nova instância do motor.
4. Informar o próximo concurso e sua data anunciada em um novo JSON com `mode="snapshot"`.
5. Registrar a previsão, suas entradas, hashes e versão antes de conhecer o resultado; atualizar a avaliação somente depois da divulgação oficial.

```bash
python -m payday_engine refit --history data/history_updated.csv --template assets/models/ensemble_through_3099 --output-dir snapshots/ensemble_updated
python -m payday_engine predict --assets assets --history data/history_updated.csv --snapshot snapshots/ensemble_updated --request request_next.json --output outputs/next_prediction.json
```

O Ridge usa o novo CSV e recalcula seu corte de 50 concursos automaticamente; não exige checkpoint separado. A atualização do ensemble aceita apenas histórico que preserve exatamente o prefixo do template. Permite refit do mesmo histórico para reprodução. Recalcula as variáveis exógenas e exige diferença máxima de `1e-9` no prefixo armazenado.

O refit prepara a saída em diretório temporário, usa lock exclusivo e recarrega todos os componentes antes de publicar. A integração deve serializar esse processo e respeitar o lock. Ativar o novo snapshot na aplicação é responsabilidade do backend; o comando não altera uma configuração de produção por conta própria.

Foi executado um refit integrado com os mesmos 3099 concursos. O processo concluiu, recarregou os pesos e encontrou diferença zero nas variáveis exógenas; a evidência está em `verification/refresh_integration.json`. Isso verifica funcionamento do motor, não desempenho preditivo futuro.

As saídas da CLI são JSON; erros tratados retornam código de processo 2 e objeto `error`. Arquivos e diretórios de saída existentes são preservados. O motor não baixa resultados, confirma agenda, cadastra apostas ou efetua pagamentos.
