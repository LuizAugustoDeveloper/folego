import type { LancamentoVisto, Visao } from './consultas';
import { diasEntre, fimDoMes, somarDias } from './datas';

/** O que pede uma ação hoje, em ordem de urgência. */
export interface ParaHoje {
  /** Contas que venceram e seguem em aberto. */
  atrasadas: LancamentoVisto[];
  vencemHoje: LancamentoVisto[];
  /** Era para ter entrado até hoje: a pessoa confirma se entrou. */
  recebimentos: LancamentoVisto[];
  /** Vencem nos próximos 3 dias e ainda têm valor estimado. */
  semValorCerto: LancamentoVisto[];
  /** Nos últimos 5 dias do mês, o que falta guardar, se couber sem apertar; senão 0. */
  guardar: number;
  /** Quanto pagar hoje, somando o que ficou para trás. */
  aPagar: number;
  quantidade: number;
  /** A próxima conta ou recebimento, para quando não há nada hoje. */
  proximo: LancamentoVisto | undefined;
}

export function paraHoje(visao: Visao): ParaHoje {
  const { hoje, disponivel, aporteRestante } = visao;
  const abertos = visao.lancamentos.filter((v) => v.restante > 0);
  const pagar = abertos.filter((v) => v.l.natureza === 'pagar');
  const atrasadas = pagar.filter((v) => v.l.vencimento < hoje);
  const vencemHoje = pagar.filter((v) => v.l.vencimento === hoje);
  const recebimentos = abertos.filter((v) => v.l.natureza === 'receber' && v.l.vencimento <= hoje);
  const semValorCerto = pagar.filter((v) => v.situacao === 'previsto' && v.l.vencimento > hoje && v.l.vencimento <= somarDias(hoje, 3));
  // O disponível já desconta o que falta guardar: se não está no vermelho, dá para separar.
  const cabe = diasEntre(hoje, fimDoMes(hoje)) < 5 && disponivel.sobraMinima >= 0 && visao.contas.some((c) => c.conta.tipo === 'reserva');
  const guardar = cabe ? aporteRestante : 0;
  return {
    atrasadas, vencemHoje, recebimentos, semValorCerto, guardar,
    aPagar: [...atrasadas, ...vencemHoje].reduce((s, v) => s + v.restante, 0),
    quantidade: atrasadas.length + vencemHoje.length + recebimentos.length + semValorCerto.length + (guardar > 0 ? 1 : 0),
    proximo: abertos.find((v) => v.l.vencimento > hoje),
  };
}
