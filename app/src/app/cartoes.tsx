import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFolego, useValor, useVisao } from '../contexto';
import type { CartaoVisto } from '../dominio/consultas';
import { dataCurta, mesFalado } from '../dominio/datas';
import { ChevronRight, CreditCard, Plus } from '../ui/icones';
import { Barra, Botao, Cartao, Tela, Texto, Vazio, useCorCategoria } from '../ui/kit';

export default function Cartoes() {
  const { cartoes } = useVisao();
  const [arquivados, setArquivados] = useState(false);
  const ativos = cartoes.filter((c) => !c.cartao.arquivado);
  const guardados = cartoes.filter((c) => c.cartao.arquivado);
  return (
    <Tela titulo="Cartões" voltar>
      {ativos.length === 0 ? (
        <Vazio
          titulo="Nenhum cartão ainda"
          texto="Cadastre o cartão com os dias de fechamento e vencimento. As compras viram a fatura, e a fatura vira uma conta a pagar."
          acao={<Botao titulo="Cadastrar cartão" onPress={() => router.push('/cartao/novo')} />}
        />
      ) : (
        <>
          {ativos.map((c) => <ItemCartao key={c.cartao.id} c={c} />)}
          <Botao tipo="suave" icone={Plus} titulo="Novo cartão" onPress={() => router.push('/cartao/novo')} />
        </>
      )}
      {guardados.length > 0 && (
        <>
          <Botao tipo="texto" titulo={arquivados ? 'Esconder arquivados' : `Ver arquivados (${guardados.length})`} onPress={() => setArquivados(!arquivados)} />
          {arquivados && guardados.map((c) => <ItemCartao key={c.cartao.id} c={c} />)}
        </>
      )}
    </Tela>
  );
}

function ItemCartao({ c }: { c: CartaoVisto }) {
  const { cores, hoje } = useFolego();
  const valor = useValor();
  const cor = useCorCategoria()(c.cartao.cor);
  const atual = c.faturas.find((f) => f.l.competencia === c.mesAtual);
  const proxima = c.faturas.find((f) => f.restante > 0);
  return (
    <Pressable role="link" aria-label={`Abrir ${c.cartao.nome}`} onPress={() => router.push(`/cartao/${c.cartao.id}`)}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Cartao>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: cores.suave, alignItems: 'center', justifyContent: 'center' }}>
            <CreditCard size={24} color={cor} />
          </View>
          <View style={{ flex: 1 }}>
            <Texto tipo="forte">{c.cartao.nome}{c.cartao.arquivado ? ' (arquivado)' : ''}</Texto>
            <Texto tipo="apoio">Fecha dia {c.cartao.diaFechamento} · vence dia {c.cartao.diaVencimento}</Texto>
          </View>
          <ChevronRight size={20} color={cores.apoio} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between' }}>
          <View>
            <Texto tipo="apoio">Fatura de {mesFalado(c.mesAtual, hoje).toLowerCase()} (aberta)</Texto>
            <Texto tipo="secao">{valor.cheio(atual?.valor ?? 0)}</Texto>
          </View>
          {proxima && proxima.l.competencia !== c.mesAtual && (
            <View>
              <Texto tipo="apoio">A pagar em {dataCurta(proxima.l.vencimento).slice(0, 5)}</Texto>
              <Texto tipo="secao">{valor.cheio(proxima.restante)}</Texto>
            </View>
          )}
        </View>
        {c.limiteLivre !== null && (
          <View style={{ gap: 6 }}>
            <Barra parte={1 - c.limiteLivre / c.cartao.limite} rotulo={`Parte do limite de ${c.cartao.nome} em uso`} />
            <Texto tipo="apoio">Limite livre {valor.cheio(Math.max(0, c.limiteLivre))} de {valor.cheio(c.cartao.limite)}</Texto>
          </View>
        )}
      </Cartao>
    </Pressable>
  );
}
