import { router } from 'expo-router';
import { ArrowLeft, Banknote, Car, Check, CreditCard, Ellipsis, HeartPulse, House, Landmark, PartyPopper, Users, Wrench, Baby, ShoppingBag, Dumbbell, GraduationCap, PawPrint, Plane, Utensils, type LucideIcon } from './icones';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFolego } from '../contexto';
import { digitosParaCentavos, reais } from '../dominio/dinheiro';
import { CORES_CATEGORIA, FONTE, LARGO, type Cores } from './tema';

export const useLargo = () => useWindowDimensions().width >= LARGO;

type Tom = 'texto' | 'apoio' | 'marca' | 'verde' | 'amarelo' | 'vermelho' | 'sobreMarca' | 'sobreDestaque' | 'apoioDestaque';
const TIPOS = {
  numero: { fontFamily: FONTE.pesada, fontSize: 56, lineHeight: 66, letterSpacing: -1.5 },
  grande: { fontFamily: FONTE.pesada, fontSize: 32, lineHeight: 40, letterSpacing: -0.5 },
  titulo: { fontFamily: FONTE.pesada, fontSize: 24, lineHeight: 32 },
  secao: { fontFamily: FONTE.forte, fontSize: 18, lineHeight: 26 },
  corpo: { fontFamily: FONTE.normal, fontSize: 16, lineHeight: 24 },
  forte: { fontFamily: FONTE.forte, fontSize: 16, lineHeight: 24 },
  apoio: { fontFamily: FONTE.normal, fontSize: 14, lineHeight: 20 },
} satisfies Record<string, TextStyle>;

export function Texto({ tipo = 'corpo', tom, centro, style, children, titulo, linhas, ajustar }: {
  tipo?: keyof typeof TIPOS; tom?: Tom; centro?: boolean; style?: StyleProp<TextStyle>; children: ReactNode;
  titulo?: boolean; linhas?: number; ajustar?: boolean;
}) {
  const { cores } = useFolego();
  const numerico: TextStyle = { fontVariant: ['tabular-nums'] };
  return (
    <Text
      {...(titulo ? { role: 'heading' as const } : {})}
      {...(linhas ? { numberOfLines: linhas } : {})}
      {...(ajustar ? { numberOfLines: 1, adjustsFontSizeToFit: true } : {})}
      style={[TIPOS[tipo], numerico, { color: cores[tom ?? (tipo === 'apoio' ? 'apoio' : 'texto')] }, centro && { textAlign: 'center' }, style]}
    >
      {children}
    </Text>
  );
}

/** Página com rolagem, largura confortável de leitura e, quando não é uma aba, botão de voltar. */
export function Tela({ titulo, voltar, acao, children, largura = 640, rodape }: {
  titulo?: string; voltar?: boolean; acao?: ReactNode; children: ReactNode; largura?: number; rodape?: ReactNode;
}) {
  const { cores } = useFolego();
  const margens = useSafeAreaInsets();
  const largo = useLargo();
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          paddingTop: margens.top + (largo ? 32 : 16), paddingHorizontal: 20, gap: 20,
          paddingBottom: (rodape ? 24 : 120) + margens.bottom, width: '100%', maxWidth: largura + 40, alignSelf: 'center',
        }}
      >
        {(titulo || voltar) && (
          <View style={e.cabecalho}>
            {voltar && <BotaoIcone icone={ArrowLeft} rotulo="Voltar" onPress={fechar} />}
            <Texto tipo="titulo" titulo style={{ flex: 1 }}>{titulo ?? ''}</Texto>
            {acao}
          </View>
        )}
        {children}
      </ScrollView>
      {rodape && (
        <View style={{ padding: 16, paddingBottom: 16 + margens.bottom, borderTopWidth: 1, borderColor: cores.linha, backgroundColor: cores.cartao }}>
          <View style={{ width: '100%', maxWidth: largura, alignSelf: 'center' }}>{rodape}</View>
        </View>
      )}
    </View>
  );
}

export const fechar = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function Cartao({ children, style, tom }: { children: ReactNode; style?: StyleProp<ViewStyle>; tom?: 'amareloSuave' | 'vermelhoSuave' | 'marcaSuave' | 'destaque' }) {
  const { cores } = useFolego();
  return <View style={[e.cartao, { backgroundColor: cores[tom ?? 'cartao'] }, style]}>{children}</View>;
}

