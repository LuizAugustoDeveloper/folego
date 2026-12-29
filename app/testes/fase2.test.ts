import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, test } from 'vitest';
import { completarRecorrentes, registrarPagamento } from '../src/dominio/acoes';
import { comprar, completarFaturas, excluirCompra, faturaDaCompra, fechaEm, idFatura, novoCartao, parcelasDe, salvarCartao, venceEm } from '../src/dominio/cartoes';
import { montarVisao } from '../src/dominio/consultas';
import {
  bonito, conferirImportacao, datarAbas, diferencaDoTotal, desfazerImportacao, gerarImportacao, hashArquivo, lerAbas, lerPago, lerParcela, lerValor,
  mesDoNome, montarItens, type ItemImportacao,
} from '../src/dominio/importacao';
import { novoId } from '../src/dominio/ids';
import { dadosVazios, gravar, type Alteracao, type Cartao, type Categoria, type Conta, type Dados, type Registro } from '../src/dominio/tipos';
import { lerXlsx, PlanilhaInvalida, type Aba, type Celula } from '../src/dominio/xlsx';

const HOJE = '2026-12-22';

/** Como o servidor: `criar` não sobrescreve o que já existe. */
function aplicar(dados: Dados, alteracoes: Alteracao[]): Dados {
  const novo = Object.fromEntries(Object.entries(dados).map(([k, m]) => [k, new Map(m as unknown as Map<string, Registro>)]));
  for (const a of alteracoes) {
    const tabela = novo[a.tabela] as Map<string, Registro>;
    if (a.op === 'criar' && tabela.has(a.dados.id)) continue;
    tabela.set(a.dados.id, a.dados);
  }
  return novo as unknown as Dados;
}

const CATEGORIAS: [string, string][] = [
  ['Moradia', 'casa'], ['Saúde', 'saude'], ['Família', 'familia'], ['Transporte/Carro', 'carro'],
  ['Empréstimos e financiamentos', 'banco'], ['Cartões', 'cartao'], ['Filhos', 'filhos'], ['Serviços', 'servicos'], ['Lazer', 'lazer'], ['Outros', 'outros'],
];
const categorias = (): Categoria[] => CATEGORIAS.map(([nome, icone], ordem) => ({
  id: novoId(), excluido: false, nome, icone, cor: 'azul', essencial: false, ordem, arquivada: false,
}));
const conta = (): Conta => ({
  id: novoId(), excluido: false, nome: 'Inter', tipo: 'corrente', saldoInicial: 500_000, saldoInicialEm: '2026-12-01', limiteChequeEspecial: 0,
});
function inicio(): { dados: Dados; cats: Categoria[]; conta: Conta } {
  const cats = categorias();
  const c = conta();
  return { cats, conta: c, dados: aplicar(dadosVazios(), [...cats.map((x) => gravar('categorias', x)), gravar('contas', c)]) };
}
const cartao = (extra: Partial<Cartao> = {}): Cartao => ({ ...novoCartao(), nome: 'Nubank', diaFechamento: 3, diaVencimento: 10, ...extra });

