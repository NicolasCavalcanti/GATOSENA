"""Critérios de aceite do HANDOFF_DEV_IA pelo caminho usado no site (motor/calcular.py). Precisa das dependências completas."""
import json
from math import comb
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import calcular as c

METODOS = ["uniform", "ridge", "ensemble", "consensus"]


def tarefa(csv=None, numero=3100, data="2027-01-01"):
    csv = csv or (c.PACOTE / "assets/data/history.csv").read_bytes().decode()
    return {"draw": {"number": numero, "date": data}, "csv": csv, "historySha256": c.sha(csv.encode())}


def combo(metodo, final, candidatos=None):
    return {"method": metodo, "ticketSize": final, "candidateSize": candidatos or final}


class Aceite(unittest.TestCase):
    def rodar(self, combos, **k):
        with tempfile.TemporaryDirectory() as t:
            itens, falhas, modelo, relato = c.calcular(tarefa(**k), combos, Path(t))
        for i in itens:
            self.assertEqual(c.sha(i["text"].encode()), i["sha256"])
        return [json.loads(i["text"]) for i in itens], falhas, relato

    def test_pacote_integro(self):
        self.assertRegex(c.conferir_pacote(), r"^[0-9a-f]{64}$")

    def test_dezenas_de_referencia(self):
        r, falhas, relato = self.rodar([combo("consensus", 20), combo("consensus", 7, 9), combo("ridge", 9), combo("ensemble", 9)])
        self.assertEqual((falhas, relato), ([], None))
        self.assertEqual([x["selected_numbers_formatted"] for x in r], [
            "01 04 05 10 11 14 16 17 23 25 33 34 41 43 44 51 52 53 54 56", "05 10 11 16 33 52 54",
            "05 11 14 16 41 44 52 54 56", "05 10 11 16 23 33 34 51 53"])
        self.assertEqual(r[1]["request"]["candidate_size"], 9)

    def test_quatro_metodos_de_6_a_20(self):
        r, falhas, _ = self.rodar([combo(m, n) for m in METODOS for n in range(6, 21)])
        self.assertEqual((len(r), falhas), (60, []))
        for x in r:
            q, ref = x["request"], x["theoretical_reference"]
            self.assertEqual(ref["simple_combinations"], comb(q["ticket_size"], 6))
            self.assertEqual(x["model_joint_probability"] is None, q["method"] != "ensemble")
            self.assertEqual(len(set(x["selected_numbers"])), q["ticket_size"])
        p = r[-1]["theoretical_reference"]["sena_probability"]
        self.assertEqual((p["numerator"], p["denominator"]), (102, 131747))

    def test_consenso_inviavel_vira_falha_explicita(self):
        # Resultado sintético, só para avançar o corte e exercitar a atualização dos modelos.
        csv = tarefa()["csv"] + "3100,2027-01-01,1,2,3,4,5,6\r\n"
        r, falhas, relato = self.rodar([combo("consensus", 6, 20), combo("ridge", 6)], csv=csv, numero=3101, data="2027-01-05")
        self.assertEqual((relato["fit_through_contest"], relato["new_observations"], relato["hyperparameters_reselected"]), (3100, 1, False))
        self.assertEqual(r[0]["metadata"]["history_last_contest"], 3100)
        self.assertEqual(len(falhas), 1)
        self.assertIn("common numbers", falhas[0]["error"])

    def test_historico_alterado_ou_incompleto_e_recusado(self):
        linhas = tarefa()["csv"].split("\r\n")
        for ruim in ["\r\n".join(linhas[:100] + linhas[101:]), "\r\n".join(linhas).replace("1,1996-03-11,4,", "1,1996-03-11,3,", 1)]:
            with self.assertRaises(RuntimeError):
                self.rodar([combo("ridge", 6)], csv=ruim)
        with self.assertRaises(RuntimeError):
            c.calcular({**tarefa(), "historySha256": "0" * 64}, [combo("ridge", 6)], Path("."))


if __name__ == "__main__":
    unittest.main()
