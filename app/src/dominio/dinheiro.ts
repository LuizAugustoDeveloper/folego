const milhar = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** "R$ 1.234,56". Feito à mão porque o Intl do Hermes varia entre aparelhos. */
export function reais(centavos: number, opcoes: { sinal?: boolean; semCentavos?: boolean } = {}): string {
  const abs = Math.abs(centavos);
  const inteiro = Math.floor(abs / 100);
  const sinal = centavos < 0 ? '−' : opcoes.sinal && centavos > 0 ? '+' : '';
  const espaco = sinal === '' ? '' : ' ';
  const resto = opcoes.semCentavos ? '' : `,${String(abs % 100).padStart(2, '0')}`;
  return `${sinal}${espaco}R$ ${milhar(inteiro)}${resto}`;
}

/** Para números de destaque: some com os centavos, sempre arredondando para baixo. */
export const reaisInteiros = (centavos: number): string =>
  reais(Math.floor(centavos / 100) * 100, { semCentavos: true });

/** O que foi digitado vira centavos, como em maquininha: "1", "12", "1234" → 0,01 / 0,12 / 12,34. */
export const digitosParaCentavos = (texto: string): number =>
  Number(texto.replace(/\D/g, '').slice(0, 12) || '0');
