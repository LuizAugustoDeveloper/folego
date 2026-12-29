import type { LancamentoVisto, Visao } from './consultas';
import { dataNoMes, diaDoMes, inicioDoMes, somarMeses } from './datas';
import { idDerivado, novoId } from './ids';
import { criar, gravar, type Alteracao, type Conta, type Dados, type Data, type Lancamento, type Movimento, type Natureza, type Serie } from './tipos';

/** Recorrentes ficam prontas para o mês atual e os 12 seguintes. */
export const MESES_A_FRENTE = 12;

export interface NovoLancamento {
  natureza: Natureza;
  descricao: string;
  valor: number;
  vencimento: Data;
  confirmado: boolean;
  categoriaId: string | null;
  fonteId: string | null;
  repeticao: 'uma-vez' | 'todo-mes' | { parcelaInicial: number; total: number };
}

const lancamentoDaSerie = (s: Serie, chave: string, mes: Data, parcelaNumero: number | null): Lancamento => ({
  // Id calculado a partir da série: dois aparelhos gerando o mesmo mês chegam ao mesmo registro.
  id: idDerivado(s.id, chave), excluido: false, natureza: s.natureza, descricao: s.descricao, valorPrevisto: s.valor,
  vencimento: dataNoMes(mes, s.diaVencimento), competencia: mes, confirmado: s.confirmado, quitado: false,
  serieId: s.id, parcelaNumero, categoriaId: s.categoriaId, fonteId: s.fonteId, cartaoId: null, importacaoId: s.importacaoId,
});

export function ocorrencias(s: Serie, hoje: Data): Lancamento[] {
  const primeiroMes = inicioDoMes(s.primeiraData);
  const saida: Lancamento[] = [];
  if (s.tipo === 'parcelada') {
    for (let n = s.parcelaInicial; n <= (s.totalParcelas ?? 0); n++)
      saida.push(lancamentoDaSerie(s, String(n), somarMeses(primeiroMes, n - s.parcelaInicial), n));
  } else {
    const base = primeiroMes > inicioDoMes(hoje) ? primeiroMes : inicioDoMes(hoje);
    const ultimo = somarMeses(base, MESES_A_FRENTE);
    for (let mes = primeiroMes; mes <= ultimo; mes = somarMeses(mes, 1))
      saida.push(lancamentoDaSerie(s, mes.slice(0, 7), mes, null));
  }
  return saida.filter((l) => !s.encerradaEm || l.vencimento < s.encerradaEm);
}

export function lancar(n: NovoLancamento, hoje: Data): Alteracao[] {
  const comum = {
    excluido: false, natureza: n.natureza, descricao: n.descricao.trim(), confirmado: n.confirmado,
    categoriaId: n.categoriaId, fonteId: n.fonteId,
  };
  if (n.repeticao === 'uma-vez') {
    return [gravar('lancamentos', {
      ...comum, id: novoId(), valorPrevisto: n.valor, vencimento: n.vencimento, competencia: inicioDoMes(n.vencimento),
      quitado: false, serieId: null, parcelaNumero: null, cartaoId: null, importacaoId: null,
    })];
  }
  const parcelada = n.repeticao !== 'todo-mes';
  const serie: Serie = {
    ...comum, id: novoId(), tipo: parcelada ? 'parcelada' : 'recorrente', valor: n.valor,
    diaVencimento: diaDoMes(n.vencimento), primeiraData: n.vencimento,
    parcelaInicial: typeof n.repeticao === 'object' ? n.repeticao.parcelaInicial : 1,
    totalParcelas: typeof n.repeticao === 'object' ? n.repeticao.total : null, encerradaEm: null, importacaoId: null,
  };
  return [gravar('series', serie), ...ocorrencias(serie, hoje).map((l) => criar('lancamentos', l))];
}

/** Gera os meses que ainda faltam das contas recorrentes. */
export function completarRecorrentes(dados: Dados, hoje: Data): Alteracao[] {
  return [...dados.series.values()]
    .filter((s) => !s.excluido && s.tipo === 'recorrente')
    .flatMap((s) => ocorrencias(s, hoje))
    .filter((l) => !dados.lancamentos.has(l.id))
    .map((l) => criar('lancamentos', l));
}

/** Total dividido em parcelas iguais, arredondando o centavo para cima (nunca prometer menos que a conta). */
export const valorDaParcela = (total: number, parcelas: number): number => Math.ceil(total / parcelas);

export interface Pagamento {
  contaId: string;
  valor: number;
  data: Data;
  /** Encerra o lançamento mesmo se o valor for menor que o previsto. */
  quitar: boolean;
}

