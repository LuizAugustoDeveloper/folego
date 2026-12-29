# Planilha fictícia no formato da importação do Fôlego (dados inventados).
import sys, datetime
from openpyxl import Workbook
saida = sys.argv[1]
wb = Workbook()
meses = [('OUTUBRO', 17, 5, 412.37, 'SIM'), ('NOVEMBRO', 18, 6, 398.10, 'SIM'), ('DEZEMBRO', 19, 7, 380.50, 'NÃO')]
for i, (nome, carro, emp, energia, pago) in enumerate(meses):
    ws = wb.active if i == 0 else wb.create_sheet()
    ws.title = nome
    linhas = [
        ('DESCRIÇÃO', 'VALOR', 'VENCIMENTO', 'PAGO'),
        ('ALUGUEL', 1500, datetime.datetime(2026, 10 + i, 5), 'SIM'),
        ('ENERGIA', energia, 10, pago),
        (f'CARRO {carro}/60', 1890, 26, pago),
        ('CARTÃO NUBANK', 2640 + i * 100, 23, pago),
        (f'EMPRESTIMO BB {emp:02d}/24', 1150, 29, pago),
        ('PLANO DE SAÚDE', 689.90, 15, pago),
    ]
    if i == 0:
        linhas += [('DENTISTA', 350, 12, 'SIM'), ('IPVA 3/3', 'R$ 1.234,56', 20, 'SIM')]
    else:
        linhas += [('NETFLIX', 55.90, 8, pago)]
    for l in linhas:
        ws.append(list(l))
    n = len(linhas)
    ws.append(['TOTAL', f'=SUM(B2:B{n})'])
    ws.append(['SALÁRIO', 9000, 28])
    ws.append(['SOBRA', f'=B{n + 2}-B{n + 1}'])
    ws.cell(row=2, column=3).number_format = 'dd/mm/yyyy'
    for r in range(2, n + 4):
        ws.cell(row=r, column=2).number_format = '"R$" #,##0.00'
wb.create_sheet('Resumo')['A1'] = 'Planejamento do ano'
wb.save(saida)
