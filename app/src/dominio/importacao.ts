import { ocorrencias } from './acoes';
import { categoriaCartoes, fechaEm, idFatura, novaFatura, parcelasDe } from './cartoes';
import { semAcento, vivos } from './consultas';
import { dataNoMes, inicioDoMes, somarDias, somarMeses } from './datas';
import { novoId } from './ids';
import { criar, gravar, type Alteracao, type Cartao, type Categoria, type Compra, type Dados, type Data, type Lancamento, type Natureza, type Serie } from './tipos';
import type { Aba, Celula } from './xlsx';

/*
 * Planilha esperada: uma aba por mês; A = descrição, B = valor, C = dia de vencimento, D = pago (SIM/NÃO, opcional).
 * Nada é gravado sem revisão: aqui só se lê, agrupa e sugere. "CARRO 19/60" em várias abas vira
 * uma série parcelada só; o que aparece em mais de um mês vira conta de todo mês.
 *
 * Planilha feita à mão erra o número da parcela ("12/60" em maio e em junho) e às vezes esquece
 * o número ("CARRO" em janeiro, "CARRO 9/60" em fevereiro). Por isso o parcelamento é agrupado
 * pela descrição e pelo total, mês a mês, e a numeração vale a da aba mais recente.
 */

export const DIA_PADRAO = 10;

export interface LinhaPlanilha {
  aba: number;
  /** Número da linha no Excel (começa em 1). */
  linha: number;
  descricao: string;
  /** Descrição sem o "19/60". */
  base: string;
  valor: number;
  dia: number | null;
  /** null = em branco na planilha. */
  pago: boolean | null;
  parcela: { n: number; m: number } | null;
  /** Compras da fatura, quando a aba detalha o cartão num bloco ao lado ("CARTÃO X | VALOR"). */
  detalhe: LinhaDetalhe[] | null;
}

export interface LinhaDetalhe {
  linha: number;
  descricao: string;
  base: string;
  valor: number;
  parcela: { n: number; m: number } | null;
}

/** Bloco ao lado das contas que lista as compras de um cartão: título na linha de cima, "VALOR" ao lado. */
export interface BlocoCartao {
  titulo: string;
  /** Coluna (0 = A) dos valores. */
  coluna: number;
  linhas: LinhaDetalhe[];
}

export type MotivoIgnorada = 'total' | 'resumo' | 'sem-valor';

export interface AbaLida {
  indice: number;
  nome: string;
  /** Mês (dia 1) que a aba representa, ou null quando o nome não diz. */
  mes: Data | null;
  usar: boolean;
  linhas: LinhaPlanilha[];
  /** Soma das linhas lidas. */
  soma: number;
  /** O valor da linha TOTAL da própria aba, quando existe. */
  totalDaAba: number | null;
  ignoradas: { linha: number; descricao: string; motivo: MotivoIgnorada }[];
}

// ---------- leitura das células ----------

export function lerValor(c: Celula): number | null {
  if (typeof c === 'number') return Number.isFinite(c) && c !== 0 ? Math.round(Math.abs(c) * 100) : null;
  if (typeof c !== 'string') return null;
  let t = c.replace(/r\$|\s|\u00a0/gi, '').replace(/^\((.*)\)$/, '$1').replace(/^-/, '');
  if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) && n !== 0 ? Math.round(n * 100) : null;
}

/** Serial de data do Excel (dias desde 30/12/1899) para o dia do mês. */
const diaDoSerial = (n: number): number => new Date(Math.round((n - 25569) * 86_400_000)).getUTCDate();

export function lerDia(c: Celula): number | null {
  if (typeof c === 'number') {
    if (c >= 1 && c <= 31) return Math.floor(c);
    if (c > 31 && c < 2_958_466) return diaDoSerial(c);
    return null;
  }
  if (typeof c !== 'string') return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(c.trim());
  if (iso) return Number(iso[3]);
  const n = /\d{1,2}/.exec(c);
  return n && Number(n[0]) >= 1 && Number(n[0]) <= 31 ? Number(n[0]) : null;
}

/**
 * SIM → true; NÃO → false; em branco → null (a gravação decide pelo mês). Qualquer outro texto também
 * é null: muita planilha usa a coluna D para o resumo do mês ("TOTAL MÊS", "SALDO").
 */
export function lerPago(c: Celula): boolean | null {
  if (typeof c === 'boolean') return c;
  if (typeof c !== 'string' || !c.trim()) return null;
  const t = semAcento(c).replace(/[.!]/g, '').trim();
  if (/^(sim|s|pago|paga|pg|ok|x|quitado|quitada|yes|y)$/.test(t)) return true;
  if (/^(nao|n|no|pendente|aberto|em aberto|a pagar|falta|falta pagar)$/.test(t)) return false;
  return null;
}

/** Em branco num mês que já passou conta como feito; no mês atual ou adiante, em aberto. */
export const foiPago = (l: { pago: boolean | null; mes: Data }, hoje: Data): boolean => l.pago ?? l.mes < inicioDoMes(hoje);

