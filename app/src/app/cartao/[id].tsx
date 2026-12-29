import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useEstado, useFolego, useGravar, useValor, useVisao } from '../../contexto';
import { fechaEm, novoCartao, parcelasDe, salvarCartao, venceEm } from '../../dominio/cartoes';
import type { CartaoVisto } from '../../dominio/consultas';
import { dataCurta, mesFalado, somarMeses } from '../../dominio/datas';
import type { Cartao as TipoCartao } from '../../dominio/tipos';
import { Archive, ChevronLeft, ChevronRight, Pencil, Plus } from '../../ui/icones';
import { Barra, Botao, BotaoIcone, Campo, CampoValor, Cartao, Opcoes, Tela, Texto, Vazio, fechar } from '../../ui/kit';
import { nomeSituacao } from '../../ui/Linha';

export default function TelaCartao() {
  const { id, mes } = useLocalSearchParams<{ id: string; mes?: string }>();
  const visao = useVisao();
  const c = visao.cartoes.find((x) => x.cartao.id === id);
  const [editando, setEditando] = useState(false);
  if (id === 'novo') return <Tela titulo="Novo cartão" voltar><Formulario /></Tela>;
  if (!c) return <Tela titulo="Cartão" voltar><Vazio titulo="Não está mais aqui" texto="Este cartão foi excluído." /></Tela>;
  if (editando) return <Tela titulo={c.cartao.nome} voltar><Formulario c={c} pronto={() => setEditando(false)} /></Tela>;
  return (
    <Tela titulo={c.cartao.nome} voltar acao={<BotaoIcone icone={Pencil} rotulo="Editar cartão" onPress={() => setEditando(true)} />}>
      <Faturas c={c} inicial={/^\d{4}-\d{2}-01$/.test(mes ?? '') ? mes! : c.mesAtual} />
    </Tela>
  );
}

function Faturas({ c, inicial }: { c: CartaoVisto; inicial: string }) {
  const { cores, hoje } = useFolego();
  const visao = useVisao();
  const valor = useValor();
  const [mes, setMes] = useState(inicial);
  const f = c.faturas.find((x) => x.l.competencia === mes);
  // Fatura sem nada ainda não existe como conta; as datas vêm do cartão.
  const fecha = f?.fatura?.fechaEm ?? fechaEm(c.cartao, mes);
  const vence = f?.l.vencimento ?? venceEm(c.cartao, mes);
  const parcelas = f?.fatura?.parcelas ?? visao.compras
    .filter((x) => x.cartaoId === c.cartao.id)
    .flatMap(parcelasDe).filter((p) => p.fatura === mes);
  const aberta = mes === c.mesAtual;
  return (
    <>
      <Cartao>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <BotaoIcone icone={ChevronLeft} rotulo="Fatura anterior" onPress={() => setMes(somarMeses(mes, -1))} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Texto tipo="secao" centro>Fatura de {mesFalado(mes, hoje).toLowerCase()}</Texto>
            <Texto tipo="apoio" centro>{aberta ? 'Aberta' : fecha <= hoje ? 'Fechada' : 'Futura'} · fecha {dataCurta(fecha).slice(0, 5)} · vence {dataCurta(vence).slice(0, 5)}</Texto>
          </View>
          <BotaoIcone icone={ChevronRight} rotulo="Próxima fatura" onPress={() => setMes(somarMeses(mes, 1))} />
        </View>
        <View style={{ alignItems: 'center' }}>
          <Texto tipo="grande" ajustar centro>{valor.cheio(f?.valor ?? 0)}</Texto>
          {f && <Texto tipo="forte" tom={f.situacao === 'atrasado' ? 'vermelho' : f.situacao === 'pago' ? 'verde' : 'apoio'}>{nomeSituacao(f)}</Texto>}
          {f && f.feito > 0 && f.restante > 0 && <Texto tipo="apoio">Falta pagar {valor.cheio(f.restante)}</Texto>}
          {f?.fatura && f.fatura.informado > 0 && (
            <Texto tipo="apoio" centro>Valor informado. Compras lançadas: {valor.cheio(f.fatura.detalhado)}</Texto>
          )}
        </View>
        {f && <Botao titulo={f.restante > 0 ? 'Pagar ou informar o valor do banco' : 'Ver pagamento'} onPress={() => router.push(`/lancamento/${f.l.id}`)} />}
      </Cartao>

      <Cartao>
        <Texto tipo="secao" titulo>Compras nesta fatura</Texto>
        {parcelas.length === 0 && <Texto tom="apoio">Nenhuma compra lançada para esta fatura.</Texto>}
        {parcelas.map((p) => (
          <Pressable key={`${p.compra.id}/${p.numero}`} role="link" onPress={() => router.push(`/compra/${p.compra.id}`)}
            aria-label={`Abrir compra ${p.compra.descricao}, ${valor.cheio(p.valor)}`}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, opacity: pressed ? 0.6 : 1, borderBottomWidth: 1, borderColor: cores.linha })}>
            <View style={{ flex: 1 }}>
              <Texto tipo="forte">{p.compra.descricao}{p.compra.parcelas > 1 ? ` ${p.numero}/${p.compra.parcelas}` : ''}</Texto>
              <Texto tipo="apoio">{dataCurta(p.compra.data)}{p.compra.parcelas > 1 ? ` · total ${valor.cheio(p.compra.valorTotal)}` : ''}</Texto>
            </View>
            <Texto tipo="forte">{valor.cheio(p.valor)}</Texto>
          </Pressable>
        ))}
        {f?.fatura && f.fatura.naoDetalhado > 0 && (
          <View style={{ flexDirection: 'row', minHeight: 44, alignItems: 'center' }}>
            <Texto tom="apoio" style={{ flex: 1 }}>Não detalhado</Texto>
            <Texto tom="apoio">{valor.cheio(f.fatura.naoDetalhado)}</Texto>
          </View>
        )}
        {!c.cartao.arquivado && (
          <Botao tipo="suave" icone={Plus} titulo="Lançar compra neste cartão" onPress={() => router.push({ pathname: '/novo', params: { tipo: 'cartao', cartao: c.cartao.id } })} />
        )}
      </Cartao>

      {c.limiteLivre !== null && (
        <Cartao>
          <Barra parte={1 - c.limiteLivre / c.cartao.limite} rotulo="Parte do limite em uso" />
          <Texto tipo="apoio">Limite livre {valor.cheio(Math.max(0, c.limiteLivre))} de {valor.cheio(c.cartao.limite)}. Conta as parcelas futuras.</Texto>
        </Cartao>
      )}
    </>
  );
}

