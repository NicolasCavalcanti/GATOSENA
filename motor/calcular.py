"""Processo separado do motor: atualiza os modelos, calcula as previsões e as registra no site.

  python motor/calcular.py --pendente   só informa se há trabalho (biblioteca padrão)
  python motor/calcular.py              calcula e registra

Variáveis: MOTOR_SITE_URL e MOTOR_TOKEN. MOTOR_TRABALHO define a pasta dos novos snapshots.
Hiperparâmetros, sementes e regras dos quatro métodos vêm do pacote em motor/pacote e não são alterados aqui.
O método "selecao", usado no site público, fica em motor/selecao.py e tem versão e hash próprios.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

# Modo reprodutível da Intel MKL: mesmo resultado em qualquer processador x86. Precisa valer antes de carregar o torch.
os.environ["MKL_CBWR"] = "COMPATIBLE"

import selecao

PACOTE = Path(__file__).resolve().parent / "pacote"
LOTE = 20


def sha(dados: bytes) -> str:
    return hashlib.sha256(dados).hexdigest()


def conferir_pacote() -> str:
    """Confere os arquivos do pacote e devolve o hash que identifica a versão entregue."""
    lista = PACOTE / "SHA256SUMS.json"
    for nome, esperado in json.loads(lista.read_text(encoding="utf-8")).items():
        if sha((PACOTE / nome).read_bytes()) != esperado:
            raise RuntimeError(f"arquivo do pacote alterado: {nome}")
    return sha(lista.read_bytes())


def site(corpo=None):
    req = urllib.request.Request(
        os.environ["MOTOR_SITE_URL"].rstrip("/") + "/api/internal/motor",
        data=None if corpo is None else json.dumps(corpo, ensure_ascii=False).encode(),
        headers={"authorization": "Bearer " + os.environ["MOTOR_TOKEN"], "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"o site respondeu {e.code}: {e.read(300).decode(errors='replace')}") from e


def sha_metodo(metodo: str, pacote_sha: str) -> str:
    return selecao.sha_regra(pacote_sha) if metodo == "selecao" else pacote_sha


def faltantes(tarefa, pacote_sha):
    if not tarefa["draw"]:
        return []
    chave = lambda c: (c["method"], c["ticketSize"], c["candidateSize"])
    feitas = {chave(c) for c in tarefa["done"] if c["packageSha256"] == sha_metodo(c["method"], pacote_sha)}
    return [c for c in tarefa["combos"] if chave(c) not in feitas]


def preparar_modelos(csv: bytes, pasta: Path):
    """Usa o snapshot entregue ou treina um novo quando há resultados posteriores a ele."""
    assets = PACOTE / "assets"
    modelo = assets / "models/ensemble_through_3099"
    if csv == (assets / "data/history.csv").read_bytes():
        return assets / "data/history.csv", modelo, None
    historico = pasta / "history.csv"
    historico.write_bytes(csv)
    destino = pasta / f"ensemble_{sha(csv)[:16]}"
    p = subprocess.run([sys.executable, "-m", "payday_engine", "refit", "--history", str(historico),
                        "--template", str(modelo), "--output-dir", str(destino)], capture_output=True, text=True)
    if p.returncode:
        raise RuntimeError(f"atualização dos modelos recusada: {p.stdout[-500:]}")
    relato = json.loads((destino / "refresh_run.json").read_text(encoding="utf-8"))
    if (relato["status"] != "complete" or relato["history_source_sha256"] != sha(csv)
            or relato["hyperparameters_reselected"] or relato["calibration_reselected"]):
        raise RuntimeError("o relatório da atualização não confere")
    for nome, esperado in relato["artifact_sha256"].items():
        if sha((destino / nome).read_bytes()) != esperado:
            raise RuntimeError(f"arquivo do novo modelo não confere: {nome}")
    return historico, destino, relato


def hash_modelo(pasta: Path) -> str:
    arquivos = {p.name: sha(p.read_bytes()) for p in sorted(pasta.iterdir()) if p.is_file()}
    return sha(json.dumps(arquivos, sort_keys=True, separators=(",", ":")).encode())


def versoes():
    from importlib.metadata import version
    import platform
    return {"python": platform.python_version(), "mkl_cbwr": os.environ["MKL_CBWR"],
            **{n: version(n) for n in ["numpy", "scipy", "scikit-learn", "torch", "ephem"]}}


def calcular(tarefa, combos, pasta: Path):
    from payday_engine import Engine
    csv = tarefa["csv"].encode()
    if sha(csv) != tarefa["historySha256"]:
        raise RuntimeError("o histórico recebido não confere com o hash informado")
    historico, modelo, relato = preparar_modelos(csv, pasta)
    motor = Engine(PACOTE / "assets", history_path=historico, snapshot_dir=modelo)
    itens, falhas = [], []
    for c in combos:
        try:
            r = selecao.prever(motor, tarefa, c["ticketSize"]) if c["method"] == "selecao" else motor.predict({"contest": tarefa["draw"]["number"], "draw_date": tarefa["draw"]["date"], "method": c["method"],
                               "mode": "snapshot", "ticket_size": c["ticketSize"], "candidate_size": c["candidateSize"]})
        except ValueError as e:
            # Exemplo: dezenas comuns acima do tamanho final. A regra do motor não é contornada.
            falhas.append({**c, "error": str(e)})
            continue
        texto = json.dumps(r, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        itens.append({"method": c["method"], "text": texto, "sha256": sha(texto.encode())})
    return itens, falhas, hash_modelo(modelo), relato


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--pendente", action="store_true")
    args = a.parse_args()
    pacote_sha = conferir_pacote()
    tarefa = site()
    if tarefa.get("problem"):
        raise RuntimeError(tarefa["problem"])
    combos = faltantes(tarefa, pacote_sha)
    if args.pendente:
        print("sim" if combos or tarefa["toScore"] else "nao")
        return 0

    if tarefa["toScore"]:
        from payday_engine.rules import score_ticket
        notas = [{"id": p["id"], "score": score_ticket(p["numbers"], p["actual"])} for p in tarefa["toScore"]]
        print("acertos:", site({"kind": "scores", "items": notas}))
    if not combos:
        print("nenhuma previsão pendente")
        return 0

    raiz = os.environ.get("MOTOR_TRABALHO")
    if raiz:
        Path(raiz).mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="motor-", dir=raiz) as temp:
        numero = tarefa["draw"]["number"]
        try:
            itens, falhas, modelo_sha, relato = calcular(tarefa, combos, Path(temp))
            execucao = {"versoes": versoes(), "atualizacao": relato and {k: relato[k] for k in
                        ["fit_through_contest", "new_observations", "artifact_sha256", "duration_seconds"]}}
            salvas = 0
            grupos = [[i for i in itens if i["method"] == "selecao"], [i for i in itens if i["method"] != "selecao"]]
            for grupo in filter(None, grupos):
                for i in range(0, len(grupo), LOTE):
                    salvas += site({"kind": "predictions", "draw": tarefa["draw"], "snapshotId": tarefa["snapshotId"],
                                    "packageSha256": sha_metodo(grupo[0]["method"], pacote_sha), "modelSha256": modelo_sha, "runtime": execucao,
                                    "items": [{"text": x["text"], "sha256": x["sha256"]} for x in grupo[i:i + LOTE]]})["saved"]
        except Exception as e:
            site({"kind": "run", "draw": numero, "ok": False, "detail": {"error": str(e)[:400]}})
            raise
        site({"kind": "run", "draw": numero, "ok": True, "snapshotId": tarefa["snapshotId"], "detail": {"saved": salvas, "failures": falhas, "modelo": modelo_sha}})
    print(f"concurso {numero}: {salvas} previsões registradas, {len(falhas)} combinações inviáveis")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, OSError, KeyError) as e:
        print(f"erro: {e}", file=sys.stderr)
        raise SystemExit(2)