/** "CARRO 19/60", "Carro (19/60)", "TV 3 de 10", "Sofá parcela 2/12". */
export function lerParcela(descricao: string): { base: string; parcela: { n: number; m: number } | null } {
  const m = /(^|[^\d/])(\d{1,3})\s*(?:\/|\s+de\s+)\s*(\d{1,3})(?![\d/])/i.exec(descricao);
  if (m) {
    const n = Number(m[2]);
    const total = Number(m[3]);
    if (n >= 1 && total >= 2 && n <= total && total <= 600) {
      const base = (descricao.slice(0, m.index + m[1]!.length) + descricao.slice(m.index + m[0].length))
        .replace(/\b(parcelas?|parc\.?|prest(a[cç][aã]o)?\.?)(?=\s|$|\W)/gi, '')
        .replace(/[()[\]]/g, ' ')
        .replace(/\s*[-–:]\s*$/, '').replace(/^\s*[-–:]\s*/, '')
        .replace(/\s+/g, ' ').trim();
      if (base) return { base, parcela: { n, m: total } };
    }
  }
  return { base: descricao.replace(/\s+/g, ' ').trim(), parcela: null };
}

const SIGLAS = new Set(['ipva', 'iptu', 'cnh', 'das', 'inss', 'fgts', 'mei', 'ir', 'irpf', 'tv', 'pix', 'dpvat', 'cpfl', 'sus', 'cpf', 'cnpj', 'c6', 'bv', 'bb', 'xp']);
const MIUDAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'no', 'na', 'com', 'p/']);

/** Planilha costuma vir em CAIXA ALTA; no app fica "Plano de Saúde". Texto já misto não muda. */
export function bonito(s: string): string {
  if (s !== s.toUpperCase() || !/[A-ZÀ-Ý]/.test(s)) return s;
  return s.toLowerCase().split(' ').map((p, i) => {
    if (SIGLAS.has(semAcento(p))) return p.toUpperCase();
    if (i > 0 && MIUDAS.has(p)) return p;
    return p.charAt(0).toUpperCase() + p.slice(1);
  }).join(' ');
}

// ---------- mês de cada aba ----------

const MESES_LONGOS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = MESES_LONGOS.map((m) => m.slice(0, 3));

export function mesDoNome(nome: string): { mes: number; ano: number | null } | null {
  const t = semAcento(nome);
  const ano4 = /(?:^|\D)(20\d{2})(?!\d)/.exec(t);
  let ano = ano4 ? Number(ano4[1]) : null;
  const palavra = new RegExp(`(?:^|[^a-z])(${[...MESES_LONGOS, ...MESES_CURTOS].join('|')})(?![a-z])`).exec(t);
  if (palavra) {
    const mes = MESES_CURTOS.indexOf(palavra[1]!.slice(0, 3)) + 1;
    if (ano === null) {
      const ano2 = /^[^\d]*(\d{2})(?!\d)/.exec(t.slice(palavra.index + palavra[0].length));
      if (ano2) ano = 2000 + Number(ano2[1]);
    }
    return { mes, ano };
  }
  const mesAno = /(?:^|\D)(\d{1,2})\s*[/\-._]\s*(20\d{2}|\d{2})(?!\d)/.exec(t);
  if (mesAno && Number(mesAno[1]) >= 1 && Number(mesAno[1]) <= 12)
    return { mes: Number(mesAno[1]), ano: mesAno[2]!.length === 4 ? Number(mesAno[2]) : 2000 + Number(mesAno[2]) };
  const anoMes = /(20\d{2})\s*[/\-._]\s*(\d{1,2})(?!\d)/.exec(t);
  if (anoMes && Number(anoMes[2]) >= 1 && Number(anoMes[2]) <= 12) return { mes: Number(anoMes[2]), ano: Number(anoMes[1]) };
  const so = /^\s*(\d{1,2})\s*$/.exec(t);
  if (so && Number(so[1]) >= 1 && Number(so[1]) <= 12) return { mes: Number(so[1]), ano };
  return null;
}

