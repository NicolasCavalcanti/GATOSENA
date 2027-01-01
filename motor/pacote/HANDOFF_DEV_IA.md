# Instruções para o dev IA — motor PayDay v1

## Objetivo da integração

Integrar o motor entregue ao backend da aplicação, preservando o cálculo, os parâmetros e a rastreabilidade. O usuário deve conseguir selecionar o método, escolher de 6 a 20 dezenas, gerar a seleção, consultar a referência matemática e acompanhar resultados registrados antes de cada concurso.

O código já está implementado e os pesos estão no pacote. O ponto de entrada é `payday_engine.Engine.predict(request)`. A CLI oferece a mesma operação por JSON. Leia primeiro o README e execute as verificações antes de adaptar a aplicação.

## Escopo dos métodos

| ID na API | Nome na interface | Critério |
|---|---|---|
| `uniform` | Seleção aleatória de referência | Permutação determinística por concurso e tamanho |
| `ridge` | Ridge | Maiores marginais previstas por regressão regularizada |
| `ensemble` | Ensemble | Cobertura conjunta estimada pela mistura de especialistas |
| `consensus` | Consenso Ridge + ensemble | Composição equilibrada das listas dos dois modelos |

O padrão é `consensus`. Para reproduzir a metodologia mais recente, use 20 candidatos de cada modelo e 20 dezenas finais. Para reproduzir a combinação anterior de sete, use nove candidatos de cada modelo e sete dezenas finais.

## Entrada principal

```json
{
  "contest": 3100,
  "draw_date": "2027-01-01",
  "method": "consensus",
  "mode": "snapshot",
  "ticket_size": 20,
  "candidate_size": 20
}
```

Esse concurso e essa data são fixtures do snapshot arquivado, cujo histórico termina em 3099. O backend precisa obter a agenda vigente e verificar os resultados novos antes de utilizar um corte posterior. Não avançar apenas o número do concurso mantendo o histórico antigo.

Preço é opcional. Quando houver preço confirmado, acrescentar `price_per_simple_cents` e `price_as_of`. Sem esses campos, o motor retorna custo nulo. O exemplo de 600 centavos datado de 29/12/2026 é uma referência arquivada.

## Fluxo do backend

1. Carregar o histórico e o snapshot correspondentes em uma instância `Engine` por worker.
2. Validar a requisição com o schema e deixar o motor verificar datas, tamanhos, histórico e viabilidade do consenso.
3. Executar `engine.predict(request)` em serviço de cálculo no backend.
4. Persistir a resposta inteira antes do sorteio, incluindo método, data, concurso, tamanhos, versão e hashes.
5. Renderizar as dezenas e os campos com suas interpretações corretas.
6. Após o resultado oficial, usar `score_ticket` para registrar acertos e atualizar a avaliação prospectiva.

Exemplo Python:

```python
from payday_engine import Engine
from payday_engine.rules import score_ticket

engine = Engine("assets")
prediction = engine.predict(request)
# Persistir prediction com timestamp de criação antes do resultado.
# Depois da publicação oficial:
# score = score_ticket(prediction["selected_numbers"], official_six_numbers)
```

O exemplo `examples/node_usage.mjs` permite chamar a CLI a partir de Node.js, enviando JSON por stdin. Mantenha os caminhos de arquivos na configuração do servidor. Eles não fazem parte da entrada pública da previsão.

## Campos que a interface deve preservar

| Saída | Uso correto |
|---|---|
| `selected_numbers` | Dezenas inteiras, distintas e ordenadas |
| `theoretical_reference.sena_probability` | Chance combinatória de um jogo completo desse tamanho sob sorteio justo |
| `theoretical_reference.simple_combinations` | Quantidade de apostas simples cobertas |
| `theoretical_reference.cost` | Estimativa pelo preço explicitamente informado |
| `model_joint_probability` | Estimativa interna do ensemble; nulo para Ridge, consenso e uniforme |
| `model_marginals` | Marginais do modelo quando existentes; índices 0–59 correspondem a 1–60 |
| `decision` | Ranking, pontos Borda e diagnósticos de otimização |
| `candidate_decisions` | Listas e decisões dos dois componentes quando o método for consenso |
| `metadata.history_last_contest` | Último resultado observado pelo motor |
| `metadata.history_csv_sha256` | Identificação do histórico usado |

