import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useEstado, useFolego, useGravar, useValor, useVisao } from '../contexto';
import { escolherPlanilha } from '../dados/arquivo';
import { dataCurta, mesFalado, somarMeses } from '../dominio/datas';
import {
  conferirImportacao, desfazerImportacao, diaDoItem, diferencaDoTotal, gerarImportacao, hashArquivo, lerAbas, montarItens, parcelaNoMes, parcelasDepois, somaContas,
  type AbaLida, type ItemImportacao, type TipoItem,
} from '../dominio/importacao';
import { semAcento } from '../dominio/consultas';
import type { Importacao } from '../dominio/tipos';
import { lerXlsx, PlanilhaInvalida } from '../dominio/xlsx';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleAlert, CircleCheck, FileSpreadsheet, Undo2 } from '../ui/icones';
import { Botao, BotaoIcone, Caixinha, Campo, Cartao, IconeCategoria, Opcoes, Tela, Texto } from '../ui/kit';

type Etapa =
  | { fase: 'escolher'; erro?: string }
  | { fase: 'revisar'; nome: string; hash: string; abas: AbaLida[]; itens: ItemImportacao[] }
  | { fase: 'feito'; importacaoId: string; abas: AbaLida[]; itens: ItemImportacao[] };

export default function Importar() {
  const [etapa, setEtapa] = useState<Etapa>({ fase: 'escolher' });
  if (etapa.fase === 'revisar') return <Revisar etapa={etapa} voltar={() => setEtapa({ fase: 'escolher' })} feito={(e) => setEtapa(e)} />;
  if (etapa.fase === 'feito') return <Feito etapa={etapa} />;
  return <Escolher erro={etapa.erro} lida={(e) => setEtapa(e)} />;
}

// ---------- 1. escolher ----------

function Escolher({ erro, lida }: { erro?: string | undefined; lida: (e: Etapa) => void }) {
  const { cores, hoje } = useFolego();
  const { dados } = useEstado();
  const visao = useVisao();
  const [lendo, setLendo] = useState(false);
  const [desfazendo, setDesfazendo] = useState<Importacao | null>(null);

  const escolher = async () => {
    setLendo(true);
    try {
      const arquivo = await escolherPlanilha();
      if (!arquivo) return;
      const abas = lerAbas(lerXlsx(arquivo.bytes), hoje);
      if (!abas.some((a) => a.linhas.length)) {
        lida({ fase: 'escolher', erro: 'Não achei contas nesta planilha. Confira se a descrição está na coluna A e o valor na coluna B.' });
        return;
      }
      lida({ fase: 'revisar', nome: arquivo.nome, hash: hashArquivo(arquivo.bytes), abas, itens: montarItens(abas, dados) });
    } catch (e) {
      lida({ fase: 'escolher', erro: e instanceof PlanilhaInvalida ? e.message : 'Não consegui ler este arquivo. Ele abre no Excel?' });
    } finally {
      setLendo(false);
    }
  };

  return (
    <Tela titulo="Importar planilha" voltar>
      <Cartao>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <FileSpreadsheet size={28} color={cores.marca} />
          <Texto tipo="secao" style={{ flex: 1 }}>Traga suas contas do Excel</Texto>
        </View>
        <Texto>Uma aba por mês, com:</Texto>
        <Texto tom="apoio">A: descrição · B: valor · C: dia do vencimento · D: pago (SIM ou NÃO), se tiver</Texto>
        <Texto tom="apoio">"Carro 19/60" vira um parcelamento, o que se repete nas abas vira conta de todo mês, e "Cartão" vira cartão. Você confere tudo antes de entrar.</Texto>
        <Texto tom="apoio">Se a aba lista as compras de um cartão num bloco ao lado ("CARTÃO X" e "VALOR"), elas entram como compras desse cartão.</Texto>
        <Texto tipo="apoio">A planilha é lida aqui mesmo e não é enviada para lugar nenhum.</Texto>
      </Cartao>
      {erro && <Cartao tom="amareloSuave"><Texto>{erro}</Texto></Cartao>}
      <Botao titulo="Escolher planilha (.xlsx)" ocupado={lendo} onPress={() => void escolher()} />

      {visao.importacoes.length > 0 && (
        <Cartao>
          <Texto tipo="secao" titulo>Importações feitas</Texto>
          {visao.importacoes.map((i) => (
            <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Texto tipo="forte">{i.arquivoNome}</Texto>
                <Texto tipo="apoio">{dataCurta(i.importadaEm)} · {i.itens} {i.itens === 1 ? 'item' : 'itens'}</Texto>
              </View>
              <BotaoIcone icone={Undo2} rotulo={`Desfazer importação de ${i.arquivoNome}`} onPress={() => setDesfazendo(i)} />
            </View>
          ))}
        </Cartao>
      )}
      {desfazendo && <Desfazer importacao={desfazendo} fim={() => setDesfazendo(null)} />}
      {visao.importacoes.length === 0 && dados.importacoes.size === 0 && <Texto tipo="apoio" centro>Também dá para lançar tudo à mão pelo botão +.</Texto>}
    </Tela>
  );
}

