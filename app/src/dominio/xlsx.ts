import { strFromU8, unzipSync } from 'fflate';

/*
 * Leitor mínimo de .xlsx: só o que a importação precisa (nomes das abas e valores das células).
 * Feito aqui para não depender de biblioteca grande nem de servidor: a planilha não sai do aparelho.
 * Fórmulas valem pelo último resultado que o Excel guardou no arquivo.
 */

export type Celula = string | number | boolean | null;

export interface Aba {
  nome: string;
  oculta: boolean;
  /** linhas[i][j] = linha i+1, coluna j (0 = A). Linhas vazias ficam como arrays vazios. */
  linhas: Celula[][];
  /** Fórmulas por "linha,coluna" (base 0), como o Excel guardou, sem o "=". */
  formulas: Map<string, string>;
}

export class PlanilhaInvalida extends Error {}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export const decodificar = (s: string): string =>
  s
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTIDADES[e.toLowerCase()]!)
    // O Excel escreve caracteres de controle como _x000D_.
    .replace(/_x([0-9a-f]{4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

const atributos = (tag: string): Record<string, string> => {
  const saida: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) saida[m[1]!] = decodificar(m[3] ?? m[4] ?? '');
  return saida;
};

/** Texto de um <si> ou <is>: junta os <t> (texto rico vem em pedaços) e ignora a guia fonética. */
const textoDe = (xml: string): string =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map((m) => decodificar(m[1] ?? '')).join('');

const colunaDe = (ref: string): number => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

const caminho = (alvo: string): string => {
  const limpo = alvo.replace(/^\/+/, '');
  const partes = (limpo.startsWith('xl/') ? limpo : `xl/${limpo}`).split('/');
  const saida: string[] = [];
  for (const p of partes) {
    if (p === '..') saida.pop();
    else if (p !== '.') saida.push(p);
  }
  return saida.join('/');
};

function lerAba(xml: string, textos: string[]): { linhas: Celula[][]; formulas: Map<string, string> } {
  const linhas: Celula[][] = [];
  const formulas = new Map<string, string>();
  let proximaLinha = 0;
  for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const attrsLinha = atributos(r[1]!);
    const indice = attrsLinha.r ? Number(attrsLinha.r) - 1 : proximaLinha;
    proximaLinha = indice + 1;
    const celulas: Celula[] = [];
    let proximaColuna = 0;
    for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = atributos(c[1]!);
      const col = a.r ? colunaDe(a.r) : proximaColuna;
      proximaColuna = col + 1;
      const corpo = c[2] ?? '';
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
      const f = /<f\b[^>]*>([\s\S]*?)<\/f>|<f\b[^>]*\/>/.exec(corpo);
      if (f) formulas.set(`${indice},${col}`, decodificar(f[1] ?? ''));
      let valor: Celula = null;
      switch (a.t) {
        case 's': valor = v === undefined ? null : (textos[Number(v)] ?? null); break;
        case 'inlineStr': valor = textoDe(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(corpo)?.[1] ?? ''); break;
        case 'str': valor = v === undefined ? null : decodificar(v); break;
        case 'b': valor = v === undefined ? null : v.trim() === '1'; break;
        case 'e': valor = null; break;
        default: valor = v === undefined || v.trim() === '' ? null : Number(v);
      }
      if (typeof valor === 'number' && !Number.isFinite(valor)) valor = null;
      celulas[col] = valor;
    }
    for (let i = 0; i < celulas.length; i++) celulas[i] ??= null;
    linhas[indice] = celulas;
  }
  for (let i = 0; i < linhas.length; i++) linhas[i] ??= [];
  return { linhas, formulas };
}

export function lerXlsx(bytes: Uint8Array): Aba[] {
  let arquivos: Record<string, Uint8Array>;
  try {
    // Só descompacta o que interessa: imagens e estilos podem ser grandes.
    arquivos = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(f.name) });
  } catch {
    throw new PlanilhaInvalida('Este arquivo não parece ser uma planilha do Excel (.xlsx).');
  }
  const ler = (nome: string) => {
    const chave = Object.keys(arquivos).find((k) => k.toLowerCase() === nome.toLowerCase());
    return chave ? strFromU8(arquivos[chave]!) : null;
  };
  const livro = ler('xl/workbook.xml');
  const relacoes = ler('xl/_rels/workbook.xml.rels');
  if (!livro || !relacoes) throw new PlanilhaInvalida('Este arquivo não parece ser uma planilha do Excel (.xlsx).');

  const alvos = new Map<string, string>();
  for (const m of relacoes.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = atributos(m[1]!);
    if (a.Id && a.Target) alvos.set(a.Id, caminho(a.Target));
  }
  const compartilhados = ler('xl/sharedStrings.xml');
  const textos = compartilhados ? [...compartilhados.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => textoDe(m[1] ?? '')) : [];

  const abas: Aba[] = [];
  for (const m of livro.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = atributos(m[1]!);
    const id = a['r:id'] ?? Object.entries(a).find(([k]) => k.endsWith(':id'))?.[1];
    const xml = id && alvos.has(id) ? ler(alvos.get(id)!) : null;
    if (!xml) continue; // gráfico ou aba de macro
    abas.push({ nome: a.name ?? `Aba ${abas.length + 1}`, oculta: a.state === 'hidden' || a.state === 'veryHidden', ...lerAba(xml, textos) });
  }
  if (!abas.length) throw new PlanilhaInvalida('Não encontrei nenhuma aba nesta planilha.');
  return abas;
}
