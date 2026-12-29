import { useFonts } from 'expo-font';
import { Nunito_400Regular } from '@expo-google-fonts/nunito/400Regular';
import { Nunito_600SemiBold } from '@expo-google-fonts/nunito/600SemiBold';
import { Nunito_700Bold } from '@expo-google-fonts/nunito/700Bold';
import { Nunito_800ExtraBold } from '@expo-google-fonts/nunito/800ExtraBold';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provedor, ProvedorVisao, loja, useEstado, useFolego } from '../contexto';
import { Entrada } from '../ui/Entrada';
import { Botao, Texto } from '../ui/kit';
import { Avisos } from '../ui/Navegacao';

void SplashScreen.preventAutoHideAsync();

// Tela nova precisa entrar aqui: rota fora da lista abre mesmo sem sessão (o teste rotas.test.ts confere).
const INTERNAS = [
  'ajustes', 'calculo', 'cartoes', 'categorias', 'clientes', 'conferir', 'contas', 'dividas', 'entrar-de-novo', 'importar', 'plano', 'primeiros-passos', 'senha',
  'cartao/[id]', 'compra/[id]', 'divida/[id]', 'lancamento/[id]', 'serie/[id]',
];

export default function Raiz() {
  const [fontes, erro] = useFonts({ Nunito_400Regular, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold });
  if (!fontes && !erro) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Provedor>
          <ProvedorVisao>
            <Rotas />
          </ProvedorVisao>
        </Provedor>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Rotas() {
  const { cores, noEscuro } = useFolego();
  const { fase, carregado } = useEstado();

  useEffect(() => { void SystemUI.setBackgroundColorAsync(cores.fundo); }, [cores.fundo]);
  useEffect(() => { if (fase !== 'abrindo') void SplashScreen.hideAsync(); }, [fase]);

  if (fase === 'abrindo') {
    return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: cores.fundo }}><ActivityIndicator color={cores.marca} accessibilityLabel="Abrindo" /></View>;
  }
  if (fase === 'dentro' && !carregado) return <Esperando />;
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <StatusBar style={noEscuro ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: cores.fundo } }}>
        <Stack.Protected guard={fase === 'dentro'}>
          <Stack.Screen name="(abas)" />
          <Stack.Screen name="novo" options={{ presentation: 'modal' }} />
          {INTERNAS.map((nome) => <Stack.Screen key={nome} name={nome} />)}
        </Stack.Protected>
        <Stack.Protected guard={fase === 'fora'}>
          <Stack.Screen name="entrar" />
        </Stack.Protected>
      </Stack>
      <Avisos />
    </View>
  );
}

/**
 * Antes da primeira descida nenhuma tela abre: "nada a pagar" seria mentira, e um formulário
 * montado com dados vazios poderia gravar por cima dos verdadeiros.
 */
function Esperando() {
  const { cores } = useFolego();
  const { conexao } = useEstado();
  if (conexao === 'entrar-de-novo') return <Entrada />;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: cores.fundo }}>
      {conexao === 'offline' ? (
        <>
          <Texto tipo="secao" centro>Ainda não consegui buscar seus dados</Texto>
          <Texto tom="apoio" centro>Confira a conexão e tente de novo.</Texto>
          <Botao titulo="Tentar de novo" onPress={() => void loja.sincronizar()} />
        </>
      ) : (
        <>
          <ActivityIndicator color={cores.marca} accessibilityLabel="Buscando seus dados" />
          <Texto tom="apoio">Buscando seus dados…</Texto>
        </>
      )}
    </View>
  );
}
