import type { Disponivel, Semaforo } from './calculo';
import { DIAS, MESES, diaDaSemana, diaDoMes, diasEntre } from './datas';
import type { Data } from './tipos';

export const SELO: Record<Semaforo, string> = {
  verde: 'Tudo tranquilo',
  amarelo: 'Vá com calma',
  vermelho: 'Hora de segurar',
};

const noMes = (d: Data, hoje: Data) => (d.slice(0, 7) === hoje.slice(0, 7) ? '' : ` de ${MESES[+d.slice(5, 7) - 1]}`);

/** "hoje", "domingo, 27" (nesta semana) ou "o dia 31". */
const ate = (d: Data, hoje: Data) =>
  d === hoje ? 'hoje' : diasEntre(hoje, d) < 7 ? `${DIAS[diaDaSemana(d)]}, ${diaDoMes(d)}${noMes(d, hoje)}` : `o dia ${diaDoMes(d)}${noMes(d, hoje)}`;

const em = (d: Data, hoje: Data) => {
  const n = diasEntre(hoje, d);
  if (n === 1) return 'Amanhã';
  const semana = diaDaSemana(d);
  return n < 8 ? `${semana === 0 || semana === 6 ? 'No' : 'Na'} ${DIAS[semana]}` : `Dia ${diaDoMes(d)}${noMes(d, hoje)}`;
};

export interface Frase {
  texto: string;
  /** Quando existe, a tela oferece olhar as contas que dá para adiar. */
  sugereAdiar: boolean;
}

/** `valor` formata o dinheiro; quem chama decide se mostra ou esconde. */
export function fraseDoDia(d: Disponivel, hoje: Data, valor: (centavos: number) => string): Frase {
  if (d.semaforo === 'vermelho') {
    const falta = -d.sobraMinima;
    return {
      texto: falta > 0
        ? `Mês apertado à vista: faltam ${valor(falta)} até ${ate(d.diaApertado, hoje)}. Quer ver o que dá para adiar?`
        : 'Está tudo certinho, mas sem folga. Quer ver o que dá para adiar?',
      sugereAdiar: true,
    };
  }
  const inicio = d.diaApertado === hoje
    ? `Hoje você pode gastar até ${valor(d.porDia)}.`
    : `Você pode gastar até ${valor(d.porDia)}/dia até ${ate(d.diaApertado, hoje)}.`;
  return { texto: d.aliviaEm ? `${inicio} ${em(d.aliviaEm, hoje)} alivia.` : inicio, sugereAdiar: false };
}

/** Aviso sobre o que vem logo depois do período. */
export function fraseDoAperto(d: Disponivel, hoje: Data, valor: (centavos: number) => string): string | null {
  if (d.semaforo === 'vermelho' || !d.apertoDepois) return null;
  const dia = `Dia ${diaDoMes(d.apertoDepois.data)}${noMes(d.apertoDepois.data, hoje)}`;
  return `${dia} pede atenção: vão faltar ${valor(-d.apertoDepois.sobra)}. Vale guardar um pouco do que sobra agora.`;
}

export const saudacao = (hora: number): string => (hora < 5 ? 'Boa noite' : hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');
