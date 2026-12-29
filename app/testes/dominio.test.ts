import { describe, expect, it, test } from 'vitest';
import contrato from '../../contratos/disponivel.json';
import { completarRecorrentes, desfazerPagamento, editar, excluir, gastar, lancar, ocorrencias, registrarPagamento, transferir, ajustarSaldo, valorDaParcela, type NovoLancamento } from '../src/dominio/acoes';
import { calcularDisponivel, type EntradaCalculo } from '../src/dominio/calculo';
import { CONFIG_PADRAO, montarVisao, sugestoes } from '../src/dominio/consultas';
import { dataFalada, dataNoMes, dataValida, fimDoMes, somarDias, somarMeses } from '../src/dominio/datas';
import { digitosParaCentavos, reais, reaisInteiros } from '../src/dominio/dinheiro';
import { fraseDoAperto, fraseDoDia } from '../src/dominio/frases';
import { idDerivado, novoId } from '../src/dominio/ids';
import { dadosVazios, gravar, type Alteracao, type Conta, type Dados, type Registro, type Serie } from '../src/dominio/tipos';

const HOJE = '2026-12-21';

export function aplicar(dados: Dados, alteracoes: Alteracao[]): Dados {
  const novo = Object.fromEntries(Object.entries(dados).map(([k, m]) => [k, new Map(m as unknown as Map<string, Registro>)]));
  for (const a of alteracoes) (novo[a.tabela] as Map<string, Registro>).set(a.dados.id, a.dados);
  return novo as unknown as Dados;
}

const conta = (extra: Partial<Conta> = {}): Conta => ({
  id: novoId(), excluido: false, nome: 'Inter', tipo: 'corrente', saldoInicial: 100_000, saldoInicialEm: '2026-12-01',
  limiteChequeEspecial: 0, ...extra,
});
const novo = (extra: Partial<NovoLancamento> = {}): NovoLancamento => ({
  natureza: 'pagar', descricao: 'Carro', valor: 189_000, vencimento: '2026-12-26', confirmado: true, categoriaId: null,
  fonteId: null, repeticao: 'uma-vez', ...extra,
});
const base = (...a: Alteracao[][]) => a.reduce(aplicar, dadosVazios());

describe('contrato do disponível', () => {
  it.each(contrato.casos.map((c) => [c.nome, c] as const))('%s', (_, c) => {
    expect(calcularDisponivel(c.entrada as EntradaCalculo)).toEqual(c.esperado);
  });

  it('gastar o disponível inteiro hoje nunca derruba nenhum dia, e um centavo a mais derruba', () => {
    let semente = 7;
    const sorteio = (n: number) => (semente = (semente * 1103515245 + 12345) % 2147483648) % n;
    for (let rodada = 0; rodada < 500; rodada++) {
      const e: EntradaCalculo = {
        hoje: somarDias('2026-12-01', sorteio(31)), saldo: sorteio(900_000) - 100_000, aporte: sorteio(50_000), margem: sorteio(50_000),
        alertaPorDia: 10_000, incluirPrevistas: sorteio(2) === 1,
        itens: Array.from({ length: sorteio(12) }, () => ({
          natureza: sorteio(2) ? 'pagar' as const : 'receber' as const, vencimento: somarDias('2026-11-25', sorteio(50)),
          restante: sorteio(300_000), confirmado: sorteio(2) === 1,
        })),
      };
      const d = calcularDisponivel(e);
      // Gasta no ritmo sugerido, dia a dia, até o dia apertado, e confere cada dia.
      if (d.sobraMinima > 0) {
        expect(calcularDisponivel({ ...e, saldo: e.saldo - d.disponivel }).sobraMinima).toBe(0);
        const gastos = [];
        for (let dia = e.hoje; dia <= d.diaApertado; dia = somarDias(dia, 1))
          gastos.push({ natureza: 'pagar' as const, vencimento: dia, restante: d.porDia, confirmado: true });
        expect(calcularDisponivel({ ...e, itens: [...e.itens, ...gastos] }).sobraMinima).toBeGreaterThanOrEqual(0);
      }
      expect(calcularDisponivel({ ...e, saldo: e.saldo - d.sobraMinima - 1 }).semaforo).toBe('vermelho');
      expect(d.disponivel).toBeLessThanOrEqual(Math.max(0, d.sobraFinal));
    }
  });
});

