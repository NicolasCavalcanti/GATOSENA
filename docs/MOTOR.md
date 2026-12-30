# Motor e histórico

Sem motor homologado e publicado, o site responde que a geração está indisponível e não cria números substitutos.

O motor entregue é o PayDay 1.0.0, em Python 3.12. Ele fica em `motor/pacote`, sem alteração. O público recebe a combinação da **seleção do site** (`selecao`), feita em `motor/selecao.py` a partir dos modelos do pacote. Os quatro métodos do pacote e os indicadores só aparecem em `/admin`.

## Como funciona

1. `motor/calcular.py` roda em um processo separado do site, no GitHub Actions (`.github/workflows/motor.yml`), a cada 30 minutos.
2. Ele pede ao site o histórico oficial e o próximo concurso. Se não há nada novo, termina em segundos.
3. Se saiu um resultado, treina um novo snapshot com `payday_engine refit`, partindo sempre do snapshot entregue. Hiperparâmetros, calibração e sementes não mudam. O relatório e os hashes são conferidos antes do uso.
4. Calcula a seleção do site e os quatro métodos de 6 a 20 dezenas, mais os consensos com candidatos separados, e envia tudo ao site.
5. O site confere concurso, data, histórico e hashes e grava cada resposta inteira em `gs.predictions`.
6. Depois do sorteio, os acertos são calculados com `score_ticket` e gravados em `gs.prediction_scores`.

O banco recusa previsões depois do horário do sorteio e recusa alterar ou apagar um registro. Enquanto o cálculo de um concurso não chega, o site informa que a geração está indisponível.

| Método | Identificador | Onde aparece |
|---|---|---|
| Seleção do site | `selecao` | Público e administração |
| Ridge | `ridge` | Administração |
| Ensemble | `ensemble` | Administração |
| Consenso Ridge + ensemble | `consensus` | Administração |
| Uniforme de referência | `uniform` | Administração |

## Seleção do site

Versão `gatosena-selecao-1`, definida pelo dono do projeto em 30/12/2026:

1. **Candidatas.** Entram o jogo do Ridge, o do ensemble e o do consenso, mais as 1.000 combinações de maior pontuação em cada um dos três. São até 3.003 por quantidade de dezenas, e cerca de 2,8 a 3 mil sem as repetidas. Ridge e ensemble pontuam pela soma das estimativas por dezena. O consenso soma as posições nos dois modelos.
2. **Descarte.** Com 6 dezenas, uma candidata igual a um sorteio passado sai. Nenhum sorteio passado é usado como candidata.
3. **Escolha.** Vence quem tem mais senas nos concursos anteriores. Uma sena vale mais que qualquer número de quinas, e uma quina vale mais que qualquer número de quadras.
4. **Empate.** Vale a melhor posição na lista de um modelo, na ordem Ridge, ensemble e consenso.

Os quatro métodos do pacote continuam iguais. A seleção tem hash próprio, que junta o hash do pacote e o de `selecao.py`. Uma mudança na regra gera novos registros, sem alterar os anteriores.

## Resultados históricos no site

Regra definida pelo dono do projeto em 30/12/2026. Ela substitui o estudo de jogos simulados que a seção 8 do requisito original previa para esse quadro.

1. **Base única.** Os contadores abaixo das dezenas e os totais do quadro comparam a combinação exibida com os mesmos concursos: todos os que estavam no banco quando ela foi calculada. É a mesma base usada na escolha.
2. **Classificação.** Cada concurso conta uma vez, pela quantidade exata de dezenas em comum: 4 é quadra, 5 é quina e 6 é sena. Uma sena não soma também em quina ou quadra, e as várias apostas simples dentro de um jogo maior não são contadas.
3. **Soma obrigatória.** A soma dos contadores é 4 vezes o total de quadras, 5 vezes o de quinas e 6 vezes o de senas. `src/lib/history.ts` calcula os totais por um caminho e os contadores por outro. Se a soma não fechar, o site registra `history_failed` e mostra o histórico como indisponível, sem números.
4. **Conferência com o motor.** Uma previsão da seleção do site só é gravada se os acertos informados pelo motor forem iguais aos contados pelo site.

Esses totais são altos porque o histórico serviu para escolher a combinação. O site diz isso junto do quadro. A avaliação interna, que escolhe cada jogo só com os sorteios anteriores, fica em `/admin`: em 620 concursos (2480 a 3099), a média de acertos ficou perto da seleção aleatória, sem vantagem demonstrada.

## Consenso e medidas do painel

