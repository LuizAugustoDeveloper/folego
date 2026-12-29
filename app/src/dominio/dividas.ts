import type { Visao } from './consultas';
import { inicioDoMes, somarMeses } from './datas';
import { novoId } from './ids';
import type { Data, Divida, Estrategia, Serie, TipoDivida } from './tipos';

/*
 * Plano de quitação, mês a mês, em centavos inteiros:
 *   1. cada dívida rende os juros do mês sobre o saldo (arredondado ao centavo);
 *   2. paga-se a parcela mínima de todas (ou o que faltar, se for menos);
 *   3. o que sobrar do orçamento vai para a dívida da vez: a de juros mais altos (avalanche) ou a de
 *      menor saldo (bola de neve). Quando uma dívida acaba, a parcela dela continua no orçamento.
 * O orçamento do mês é a soma das parcelas mínimas mais o extra escolhido.
 * O saldo total pode subir num mês e cair depois: quitada a dívida cara, os juros do conjunto diminuem.
 * Por isso a simulação só para em 50 anos ou quando não há mais volta: até a menor taxa em aberto, sobre
 * o saldo todo, já consome o orçamento. O que não acabou fica sem data, sem juros e sem total pago.
 * O primeiro mês do plano é o mês que vem: o saldo informado já desconta o pagamento deste mês.
 * Conferido contra uma implementação independente em `contratos/quitacao.py` (`contratos/quitacao.json`).
 */

/** O limite da simulação: 50 anos. Passou disso, a dívida "não acaba" com esse orçamento. */
export const MESES_MAXIMOS = 600;
/** R$ 10 bilhões: acima disso a dívida não acaba, e a conta em centavos deixaria de ser exata. */
const SALDO_MAXIMO = 1e12;

export interface DividaNoPlano {
  id: string;
  nome: string;
  saldo: number;
  /** Centésimos de ponto percentual ao mês: 2,99% = 299. */
  jurosMes: number;
  parcelaMinima: number;
}

export interface ResultadoDivida {
  id: string;
  /** Mês (dia 1) em que a dívida acaba, ou null se não acaba em 50 anos. */
  quitadaEm: string | null;
  /** Quantos meses até acabar (1 = no primeiro mês do plano). */
  meses: number | null;
  /** null quando não acaba: o número cresceria sem fim. */
  juros: number | null;
  pago: number | null;
}

export interface Plano {
  estrategia: Estrategia;
  /** Na ordem em que recebem o extra. */
  dividas: ResultadoDivida[];
  juros: number | null;
  pago: number | null;
  /** Mês em que a última dívida acaba, ou null. */
  fim: string | null;
  meses: number | null;
  /** Saldo total no fim de cada mês do plano. */
  saldos: number[];
  orcamento: number;
}

export const jurosDoMes = (saldo: number, jurosMes: number): number => Math.round((saldo * jurosMes) / 10_000);

/** Quem recebe o extra primeiro. Empate: a outra regra decide, depois o nome. */
function ordenar<T extends { d: DividaNoPlano; saldo: number }>(lista: T[], estrategia: Estrategia): T[] {
  return [...lista].sort((a, b) =>
    estrategia === 'avalanche'
      ? b.d.jurosMes - a.d.jurosMes || a.saldo - b.saldo || a.d.nome.localeCompare(b.d.nome)
      : a.saldo - b.saldo || b.d.jurosMes - a.d.jurosMes || a.d.nome.localeCompare(b.d.nome));
}

export function planejar(dividas: DividaNoPlano[], extra: number, estrategia: Estrategia, inicio: string): Plano {
  const estado = dividas.filter((d) => d.saldo > 0).map((d) => ({ d, saldo: d.saldo, juros: 0, pago: 0, meses: null as number | null }));
  const orcamento = estado.reduce((s, e) => s + e.d.parcelaMinima, 0) + extra;
  const saldos: number[] = [];
  // A ordem de quem recebe o extra é refeita todo mês: na bola de neve, o saldo muda.
  let mes = 0;
  while (estado.some((e) => e.saldo > 0) && mes < MESES_MAXIMOS) {
    mes++;
    const ativas = estado.filter((e) => e.saldo > 0);
    for (const e of ativas) {
      const j = jurosDoMes(e.saldo, e.d.jurosMes);
      e.saldo += j;
      e.juros += j;
    }
    let sobra = orcamento;
    for (const e of ativas) {
      const p = Math.min(e.saldo, e.d.parcelaMinima, sobra);
      e.saldo -= p;
      e.pago += p;
      sobra -= p;
    }
    for (const e of ordenar(ativas.filter((x) => x.saldo > 0), estrategia)) {
      if (sobra <= 0) break;
      const p = Math.min(e.saldo, sobra);
      e.saldo -= p;
      e.pago += p;
      sobra -= p;
    }
    for (const e of ativas) if (e.saldo === 0 && e.meses === null) e.meses = mes;
    const depois = estado.reduce((s, e) => s + e.saldo, 0);
    saldos.push(depois);
    const vivas = ativas.filter((e) => e.saldo > 0);
    // Cada arredondamento tira no máximo meio centavo dos juros exatos.
    const pisoDosJuros = (Math.min(...vivas.map((e) => e.d.jurosMes)) * depois) / 10_000 - vivas.length / 2;
    if (vivas.length && (pisoDosJuros >= orcamento || depois > SALDO_MAXIMO)) break;
  }
  const mesDe = (n: number | null) => (n === null ? null : somarMeses(inicioDoMes(inicio), n));
  const resultado = ordenar(estado.map((e) => ({ d: e.d, saldo: e.d.saldo })), estrategia).map(({ d }) => {
    const e = estado.find((x) => x.d === d)!;
    const acaba = e.meses !== null;
    return { id: d.id, quitadaEm: mesDe(e.meses), meses: e.meses, juros: acaba ? e.juros : null, pago: acaba ? e.pago : null };
  });
  // Ordem de quitação de verdade: quem acaba antes aparece antes.
  resultado.sort((a, b) => (a.meses ?? Infinity) - (b.meses ?? Infinity));
  const todas = resultado.every((r) => r.meses !== null);
  const meses = todas ? Math.max(0, ...resultado.map((r) => r.meses!)) : null;
  return {
    estrategia, dividas: resultado, orcamento, saldos,
    juros: todas ? resultado.reduce((s, r) => s + r.juros!, 0) : null,
    pago: todas ? resultado.reduce((s, r) => s + r.pago!, 0) : null,
    fim: meses === null ? null : mesDe(meses), meses,
  };
}

