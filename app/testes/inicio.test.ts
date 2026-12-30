import { describe, expect, it } from 'vitest';
import contrato from '../../contratos/disponivel.json';
import { lancar, registrarPagamento, type NovoLancamento } from '../src/dominio/acoes';
import { calcularDisponivel, type EntradaCalculo } from '../src/dominio/calculo';
import { CONFIG_PADRAO, montarVisao } from '../src/dominio/consultas';
import { diasEntre, fimDoMes, somarDias } from '../src/dominio/datas';
import { paraHoje } from '../src/dominio/hoje';
import { novoId } from '../src/dominio/ids';
import { projecaoDe, projetar } from '../src/dominio/projecao';
import { dadosVazios, gravar, type Alteracao, type Conta, type Dados, type Registro } from '../src/dominio/tipos';

const HOJE = '2026-12-21';

function aplicar(dados: Dados, alteracoes: Alteracao[]): Dados {
  const novo = Object.fromEntries(Object.entries(dados).map(([k, m]) => [k, new Map(m as unknown as Map<string, Registro>)]));
  for (const a of alteracoes) (novo[a.tabela] as Map<string, Registro>).set(a.dados.id, a.dados);
  return novo as unknown as Dados;
}
const conta = (extra: Partial<Conta> = {}): Conta => ({
  id: novoId(), excluido: false, nome: 'Inter', tipo: 'corrente', saldoInicial: 500_000, saldoInicialEm: '2026-12-01', limiteChequeEspecial: 0, ...extra,
});
const novo = (extra: Partial<NovoLancamento>): NovoLancamento => ({
  natureza: 'pagar', descricao: 'Conta', valor: 100_000, vencimento: HOJE, confirmado: true, categoriaId: null, fonteId: null, repeticao: 'uma-vez', ...extra,
});
const montar = (hoje: string, ...n: Partial<NovoLancamento>[]) =>
  n.reduce((d, x) => aplicar(d, lancar(novo(x), hoje)), aplicar(dadosVazios(), [gravar('contas', conta())]));

/** O ponto mais baixo até o fim do mês tem que ser o mesmo número do disponível. */
function confere(e: EntradaCalculo) {
  const d = calcularDisponivel(e);
  const p = projetar({ ...e, dias: diasEntre(e.hoje, d.ate), aporteMensal: 0 });
  expect(p.menor.saldo - e.margem).toBe(d.sobraMinima);
  expect(p.menor.data).toBe(d.diaApertado);
  expect(p.fim.saldo - e.margem).toBe(d.sobraFinal);
}

describe('projeção', () => {
  it.each(contrato.casos.map((c) => [c.nome, c.entrada as EntradaCalculo] as const))('bate com o disponível: %s', (_, e) => confere(e));

  it('bate com o disponível em 500 meses sorteados, e a soma dos dias fecha', () => {
    let semente = 11;
    const sorteio = (n: number) => (semente = (semente * 1103515245 + 12345) % 2147483648) % n;
    for (let rodada = 0; rodada < 500; rodada++) {
      const e: EntradaCalculo = {
        hoje: somarDias('2026-12-01', sorteio(31)), saldo: sorteio(900_000) - 100_000, aporte: sorteio(50_000), margem: sorteio(50_000),
        alertaPorDia: 10_000, incluirPrevistas: sorteio(2) === 1,
        itens: Array.from({ length: sorteio(12) }, () => ({
          natureza: sorteio(2) ? 'pagar' as const : 'receber' as const, vencimento: somarDias('2026-11-25', sorteio(120)),
          restante: sorteio(300_000), confirmado: sorteio(2) === 1,
        })),
      };
      confere(e);
      const p = projetar({ ...e, dias: 90, aporteMensal: 10_000 });
      expect(p.dias).toHaveLength(91);
      expect(p.dias.reduce((s, d) => s + d.entra - d.sai - d.reserva, e.saldo)).toBe(p.fim.saldo);
      expect(Math.min(...p.dias.map((d) => d.saldo))).toBe(p.menor.saldo);
    }
  });

  it('vai além do mês: recorrentes, reserva de cada mês e previstos de fora', () => {
    const d = montar(HOJE,
      { descricao: 'Aluguel', valor: 200_000, vencimento: '2026-12-10', repeticao: 'todo-mes' },
      { descricao: 'Salário', natureza: 'receber', valor: 300_000, vencimento: '2027-01-05' },
      { descricao: 'Talvez', natureza: 'receber', valor: 70_000, vencimento: '2027-01-20', confirmado: false });
    const v = montarVisao(aplicar(d, [gravar('configuracoes', { ...CONFIG_PADRAO, id: novoId(), aporteMensal: 50_000 })]), HOJE);
    const p = projecaoDe(v, 60);
    expect(p.fim.data).toBe('2027-02-19');
    // 5.000 − aluguel vencido − reserva de dezembro.
    expect(p.dias[0]).toMatchObject({ saldo: 250_000, sai: 200_000, reserva: 50_000 });
    expect(p.dias.find((x) => x.data === '2027-01-01')).toMatchObject({ saldo: 200_000, reserva: 50_000 });
    expect(p.dias.find((x) => x.data === '2027-01-05')!.saldo).toBe(500_000);
    expect(p.fim.saldo).toBe(500_000 - 200_000 - 50_000 - 200_000);
    expect([p.menor.data, p.menor.saldo, p.deFora]).toEqual(['2027-02-19', 50_000, 70_000]);
  });
});

