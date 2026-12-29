import { router } from 'expo-router';
import { ChevronRight, Eye, EyeOff } from '../../ui/icones';
import { Pressable, View } from 'react-native';
import { useEstado, useFolego, useValor, useVisao } from '../../contexto';
import { vivos, type LancamentoVisto } from '../../dominio/consultas';
import { dataFalada, diaDoMes, MESES, somarDias } from '../../dominio/datas';
import { planoAtual } from '../../dominio/dividas';
import { gastoEssencial, mesesCobertos } from '../../dominio/reserva';
import { SELO, fraseDoAperto, fraseDoDia, saudacao } from '../../dominio/frases';
import type { Data } from '../../dominio/tipos';
import { Barra, Botao, BotaoIcone, Cartao, Tela, Texto, Vazio, useLargo } from '../../ui/kit';
import { LinhaLancamento } from '../../ui/Linha';
import { Conexao } from '../../ui/Navegacao';

export default function Inicio() {
  const { oculto, alternarOculto } = useFolego();
  const { nome } = useEstado();
  const largo = useLargo();
  return (
    <Tela
      titulo={`${saudacao(new Date().getHours())}, ${nome.split(' ')[0]}`} largura={largo ? 1080 : 640}
      acao={<BotaoIcone icone={oculto ? EyeOff : Eye} rotulo={oculto ? 'Mostrar valores' : 'Esconder valores'} onPress={alternarOculto} />}
    >
      <Conexao />
      <View style={largo ? { flexDirection: 'row', gap: 24, alignItems: 'flex-start' } : { gap: 20 }}>
        <View style={largo ? { flex: 1, gap: 20 } : { gap: 20 }}><Disponivel /><Resumo /></View>
        <View style={largo ? { flex: 1 } : undefined}><Proximos /></View>
      </View>
    </Tela>
  );
}

function Disponivel() {
  const { cores } = useFolego();
  const { disponivel: d, hoje, saldo } = useVisao();
  const valor = useValor();
  const frase = fraseDoDia(d, hoje, valor.inteiro);
  const aperto = fraseDoAperto(d, hoje, valor.inteiro);
  return (
    <Cartao style={{ alignItems: 'center', paddingTop: 28, paddingBottom: 8, gap: 14 }}>
      <Texto tom="apoio">Disponível para gastar</Texto>
      <Texto tipo="numero" ajustar centro>{valor.inteiro(d.disponivel)}</Texto>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 6, backgroundColor: cores[`${d.semaforo}Suave`] }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: cores[d.semaforo] }} />
        <Texto tipo="forte" tom={d.semaforo}>{SELO[d.semaforo]}</Texto>
      </View>
      <Texto centro style={{ maxWidth: 400 }}>{frase.texto}</Texto>
      {frase.sugereAdiar && <Botao tipo="suave" titulo="Ver contas em aberto" onPress={() => router.push('/pagar')} />}
      {aperto && <Texto tipo="apoio" centro style={{ maxWidth: 400 }}>{aperto}</Texto>}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', width: '100%', gap: 12, marginTop: 8 }}>
        {([['Hoje', d.porDia], ['7 dias', d.semana], [`Até dia ${diaDoMes(d.ate)}`, d.disponivel]] as const).map(([t, v]) => (
          <View key={t} style={{ alignItems: 'center', minWidth: 88 }}>
            <Texto tipo="apoio">{t}</Texto>
            <Texto tipo="secao">{valor.inteiro(v)}</Texto>
          </View>
        ))}
      </View>

      <View style={{ width: '100%', borderTopWidth: 1, borderColor: cores.linha, marginTop: 4, paddingTop: 8 }}>
        <Atalho titulo={`Em conta ${valor.cheio(saldo)}`} acao="Conferir saldo" onPress={() => router.push('/conferir')} />
        <Atalho titulo="Ver como calculamos" onPress={() => router.push('/calculo')} />
      </View>
    </Cartao>
  );
}

function Atalho({ titulo, acao, onPress }: { titulo: string; acao?: string; onPress: () => void }) {
  const { cores } = useFolego();
  return (
    <Pressable role="link" onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 48, gap: 8, opacity: pressed ? 0.6 : 1 })}>
      <Texto tipo="forte" style={{ flex: 1 }}>{titulo}</Texto>
      {acao && <Texto tipo="forte" tom="marca">{acao}</Texto>}
      <ChevronRight size={20} color={cores.apoio} />
    </Pressable>
  );
}

