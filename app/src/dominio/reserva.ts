import type { Visao } from './consultas';
import { inicioDoMes, somarMeses } from './datas';
import type { Data, Movimento } from './tipos';

/*
 * Reserva de emergência: meta = N meses de gastos essenciais (padrão 6).
 * Gasto essencial do mês = contas a pagar de categorias marcadas como essenciais (pelo valor que vale,
 * pago ou não) + gastos do dia a dia nessas categorias + parcelas de compras no cartão nessas categorias,
 * no mês da fatura. Se a própria fatura estiver numa categoria essencial, ela entra inteira, uma vez só.
 * A média usa os 3 últimos meses fechados que
 * têm algum gasto essencial; sem histórico, usa o que está previsto para este mês e os 2 seguintes.
 */

export const MARCOS = [1, 3, 6];

export interface GastoEssencial {
  /** Média mensal, em centavos. */
  media: number;
  meses: { mes: Data; total: number }[];
  /** true quando a média veio do que está previsto, não do que já passou. */
  previsto: boolean;
}

function totalDoMes(visao: Visao, movimentos: Movimento[], mes: Data): number {
  const { essenciais } = visao;
  let total = 0;
  for (const v of visao.lancamentos) {
    if (v.l.natureza !== 'pagar' || v.l.competencia !== mes) continue;
    if (v.l.categoriaId && essenciais.has(v.l.categoriaId)) total += v.valor;
    else if (v.fatura) {
      const parcelas = v.fatura.parcelas.filter((p) => p.compra.categoriaId && essenciais.has(p.compra.categoriaId));
      // O valor informado pelo banco manda: as compras nunca somam mais que a fatura.
      total += Math.min(v.valor, parcelas.reduce((s, p) => s + p.valor, 0));
    }
  }
  for (const m of movimentos)
    if (m.tipo === 'gasto' && !m.excluido && inicioDoMes(m.data) === mes && m.categoriaId && essenciais.has(m.categoriaId)) total -= m.valor;
  return total;
}

export function gastoEssencial(visao: Visao, movimentos: Movimento[]): GastoEssencial {
  const atual = inicioDoMes(visao.hoje);
  const passados = [1, 2, 3].map((n) => somarMeses(atual, -n)).map((mes) => ({ mes, total: totalDoMes(visao, movimentos, mes) })).filter((m) => m.total > 0);
  if (passados.length) return { media: Math.round(passados.reduce((s, m) => s + m.total, 0) / passados.length), meses: passados.reverse(), previsto: false };
  const futuros = [0, 1, 2].map((n) => somarMeses(atual, n)).map((mes) => ({ mes, total: totalDoMes(visao, movimentos, mes) })).filter((m) => m.total > 0);
  if (futuros.length) return { media: Math.round(futuros.reduce((s, m) => s + m.total, 0) / futuros.length), meses: futuros, previsto: true };
  return { media: 0, meses: [], previsto: false };
}

/** Marcos da meta: 1, 3 e 6 meses, e a própria meta se for outra. */
export const marcosDa = (metaMeses: number): number[] => [...new Set([...MARCOS.filter((m) => m <= metaMeses), metaMeses])].sort((a, b) => a - b);

/** Quantos meses de gastos essenciais a reserva cobre (uma casa decimal, para baixo). */
export const mesesCobertos = (saldo: number, media: number): number => (media > 0 ? Math.floor((Math.max(0, saldo) / media) * 10) / 10 : 0);

/** O maior marco já alcançado que ainda não foi comemorado. */
export function marcoParaComemorar(saldo: number, media: number, metaMeses: number, jaComemorado: number): number | null {
  if (media <= 0) return null;
  const alcancados = marcosDa(metaMeses).filter((m) => saldo >= m * media && m > jaComemorado);
  return alcancados.at(-1) ?? null;
}

/**
 * Em que mês cada valor-alvo é alcançado guardando `aporte` todo mês (o primeiro aporte é neste mês),
 * com rendimento opcional ao mês em centésimos de ponto percentual. null = não chega em 50 anos.
 */
export function quandoChega(saldo: number, aporte: number, rendimentoMes: number, alvos: number[], hoje: Data): (Data | null)[] {
  const saida: (Data | null)[] = alvos.map(() => null);
  let s = saldo;
  const mes = inicioDoMes(hoje);
  alvos.forEach((a, i) => { if (s >= a) saida[i] = mes; });
  for (let n = 0; n < 600 && saida.some((x) => x === null); n++) {
    if (n > 0) s += Math.round((s * rendimentoMes) / 10_000);
    s += aporte;
    alvos.forEach((a, i) => { if (saida[i] === null && s >= a) saida[i] = somarMeses(mes, n); });
    if (aporte <= 0 && rendimentoMes <= 0) break;
  }
  return saida;
}

/** Aporte para completar `falta` em `meses` meses, arredondado para cima em R$ 10. */
export const aporteParaChegar = (falta: number, meses: number): number => (falta <= 0 ? 0 : Math.ceil(falta / meses / 1000) * 1000);
