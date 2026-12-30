import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useEstado, useFolego, useValor, useVisao } from '../../contexto';
import { vivos, type LancamentoVisto } from '../../dominio/consultas';
import { dataFalada, diaDoMes, MESES, somarDias } from '../../dominio/datas';
import { planoAtual } from '../../dominio/dividas';
import { SELO, fraseDoAperto, fraseDoDia, saudacao } from '../../dominio/frases';
import { paraHoje } from '../../dominio/hoje';
import { PERIODOS, projecaoDe, type Periodo } from '../../dominio/projecao';
import { gastoEssencial, mesesCobertos } from '../../dominio/reserva';
import type { Data } from '../../dominio/tipos';
import { GraficoSaldo } from '../../ui/Grafico';
import { levarFoto, usePegarFoto } from '../../ui/Comprovante';
import { Camera, ChevronRight, CircleCheck, Eye, EyeOff, Landmark, Pencil, PiggyBank, type LucideIcon } from '../../ui/icones';
import { Barra, Botao, BotaoIcone, Cartao, Opcoes, Tela, Texto, Vazio, useLargo } from '../../ui/kit';
import { LinhaLancamento, tituloDe } from '../../ui/Linha';
import { Conexao } from '../../ui/Navegacao';

export default function Inicio() {
  const { oculto, alternarOculto } = useFolego();
  const { nome } = useEstado();
  const largo = useLargo();
  const usei = <UseiOCartao key="c" />;
  const coluna = largo ? { flex: 1, gap: 20 } : { gap: 20 };
  const [disponivel, hoje, projecao, proximos, resumo] = [<Disponivel key="d" />, <Hoje key="h" />, <Projecao key="p" />, <Proximos key="x" />, <Resumo key="r" />];
  return (
    <Tela
      titulo={`${saudacao(new Date().getHours())}, ${nome.split(' ')[0]}`} largura={largo ? 1080 : 640}
      acao={<BotaoIcone icone={oculto ? EyeOff : Eye} rotulo={oculto ? 'Mostrar valores' : 'Esconder valores'} onPress={alternarOculto} />}
    >
      <Conexao />
      <View style={largo ? { flexDirection: 'row', gap: 20, alignItems: 'flex-start' } : { gap: 20 }}>
        {largo
          ? <><View style={coluna}>{disponivel}{projecao}{resumo}</View><View style={coluna}>{usei}{hoje}{proximos}</View></>
          : <>{disponivel}{usei}{hoje}{projecao}{proximos}{resumo}</>}
      </View>
    </Tela>
  );
}

/** Do comprovante à fatura: tira a foto e já abre o lançamento no cartão. */
function UseiOCartao() {
  const { cartoes } = useVisao();
  const { pegar, ocupado } = usePegarFoto();
  if (!cartoes.some((c) => !c.cartao.arquivado)) return null;
  return (
    <Botao tipo="suave" icone={Camera} titulo="Usei o cartão: fotografar" ocupado={ocupado} onPress={() => void pegar().then((foto) => {
      if (!foto) return;
      levarFoto(foto);
      router.push({ pathname: '/novo', params: { tipo: 'cartao', foto: '1' } });
    })} />
  );
}

function Disponivel() {
  const { cores } = useFolego();
  const { disponivel: d, hoje, saldo } = useVisao();
  const valor = useValor();
  const frase = fraseDoDia(d, hoje, valor.inteiro);
  const aperto = fraseDoAperto(d, hoje, valor.inteiro);
  return (
    <Cartao tom="destaque" style={{ padding: 24, paddingBottom: 8, gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Texto tom="apoioDestaque">Disponível para gastar</Texto>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: cores[`${d.semaforo}Suave`] }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cores[d.semaforo] }} />
          <Texto tipo="apoio" tom={d.semaforo} style={{ fontFamily: 'Nunito_700Bold' }}>{SELO[d.semaforo]}</Texto>
        </View>
      </View>
      <Texto tipo="numero" tom="sobreDestaque" ajustar>{valor.inteiro(d.disponivel)}</Texto>
      <Texto tom="sobreDestaque">{frase.texto}</Texto>
      {aperto && <Texto tipo="apoio" tom="apoioDestaque">{aperto}</Texto>}
      {frase.sugereAdiar && <Botao tipo="destaque" titulo="Ver contas em aberto" onPress={() => router.push('/pagar')} />}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 }}>
        {([['Hoje', d.porDia], ['7 dias', d.semana], [`Até dia ${diaDoMes(d.ate)}`, d.disponivel]] as const).map(([t, v]) => (
          <View key={t} style={{ flexGrow: 1, flexBasis: 80 }}>
            <Texto tipo="apoio" tom="apoioDestaque">{t}</Texto>
            <Texto tipo="secao" tom="sobreDestaque">{valor.inteiro(v)}</Texto>
          </View>
        ))}
      </View>

      <View style={{ borderTopWidth: 1, borderColor: cores.linhaDestaque, marginTop: 4, paddingTop: 4 }}>
        <Atalho claro titulo={`Em conta ${valor.cheio(saldo)}`} detalhe="Conferir com o banco" onPress={() => router.push('/conferir')} />
        <Atalho claro titulo="Ver como calculamos" onPress={() => router.push('/calculo')} />
      </View>
    </Cartao>
  );
}

