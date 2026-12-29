import { calcularDisponivel, type Disponivel } from './calculo';
import { faturaAtual, fechaEm, parcelasDe, type Parcela } from './cartoes';
import { inicioDoMes } from './datas';
import type { Cartao, Categoria, Compra, Configuracao, Conta, Dados, Data, Divida, Fonte, Importacao, Lancamento, Movimento, Natureza, Registro, Serie } from './tipos';

export type Situacao = 'pago' | 'atrasado' | 'parcial' | 'confirmado' | 'previsto';

export interface FaturaVista {
  cartao: Cartao;
  parcelas: Parcela[];
  /** Soma das parcelas das compras lançadas. */
  detalhado: number;
  /** O valor informado (do app do banco), ou 0. */
  informado: number;
  /** Informado acima das compras: a parte que não foi detalhada. */
  naoDetalhado: number;
  fechaEm: Data;
  fechada: boolean;
}

export interface LancamentoVisto {
  l: Lancamento;
  /** O valor que vale: o previsto, ou, na fatura, o informado ou a soma das compras. */
  valor: number;
  /** Quanto já foi pago ou recebido. */
  feito: number;
  restante: number;
  situacao: Situacao;
  movimentos: Movimento[];
  serie: Serie | undefined;
  categoria: Categoria | undefined;
  fonte: Fonte | undefined;
  fatura: FaturaVista | undefined;
}

export interface CartaoVisto {
  cartao: Cartao;
  faturas: LancamentoVisto[];
  /** A fatura que está recebendo compras hoje (pode ainda não existir). */
  mesAtual: Data;
  /** Soma do que falta pagar em todas as faturas, inclusive parcelas futuras. */
  emAberto: number;
  limiteLivre: number | null;
}

/** Tudo que as telas precisam, já derivado de uma foto dos dados. */
export interface Visao {
  hoje: Data;
  config: Configuracao;
  contas: { conta: Conta; saldo: number }[];
  /** As que aparecem para escolher; as arquivadas ficam fora. */
  categorias: Categoria[];
  /** Ids das essenciais, inclusive arquivadas: o que já foi gasto nelas continua essencial. */
  essenciais: ReadonlySet<string>;
  fontes: Fonte[];
  lancamentos: LancamentoVisto[];
  porId: Map<string, LancamentoVisto>;
  cartoes: CartaoVisto[];
  compras: Compra[];
  importacoes: Importacao[];
  /** Em aberto primeiro; as quitadas no fim. */
  dividas: Divida[];
  /** Saldo das contas do dia a dia; a reserva fica fora. */
  saldo: number;
  saldoReserva: number;
  aporteRestante: number;
  disponivel: Disponivel;
}

export const CONFIG_PADRAO: Configuracao = {
  id: '', excluido: false, margemSeguranca: 0, incluirPrevistas: false, aporteMensal: 0,
  alertaPorDia: 100_00, primeirosPassosFeitos: false, reservaMeses: 6, reservaMarco: 0, estrategiaDivida: 'avalanche', extraDivida: 0,
};

export const vivos = <T extends Registro>(m: ReadonlyMap<string, T>): T[] => [...m.values()].filter((r) => !r.excluido);

export function situacaoDe(
  l: Lancamento, feito: number, hoje: Data, valor = l.valorPrevisto, confirmado = l.confirmado,
): { restante: number; situacao: Situacao } {
  const restante = l.quitado ? 0 : Math.max(0, valor - feito);
  const situacao: Situacao =
    restante === 0 ? 'pago' : l.vencimento < hoje ? 'atrasado' : feito > 0 ? 'parcial' : confirmado ? 'confirmado' : 'previsto';
  return { restante, situacao };
}