function Desfazer({ importacao, fim }: { importacao: Importacao; fim: () => void }) {
  const { dados } = useEstado();
  const gravar = useGravar();
  const d = desfazerImportacao(dados, importacao.id);
  const contas = d.alteracoes.filter((a) => a.tabela === 'lancamentos').length;
  return (
    <Cartao tom="vermelhoSuave">
      <Texto tipo="secao">Desfazer {importacao.arquivoNome}?</Texto>
      <Texto>Saem {contas} {contas === 1 ? 'lançamento' : 'lançamentos'} e o que foi criado com eles.</Texto>
      {d.pagamentos > 0 && <Texto tipo="forte">{d.pagamentos === 1 ? 'Um pagamento registrado' : `${d.pagamentos} pagamentos registrados`} depois também sai, e o saldo é recalculado.</Texto>}
      {d.compras > 0 && <Texto tipo="forte">{d.compras === 1 ? 'Uma compra lançada' : `${d.compras} compras lançadas`} nos cartões importados também sai.</Texto>}
      <Botao tipo="perigo" titulo="Desfazer importação" onPress={() => { void gravar(d.alteracoes, 'Importação desfeita.').then(fim); }} />
      <Botao tipo="texto" titulo="Manter" onPress={fim} />
    </Cartao>
  );
}

// ---------- 2. revisar ----------

const TITULOS: Record<TipoItem, string> = {
  parcelado: 'Parcelados', 'todo-mes': 'Todo mês', cartao: 'Cartões', 'uma-vez': 'Uma vez', ignorar: 'Deixados de fora',
};

/** Ao mudar abas, as escolhas feitas nos itens que continuam existindo são mantidas. */
function remontar(abas: AbaLida[], antes: ItemImportacao[], dados: Parameters<typeof montarItens>[1]): ItemImportacao[] {
  const editados = new Map(antes.map((i) => [i.chave, i]));
  return montarItens(abas, dados).map((i) => {
    const e = editados.get(i.chave);
    if (!e) return i;
    return {
      ...i, tipo: e.tipo === 'parcelado' && !i.parcela ? i.tipo : e.tipo, natureza: e.natureza, categoriaId: e.categoriaId, descricao: e.descricao,
      // A escolha "continua" só vale enquanto o item para no mesmo mês.
      continua: e.parou === i.parou ? e.continua : i.continua,
    };
  });
}