No consenso, `ticket_size` é o jogo final e `candidate_size` é quantas dezenas cada modelo oferece. O padrão é o mesmo valor nos dois. Outras combinações, como 7 finais com 9 candidatos, são adicionadas em `/admin`. Se houver mais dezenas comuns que vagas, o motor recusa, e o painel mostra a combinação como inviável.

O painel mostra três medidas separadas: a probabilidade matemática, a estimativa experimental do ensemble e os pontos do consenso. As duas últimas não são a chance real. A avaliação do pacote não demonstrou vantagem preditiva.

## Colocar em operação

1. Defina `MOTOR_TOKEN` no site.
2. No GitHub, em Settings > Secrets and variables > Actions, crie a variável `MOTOR_SITE_URL` e o segredo `MOTOR_TOKEN` com o mesmo valor. Sem a variável, o processo não roda.
3. Em banco novo, rode `python motor/iniciar.py --resultados` uma vez para carregar os 3.099 concursos do pacote.
4. Em `/admin`, confirme o próximo concurso e rode o processo do motor.
5. Cadastre a versão com o adaptador “Previsões registradas” e o método Seleção do site. Homologue e publique.
6. Rode `python motor/iniciar.py --avaliacao VERSAO` (cerca de 4 minutos), se quiser a avaliação interna do algoritmo no painel. Ela não aparece no site.

O GitHub desliga tarefas agendadas de repositórios públicos depois de 60 dias sem atividade. O painel avisa quando falta o cálculo do próximo concurso.

## Rodar e testar

```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r motor/pacote/requirements-full.txt
pip install -r motor/pacote/requirements-torch-cpu.txt
export PYTHONPATH=motor/pacote/src MKL_CBWR=COMPATIBLE
python motor/pacote/scripts/verify_delivery.py --full
python -m unittest discover -s motor/tests -v
```

`MKL_CBWR=COMPATIBLE` é necessário. Sem ele, a parte neural varia cerca de 5 × 10⁻¹² conforme o processador, e a verificação completa do pacote falha na tolerância de 10⁻¹², embora as dezenas sejam as mesmas. `calcular.py` já define essa opção.

## Outros adaptadores

O site também aceita um motor externo, por HTTP ou programa local.

### Entrada e saída

O motor recebe um JSON:

```json
{
  "draw": { "number": 2951, "date": "2026-12-31" },
  "numberCount": 6,
  "data": { "snapshotId": "…", "lastDraw": 2950, "results": [{ "number": 1, "date": "1996-03-11", "numbers": [4, 5, 30, 33, 41, 52] }] },
  "version": "versão cadastrada",
  "params": {}
}
```

`results` traz só concursos anteriores ao alvo. A resposta é `{ "numbers": [..], "seed": "opcional" }`, em até 30 segundos. O servidor confere quantidade, faixa de 1 a 60 e repetição, e ordena os números. A semente fica guardada no banco e nunca sai na API.

### Formas de conectar

| Adaptador | Configuração | Quando usar |
|---|---|---|
| `http` | `ENGINE_URL` e `ENGINE_TOKEN` | Motor publicado como serviço. Funciona em qualquer hospedagem |
| `process` | `ENGINE_COMMAND`, por exemplo `python3 motor/run.py` | Motor como programa no mesmo servidor. Lê a entrada padrão e escreve na saída padrão |

## Homologar e publicar

1. Em `/admin`, importe os resultados oficiais que o motor precisa.
2. Cadastre a versão. Qualquer mudança de lógica pede uma versão nova.
3. Use “Homologar 6 a 20”. Cada tamanho roda duas vezes, e a matriz fica gravada.
4. Compare as saídas com as do motor original antes de publicar. Essa conferência é manual.
5. Publique. Para voltar atrás, publique a versão anterior. Resultados já emitidos não mudam.

O banco impede reescrever um resultado emitido. Um resultado errado pode ser invalidado, e os links ligados a ele informam o problema.

## Importar o histórico

```json
{
  "engineVersion": "versão cadastrada", "numberCount": 6, "protocol": "nome do protocolo",
  "evaluationType": "pre_draw",
  "draws": [{ "number": 2950, "selection": [1, 2, 3, 4, 5, 6], "dataCutoff": "2026-12-25" }]
}
```

- Uma seleção por concurso. Repetições são recusadas.
- O servidor recalcula as coincidências com os resultados oficiais gravados. Totais prontos não são aceitos.
- `pre_draw` exige um corte anterior à data de cada sorteio. Nos demais casos, use `retrospective` ou `exploratory`.
- Cada simulação guarda o resumo publicado naquele momento.
