# Motor e histórico

O motor existente entra por um adaptador. Sem motor homologado e publicado, o site responde que a geração está indisponível e não cria números substitutos.

## Entrada e saída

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

## Duas formas de conectar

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