function Revisar({ etapa, voltar, feito }: { etapa: Extract<Etapa, { fase: 'revisar' }>; voltar: () => void; feito: (e: Etapa) => void }) {
  const { hoje } = useFolego();
  const { dados } = useEstado();
  const visao = useVisao();
  const valor = useValor();
  const gravar = useGravar();
  const [abas, setAbas] = useState(etapa.abas);
  const [itens, setItens] = useState(etapa.itens);
  const [aberto, setAberto] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const repetida = visao.importacoes.find((i) => i.arquivoHash === etapa.hash);
  const usados = itens.filter((i) => i.tipo !== 'ignorar');
  const linhas = abas.filter((a) => a.usar).reduce((s, a) => s + a.linhas.length, 0);

  const mudarAba = (indice: number, p: Partial<AbaLida>) => {
    const novas = abas.map((a) => (a.indice === indice ? { ...a, ...p } : a));
    setAbas(novas);
    setItens(remontar(novas, itens, dados));
  };
  const mudarItem = (chave: string, p: Partial<ItemImportacao>) => setItens(itens.map((i) => (i.chave === chave ? { ...i, ...p } : i)));

  const importar = async () => {
    setSalvando(true);
    const { importacaoId, alteracoes } = gerarImportacao({ arquivoNome: etapa.nome, arquivoHash: etapa.hash, abas, itens, dados, hoje });
    const ok = await gravar(alteracoes, `${usados.length} ${usados.length === 1 ? 'item importado' : 'itens importados'}.`);
    setSalvando(false);
    if (ok) feito({ fase: 'feito', importacaoId, abas, itens });
  };

  const meses = new Set(abas.filter((a) => a.usar && a.mes).map((a) => a.mes));
  const repetidos = abas.filter((a) => a.usar && a.mes && abas.some((b) => b !== a && b.usar && b.mes === a.mes));
  return (
    <Tela titulo="Conferir antes de importar" voltar
      rodape={<Botao titulo={`Importar ${usados.length} ${usados.length === 1 ? 'item' : 'itens'}`} ocupado={salvando} desligado={!usados.length || repetidos.length > 0} onPress={() => void importar()} />}>
      <Cartao>
        <Texto tipo="forte">{etapa.nome}</Texto>
        <Texto tom="apoio">{linhas} linhas em {meses.size} {meses.size === 1 ? 'mês' : 'meses'}, agrupadas em {itens.length} itens. Toque em um item para mudar.</Texto>
      </Cartao>
      {repetida && (
        <Cartao tom="amareloSuave">
          <Texto tipo="forte">Esta planilha já foi importada em {dataCurta(repetida.importadaEm)}.</Texto>
          <Texto>Importar de novo duplica as contas. Se quiser refazer, desfaça a anterior em Importar planilha.</Texto>
          <Botao tipo="texto" titulo="Voltar" onPress={voltar} />
        </Cartao>
      )}

      <Cartao>
        <Texto tipo="secao" titulo>Abas</Texto>
        {abas.map((a) => {
          const dif = a.usar ? diferencaDoTotal(a, itens) : null;
          const semValor = a.ignoradas.filter((i) => i.motivo === 'sem-valor');
          return (
            <View key={a.indice} style={{ gap: 4 }}>
              <Caixinha titulo={a.nome} detalhe={a.linhas.length ? valor.cheio(somaContas(a, itens)) : 'vazia'} valor={a.usar}
                onChange={(usar) => mudarAba(a.indice, { usar: usar && a.mes !== null && a.linhas.length > 0 })} />
              {a.mes && a.linhas.length > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 36 }}>
                  <BotaoIcone icone={ChevronLeft} rotulo={`Mês anterior para ${a.nome}`} onPress={() => mudarAba(a.indice, { mes: somarMeses(a.mes!, -1) })} />
                  <Texto tipo="forte" style={{ minWidth: 150, textAlign: 'center' }}>{mesFalado(a.mes, '0000-00-00')}</Texto>
                  <BotaoIcone icone={ChevronRight} rotulo={`Próximo mês para ${a.nome}`} onPress={() => mudarAba(a.indice, { mes: somarMeses(a.mes!, 1) })} />
                </View>
              )}
              {!a.mes && a.linhas.length > 0 && <Texto tipo="apoio" style={{ marginLeft: 36 }}>Não reconheci o mês pelo nome da aba.</Texto>}
              {a.usar && <Texto tipo="apoio" style={{ marginLeft: 36 }}>{a.linhas.length} {a.linhas.length === 1 ? 'linha' : 'linhas'}{somaContas(a, itens) !== a.soma ? ` · mais ${valor.cheio(a.soma - somaContas(a, itens))} a receber` : ''}</Texto>}
              {dif !== null && (
                <Texto tipo="apoio" tom="amarelo" style={{ marginLeft: 36 }}>
                  A linha TOTAL da aba dá {valor.cheio(a.totalDaAba!)}, mas as contas somam {valor.cheio(somaContas(a, itens))}. Pode ser valor digitado como texto ou fórmula que não pega todas.
                  Vou importar cada linha; o total aqui é só para você conferir.
                </Texto>
              )}
              {a.usar && semValor.length > 0 && (
                <Texto tipo="apoio" style={{ marginLeft: 36 }}>Sem valor, ficaram de fora: {semValor.map((i) => `${i.descricao} (linha ${i.linha})`).join(', ')}.</Texto>
              )}
            </View>
          );
        })}
        {repetidos.length > 0 && <Texto tom="vermelho">Duas abas estão no mesmo mês. Ajuste o mês ou desmarque uma delas.</Texto>}
      </Cartao>

      {(Object.keys(TITULOS) as TipoItem[]).map((tipo) => {
        const doTipo = itens.filter((i) => i.tipo === tipo);
        if (!doTipo.length) return null;
        return (
          <Cartao key={tipo} style={{ gap: 0 }}>
            <Texto tipo="secao" titulo>{TITULOS[tipo]} ({doTipo.length})</Texto>
            {doTipo.map((i) => (
              <Item key={i.chave} i={i} aberto={aberto === i.chave} alternar={() => setAberto(aberto === i.chave ? null : i.chave)} mudar={(p) => mudarItem(i.chave, p)} />
            ))}
          </Cartao>
        );
      })}
    </Tela>
  );
}