function Atalho({ titulo, detalhe, icone: Icone, claro, onPress, children }: {
  titulo: string; detalhe?: string | undefined; icone?: LucideIcon; claro?: boolean; onPress: () => void; children?: ReactNode;
}) {
  const { cores } = useFolego();
  return (
    <Pressable role="link" onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingVertical: 6, gap: 12, opacity: pressed ? 0.6 : 1 })}>
      {Icone && (
        <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: cores.marcaSuave }}>
          <Icone size={22} color={cores.marca} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Texto tipo="forte" tom={claro ? 'sobreDestaque' : 'texto'}>{titulo}</Texto>
        {detalhe && <Texto tipo="apoio" tom={claro ? 'apoioDestaque' : 'apoio'}>{detalhe}</Texto>}
        {children}
      </View>
      <ChevronRight size={20} color={claro ? cores.apoioDestaque : cores.apoio} />
    </Pressable>
  );
}

const MAXIMO = 5;

/** O que pede uma ação agora. Cada linha resolve ou leva a quem resolve. */
function Hoje() {
  const visao = useVisao();
  const { cores } = useFolego();
  const valor = useValor();
  const h = useMemo(() => paraHoje(visao), [visao]);
  // Sem conta ou sem nada lançado, quem orienta é o cartão dos próximos dias.
  if (!visao.contas.length || (!h.quantidade && !h.proximo)) return null;
  const grupo = (titulo: string, itens: LancamentoVisto[], tudo: '/pagar' | '/receber') => itens.length > 0 && (
    <View>
      <Texto tipo="forte" tom="apoio">{titulo}</Texto>
      {itens.slice(0, MAXIMO).map((v) => <LinhaLancamento key={v.l.id} v={v} />)}
      {itens.length > MAXIMO && <Botao tipo="texto" titulo={`Ver todas (${itens.length})`} onPress={() => router.push(tudo)} />}
    </View>
  );
  return (
    <Cartao style={{ gap: 16 }}>
      <View>
        <Texto tipo="secao" titulo>O que preciso fazer hoje?</Texto>
        {h.aPagar > 0 && <Texto tipo="apoio">{valor.cheio(h.aPagar)} para pagar</Texto>}
      </View>
      {h.quantidade === 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <CircleCheck size={28} color={cores.verde} />
          <View style={{ flex: 1 }}>
            <Texto tipo="forte">Nada por hoje</Texto>
            {h.proximo && <Texto tipo="apoio">A seguir: {tituloDe(h.proximo)}, {dataFalada(h.proximo.l.vencimento, visao.hoje).toLowerCase()}.</Texto>}
          </View>
        </View>
      )}
      {grupo('Ficou para trás', h.atrasadas, '/pagar')}
      {grupo('Vence hoje', h.vencemHoje, '/pagar')}
      {grupo('Já entrou?', h.recebimentos, '/receber')}
      {h.semValorCerto.length > 0 && (
        <View>
          <Texto tipo="forte" tom="apoio">Falta o valor certo</Texto>
          {h.semValorCerto.slice(0, MAXIMO).map((v) => (
            <Atalho key={v.l.id} icone={Pencil} titulo={tituloDe(v)} onPress={() => router.push(`/lancamento/${v.l.id}`)}
              detalhe={`Vence ${dataFalada(v.l.vencimento, visao.hoje).toLowerCase()}, estimado em ${valor.cheio(v.restante)}`} />
          ))}
        </View>
      )}
      {h.guardar > 0 && (
        <Atalho icone={PiggyBank} titulo={`Guardar ${valor.cheio(h.guardar)} na reserva`} detalhe="Falta isso para o combinado do mês." onPress={() => router.push('/reserva')} />
      )}
    </Cartao>
  );
}