Exibir a chance matemática como referência. Quando mostrar a probabilidade do ensemble, identificá-la como estimativa experimental do modelo. Pontos Borda e marginais do Ridge não são a chance da combinação. A avaliação disponível não demonstrou vantagem preditiva real.

## Atualização e versionamento

O processo de atualização deve ser executado fora da requisição de previsão:

```bash
python -m payday_engine refit --history data/history_updated.csv --template assets/models/ensemble_through_3099 --output-dir snapshots/ensemble_updated
```

O histórico precisa conter todos os concursos desde 1 e preservar o prefixo do snapshot anterior. O comando mantém hiperparâmetros e calibração, cria arquivos em outro diretório e verifica sua leitura antes de concluir. O corte do Ridge segue a cadência original automaticamente.

Depois de validar `refresh_run.json`, ativar conjuntamente o novo CSV e o novo snapshot e criar novas instâncias do motor. Conservar a versão anterior para auditoria. A previsão seguinte deve usar `mode="snapshot"`; `replay` continua sendo uma reprodução do arquivo arquivado.

Cachear por versão do motor, hashes do histórico/snapshot, concurso, data, método, tamanho final, tamanho dos candidatos e parâmetros de preço. Evitar reutilizar uma resposta gerada sob outra data, pois calendário e Lua fazem parte do ensemble.

## Critérios de aceite

- O replay e a inferência do snapshot reproduzem as vinte dezenas de referência: **01 04 05 10 11 14 16 17 23 25 33 34 41 43 44 51 52 53 54 56**.
- O consenso de sete, com nove candidatos por componente, reproduz **05 10 11 16 33 52 54**.
- O Ridge de nove reproduz **05 11 14 16 41 44 52 54 56**.
- O ensemble de nove reproduz **05 10 11 16 23 33 34 51 53**.
- O backtest de vinte reproduz 620 concursos e as contagens de sena: ensemble 0, Ridge 0, consenso 0 e trajetória uniforme 1.
- Vinte dezenas completas cobrem exatamente **38.760** combinações; a chance de sena é **102/131.747** sob sorteio justo.
- Falta de concurso no histórico, divergência entre CSV e snapshot, números repetidos, tamanhos inválidos e data incompatível com replay produzem erro explícito.
- Uma redução inviável do consenso produz erro, preservando a regra de manter todas as dezenas comuns.
- O resultado retornado pela API permanece JSON estrito, com probabilidade conjunta nula onde não existe modelo conjunto.
- Os testes da entrega passam no ambiente utilizado pela aplicação.

## Avaliação contínua

O histórico incluído é uma base exploratória já analisada. Para acompanhar desempenho futuro, registrar antecipadamente cada seleção, bloquear a versão usada e calcular as métricas após o resultado. Comparar métodos usando o mesmo tamanho de jogo, os mesmos concursos e as mesmas condições de cobertura.

Uma seleção de vinte dezenas equivale ao jogo completo somente quando suas 38.760 combinações simples estão cobertas. Uma redução com menos combinações precisa de outra informação de cobertura. O comando `expand` exporta a expansão completa; não há otimizador de fechamento reduzido neste pacote.

## Entrega esperada do dev IA

Conectar o SDK ou a CLI ao backend existente; criar a apresentação dos resultados; integrar a fonte de resultados e agenda; persistir previsões e acertos; automatizar a atualização de snapshots em processo separado; executar os critérios de aceite; documentar a configuração e o procedimento de atualização. O motor de cálculo pode permanecer em Python, mesmo que o restante da aplicação use Node.js.

O pacote não registra apostas nem realiza pagamentos. Sua responsabilidade é calcular, explicar e auditar as seleções.