export function montarVisao(dados: Dados, hoje: Data): Visao {
  // Configuração gravada antes de um campo existir chega sem ele: vale o padrão.
  const config: Configuracao = { ...CONFIG_PADRAO, ...vivos(dados.configuracoes)[0] };
  const movimentos = vivos(dados.movimentos);

  const contas = vivos(dados.contas)
    .map((conta) => ({ conta, saldo: conta.saldoInicial }))
    .sort((a, b) => a.conta.nome.localeCompare(b.conta.nome, 'pt-BR'));
  const contaPorId = new Map(contas.map((c) => [c.conta.id, c]));

  const porLancamento = new Map<string, Movimento[]>();
  let aportado = 0;
  const mes = inicioDoMes(hoje);
  for (const m of movimentos) {
    const c = contaPorId.get(m.contaId);
    if (c) {
      // O saldo inicial já inclui o que aconteceu antes dele.
      if (m.data >= c.conta.saldoInicialEm) c.saldo += m.valor;
      if (c.conta.tipo === 'reserva' && m.tipo === 'transferencia' && inicioDoMes(m.data) === mes) aportado += m.valor;
    }
    if (m.lancamentoId) {
      const lista = porLancamento.get(m.lancamentoId);
      if (lista) lista.push(m);
      else porLancamento.set(m.lancamentoId, [m]);
    }
  }

  const compras = vivos(dados.compras).sort((a, b) => b.data.localeCompare(a.data) || a.descricao.localeCompare(b.descricao, 'pt-BR'));
  const parcelasPorFatura = new Map<string, Parcela[]>();
  for (const c of compras) {
    for (const p of parcelasDe(c)) {
      const chave = `${c.cartaoId}/${p.fatura}`;
      const lista = parcelasPorFatura.get(chave);
      if (lista) lista.push(p);
      else parcelasPorFatura.set(chave, [p]);
    }
  }

  const lancamentos = vivos(dados.lancamentos)
    .map((l): LancamentoVisto => {
      const movs = porLancamento.get(l.id) ?? [];
      const feito = Math.abs(movs.reduce((s, m) => s + m.valor, 0));
      const cartao = l.cartaoId ? dados.cartoes.get(l.cartaoId) : undefined;
      let fatura: FaturaVista | undefined;
      let valor = l.valorPrevisto;
      let confirmado = l.confirmado;
      if (cartao) {
        const parcelas = parcelasPorFatura.get(`${cartao.id}/${l.competencia}`) ?? [];
        const detalhado = parcelas.reduce((s, p) => s + p.valor, 0);
        const informado = l.valorPrevisto;
        const fecha = fechaEm(cartao, l.competencia);
        valor = informado > 0 ? informado : detalhado;
        // Antes de fechar, a fatura ainda pode crescer: o valor é uma estimativa, a menos que tenha sido informado.
        confirmado = informado > 0 || fecha <= hoje;
        fatura = { cartao, parcelas, detalhado, informado, naoDetalhado: Math.max(0, informado - detalhado), fechaEm: fecha, fechada: fecha <= hoje };
      }
      return {
        l, valor, feito, movimentos: movs, ...situacaoDe(l, feito, hoje, valor, confirmado), fatura,
        serie: l.serieId ? dados.series.get(l.serieId) : undefined,
        categoria: l.categoriaId ? dados.categorias.get(l.categoriaId) : undefined,
        fonte: l.fonteId ? dados.fontes.get(l.fonteId) : undefined,
      };
    })
    // Fatura sem compra e sem valor informado não é conta: some até ter alguma coisa.
    .filter((v) => !v.fatura || v.valor > 0 || v.feito > 0)
    .sort((a, b) => a.l.vencimento.localeCompare(b.l.vencimento) || a.l.descricao.localeCompare(b.l.descricao, 'pt-BR'));

  const soma = (reserva: boolean) =>
    contas.filter((c) => (c.conta.tipo === 'reserva') === reserva).reduce((s, c) => s + c.saldo, 0);
  const saldo = soma(false);
  const aporteRestante = Math.max(0, config.aporteMensal - aportado);

  const cartoes = vivos(dados.cartoes)
    .map((cartao): CartaoVisto => {
      const faturas = lancamentos.filter((v) => v.l.cartaoId === cartao.id);
      const emAberto = faturas.reduce((s, v) => s + v.restante, 0);
      return {
        cartao, faturas, mesAtual: faturaAtual(cartao, hoje), emAberto,
        limiteLivre: cartao.limite > 0 ? cartao.limite - emAberto : null,
      };
    })
    .sort((a, b) => Number(a.cartao.arquivado) - Number(b.cartao.arquivado) || a.cartao.nome.localeCompare(b.cartao.nome, 'pt-BR'));

  return {
    hoje, config, contas, lancamentos, saldo, aporteRestante, cartoes, compras,
    importacoes: vivos(dados.importacoes).sort((a, b) => b.importadaEm.localeCompare(a.importadaEm)),
    dividas: vivos(dados.dividas).sort((a, b) => Number(!!a.quitadaEm) - Number(!!b.quitadaEm) || a.nome.localeCompare(b.nome, 'pt-BR')),
    porId: new Map(lancamentos.map((v) => [v.l.id, v])),
    saldoReserva: soma(true),
    essenciais: new Set(vivos(dados.categorias).filter((c) => c.essencial).map((c) => c.id)),
    categorias: vivos(dados.categorias).filter((c) => !c.arquivada).sort((a, b) => a.ordem - b.ordem),
    fontes: vivos(dados.fontes).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    disponivel: calcularDisponivel({
      hoje, saldo, aporte: aporteRestante, margem: config.margemSeguranca, alertaPorDia: config.alertaPorDia,
      incluirPrevistas: config.incluirPrevistas,
      itens: lancamentos.map((v) => ({
        natureza: v.l.natureza, vencimento: v.l.vencimento, restante: v.restante, confirmado: v.l.confirmado,
      })),
    }),
  };
}

export const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Descrições já usadas, da mais recente para a mais antiga, uma vez cada. */
export function sugestoes(visao: Visao, natureza: Natureza, texto: string, maximo = 5): LancamentoVisto[] {
  const busca = semAcento(texto);
  const vistas = new Set<string>();
  const saida: LancamentoVisto[] = [];
  const passadosPrimeiro = visao.lancamentos
    .filter((v) => v.l.natureza === natureza && !v.l.cartaoId && semAcento(v.l.descricao).includes(busca))
    .sort((a, b) => {
      const fa = a.l.vencimento > visao.hoje;
      const fb = b.l.vencimento > visao.hoje;
      if (fa !== fb) return fa ? 1 : -1;
      return fa ? a.l.vencimento.localeCompare(b.l.vencimento) : b.l.vencimento.localeCompare(a.l.vencimento);
    });
  for (const v of passadosPrimeiro) {
    const chave = semAcento(v.l.descricao);
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    saida.push(v);
    if (saida.length === maximo) break;
  }
  return saida;
}

/** Conta de onde os pagamentos saem por padrão: a primeira corrente; senão, qualquer uma fora da reserva. */
export const contaPadrao = (visao: Visao): Conta | undefined =>
  (visao.contas.find((c) => c.conta.tipo === 'corrente') ?? visao.contas.find((c) => c.conta.tipo !== 'reserva'))?.conta;

/** Para pagar um lançamento: a conta do cartão, se for fatura e ela ainda existir; senão a padrão. */
export const contaParaPagar = (visao: Visao, v: LancamentoVisto): Conta | undefined =>
  visao.contas.find((c) => c.conta.id === v.fatura?.cartao.contaId && c.conta.tipo !== 'reserva')?.conta ?? contaPadrao(visao);
