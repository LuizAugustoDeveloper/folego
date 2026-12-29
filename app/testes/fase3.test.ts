import { describe, expect, it, test } from 'vitest';
import contrato from '../../contratos/quitacao.json';
import { CONFIG_PADRAO, montarVisao } from '../src/dominio/consultas';
import { dividasDoPlano, lerPercentual, percentual, planejar, saldoPelasParcelas, type DividaNoPlano } from '../src/dominio/dividas';
import { novoId } from '../src/dominio/ids';
import { comprar, novoCartao } from '../src/dominio/cartoes';
import { aporteParaChegar, gastoEssencial, marcoParaComemorar, marcosDa, mesesCobertos, quandoChega } from '../src/dominio/reserva';
import { dadosVazios, gravar, type Alteracao, type Categoria, type Conta, type Dados, type Divida, type Estrategia, type Lancamento, type Registro } from '../src/dominio/tipos';

const HOJE = '2026-12-22';

function aplicar(dados: Dados, alteracoes: Alteracao[]): Dados {
  const novo = Object.fromEntries(Object.entries(dados).map(([k, m]) => [k, new Map(m as unknown as Map<string, Registro>)]));
  for (const a of alteracoes) (novo[a.tabela] as Map<string, Registro>).set(a.dados.id, a.dados);
  return novo as unknown as Dados;
}

describe('plano de quitação', () => {
  test.each(contrato.casos)('$nome bate com o cálculo independente', (caso) => {
    const p = planejar(caso.dividas as DividaNoPlano[], caso.extra, caso.estrategia as Estrategia, caso.inicio);
    const e = caso.esperado;
    expect({ juros: p.juros, pago: p.pago, meses: p.meses, fim: p.fim }).toEqual({ juros: e.juros, pago: e.pago, meses: e.meses, fim: e.fim });
    for (const r of p.dividas) {
      const esperado = (e.dividas as Record<string, { meses: number | null; quitadaEm: string | null; juros: number | null; pago: number | null }>)[r.id]!;
      expect({ id: r.id, meses: r.meses, quitadaEm: r.quitadaEm, juros: r.juros, pago: r.pago }).toEqual({ id: r.id, ...esperado });
    }
  });

  it('uma dívida bate com a fórmula da tabela Price (fora o arredondamento mensal)', () => {
    const [P, r, A] = [10_000, 0.02, 500];
    const n = Math.ceil(-Math.log(1 - (r * P) / A) / Math.log(1 + r));
    const depois = P * (1 + r) ** (n - 1) - (A * ((1 + r) ** (n - 1) - 1)) / r;
    const jurosFormula = (n - 1) * A + depois * (1 + r) - P;
    const p = planejar([{ id: 'a', nome: 'a', saldo: P * 100, jurosMes: 200, parcelaMinima: A * 100 }], 0, 'avalanche', HOJE);
    expect(p.meses).toBe(n);
    expect(p.fim).toBe('2029-02-01');
    expect(Math.abs(p.juros! - Math.round(jurosFormula * 100))).toBeLessThanOrEqual(n);
    // O que se paga é o saldo mais os juros, nem um centavo a mais.
    expect(p.pago).toBe(P * 100 + p.juros!);
  });

  it('avalanche paga menos juros; bola de neve acaba antes com a menor', () => {
    const dividas: DividaNoPlano[] = [
      { id: 'cartao', nome: 'Cartão', saldo: 900_000, jurosMes: 650, parcelaMinima: 45_000 },
      { id: 'loja', nome: 'Loja', saldo: 80_000, jurosMes: 150, parcelaMinima: 10_000 },
    ];
    const a = planejar(dividas, 20_000, 'avalanche', HOJE);
    const b = planejar(dividas, 20_000, 'bolaDeNeve', HOJE);
    expect(a.juros!).toBeLessThan(b.juros!);
    expect(b.dividas[0]!.id).toBe('loja');
    expect(b.dividas[0]!.meses!).toBeLessThan(a.dividas.find((d) => d.id === 'loja')!.meses!);
  });

  it('sem dívida, nada a planejar', () => {
    expect(planejar([], 10_000, 'avalanche', HOJE)).toMatchObject({ juros: 0, pago: 0, meses: 0, fim: '2026-12-01', dividas: [] });
  });

  it('saldo pelas parcelas que faltam', () => {
    expect(saldoPelasParcelas(1_299_00, 33, 0)).toBe(33 * 1_299_00);
    // R$ 1.000 por 12 meses a 1% ao mês: valor presente de R$ 11.255,08.
    expect(saldoPelasParcelas(1_000_00, 12, 100)).toBe(11_255_08);
    expect(saldoPelasParcelas(1_000_00, 0, 100)).toBe(0);
  });

  it('juros escritos do jeito brasileiro', () => {
    expect([lerPercentual('2,99'), lerPercentual('2.99%'), lerPercentual('12'), lerPercentual('1,5'), lerPercentual('abc'), lerPercentual('1,234')]).toEqual([299, 299, 1200, 150, null, null]);
    expect([percentual(299), percentual(1200), percentual(150)]).toEqual(['2,99%', '12%', '1,50%']);
  });

  it('cheque especial segue o saldo negativo da conta', () => {
    const conta: Conta = { id: novoId(), excluido: false, nome: 'Sicoob', tipo: 'corrente', saldoInicial: -570_000, saldoInicialEm: '2026-12-01', limiteChequeEspecial: 1_000_000 };
    const cheque: Divida = {
      id: novoId(), excluido: false, nome: 'Cheque especial', tipo: 'chequeEspecial', saldoDevedor: 1, saldoEm: HOJE, jurosMes: 800, parcelaMinima: 0,
      serieId: null, contaId: conta.id, quitadaEm: null,
    };
    const quitada: Divida = { ...cheque, id: novoId(), contaId: null, quitadaEm: '2026-11-01' };
    const v = montarVisao(aplicar(dadosVazios(), [gravar('contas', conta)]), HOJE);
    expect(dividasDoPlano(v, [cheque, quitada]).map((d) => d.saldo)).toEqual([570_000]);
  });
});