function Projecao() {
  const visao = useVisao();
  const { cores } = useFolego();
  const valor = useValor();
  const [periodo, setPeriodo] = useState<Periodo>(30);
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [lista, setLista] = useState(false);
  const p = useMemo(() => projecaoDe(visao, periodo), [visao, periodo]);
  if (!visao.contas.length || !p.dias.some((d) => d.itens.length)) return null;
  const quando = (d: Data) => dataFalada(d, visao.hoje);
  const dia = escolhido === null ? null : p.dias[escolhido]!;
  const mudancas = p.dias.filter((d) => d.itens.length || d.reserva);
  const detalhe = (d: typeof p.fim) => [
    d.entra > 0 && `entra ${valor.cheio(d.entra)}`, d.sai > 0 && `sai ${valor.cheio(d.sai)}`, d.reserva > 0 && `reserva ${valor.cheio(d.reserva)}`,
  ].filter(Boolean).join(' · ');
  return (
    <Cartao style={{ gap: 14 }}>
      <View>
        <Texto tipo="secao" titulo>Seus próximos {periodo} dias</Texto>
        <Texto tipo="apoio">Quanto deve ficar em conta a cada dia</Texto>
      </View>
      <Opcoes
        rotulo="Período da projeção" valor={String(periodo)} opcoes={PERIODOS.map((n) => ({ valor: String(n), titulo: `${n} dias` }))}
        onChange={(n) => { setPeriodo(Number(n) as Periodo); setEscolhido(null); }}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, minHeight: 68 }}>
        {(dia ? [[quando(dia.data), dia, detalhe(dia) || 'sem movimento'] as const] : [
          ['Ponto mais baixo', p.menor, quando(p.menor.data)] as const,
          [`Daqui a ${periodo} dias`, p.fim, quando(p.fim.data)] as const,
        ]).map(([t, d, abaixo]) => (
          <View key={t} style={{ flexGrow: 1, flexBasis: 140 }}>
            <Texto tipo="apoio">{t}</Texto>
            <Texto tipo="secao" tom={d.saldo < 0 ? 'vermelho' : 'texto'}>{d.saldo < 0 ? `Faltam ${valor.cheio(-d.saldo)}` : valor.cheio(d.saldo)}</Texto>
            <Texto tipo="apoio">{abaixo}</Texto>
          </View>
        ))}
      </View>
      <GraficoSaldo
        dias={p.dias} menor={p.menor} escolhido={escolhido} onEscolher={setEscolhido}
        rotulo={`Saldo previsto por ${periodo} dias. Ponto mais baixo: ${valor.cheio(p.menor.saldo)}, ${quando(p.menor.data)}. No fim: ${valor.cheio(p.fim.saldo)}.`}
      />
      <Texto tipo="apoio">
        Conta só o que está lançado{visao.config.aporteMensal > 0 ? ', já separando a reserva' : ''}. Gastos do dia a dia que você ainda vai fazer não entram.
        {p.deFora > 0 ? ` Ficaram de fora ${valor.cheio(p.deFora)} a receber, ainda sem confirmação ou atrasados.` : ''}
      </Texto>
      {lista && (
        <View role="list" aria-label="Projeção dia a dia">
          {mudancas.map((d) => (
            <View key={d.data} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: cores.linha }}>
              <View style={{ flex: 1 }}>
                <Texto tipo="forte">{quando(d.data)}</Texto>
                <Texto tipo="apoio">{detalhe(d)}</Texto>
              </View>
              <Texto tipo="forte" tom={d.saldo < 0 ? 'vermelho' : 'texto'}>{valor.cheio(d.saldo)}</Texto>
            </View>
          ))}
        </View>
      )}
      <Botao tipo="texto" titulo={lista ? 'Fechar lista' : 'Ver dia a dia em lista'} onPress={() => setLista(!lista)} />
    </Cartao>
  );
}

/** Os 7 dias depois de hoje; o de hoje e o que ficou para trás estão em "O que preciso fazer hoje?". */
function Proximos() {
  const { cores } = useFolego();
  const { lancamentos, hoje, disponivel, contas, categorias } = useVisao();
  const fim = somarDias(hoje, 7);
  const abertos = lancamentos.filter((v) => v.restante > 0);
  const porDia = new Map<Data, LancamentoVisto[]>();
  for (const v of abertos) {
    if (v.l.vencimento <= hoje || v.l.vencimento > fim) continue;
    porDia.set(v.l.vencimento, [...(porDia.get(v.l.vencimento) ?? []), v]);
  }
  if (!contas.length && categorias.length)
    return <Vazio titulo="Falta uma conta" texto="Cadastre sua conta do banco para o cálculo começar." acao={<Botao titulo="Cadastrar conta" onPress={() => router.push('/contas')} />} />;
  if (!abertos.length)
    return <Vazio titulo="Semana livre" texto="Nada vence e nada está para entrar. Quando quiser, lance uma conta." acao={<Botao titulo="Lançar" onPress={() => router.push('/novo')} />} />;
  return (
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
    <Cartao style={{ gap: 8 }}>
      <Texto tipo="secao" titulo>Seu caminho</Texto>
      {temReserva && (
        <Atalho icone={PiggyBank} titulo={`Reserva ${valor.inteiro(visao.saldoReserva)}`} onPress={() => router.push('/reserva')}
          detalhe={g.media > 0 ? `${cobertos.toLocaleString('pt-BR')} de ${metaMeses} meses` : undefined}>
          {g.media > 0 && <View style={{ marginTop: 6 }}><Barra parte={visao.saldoReserva / (g.media * metaMeses)} rotulo={`Reserva: ${cobertos} de ${metaMeses} meses`} /></View>}
        </Atalho>
      )}
      {plano.dividas.length > 0 && (
        <Atalho icone={Landmark} titulo={`Dívidas ${valor.inteiro(plano.saldo)}`} detalhe={plano.fim ? `fim em ${mesAno(plano.fim)}` : 'Veja o plano para quitar'} onPress={() => router.push('/dividas')} />
      )}
    </Cartao>
  );
}
