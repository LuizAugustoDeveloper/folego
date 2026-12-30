import { useId, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Rect } from 'react-native-svg';
import { useFolego } from '../contexto';
import { MESES } from '../dominio/datas';
import type { DiaProjetado } from '../dominio/projecao';
import { Texto } from './kit';

const ALTURA = 150;
const FOLGA = 12;

/**
 * O saldo de cada dia, em degraus: ele só muda no dia em que algo entra ou sai.
 * Passar o mouse ou o dedo escolhe um dia; quem usa a tela mostra o que há nele.
 */
export function GraficoSaldo({ dias, menor, escolhido, onEscolher, rotulo }: {
  dias: DiaProjetado[]; menor: DiaProjetado; escolhido: number | null; onEscolher: (i: number | null) => void; rotulo: string;
}) {
  const { cores } = useFolego();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [largura, setLargura] = useState(0);
  const saldos = dias.map((d) => d.saldo);
  // O zero está sempre no desenho: sem ele, uma queda pequena pareceria um tombo.
  const [topo, piso] = [Math.max(0, ...saldos), Math.min(0, ...saldos)];
  const passo = largura / dias.length;
  const x = (i: number) => (i + 0.5) * passo;
  const y = (v: number) => FOLGA + ((topo - v) / (topo - piso || 1)) * (ALTURA - 2 * FOLGA);
  const linha = dias.map((d, i) => `${i ? `H${i * passo}V${y(d.saldo)}` : `M0 ${y(d.saldo)}`}`).join('') + `H${largura}`;
  const area = `${linha}V${y(0)}H0Z`;
  const iMenor = dias.indexOf(menor);
  const marcado = escolhido ?? iMenor;
  const escolher = (px: number) => { if (passo) onEscolher(Math.min(dias.length - 1, Math.max(0, Math.floor(px / passo)))); };
  const meses = dias.flatMap((d, i) => (d.data.endsWith('-01') && x(i) > 44 && x(i) < largura - 24 ? [{ i, nome: MESES[+d.data.slice(5, 7) - 1]!.slice(0, 3) }] : []));

  return (
    <View style={{ gap: 4 }}>
      <View
        role="img" aria-label={rotulo} style={{ height: ALTURA, cursor: 'pointer' }}
        onLayout={(e) => setLargura(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => escolher(e.nativeEvent.locationX)}
        onResponderMove={(e) => escolher(e.nativeEvent.locationX)}
        onPointerMove={(e) => { if (e.nativeEvent.pointerType === 'mouse') escolher(e.nativeEvent.offsetX); }}
        onPointerLeave={(e) => { if (e.nativeEvent.pointerType === 'mouse') onEscolher(null); }}
      >
        {largura > 0 && (
          <Svg width={largura} height={ALTURA} style={{ pointerEvents: 'none' }}>
            <Defs>
              <ClipPath id={`${id}a`}><Rect x={0} y={0} width={largura} height={y(0)} /></ClipPath>
              <ClipPath id={`${id}b`}><Rect x={0} y={y(0)} width={largura} height={ALTURA - y(0)} /></ClipPath>
            </Defs>
            {meses.map((m) => <Line key={m.i} x1={m.i * passo} x2={m.i * passo} y1={0} y2={ALTURA} stroke={cores.linha} strokeWidth={1} />)}
            <G clipPath={`url(#${id}a)`}><Path d={area} fill={cores.marcaSuave} /></G>
            <G clipPath={`url(#${id}b)`}><Path d={area} fill={cores.vermelhoSuave} /></G>
            <Line x1={0} x2={largura} y1={y(0)} y2={y(0)} stroke={cores.apoio} strokeWidth={1} />
            <Path d={linha} fill="none" stroke={cores.marca} strokeWidth={2} strokeLinejoin="round" />
            {escolhido !== null && <Line x1={x(marcado)} x2={x(marcado)} y1={0} y2={ALTURA} stroke={cores.apoio} strokeWidth={1} />}
            <Circle cx={x(marcado)} cy={y(dias[marcado]!.saldo)} r={5} fill={cores.marca} stroke={cores.cartao} strokeWidth={2} />
          </Svg>
        )}
      </View>
      <View style={{ height: 20 }} aria-hidden>
        <Texto tipo="apoio" style={{ position: 'absolute', left: 0 }}>hoje</Texto>
        {meses.map((m) => <Texto key={m.i} tipo="apoio" style={{ position: 'absolute', left: m.i * passo }}>{m.nome}</Texto>)}
      </View>
    </View>
  );
}
