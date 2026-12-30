import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useEstado, useFolego, useGravar, useValor, useVisao } from '../../contexto';
import { editarCompra, excluirCompra, faturaDaCompra, parcelasDe, venceEm } from '../../dominio/cartoes';
import { dataCurta, mesFalado, somarMeses } from '../../dominio/datas';
import { novoId } from '../../dominio/ids';
import type { Compra } from '../../dominio/tipos';
import { ChevronLeft, ChevronRight, Trash2 } from '../../ui/icones';
import { CampoData } from '../../ui/CampoData';
import { CampoFoto } from '../../ui/Comprovante';
import { Botao, BotaoIcone, Campo, CampoValor, Cartao, IconeCategoria, Opcoes, Tela, Texto, Vazio, fechar } from '../../ui/kit';

export default function TelaCompra() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const visao = useVisao();
  const compra = visao.compras.find((c) => c.id === id);
  if (!compra) return <Tela titulo="Compra" voltar><Vazio titulo="Não está mais aqui" texto="Esta compra foi excluída." /></Tela>;
  return <Tela titulo={compra.descricao} voltar><Editar compra={compra} /></Tela>;
}

function Editar({ compra }: { compra: Compra }) {
  const { hoje } = useFolego();
  const { dados } = useEstado();
  const visao = useVisao();
  const valor = useValor();
  const gravar = useGravar();
  const [c, setC] = useState(compra);
  const [parcelasTexto, setParcelasTexto] = useState(String(compra.parcelas));
  const [excluindo, setExcluindo] = useState(false);
  const [foto, setFoto] = useState<string | null>(null);
  const cartoes = visao.cartoes.filter((x) => !x.cartao.arquivado || x.cartao.id === compra.cartaoId);
  const cartao = visao.cartoes.find((x) => x.cartao.id === c.cartaoId)?.cartao;
  const parcelas = Number(parcelasTexto);
  const ok = c.descricao.trim() !== '' && c.valorTotal >= Math.max(1, parcelas) && parcelas >= 1 && parcelas <= 120 && c.parcelaInicial <= parcelas;

  // Data ou cartão mudou: a fatura volta a ser a do calendário do cartão. As setas permitem acertar à mão.
  const mudar = (p: Partial<Compra>) => {
    const novo = { ...c, ...p };
    const alvo = visao.cartoes.find((x) => x.cartao.id === novo.cartaoId)?.cartao;
    if (alvo && (p.data || p.cartaoId)) novo.primeiraFatura = faturaDaCompra(alvo, novo.data);
    setC(novo);
  };

  const salvar = async () => {
    if (!ok) return;
    const comprovante = foto ? { id: novoId(), imagem: foto } : null;
    const final = { ...c, ...(comprovante ? { comprovanteId: comprovante.id } : {}), descricao: c.descricao.trim(), parcelas, parcelaInicial: Math.min(c.parcelaInicial, parcelas) };
    if (await gravar(editarCompra(dados, final), 'Compra salva.', undefined, comprovante)) fechar();
  };

  if (excluindo) {
    return (
      <Cartao>
        <Texto tipo="secao">Excluir {compra.descricao}?</Texto>
        <Texto>{compra.parcelas > 1 ? 'Todas as parcelas saem das faturas.' : 'Ela sai da fatura.'} Faturas já pagas continuam com o pagamento registrado.</Texto>
        <Botao tipo="perigo" titulo="Excluir" onPress={() => {
          fechar();
          void gravar(excluirCompra(compra), `${compra.descricao} excluída.`, [{ tabela: 'compras', op: 'gravar', dados: compra }]);
        }} />
        <Botao tipo="texto" titulo="Manter" onPress={() => setExcluindo(false)} />
      </Cartao>
    );
  }

  const lista = ok ? parcelasDe({ ...c, parcelas, parcelaInicial: Math.min(c.parcelaInicial, parcelas) }) : [];
  return (
    <>
      <CampoValor rotulo="Valor total da compra" valor={c.valorTotal} onChange={(valorTotal) => setC({ ...c, valorTotal })} />
      <Campo rotulo="Descrição" value={c.descricao} onChangeText={(descricao) => setC({ ...c, descricao })} maxLength={200} />
      <CampoFoto nova={foto} guardada={c.comprovanteId ?? null} onNova={setFoto} onTirar={() => { setFoto(null); setC({ ...c, comprovanteId: null }); }} />
      <CampoData rotulo="Data da compra" valor={c.data} onChange={(data) => mudar({ data })} />
      {cartoes.length > 1 && (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">Cartão</Texto>
          <Opcoes rotulo="Cartão" valor={c.cartaoId} onChange={(cartaoId) => mudar({ cartaoId })} opcoes={cartoes.map((x) => ({ valor: x.cartao.id, titulo: x.cartao.nome }))} />
        </View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Campo rotulo="Parcelas" inputMode="numeric" maxLength={3} value={parcelasTexto} onChangeText={(t) => setParcelasTexto(t.replace(/\D/g, ''))}
            erro={parcelas >= 1 && parcelas <= 120 ? null : 'De 1 a 120.'} />
        </View>
        {parcelas > 1 && (
          <View style={{ flex: 1, minWidth: 140 }}>
            <Campo rotulo="Começa na parcela" inputMode="numeric" maxLength={3} value={String(c.parcelaInicial)}
              onChangeText={(t) => setC({ ...c, parcelaInicial: Math.max(1, Number(t.replace(/\D/g, '')) || 1) })}
              dica="Para compra que já vinha sendo paga" />
          </View>
        )}
      </View>
      {cartao && (
        <Cartao>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BotaoIcone icone={ChevronLeft} rotulo="Fatura anterior" onPress={() => setC({ ...c, primeiraFatura: somarMeses(c.primeiraFatura, -1) })} />
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Texto tipo="apoio">{parcelas > 1 ? `Parcela ${Math.min(c.parcelaInicial, parcelas)} cai na fatura de` : 'Cai na fatura de'}</Texto>
              <Texto tipo="forte" centro>{mesFalado(c.primeiraFatura, hoje)} · vence {dataCurta(venceEm(cartao, c.primeiraFatura)).slice(0, 5)}</Texto>
            </View>
            <BotaoIcone icone={ChevronRight} rotulo="Próxima fatura" onPress={() => setC({ ...c, primeiraFatura: somarMeses(c.primeiraFatura, 1) })} />
          </View>
          {lista.length > 1 && (
            <Texto tipo="apoio" centro>{lista.length} × {valor.cheio(lista[lista.length - 1]!.valor)}, até {mesFalado(lista[lista.length - 1]!.fatura, hoje).toLowerCase()}</Texto>
          )}
        </Cartao>
      )}
      <View style={{ gap: 8 }}>
        <Texto tipo="forte">Categoria</Texto>
        <Opcoes rotulo="Categoria" valor={c.categoriaId} onChange={(id) => setC({ ...c, categoriaId: id === c.categoriaId ? null : id })}
          opcoes={visao.categorias.map((x) => ({ valor: x.id, titulo: x.nome, icone: <IconeCategoria icone={x.icone} cor={x.cor} tamanho={26} /> }))} />
      </View>
      <Botao titulo="Salvar" desligado={!ok} onPress={() => void salvar()} />
      {cartao && <Botao tipo="suave" titulo={`Ver faturas do ${cartao.nome}`} onPress={() => router.push({ pathname: '/cartao/[id]', params: { id: cartao.id, mes: c.primeiraFatura } })} />}
      <Botao tipo="texto" icone={Trash2} titulo="Excluir compra" onPress={() => setExcluindo(true)} />
    </>
  );
}
