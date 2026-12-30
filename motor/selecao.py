"""Seleção pública do GatoSena: os modelos geram as candidatas e o histórico escolhe entre elas.

1. Candidatas: o jogo do Ridge, do ensemble e do consenso, calculados pelo pacote, mais as POR_LISTA combinações de
   maior pontuação em cada modelo. Nenhum sorteio passado entra como candidata.
2. Uma candidata de 6 dezenas igual a um sorteio passado é descartada.
3. Vence quem tem mais senas nos concursos anteriores. Empate: mais quinas. Empate: mais quadras.
4. Se ainda houver empate, vence a de melhor posição na lista de um modelo, na ordem Ridge, ensemble e consenso.

O histórico de uma candidata escolhida assim é alto por construção e não indica chance maior no próximo sorteio.
"""
from __future__ import annotations

import hashlib
import heapq
from pathlib import Path

import numpy as np

VERSAO = "gatosena-selecao-1"
POR_LISTA = 1000


def sha_regra(pacote_sha: str) -> str:
    """Identifica a regra e o pacote que alimenta os modelos."""
    # Quebras de linha normalizadas: o hash não depende do sistema em que o repositório foi baixado.
    codigo = Path(__file__).read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(pacote_sha.encode() + b"\n" + codigo).hexdigest()


def melhores(pontos, tamanho: int, quantas: int) -> list[tuple[int, ...]]:
    """As combinações de maior soma de pontos inteiros, da melhor para a pior. Empates seguem a ordem das dezenas."""
    pontos = [int(p) for p in pontos]
    ordem = sorted(range(60), key=lambda i: (-pontos[i], i))
    soma = lambda c: -sum(pontos[ordem[i]] for i in c)
    inicio = tuple(range(tamanho))
    fila, vistas, saida = [(soma(inicio), inicio)], {inicio}, []
    while fila and len(saida) < quantas:
        _, c = heapq.heappop(fila)
        saida.append(tuple(sorted(ordem[i] + 1 for i in c)))
        for k in range(tamanho):
            proxima = c[k] + 1
            if proxima < 60 and (k + 1 == tamanho or proxima < c[k + 1]):
                nova = c[:k] + (proxima,) + c[k + 1:]
                if nova not in vistas:
                    vistas.add(nova)
                    heapq.heappush(fila, (soma(nova), nova))
    return saida


def pontuacoes(ridge, ensemble) -> dict[str, np.ndarray]:
    """Pontos por dezena. Marginais viram inteiros para que o arredondamento da máquina não mude a ordem."""
    r, e = (np.rint(np.asarray(m, dtype=float) * 1e12).astype(np.int64) for m in (ridge, ensemble))
    # Consenso: soma das posições nos dois modelos, com o mesmo peso (Borda), sobre as 60 dezenas.
    borda = lambda v: np.array([int((v < x).sum()) * 2 + int((v == x).sum()) - 1 for x in v])
    return {"ridge": r, "ensemble": e, "consensus": borda(r) + borda(e)}


def escolher(alvos, ridge, ensemble, jogos: dict[str, list[int]], tamanho: int) -> dict:
    """`alvos`: matriz concursos x 60 só com resultados anteriores. `jogos`: escolha original de cada modelo."""
    alvos = np.asarray(alvos, dtype=np.int32)
    pontos = pontuacoes(ridge, ensemble)
    origem: dict[tuple[int, ...], tuple[int, int, str]] = {}
    for ordem, modelo in enumerate(("ridge", "ensemble", "consensus")):
        lista = [tuple(sorted(jogos[modelo]))] + melhores(pontos[modelo], tamanho, POR_LISTA)
        for posicao, c in enumerate(lista):
            chave = (posicao, ordem, modelo)
            if c not in origem or chave < origem[c]:
                origem[c] = chave
    geradas = len(origem)
    if tamanho == 6:
        passados = {tuple(int(i) + 1 for i in np.flatnonzero(linha)) for linha in alvos}
        origem = {c: o for c, o in origem.items() if c not in passados}
    candidatas = list(origem)
    # float32 usa a rotina rápida de matrizes e é exato aqui, porque os acertos vão de 0 a 6.
    marcas = np.zeros((len(candidatas), 60), dtype=np.float32)
    for i, c in enumerate(candidatas):
        marcas[i, np.array(c) - 1] = 1
    acertos = marcas @ alvos.T.astype(np.float32)
    sena, quina, quadra = ((acertos == n).sum(axis=1) for n in (6, 5, 4))
    melhor = min(range(len(candidatas)), key=lambda i: (-sena[i], -quina[i], -quadra[i], origem[candidatas[i]], candidatas[i]))
    posicao, _, modelo = origem[candidatas[melhor]]
    return {
        "selected_numbers": list(candidatas[melhor]),
        "method": "historico_entre_candidatas_dos_modelos",
        "rule": "sena, depois quina, depois quadra; empate pela posição na lista do modelo",
        "models": ["ridge", "ensemble", "consensus"], "per_model": POR_LISTA + 1,
        "candidates_generated": geradas, "candidates_evaluated": len(candidatas), "discarded_past_draws": geradas - len(candidatas),
        "source_model": modelo, "source_position": posicao,
        "past_draws": int(alvos.shape[0]),
        "past_hits": {"six": int(sena[melhor]), "five": int(quina[melhor]), "four": int(quadra[melhor])},
        "warning": "Contagem usada na própria escolha; não mede desempenho em sorteios futuros.",
    }


def prever(motor, tarefa, tamanho: int) -> dict:
    """Resposta no formato do motor, com a decisão da seleção."""
    base = motor.predict({"contest": tarefa["draw"]["number"], "draw_date": tarefa["draw"]["date"], "method": "consensus",
                          "mode": "snapshot", "ticket_size": tamanho, "candidate_size": tamanho})
    marginais, modelos = base["component_marginals"], base["candidate_decisions"]
    decisao = escolher(motor.history.targets, marginais["ridge"], marginais["ensemble"],
                       {"ridge": modelos["ridge"]["selected_numbers"], "ensemble": modelos["ensemble"]["selected_numbers"],
                        "consensus": base["selected_numbers"]}, tamanho)
    numeros = decisao["selected_numbers"]
    return {**base, "engine_version": VERSAO, "request": {**base["request"], "method": "selecao"},
            "selected_numbers": numeros, "selected_numbers_formatted": " ".join(f"{n:02d}" for n in numeros),
            "decision": decisao, "metadata": {**base["metadata"], "base_engine_version": base["engine_version"]}}