describe('reserva de emergência', () => {
  const cat = (nome: string, essencial: boolean): Categoria => ({ id: novoId(), excluido: false, nome, icone: 'casa', cor: 'azul', essencial, ordem: 0, arquivada: false });
  const conta = (valor: number, competencia: string, categoriaId: string): Lancamento => ({
    id: novoId(), excluido: false, natureza: 'pagar', descricao: 'x', valorPrevisto: valor, vencimento: competencia.replace(/01$/, '10'), competencia,
    confirmado: true, quitado: true, serieId: null, parcelaNumero: null, categoriaId, fonteId: null, cartaoId: null, importacaoId: null,
  });

  it('média dos 3 últimos meses fechados, só do que é essencial', () => {
    const [casa, lazer] = [cat('Moradia', true), cat('Lazer', false)];
    const d = aplicar(dadosVazios(), [
      gravar('categorias', casa), gravar('categorias', lazer),
      gravar('lancamentos', conta(300_000, '2026-09-01', casa.id)), gravar('lancamentos', conta(330_000, '2026-10-01', casa.id)),
      gravar('lancamentos', conta(360_000, '2026-11-01', casa.id)), gravar('lancamentos', conta(999_000, '2026-11-01', lazer.id)),
      // Mês atual e mais antigos não entram.
      gravar('lancamentos', conta(900_000, '2026-12-01', casa.id)), gravar('lancamentos', conta(900_000, '2026-08-01', casa.id)),
      gravar('movimentos', { id: novoId(), excluido: false, contaId: 'c', lancamentoId: null, tipo: 'gasto', valor: -30_000, data: '2026-11-15', descricao: 'Mercado', categoriaId: casa.id, transferenciaId: null }),
    ]);
    const g = gastoEssencial(montarVisao(d, HOJE), [...d.movimentos.values()]);
    expect(g).toEqual({ media: 340_000, previsto: false, meses: [{ mes: '2026-09-01', total: 300_000 }, { mes: '2026-10-01', total: 330_000 }, { mes: '2026-11-01', total: 390_000 }] });
  });

  it('mercado no cartão é essencial, pela parcela e no mês da fatura; fatura essencial não conta duas vezes', () => {
    const [comida, cartoes] = [cat('Alimentação', true), cat('Cartões', false)];
    const cartao = { ...novoCartao(), nome: 'Inter' };
    let d = aplicar(dadosVazios(), [gravar('categorias', comida), gravar('categorias', { ...cartoes, icone: 'cartao' }), gravar('cartoes', cartao)]);
    // Compra em 05/09, cartão fecha dia 3: parcelas nas faturas de outubro, novembro e dezembro.
    d = aplicar(d, comprar(d, { cartao, descricao: 'Mercado', data: '2026-09-05', valorTotal: 90_000, parcelas: 3, parcelaInicial: 1, categoriaId: comida.id }));
    d = aplicar(d, comprar(d, { cartao, descricao: 'Cinema', data: '2026-09-05', valorTotal: 50_000, parcelas: 1, parcelaInicial: 1, categoriaId: null }));
    expect(gastoEssencial(montarVisao(d, HOJE), []).meses).toEqual([{ mes: '2026-10-01', total: 30_000 }, { mes: '2026-11-01', total: 30_000 }]);
    const toda = aplicar(d, [gravar('categorias', { ...cartoes, icone: 'cartao', essencial: true })]);
    expect(gastoEssencial(montarVisao(toda, HOJE), []).meses).toEqual([{ mes: '2026-10-01', total: 80_000 }, { mes: '2026-11-01', total: 30_000 }]);
  });

  it('arquivar uma categoria essencial não apaga o que já foi gasto nela', () => {
    const casa = { ...cat('Moradia', true), arquivada: true };
    const d = aplicar(dadosVazios(), [gravar('categorias', casa), gravar('lancamentos', conta(200_000, '2026-11-01', casa.id))]);
    const v = montarVisao(d, HOJE);
    expect([gastoEssencial(v, []).media, v.categorias.length]).toEqual([200_000, 0]);
  });

  it('sem histórico, usa o previsto', () => {
    const casa = cat('Moradia', true);
    const d = aplicar(dadosVazios(), [gravar('categorias', casa), gravar('lancamentos', conta(200_000, '2027-01-01', casa.id))]);
    expect(gastoEssencial(montarVisao(d, HOJE), [])).toMatchObject({ media: 200_000, previsto: true });
  });

  it('marcos, meses cobertos e comemoração uma vez só', () => {
    expect([marcosDa(6), marcosDa(12), marcosDa(3), marcosDa(2)]).toEqual([[1, 3, 6], [1, 3, 6, 12], [1, 3], [1, 2]]);
    expect(mesesCobertos(850_000, 340_000)).toBe(2.5);
    expect(mesesCobertos(-1, 340_000)).toBe(0);
    expect(marcoParaComemorar(340_000, 340_000, 6, 0)).toBe(1);
    expect(marcoParaComemorar(340_000, 340_000, 6, 1)).toBeNull();
    // Pulou do 0 para 3 meses de uma vez: comemora o maior.
    expect(marcoParaComemorar(1_100_000, 340_000, 6, 0)).toBe(3);
    expect(marcoParaComemorar(1, 0, 6, 0)).toBeNull();
  });

  it('simulador: quando cada marco chega', () => {
    // Já tem 1.000; guarda 1.000 por mês a partir deste. Alvos 1.000, 3.000 e 6.500.
    expect(quandoChega(1_000_00, 1_000_00, 0, [1_000_00, 3_000_00, 6_500_00], HOJE)).toEqual(['2026-12-01', '2027-01-01', '2027-05-01']);
    // Rendendo (bem) 5% ao mês, o último chega um mês antes.
    expect(quandoChega(1_000_00, 1_000_00, 500, [6_500_00], HOJE)).toEqual(['2027-04-01']);
    expect(quandoChega(0, 0, 0, [100], HOJE)).toEqual([null]);
    expect([aporteParaChegar(2_040_000, 12), aporteParaChegar(0, 12)]).toEqual([170_000, 0]);
  });

  it('configuração antiga, sem os campos novos, ganha os padrões', () => {
    const { reservaMeses: _a, reservaMarco: _b, estrategiaDivida: _c, extraDivida: _d, ...antiga } = { ...CONFIG_PADRAO, id: novoId() };
    const v = montarVisao(aplicar(dadosVazios(), [gravar('configuracoes', antiga as typeof CONFIG_PADRAO)]), HOJE);
    expect([v.config.reservaMeses, v.config.estrategiaDivida, v.config.extraDivida]).toEqual([6, 'avalanche', 0]);
  });
});
