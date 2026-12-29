import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check } from './icones';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useFolego, useGravar, useValor, useVisao } from '../contexto';
import { editar, registrarPagamento } from '../dominio/acoes';
import { contaParaPagar, type LancamentoVisto, type Situacao } from '../dominio/consultas';
import { dataCurta } from '../dominio/datas';
import { digitosParaCentavos, reais } from '../dominio/dinheiro';
import { IconeCategoria, Texto } from './kit';
import { FONTE } from './tema';

const NOME: Record<Situacao, { pagar: string; receber: string }> = {
  pago: { pagar: 'Paga', receber: 'Recebido' },
  atrasado: { pagar: 'Venceu', receber: 'Atrasado' },
  parcial: { pagar: 'Paga em parte', receber: 'Recebido em parte' },
  confirmado: { pagar: 'Em aberto', receber: 'Confirmado' },
  previsto: { pagar: 'Valor estimado', receber: 'Previsto' },
};
export const nomeSituacao = (v: LancamentoVisto) => NOME[v.situacao][v.l.natureza];

export const tituloDe = (v: LancamentoVisto) =>
  v.l.parcelaNumero && v.serie?.totalParcelas ? `${v.l.descricao} ${v.l.parcelaNumero}/${v.serie.totalParcelas}` : v.l.descricao;

/** Marca como pago ou recebido por inteiro, hoje, na conta padrão, com opção de desfazer. */
export function usePagarRapido() {
  const visao = useVisao();
  const gravar = useGravar();
  return async (v: LancamentoVisto) => {
    const conta = contaParaPagar(visao, v);
    if (!conta) { router.push('/contas'); return; }
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const p = registrarPagamento(v, { contaId: conta.id, valor: v.restante, data: visao.hoje, quitar: false });
    const feito = v.l.natureza === 'pagar' ? 'Paga' : 'Recebido';
    await gravar(p.alteracoes, `${feito}: ${tituloDe(v)} (${conta.nome})`, p.desfazer);
  };
}

function BotaoPago({ v }: { v: LancamentoVisto }) {
  const { cores } = useFolego();
  const pagar = usePagarRapido();
  const semMovimento = useReducedMotion();
  const [marcando, setMarcando] = useState(false);
  const escala = useSharedValue(1);
  const estilo = useAnimatedStyle(() => ({ transform: [{ scale: escala.value }] }));
  const feito = v.situacao === 'pago' || marcando;
  const acao = v.l.natureza === 'pagar' ? 'Marcar como paga' : 'Marcar como recebido';
  return (
    <Pressable
      role="button" aria-label={feito ? `${nomeSituacao(v)}: ${tituloDe(v)}` : `${acao}: ${tituloDe(v)}`} disabled={feito}
      onPress={() => {
        setMarcando(true);
        if (!semMovimento) escala.set(withSequence(withTiming(1.25, { duration: 120 }), withTiming(1, { duration: 160 })));
        setTimeout(() => { void pagar(v).finally(() => setMarcando(false)); }, semMovimento ? 0 : 300);
      }}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View style={[estilo, {
        width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
        borderColor: feito ? cores.verde : cores.apoio, backgroundColor: feito ? cores.verde : 'transparent',
      }]}>
        {feito && <Check size={18} strokeWidth={3} color={cores.cartao} />}
      </Animated.View>
    </Pressable>
  );
}

const detalheDe = (v: LancamentoVisto): string =>
  [v.fonte && v.fonte.nome !== v.l.descricao ? v.fonte.nome : null, v.situacao === 'confirmado' && v.l.natureza === 'pagar' ? v.categoria?.nome : nomeSituacao(v)]
    .filter(Boolean).join(' · ');

/** Uma conta na lista: círculo ou deslize marca como pago, toque no resto abre o detalhe. */
export function LinhaLancamento({ v, mostrarData }: { v: LancamentoVisto; mostrarData?: boolean }) {
  const { cores } = useFolego();
  const valor = useValor();
  const pagar = usePagarRapido();
  const deslize = useRef<SwipeableMethods>(null);
  const pago = v.situacao === 'pago';
  const entrada = v.l.natureza === 'receber';
  const quantia = pago ? v.feito : v.restante;
  const linha = (
    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: cores.cartao }}>
      <BotaoPago v={v} />
      <Pressable
        role="link" aria-label={`Abrir ${tituloDe(v)}, ${valor.cheio(quantia)}, ${nomeSituacao(v)}`} onPress={() => router.push(`/lancamento/${v.l.id}`)}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, paddingLeft: 4, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ flex: 1 }}>
          <Texto tipo="forte" linhas={2} {...(pago ? { tom: 'apoio' as const } : {})}>{tituloDe(v)}</Texto>
          <Texto tipo="apoio" {...(v.situacao === 'atrasado' ? { tom: 'vermelho' as const } : {})}>
            {mostrarData || v.situacao === 'atrasado' ? `${detalheDe(v)} · ${dataCurta(v.l.vencimento)}` : detalheDe(v)}
          </Texto>
          {!pago && v.feito > 0 && <Texto tipo="apoio">{entrada ? 'Já entrou' : 'Já paga'} {valor.cheio(v.feito)}</Texto>}
        </View>
        <Texto tipo="forte" tom={pago ? 'apoio' : entrada ? 'verde' : 'texto'}>{valor.cheio(entrada ? quantia : -quantia, true)}</Texto>
      </Pressable>
    </View>
  );
  if (Platform.OS === 'web' || pago) return linha;
  return (
    <Swipeable
      ref={deslize} friction={1.5} leftThreshold={80} overshootFriction={8}
      renderLeftActions={() => (
        <View style={{ flex: 1, backgroundColor: cores.verdeSuave, justifyContent: 'center', paddingLeft: 20, borderRadius: 12 }}>
          <Texto tipo="forte" tom="verde">{entrada ? 'Recebido' : 'Paga'}</Texto>
        </View>
      )}
      onSwipeableOpen={() => { deslize.current?.close(); void pagar(v); }}
    >
      {linha}
    </Swipeable>
  );
}