/**
 * Saldo de um financiamento pelas parcelas que faltam (valor presente, tabela Price).
 * Sem juros, é só a soma das parcelas.
 */
export function saldoPelasParcelas(parcela: number, faltam: number, jurosMes: number): number {
  if (faltam <= 0) return 0;
  if (jurosMes === 0) return parcela * faltam;
  const i = jurosMes / 10_000;
  return Math.round((parcela * (1 - (1 + i) ** -faltam)) / i);
}

/** Dívidas em aberto, com o saldo do cheque especial lido da conta. */
export function dividasDoPlano(visao: Visao, dividas: Divida[]): DividaNoPlano[] {
  return dividas
    .filter((d) => !d.excluido && !d.quitadaEm)
    .map((d) => {
      const conta = d.contaId ? visao.contas.find((c) => c.conta.id === d.contaId) : undefined;
      return {
        id: d.id, nome: d.nome, jurosMes: d.jurosMes, parcelaMinima: d.parcelaMinima,
        saldo: conta ? Math.max(0, -conta.saldo) : d.saldoDevedor,
      };
    });
}

/** "2,99%" a partir de 299. */
export const percentual = (centesimos: number): string =>
  `${(centesimos / 100).toLocaleString('pt-BR', { minimumFractionDigits: centesimos % 100 ? 2 : 0, maximumFractionDigits: 2 })}%`;

/** "2,99" ou "2.99" ou "3" para 299 / 300; null se não der para ler. */
export function lerPercentual(texto: string): number | null {
  const t = texto.replace('%', '').trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** O plano com o que está nos ajustes: estratégia e extra. */
export function planoAtual(visao: Visao, estrategia: Estrategia = visao.config.estrategiaDivida, extra = visao.config.extraDivida): Plano & { saldo: number } {
  const lista = dividasDoPlano(visao, visao.dividas);
  return { ...planejar(lista, extra, estrategia, visao.hoje), saldo: lista.reduce((s, d) => s + d.saldo, 0) };
}

export interface ParcelamentoSugerido {
  serie: Serie;
  /** Parcelas em aberto depois deste mês. */
  faltam: number;
  ultima: Data;
}

/** Parcelamentos com parcelas pela frente que ainda não viraram dívida no plano. Empréstimos primeiro. */
export function parcelamentosSemDivida(visao: Visao): ParcelamentoSugerido[] {
  const ligadas = new Set(visao.dividas.filter((d) => d.serieId).map((d) => d.serieId));
  const mes = inicioDoMes(visao.hoje);
  const porSerie = new Map<string, { serie: Serie; faltam: number; ultima: Data }>();
  for (const v of visao.lancamentos) {
    const s = v.serie;
    if (!s || s.tipo !== 'parcelada' || s.natureza !== 'pagar' || ligadas.has(s.id) || v.l.competencia <= mes || v.restante <= 0) continue;
    const atual = porSerie.get(s.id) ?? { serie: s, faltam: 0, ultima: v.l.competencia };
    atual.faltam++;
    if (v.l.competencia > atual.ultima) atual.ultima = v.l.competencia;
    porSerie.set(s.id, atual);
  }
  const banco = new Set(visao.categorias.filter((c) => c.icone === 'banco').map((c) => c.id));
  return [...porSerie.values()].sort((a, b) =>
    Number(!banco.has(b.serie.categoriaId ?? '')) - Number(!banco.has(a.serie.categoriaId ?? '')) || b.serie.valor * b.faltam - a.serie.valor * a.faltam);
}

export const novaDivida = (hoje: Data): Divida => ({
  id: novoId(), excluido: false, nome: '', tipo: 'emprestimo', saldoDevedor: 0, saldoEm: hoje, jurosMes: 0, parcelaMinima: 0,
  serieId: null, contaId: null, quitadaEm: null,
});

export const NOMES_TIPO: Record<TipoDivida, string> = {
  emprestimo: 'Empréstimo', financiamento: 'Financiamento', cartao: 'Cartão (rotativo ou parcelado)', chequeEspecial: 'Cheque especial', outro: 'Outra',
};
