import { diasEntre, fimDoMes, somarDias } from './datas';
import type { Data, Natureza } from './tipos';

/** Quantos dias depois do período o semáforo ainda observa. */
export const DIAS_DE_OBSERVACAO = 15;

export interface ItemEmAberto {
  natureza: Natureza;
  vencimento: Data;
  /** O que falta pagar ou receber. */
  restante: number;
  confirmado: boolean;
}

export interface EntradaCalculo {
  hoje: Data;
  /** Até quando calcular; o padrão é o fim do mês. */
  ate?: Data;
  saldo: number;
  /** Aporte da reserva ainda não feito neste mês. */
  aporte: number;
  margem: number;
  alertaPorDia: number;
  incluirPrevistas: boolean;
  itens: ItemEmAberto[];
}

export type Semaforo = 'verde' | 'amarelo' | 'vermelho';

export interface Disponivel {
  ate: Data;
  /** A menor sobra do período. Nunca negativo. */
  disponivel: number;
  /** A mesma conta sem cortar no zero: negativo é o quanto falta. */
  sobraMinima: number;
  porDia: number;
  semana: number;
  /** Último dia do trecho mais apertado. */
  diaApertado: Data;
  /** Primeiro dia, depois do aperto, em que entra dinheiro e a sobra aumenta. */
  aliviaEm: Data | null;
  /** Primeiro dia, depois do período, em que a sobra ficaria abaixo de zero. */
  apertoDepois: { data: Data; sobra: number } | null;
  /** Primeiro dia em que o saldo em conta, sozinho, ficaria negativo. */
  negativoEm: { data: Data; saldo: number } | null;
  semaforo: Semaforo;
  /** Parcelas da conta até o fim do período, para explicar o número. */
  aReceber: number;
  aPagar: number;
  sobraFinal: number;
}

/**
 * Quanto dá para gastar sem que nenhum dia do período fique abaixo da margem.
 * É a menor sobra entre hoje e `ate`, e não a sobra do último dia: assim uma receita do dia 28
 * não autoriza um gasto no dia 21 que deixaria a conta negativa no dia 26.
 */
export function calcularDisponivel(e: EntradaCalculo): Disponivel {
  const ate = e.ate ?? fimDoMes(e.hoje);
  const limite = somarDias(ate, DIAS_DE_OBSERVACAO);

  const porData = new Map<Data, number>();
  let aReceber = 0;
  let aPagar = 0;
  for (const item of e.itens) {
    if (item.restante <= 0) continue;
    if (item.natureza === 'receber') {
      // Recebimento atrasado não conta até ganhar nova data; previsto só conta se a pessoa quiser.
      if (item.vencimento < e.hoje || !(item.confirmado || e.incluirPrevistas)) continue;
      if (item.vencimento <= ate) aReceber += item.restante;
      porData.set(item.vencimento, (porData.get(item.vencimento) ?? 0) + item.restante);
    } else {
      // Conta vencida pesa hoje.
      const data = item.vencimento < e.hoje ? e.hoje : item.vencimento;
      if (data <= ate) aPagar += item.restante;
      porData.set(data, (porData.get(data) ?? 0) - item.restante);
    }
  }

  let saldo = e.saldo;
  let minima = Infinity;
  let diaApertado = e.hoje;
  let aliviaEm: Data | null = null;
  let apertoDepois: Disponivel['apertoDepois'] = null;
  let negativoEm: Disponivel['negativoEm'] = null;
  let sobraFinal = 0;

  for (let dia = e.hoje; dia <= limite; dia = somarDias(dia, 1)) {
    saldo += porData.get(dia) ?? 0;
    const sobra = saldo - e.aporte - e.margem;
    if (dia <= ate) {
      sobraFinal = sobra;
      if (sobra <= minima) {
        minima = sobra;
        diaApertado = dia;
        aliviaEm = null;
      } else aliviaEm ??= dia;
    } else {
      if (diaApertado === ate && sobra > minima) aliviaEm ??= dia;
      if (sobra < 0) apertoDepois ??= { data: dia, sobra };
    }
    if (saldo < 0) negativoEm ??= { data: dia, saldo };
  }

  const disponivel = Math.max(0, minima);
  const dias = diasEntre(e.hoje, diaApertado) + 1;
  const porDia = Math.floor(disponivel / dias);
  const semaforo: Semaforo =
    minima <= 0 ? 'vermelho' : porDia < e.alertaPorDia || apertoDepois ? 'amarelo' : 'verde';

  return {
    ate, disponivel, sobraMinima: minima, porDia,
    semana: dias <= 7 ? disponivel : Math.floor((disponivel * 7) / dias),
    diaApertado, aliviaEm, apertoDepois, negativoEm, semaforo, aReceber, aPagar, sobraFinal,
  };
}