function ValorEditavel({ v }: { v: LancamentoVisto }) {
  const { cores, oculto } = useFolego();
  const valor = useValor();
  const visao = useVisao();
  const gravar = useGravar();
  const [texto, setTexto] = useState<number | null>(null);
  const editavel = !oculto && v.feito === 0 && v.situacao !== 'pago';
  const salvar = () => {
    if (texto && texto !== v.valor)
      void gravar(editar(visao, v, { ...v.l, valorPrevisto: texto, confirmado: true }, 'so-esta'), 'Valor atualizado.', editar(visao, v, v.l, 'so-esta'));
    setTexto(null);
  };
  if (texto !== null) {
    return (
      <TextInput
        aria-label={`Novo valor de ${tituloDe(v)}`} autoFocus value={reais(texto)} onChangeText={(t) => setTexto(digitosParaCentavos(t))}
        onBlur={() => setTexto(null)} onSubmitEditing={salvar} onKeyPress={(ev) => { if (ev.nativeEvent.key === 'Escape') setTexto(null); }}
        style={{ fontFamily: FONTE.forte, fontSize: 16, color: cores.texto, textAlign: 'right', borderWidth: 1.5, borderColor: cores.marca, borderRadius: 10, padding: 8, width: '100%' }}
      />
    );
  }
  return (
    <Pressable
      role="button" aria-label={`Mudar valor de ${tituloDe(v)}: ${valor.cheio(v.valor)}`} disabled={!editavel} onPress={() => setTexto(v.valor)}
      style={{ minHeight: 44, justifyContent: 'center', width: '100%' }}
    >
      <Texto tipo="forte" style={{ textAlign: 'right' }} tom={v.situacao === 'pago' ? 'apoio' : 'texto'}>{valor.cheio(v.situacao === 'pago' ? v.feito : v.valor)}</Texto>
    </Pressable>
  );
}

/** Tabela do mês para telas largas. O valor é editado na própria linha: Enter salva, Esc desiste. */
export function Tabela({ itens }: { itens: LancamentoVisto[] }) {
  const { cores } = useFolego();
  const valor = useValor();
  const receber = itens[0]?.l.natureza === 'receber';
  const linha = { flexDirection: 'row', alignItems: 'center', gap: 16, borderBottomWidth: 1, borderColor: cores.linha } as const;
  const celulas = (c: ReactNode[]) => [44, 3, 100, 2, 150, 140, 130].map((t, i) => (
    <View key={i} role="cell" style={[t < 10 ? { flex: t } : { width: t }, i > 4 && { alignItems: 'flex-end' }]}>{c[i]}</View>
  ));
  return (
    <View role="table" aria-label={receber ? 'Recebimentos do mês' : 'Contas do mês'}>
      <View role="row" style={[linha, { minHeight: 40 }]}>
        {['', 'Descrição', 'Vencimento', receber ? 'Cliente' : 'Categoria', 'Situação', 'Valor', receber ? 'Falta receber' : 'Falta pagar'].map((t, i) => (
          <View key={i} role="columnheader" style={[[44, 0, 100, 0, 150, 140, 130][i] ? { width: [44, 0, 100, 0, 150, 140, 130][i] } : { flex: i === 1 ? 3 : 2 }, i > 4 && { alignItems: 'flex-end' }]}>
            <Texto tipo="apoio">{t}</Texto>
          </View>
        ))}
      </View>
      {itens.map((v) => (
        <View key={v.l.id} role="row" style={[linha, { minHeight: 56 }]}>
          {celulas([
            <BotaoPago key="p" v={v} />,
            <Pressable key="d" role="link" onPress={() => router.push(`/lancamento/${v.l.id}`)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Texto tipo="forte" tom={v.situacao === 'pago' ? 'apoio' : 'texto'}>{tituloDe(v)}</Texto>
            </Pressable>,
            <Texto key="v">{dataCurta(v.l.vencimento)}</Texto>,
            <View key="c" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {!receber && v.categoria && <IconeCategoria icone={v.categoria.icone} cor={v.categoria.cor} tamanho={32} />}
              <Texto tom="apoio" linhas={1} style={{ flexShrink: 1 }}>{(receber ? v.fonte?.nome : v.categoria?.nome) ?? '—'}</Texto>
            </View>,
            <Texto key="s" tipo="apoio" tom={v.situacao === 'atrasado' ? 'vermelho' : v.situacao === 'pago' ? 'verde' : 'apoio'}>{nomeSituacao(v)}</Texto>,
            <ValorEditavel key="r" v={v} />,
            <Texto key="f" tom={v.restante ? 'texto' : 'apoio'}>{v.restante ? valor.cheio(v.restante) : '—'}</Texto>,
          ])}
        </View>
      ))}
    </View>
  );
}