describe('datas da fatura', () => {
  test('fecha no mesmo mês quando o fechamento vem antes do vencimento', () => {
    const c = cartao();
    expect(fechaEm(c, '2026-12-01')).toBe('2026-12-03');
    expect(venceEm(c, '2026-12-01')).toBe('2026-12-10');
    expect(faturaDaCompra(c, '2026-12-02')).toBe('2026-12-01');
    // No dia do fechamento já vai para a próxima.
    expect(faturaDaCompra(c, '2026-12-03')).toBe('2027-01-01');
  });
  test('fecha no mês anterior quando o fechamento vem depois do vencimento', () => {
    const c = cartao({ diaFechamento: 28, diaVencimento: 5 });
    expect(fechaEm(c, '2027-01-01')).toBe('2026-12-28');
    expect(faturaDaCompra(c, '2026-12-27')).toBe('2027-01-01');
    expect(faturaDaCompra(c, '2026-12-28')).toBe('2027-02-01');
  });
  test('dia 31 em mês curto cai no último dia', () => {
    const c = cartao({ diaFechamento: 31, diaVencimento: 8 });
    expect(fechaEm(c, '2026-03-01')).toBe('2026-02-28');
    expect(faturaDaCompra(c, '2026-02-27')).toBe('2026-03-01');
    expect(faturaDaCompra(c, '2026-02-28')).toBe('2026-04-01');
  });
  test('parcelas somam o total, com os centavos na primeira', () => {
    const p = parcelasDe({
      id: 'x', excluido: false, cartaoId: 'c', descricao: 'Sofá', data: HOJE, valorTotal: 100_00, parcelas: 3, parcelaInicial: 1,
      primeiraFatura: '2027-01-01', categoriaId: null,
    });
    expect(p.map((x) => x.valor)).toEqual([33_34, 33_33, 33_33]);
    expect(p.map((x) => x.fatura)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
  });
});

describe('compras e faturas', () => {
  function comCartao() {
    const b = inicio();
    const c = cartao();
    return { ...b, c, dados: aplicar(b.dados, [gravar('cartoes', c)]) };
  }

  test('compra parcelada cria as faturas, entra no disponível e não mexe no saldo', () => {
    const { dados, c } = comCartao();
    const antes = montarVisao(dados, HOJE);
    const d = aplicar(dados, comprar(dados, { cartao: c, descricao: 'Geladeira', data: HOJE, valorTotal: 3000_00, parcelas: 3, parcelaInicial: 1, categoriaId: null }));
    const v = montarVisao(d, HOJE);
    expect(v.saldo).toBe(antes.saldo);
    const faturas = v.lancamentos.filter((x) => x.fatura);
    expect(faturas.map((x) => [x.l.competencia, x.l.vencimento, x.valor])).toEqual([
      ['2027-01-01', '2027-01-10', 1000_00], ['2027-02-01', '2027-02-10', 1000_00], ['2027-03-01', '2027-03-10', 1000_00],
    ]);
    expect(faturas[0]!.l.categoriaId).toBe(v.categorias.find((x) => x.icone === 'cartao')!.id);
    // Antes de fechar, o valor é estimado.
    expect(faturas[0]!.situacao).toBe('previsto');
    expect(v.cartoes[0]!.emAberto).toBe(3000_00);
    // Dentro do mês corrente nada vence, então o disponível não muda; em janeiro a fatura pesa.
    expect(v.disponivel.disponivel).toBe(antes.disponivel.disponivel);
    expect(montarVisao(d, '2027-01-04').disponivel.aPagar).toBe(1000_00);
  });

  test('duas compras na mesma fatura somam; valor informado vale e mostra o não detalhado', () => {
    const { dados, c } = comCartao();
    let d = aplicar(dados, comprar(dados, { cartao: c, descricao: 'Mercado', data: HOJE, valorTotal: 300_00, parcelas: 1, parcelaInicial: 1, categoriaId: null }));
    d = aplicar(d, comprar(d, { cartao: c, descricao: 'Farmácia', data: '2026-12-30', valorTotal: 80_00, parcelas: 1, parcelaInicial: 1, categoriaId: null }));
    const id = idFatura(c.id, '2027-01-01');
    let f = montarVisao(d, HOJE).porId.get(id)!;
    expect(f.valor).toBe(380_00);
    expect(f.fatura!.parcelas).toHaveLength(2);
    d = aplicar(d, [gravar('lancamentos', { ...f.l, valorPrevisto: 412_90 })]);
    f = montarVisao(d, HOJE).porId.get(id)!;
    expect([f.valor, f.fatura!.naoDetalhado, f.situacao]).toEqual([412_90, 32_90, 'confirmado']);
  });

  test('pagar a fatura tira do saldo; compra excluída some da fatura', () => {
    const b = comCartao();
    let d = aplicar(b.dados, comprar(b.dados, { cartao: b.c, descricao: 'Tênis', data: HOJE, valorTotal: 250_00, parcelas: 1, parcelaInicial: 1, categoriaId: null }));
    const compra = [...d.compras.values()][0]!;
    const f = montarVisao(d, '2027-01-05').porId.get(idFatura(b.c.id, '2027-01-01'))!;
    expect(f.situacao).toBe('confirmado'); // já fechou no dia 3
    d = aplicar(d, registrarPagamento(f, { contaId: b.conta.id, valor: f.restante, data: '2027-01-05', quitar: false }).alteracoes);
    const v = montarVisao(d, '2027-01-05');
    expect(v.saldo).toBe(500_000 - 250_00);
    expect(v.porId.get(f.l.id)!.situacao).toBe('pago');
    const semCompra = aplicar(b.dados, [...comprar(b.dados, { cartao: b.c, descricao: 'Tênis', data: HOJE, valorTotal: 250_00, parcelas: 1, parcelaInicial: 1, categoriaId: null })]);
    const s2 = aplicar(semCompra, excluirCompra([...semCompra.compras.values()][0]!));
    expect(montarVisao(s2, HOJE).lancamentos.filter((x) => x.fatura)).toHaveLength(0);
    expect(compra.primeiraFatura).toBe('2027-01-01');
  });

  test('compra que já vinha sendo paga começa na parcela atual', () => {
    const { dados, c } = comCartao();
    const d = aplicar(dados, comprar(dados, { cartao: c, descricao: 'TV', data: HOJE, valorTotal: 1000_00, parcelas: 10, parcelaInicial: 8, categoriaId: null }));
    expect(montarVisao(d, HOJE).lancamentos.filter((x) => x.fatura).map((x) => x.valor)).toEqual([100_00, 100_00, 100_00]);
  });

  test('fatura excluída volta quando chega compra nova; dois aparelhos chegam à mesma fatura', () => {
    const { dados, c } = comCartao();
    let d = aplicar(dados, comprar(dados, { cartao: c, descricao: 'A', data: HOJE, valorTotal: 10_00, parcelas: 1, parcelaInicial: 1, categoriaId: null }));
    const id = idFatura(c.id, '2027-01-01');
    d = aplicar(d, [gravar('lancamentos', { ...d.lancamentos.get(id)!, excluido: true }), ...excluirCompra([...d.compras.values()][0]!)]);
    const outra = comprar(d, { cartao: c, descricao: 'B', data: HOJE, valorTotal: 20_00, parcelas: 1, parcelaInicial: 1, categoriaId: null });
    expect(outra[0]).toMatchObject({ op: 'gravar', dados: { id, excluido: false } });
    d = aplicar(d, outra);
    expect(montarVisao(d, HOJE).porId.get(id)!.valor).toBe(20_00);
    expect(completarFaturas(d)).toEqual([]);
  });

  test('mudar o vencimento do cartão move só as faturas em aberto', () => {
    const b = comCartao();
    let d = aplicar(b.dados, comprar(b.dados, { cartao: b.c, descricao: 'X', data: HOJE, valorTotal: 200_00, parcelas: 2, parcelaInicial: 1, categoriaId: null }));
    const v = montarVisao(d, HOJE);
    const abertas = v.cartoes[0]!.faturas.filter((f) => f.feito === 0).map((f) => f.l);
    d = aplicar(d, salvarCartao(d, { ...b.c, nome: 'Roxinho', diaVencimento: 15 }, abertas));
    expect(montarVisao(d, HOJE).cartoes[0]!.faturas.map((f) => [f.l.vencimento, f.l.descricao])).toEqual([
      ['2027-01-15', 'Fatura Roxinho'], ['2027-02-15', 'Fatura Roxinho'],
    ]);
  });
});

// ---------- leitor de .xlsx ----------

function xlsx(arquivos: Record<string, string>): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(arquivos).map(([k, v]) => [k, strToU8(v)])));
}

