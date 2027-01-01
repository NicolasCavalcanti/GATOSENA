# PayDay — motor de cálculo para o dev IA

**Versão 1.0.0 · pacote de 29/12/2026 · Python 3.12 · Mega-Sena 6/60.**

Este pacote contém código executável, pesos treinados, histórico, contratos JSON e exemplos de integração. Ele implementa os métodos usados no projeto: Ridge, ensemble, consenso entre os dois e seleção uniforme de referência. A camada de decisão aceita jogos completos de **6 a 20 dezenas**.

Comece por **`HANDOFF_DEV_IA.md`**. O detalhamento matemático e o fluxo de atualização estão em **`docs/ALGORITMOS_E_ATUALIZACAO.md`**.

## O que está pronto

| Recurso | Implementação |
|---|---|
| Inferência do ensemble | Pesos reais de cinco especialistas; mistura com seis componentes |
| Ridge | Três resultados anteriores, 180 variáveis, alpha 1000, cadência original de 50 concursos |
| Consenso | Borda com pesos iguais, preservação das dezenas comuns e cotas equilibradas |
| Seleção de 6–20 dezenas | Objetivo de cobertura conjunta no ensemble; ranking no Ridge; composição no consenso |
| Probabilidades combinatórias | Distribuição exata de acertos, chance de sena e combinações simples |
| Simulação | Referência Monte Carlo reproduzível; padrão de 100.000 réplicas de 620 concursos |
| Backtest | Reprodução das distribuições anteriores ao sorteio para 620 concursos |
| Atualização | Novo snapshot após acrescentar resultados ao histórico, sem reescolher hiperparâmetros |
| Conferência de jogos | Acertos e contagem de senas, quinas e quadras do jogo completo |
| Expansão | CSV com todas as combinações de seis cobertas por um jogo |
| Integração | SDK Python, CLI JSON, exemplo Node.js e schemas de entrada/saída |

O histórico fornecido termina no concurso **3099, de 15/12/2026**. Os exemplos de previsão usam **3100 / 2027-01-01**, conforme o registro arquivado da fonte oficial em 29/12/2026. A entrega não fez nova consulta de agenda. Para concursos seguintes, atualize os resultados, gere outro snapshot e informe a data anunciada.

## Instalação rápida: reprodução e Ridge

Execute na raiz extraída do ZIP. Use um ambiente virtual separado, pois o pacote inclui componentes do namespace `payday` preservados do projeto.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-base.txt
python -m pip install --no-deps -e .
python -m payday_engine check-bundle --root .
python -m payday_engine predict --assets assets --request examples/consensus20_replay.json
```

No Windows, ative o ambiente com `.venv\Scripts\Activate.ps1`. A configuração completa foi verificada em Python 3.12 com PyTorch CPU em Linux; em outro sistema, selecione a distribuição oficial compatível e execute os testes de reprodução.

A instalação básica executa Ridge, escolhas uniformes, replay das distribuições, consenso, regras combinatórias, simulações e backtest. Ela permite conferir a integração antes de carregar a rede neural.

## Instalação completa: pesos e retreinamento

No mesmo ambiente:

```bash
python -m pip install -r requirements-full.txt
python -m pip install -r requirements-torch-cpu.txt
python -m payday_engine predict --assets assets --request examples/consensus20_snapshot.json
```

As versões principais estão fixadas. O arquivo de PyTorch usa o índice oficial CPU e `torch==2.16.0+cpu`. Esse é o runtime de referência dos pesos. Não é necessário baixar outros modelos nem obter chaves de API.

## Uso em Python

```python
from payday_engine import Engine

engine = Engine("assets")
result = engine.predict({
    "contest": 3100,
    "draw_date": "2027-01-01",
    "method": "consensus",
    "mode": "snapshot",
    "ticket_size": 20,
    "candidate_size": 20
})