export function Botao({ titulo, onPress, tipo = 'cheio', icone: Icone, desligado, ocupado }: {
  titulo: string; onPress: () => void; tipo?: 'cheio' | 'suave' | 'texto' | 'perigo' | 'destaque'; icone?: LucideIcon; desligado?: boolean; ocupado?: boolean;
}) {
  const { cores } = useFolego();
  const fundo = { cheio: cores.marca, suave: cores.marcaSuave, texto: 'transparent', perigo: cores.vermelhoSuave, destaque: cores.sobreDestaque }[tipo];
  const frente = { cheio: cores.sobreMarca, suave: cores.marca, texto: cores.marca, perigo: cores.vermelho, destaque: cores.destaque }[tipo];
  const parado = desligado || ocupado;
  return (
    <Pressable
      role="button" disabled={!!parado} aria-disabled={!!parado} aria-busy={!!ocupado} onPress={onPress}
      style={({ pressed }) => [e.botao, { backgroundColor: fundo, opacity: parado ? 0.5 : pressed ? 0.8 : 1 }]}
    >
      {Icone && <Icone size={20} color={frente} />}
      <Text style={[TIPOS.forte, { color: frente, textAlign: 'center' }]}>{ocupado ? 'Só um instante…' : titulo}</Text>
    </Pressable>
  );
}

export function BotaoIcone({ icone: Icone, rotulo, onPress, cor }: { icone: LucideIcon; rotulo: string; onPress: () => void; cor?: string }) {
  const { cores } = useFolego();
  return (
    <Pressable role="button" aria-label={rotulo} onPress={onPress} style={({ pressed }) => [e.icone, { opacity: pressed ? 0.6 : 1 }]}>
      <Icone size={24} color={cor ?? cores.apoio} />
    </Pressable>
  );
}