const indiceMes = (mes: Data) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1;
const deIndice = (i: number): Data => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`;

/**
 * Abas sem ano seguem a ordem do arquivo (dezembro → janeiro vira o ano). Sem nenhum ano escrito,
 * escolhe o ano que deixa a última aba mais perto do mês de hoje.
 */
export function datarAbas(nomes: string[], hoje: Data): (Data | null)[] {
  const lidos = nomes.map(mesDoNome);
  const comAno = lidos.findIndex((l) => l?.ano != null);
  const sequencia = (anoInicial: number, inicio: number): (number | null)[] => {
    const saida: (number | null)[] = new Array(lidos.length).fill(null);
    let ano = anoInicial;
    let anterior: number | null = null;
    for (let i = inicio; i < lidos.length; i++) {
      const l = lidos[i];
      if (!l) continue;
      if (l.ano != null) ano = l.ano;
      else if (anterior !== null && l.mes < anterior) ano++;
      anterior = l.mes;
      saida[i] = ano * 12 + l.mes - 1;
    }
    // Para trás, a partir de `inicio`.
    ano = anoInicial;
    anterior = lidos[inicio]?.mes ?? null;
    for (let i = inicio - 1; i >= 0; i--) {
      const l = lidos[i];
      if (!l) continue;
      if (l.ano != null) ano = l.ano;
      else if (anterior !== null && l.mes > anterior) ano--;
      anterior = l.mes;
      saida[i] = ano * 12 + l.mes - 1;
    }
    return saida;
  };
  if (comAno >= 0) return sequencia(lidos[comAno]!.ano!, comAno).map((i) => (i === null ? null : deIndice(i)));

  const primeiro = lidos.findIndex(Boolean);
  if (primeiro < 0) return lidos.map(() => null);
  const alvo = indiceMes(inicioDoMes(hoje));
  let melhor: (number | null)[] = [];
  let distancia = Infinity;
  for (const desvio of [0, -1, -2, 1]) {
    const s = sequencia(Number(hoje.slice(0, 4)) + desvio, primeiro);
    const ultimo = s.filter((x): x is number => x !== null).reduce((a, b) => Math.max(a, b), -Infinity);
    const d = Math.abs(ultimo - alvo);
    if (d < distancia) { distancia = d; melhor = s; }
  }
  return melhor.map((i) => (i === null ? null : deIndice(i)));
}

// ---------- leitura das abas ----------

/** "K31" ou "$N$3": a coluna (0 = A) da célula citada; null para qualquer outra fórmula. */
export function colunaCitada(formula: string): number | null {
  const m = /^\$?([A-Z]{1,3})\$?\d+$/i.exec(formula.trim());
  if (!m) return null;
  return [...m[1]!.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

const texto = (c: Celula | undefined): string => (typeof c === 'string' ? c.replace(/\s+/g, ' ').trim() : '');

export function lerBlocos(aba: Aba): BlocoCartao[] {
  const blocos: BlocoCartao[] = [];
  aba.linhas.forEach((cel, i) => {
    for (let c = 4; c + 1 < cel.length; c++) {
      const titulo = texto(cel[c]);
      if (!titulo || !/cart(ao|oes)|fatura/.test(semAcento(titulo)) || !/^valor/.test(semAcento(texto(cel[c + 1])))) continue;
      const linhas: LinhaDetalhe[] = [];
      for (let r = i + 1; r < aba.linhas.length; r++) {
        const descricao = texto(aba.linhas[r]?.[c]);
        const valor = lerValor(aba.linhas[r]?.[c + 1] ?? null);
        if (!descricao && valor === null) break;
        if (!descricao || valor === null) continue;
        const { base, parcela } = lerParcela(descricao);
        linhas.push({ linha: r + 1, descricao, base, valor, parcela });
      }
      blocos.push({ titulo, coluna: c + 1, linhas });
    }
  });
  return blocos;
}

/** "CARTÃO SICOOB" e "Cartao Sicoob" são o mesmo nome; o "cartão" da frente não conta. */
const nomeDeCartao = (s: string): string => semAcento(s).replace(/^(cart(ao|oes)|fatura)( d[oe])?\s+/, '').trim();

const RESUMO = /^(total|soma|subtotal|sub-total|saldo|sobra|sobrou|resta|restante|diferen[cç]a|falta|livre)\b/;

export function lerAbas(abas: Aba[], hoje: Data): AbaLida[] {
  const meses = datarAbas(abas.map((a) => a.nome), hoje);
  return abas.map((aba, indice): AbaLida => {
    const linhas: LinhaPlanilha[] = [];
    const ignoradas: AbaLida['ignoradas'] = [];
    let totalDaAba: number | null = null;
    const blocos = lerBlocos(aba).filter((b) => b.linhas.length > 0);
    aba.linhas.forEach((cel, i) => {
      const bruta = cel[0];
      const descricao = typeof bruta === 'string' ? bruta.replace(/\s+/g, ' ').trim() : typeof bruta === 'number' ? String(bruta) : '';
      if (!descricao) return;
      const valor = lerValor(cel[1] ?? null);
      const formula = aba.formulas.get(`${i},1`) ?? '';
      const chave = semAcento(descricao);
      if (/^(sum|soma)\s*\(/i.test(formula) || /^total\b/.test(chave)) {
        if (valor !== null && totalDaAba === null) totalDaAba = valor;
        ignoradas.push({ linha: i + 1, descricao, motivo: 'total' });
        return;
      }
      if (RESUMO.test(chave)) { ignoradas.push({ linha: i + 1, descricao, motivo: 'resumo' }); return; }
      if (valor === null) {
        // Cabeçalho ("Descrição | Valor") não é linha esquecida: nem aparece na lista.
        if (!/^(descricao|descricoes|conta|contas|despesa|despesas|item|itens|nome|historico|lancamento)s?:?$/.test(chave)) ignoradas.push({ linha: i + 1, descricao, motivo: 'sem-valor' });
        return;
      }
      const { base, parcela } = lerParcela(descricao);
      // O valor do cartão aponta para a soma do bloco (=K31) ou o bloco tem o mesmo nome do cartão.
      const citada = colunaCitada(formula);
      const bloco = blocos.find((b) => b.coluna === citada)
        ?? (/cart(ao|oes)|fatura/.test(chave) ? blocos.find((b) => nomeDeCartao(b.titulo) === nomeDeCartao(descricao)) : undefined);
      linhas.push({
        aba: indice, linha: i + 1, descricao, base, valor, dia: lerDia(cel[2] ?? null), pago: lerPago(cel[3] ?? null), parcela, detalhe: bloco?.linhas ?? null,
      });
    });
    const mes = meses[indice] ?? null;
    return {
      indice, nome: aba.nome, mes, usar: mes !== null && !aba.oculta && linhas.length > 0, linhas,
      soma: linhas.reduce((s, l) => s + l.valor, 0), totalDaAba, ignoradas,
    };
  });
}

// ---------- sugestões ----------

const REGRAS: [RegExp, string][] = [
  [/emprestim|financiament|consignad|credito pessoal|\bcdc\b|acordo|renegocia|cheque especial/, 'banco'],
  [/cart(ao|oes)|fatura|nubank|\bnu\b|itaucard|bradescard|credicard|ourocard|\bvisa\b|master|\belo\b|amex|hipercard/, 'cartao'],
  [/aluguel|condominio|iptu|energia|\bluz\b|cemig|\benel\b|copel|celesc|light|cpfl|equatorial|coelba|celpe|\bagua\b|saneago|sabesp|copasa|sanepar|embasa|\bgas\b|faxina|diarista|seguro (casa|residencia)/, 'casa'],
  [/plano( de)? saude|unimed|amil|hapvida|sulamerica|farmacia|drogaria|remedio|medic|dentista|odonto|psicolog|terapia|exame|consulta/, 'saude'],
  [/carro|\bmoto\b|ipva|licenciamento|seguro auto|combustivel|gasolina|etanol|\bposto\b|oficina|mecanic|estacionamento|pedagio|\buber\b|veiculo|dpvat|\bcnh\b/, 'carro'],
  [/escola|colegio|creche|material escolar|\bbaba\b|fralda|mesada|uniforme/, 'filhos'],
  [/internet|celular|telefone|\bvivo\b|\bclaro\b|\btim\b|\boi\b|netflix|spotify|streaming|assinatura|prime|disney|youtube|icloud|google one|\bhbo\b|\bmax\b|globoplay|contador|\bmei\b|\bdas\b|\binss\b/, 'servicos'],
  [/\bmae\b|\bpai\b|pensao|familia|\bavo\b/, 'familia'],
  [/viagem|restaurante|cinema|\bshow\b|lazer|passeio|ingresso|academia|clube/, 'lazer'],
];
const RECEITA = /salario|recebimento|pro[ -]?labore|honorario|receita|reembolso|freela|comissao|aluguel recebido|rendimento|\b13o?\b|ferias/;

/** Categoria sugerida: a que você já usou para essa descrição; senão, por palavra-chave. */
export function sugerirCategoria(descricao: string, categorias: Categoria[], aprendidas: Map<string, string>): string | null {
  const chave = semAcento(descricao);
  const usada = aprendidas.get(chave);
  if (usada && categorias.some((c) => c.id === usada)) return usada;
  for (const [regra, icone] of REGRAS) {
    if (!regra.test(chave)) continue;
    const cat = categorias.find((c) => c.icone === icone);
    if (cat) return cat.id;
  }
  return null;
}

export type TipoItem = 'uma-vez' | 'todo-mes' | 'parcelado' | 'cartao' | 'ignorar';

export interface LinhaComMes extends LinhaPlanilha {
  mes: Data;
}

/** Uma conta como ela vai entrar no Fôlego: pode juntar linhas de várias abas. */
export interface ItemImportacao {
  chave: string;
  descricao: string;
  tipo: TipoItem;
  natureza: Natureza;
  categoriaId: string | null;
  /** Em ordem de mês. */
  linhas: LinhaComMes[];
  /** No parcelado: a parcela do primeiro mês da série e o total, pela numeração da aba mais recente. */
  parcela: { inicial: number; total: number } | null;
  /** Mês em que a série começa (o da parcela inicial). */
  desde: Data;
  /** Nenhuma linha tinha dia: vence no dia 10 até você mudar. */
  semDia: boolean;
  /** Último mês em que aparece, quando some antes da última aba; null quando aparece até o fim. */
  parou: Data | null;
  /** Segue nos meses seguintes? Padrão: só o que aparece na última aba. */
  continua: boolean;
}

/** Valores parecidos o bastante para ser a mesma conta (consórcio e financiamento variam um pouco). */
const parecido = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(a, b) * 0.15;

interface Grupo { chave: string; base: string; total: number | null; linhas: LinhaComMes[] }

export function montarItens(abas: AbaLida[], dados: Dados): ItemImportacao[] {
  const categorias = vivos(dados.categorias).filter((c) => !c.arquivada);
  const aprendidas = new Map<string, string>();
  for (const l of vivos(dados.lancamentos)) if (l.categoriaId && !l.cartaoId) aprendidas.set(semAcento(l.descricao), l.categoriaId);
  const cartaoCat = categoriaCartoes(categorias)?.id;
  const ultimoMes = abas.filter((a) => a.usar && a.mes).map((a) => a.mes!).sort().at(-1);

  const parcelados = new Map<string, Grupo>();
  const avulsos = new Map<string, Grupo>();
  for (const aba of abas) {
    if (!aba.usar || !aba.mes) continue;
    for (const l of aba.linhas) {
      const base = semAcento(l.base);
      const [mapa, chave, total] = l.parcela ? [parcelados, `p|${base}|${l.parcela.m}`, l.parcela.m] : [avulsos, `u|${base}`, null];
      const g = mapa.get(chave) ?? { chave, base, total, linhas: [] };
      g.linhas.push({ ...l, mes: aba.mes });
      mapa.set(chave, g);
    }
  }

  // Mesma descrição e total em dois lugares do mesmo mês são duas compras: separa pela numeração.
  const grupos: Grupo[] = [];
  for (const g of parcelados.values()) {
    if (new Set(g.linhas.map((l) => l.mes)).size === g.linhas.length) { grupos.push(g); continue; }
    const partes = new Map<string, Grupo>();
    const vezes = new Map<string, number>();
    for (const l of g.linhas) {
      // Mesmo número no mesmo mês ("PEÇAS 2/5" duas vezes): a segunda linha é outra compra.
      const numero = `${g.chave}|${l.parcela!.n - indiceMes(l.mes)}`;
      const vez = vezes.get(`${numero}|${l.mes}`) ?? 0;
      vezes.set(`${numero}|${l.mes}`, vez + 1);
      const chave = vez ? `${numero}|${vez}` : numero;
      const parte = partes.get(chave) ?? { ...g, chave, linhas: [] };
      parte.linhas.push(l);
      partes.set(chave, parte);
    }
    grupos.push(...partes.values());
  }

  // "CARRO" sem número, colado no mês de um "CARRO 9/60" e com o mesmo valor, é o mesmo parcelamento.
  for (const g of avulsos.values()) {
    const candidatos = grupos.filter((p) => p.base === g.base);
    if (!candidatos.length) continue;
    g.linhas.sort((a, b) => a.mes.localeCompare(b.mes));
    const corridas: LinhaComMes[][] = [];
    for (const l of g.linhas) {
      const atual = corridas.at(-1);
      if (atual && (atual.at(-1)!.mes === l.mes || somarMeses(atual.at(-1)!.mes, 1) === l.mes)) atual.push(l);
      else corridas.push([l]);
    }
    const ficam: LinhaComMes[] = [];
    for (const corrida of corridas) {
      const meses = new Set(corrida.map((l) => l.mes));
      if (meses.size !== corrida.length) { ficam.push(...corrida); continue; }
      let melhor: { p: Grupo; dif: number } | null = null;
      for (const p of candidatos) {
        if (p.linhas.some((l) => meses.has(l.mes))) continue;
        const ordenadas = [...p.linhas].sort((a, b) => a.mes.localeCompare(b.mes));
        const depois = ordenadas[0]!.mes === somarMeses(corrida.at(-1)!.mes, 1) ? [ordenadas[0]!, corrida.at(-1)!] : null;
        const antes = ordenadas.at(-1)!.mes === somarMeses(corrida[0]!.mes, -1) ? [ordenadas.at(-1)!, corrida[0]!] : null;
        for (const par of [depois, antes]) {
          if (!par || !parecido(par[0]!.valor, par[1]!.valor)) continue;
          const dif = Math.abs(par[0]!.valor - par[1]!.valor);
          if (!melhor || dif < melhor.dif) melhor = { p, dif };
        }
      }
      if (melhor) melhor.p.linhas.push(...corrida);
      else ficam.push(...corrida);
    }
    g.linhas = ficam;
  }

  const itens: ItemImportacao[] = [];
  for (const g of [...grupos, ...avulsos.values()]) {
    const linhas = g.linhas;
    if (!linhas.length) continue;
    linhas.sort((a, b) => a.mes.localeCompare(b.mes) || a.linha - b.linha);
    const primeira = linhas[0]!;
    const ultima = linhas[linhas.length - 1]!;
    const comNumero = [...linhas].reverse().find((l) => l.parcela);
    const nomeada = comNumero ?? ultima;
    const descricao = bonito(nomeada.base);
    let parcela: ItemImportacao['parcela'] = null;
    let desde = primeira.mes;
    if (comNumero && g.total !== null) {
      // Vale a numeração da aba mais recente; as anteriores seguem mês a mês até ela.
      const naPrimeira = comNumero.parcela!.n - (indiceMes(comNumero.mes) - indiceMes(primeira.mes));
      const inicial = Math.max(1, naPrimeira);
      desde = somarMeses(primeira.mes, inicial - naPrimeira);
      parcela = { inicial, total: g.total };
    }
    const natureza: Natureza = !parcela && RECEITA.test(semAcento(nomeada.base)) ? 'receber' : 'pagar';
    const categoriaId = natureza === 'pagar' ? sugerirCategoria(nomeada.base, categorias, aprendidas) : null;
    const meses = new Set(linhas.map((l) => l.mes)).size;
    const tipo: TipoItem = parcela ? 'parcelado'
      : natureza === 'pagar' && categoriaId !== null && categoriaId === cartaoCat ? 'cartao'
      : meses >= 2 ? 'todo-mes' : 'uma-vez';
    const parou = ultimoMes && ultima.mes < ultimoMes ? ultima.mes : null;
    itens.push({ chave: g.chave, descricao, tipo, natureza, categoriaId, linhas, parcela, desde, semDia: linhas.every((l) => l.dia === null), parou, continua: !parou });
  }
  const ordem: Record<TipoItem, number> = { parcelado: 0, 'todo-mes': 1, cartao: 2, 'uma-vez': 3, ignorar: 4 };
  return itens.sort((a, b) => ordem[a.tipo] - ordem[b.tipo] || a.descricao.localeCompare(b.descricao, 'pt-BR'));
}

/** A parcela que cai num mês, pela numeração do item. */
export const parcelaNoMes = (item: ItemImportacao, mes: Data): number | null =>
  item.parcela ? item.parcela.inicial + indiceMes(mes) - indiceMes(item.desde) : null;

/** Quantas parcelas faltam depois do último mês em que aparece. */
export const parcelasDepois = (item: ItemImportacao): number => {
  const n = parcelaNoMes(item, item.linhas[item.linhas.length - 1]!.mes);
  return n === null || !item.parcela ? 0 : Math.max(0, item.parcela.total - n);
};

/** Dia de vencimento do item: o da linha mais recente que tem dia. */
export const diaDoItem = (item: ItemImportacao): number =>
  [...item.linhas].reverse().find((l) => l.dia !== null)?.dia ?? DIA_PADRAO;

// ---------- gravação ----------

/** Impressão digital do arquivo (FNV-1a de 64 bits), para avisar quando a mesma planilha vem de novo. */
export function hashArquivo(bytes: Uint8Array): string {
  let h = 0xcbf29ce484222325n;
  const primo = 0x100000001b3n;
  const mascara = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) h = ((h ^ BigInt(bytes[i]!)) * primo) & mascara;
  return h.toString(16).padStart(16, '0');
}

export interface PedidoImportacao {
  arquivoNome: string;
  arquivoHash: string;
  abas: AbaLida[];
  itens: ItemImportacao[];
  dados: Dados;
  hoje: Data;
}

export function gerarImportacao(p: PedidoImportacao): { importacaoId: string; alteracoes: Alteracao[] } {
  const importacaoId = novoId();
  const usados = p.itens.filter((i) => i.tipo !== 'ignorar');
  const cabeca: Alteracao[] = [gravar('importacoes', {
    id: importacaoId, excluido: false, arquivoNome: p.arquivoNome.slice(0, 200), arquivoHash: p.arquivoHash, importadaEm: p.hoje, itens: usados.length,
  })];
  const cartoes: Alteracao[] = [];
  const series: Alteracao[] = [];
  const lancamentos: Alteracao[] = [];
  const compras: Alteracao[] = [];
  const ultimoMes = p.abas.filter((a) => a.usar && a.mes).map((a) => a.mes!).sort().at(-1);
  const categorias = vivos(p.dados.categorias).filter((c) => !c.arquivada);
  const categoriaFatura = categoriaCartoes(categorias)?.id ?? null;
  const cartoesPorNome = new Map(vivos(p.dados.cartoes).map((c) => [semAcento(c.nome), c]));
  const faturasFeitas = new Set<string>();

  const avulso = (item: ItemImportacao, l: LinhaComMes, dia: number): Lancamento => ({
    id: novoId(), excluido: false, natureza: item.natureza, descricao: l.parcela ? `${item.descricao} ${l.parcela.n}/${l.parcela.m}` : item.descricao,
    valorPrevisto: l.valor, vencimento: dataNoMes(l.mes, l.dia ?? dia), competencia: l.mes, confirmado: true, quitado: foiPago(l, p.hoje),
    serieId: null, parcelaNumero: null, categoriaId: item.natureza === 'pagar' ? item.categoriaId : null, fonteId: null, cartaoId: null, importacaoId,
  });

  for (const item of usados) {
    const dia = diaDoItem(item);
    const ultima = item.linhas[item.linhas.length - 1]!;

    if (item.tipo === 'uma-vez' || (item.tipo === 'parcelado' && !item.parcela)) {
      for (const l of item.linhas) lancamentos.push(gravar('lancamentos', avulso(item, l, dia)));
      continue;
    }

    if (item.tipo === 'cartao') {
      let cartao = cartoesPorNome.get(semAcento(item.descricao));
      const novo = !cartao;
      if (!cartao) {
        cartao = {
          id: novoId(), excluido: false, nome: item.descricao.slice(0, 80), cor: 'indigo', diaVencimento: dia,
          // Fechamento costuma ser uma semana antes do vencimento; dá para corrigir no cartão.
          diaFechamento: dia > 7 ? dia - 7 : dia + 21, limite: 0, contaId: null,
          // Cartão que sumiu da planilha há meses fica guardado, sem atrapalhar a lista.
          arquivado: !!ultimoMes && ultima.mes < somarMeses(ultimoMes, -2), importacaoId,
        } satisfies Cartao;
        cartoesPorNome.set(semAcento(cartao.nome), cartao);
        cartoes.push(gravar('cartoes', cartao));
      }
      const porMes = new Map<Data, LinhaComMes[]>();
      for (const l of item.linhas) porMes.set(l.mes, [...(porMes.get(l.mes) ?? []), l]);
      for (const [mes, ls] of porMes) {
        const existente = p.dados.lancamentos.get(idFatura(cartao.id, mes));
        const base = existente && !existente.excluido ? existente : novaFatura(cartao, mes, categoriaFatura);
        faturasFeitas.add(base.id);
        lancamentos.push(gravar('lancamentos', {
          ...base, valorPrevisto: ls.reduce((s, l) => s + l.valor, 0), confirmado: true, quitado: ls.every((l) => foiPago(l, p.hoje)),
          vencimento: dataNoMes(mes, ls[0]!.dia ?? dia), importacaoId, excluido: false,
        }));
      }
      // Compras detalhadas ao lado: só num cartão criado agora, para o "desfazer" levar tudo junto.
      if (novo) {
        for (const l of item.linhas) {
          for (const d of l.detalhe ?? []) {
            const n = d.parcela?.n ?? 1;
            const m = d.parcela?.m ?? 1;
            const primeiraParcela = somarMeses(l.mes, -(n - 1));
            const compra: Compra = {
              id: novoId(), excluido: false, cartaoId: cartao.id, descricao: bonito(d.base).slice(0, 200),
              data: somarDias(fechaEm(cartao, primeiraParcela), -1), valorTotal: d.valor * m, parcelas: m, parcelaInicial: n,
              primeiraFatura: l.mes, categoriaId: sugerirCategoria(d.base, categorias, new Map()),
            };
            compras.push(gravar('compras', compra));
            for (const parc of parcelasDe(compra)) {
              const id = idFatura(cartao.id, parc.fatura);
              if (faturasFeitas.has(id)) continue;
              faturasFeitas.add(id);
              lancamentos.push(criar('lancamentos', novaFatura(cartao, parc.fatura, categoriaFatura)));
            }
          }
        }
      }
      continue;
    }

    // Todo mês ou parcelado: uma série; cada mês da planilha entra com o valor e a situação da aba.
    const parcelado = item.tipo === 'parcelado';
    const serie: Serie = {
      id: novoId(), excluido: false, natureza: item.natureza, tipo: parcelado ? 'parcelada' : 'recorrente', descricao: item.descricao,
      categoriaId: item.natureza === 'pagar' ? item.categoriaId : null, fonteId: null, valor: ultima.valor, confirmado: true,
      diaVencimento: dia, primeiraData: dataNoMes(parcelado ? item.desde : item.linhas[0]!.mes, dia), parcelaInicial: parcelado ? item.parcela!.inicial : 1,
      totalParcelas: parcelado ? item.parcela!.total : null, encerradaEm: item.continua ? null : somarMeses(ultima.mes, 1), importacaoId,
    };
    series.push(gravar('series', serie));
    const daPlanilha = new Map<Data, LinhaComMes>();
    const extras: LinhaComMes[] = [];
    for (const l of item.linhas) {
      if (daPlanilha.has(l.mes)) extras.push(l);
      else daPlanilha.set(l.mes, l);
    }
    for (const o of ocorrencias(serie, p.hoje)) {
      const l = daPlanilha.get(o.competencia);
      daPlanilha.delete(o.competencia);
      if (l) lancamentos.push(gravar('lancamentos', { ...o, valorPrevisto: l.valor, vencimento: dataNoMes(o.competencia, l.dia ?? dia), quitado: foiPago(l, p.hoje) }));
      // Mês que a planilha cobre e onde a conta não aparece não vira conta atrasada:
      // fica marcado como excluído e não é gerado de novo.
      else if (ultimoMes && o.competencia <= ultimoMes) lancamentos.push(gravar('lancamentos', { ...o, excluido: true }));
      else lancamentos.push(criar('lancamentos', o));
    }
    // O que ficou fora da série (antes da parcela 1, depois da última) entra como conta avulsa.
    for (const l of [...daPlanilha.values(), ...extras]) lancamentos.push(gravar('lancamentos', avulso(item, l, dia)));
  }
  // Ordem de dependência: importação, cartões, séries, lançamentos (faturas), compras.
  return { importacaoId, alteracoes: [...cabeca, ...cartoes, ...series, ...lancamentos, ...compras] };
}

/** Tira tudo o que veio de uma importação. Pagamentos e compras feitos depois nesses itens saem junto. */
export function desfazerImportacao(dados: Dados, importacaoId: string): { alteracoes: Alteracao[]; pagamentos: number; compras: number } {
  const series = vivos(dados.series).filter((s) => s.importacaoId === importacaoId);
  const cartoes = vivos(dados.cartoes).filter((c) => c.importacaoId === importacaoId);
  const idsSeries = new Set(series.map((s) => s.id));
  const idsCartoes = new Set(cartoes.map((c) => c.id));
  const lancamentos = vivos(dados.lancamentos).filter((l) =>
    l.importacaoId === importacaoId || (l.serieId && idsSeries.has(l.serieId)) || (l.cartaoId && idsCartoes.has(l.cartaoId)));
  const idsLanc = new Set(lancamentos.map((l) => l.id));
  const movimentos = vivos(dados.movimentos).filter((m) => m.lancamentoId && idsLanc.has(m.lancamentoId));
  const compras = vivos(dados.compras).filter((c) => idsCartoes.has(c.cartaoId));
  const importacao = dados.importacoes.get(importacaoId);
  return {
    pagamentos: movimentos.length,
    compras: compras.length,
    alteracoes: [
      ...movimentos.map((m) => gravar('movimentos', { ...m, excluido: true })),
      ...compras.map((c) => gravar('compras', { ...c, excluido: true })),
      ...lancamentos.map((l) => gravar('lancamentos', { ...l, excluido: true })),
      ...series.map((s) => gravar('series', { ...s, excluido: true })),
      ...cartoes.map((c) => gravar('cartoes', { ...c, excluido: true })),
      ...(importacao ? [gravar('importacoes', { ...importacao, excluido: true })] : []),
    ],
  };
}

export interface Conferencia {
  mes: Data;
  nome: string;
  /** Soma das linhas lidas na aba. */
  soma: number;
  /** Só as contas: a soma sem o que virou "a receber". */
  contas: number;
  /** O que ficou no Fôlego para esse mês, a pagar, vindo desta importação. */
  noFolego: number;
  /** Linhas ignoradas de propósito. */
  ignorado: number;
  /** Linhas que viraram "a receber". */
  aReceber: number;
  /** Tudo o que foi lido está no Fôlego ou foi deixado de fora de propósito. */
  bate: boolean;
}

/** "Pronto quando cada mês bate com a aba": conta exata, linha a linha. */
export function conferirImportacao(
  lancamentos: { l: Lancamento; valor: number }[], importacaoId: string, abas: AbaLida[], itens: ItemImportacao[],
): Conferencia[] {
  const ignorado = new Map<Data, number>();
  const aReceber = new Map<Data, number>();
  for (const i of itens) {
    const alvo = i.tipo === 'ignorar' ? ignorado : i.natureza === 'receber' ? aReceber : null;
    if (alvo) for (const l of i.linhas) alvo.set(l.mes, (alvo.get(l.mes) ?? 0) + l.valor);
  }
  return abas.filter((a) => a.usar && a.mes).map((a) => {
    const noFolego = lancamentos
      .filter((v) => v.l.importacaoId === importacaoId && v.l.natureza === 'pagar' && v.l.competencia === a.mes)
      .reduce((s, v) => s + v.valor, 0);
    const ig = ignorado.get(a.mes!) ?? 0;
    const rec = aReceber.get(a.mes!) ?? 0;
    return { mes: a.mes!, nome: a.nome, soma: a.soma, contas: a.soma - rec, noFolego, ignorado: ig, aReceber: rec, bate: noFolego + ig + rec === a.soma };
  });
}

/** Soma das linhas da aba que são contas a pagar (receitas à parte). */
export const somaContas = (a: AbaLida, itens: ItemImportacao[]): number =>
  a.soma - itens.filter((i) => i.natureza === 'receber').flatMap((i) => i.linhas).filter((l) => l.aba === a.indice).reduce((s, l) => s + l.valor, 0);

/** A linha TOTAL da aba difere da soma das linhas? (Fórmula que não pega todas, ou valor digitado como texto.) */
export const diferencaDoTotal = (a: AbaLida, itens: ItemImportacao[]): number | null => {
  if (a.totalDaAba === null) return null;
  // Receitas costumam ficar fora do TOTAL das contas; vale bater com ou sem elas.
  if (a.totalDaAba === a.soma) return null;
  const d = a.totalDaAba - somaContas(a, itens);
  return d === 0 ? null : d;
};