export function registrarPagamento(v: LancamentoVisto, p: Pagamento): { alteracoes: Alteracao[]; desfazer: Alteracao[] } {
  const saida = v.l.natureza === 'pagar';
  const mov: Movimento = {
    id: novoId(), excluido: false, contaId: p.contaId, lancamentoId: v.l.id, tipo: saida ? 'pagamento' : 'recebimento',
    valor: saida ? -p.valor : p.valor, data: p.data, descricao: null, categoriaId: null, transferenciaId: null,
  };
  const encerra = p.quitar && p.valor < v.restante;
  return {
    alteracoes: [gravar('movimentos', mov), ...(encerra ? [gravar('lancamentos', { ...v.l, quitado: true })] : [])],
    desfazer: [gravar('movimentos', { ...mov, excluido: true }), ...(encerra ? [gravar('lancamentos', v.l)] : [])],
  };
}

export const desfazerPagamento = (v: LancamentoVisto, mov: Movimento): Alteracao[] => [
  gravar('movimentos', { ...mov, excluido: true }),
  ...(v.l.quitado ? [gravar('lancamentos', { ...v.l, quitado: false })] : []),
];

export type Alcance = 'so-esta' | 'proximas';
export type Edicao = Pick<Lancamento, 'descricao' | 'valorPrevisto' | 'vencimento' | 'confirmado' | 'categoriaId' | 'fonteId'>;

/** As outras ocorrências em aberto, da mesma série, a partir desta. Com pagamento registrado, não se mexe. */
const proximasAbertas = (visao: Visao, v: LancamentoVisto) =>
  visao.lancamentos.filter((o) => o.l.serieId === v.l.serieId && o.l.id !== v.l.id
    && o.l.competencia >= v.l.competencia && o.feito === 0 && !o.l.quitado);

export function editar(visao: Visao, v: LancamentoVisto, e: Edicao, alcance: Alcance): Alteracao[] {
  const esta = gravar('lancamentos', { ...v.l, ...e });
  if (alcance === 'so-esta' || !v.serie) return [esta];
  const dia = e.vencimento === v.l.vencimento ? v.serie.diaVencimento : diaDoMes(e.vencimento);
  const mudaDia = dia !== v.serie.diaVencimento;
  const comum = { descricao: e.descricao, categoriaId: e.categoriaId, fonteId: e.fonteId, confirmado: e.confirmado };
  return [
    gravar('series', { ...v.serie, ...comum, valor: e.valorPrevisto, diaVencimento: dia }),
    esta,
    ...proximasAbertas(visao, v).map((o) => gravar('lancamentos', {
      ...o.l, ...comum, valorPrevisto: e.valorPrevisto,
      vencimento: mudaDia ? dataNoMes(o.l.competencia, dia) : o.l.vencimento,
    })),
  ];
}

export function excluir(visao: Visao, v: LancamentoVisto, alcance: Alcance): Alteracao[] {
  // Os pagamentos saem junto; senão o saldo ficaria com um movimento que ninguém mais vê.
  const esta = [
    ...v.movimentos.map((m) => gravar('movimentos', { ...m, excluido: true })),
    gravar('lancamentos', { ...v.l, excluido: true }),
  ];
  if (alcance === 'so-esta' || !v.serie) return esta;
  return [
    gravar('series', { ...v.serie, encerradaEm: dataNoMes(v.l.competencia, v.serie.diaVencimento) }),
    ...esta,
    ...proximasAbertas(visao, v).map((o) => gravar('lancamentos', { ...o.l, excluido: true })),
  ];
}

const movimentoSolto = (contaId: string, tipo: 'gasto' | 'ajuste' | 'transferencia', valor: number, data: Data): Movimento => ({
  id: novoId(), excluido: false, contaId, lancamentoId: null, tipo, valor, data, descricao: null, categoriaId: null, transferenciaId: null,
});

export const gastar = (contaId: string, valor: number, data: Data, descricao: string, categoriaId: string | null): Alteracao[] =>
  [gravar('movimentos', { ...movimentoSolto(contaId, 'gasto', -valor, data), descricao: descricao.trim() || null, categoriaId })];

/** Deixa o saldo do app igual ao do banco. `atual` já considera o que foi marcado como pago na conferência. */
export const ajustarSaldo = (contaId: string, atual: number, real: number, data: Data): Alteracao[] =>
  atual === real ? [] : [gravar('movimentos', { ...movimentoSolto(contaId, 'ajuste', real - atual, data), descricao: 'Conferência de saldo' })];

export function transferir(de: Conta, para: Conta, valor: number, data: Data): Alteracao[] {
  const transferenciaId = novoId();
  return [
    gravar('movimentos', { ...movimentoSolto(de.id, 'transferencia', -valor, data), transferenciaId }),
    gravar('movimentos', { ...movimentoSolto(para.id, 'transferencia', valor, data), transferenciaId }),
  ];
}
