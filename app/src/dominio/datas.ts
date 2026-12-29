import type { Data } from './tipos';

// Todas as contas são feitas em UTC sobre 'AAAA-MM-DD', para fuso e horário de verão não mudarem o dia.
const DIA_MS = 86_400_000;
const p2 = (n: number) => String(n).padStart(2, '0');
const ms = (d: Data) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const deMs = (n: number): Data => new Date(n).toISOString().slice(0, 10);

/** O dia de hoje no fuso do aparelho. */
export const hojeLocal = (agora = new Date()): Data =>
  `${agora.getFullYear()}-${p2(agora.getMonth() + 1)}-${p2(agora.getDate())}`;

export const somarDias = (d: Data, n: number): Data => deMs(ms(d) + n * DIA_MS);
export const diasEntre = (de: Data, ate: Data): number => Math.round((ms(ate) - ms(de)) / DIA_MS);
export const inicioDoMes = (d: Data): Data => `${d.slice(0, 7)}-01`;
export const diaDoMes = (d: Data): number => +d.slice(8, 10);
export const diaDaSemana = (d: Data): number => new Date(ms(d)).getUTCDay();

export const somarMeses = (mes: Data, n: number): Data => {
  const total = +mes.slice(0, 4) * 12 + (+mes.slice(5, 7) - 1) + n;
  return `${Math.floor(total / 12)}-${p2((total % 12) + 1)}-01`;
};

export const fimDoMes = (d: Data): Data => somarDias(somarMeses(d, 1), -1);

/** Dia 31 em mês curto cai no último dia do mês. */
export const dataNoMes = (mes: Data, dia: number): Data =>
  `${mes.slice(0, 7)}-${p2(Math.min(dia, diaDoMes(fimDoMes(mes))))}`;

export const dataValida = (d: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(ms(d)) && deMs(ms(d)) === d;

export const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];

export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Hoje", "Amanhã", "Quarta, 23" ou "Sábado, 9 de janeiro" (quando muda o mês). */
export function dataFalada(d: Data, hoje: Data): string {
  const dias = diasEntre(hoje, d);
  if (dias === 0) return 'Hoje';
  if (dias === 1) return 'Amanhã';
  if (dias === -1) return 'Ontem';
  const mesmoMes = d.slice(0, 7) === hoje.slice(0, 7);
  const ano = d.slice(0, 4) === hoje.slice(0, 4) ? '' : ` de ${d.slice(0, 4)}`;
  return `${maiuscula(DIAS[diaDaSemana(d)]!)}, ${diaDoMes(d)}${mesmoMes ? '' : ` de ${MESES[+d.slice(5, 7) - 1]}${ano}`}`;
}

export const dataCurta = (d: Data): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export const mesFalado = (mes: Data, hoje: Data): string =>
  maiuscula(MESES[+mes.slice(5, 7) - 1]!) + (mes.slice(0, 4) === hoje.slice(0, 4) ? '' : ` de ${mes.slice(0, 4)}`);
