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


def concursos():
    with (PACOTE / "assets/data/history.csv").open(encoding="utf-8", newline="") as f:
        return [{"number": int(r["contest"]), "date": r["date"], "numbers": [int(r[f"n{i}"]) for i in range(1, 7)]} for r in csv.DictReader(f)]


def avaliar(tamanho: int):
    import numpy as np
    from payday_engine.backtest import replay_backtest
    with tempfile.TemporaryDirectory() as t:
        saida = Path(t) / "b"
        resumo = replay_backtest(PACOTE / "assets", ticket_size=tamanho, output_directory=saida)
        with np.load(saida / "tickets.npz", allow_pickle=False) as z:
            metodos = [str(m) for m in z["methods"]]
            return tamanho, resumo["metrics"], {m: z["tickets"][i].tolist() for i, m in enumerate(metodos)}, z["contests"].tolist()


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--resultados", action="store_true")
    a.add_argument("--avaliacao", metavar="VERSAO")
    a.add_argument("--metodo", default="ridge", choices=["uniform", "ridge", "ensemble", "consensus"])
    args = a.parse_args()
    conferir_pacote()
    lista = concursos()
    if args.resultados:
        print(site({"kind": "bootstrap", "results": lista}))
    if args.avaliacao:
        datas = {c["number"]: c["date"] for c in lista}
        with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as p:
            for tamanho, metricas, bilhetes, numeros in p.map(avaliar, range(6, 21)):
                r = site({"kind": "evaluation", "input": {
                    "engineVersion": args.avaliacao, "numberCount": tamanho, "evaluationType": "exploratory",
                    "protocol": f"payday-1.0.0 replay 2480-3099, {args.metodo}",
                    "draws": [{"number": n, "selection": b, "dataCutoff": datas[n - 1]} for n, b in zip(numeros, bilhetes[args.metodo])]}})
                esperado = metricas[args.metodo]["draws_by_exact_hits"]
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