describe('leitor de .xlsx', () => {
  test('lê a planilha salva pelo Excel: abas, textos, números, datas e fórmulas calculadas', () => {
    const abas = lerXlsx(new Uint8Array(readFileSync(new URL('./planilhas/contas-excel.xlsx', import.meta.url))));
    expect(abas.map((a) => a.nome)).toEqual(['OUTUBRO', 'NOVEMBRO', 'DEZEMBRO', 'Resumo']);
    const out = abas[0]!;
    expect(out.linhas[0]).toEqual(['DESCRIÇÃO', 'VALOR', 'VENCIMENTO', 'PAGO']);
    expect(out.linhas[3]).toEqual(['CARRO 17/60', 1890, 26, 'SIM']);
    expect(typeof out.linhas[1]![2]).toBe('number'); // data vira número de série
    const total = out.linhas.findIndex((l) => l[0] === 'TOTAL');
    expect(out.formulas.get(`${total},1`)).toBe('SUM(B2:B9)');
    // O SUM do Excel ignora o IPVA, que foi digitado como texto ("R$ 1.234,56").
    expect(out.linhas[total]![1]).toBeCloseTo(1500 + 412.37 + 1890 + 2640 + 1150 + 689.9 + 350, 2);
  });

  test('texto em linha, texto rico, entidades, fórmula compartilhada, caminho absoluto e aba oculta', () => {
    const abas = lerXlsx(xlsx({
      'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>
        <sheet name="Jan &amp; Fev" sheetId="1" r:id="rId1"/><sheet state="hidden" r:id="rId2" name="Oculta" sheetId="2"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Type="worksheet" Target="/xl/worksheets/a.xml"/>
        <Relationship Target="worksheets/b.xml" Id="rId2" Type="worksheet"/></Relationships>`,
      'xl/sharedStrings.xml': `<sst><si><r><t>Plano </t></r><r><rPr/><t xml:space="preserve">de Saúde</t></r><rPh><t>X</t></rPh></si><si><t>A_x000D_B</t></si></sst>`,
      'xl/worksheets/a.xml': `<worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>689.9</v></c><c r="D1" t="b"><v>1</v></c></row>
        <row r="3"><c t="inlineStr"><is><t>Luz &lt;casa&gt;</t></is></c><c><f t="shared" si="0"/><v>10</v></c><c t="e"><v>#REF!</v></c></row>
        <row><c t="s"><v>1</v></c><c t="str"><f>A1</f><v>ok</v></c></row>
      </sheetData></worksheet>`,
      'xl/worksheets/b.xml': `<worksheet><sheetData/></worksheet>`,
    }));
    expect(abas.map((a) => [a.nome, a.oculta])).toEqual([['Jan & Fev', false], ['Oculta', true]]);
    const l = abas[0]!.linhas;
    expect(l[0]).toEqual(['Plano de Saúde', 689.9, null, true]);
    expect(l[1]).toEqual([]);
    expect(l[2]).toEqual(['Luz <casa>', 10, null]);
    expect(l[3]).toEqual(['A\rB', 'ok']);
    expect(abas[0]!.formulas.has('2,1')).toBe(true);
  });

  test('arquivo que não é planilha dá erro claro', () => {
    expect(() => lerXlsx(new Uint8Array([1, 2, 3]))).toThrow(PlanilhaInvalida);
    expect(() => lerXlsx(xlsx({ 'word/document.xml': '<x/>' }))).toThrow(PlanilhaInvalida);
  });
});

// ---------- importação ----------

describe('leitura das linhas', () => {
  it.each([
    ['CARRO 19/60', 'CARRO', 19, 60], ['Carro (19/60)', 'Carro', 19, 60], ['TV 3 de 10', 'TV', 3, 10],
    ['SOFÁ PARCELA 2/12', 'SOFÁ', 2, 12], ['EMPRESTIMO BB 05/24', 'EMPRESTIMO BB', 5, 24], ['Curso - 1/3', 'Curso', 1, 3],
  ])('%s', (texto, base, n, m) => expect(lerParcela(texto)).toEqual({ base, parcela: { n, m } }));

  it.each(['VENC 10/12/2026', 'ALUGUEL', 'PARCELA 5/3', 'IR 2025'])('%s não é parcela', (texto) => expect(lerParcela(texto).parcela).toBeNull());

  test('valores', () => {
    expect([lerValor(1234.56), lerValor('R$ 1.234,56'), lerValor('1234,5'), lerValor('1.500'), lerValor('-80,00'), lerValor('abc'), lerValor(0), lerValor(null)])
      .toEqual([123456, 123456, 123450, 150000, 8000, null, null, null]);
  });

  test('caixa alta fica legível; siglas continuam siglas', () => {
    expect(bonito('PLANO DE SAÚDE')).toBe('Plano de Saúde');
    expect(bonito('IPVA DO CARRO')).toBe('IPVA do Carro');
    expect(bonito('Netflix')).toBe('Netflix');
  });

  it.each([
    ['OUTUBRO', 10, null], ['Jan/26', 1, 2026], ['janeiro 2027', 1, 2027], ['MARÇO', 3, null], ['01-2026', 1, 2026],
    ['2026.03', 3, 2026], ['set', 9, null], ['12', 12, null], ['Contas de Fev 25', 2, 2025],
  ])('aba %s', (nome, mes, ano) => expect(mesDoNome(nome)).toEqual({ mes, ano }));

  it.each(['Outros', 'Resumo', 'Planilha1', 'Mais'])('aba %s não é mês', (nome) => expect(mesDoNome(nome)).toBeNull());

  test('abas sem ano seguem a ordem e ficam perto de hoje', () => {
    expect(datarAbas(['NOV', 'DEZ', 'JAN'], HOJE)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
    expect(datarAbas(['JUL', 'DEZ', 'JAN', 'JUN'], '2027-02-10')).toEqual(['2026-07-01', '2026-12-01', '2027-01-01', '2027-06-01']);
    expect(datarAbas(['Resumo', 'Jan', 'Fev 2027', 'Mar'], HOJE)).toEqual([null, '2027-01-01', '2027-02-01', '2027-03-01']);
  });
});

describe('importação da planilha', () => {
  const bytes = new Uint8Array(readFileSync(new URL('./planilhas/contas-excel.xlsx', import.meta.url)));

  function preparar() {
    const b = inicio();
    const abas = lerAbas(lerXlsx(bytes), HOJE);
    const itens = montarItens(abas, b.dados);
    return { ...b, abas, itens, item: (d: string) => itens.find((i) => i.descricao === d)! };
  }

  test('meses, totais da aba e linhas de resumo', () => {
    const { abas, itens } = preparar();
    expect(abas.map((a) => [a.nome, a.mes, a.usar])).toEqual([
      ['OUTUBRO', '2026-10-01', true], ['NOVEMBRO', '2026-11-01', true], ['DEZEMBRO', '2026-12-01', true], ['Resumo', null, false],
    ]);
    for (const a of abas.slice(0, 3)) {
      // O TOTAL da aba soma B2 até a última conta; o salário vem depois dele e não entra.
      const salario = a.linhas.find((l) => l.descricao === 'SALÁRIO')!.valor;
      const ipva = a.linhas.find((l) => l.descricao === 'IPVA 3/3')?.valor ?? 0;
      expect(a.totalDaAba).toBe(a.soma - salario - ipva);
      expect(a.ignoradas.map((i) => i.motivo)).toEqual(['total', 'resumo']);
    }
    // Em outubro o TOTAL da planilha deixou o IPVA de fora: a revisão avisa.
    expect(abas.slice(0, 3).map((a) => diferencaDoTotal(a, itens))).toEqual([-1234_56, null, null]);
  });

  test('agrupa as abas em séries e sugere tipo e categoria', () => {
    const { item, cats, itens } = preparar();
    const cat = (icone: string) => cats.find((c) => c.icone === icone)!.id;
    const resumo = (i: ItemImportacao) => [i.tipo, i.natureza, i.categoriaId, i.parcela, i.linhas.length];
    expect(resumo(item('Carro'))).toEqual(['parcelado', 'pagar', cat('carro'), { inicial: 17, total: 60 }, 3]);
    expect(resumo(item('Emprestimo BB'))).toEqual(['parcelado', 'pagar', cat('banco'), { inicial: 5, total: 24 }, 3]);
    expect(resumo(item('IPVA'))).toEqual(['parcelado', 'pagar', cat('carro'), { inicial: 3, total: 3 }, 1]);
    expect(resumo(item('Aluguel'))).toEqual(['todo-mes', 'pagar', cat('casa'), null, 3]);
    expect(resumo(item('Energia'))).toEqual(['todo-mes', 'pagar', cat('casa'), null, 3]);
    expect(resumo(item('Plano de Saúde'))).toEqual(['todo-mes', 'pagar', cat('saude'), null, 3]);
    expect(resumo(item('Netflix'))).toEqual(['todo-mes', 'pagar', cat('servicos'), null, 2]);
    expect(resumo(item('Cartão Nubank'))).toEqual(['cartao', 'pagar', cat('cartao'), null, 3]);
    expect(resumo(item('Dentista'))).toEqual(['uma-vez', 'pagar', cat('saude'), null, 1]);
    expect(resumo(item('Salário'))).toEqual(['todo-mes', 'receber', null, null, 3]);
    expect(itens).toHaveLength(10);
    // Dia que veio como data na planilha.
    expect(item('Aluguel').linhas.map((l) => l.dia)).toEqual([5, 5, 5]);
  });

  test('gera tudo, cada mês bate com o total da aba, e dá para desfazer', () => {
    const p = preparar();
    const { importacaoId, alteracoes } = gerarImportacao({ arquivoNome: 'contas.xlsx', arquivoHash: hashArquivo(bytes), abas: p.abas, itens: p.itens, dados: p.dados, hoje: HOJE });
    // O servidor confere referências na ordem: nada aponta para algo que vem depois.
    const vistos = new Set<string>();
    for (const a of alteracoes) {
      const d = a.dados as unknown as Record<string, unknown>;
      for (const campo of ['serieId', 'cartaoId', 'importacaoId']) if (typeof d[campo] === 'string') expect(vistos.has(d[campo] as string), `${a.tabela}.${campo}`).toBe(true);
      vistos.add(a.dados.id);
    }
    const d = aplicar(p.dados, alteracoes);
    const v = montarVisao(d, HOJE);
    expect(completarRecorrentes(d, HOJE)).toEqual([]);

    const conf = conferirImportacao(v.lancamentos, importacaoId, p.abas, p.itens);
    expect(conf.map((c) => [c.nome, c.bate, c.aReceber])).toEqual([['OUTUBRO', true, 9000_00], ['NOVEMBRO', true, 9000_00], ['DEZEMBRO', true, 9000_00]]);
    // Salário sem marcação: em outubro e novembro conta como recebido; em dezembro fica previsto.
    expect(v.lancamentos.filter((x) => x.l.descricao === 'Salário').slice(0, 3).map((x) => x.situacao)).toEqual(['pago', 'pago', 'confirmado']);

    // Só o que a planilha diz que não foi pago, e já venceu, aparece como atrasado.
    expect(v.lancamentos.filter((x) => x.situacao === 'atrasado').map((x) => x.l.descricao).sort()).toEqual(['Energia', 'Netflix', 'Plano de Saúde']);
    // Carro: da parcela 17 até a 60.
    const carro = v.lancamentos.filter((x) => x.l.descricao === 'Carro');
    expect([carro.length, carro[0]!.l.parcelaNumero, carro.at(-1)!.l.parcelaNumero, carro.at(-1)!.l.vencimento]).toEqual([44, 17, 60, '2030-05-26']);
    // Cartão virou cartão de verdade, com as faturas informadas.
    expect(v.cartoes.map((c) => [c.cartao.nome, c.cartao.diaVencimento, c.cartao.diaFechamento])).toEqual([['Cartão Nubank', 23, 16]]);
    expect(v.cartoes[0]!.faturas.map((f) => [f.l.competencia, f.valor, f.situacao])).toEqual([
      ['2026-10-01', 2640_00, 'pago'], ['2026-11-01', 2740_00, 'pago'], ['2026-12-01', 2840_00, 'confirmado'],
    ]);
    // Netflix começa em novembro; recorrentes seguem para os próximos meses.
    expect(v.lancamentos.filter((x) => x.l.descricao === 'Netflix')[0]!.l.competencia).toBe('2026-11-01');
    expect(v.lancamentos.some((x) => x.l.descricao === 'Aluguel' && x.l.competencia === '2027-06-01')).toBe(true);
    // Nada mexeu no saldo.
    expect(v.saldo).toBe(500_000);

    const u = desfazerImportacao(d, importacaoId);
    const desfeito = aplicar(d, u.alteracoes);
    expect(montarVisao(desfeito, HOJE).lancamentos).toHaveLength(0);
    expect(montarVisao(desfeito, HOJE).cartoes).toHaveLength(0);
    expect(completarRecorrentes(desfeito, HOJE)).toEqual([]);
    expect(completarFaturas(desfeito)).toEqual([]);
  });

  test('ignorar e virar "a receber" aparecem na conferência como deixados de fora', () => {
    const p = preparar();
    const itens = p.itens.map((i) => (i.descricao === 'Dentista' ? { ...i, tipo: 'ignorar' as const } : i));
    const { importacaoId, alteracoes } = gerarImportacao({ arquivoNome: 'x.xlsx', arquivoHash: 'h', abas: p.abas, itens, dados: p.dados, hoje: HOJE });
    const v = montarVisao(aplicar(p.dados, alteracoes), HOJE);
    const out = conferirImportacao(v.lancamentos, importacaoId, p.abas, itens)[0]!;
    expect([out.ignorado, out.aReceber, out.bate]).toEqual([350_00, 9000_00, true]);
  });

  test('mesma planilha tem a mesma impressão digital', () => {
    expect(hashArquivo(bytes)).toBe(hashArquivo(new Uint8Array(bytes)));
    expect(hashArquivo(bytes)).not.toBe(hashArquivo(bytes.slice(1)));
  });
});

describe('planilha feita à mão', () => {
  /** Abas montadas célula a célula; `formulas` usa "linha,coluna" a partir de 0, como o leitor. */
  const aba = (nome: string, linhas: Celula[][], formulas: [string, string][] = []): Aba => ({ nome, oculta: false, linhas, formulas: new Map(formulas) });
  const MESES = ['SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];

  function importar(abas: Aba[]) {
    const b = inicio();
    const lidas = lerAbas(abas, HOJE);
    const itens = montarItens(lidas, b.dados);
    const gerar = (lista: ItemImportacao[]) => {
      const g = gerarImportacao({ arquivoNome: 'mao.xlsx', arquivoHash: 'x', abas: lidas, itens: lista, dados: b.dados, hoje: HOJE });
      const d = aplicar(b.dados, g.alteracoes);
      const v = montarVisao(d, HOJE);
      return { ...g, d, v, conf: conferirImportacao(v.lancamentos, g.importacaoId, lidas, lista) };
    };
    return { lidas, itens, gerar, item: (d: string) => itens.filter((i) => i.descricao === d) };
  }
  const doMes = (v: ReturnType<typeof montarVisao>, mes: string, desc: string) =>
    v.lancamentos.filter((x) => x.l.competencia === mes && x.l.descricao.startsWith(desc));

  test('coluna D com o resumo do mês não vira "não pago"', () => {
    expect([lerPago('TOTAL MÊS'), lerPago('SALDO'), lerPago('DESPESA'), lerPago('NÃO'), lerPago('Sim'), lerPago(null)]).toEqual([null, null, null, false, true, null]);
    const { lidas } = importar([aba('NOVEMBRO', [[null, null, 'VENCIMENTO'], ['ALUGUEL', 2000, 26, 'TOTAL MÊS', 2000]], [['1,4', 'SUM(B:B)']])]);
    expect(lidas[0]!.linhas[0]!.pago).toBeNull();
  });

  test('parcela com número errado ou sem número continua sendo um parcelamento só', () => {
    // Setembro sem número, novembro repetiu o 17: vale a numeração de dezembro (19/60).
    const descricoes = ['CARRO', 'CARRO 17/60', 'CARRO 17/60', 'CARRO 19/60'];
    const { itens, item, gerar } = importar(MESES.map((m, i) => aba(m, [[descricoes[i]!, 2575.36, 19]])));
    expect(itens).toHaveLength(1);
    expect(item('Carro')[0]).toMatchObject({ tipo: 'parcelado', parcela: { inicial: 16, total: 60 }, desde: '2026-09-01', parou: null, continua: true });
    const { conf, v } = gerar(itens);
    expect(conf.every((c) => c.bate)).toBe(true);
    // Um só no mês que vem, com a numeração certa.
    expect(doMes(v, '2027-01-01', 'Carro').map((x) => [x.l.parcelaNumero, x.valor])).toEqual([[20, 2575_36]]);
  });

  test('a mesma descrição duas vezes no mês são duas compras', () => {
    const { item } = importar([aba('DEZEMBRO', [['PEÇAS 2/5', 17.98], ['PEÇAS 2/5', 113]])]);
    expect(item('Peças').map((i) => i.linhas.map((l) => l.valor))).toEqual([[17_98], [113_00]]);
  });

  test('o que some da planilha para ali, a menos que você diga que continua', () => {
    const linhas = [[['EMPRESTIMO X 1/12', 500, 6]], [['EMPRESTIMO X 2/12', 500, 6]], [], [['ALUGUEL', 2000, 26]]] as Celula[][][];
    const { itens, item, gerar } = importar(MESES.map((m, i) => aba(m, [['ALUGUEL', 2000, 26], ...linhas[i]!])));
    const x = item('Emprestimo X')[0]!;
    expect(x).toMatchObject({ parou: '2026-10-01', continua: false, parcela: { inicial: 1, total: 12 } });

    const parado = gerar(itens);
    expect(parado.conf.every((c) => c.bate)).toBe(true);
    // Nada em aberto: novembro e dezembro não viram atraso, e não há parcela futura.
    expect(parado.v.lancamentos.filter((l) => l.l.descricao.startsWith('Emprestimo X')).map((l) => l.l.competencia)).toEqual(['2026-09-01', '2026-10-01']);

    const seguindo = gerar(itens.map((i) => (i === x ? { ...i, continua: true } : i)));
    expect(seguindo.conf.every((c) => c.bate)).toBe(true);
    expect(doMes(seguindo.v, '2026-12-01', 'Emprestimo X')).toHaveLength(0);
    expect(doMes(seguindo.v, '2027-01-01', 'Emprestimo X').map((l) => l.l.parcelaNumero)).toEqual([5]);
  });

  test('compras do cartão detalhadas num bloco ao lado entram como compras', () => {
    const { itens, item, gerar } = importar([aba('DEZEMBRO', [
      ['ALUGUEL', 2000, 26, null, null, null, null, null, null, 'CARTÃO LOJA', 'VALOR'],
      ['CARTAO LOJA', 150, 3, null, null, null, null, null, null, 'TV 2/10', 100],
      [null, null, null, null, null, null, null, null, null, 'MERCADO', 50],
      [null, null, null, null, null, null, null, null, null, null, 150],
    ], [['1,1', 'K4'], ['3,10', 'SUM(K2:K3)']])]);
    expect(item('Cartao Loja')[0]!.linhas[0]!.detalhe!.map((d) => d.descricao)).toEqual(['TV 2/10', 'MERCADO']);
    const { conf, v, d } = gerar(itens);
    expect(conf.every((c) => c.bate)).toBe(true);
    expect([...d.compras.values()].map((c) => [c.descricao, c.parcelas, c.parcelaInicial, c.primeiraFatura])).toEqual([
      ['TV', 10, 2, '2026-12-01'], ['Mercado', 1, 1, '2026-12-01'],
    ]);
    // A fatura de janeiro já tem a parcela 3 da TV.
    expect(v.lancamentos.filter((x) => x.fatura && x.l.competencia === '2027-01-01').map((x) => x.valor)).toEqual([100_00]);
  });
});