describe('datas e dinheiro', () => {
  test('meses curtos, bissextos e virada de ano', () => {
    expect(dataNoMes('2027-02-01', 31)).toBe('2027-02-28');
    expect(dataNoMes('2028-02-01', 31)).toBe('2028-02-29');
    expect(somarMeses('2026-12-01', 1)).toBe('2027-01-01');
    expect(somarMeses('2026-01-01', -1)).toBe('2025-12-01');
    expect(fimDoMes('2026-12-21')).toBe('2026-12-31');
    expect(dataValida('2027-02-30')).toBe(false);
  });
  test('datas faladas', () => {
    expect(dataFalada('2026-12-22', HOJE)).toBe('Amanhã');
    expect(dataFalada('2026-12-26', HOJE)).toBe('Sábado, 26');
    expect(dataFalada('2027-01-09', HOJE)).toBe('Sábado, 9 de janeiro de 2027');
  });
  test('formatação brasileira', () => {
    expect(reais(123_456_789)).toBe('R$ 1.234.567,89');
    expect(reais(-5)).toBe('− R$ 0,05');
    expect(reaisInteiros(4_857)).toBe('R$ 48');
    expect(digitosParaCentavos('R$ 1.234,56')).toBe(123_456);
  });
});

describe('ids', () => {
  test('derivado é estável, válido e não colide entre meses e séries', () => {
    const ids = new Set<string>();
    for (let s = 0; s < 200; s++) {
      const serie = novoId();
      expect(idDerivado(serie, '2026-01')).toBe(idDerivado(serie, '2026-01'));
      for (let n = 1; n <= 60; n++) ids.add(idDerivado(serie, String(n)));
    }
    expect(ids.size).toBe(12_000);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  test('v7 carrega o horário', () => expect(novoId(0x0123456789ab).startsWith('01234567-89ab-7')).toBe(true));
});

describe('séries', () => {
  test('parcelada 19/60 gera da 19 à 60, com dia 31 ajustado', () => {
    const a = lancar(novo({ vencimento: '2026-12-31', repeticao: { parcelaInicial: 19, total: 60 } }), HOJE);
    const ls = montarVisao(base(a), HOJE).lancamentos.map((v) => v.l);
    expect(ls).toHaveLength(42);
    expect(ls.slice(0, 3).map((l) => [l.parcelaNumero, l.vencimento])).toEqual([[19, '2026-12-31'], [20, '2027-01-31'], [21, '2027-02-28']]);
    expect(ls.at(-1)).toMatchObject({ parcelaNumero: 60, vencimento: '2030-05-31' });
  });

  test('recorrente cobre 13 meses e completa com o passar do tempo, sem recriar o que foi apagado', () => {
    let d = base(lancar(novo({ repeticao: 'todo-mes' }), HOJE));
    expect(d.lancamentos.size).toBe(13);
    expect(completarRecorrentes(d, HOJE)).toEqual([]);
    const v = montarVisao(d, HOJE);
    d = aplicar(d, excluir(v, v.lancamentos[1]!, 'so-esta'));
    const novas = completarRecorrentes(d, '2027-02-10');
    expect(novas.map((a) => (a.dados as { competencia: string }).competencia)).toEqual(['2028-01-01', '2028-02-01']);
    expect(novas.every((a) => a.op === 'criar')).toBe(true);
  });

  test('excluir esta e as próximas encerra a série e preserva as pagas', () => {
    let d = base([gravar('contas', conta())], lancar(novo({ repeticao: 'todo-mes' }), HOJE));
    let v = montarVisao(d, HOJE);
    const paga = v.lancamentos[4]!;
    d = aplicar(d, registrarPagamento(paga, { contaId: v.contas[0]!.conta.id, valor: 189_000, data: HOJE, quitar: true }).alteracoes);
    v = montarVisao(d, HOJE);
    d = aplicar(d, excluir(v, v.lancamentos[2]!, 'proximas'));
    v = montarVisao(d, HOJE);
    expect(v.lancamentos.map((x) => x.l.vencimento)).toEqual(['2026-12-26', '2027-01-26', '2027-04-26']);
    expect(completarRecorrentes(d, '2027-06-01')).toEqual([]);
  });

  test('editar esta e as próximas muda valor e dia; só esta não mexe nas outras', () => {
    let d = base(lancar(novo({ repeticao: 'todo-mes' }), HOJE));
    let v = montarVisao(d, HOJE);
    const alvo = v.lancamentos[1]!;
    const edicao = { ...alvo.l, valorPrevisto: 200_000, vencimento: '2027-01-31' };
    const so = montarVisao(aplicar(d, editar(v, alvo, edicao, 'so-esta')), HOJE);
    expect(so.lancamentos.filter((x) => x.l.valorPrevisto === 200_000)).toHaveLength(1);
    d = aplicar(d, editar(v, alvo, edicao, 'proximas'));
    v = montarVisao(d, HOJE);
    expect(v.lancamentos.slice(0, 3).map((x) => [x.l.valorPrevisto, x.l.vencimento])).toEqual([
      [189_000, '2026-12-26'], [200_000, '2027-01-31'], [200_000, '2027-02-28']]);
    expect(completarRecorrentes(d, '2027-02-01').map((a) => a.dados)).toMatchObject([{ vencimento: '2028-01-31' }, { vencimento: '2028-02-29' }]);
  });

  test('série começando no futuro também nasce com 13 meses', () => {
    const s = lancar(novo({ vencimento: '2027-03-05', repeticao: 'todo-mes' }), HOJE)[0]!.dados as Serie;
    expect(ocorrencias(s, HOJE)).toHaveLength(13);
  });

  test('dividir o total nunca soma menos que ele', () => expect(valorDaParcela(100_00, 3) * 3).toBeGreaterThanOrEqual(100_00));
});

describe('pagamentos e saldos', () => {
  const c = conta();
  const pagar = lancar(novo({ valor: 38_000, descricao: 'Energia', vencimento: '2026-12-22' }), HOJE);
  const receber = lancar(novo({ natureza: 'receber', valor: 500_000, descricao: 'Cliente', vencimento: '2026-12-15' }), HOJE);
  const d0 = base([gravar('contas', c)], pagar, receber);
  const id = (a: Alteracao[]) => a[0]!.dados.id;

  test('conta paga por valor menor fica encerrada, e desfazer volta tudo', () => {
    const v = montarVisao(d0, HOJE);
    const p = registrarPagamento(v.porId.get(id(pagar))!, { contaId: c.id, valor: 36_500, data: HOJE, quitar: true });
    const depois = montarVisao(aplicar(d0, p.alteracoes), HOJE);
    expect(depois.saldo).toBe(63_500);
    expect(depois.porId.get(id(pagar))).toMatchObject({ situacao: 'pago', restante: 0, feito: 36_500 });
    const voltou = montarVisao(aplicar(aplicar(d0, p.alteracoes), p.desfazer), HOJE);
    expect(voltou.saldo).toBe(100_000);
    expect(voltou.porId.get(id(pagar))).toMatchObject({ situacao: 'confirmado', restante: 38_000 });
  });

  test('recebimento parcial deixa o resto em aberto e atrasado; completar encerra', () => {
    let v = montarVisao(d0, HOJE);
    expect(v.porId.get(id(receber))!.situacao).toBe('atrasado');
    let d = aplicar(d0, registrarPagamento(v.porId.get(id(receber))!, { contaId: c.id, valor: 300_000, data: HOJE, quitar: false }).alteracoes);
    v = montarVisao(d, HOJE);
    expect(v.porId.get(id(receber))).toMatchObject({ restante: 200_000, situacao: 'atrasado', feito: 300_000 });
    d = aplicar(d, registrarPagamento(v.porId.get(id(receber))!, { contaId: c.id, valor: 200_000, data: HOJE, quitar: false }).alteracoes);
    v = montarVisao(d, HOJE);
    expect(v.porId.get(id(receber))).toMatchObject({ restante: 0, situacao: 'pago' });
    const r = v.porId.get(id(receber))!;
    d = aplicar(d, desfazerPagamento(r, r.movimentos[1]!));
    expect(montarVisao(d, HOJE).porId.get(id(receber))!.restante).toBe(200_000);
  });

  test('movimento anterior ao saldo inicial não mexe no saldo', () => {
    const v = montarVisao(d0, HOJE);
    const p = registrarPagamento(v.porId.get(id(pagar))!, { contaId: c.id, valor: 38_000, data: '2026-11-30', quitar: true });
    expect(montarVisao(aplicar(d0, p.alteracoes), HOJE).saldo).toBe(100_000);
  });

  test('excluir um lançamento pago devolve o dinheiro ao saldo', () => {
    const v = montarVisao(d0, HOJE);
    const d = aplicar(d0, registrarPagamento(v.porId.get(id(pagar))!, { contaId: c.id, valor: 38_000, data: HOJE, quitar: true }).alteracoes);
    const v2 = montarVisao(d, HOJE);
    expect(montarVisao(aplicar(d, excluir(v2, v2.porId.get(id(pagar))!, 'so-esta')), HOJE).saldo).toBe(100_000);
  });

  test('gasto, conferência e aporte', () => {
    const reserva = conta({ nome: 'Reserva', tipo: 'reserva', saldoInicial: 0 });
    const cfg = { ...CONFIG_PADRAO, id: novoId(), excluido: false, margemSeguranca: 0, incluirPrevistas: false, aporteMensal: 30_000, alertaPorDia: 10_000, primeirosPassosFeitos: true };
    let d = aplicar(d0, [gravar('contas', reserva), gravar('configuracoes', cfg)]);
    expect(montarVisao(d, HOJE).aporteRestante).toBe(30_000);
    const antes = montarVisao(d, HOJE).disponivel.disponivel;
    d = aplicar(d, transferir(c, reserva, 20_000, HOJE));
    let v = montarVisao(d, HOJE);
    expect([v.saldo, v.saldoReserva, v.aporteRestante]).toEqual([80_000, 20_000, 10_000]);
    // Guardar o que já estava planejado não muda o disponível.
    expect(v.disponivel.disponivel).toBe(antes);
    d = aplicar(d, gastar(c.id, 5_000, HOJE, 'Padaria', null));
    d = aplicar(d, ajustarSaldo(c.id, 75_000, 71_234, HOJE));
    v = montarVisao(d, HOJE);
    expect(v.saldo).toBe(71_234);
    expect(ajustarSaldo(c.id, 1, 1, HOJE)).toEqual([]);
  });

  test('sugestões ignoram acento e trazem a mais recente primeiro', () => {
    const d = aplicar(d0, lancar(novo({ descricao: 'Água', vencimento: '2026-12-10' }), HOJE));
    const v = montarVisao(d, HOJE);
    expect(sugestoes(v, 'pagar', 'agua').map((s) => s.l.descricao)).toEqual(['Água']);
    expect(sugestoes(v, 'pagar', '').map((s) => s.l.descricao)).toEqual(['Água', 'Energia']);
  });
});

describe('frases', () => {
  const d = (i: number) => calcularDisponivel(contrato.casos[i]!.entrada as EntradaCalculo);
  test('aperto no meio do mês', () => expect(fraseDoDia(d(0), HOJE, reaisInteiros).texto)
    .toBe('Você pode gastar até R$ 48/dia até domingo, 27. Na segunda alivia.'));
  test('mês folgado', () => expect(fraseDoDia(d(1), '2026-12-12', reaisInteiros).texto).toBe('Você pode gastar até R$ 200/dia até o dia 31.'));
  test('sem culpa quando falta', () => expect(fraseDoDia(d(4), HOJE, reaisInteiros).texto)
    .toBe('Mês apertado à vista: faltam R$ 1.900 até domingo, 27. Quer ver o que dá para adiar?'));
  test('aperto depois do período', () => expect(fraseDoAperto(d(5), '2026-12-31', reaisInteiros))
    .toBe('Dia 5 de janeiro pede atenção: vão faltar R$ 1.200. Vale guardar um pouco do que sobra agora.'));
});