print(result["selected_numbers"])
print(result["theoretical_reference"]["sena_probability"])
```

Resultado de referência das vinte dezenas:

**01 04 05 10 11 14 16 17 23 25 33 34 41 43 44 51 52 53 54 56**

O exemplo é uma verificação reproduzível do snapshot entregue. O resultado não representa vantagem demonstrada sobre outras escolhas de vinte dezenas.

Para repetir a combinação anterior de sete dezenas, use **`candidate_size=9` e `ticket_size=7`**. O padrão usa listas de candidatos do mesmo tamanho do jogo final. Se as dezenas comuns ultrapassarem o tamanho final, o motor retorna erro, pois a regra de preservar todas as comuns fica inviável.

## Contrato resumido

| Campo de entrada | Tipo e uso |
|---|---|
| `contest` | Inteiro; concurso imediatamente após o último resultado carregado |
| `draw_date` | Data civil `YYYY-MM-DD`, fornecida pelo backend a partir da agenda verificada |
| `method` | `uniform`, `ridge`, `ensemble` ou `consensus`; padrão `consensus` |
| `mode` | `snapshot` para calcular pelos modelos; `replay` para a distribuição arquivada exata |
| `ticket_size` | Inteiro de 6 a 20 |
| `candidate_size` | Inteiro de 6 a 20, pelo menos `ticket_size`; diferença permitida somente no consenso |
| `price_per_simple_cents` + `price_as_of` | Opcionais em conjunto; valor inteiro e data da referência de preço |

`docs/request.schema.json` descreve a estrutura; o código acrescenta verificações de calendário, coerência do histórico e viabilidade do consenso. `docs/response.schema.json` define o envelope da resposta. Os arquivos `examples/*.response.json` mostram saídas efetivamente geradas.

Mantenha os três tipos de saída separados na aplicação:

- `theoretical_reference`: probabilidade combinatória exata sob sorteio justo e custo com o preço informado.
- `model_joint_probability`: probabilidade interna do ensemble; fica `null` nos demais métodos.
- `decision`: critério de seleção, ranking, pontos de consenso e informações da otimização.

Marginais do Ridge e pontos Borda não são percentuais de chance da combinação. `real_world_predictive_advantage_established` permanece `false`.

## CLI disponível

```bash
python -m payday_engine --help
python -m payday_engine theory --size 20
python -m payday_engine simulate --size 20 --contests 620 --replicates 100000
python -m payday_engine backtest --assets assets --size 20 --output-dir output/backtest20
python -m payday_engine score --ticket "1,4,5,10,11,14,16,17,23,25,33,34,41,43,44,51,52,53,54,56" --actual "1,4,5,10,11,14"
python -m payday_engine expand --ticket "1,4,5,10,11,14,16,17,23,25,33,34,41,43,44,51,52,53,54,56" --csv output/combinacoes20.csv
```

O `actual` acima é apenas uma entrada ilustrativa de conferência, sem associação a concurso real. `expand` exporta 38.760 linhas de combinações para vinte dezenas; o comando não registra apostas.

Uma entrada também pode chegar por stdin: `predict --assets assets --request -`. A CLI devolve JSON em stdout; erros tratados retornam `{"error":{"type":"...","message":"..."}}` e código 2. Erros de sintaxe do próprio parser de argumentos seguem o comportamento de `argparse`. Arquivos e diretórios de saída já existentes são preservados.

O exemplo Node.js chama o Python com argumentos separados e sem shell:

```bash
PYTHON=.venv/bin/python node examples/node_usage.mjs
```

Para tráfego frequente, mantenha uma instância Python por worker e reaproveite seus caches. O exemplo de processo filho é uma referência simples de integração, não um servidor HTTP pronto.

## Atualização após novo resultado

O CSV usa exatamente o cabeçalho:

```csv
contest,date,n1,n2,n3,n4,n5,n6
```

Acrescente resultados verificados ao histórico completo, conservando o prefixo. Depois:

```bash
python -m payday_engine refit --history data/history_updated.csv --template assets/models/ensemble_through_3099 --output-dir snapshots/ensemble_updated
python -m payday_engine predict --assets assets --history data/history_updated.csv --snapshot snapshots/ensemble_updated --request request_next.json
```

O novo JSON deve usar `mode="snapshot"`, o próximo concurso e sua data anunciada. O backend escolhe quando ativar a dupla histórico/snapshot. A instância antiga continua vinculada aos arquivos que carregou; crie outra instância para ativar o novo corte. O modo replay continua vinculado à referência arquivada.

## Verificação e evidência

```bash
python -m unittest discover -s tests -v
python scripts/verify_delivery.py
python scripts/verify_delivery.py --full
```

A opção `--full` acrescenta a inferência dos pesos e a reprodução do backtest. O verificador usa um diretório temporário para seus resultados e não altera as referências. A atualização integrada com os mesmos 3099 concursos também foi executada; seu registro está em `verification/refresh_integration.json`.

O backtest reproduzido de vinte dezenas obteve:

| Método | Média de acertos | Concursos com exatamente 5 acertos | Concursos com 6 acertos |
|---|---:|---:|---:|
| Ensemble | 2,05484 | 5 | 0 |
| Ridge | 1,95968 | 14 | 0 |
| Consenso | 2,00806 | 9 | 0 |
| Uniforme com seed fixa | 2,05323 | 11 | 1 |

São 620 concursos, de 2480 a 3099. O histórico já foi examinado no projeto; a avaliação é exploratória. Esses resultados não estabelecem superioridade dos modelos. A reprodução correta dos números é um teste de software, não confirmação de capacidade de prever sorteios.

## Organização do pacote

| Caminho | Conteúdo |
|---|---|
| `src/payday_engine/` | SDK, CLI, Ridge, consenso, regras, backtest, ingestão e atualização |
| `src/payday/lottery/` | Componentes preservados do ensemble v0.4 |
| `assets/models/ensemble_through_3099/` | Oito arquivos necessários à inferência |
| `assets/data/history.csv` | Histórico normalizado dos 3099 concursos |
| `assets/forecasts/` | Distribuições e decisões arquivadas usadas como referências |
| `assets/backtest/` | Distribuições cronológicas, resultados e métricas anteriores |
| `examples/` | Entradas, respostas reais e integrações Python/Node.js |
| `tests/` | Testes de contrato, Ridge, regras e atualização |
| `verification/` | Evidência da entrega e reprodução integrada |
| `reference/` | Proveniência, protocolo anterior e consulta oficial arquivada |
| `SHA256SUMS.json` | Hash dos arquivos distribuídos |

O ZIP é o pacote completo de integração: a instalação Python não embute os pesos no wheel. Copie também `assets/` para o backend e configure seus caminhos. O motor não implementa autenticação, interface de usuário, coleta automática de resultados, confirmação de agenda, pagamento ou registro de apostas; esses são serviços externos à biblioteca de cálculo.
