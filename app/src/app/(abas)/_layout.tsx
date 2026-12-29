import { Redirect, Tabs } from 'expo-router';
import { View } from 'react-native';
import { useVisao } from '../../contexto';
import { useLargo } from '../../ui/kit';
import { BotaoMais, Navegacao } from '../../ui/Navegacao';

export default function Abas() {
  const { config, contas } = useVisao();
  const largo = useLargo();

  if (!config.primeirosPassosFeitos && contas.length === 0) return <Redirect href="/primeiros-passos" />;

  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{ headerShown: false, tabBarPosition: largo ? 'left' : 'bottom' }}
        tabBar={(p) => <Navegacao {...p} />}
      >
        <Tabs.Screen name="index" options={{ title: 'Início' }} />
        <Tabs.Screen name="pagar" options={{ title: 'Pagar' }} />
        <Tabs.Screen name="receber" options={{ title: 'Receber' }} />
        <Tabs.Screen name="reserva" options={{ title: 'Reserva' }} />
        <Tabs.Screen name="mais" options={{ title: 'Mais' }} />
      </Tabs>
      <BotaoMais />
    </View>
  );
}
