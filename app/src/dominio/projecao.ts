import type { ItemEmAberto } from './calculo';
import type { Visao } from './consultas';
import { diaDoMes, somarDias } from './datas';
import type { Data } from './tipos';

export const PERIODOS = [30, 60, 90] as const;
export type Periodo = (typeof PERIODOS)[number];

export interface EntradaProjecao<T extends ItemEmAberto = ItemEmAberto> {
  hoje: Data;
  dias: number;
  saldo: number;
  /** Aporte da reserva ainda não feito neste mês: sai já de hoje, como no disponível. */
  aporte: number;
  /** Aporte dos meses seguintes, separado no dia 1 de cada um. */
  aporteMensal: number;
  incluirPrevistas: boolean;
  itens: T[];
}

export interface DiaProjetado<T extends ItemEmAberto = ItemEmAberto> {
  data: Data;
  /** Quanto fica em conta no fim do dia, já sem o que vai para a reserva. */
  saldo: number;
  entra: number;
  sai: number;
  /** Separado para a reserva neste dia. */
  reserva: number;
  itens: T[];
}

export interface Projecao<T extends ItemEmAberto = ItemEmAberto> {
  /** De hoje até hoje + `dias`, um por dia. */
  dias: DiaProjetado<T>[];
  /** O ponto mais baixo; se repetir, o último dia dele, como em `diaApertado`. */
  menor: DiaProjetado<T>;
  fim: DiaProjetado<T>;
  /** Recebimentos do período que ficaram de fora: previstos sem confirmação ou atrasados. */
  deFora: number;
}

/**
 * Quanto fica em conta em cada dia, só com o que está lançado, pelas mesmas regras de `calcularDisponivel`:
 * conta vencida pesa hoje; recebimento atrasado não conta; previsto só conta se a pessoa quiser.
 * Até o fim do mês, o ponto mais baixo menos a margem é exatamente a menor sobra do disponível.
 */
export function projetar<T extends ItemEmAberto>(e: EntradaProjecao<T>): Projecao<T> {
  const fim = somarDias(e.hoje, e.dias);
  const porData = new Map<Data, T[]>();
  let deFora = 0;
  for (const item of e.itens) {
    if (item.restante <= 0 || item.vencimento > fim) continue;
    if (item.natureza === 'receber' && (item.vencimento < e.hoje || !(item.confirmado || e.incluirPrevistas))) {
      deFora += item.restante;
      continue;
    }
    const data = item.vencimento < e.hoje ? e.hoje : item.vencimento;
    const lista = porData.get(data);
    if (lista) lista.push(item);
    else porData.set(data, [item]);
  }

  const dias: DiaProjetado<T>[] = [];
  let saldo = e.saldo;
  for (let data = e.hoje; data <= fim; data = somarDias(data, 1)) {
    const itens = porData.get(data) ?? [];
    const soma = (natureza: ItemEmAberto['natureza']) => itens.reduce((s, i) => s + (i.natureza === natureza ? i.restante : 0), 0);
    const [entra, sai] = [soma('receber'), soma('pagar')];
    const reserva = data === e.hoje ? e.aporte : diaDoMes(data) === 1 ? e.aporteMensal : 0;
    saldo += entra - sai - reserva;
    dias.push({ data, saldo, entra, sai, reserva, itens });
  }
  return { dias, menor: dias.reduce((m, d) => (d.saldo <= m.saldo ? d : m)), fim: dias.at(-1)!, deFora };
}

export const projecaoDe = (visao: Visao, dias: number) => projetar({
  hoje: visao.hoje, dias, saldo: visao.saldo, aporte: visao.aporteRestante, aporteMensal: visao.config.aporteMensal,
  incluirPrevistas: visao.config.incluirPrevistas,
  itens: visao.lancamentos.map((v) => ({
    natureza: v.l.natureza, vencimento: v.l.vencimento, restante: v.restante, confirmado: v.l.confirmado, v,
  })),
});
