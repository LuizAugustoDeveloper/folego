import { router, useLocalSearchParams } from 'expo-router';
import { ChevronRight, CreditCard, ListOrdered, Pencil, Trash2, Undo2 } from '../../ui/icones';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFolego, useGravar, useValor, useVisao } from '../../contexto';
import { desfazerPagamento, editar, excluir, registrarPagamento, type Alcance, type Edicao } from '../../dominio/acoes';
import { contaParaPagar, type LancamentoVisto } from '../../dominio/consultas';
import { dataCurta, dataFalada, somarDias } from '../../dominio/datas';
import { reais } from '../../dominio/dinheiro';
import { CampoData } from '../../ui/CampoData';
import { Botao, BotaoIcone, Campo, CampoValor, Cartao, IconeCategoria, Interruptor, Opcoes, Tela, Texto, Vazio, fechar } from '../../ui/kit';
import { nomeSituacao, tituloDe } from '../../ui/Linha';

export default function Detalhe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { porId } = useVisao();
  const v = porId.get(id);
  const [modo, setModo] = useState<'ver' | 'pagar' | 'editar' | 'excluir'>('ver');
  if (!v) return <Tela titulo="Lançamento" voltar><Vazio titulo="Não está mais aqui" texto="Este lançamento foi excluído." /></Tela>;
  const ver = () => setModo('ver');
  return (
    <Tela titulo={tituloDe(v)} voltar acao={modo === 'ver' && <BotaoIcone icone={Pencil} rotulo="Editar" onPress={() => setModo('editar')} />}>
      {modo === 'ver' && <Ver v={v} pagar={() => setModo('pagar')} excluir={() => setModo('excluir')} informar={() => setModo('editar')} />}
      {modo === 'pagar' && <Pagar v={v} pronto={ver} />}
      {modo === 'editar' && <Editar v={v} pronto={ver} />}
      {modo === 'excluir' && <Excluir v={v} desistir={ver} />}
    </Tela>
  );
}

