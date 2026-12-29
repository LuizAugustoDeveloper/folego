import { router, type Tabs } from 'expo-router';
import { ArrowDownToLine, ArrowUpFromLine, House, LayoutGrid, PiggyBank, Plus, X } from './icones';
import type { ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loja, useEstado, useFolego } from '../contexto';
import { Botao, BotaoIcone, Cartao, Texto, useLargo } from './kit';

const ABAS = {
  index: { titulo: 'Início', icone: House },
  pagar: { titulo: 'Pagar', icone: ArrowUpFromLine },
  receber: { titulo: 'Receber', icone: ArrowDownToLine },
  reserva: { titulo: 'Reserva', icone: PiggyBank },
  mais: { titulo: 'Mais', icone: LayoutGrid },
} as const;

type PropsBarra = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Abas embaixo no celular; menu lateral na web larga. */
export function Navegacao({ state, emitter, navigateToTab }: PropsBarra) {
  const { cores } = useFolego();
  const largo = useLargo();
  const margens = useSafeAreaInsets();
  const itens = state.routes.map((r, i) => {
    const aba = ABAS[r.name as keyof typeof ABAS];
    const ligada = state.index === i;
    const cor = ligada ? cores.marca : cores.apoio;
    return (
      <Pressable
        key={r.key} role="tab" aria-selected={ligada} aria-label={aba.titulo}
        onPress={() => {
          const ev = emitter.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
          if (!ligada && !ev.defaultPrevented) navigateToTab(r.key);
        }}
        style={largo
          ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderRadius: 24, paddingHorizontal: 16, backgroundColor: ligada ? cores.marcaSuave : 'transparent' }
          : { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 56, paddingVertical: 6 }}
      >
        <aba.icone size={24} color={cor} strokeWidth={ligada ? 2.4 : 2} />
        <Texto tipo={largo ? 'forte' : 'apoio'} style={{ color: cor, ...(largo ? {} : { fontSize: 12, lineHeight: 16 }) }}>{aba.titulo}</Texto>
      </Pressable>
    );
  });
  if (!largo) {
    return (
      <View role="tablist" style={{ flexDirection: 'row', backgroundColor: cores.cartao, borderTopWidth: 1, borderColor: cores.linha, paddingBottom: margens.bottom }}>
        {itens}
      </View>
    );
  }
  return (
    <View style={{ width: 240, padding: 20, gap: 24, backgroundColor: cores.cartao, borderRightWidth: 1, borderColor: cores.linha }}>
      <Texto tipo="titulo" tom="marca" style={{ paddingHorizontal: 16 }}>Fôlego</Texto>
      <Botao titulo="Lançar" icone={Plus} onPress={() => router.push('/novo')} />
      <View role="tablist" style={{ gap: 4 }}>{itens}</View>
    </View>
  );
}

export function BotaoMais() {
  const { cores } = useFolego();
  const margens = useSafeAreaInsets();
  if (useLargo()) return null;
  return (
    <Pressable
      role="button" aria-label="Adicionar lançamento" onPress={() => router.push('/novo')}
      style={({ pressed }) => ({
        position: 'absolute', right: 20, bottom: 76 + margens.bottom, width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
        backgroundColor: cores.marca, opacity: pressed ? 0.85 : 1, boxShadow: '0 6px 16px rgba(10, 40, 36, 0.28)',
      })}
    >
      <Plus size={30} color={cores.sobreMarca} />
    </Pressable>
  );
}

/** Mensagem curta no pé da tela, com "Desfazer" quando existe volta. */
export function Avisos() {
  const { cores, aviso, dispensarAviso } = useFolego();
  const margens = useSafeAreaInsets();
  return (
    <View role="status" aria-live="polite" style={{ position: 'absolute', left: 16, right: 16, bottom: 84 + margens.bottom, alignItems: 'center', pointerEvents: 'box-none' }}>
      {aviso && (
        <View key={aviso.chave} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 520, borderRadius: 20, paddingLeft: 20, paddingRight: 6, minHeight: 52, backgroundColor: cores.texto }}>
          <Texto tipo="apoio" style={{ color: cores.fundo, flexShrink: 1, paddingVertical: 8 }}>{aviso.texto}</Texto>
          {aviso.desfazer && (
            <Pressable role="button" onPress={() => { aviso.desfazer!(); }} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
              <Texto tipo="forte" style={{ color: cores.fundo, textDecorationLine: 'underline' }}>Desfazer</Texto>
            </Pressable>
          )}
          <BotaoIcone icone={X} rotulo="Fechar aviso" cor={cores.fundo} onPress={dispensarAviso} />
        </View>
      )}
    </View>
  );
}

/** Só aparece quando há algo que a pessoa precisa saber sobre a sincronização. */
export function Conexao() {
  const { conexao, pendentes, recusas } = useEstado();
  if (recusas.length) {
    return (
      <Cartao tom="amareloSuave">
        <Texto tipo="forte">Algumas alterações não foram aceitas</Texto>
        {recusas.map((r, i) => <Texto key={i} tipo="apoio">{r}</Texto>)}
        <Botao tipo="texto" titulo="Entendi" onPress={loja.dispensarRecusas} />
      </Cartao>
    );
  }
  if (conexao === 'entrar-de-novo') {
    return (
      <Cartao tom="amareloSuave">
        <Texto>Sua sessão terminou. O que você lançar fica guardado aqui e sobe quando você entrar.</Texto>
        <Botao tipo="suave" titulo="Entrar de novo" onPress={() => router.push('/entrar-de-novo')} />
      </Cartao>
    );
  }
  if (conexao === 'offline') {
    return (
      <Texto tipo="apoio" centro>
        Sem conexão agora. {pendentes ? `${pendentes === 1 ? '1 alteração guardada sobe' : `${pendentes} alterações guardadas sobem`} quando a rede voltar.` : 'Pode lançar normalmente.'}
      </Texto>
    );
  }
  return null;
}
