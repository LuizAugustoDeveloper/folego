/** Espelha as entidades do backend. Valores em centavos inteiros; datas em 'AAAA-MM-DD'. */
export type Data = string;
export type Natureza = 'pagar' | 'receber';
export type TipoConta = 'corrente' | 'carteira' | 'reserva';
export type TipoSerie = 'recorrente' | 'parcelada';
export type TipoMovimento = 'pagamento' | 'recebimento' | 'gasto' | 'ajuste' | 'transferencia';
export type TipoDivida = 'emprestimo' | 'financiamento' | 'cartao' | 'chequeEspecial' | 'outro';
export type Estrategia = 'avalanche' | 'bolaDeNeve';

export interface Registro {
  id: string;
  excluido: boolean;
}

export interface Configuracao extends Registro {
  margemSeguranca: number;
  incluirPrevistas: boolean;
  aporteMensal: number;
  alertaPorDia: number;
  primeirosPassosFeitos: boolean;
  /** Meta da reserva, em meses de gastos essenciais. */
  reservaMeses: number;
  /** Maior marco da reserva (em meses) já comemorado, para não comemorar duas vezes. */
  reservaMarco: number;
  estrategiaDivida: Estrategia;
  /** Quanto, além das parcelas mínimas, vai para as dívidas todo mês. */
  extraDivida: number;
}

export interface Conta extends Registro {
  nome: string;
  tipo: TipoConta;
  saldoInicial: number;
  saldoInicialEm: Data;
  limiteChequeEspecial: number;
}

export interface Categoria extends Registro {
  nome: string;
  icone: string;
  cor: string;
  essencial: boolean;
  ordem: number;
  arquivada: boolean;
}

export interface Fonte extends Registro {
  nome: string;
  principal: boolean;
  observacao: string | null;
}

export interface Serie extends Registro {
  natureza: Natureza;
  tipo: TipoSerie;
  descricao: string;
  categoriaId: string | null;
  fonteId: string | null;
  valor: number;
  confirmado: boolean;
  diaVencimento: number;
  primeiraData: Data;
  parcelaInicial: number;
  totalParcelas: number | null;
  encerradaEm: Data | null;
  importacaoId: string | null;
}

export interface Lancamento extends Registro {
  natureza: Natureza;
  descricao: string;
  valorPrevisto: number;
  vencimento: Data;
  competencia: Data;
  confirmado: boolean;
  quitado: boolean;
  serieId: string | null;
  parcelaNumero: number | null;
  categoriaId: string | null;
  fonteId: string | null;
  /**
   * Preenchido quando o lançamento é a fatura de um cartão. Aí `valorPrevisto` é o valor informado
   * (o do app do banco) e pode ser zero: nesse caso vale a soma das parcelas das compras.
   */
  cartaoId: string | null;
  importacaoId: string | null;
}

export interface Cartao extends Registro {
  nome: string;
  cor: string;
  diaFechamento: number;
  diaVencimento: number;
  /** Zero quando a pessoa não quis informar. */
  limite: number;
  /** De onde a fatura costuma ser paga. */
  contaId: string | null;
  arquivado: boolean;
  importacaoId: string | null;
}

/** Compra no cartão. Não mexe no saldo: quem mexe é o pagamento da fatura. As parcelas são calculadas. */
export interface Compra extends Registro {
  cartaoId: string;
  descricao: string;
  data: Data;
  valorTotal: number;
  parcelas: number;
  /** Para compra que já vinha sendo paga: a parcela que cai em `primeiraFatura`. */
  parcelaInicial: number;
  /** Mês (dia 1) da fatura em que cai a `parcelaInicial`. Guardado para não mudar se o fechamento mudar. */
  primeiraFatura: Data;
  categoriaId: string | null;
  /** Foto do comprovante. A imagem fica fora da sincronização (ver `Loja.foto`). */
  comprovanteId?: string | null;
}

/** Uma dívida para o plano de quitação. As parcelas em si continuam sendo contas a pagar. */
export interface Divida extends Registro {
  nome: string;
  tipo: TipoDivida;
  /** Quanto falta, depois do pagamento deste mês. */
  saldoDevedor: number;
  saldoEm: Data;
  /** Juros ao mês em centésimos de ponto percentual: 2,99% = 299. */
  jurosMes: number;
  parcelaMinima: number;
  /** A série das parcelas, quando a dívida já está nas contas a pagar. */
  serieId: string | null;
  /** Cheque especial: o saldo devedor segue o saldo negativo desta conta. */
  contaId: string | null;
  quitadaEm: Data | null;
}

export interface Importacao extends Registro {
  arquivoNome: string;
  arquivoHash: string;
  importadaEm: Data;
  itens: number;
}

export interface Movimento extends Registro {
  contaId: string;
  lancamentoId: string | null;
  tipo: TipoMovimento;
  /** Entrada positiva, saída negativa. */
  valor: number;
  data: Data;
  descricao: string | null;
  categoriaId: string | null;
  transferenciaId: string | null;
}

export interface Tabelas {
  configuracoes: Configuracao;
  contas: Conta;
  categorias: Categoria;
  fontes: Fonte;
  series: Serie;
  lancamentos: Lancamento;
  movimentos: Movimento;
  importacoes: Importacao;
  cartoes: Cartao;
  compras: Compra;
  dividas: Divida;
}

export type NomeTabela = keyof Tabelas;
/** Em ordem de dependência: quem é referenciado vem antes (o servidor confere as referências na ordem). */
export const NOMES_TABELAS: NomeTabela[] = [
  'configuracoes', 'contas', 'categorias', 'fontes', 'importacoes', 'cartoes', 'series', 'lancamentos', 'compras', 'movimentos', 'dividas',
];

/** Inclui os excluídos: eles impedem que uma ocorrência apagada seja gerada de novo. */
export type Dados = { [T in NomeTabela]: ReadonlyMap<string, Tabelas[T]> };

export const dadosVazios = (): Dados => ({
  configuracoes: new Map(), contas: new Map(), categorias: new Map(), fontes: new Map(),
  series: new Map(), lancamentos: new Map(), movimentos: new Map(), importacoes: new Map(), cartoes: new Map(), compras: new Map(), dividas: new Map(),
});

/** Uma alteração a gravar no aparelho e enviar ao servidor. */
export type Alteracao = {
  [T in NomeTabela]: { tabela: T; op: 'gravar' | 'criar'; dados: Tabelas[T] };
}[NomeTabela];

export const gravar = <T extends NomeTabela>(tabela: T, dados: Tabelas[T]): Alteracao =>
  ({ tabela, op: 'gravar', dados }) as Alteracao;
export const criar = <T extends NomeTabela>(tabela: T, dados: Tabelas[T]): Alteracao =>
  ({ tabela, op: 'criar', dados }) as Alteracao;