const dia = (t: string) => {
  const n = Number(t.replace(/\D/g, '').slice(0, 2));
  return n >= 1 && n <= 31 ? n : 0;
};

function Formulario({ c, pronto }: { c?: CartaoVisto; pronto?: () => void }) {
  const visao = useVisao();
  const { cores } = useFolego();
  const { dados } = useEstado();
  const gravar = useGravar();
  const [base] = useState<TipoCartao>(() => c?.cartao ?? novoCartao());
  const [nome, setNome] = useState(base.nome);
  const [fechamento, setFechamento] = useState(String(base.diaFechamento));
  const [vencimento, setVencimento] = useState(String(base.diaVencimento));
  const [limite, setLimite] = useState(base.limite);
  const [contaId, setContaId] = useState(base.contaId);
  const [mostrarErros, setMostrarErros] = useState(false);
  const contas = visao.contas.filter((x) => x.conta.tipo !== 'reserva');
  const f = dia(fechamento);
  const v = dia(vencimento);
  const ok = nome.trim() !== '' && f > 0 && v > 0 && f !== v;

  const salvar = async (extra: Partial<TipoCartao> = {}) => {
    if (!ok) { setMostrarErros(true); return; }
    const cartao: TipoCartao = { ...base, nome: nome.trim(), diaFechamento: f, diaVencimento: v, limite, contaId, ...extra };
    const abertas = (c?.faturas ?? []).filter((x) => x.feito === 0 && x.restante > 0).map((x) => x.l);
    const texto = extra.arquivado === true ? `${cartao.nome} arquivado.` : extra.arquivado === false ? `${cartao.nome} de volta.` : c ? 'Cartão salvo.' : `${cartao.nome} cadastrado.`;
    if (!(await gravar(salvarCartao(dados, cartao, abertas), texto))) return;
    if (pronto) pronto();
    else router.replace(`/cartao/${cartao.id}`);
  };

  const exemplo = ok ? (() => {
    const amostra = { diaFechamento: f, diaVencimento: v };
    const mes = somarMeses(visao.hoje.slice(0, 8) + '01', 1);
    return `Exemplo: a fatura que vence em ${dataCurta(venceEm(amostra, mes)).slice(0, 5)} fecha em ${dataCurta(fechaEm(amostra, mes)).slice(0, 5)}. Compras a partir do fechamento vão para a fatura seguinte.`;
  })() : null;

  return (
    <>
      <Campo rotulo="Nome do cartão" value={nome} onChangeText={setNome} maxLength={80} placeholder="Nubank, Inter, Itaú…"
        erro={mostrarErros && !nome.trim() ? 'Dê um nome ao cartão.' : null} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Campo rotulo="Dia do fechamento" inputMode="numeric" maxLength={2} value={fechamento} onChangeText={(t) => setFechamento(t.replace(/\D/g, ''))}
            erro={mostrarErros && !f ? 'De 1 a 31.' : null} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Campo rotulo="Dia do vencimento" inputMode="numeric" maxLength={2} value={vencimento} onChangeText={(t) => setVencimento(t.replace(/\D/g, ''))}
            erro={mostrarErros && !v ? 'De 1 a 31.' : mostrarErros && f === v ? 'Precisa ser diferente do fechamento.' : null} />
        </View>
      </View>
      {exemplo && <Texto tipo="apoio">{exemplo}</Texto>}
      <CampoValor rotulo="Limite (opcional)" valor={limite} onChange={setLimite} dica="Só para mostrar quanto ainda está livre." />
      {contas.length > 1 && (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">A fatura costuma sair de</Texto>
          <Opcoes rotulo="Conta da fatura" valor={contaId} onChange={(x) => setContaId(x === contaId ? null : x)}
            opcoes={contas.map((x) => ({ valor: x.conta.id, titulo: x.conta.nome }))} />
        </View>
      )}
      <Botao titulo="Salvar" onPress={() => void salvar()} />
      {c && (
        <Botao tipo="texto" icone={Archive} titulo={c.cartao.arquivado ? 'Voltar a usar este cartão' : 'Arquivar cartão'}
          onPress={() => void salvar({ arquivado: !c.cartao.arquivado })} />
      )}
      {c && !c.cartao.arquivado && <Texto tipo="apoio" style={{ color: cores.apoio }}>Arquivar esconde o cartão das compras novas. Faturas e compras continuam no histórico.</Texto>}
      <Botao tipo="texto" titulo="Cancelar" onPress={() => (pronto ? pronto() : fechar())} />
    </>
  );
}