describe('o que fazer hoje', () => {
  it('separa por urgência e soma o que pagar', () => {
    const d = montar(HOJE,
      { descricao: 'Atrasada', valor: 10_000, vencimento: '2026-12-18' }, { descricao: 'Hoje', valor: 20_000 },
      { descricao: 'Era para entrar', natureza: 'receber', vencimento: '2026-12-19' }, { descricao: 'Entra hoje', natureza: 'receber' },
      { descricao: 'Luz', vencimento: '2026-12-24', confirmado: false }, { descricao: 'Luz longe', vencimento: '2026-12-25', confirmado: false },
      { descricao: 'Certa amanhã', vencimento: '2026-12-22' });
    const h = paraHoje(montarVisao(d, HOJE));
    const nomes = (l: { l: { descricao: string } }[]) => l.map((v) => v.l.descricao);
    expect([h.atrasadas, h.vencemHoje, h.recebimentos, h.semValorCerto].map(nomes)).toEqual([['Atrasada'], ['Hoje'], ['Era para entrar', 'Entra hoje'], ['Luz']]);
    expect([h.aPagar, h.quantidade, h.guardar, h.proximo!.l.descricao]).toEqual([30_000, 5, 0, 'Certa amanhã']);
  });

  it('o que foi pago sai da lista; dia livre aponta a próxima', () => {
    const d = montar(HOJE, { descricao: 'Hoje' }, { descricao: 'Depois', vencimento: '2027-01-10' });
    const v = montarVisao(d, HOJE);
    const paga = registrarPagamento(paraHoje(v).vencemHoje[0]!, { contaId: v.contas[0]!.conta.id, valor: 100_000, data: HOJE, quitar: true });
    const h = paraHoje(montarVisao(aplicar(d, paga.alteracoes), HOJE));
    expect([h.quantidade, h.aPagar, h.proximo!.l.descricao]).toEqual([0, 0, 'Depois']);
  });

  it('lembra de guardar só no fim do mês, com conta de reserva e se couber', () => {
    const comReserva = (saldoInicial: number) => aplicar(dadosVazios(), [
      gravar('contas', conta({ saldoInicial })), gravar('contas', conta({ nome: 'Cofre', tipo: 'reserva', saldoInicial: 0 })),
      gravar('configuracoes', { ...CONFIG_PADRAO, id: novoId(), aporteMensal: 30_000 }),
    ]);
    const guardar = (saldo: number, hoje: string) => paraHoje(montarVisao(comReserva(saldo), hoje)).guardar;
    expect([guardar(100_000, '2026-12-26'), guardar(100_000, '2026-12-27'), guardar(30_000, fimDoMes(HOJE)), guardar(29_999, fimDoMes(HOJE))]).toEqual([0, 30_000, 30_000, 0]);
  });
});