/** Opções lado a lado. Quebra linha em vez de cortar quando a fonte está ampliada. */
export function Opcoes<T extends string>({ rotulo, opcoes, valor, onChange }: {
  rotulo: string; opcoes: { valor: T; titulo: string; icone?: ReactNode }[]; valor: T | null; onChange: (v: T) => void;
}) {
  const { cores } = useFolego();
  return (
    <View role="radiogroup" aria-label={rotulo} style={e.opcoes}>
      {opcoes.map((o) => {
        const ligada = o.valor === valor;
        return (
          <Pressable
            key={o.valor} role="radio" aria-checked={ligada} onPress={() => onChange(o.valor)}
            style={({ pressed }) => [e.opcao, {
              backgroundColor: ligada ? cores.marca : cores.cartao, borderColor: ligada ? cores.marca : cores.linha, opacity: pressed ? 0.8 : 1,
            }]}
          >
            {o.icone}
            <Text style={{ fontFamily: FONTE.media, fontSize: 15, lineHeight: 22, color: ligada ? cores.sobreMarca : cores.texto }}>{o.titulo}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Campo({ rotulo, dica, erro, ...resto }: TextInputProps & { rotulo: string; dica?: string; erro?: string | null }) {
  const { cores } = useFolego();
  const [foco, setFoco] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Texto tipo="forte">{rotulo}</Texto>
      <TextInput
        aria-label={rotulo} placeholderTextColor={cores.apoio} {...resto}
        onFocus={(ev) => { setFoco(true); resto.onFocus?.(ev); }}
        onBlur={(ev) => { setFoco(false); resto.onBlur?.(ev); }}
        style={[e.campo, semContorno, TIPOS.corpo, { lineHeight: undefined, color: cores.texto, backgroundColor: cores.cartao, borderColor: erro ? cores.vermelho : foco ? cores.marca : cores.linha }]}
      />
      {erro ? <View role="alert"><Texto tipo="apoio" tom="vermelho">{erro}</Texto></View> : dica ? <Texto tipo="apoio">{dica}</Texto> : null}
    </View>
  );
}

/** Dinheiro digitado como em maquininha: os números entram pela direita. */
export function CampoValor({ rotulo, valor, onChange, grande, autoFocus, negativo, dica }: {
  rotulo: string; valor: number; onChange: (c: number) => void; grande?: boolean; autoFocus?: boolean; negativo?: boolean; dica?: string;
}) {
  const { cores } = useFolego();
  const [foco, setFoco] = useState(false);
  // Ao entrar no campo, o primeiro número digitado troca o valor que já estava lá.
  const trocar = useRef(false);
  const fim = reais(negativo ? -valor : valor);
  const digitou = (t: string) => {
    onChange(digitosParaCentavos(trocar.current && t.startsWith(fim) ? t.slice(fim.length) : t));
    trocar.current = false;
  };
  return (
    <View style={{ gap: 6 }}>
      <Texto tipo={grande ? 'apoio' : 'forte'} centro={!!grande}>{rotulo}</Texto>
      <TextInput
        aria-label={rotulo} value={fim} inputMode="numeric" autoFocus={!!autoFocus} selection={{ start: fim.length, end: fim.length }}
        onChangeText={digitou} onFocus={() => { trocar.current = true; setFoco(true); }} onBlur={() => setFoco(false)}
        style={grande
          ? [TIPOS.numero, semContorno, { lineHeight: undefined, fontSize: 44, textAlign: 'center', color: valor ? cores.texto : cores.apoio, paddingVertical: 8, width: '100%' }]
          : [e.campo, semContorno, TIPOS.forte, { lineHeight: undefined, color: cores.texto, backgroundColor: cores.cartao, borderColor: foco ? cores.marca : cores.linha }]}
      />
      {dica && <Texto tipo="apoio" centro={!!grande}>{dica}</Texto>}
    </View>
  );
}

export function Interruptor({ titulo, dica, valor, onChange }: { titulo: string; dica?: string; valor: boolean; onChange: (v: boolean) => void }) {
  const { cores } = useFolego();
  return (
    <Pressable role="switch" aria-checked={valor} aria-label={titulo} onPress={() => onChange(!valor)} style={e.linha}>
      <View style={{ flex: 1 }}>
        <Texto tipo="forte">{titulo}</Texto>
        {dica && <Texto tipo="apoio">{dica}</Texto>}
      </View>
      <View style={{ width: 52, height: 32, borderRadius: 16, padding: 3, backgroundColor: valor ? cores.marca : cores.suave, borderWidth: 1, borderColor: valor ? cores.marca : cores.apoio }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: valor ? cores.sobreMarca : cores.apoio, marginLeft: valor ? 20 : 0 }} />
      </View>
    </Pressable>
  );
}

export function Caixinha({ titulo, detalhe, valor, onChange }: { titulo: string; detalhe?: string; valor: boolean; onChange: (v: boolean) => void }) {
  const { cores } = useFolego();
  return (
    <Pressable role="checkbox" aria-checked={valor} aria-label={titulo} onPress={() => onChange(!valor)} style={e.linha}>
      <View style={[e.caixa, { borderColor: valor ? cores.marca : cores.apoio, backgroundColor: valor ? cores.marca : 'transparent' }]}>
        {valor && <Check size={18} color={cores.sobreMarca} />}
      </View>
      <Texto style={{ flex: 1 }}>{titulo}</Texto>
      {detalhe && <Texto tipo="forte">{detalhe}</Texto>}
    </Pressable>
  );
}

export function Barra({ parte, rotulo }: { parte: number; rotulo: string }) {
  const { cores } = useFolego();
  const pct = Math.round(Math.min(1, Math.max(0, parte)) * 100);
  return (
    <View role="progressbar" aria-label={rotulo} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      style={{ height: 10, borderRadius: 5, backgroundColor: cores.suave, overflow: 'hidden' }}>
      <View style={{ width: `${pct}%`, height: 10, borderRadius: 5, backgroundColor: cores.marca }} />
    </View>
  );
}

export const ICONES: Record<string, LucideIcon> = {
  casa: House, saude: HeartPulse, familia: Users, carro: Car, banco: Landmark, cartao: CreditCard, filhos: Baby,
  servicos: Wrench, lazer: PartyPopper, outros: Ellipsis, dinheiro: Banknote, compras: ShoppingBag, academia: Dumbbell,
  estudo: GraduationCap, pet: PawPrint, viagem: Plane, comida: Utensils,
};

export function useCorCategoria() {
  const { noEscuro } = useFolego();
  return (cor: string | undefined) => (CORES_CATEGORIA[cor ?? 'cinza'] ?? CORES_CATEGORIA.cinza!)[noEscuro ? 1 : 0];
}

export function IconeCategoria({ icone, cor, tamanho = 44 }: { icone: string | undefined; cor: string | undefined; tamanho?: number }) {
  const { cores } = useFolego();
  const Icone = ICONES[icone ?? ''] ?? Ellipsis;
  return (
    <View style={{ width: tamanho, height: tamanho, borderRadius: tamanho / 2, backgroundColor: cores.suave, alignItems: 'center', justifyContent: 'center' }}>
      <Icone size={tamanho * 0.48} color={useCorCategoria()(cor)} />
    </View>
  );
}

export function Vazio({ titulo, texto, acao }: { titulo: string; texto: string; acao?: ReactNode }) {
  return (
    <Cartao style={{ alignItems: 'center', gap: 8, paddingVertical: 32 }}>
      <Texto tipo="secao" centro>{titulo}</Texto>
      <Texto tom="apoio" centro>{texto}</Texto>
      {acao}
    </Cartao>
  );
}

/** Tira o contorno padrão do navegador; o foco aparece na borda do campo. */
const semContorno = Platform.select({ web: { outlineStyle: 'none' } as unknown as TextStyle, default: {} });
export type { Cores };

const e = StyleSheet.create({
  cabecalho: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  cartao: { borderRadius: 24, padding: 20, gap: 12 },
  botao: { minHeight: 52, borderRadius: 26, paddingHorizontal: 24, paddingVertical: 12, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  icone: { minWidth: 44, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  opcoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opcao: { minHeight: 44, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', gap: 8, alignItems: 'center' },
  campo: { minHeight: 52, borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 16, paddingVertical: 12 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  caixa: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
