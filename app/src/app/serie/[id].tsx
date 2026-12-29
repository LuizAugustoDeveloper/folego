import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useValor, useVisao } from '../../contexto';
import { dataCurta } from '../../dominio/datas';
import { Barra, Cartao, Tela, Texto, Vazio } from '../../ui/kit';
import { LinhaLancamento } from '../../ui/Linha';

export default function SerieTela() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { lancamentos } = useVisao();
  const valor = useValor();
  const itens = lancamentos.filter((v) => v.l.serieId === id).sort((a, b) => a.l.competencia.localeCompare(b.l.competencia));
  const serie = itens[0]?.serie;
  if (!serie) return <Tela titulo="Parcelas" voltar><Vazio titulo="Nada por aqui" texto="Esta série não tem mais lançamentos." /></Tela>;
  const parcelada = serie.tipo === 'parcelada';
  const abertas = itens.filter((v) => v.restante > 0);
  const falta = abertas.reduce((s, v) => s + v.restante, 0);
  const total = serie.totalParcelas ?? 0;
  return (
    <Tela titulo={serie.descricao} voltar>
      <Cartao>
        {parcelada ? (
          <>
            <Texto tom="apoio">Faltam {abertas.length} de {total} parcelas</Texto>
            <Texto tipo="grande" ajustar>{valor.cheio(falta)}</Texto>
            <Barra parte={(total - abertas.length) / total} rotulo="Parcelas já pagas" />
            {abertas.length > 0 && <Texto tipo="apoio">Última em {dataCurta(abertas.at(-1)!.l.vencimento)}</Texto>}
          </>
        ) : (
          <>
            <Texto tom="apoio">Todo mês, dia {serie.diaVencimento}</Texto>
            <Texto tipo="grande" ajustar>{valor.cheio(serie.valor)}</Texto>
            {serie.encerradaEm && <Texto tipo="apoio">Encerrada em {dataCurta(serie.encerradaEm)}</Texto>}
          </>
        )}
      </Cartao>
      <Cartao><View>{itens.map((v) => <LinhaLancamento key={v.l.id} v={v} mostrarData />)}</View></Cartao>
    </Tela>
  );
}
