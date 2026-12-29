import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useFolego, useGravar, useValor, useVisao } from '../contexto';
import { mesFalado } from '../dominio/datas';
import { percentual, planoAtual, type Plano } from '../dominio/dividas';
import { gravar as alterar, type Estrategia } from '../dominio/tipos';
import { CircleAlert } from '../ui/icones';
import { Botao, CampoValor, Cartao, Opcoes, Tela, Texto, Vazio } from '../ui/kit';

const NOMES: Record<Estrategia, string> = { avalanche: 'Avalanche', bolaDeNeve: 'Bola de neve' };
const EXPLICA: Record<Estrategia, string> = {
  avalanche: 'O extra vai primeiro para a dívida de juros mais altos. É a que paga menos juros no total.',
  bolaDeNeve: 'O extra vai primeiro para a dívida de menor saldo. Uma acaba logo, e a parcela dela passa para a próxima.',
};

export default function TelaPlano() {
  const visao = useVisao();
  const { cores, hoje } = useFolego();
  const valor = useValor();
  const gravar = useGravar();
  const [extra, setExtra] = useState(visao.config.extraDivida);
  const estrategia = visao.config.estrategiaDivida;
  const planos: Record<Estrategia, Plano & { saldo: number }> = {
    avalanche: planoAtual(visao, 'avalanche', extra), bolaDeNeve: planoAtual(visao, 'bolaDeNeve', extra),
  };
  const p = planos[estrategia];
  const outra: Estrategia = estrategia === 'avalanche' ? 'bolaDeNeve' : 'avalanche';
  const nomes = new Map(visao.dividas.map((d) => [d.id, d]));
  const mudou = extra !== visao.config.extraDivida;

  const salvar = (mudanca: Partial<typeof visao.config>, texto: string) =>
    gravar([alterar('configuracoes', { ...visao.config, ...mudanca })], texto, [alterar('configuracoes', visao.config)]);

  if (!p.dividas.length) {
    return (
      <Tela titulo="Plano de quitação" voltar>
        <Vazio titulo="Nada para quitar" texto="Quando houver dívidas em aberto, o plano mostra a ordem e quando cada uma acaba."
          acao={<Botao titulo="Ver dívidas" onPress={() => router.replace('/dividas')} />} />
      </Tela>
    );
  }

  const comparar = (() => {
    const a = planos.avalanche;
    const b = planos.bolaDeNeve;
    if (a.meses === null || b.meses === null) return null;
    const economia = b.juros! - a.juros!;
    const primeira = (x: Plano) => x.dividas[0]?.meses ?? 0;
    if (economia === 0 && a.meses === b.meses) return 'Aqui as duas estratégias dão o mesmo resultado.';
    const partes = [economia > 0 ? `A avalanche paga ${valor.cheio(economia)} a menos de juros` : 'As duas pagam os mesmos juros'];
    if (primeira(b) < primeira(a)) partes.push(`a bola de neve quita a primeira dívida ${primeira(a) - primeira(b)} ${primeira(a) - primeira(b) === 1 ? 'mês' : 'meses'} antes`);
    return `${partes.join('; ')}.`;
  })();

  return (
    <Tela titulo="Plano de quitação" voltar>
      <Cartao style={{ alignItems: 'center', paddingVertical: 24 }}>
        <Texto tom="apoio">{p.fim ? 'Livre das dívidas em' : 'Com este orçamento'}</Texto>
        <Texto tipo="grande" ajustar centro>{p.fim ? mesFalado(p.fim, hoje).toLowerCase() : 'não fecha'}</Texto>
        <Texto centro>
          {p.fim
            ? `${p.meses} ${p.meses === 1 ? 'mês' : 'meses'} pagando ${valor.cheio(p.orcamento)} por mês. Juros até lá: ${valor.cheio(p.juros!)}.`
            : 'Os juros consomem o que vai para as dívidas por mês. Um extra maior ou juros renegociados mudam isso.'}
        </Texto>
      </Cartao>

      <Cartao>
        <Opcoes rotulo="Estratégia" valor={estrategia} onChange={(e) => void salvar({ estrategiaDivida: e }, `Plano pela ${NOMES[e].toLowerCase()}.`)}
          opcoes={[{ valor: 'avalanche', titulo: NOMES.avalanche }, { valor: 'bolaDeNeve', titulo: NOMES.bolaDeNeve }]} />
        <Texto>{EXPLICA[estrategia]}</Texto>
        {comparar && <Texto tipo="apoio">{comparar}</Texto>}
        {planos[outra].fim && p.fim && (
          <Texto tipo="apoio">Pela {NOMES[outra].toLowerCase()}: livre em {mesFalado(planos[outra].fim!, hoje).toLowerCase()}, {valor.cheio(planos[outra].juros!)} de juros.</Texto>
        )}
      </Cartao>

      <Cartao>
        <CampoValor rotulo="Extra por mês, além das parcelas" valor={extra} onChange={setExtra}
          dica={`Parcelas mínimas: ${valor.cheio(p.orcamento - extra)} por mês. O extra é um plano: quando adiantar, atualize o saldo da dívida.`} />
        {mudou && <Botao titulo="Guardar este extra no plano" onPress={() => void salvar({ extraDivida: extra }, 'Extra guardado.')} />}
      </Cartao>

      <Cartao style={{ gap: 0 }}>
        <Texto tipo="secao" titulo>Ordem de quitação</Texto>
        {p.dividas.map((r, i) => {
          const d = nomes.get(r.id);
          return (
            <View key={r.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 64, paddingVertical: 8, borderBottomWidth: 1, borderColor: cores.linha }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: cores.marcaSuave, alignItems: 'center', justifyContent: 'center' }}>
                {r.quitadaEm ? <Texto tipo="forte" tom="marca">{i + 1}</Texto> : <CircleAlert size={18} color={cores.amarelo} />}
              </View>
              <View style={{ flex: 1 }}>
                <Texto tipo="forte">{d?.nome ?? '—'}</Texto>
                <Texto tipo="apoio">{d ? `${percentual(d.jurosMes)} ao mês · ` : ''}{r.quitadaEm ? `acaba em ${mesFalado(r.quitadaEm, hoje).toLowerCase()}` : 'não acaba com este orçamento'}</Texto>
              </View>
              {r.juros !== null && (
                <View style={{ alignItems: 'flex-end' }}>
                  <Texto tipo="apoio">juros</Texto>
                  <Texto tipo="forte">{valor.cheio(r.juros)}</Texto>
                </View>
              )}
            </View>
          );
        })}
      </Cartao>

      <Cartao>
        <Texto tipo="secao" titulo>Como calculamos</Texto>
        <Texto tipo="apoio">
          Mês a mês, a partir do mês que vem: cada dívida soma os juros do mês sobre o saldo; todas recebem a parcela mínima; o que sobra
          do orçamento vai para a dívida da vez. Quando uma acaba, a parcela dela continua indo para as outras. O saldo de cada dívida é
          o último que você informou (o do cheque especial vem da conta).
        </Texto>
      </Cartao>
    </Tela>
  );
}
