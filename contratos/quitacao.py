"""
Cálculo independente do plano de quitação, para conferir o do app (app/src/dominio/dividas.ts).

Escrito à parte, com frações exatas, a partir das regras e não do código TypeScript:
  - juros do mês = saldo x taxa, arredondado ao centavo (meio centavo sobe);
  - paga-se a parcela mínima de cada dívida (ou o saldo, se for menor);
  - o resto do orçamento (soma das mínimas + extra) vai, em ordem, para a dívida da vez:
    avalanche = maior taxa primeiro (empate: menor saldo); bola de neve = menor saldo (empate: maior taxa);
  - o saldo total pode subir num mês e cair depois: quitada a dívida cara, os juros do conjunto diminuem.
    Por isso a conta só para em 600 meses, ou quando não há mais volta: até a menor taxa em aberto,
    aplicada ao saldo todo, já consome o orçamento; ou o saldo passou de R$ 10 bilhões.
  - o que não acabou fica sem data, e os juros e pagamentos dele não querem dizer nada (null).

Gera contratos/quitacao.json:  python -I contratos/quitacao.py
"""
import json
from fractions import Fraction
from pathlib import Path

MAXIMO = 600
TETO = 10**12  # centavos


def arredonda(x: Fraction) -> int:
    # Meio centavo para cima (os saldos são sempre positivos).
    return int((x + Fraction(1, 2)) // 1)


def soma_meses(mes: str, n: int) -> str:
    ano, m = int(mes[:4]), int(mes[5:7]) - 1 + n
    return f"{ano + m // 12:04d}-{m % 12 + 1:02d}-01"


def simular(dividas, extra, estrategia, inicio):
    saldo = {d["id"]: d["saldo"] for d in dividas if d["saldo"] > 0}
    juros = {i: 0 for i in saldo}
    pago = {i: 0 for i in saldo}
    acabou = {i: None for i in saldo}
    por_id = {d["id"]: d for d in dividas}
    orcamento = sum(por_id[i]["parcelaMinima"] for i in saldo) + extra

    def chave(i):
        d = por_id[i]
        if estrategia == "avalanche":
            return (-d["jurosMes"], saldo[i], d["nome"])
        return (saldo[i], -d["jurosMes"], d["nome"])

    mes = 0
    while any(v > 0 for v in saldo.values()) and mes < MAXIMO:
        mes += 1
        abertas = [i for i in saldo if saldo[i] > 0]
        for i in abertas:
            j = arredonda(Fraction(saldo[i] * por_id[i]["jurosMes"], 10000))
            saldo[i] += j
            juros[i] += j
        resto = orcamento
        for i in abertas:
            p = min(saldo[i], por_id[i]["parcelaMinima"], resto)
            saldo[i] -= p
            pago[i] += p
            resto -= p
        for i in sorted([i for i in abertas if saldo[i] > 0], key=chave):
            if resto <= 0:
                break
            p = min(saldo[i], resto)
            saldo[i] -= p
            pago[i] += p
            resto -= p
        for i in abertas:
            if saldo[i] == 0 and acabou[i] is None:
                acabou[i] = mes
        vivas = [i for i in saldo if saldo[i] > 0]
        total = sum(saldo.values())
        if vivas:
            # Cada arredondamento tira no máximo meio centavo dos juros exatos.
            piso = Fraction(min(por_id[i]["jurosMes"] for i in vivas) * total, 10000) - Fraction(len(vivas), 2)
            if piso >= orcamento or total > TETO:
                break

    todas = all(v is not None for v in acabou.values())
    meses = max(acabou.values(), default=0) if todas else None
    return {
        "dividas": {i: {"meses": acabou[i], "quitadaEm": None if acabou[i] is None else soma_meses(inicio, acabou[i]),
                        "juros": None if acabou[i] is None else juros[i], "pago": None if acabou[i] is None else pago[i]} for i in saldo},
        "juros": sum(juros.values()) if todas else None,
        "pago": sum(pago.values()) if todas else None,
        "meses": meses,
        "fim": None if meses is None else soma_meses(inicio, meses),
    }


def d(id, saldo, juros, minima):
    return {"id": id, "nome": id, "saldo": saldo, "jurosMes": juros, "parcelaMinima": minima}


CASOS = [
    ("uma dívida: R$ 10.000 a 2% com parcela de R$ 500", [d("a", 1_000_000, 200, 50_000)], 0),
    ("parcela que não cobre os juros nunca acaba", [d("a", 1_000_000, 500, 40_000)], 0),
    ("sem juros: o extra só muda a ordem", [d("a", 300_000, 0, 50_000), d("b", 120_000, 0, 20_000)], 30_000),
    ("várias dívidas, juros diferentes, com extra", [
        d("cheque", 570_000, 800, 0), d("cartao", 361_315, 1200, 30_000), d("emprestimo", 2_500_000, 180, 129_900),
        d("neon", 441_800, 500, 40_000),
    ], 50_000),
    ("a de menor saldo tem juros menores: avalanche e bola de neve divergem", [
        d("pequena", 80_000, 150, 10_000), d("grande", 900_000, 650, 45_000), d("media", 300_000, 300, 20_000),
    ], 20_000),
    ("o saldo total sobe no começo e depois cai", [d("rotativo", 100_000, 1000, 0), d("financiamento", 10_000_000, 100, 0)], 109_000),
    ("uma acaba e a outra nunca", [d("loja", 50_000, 0, 10_000), d("cartao", 5_000_000, 1200, 100_000)], 0),
    ("meio centavo de juros sobe", [d("a", 12_345, 250, 5_000)], 0),
]


def main():
    inicio = "2027-01-01"
    casos = []
    for nome, dividas, extra in CASOS:
        for estrategia in ("avalanche", "bolaDeNeve"):
            casos.append({"nome": f"{nome} ({estrategia})", "inicio": inicio, "extra": extra, "estrategia": estrategia,
                          "dividas": dividas, "esperado": simular(dividas, extra, estrategia, inicio)})
    saida = {
        "descricao": "Plano de quitação calculado por contratos/quitacao.py (frações exatas). Valores em centavos; "
                     "jurosMes em centésimos de ponto percentual. O primeiro mês do plano é 'inicio' + 1.",
        "casos": casos,
    }
    Path(__file__).with_name("quitacao.json").write_text(json.dumps(saida, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
