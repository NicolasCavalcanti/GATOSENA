"""Carga inicial do site com o material do pacote. Use uma vez, em banco sem resultados.

  python motor/iniciar.py --resultados            envia os concursos do histórico do pacote
  python motor/iniciar.py --avaliacao VERSAO      recalcula o backtest de 6 a 20 dezenas e o envia sem publicar

A avaliação reproduz as distribuições arquivadas dos concursos 2480 a 3099. O estudo é exploratório.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
import csv
import json
import os
from pathlib import Path
import sys
import tempfile

from calcular import PACOTE, conferir_pacote, site
from selecao import VERSAO, escolher


def concursos():
    with (PACOTE / "assets/data/history.csv").open(encoding="utf-8", newline="") as f:
        return [{"number": int(r["contest"]), "date": r["date"], "numbers": [int(r[f"n{i}"]) for i in range(1, 7)]} for r in csv.DictReader(f)]


def avaliar(tamanho: int, metodo: str):
    import numpy as np
    from payday_engine.backtest import replay_backtest
    with tempfile.TemporaryDirectory() as t:
        saida = Path(t) / "b"
        resumo = replay_backtest(PACOTE / "assets", ticket_size=tamanho, output_directory=saida)
        with np.load(saida / "tickets.npz", allow_pickle=False) as z:
            metodos = [str(m) for m in z["methods"]]
            bilhetes, numeros = {m: z["tickets"][i].tolist() for i, m in enumerate(metodos)}, z["contests"].tolist()
    metricas = {m: v["draws_by_exact_hits"] for m, v in resumo["metrics"].items()}
    if metodo == "selecao":
        # Cada concurso só usa os resultados anteriores a ele, com as distribuições arquivadas antes do sorteio.
        alvos = np.zeros((numeros[-1], 60), dtype=np.int32)
        for c in concursos():
            alvos[c["number"] - 1, np.array(c["numbers"]) - 1] = 1
        with np.load(PACOTE / "assets/backtest/history_620.npz", allow_pickle=False) as z:
            ridge, ensemble = z["ridge_marginals"], z["ensemble_marginals"]
        bilhetes["selecao"] = [escolher(alvos[:n - 1], ridge[i], ensemble[i], {m: bilhetes[m][i] for m in ("ridge", "ensemble", "consensus")}, tamanho)["selected_numbers"]
                               for i, n in enumerate(numeros)]
        acertos = [int(alvos[n - 1, np.array(b) - 1].sum()) for n, b in zip(numeros, bilhetes["selecao"])]
        metricas["selecao"] = np.bincount(acertos, minlength=7).tolist()
    return tamanho, metricas, bilhetes, numeros


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--resultados", action="store_true")
    a.add_argument("--avaliacao", metavar="VERSAO")
    a.add_argument("--metodo", default="selecao", choices=["uniform", "ridge", "ensemble", "consensus", "selecao"])
    args = a.parse_args()
    conferir_pacote()
    lista = concursos()
    if args.resultados:
        print(site({"kind": "bootstrap", "results": lista}))
    if args.avaliacao:
        datas = {c["number"]: c["date"] for c in lista}
        with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as p:
            for tamanho, metricas, bilhetes, numeros in p.map(avaliar, range(6, 21), [args.metodo] * 15):
                r = site({"kind": "evaluation", "input": {
                    "engineVersion": args.avaliacao, "numberCount": tamanho, "evaluationType": "exploratory",
                    "protocol": f"payday-1.0.0 replay 2480-3099, {VERSAO if args.metodo == 'selecao' else args.metodo}",
                    "draws": [{"number": n, "selection": b, "dataCutoff": datas[n - 1]} for n, b in zip(numeros, bilhetes[args.metodo])]}})
                esperado = metricas[args.metodo]
                if r["matches"] != esperado:
                    raise RuntimeError(f"{tamanho} dezenas: o site contou {r['matches']} e o motor {esperado}")
                print(tamanho, "dezenas:", json.dumps(esperado))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, OSError, KeyError) as e:
        print(f"erro: {e}", file=sys.stderr)
        raise SystemExit(2)
