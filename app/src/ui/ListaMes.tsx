import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Eye, EyeOff } from './icones';
import { useState } from 'react';
import { View } from 'react-native';
import { useFolego, useValor, useVisao } from '../contexto';
import type { LancamentoVisto } from '../dominio/consultas';
import { dataFalada, inicioDoMes, mesFalado, somarMeses } from '../dominio/datas';
import type { Natureza } from '../dominio/tipos';
import { Barra, Botao, BotaoIcone, Cartao, Opcoes, Tela, Texto, Vazio, useLargo } from './kit';
import { LinhaLancamento, Tabela } from './Linha';
import { Conexao } from './Navegacao';

type Filtro = 'todas' | 'abertas' | 'feitas';

/** Tela de Pagar e de Receber: o mês, o que falta e a lista. */
export function ListaMes({ natureza }: { natureza: Natureza }) {
  const { cores, oculto, alternarOculto } = useFolego();
  const visao = useVisao();
  const valor = useValor();
  const largo = useLargo();
  const [mes, setMes] = useState(inicioDoMes(visao.hoje));
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [porCliente, setPorCliente] = useState(false);
  const pagar = natureza === 'pagar';
  const esteMes = inicioDoMes(visao.hoje);

  const todos = visao.lancamentos.filter((v) => v.l.natureza === natureza);
  const doMes = todos.filter((v) => inicioDoMes(v.l.vencimento) === mes);
  // O que ficou de meses anteriores aparece no mês atual, para não sumir de vista.
  const antigos = mes === esteMes ? todos.filter((v) => v.l.vencimento < esteMes && v.restante > 0) : [];
  const passa = (v: LancamentoVisto) => filtro === 'todas' || (filtro === 'abertas') === v.restante > 0;
  const lista = doMes.filter(passa);
  const feito = doMes.reduce((s, v) => s + v.feito, 0);
  const falta = doMes.reduce((s, v) => s + v.restante, 0);

  const grupos = new Map<string, LancamentoVisto[]>();
  for (const v of lista) {
    const chave = porCliente ? (v.fonte?.nome ?? 'Sem cliente') : dataFalada(v.l.vencimento, visao.hoje);
    grupos.set(chave, [...(grupos.get(chave) ?? []), v]);
  }
  if (porCliente) [...grupos].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).forEach(([k, v]) => { grupos.delete(k); grupos.set(k, v); });

  return (
    <Tela
      titulo={pagar ? 'Contas a pagar' : 'Contas a receber'} largura={largo ? 1080 : 640}
      acao={<BotaoIcone icone={oculto ? EyeOff : Eye} rotulo={oculto ? 'Mostrar valores' : 'Esconder valores'} onPress={alternarOculto} />}
    >
      <Conexao />
      <Cartao>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <BotaoIcone icone={ChevronLeft} rotulo="Mês anterior" onPress={() => setMes(somarMeses(mes, -1))} />
          <Texto tipo="secao" centro style={{ flex: 1 }}>{mesFalado(mes, visao.hoje)}</Texto>
          <BotaoIcone icone={ChevronRight} rotulo="Próximo mês" onPress={() => setMes(somarMeses(mes, 1))} />
        </View>
        <View style={{ alignItems: 'center' }}>
          <Texto tipo="apoio">{pagar ? 'Falta pagar' : 'Falta receber'}</Texto>
          <Texto tipo="grande" ajustar centro>{valor.cheio(falta)}</Texto>
          <Texto tipo="apoio">{pagar ? 'Já paguei' : 'Já recebi'} {valor.cheio(feito)}</Texto>
        </View>
        {feito + falta > 0 && <Barra parte={feito / (feito + falta)} rotulo={pagar ? 'Parte do mês já paga' : 'Parte do mês já recebida'} />}
      </Cartao>

      {antigos.length > 0 && filtro !== 'feitas' && (
        <Cartao>
          <Texto tipo="secao" titulo>De meses anteriores</Texto>
          <View>{antigos.map((v) => <LinhaLancamento key={v.l.id} v={v} mostrarData />)}</View>
        </Cartao>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
        <Opcoes<Filtro>
          rotulo="Mostrar" valor={filtro} onChange={setFiltro}
          opcoes={[{ valor: 'todas', titulo: 'Tudo' }, { valor: 'abertas', titulo: 'Em aberto' }, { valor: 'feitas', titulo: pagar ? 'Pagas' : 'Recebidas' }]}
        />
        {!pagar && (
          <Opcoes rotulo="Agrupar" valor={porCliente ? 'cliente' : 'data'} onChange={(v) => setPorCliente(v === 'cliente')}
            opcoes={[{ valor: 'data', titulo: 'Por data' }, { valor: 'cliente', titulo: 'Por cliente' }]} />
        )}
      </View>

      {lista.length === 0 ? (
        <Vazio
          titulo={doMes.length ? 'Nada por aqui' : pagar ? 'Nenhuma conta neste mês' : 'Nenhum recebimento neste mês'}
          texto={doMes.length ? 'Nenhum item com este filtro.' : 'Lance o primeiro e ele aparece aqui.'}
          acao={doMes.length ? undefined : <Botao titulo="Lançar" onPress={() => router.push({ pathname: '/novo', params: { tipo: natureza } })} />}
        />
      ) : largo && !porCliente ? (
        <Cartao><Tabela itens={lista} /></Cartao>
      ) : (
        <Cartao>
          {[...grupos].map(([titulo, itens]) => (
            <View key={titulo}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: cores.linha, paddingBottom: 4 }}>
                <Texto tipo="forte" tom="apoio" style={{ flex: 1 }}>{titulo}</Texto>
                {porCliente && <Texto tipo="forte" tom="apoio">{valor.cheio(itens.reduce((s, v) => s + v.feito + v.restante, 0))}</Texto>}
              </View>
              {itens.map((v) => <LinhaLancamento key={v.l.id} v={v} mostrarData={porCliente} />)}
            </View>
          ))}
        </Cartao>
      )}
    </Tela>
  );
}
