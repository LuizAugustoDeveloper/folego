import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFolego, useValor, useVisao } from '../contexto';
import { mesFalado } from '../dominio/datas';
import { dividasDoPlano, parcelamentosSemDivida, percentual, planoAtual } from '../dominio/dividas';
import type { Divida } from '../dominio/tipos';
import { ChevronRight, ListOrdered, Plus } from '../ui/icones';
import { Botao, Cartao, Tela, Texto, Vazio } from '../ui/kit';

export default function Dividas() {
  const visao = useVisao();
  const { hoje } = useFolego();
  const valor = useValor();
  const [quitadas, setQuitadas] = useState(false);
  const abertas = visao.dividas.filter((d) => !d.quitadaEm);
  const fechadas = visao.dividas.filter((d) => d.quitadaEm);
  const sugeridas = parcelamentosSemDivida(visao).slice(0, 5);
  const plano = planoAtual(visao);
  const saldos = new Map(dividasDoPlano(visao, abertas).map((d) => [d.id, d.saldo]));
  const quando = new Map(plano.dividas.map((r) => [r.id, r.quitadaEm]));
  const detalheDe = (s: (typeof sugeridas)[number]) =>
    `${s.faltam} ${s.faltam === 1 ? 'parcela' : 'parcelas'} de ${valor.cheio(s.serie.valor)} · até ${mesFalado(s.ultima, hoje).toLowerCase()}`;

  return (
    <Tela titulo="Dívidas" voltar>
      {abertas.length === 0 ? (
        <Vazio
          titulo="Nenhuma dívida no plano"
          texto="Cadastre empréstimos, cheque especial e cartão parcelado com o saldo e os juros. O Fôlego mostra a ordem que paga menos juros e quando cada uma acaba."
          acao={<Botao titulo="Cadastrar dívida" onPress={() => router.push('/divida/novo')} />}
        />
      ) : (
        <>
          <Cartao style={{ alignItems: 'center', paddingVertical: 24 }}>
            <Texto tom="apoio">Você deve hoje</Texto>
            <Texto tipo="numero" ajustar centro>{valor.inteiro(plano.saldo)}</Texto>
            <Texto centro>
              {plano.fim
                ? `Pagando ${valor.cheio(plano.orcamento)} por mês, a última acaba em ${mesFalado(plano.fim, hoje).toLowerCase()}.`
                : 'Com as parcelas de hoje, alguma dívida não diminui. O plano mostra o que muda isso.'}
            </Texto>
            <Botao icone={ListOrdered} titulo="Ver plano de quitação" onPress={() => router.push('/plano')} />
          </Cartao>
          <Cartao style={{ gap: 0 }}>
            {abertas.map((d) => <ItemDivida key={d.id} d={d} saldo={saldos.get(d.id) ?? d.saldoDevedor} acaba={quando.get(d.id)} />)}
          </Cartao>
          <Botao tipo="suave" icone={Plus} titulo="Nova dívida" onPress={() => router.push('/divida/novo')} />
        </>
      )}

      {sugeridas.length > 0 && (
        <Cartao>
          <Texto tipo="secao" titulo>Parcelamentos que podem entrar no plano</Texto>
          <Texto tipo="apoio">Já estão nas contas a pagar. No plano, dá para ver quando acabam e se vale adiantar.</Texto>
          {sugeridas.map((s) => (
            <Linha key={s.serie.id} titulo={s.serie.descricao} detalhe={detalheDe(s)}
              rotulo={`Colocar ${s.serie.descricao} no plano: ${detalheDe(s)}`} onPress={() => router.push({ pathname: '/divida/[id]', params: { id: 'novo', serie: s.serie.id } })} />
          ))}
        </Cartao>
      )}

      {fechadas.length > 0 && (
        <>
          <Botao tipo="texto" titulo={quitadas ? 'Esconder quitadas' : `Ver quitadas (${fechadas.length})`} onPress={() => setQuitadas(!quitadas)} />
          {quitadas && <Cartao style={{ gap: 0 }}>{fechadas.map((d) => <ItemDivida key={d.id} d={d} saldo={0} acaba={undefined} />)}</Cartao>}
        </>
      )}
    </Tela>
  );
}

function ItemDivida({ d, saldo, acaba }: { d: Divida; saldo: number; acaba: string | null | undefined }) {
  const { hoje } = useFolego();
  const valor = useValor();
  const detalhe = d.quitadaEm ? `Quitada em ${mesFalado(d.quitadaEm, hoje).toLowerCase()}`
    : `${percentual(d.jurosMes)} ao mês · ${acaba ? `acaba em ${mesFalado(acaba, hoje).toLowerCase()}` : 'não diminui com a parcela de hoje'}`;
  return <Linha titulo={d.nome} detalhe={detalhe} valor={d.quitadaEm ? undefined : valor.cheio(saldo)} rotulo={`Abrir ${d.nome}`} onPress={() => router.push(`/divida/${d.id}`)} />;
}

function Linha({ titulo, detalhe, valor, rotulo, onPress }: { titulo: string; detalhe: string; valor?: string | undefined; rotulo: string; onPress: () => void }) {
  const { cores } = useFolego();
  return (
    <Pressable role="link" aria-label={rotulo} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderBottomWidth: 1, borderColor: cores.linha, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flex: 1 }}>
        <Texto tipo="forte">{titulo}</Texto>
        <Texto tipo="apoio">{detalhe}</Texto>
      </View>
      {valor && <Texto tipo="forte">{valor}</Texto>}
      <ChevronRight size={20} color={cores.apoio} />
    </Pressable>
  );
}
