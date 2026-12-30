import { dataNoMes, inicioDoMes, somarMeses } from './datas';
import { idDerivado, novoId } from './ids';
import { criar, gravar, type Alteracao, type Cartao, type Categoria, type Compra, type Dados, type Data, type Lancamento } from './tipos';

/*
 * Fatura do mês M = a que vence em M. Ela fecha no mesmo mês quando o fechamento vem antes do
 * vencimento (fecha 3, vence 10) e no mês anterior quando vem depois (fecha 28, vence 5).
 * Compra feita no dia do fechamento já cai na fatura seguinte, como fazem os bancos.
 */

export const venceEm = (c: Pick<Cartao, 'diaVencimento'>, mes: Data): Data => dataNoMes(mes, c.diaVencimento);

export const fechaEm = (c: Pick<Cartao, 'diaFechamento' | 'diaVencimento'>, mes: Data): Data =>
  dataNoMes(c.diaFechamento < c.diaVencimento ? mes : somarMeses(mes, -1), c.diaFechamento);

/** Mês (dia 1) da fatura em que cai uma compra feita em `data`. */
export function faturaDaCompra(c: Pick<Cartao, 'diaFechamento' | 'diaVencimento'>, data: Data): Data {
  let mes = inicioDoMes(data);
  while (fechaEm(c, mes) <= data) mes = somarMeses(mes, 1);
  return mes;
}

/** A fatura aberta hoje: a primeira que ainda não fechou. */
export const faturaAtual = faturaDaCompra;

export const idFatura = (cartaoId: string, mes: Data): string => idDerivado(cartaoId, `fatura/${mes.slice(0, 7)}`);

export interface Parcela {
  compra: Compra;
  numero: number;
  valor: number;
  fatura: Data;
}

/**
 * Parcelas iguais; os centavos que sobram vão para a primeira, como os bancos costumam fazer.
 * Assim a soma das parcelas é sempre o valor da compra.
 */
export function parcelasDe(c: Compra): Parcela[] {
  const base = Math.floor(c.valorTotal / c.parcelas);
  const sobra = c.valorTotal - base * c.parcelas;
  const saida: Parcela[] = [];
  for (let n = c.parcelaInicial; n <= c.parcelas; n++)
    saida.push({ compra: c, numero: n, valor: base + (n === 1 ? sobra : 0), fatura: somarMeses(c.primeiraFatura, n - c.parcelaInicial) });
  return saida;
}

/** Categoria das faturas: a de ícone de cartão, ou a chamada "Cartões". */
export const categoriaCartoes = (categorias: Iterable<Categoria>): Categoria | undefined => {
  const lista = [...categorias].filter((c) => !c.excluido);
  return lista.find((c) => c.icone === 'cartao') ?? lista.find((c) => c.nome.toLowerCase().startsWith('cart'));
};

export function novaFatura(cartao: Cartao, mes: Data, categoriaId: string | null, valorInformado = 0): Lancamento {
  return {
    id: idFatura(cartao.id, mes), excluido: false, natureza: 'pagar', descricao: `Fatura ${cartao.nome}`,
    valorPrevisto: valorInformado, vencimento: venceEm(cartao, mes), competencia: mes, confirmado: valorInformado > 0,
    quitado: false, serieId: null, parcelaNumero: null, categoriaId, fonteId: null, cartaoId: cartao.id, importacaoId: null,
  };
}

/**
 * Toda parcela precisa de uma fatura onde morar. Cria as que faltam (com id calculado, então dois
 * aparelhos chegam à mesma) e traz de volta uma que tenha sido excluída quando chega compra nova nela.
 */
export function completarFaturas(dados: Dados, extras: Compra[] = []): Alteracao[] {
  const categoria = categoriaCartoes(dados.categorias.values())?.id ?? null;
  const compras = new Map([...dados.compras].filter(([, c]) => !c.excluido));
  for (const c of extras) {
    if (c.excluido) compras.delete(c.id);
    else compras.set(c.id, c);
  }
  const feitas = new Set<string>();
  const saida: Alteracao[] = [];
  for (const compra of compras.values()) {
    const cartao = dados.cartoes.get(compra.cartaoId);
    if (!cartao || cartao.excluido) continue;
    for (const p of parcelasDe(compra)) {
      const id = idFatura(cartao.id, p.fatura);
      if (feitas.has(id)) continue;
      feitas.add(id);
      const existe = dados.lancamentos.get(id);
      if (!existe) saida.push(criar('lancamentos', novaFatura(cartao, p.fatura, categoria)));
      else if (existe.excluido) saida.push(gravar('lancamentos', { ...novaFatura(cartao, p.fatura, categoria), descricao: existe.descricao }));
    }
  }
  return saida;
}

export interface NovaCompra {
  cartao: Cartao;
  descricao: string;
  data: Data;
  /** Valor total da compra (com `parcelaInicial` > 1, o total original, não o que falta). */
  valorTotal: number;
  parcelas: number;
  parcelaInicial: number;
  categoriaId: string | null;
  comprovanteId?: string | null;
}

export function comprar(dados: Dados, n: NovaCompra): Alteracao[] {
  const compra: Compra = {
    id: novoId(), excluido: false, cartaoId: n.cartao.id, descricao: n.descricao.trim(), data: n.data,
    valorTotal: n.valorTotal, parcelas: n.parcelas, parcelaInicial: n.parcelaInicial,
    primeiraFatura: faturaDaCompra(n.cartao, n.data), categoriaId: n.categoriaId, comprovanteId: n.comprovanteId ?? null,
  };
  // A fatura vem antes da compra: o servidor confere que o que é apontado já existe.
  return [...completarFaturas(dados, [compra]), gravar('compras', compra)];
}

export function editarCompra(dados: Dados, compra: Compra): Alteracao[] {
  return [...completarFaturas(dados, [compra]), gravar('compras', compra)];
}

export const excluirCompra = (compra: Compra): Alteracao[] => [gravar('compras', { ...compra, excluido: true })];

export function salvarCartao(dados: Dados, cartao: Cartao, faturasEmAberto: Lancamento[]): Alteracao[] {
  const antes = dados.cartoes.get(cartao.id);
  const saida: Alteracao[] = [gravar('cartoes', cartao)];
  if (!antes) return saida;
  // Mudou o vencimento ou o nome: as faturas ainda não pagas acompanham. Compras não mudam de fatura.
  for (const f of faturasEmAberto) {
    const vencimento = venceEm(cartao, f.competencia);
    const descricao = f.descricao === `Fatura ${antes.nome}` ? `Fatura ${cartao.nome}` : f.descricao;
    if (vencimento !== f.vencimento || descricao !== f.descricao) saida.push(gravar('lancamentos', { ...f, vencimento, descricao }));
  }
  return saida;
}

export const novoCartao = (): Cartao => ({
  id: novoId(), excluido: false, nome: '', cor: 'indigo', diaFechamento: 3, diaVencimento: 10, limite: 0, contaId: null,
  arquivado: false, importacaoId: null,
});