function Proximos() {
  const { cores } = useFolego();
  const { lancamentos, hoje, disponivel, contas, categorias } = useVisao();
  const fim = somarDias(hoje, 6);
  const abertos = lancamentos.filter((v) => v.restante > 0);
  const atrasados = abertos.filter((v) => v.l.vencimento < hoje);
  const porDia = new Map<Data, LancamentoVisto[]>();
  for (const v of abertos) {
    if (v.l.vencimento < hoje || v.l.vencimento > fim) continue;
    porDia.set(v.l.vencimento, [...(porDia.get(v.l.vencimento) ?? []), v]);
  }
  if (!contas.length && categorias.length)
    return <Vazio titulo="Falta uma conta" texto="Cadastre sua conta do banco para o cálculo começar." acao={<Botao titulo="Cadastrar conta" onPress={() => router.push('/contas')} />} />;
  if (!abertos.length)
    return <Vazio titulo="Semana livre" texto="Nada vence e nada está para entrar. Quando quiser, lance uma conta." acao={<Botao titulo="Lançar" onPress={() => router.push('/novo')} />} />;
  return (
    <View style={{ gap: 16 }}>
      {atrasados.length > 0 && (
        <Cartao>
          <Texto tipo="secao" titulo>Ficou para trás</Texto>
          <View>{atrasados.map((v) => <LinhaLancamento key={v.l.id} v={v} />)}</View>
        </Cartao>
      )}
      <Cartao>
        <Texto tipo="secao" titulo>Próximos 7 dias</Texto>
        {porDia.size === 0 && <Texto tom="apoio">Nada vence e nada está para entrar nesta semana.</Texto>}
        {[...porDia].map(([dia, itens]) => (
          <View key={dia}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: cores.linha, paddingBottom: 4 }}>
              <Texto tipo="forte" tom="apoio">{dataFalada(dia, hoje)}</Texto>
              {dia === maisApertado(porDia, disponivel.diaApertado) && disponivel.semaforo !== 'verde' && <Texto tipo="apoio" tom="amarelo">dia mais apertado</Texto>}
            </View>
            {itens.map((v) => <LinhaLancamento key={v.l.id} v={v} />)}
          </View>
        ))}
      </Cartao>
    </View>
  );
}

/** O trecho apertado termina em `fim`; o dia a marcar é o da última conta que o causou. */
const maisApertado = (porDia: Map<Data, LancamentoVisto[]>, fim: Data): Data | undefined =>
  [...porDia].filter(([d, itens]) => d <= fim && itens.some((v) => v.l.natureza === 'pagar')).at(-1)?.[0];

/** "mar/29" */
const mesAno = (mes: Data) => `${MESES[Number(mes.slice(5, 7)) - 1]!.slice(0, 3)}/${mes.slice(2, 4)}`;

/** Reserva e dívidas numa olhada; cada linha abre a tela dela. */
function Resumo() {
  const visao = useVisao();
  const { dados } = useEstado();
  const valor = useValor();
  const g = gastoEssencial(visao, vivos(dados.movimentos));
  const plano = planoAtual(visao);
  const metaMeses = visao.config.reservaMeses;
  const temReserva = visao.saldoReserva > 0 || visao.contas.some((c) => c.conta.tipo === 'reserva');
  if (!temReserva && !plano.dividas.length) return null;
  const cobertos = mesesCobertos(visao.saldoReserva, g.media);
  return (
    <Cartao style={{ gap: 4 }}>
      {temReserva && (
        <Atalho titulo="Reserva" onPress={() => router.push('/reserva')}
          acao={g.media > 0 ? `${cobertos.toLocaleString('pt-BR')} de ${metaMeses} meses` : valor.cheio(visao.saldoReserva)} />
      )}
      {temReserva && g.media > 0 && <Barra parte={visao.saldoReserva / (g.media * metaMeses)} rotulo={`Reserva: ${cobertos} de ${metaMeses} meses`} />}
      {plano.dividas.length > 0 && (
        <Atalho titulo="Dívidas" onPress={() => router.push('/dividas')}
          acao={`${valor.inteiro(plano.saldo)}${plano.fim ? ` · fim em ${mesAno(plano.fim)}` : ''}`} />
      )}
    </Cartao>
  );
}
