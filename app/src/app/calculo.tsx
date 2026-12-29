import { router } from 'expo-router';
import { View } from 'react-native';
import { useFolego, useValor, useVisao } from '../contexto';
import { calcularDisponivel } from '../dominio/calculo';
import { dataFalada, diaDoMes } from '../dominio/datas';
import { Botao, Cartao, Tela, Texto } from '../ui/kit';

export default function Calculo() {
  const { cores } = useFolego();
  const { disponivel: d, config, saldo, aporteRestante, hoje, lancamentos } = useVisao();
  const valor = useValor();
  // A mesma conta, parando no dia mais apertado, para mostrar de onde vem o número.
  const ate = calcularDisponivel({
    hoje, ate: d.diaApertado, saldo, aporte: aporteRestante, margem: config.margemSeguranca, alertaPorDia: config.alertaPorDia,
    incluirPrevistas: config.incluirPrevistas,
    itens: lancamentos.map((v) => ({ natureza: v.l.natureza, vencimento: v.l.vencimento, restante: v.restante, confirmado: v.l.confirmado })),
  });
  const previstas = lancamentos.filter((v) => v.l.natureza === 'receber' && v.restante > 0 && !v.l.confirmado && v.l.vencimento >= hoje && v.l.vencimento <= d.ate)
    .reduce((s, v) => s + v.restante, 0);
  const linhas: [string, number][] = [
    ['Saldo em conta', saldo], ['Vai entrar', ate.aReceber], ['Vai sair', -ate.aPagar],
    ['Reserva deste mês, ainda não guardada', -aporteRestante], ['Margem de segurança', -config.margemSeguranca],
  ];
  const mesmoDia = d.diaApertado === d.ate;
  return (
    <Tela titulo="Como calculamos" voltar>
      <Cartao>
        <Texto>
          {mesmoDia
            ? `Somamos tudo o que entra e sai até o dia ${diaDoMes(d.ate)}.`
            : `O ponto mais apertado até o dia ${diaDoMes(d.ate)} é ${dataFalada(d.diaApertado, hoje).toLowerCase()}. É ele que define quanto dá para gastar agora.`}
        </Texto>
        {linhas.map(([t, v]) => (
          <View key={t} style={{ flexDirection: 'row', gap: 12, justifyContent: 'space-between' }}>
            <Texto style={{ flex: 1 }} tom="apoio">{t}</Texto>
            <Texto tipo="forte">{valor.cheio(v, true)}</Texto>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'space-between', borderTopWidth: 1, borderColor: cores.linha, paddingTop: 12 }}>
          <Texto tipo="forte" style={{ flex: 1 }}>{d.sobraMinima < 0 ? 'Falta' : 'Disponível'}</Texto>
          <Texto tipo="secao">{valor.cheio(d.sobraMinima)}</Texto>
        </View>
      </Cartao>
      {!mesmoDia && <Texto tom="apoio">No fim do mês a sobra seria {valor.cheio(d.sobraFinal)}, mas parte desse dinheiro ainda não entrou.</Texto>}
      {previstas > 0 && !config.incluirPrevistas && <Texto tom="apoio">Ficaram de fora {valor.cheio(previstas)} de receitas previstas e ainda não confirmadas.</Texto>}
      <Botao tipo="suave" titulo="Mudar margem e regras" onPress={() => router.push('/ajustes')} />
    </Tela>
  );
}