function Ver({ v, pagar, excluir: aoExcluir, informar }: { v: LancamentoVisto; pagar: () => void; excluir: () => void; informar: () => void }) {
  const { cores, hoje } = useFolego();
  const visao = useVisao();
  const valor = useValor();
  const gravar = useGravar();
  const entrada = v.l.natureza === 'receber';
  const adiar = (dias: number) => {
    const novo = { ...v.l, vencimento: somarDias(v.l.vencimento < hoje ? hoje : v.l.vencimento, dias) };
    void gravar(editar(visao, v, novo, 'so-esta'), `Agora é ${dataFalada(novo.vencimento, hoje).toLowerCase()}.`, editar(visao, v, v.l, 'so-esta'));
  };
  return (
    <>
      <Cartao style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Texto tipo="grande" ajustar centro>{valor.cheio(v.situacao === 'pago' ? v.feito : v.valor)}</Texto>
        <Texto tipo="forte" tom={v.situacao === 'atrasado' ? 'vermelho' : v.situacao === 'pago' ? 'verde' : 'apoio'}>{nomeSituacao(v)}</Texto>
        <Texto tom="apoio">{entrada ? 'Entra' : 'Vence'}: {dataFalada(v.l.vencimento, hoje)}</Texto>
        {v.feito > 0 && v.restante > 0 && <Texto tipo="forte" centro>{entrada ? 'Faltou receber' : 'Falta pagar'} {valor.cheio(v.restante)}</Texto>}
      </Cartao>

      {v.restante > 0 && (
        <>
          <Botao titulo={entrada ? 'Registrar recebimento' : 'Registrar pagamento'} onPress={pagar} />
          {v.fatura && !v.fatura.informado && (
            <Botao tipo="suave" titulo="Informar o valor do app do banco" onPress={() => informar()} />
          )}
          {!v.l.confirmado && !v.fatura && (
            <Botao tipo="suave" titulo={entrada ? 'Cliente confirmou' : 'O valor é este mesmo'}
              onPress={() => void gravar(editar(visao, v, { ...v.l, confirmado: true }, 'so-esta'), 'Confirmado.', editar(visao, v, v.l, 'so-esta'))} />
          )}
          <View style={{ gap: 8 }}>
            <Texto tipo="forte">{v.l.vencimento < hoje ? 'Dar nova data' : 'Adiar'}</Texto>
            <Opcoes rotulo="Adiar" valor={null} onChange={(d) => adiar(Number(d))} opcoes={[{ valor: '3', titulo: '+3 dias' }, { valor: '7', titulo: '+7 dias' }, { valor: '15', titulo: '+15 dias' }]} />
          </View>
        </>
      )}

      <Cartao>
        {v.categoria && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <IconeCategoria icone={v.categoria.icone} cor={v.categoria.cor} />
            <Texto>{v.categoria.nome}</Texto>
          </View>
        )}
        {v.fonte && <Texto>Cliente: {v.fonte.nome}</Texto>}
        {v.fatura ? (
          <Pressable role="link" onPress={() => router.push({ pathname: '/cartao/[id]', params: { id: v.fatura!.cartao.id, mes: v.l.competencia } })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
            <CreditCard size={24} color={cores.marca} />
            <View style={{ flex: 1 }}>
              <Texto>{v.fatura.parcelas.length === 0 ? 'Nenhuma compra lançada' : v.fatura.parcelas.length === 1 ? '1 compra nesta fatura' : `${v.fatura.parcelas.length} compras nesta fatura`}</Texto>
              <Texto tipo="apoio">
                {v.fatura.informado ? `Valor informado · compras somam ${valor.cheio(v.fatura.detalhado)}` : 'Valor = soma das compras'} · {v.fatura.fechada ? 'fechou' : 'fecha'} {dataCurta(v.fatura.fechaEm).slice(0, 5)}
              </Texto>
              {v.fatura.naoDetalhado > 0 && <Texto tipo="apoio">Não detalhado: {valor.cheio(v.fatura.naoDetalhado)}</Texto>}
            </View>
            <ChevronRight size={20} color={cores.apoio} />
          </Pressable>
        ) : v.serie ? (
          <Pressable role="link" onPress={() => router.push(`/serie/${v.serie!.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
            <ListOrdered size={24} color={cores.marca} />
            <Texto style={{ flex: 1 }}>{v.serie.tipo === 'parcelada' ? `Parcela ${v.l.parcelaNumero} de ${v.serie.totalParcelas}` : 'Repete todo mês'}</Texto>
            <ChevronRight size={20} color={cores.apoio} />
          </Pressable>
        ) : <Texto tom="apoio">Lançamento único</Texto>}
      </Cartao>

      {v.movimentos.length > 0 && (
        <Cartao>
          <Texto tipo="secao" titulo>{entrada ? 'Recebimentos' : 'Pagamentos'}</Texto>
          {v.movimentos.map((m) => (
            <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Texto tipo="forte">{valor.cheio(Math.abs(m.valor))}</Texto>
                <Texto tipo="apoio">{dataFalada(m.data, hoje)} · {visao.contas.find((c) => c.conta.id === m.contaId)?.conta.nome ?? 'Conta excluída'}</Texto>
              </View>
              <BotaoIcone icone={Undo2} rotulo={`Desfazer ${reais(Math.abs(m.valor))}`} onPress={() => void gravar(desfazerPagamento(v, m), 'Desfeito.')} />
            </View>
          ))}
        </Cartao>
      )}
      <Botao tipo="texto" icone={Trash2} titulo="Excluir" onPress={aoExcluir} />
    </>
  );
}

function Pagar({ v, pronto }: { v: LancamentoVisto; pronto: () => void }) {
  const visao = useVisao();
  const gravar = useGravar();
  const entrada = v.l.natureza === 'receber';
  const contas = visao.contas.filter((c) => c.conta.tipo !== 'reserva');
  const [valor, setValor] = useState(v.restante);
  const [data, setData] = useState(visao.hoje);
  const [contaId, setContaId] = useState(contaParaPagar(visao, v)?.id ?? null);
  // Conta paga por menos costuma ser desconto; receita menor costuma ser recebimento parcial.
  const [quitar, setQuitar] = useState(!entrada);
  if (!contaId) return <Vazio titulo="Falta uma conta" texto="Cadastre a conta do banco primeiro." acao={<Botao titulo="Cadastrar conta" onPress={() => router.push('/contas')} />} />;
  const salvar = async () => {
    const p = registrarPagamento(v, { contaId, valor, data, quitar });
    if (await gravar(p.alteracoes, entrada ? 'Recebimento registrado.' : 'Pagamento registrado.', p.desfazer)) pronto();
  };
  return (
    <>
      <CampoValor grande autoFocus rotulo={entrada ? 'Quanto entrou' : 'Quanto foi pago'} valor={valor} onChange={setValor} />
      <CampoData rotulo="Quando" valor={data} onChange={setData} ate={visao.hoje} />
      {contas.length > 1 && (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">{entrada ? 'Entrou em' : 'Saiu de'}</Texto>
          <Opcoes rotulo="Conta" valor={contaId} onChange={setContaId} opcoes={contas.map((c) => ({ valor: c.conta.id, titulo: c.conta.nome }))} />
        </View>
      )}
      {valor > 0 && valor < v.restante && (
        <Interruptor
          titulo={entrada ? 'Encerrar assim mesmo' : 'Está quitada'} valor={quitar} onChange={setQuitar}
          dica={quitar ? `A diferença de ${reais(v.restante - valor)} não fica em aberto` : `Fica em aberto: ${reais(v.restante - valor)}`}
        />
      )}
      <Botao titulo="Salvar" desligado={!valor} onPress={() => void salvar()} />
      <Botao tipo="texto" titulo="Cancelar" onPress={pronto} />
    </>
  );
}

const ALCANCES: { valor: Alcance; titulo: string }[] = [{ valor: 'so-esta', titulo: 'Só esta' }, { valor: 'proximas', titulo: 'Esta e as próximas' }];

function Editar({ v, pronto }: { v: LancamentoVisto; pronto: () => void }) {
  const visao = useVisao();
  const gravar = useGravar();
  const [e, setE] = useState<Edicao>({
    descricao: v.l.descricao, valorPrevisto: v.l.valorPrevisto, vencimento: v.l.vencimento, confirmado: v.l.confirmado,
    categoriaId: v.l.categoriaId, fonteId: v.l.fonteId,
  });
  const [alcance, setAlcance] = useState<Alcance>('so-esta');
  const mudar = (p: Partial<Edicao>) => setE({ ...e, ...p });
  const entrada = v.l.natureza === 'receber';
  const fatura = v.fatura;
  const salvar = async () => {
    const final = { ...e, descricao: e.descricao.trim(), ...(fatura ? { confirmado: e.valorPrevisto > 0 } : {}) };
    if (await gravar(editar(visao, v, final, alcance), 'Alterações salvas.')) pronto();
  };
  return (
    <>
      <CampoValor
        rotulo={fatura ? 'Valor da fatura no app do banco' : 'Valor'} valor={e.valorPrevisto} onChange={(valorPrevisto) => mudar({ valorPrevisto })}
        {...(fatura ? { dica: `Deixe em R$ 0,00 para usar a soma das compras (${reais(fatura.detalhado)}).` } : {})}
      />
      <Campo rotulo="Descrição" value={e.descricao} onChangeText={(descricao) => mudar({ descricao })} maxLength={200} />
      <CampoData rotulo={entrada ? 'Entra em' : 'Vence em'} valor={e.vencimento} onChange={(vencimento) => mudar({ vencimento })} />
      {!fatura && <Interruptor titulo={entrada ? 'Já está confirmado' : 'O valor é certo'} valor={e.confirmado} onChange={(confirmado) => mudar({ confirmado })} />}
      {entrada ? visao.fontes.length > 0 && (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">Cliente</Texto>
          <Opcoes rotulo="Cliente" valor={e.fonteId} onChange={(id) => mudar({ fonteId: id === e.fonteId ? null : id })} opcoes={visao.fontes.map((f) => ({ valor: f.id, titulo: f.nome }))} />
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">Categoria</Texto>
          <Opcoes rotulo="Categoria" valor={e.categoriaId} onChange={(id) => mudar({ categoriaId: id === e.categoriaId ? null : id })}
            opcoes={visao.categorias.map((c) => ({ valor: c.id, titulo: c.nome, icone: <IconeCategoria icone={c.icone} cor={c.cor} tamanho={26} /> }))} />
        </View>
      )}
      {v.serie && (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">Mudar</Texto>
          <Opcoes rotulo="Alcance" valor={alcance} onChange={setAlcance} opcoes={ALCANCES} />
        </View>
      )}
      <Botao titulo="Salvar" desligado={(!e.valorPrevisto && !fatura) || !e.descricao.trim()} onPress={() => void salvar()} />
      <Botao tipo="texto" titulo="Cancelar" onPress={pronto} />
    </>
  );
}

function Excluir({ v, desistir }: { v: LancamentoVisto; desistir: () => void }) {
  const visao = useVisao();
  const gravar = useGravar();
  const [alcance, setAlcance] = useState<Alcance>('so-esta');
  const salvar = async () => {
    const a = excluir(visao, v, alcance);
    // Fecha antes: a tela perde o assunto assim que o lançamento some.
    fechar();
    await gravar(a, `${tituloDe(v)} excluído.`, alcance === 'so-esta'
      ? a.map((x) => ({ ...x, dados: { ...x.dados, excluido: false } }) as typeof x) : undefined);
  };
  if (v.fatura && v.fatura.parcelas.length > 0) {
    return (
      <Cartao>
        <Texto tipo="secao">Esta fatura tem compras</Texto>
        <Texto>Ela some sozinha quando as compras saem. Para tirar uma compra, abra o cartão e toque nela.</Texto>
        <Botao titulo="Ver as compras" onPress={() => router.push({ pathname: '/cartao/[id]', params: { id: v.fatura!.cartao.id, mes: v.l.competencia } })} />
        <Botao tipo="texto" titulo="Voltar" onPress={desistir} />
      </Cartao>
    );
  }
  return (
    <Cartao>
      <Texto tipo="secao">Excluir {tituloDe(v)}?</Texto>
      {v.movimentos.length > 0 && <Texto>{v.l.natureza === 'pagar' ? 'O pagamento registrado' : 'O recebimento registrado'} sai junto e o saldo da conta é recalculado.</Texto>}
      {v.serie && <Opcoes rotulo="Alcance" valor={alcance} onChange={setAlcance} opcoes={ALCANCES} />}
      {alcance === 'proximas' && <Texto tipo="apoio">O que já foi pago ou recebido em outros meses continua no histórico.</Texto>}
      <Botao tipo="perigo" titulo="Excluir" onPress={() => void salvar()} />
      <Botao tipo="texto" titulo="Manter" onPress={desistir} />
    </Cartao>
  );
}