const mesCurto = (mes: string, hoje: string) => mesFalado(mes, hoje).toLowerCase();

function resumoDo(i: ItemImportacao, hoje: string): string {
  const dia = diaDoItem(i);
  const primeira = i.linhas[0]!;
  const parou = i.parou && !i.continua ? i.parou : null;
  const compras = i.linhas.reduce((s, l) => s + (l.detalhe?.length ?? 0), 0);
  const parte = i.tipo === 'parcelado' && i.parcela
    ? parou ? `${i.parcela.inicial}/${i.parcela.total} até ${parcelaNoMes(i, parou)}/${i.parcela.total}, a última em ${mesCurto(parou, hoje)} · dia ${dia}`
      : `${i.parcela.inicial}/${i.parcela.total} até ${i.parcela.total}/${i.parcela.total} · dia ${dia}`
    : i.tipo === 'todo-mes' ? `todo mês, dia ${dia} · desde ${mesCurto(primeira.mes, hoje)}${parou ? ` até ${mesCurto(parou, hoje)}` : ''}`
    : i.tipo === 'cartao' ? `fatura vence dia ${dia}${compras ? ` · ${compras} ${compras === 1 ? 'compra detalhada' : 'compras detalhadas'}` : ''}`
    : i.linhas.length === 1 ? `${mesFalado(primeira.mes, hoje)}, dia ${primeira.dia ?? dia}` : `${i.linhas.length} lançamentos`;
  return `${i.natureza === 'receber' ? 'A receber · ' : ''}${parte}${i.semDia ? ' (sem dia na planilha)' : ''}`;
}

function Item({ i, aberto, alternar, mudar }: { i: ItemImportacao; aberto: boolean; alternar: () => void; mudar: (p: Partial<ItemImportacao>) => void }) {
  const { cores, hoje } = useFolego();
  const visao = useVisao();
  const valor = useValor();
  const categoria = visao.categorias.find((c) => c.id === i.categoriaId);
  const ultima = i.linhas[i.linhas.length - 1]!;
  const tipos: { valor: TipoItem; titulo: string }[] = [
    ...(i.parcela ? [{ valor: 'parcelado' as const, titulo: 'Parcelado' }] : []),
    { valor: 'todo-mes', titulo: 'Todo mês' }, { valor: 'uma-vez', titulo: 'Uma vez' },
    ...(i.natureza === 'pagar' ? [{ valor: 'cartao' as const, titulo: 'Fatura de cartão' }] : []),
    { valor: 'ignorar', titulo: 'Deixar de fora' },
  ];
  return (
    <View style={{ borderBottomWidth: 1, borderColor: cores.linha }}>
      <Pressable role="button" aria-expanded={aberto} aria-label={`${i.descricao}, ${valor.cheio(ultima.valor)}, ${resumoDo(i, hoje)}`} onPress={alternar}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
        {categoria ? <IconeCategoria icone={categoria.icone} cor={categoria.cor} tamanho={36} /> : <View style={{ width: 36 }} />}
        <View style={{ flex: 1 }}>
          <Texto tipo="forte" {...(i.tipo === 'ignorar' ? { tom: 'apoio' as const } : {})}>{i.descricao}</Texto>
          <Texto tipo="apoio">{resumoDo(i, hoje)}{categoria ? ` · ${categoria.nome}` : ''}</Texto>
        </View>
        <Texto tipo="forte" tom={i.natureza === 'receber' ? 'verde' : 'texto'}>{valor.cheio(ultima.valor)}</Texto>
        {aberto ? <ChevronUp size={20} color={cores.apoio} /> : <ChevronDown size={20} color={cores.apoio} />}
      </Pressable>
      {aberto && (
        <View style={{ gap: 12, paddingBottom: 16 }}>
          <Campo rotulo="Descrição" value={i.descricao} maxLength={200} onChangeText={(descricao) => mudar({ descricao })} />
          <Opcoes rotulo="Tipo" valor={i.tipo} onChange={(tipo) => mudar({ tipo })} opcoes={tipos} />
          <Opcoes rotulo="Natureza" valor={i.natureza}
            onChange={(natureza) => mudar({ natureza, ...(natureza === 'receber' ? { categoriaId: null, tipo: i.tipo === 'cartao' ? 'todo-mes' : i.tipo } : {}) })}
            opcoes={[{ valor: 'pagar', titulo: 'A pagar' }, { valor: 'receber', titulo: 'A receber' }]} />
          {i.natureza === 'pagar' && (
            <Opcoes rotulo="Categoria" valor={i.categoriaId} onChange={(id) => mudar({ categoriaId: id === i.categoriaId ? null : id })}
              opcoes={visao.categorias.map((c) => ({ valor: c.id, titulo: c.nome, icone: <IconeCategoria icone={c.icone} cor={c.cor} tamanho={26} /> }))} />
          )}
          {i.parou && (i.tipo === 'todo-mes' || (i.tipo === 'parcelado' && parcelasDepois(i) > 0)) && (
            <Caixinha
              titulo={i.tipo === 'parcelado' ? `Ainda estou pagando: lançar ${parcelasDepois(i) === 1 ? 'a parcela que falta' : `as ${parcelasDepois(i)} parcelas que faltam`}` : 'Continua nos próximos meses'}
              detalhe={`Não aparece na planilha depois de ${mesCurto(i.parou, hoje)}.`}
              valor={i.continua} onChange={(continua) => mudar({ continua })} />
          )}
          <Texto tipo="apoio">
            Na planilha: {i.linhas.map((l) => `${mesFalado(l.mes, hoje).slice(0, 3).toLowerCase()} ${valor.cheio(l.valor)}${l.pago === true ? ' (pago)' : l.pago === false ? ' (não pago)' : ''}`).join(' · ')}
          </Texto>
        </View>
      )}
    </View>
  );
}

