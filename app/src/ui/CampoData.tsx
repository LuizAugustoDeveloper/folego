import { CalendarDays, ChevronLeft, ChevronRight } from './icones';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFolego } from '../contexto';
import { MESES, dataFalada, dataNoMes, diaDaSemana, diaDoMes, fimDoMes, inicioDoMes, maiuscula, somarDias, somarMeses } from '../dominio/datas';
import type { Data } from '../dominio/tipos';
import { BotaoIcone, Cartao, Opcoes, Texto } from './kit';

/** Hoje e amanhã num toque; o calendário abre para o resto. */
export function CampoData({ rotulo, valor, onChange, ate }: { rotulo: string; valor: Data; onChange: (d: Data) => void; ate?: Data }) {
  const { cores, hoje } = useFolego();
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(inicioDoMes(valor));
  const amanha = somarDias(hoje, 1);
  const atalho = valor === hoje ? 'hoje' : valor === amanha ? 'amanha' : 'outra';
  const vazios = diaDaSemana(mes);
  const total = diaDoMes(fimDoMes(mes));

  return (
    <View style={{ gap: 8 }}>
      <Texto tipo="forte">{rotulo}</Texto>
      <Opcoes
        rotulo={rotulo} valor={atalho}
        opcoes={[
          { valor: 'hoje', titulo: 'Hoje' },
          ...(!ate || amanha <= ate ? [{ valor: 'amanha' as const, titulo: 'Amanhã' }] : []),
          {
            valor: 'outra', titulo: atalho === 'outra' ? dataFalada(valor, hoje) : 'Outro dia',
            icone: <CalendarDays size={18} color={atalho === 'outra' ? cores.sobreMarca : cores.apoio} />,
          },
        ]}
        onChange={(o) => {
          if (o === 'outra') { setMes(inicioDoMes(valor)); setAberto(!aberto); return; }
          setAberto(false);
          onChange(o === 'hoje' ? hoje : amanha);
        }}
      />
      {aberto && (
        <Cartao style={{ padding: 12, maxWidth: 380 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BotaoIcone icone={ChevronLeft} rotulo="Mês anterior" onPress={() => setMes(somarMeses(mes, -1))} />
            <Texto tipo="forte" centro style={{ flex: 1 }}>{maiuscula(MESES[+mes.slice(5, 7) - 1]!)} de {mes.slice(0, 4)}</Texto>
            <BotaoIcone icone={ChevronRight} rotulo="Próximo mês" onPress={() => setMes(somarMeses(mes, 1))} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
              <View key={`s${i}`} style={{ width: '14.28%', alignItems: 'center' }}><Texto tipo="apoio">{d}</Texto></View>
            ))}
            {Array.from({ length: vazios }, (_, i) => <View key={`v${i}`} style={{ width: '14.28%' }} />)}
            {Array.from({ length: total }, (_, i) => {
              const dia = dataNoMes(mes, i + 1);
              const ligado = dia === valor;
              const fora = !!ate && dia > ate;
              return (
                <Pressable
                  key={dia} role="button" aria-label={dataFalada(dia, hoje)} aria-selected={ligado} disabled={fora}
                  onPress={() => { onChange(dia); setAberto(false); }}
                  style={{ width: '14.28%', height: 44, alignItems: 'center', justifyContent: 'center', opacity: fora ? 0.35 : 1 }}
                >
                  <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: ligado ? cores.marca : dia === hoje ? cores.marcaSuave : 'transparent' }}>
                    <Texto tipo={ligado ? 'forte' : 'corpo'} tom={ligado ? 'sobreMarca' : 'texto'}>{i + 1}</Texto>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Cartao>
      )}
    </View>
  );
}