// ---------- 3. conferir ----------

function Feito({ etapa }: { etapa: Extract<Etapa, { fase: 'feito' }> }) {
  const { cores, hoje } = useFolego();
  const visao = useVisao();
  const valor = useValor();
  const [desfazer, setDesfazer] = useState(false);
  const importacao = visao.importacoes.find((i) => i.id === etapa.importacaoId);
  const conf = conferirImportacao(visao.lancamentos, etapa.importacaoId, etapa.abas, etapa.itens);
  const tudo = conf.every((c) => c.bate);
  return (
    <Tela titulo="Importado" voltar>
      <Cartao tom={tudo ? 'marcaSuave' : 'amareloSuave'}>
        <Texto tipo="secao">{tudo ? 'Cada mês bate com a planilha.' : 'Algum mês não bateu. Veja abaixo.'}</Texto>
        <Texto>Confira com calma em Pagar; dá para mudar qualquer conta depois.</Texto>
      </Cartao>
      <Cartao>
        <Texto tipo="secao" titulo>Mês a mês</Texto>
        {conf.map((c) => (
          <View key={c.mes} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', minHeight: 48 }}>
            {c.bate ? <CircleCheck size={22} color={cores.verde} /> : <CircleAlert size={22} color={cores.amarelo} />}
            <View style={{ flex: 1 }}>
              <Texto tipo="forte">{mesFalado(c.mes, hoje)}{semAcento(c.nome) === semAcento(mesFalado(c.mes, hoje)) ? '' : ` (aba ${c.nome})`}</Texto>
              <Texto tipo="apoio">Contas na planilha {valor.cheio(c.contas)} · no Fôlego {valor.cheio(c.noFolego)}</Texto>
              {c.ignorado > 0 && <Texto tipo="apoio">{valor.cheio(c.ignorado)} você deixou de fora</Texto>}
              {c.aReceber > 0 && <Texto tipo="apoio">Também entrou {valor.cheio(c.aReceber)} a receber</Texto>}
            </View>
          </View>
        ))}
      </Cartao>
      <Botao titulo="Ver contas a pagar" onPress={() => router.replace('/pagar')} />
      {visao.cartoes.some((c) => c.cartao.importacaoId === etapa.importacaoId) && (
        <Botao tipo="suave" titulo="Acertar os cartões criados" onPress={() => router.push('/cartoes')} />
      )}
      {importacao && !desfazer && <Botao tipo="texto" icone={Undo2} titulo="Desfazer esta importação" onPress={() => setDesfazer(true)} />}
      {importacao && desfazer && <Desfazer importacao={importacao} fim={() => { setDesfazer(false); router.replace('/importar'); }} />}
    </Tela>
  );
}
