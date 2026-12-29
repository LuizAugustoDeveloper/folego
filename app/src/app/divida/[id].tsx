import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useFolego, useGravar, useValor, useVisao } from '../../contexto';
import { dataCurta, mesFalado } from '../../dominio/datas';
import { lerPercentual, NOMES_TIPO, novaDivida, parcelamentosSemDivida, percentual, planoAtual, saldoPelasParcelas } from '../../dominio/dividas';
import { gravar as alterar, type Divida, type TipoDivida } from '../../dominio/tipos';
import { Pencil, Trash2 } from '../../ui/icones';
import { Botao, BotaoIcone, Campo, CampoValor, Cartao, Opcoes, Tela, Texto, Vazio, fechar } from '../../ui/kit';

export default function TelaDivida() {
  const { id, serie } = useLocalSearchParams<{ id: string; serie?: string }>();
  const visao = useVisao();
  const [editando, setEditando] = useState(false);
  const d = visao.dividas.find((x) => x.id === id);
  if (id === 'novo') return <Tela titulo="Nova dívida" voltar><Formulario serieId={serie} /></Tela>;
  if (!d) return <Tela titulo="Dívida" voltar><Vazio titulo="Não está mais aqui" texto="Esta dívida foi excluída." /></Tela>;
  if (editando) return <Tela titulo={d.nome} voltar><Formulario d={d} pronto={() => setEditando(false)} /></Tela>;
  return (
    <Tela titulo={d.nome} voltar acao={<BotaoIcone icone={Pencil} rotulo="Editar dívida" onPress={() => setEditando(true)} />}>
      <Detalhe d={d} />
    </Tela>
  );
}

function Detalhe({ d }: { d: Divida }) {
  const visao = useVisao();
  const { hoje } = useFolego();
  const valor = useValor();
  const gravar = useGravar();
  const [novoSaldo, setNovoSaldo] = useState<number | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const conta = d.contaId ? visao.contas.find((c) => c.conta.id === d.contaId) : undefined;
  const saldo = conta ? Math.max(0, -conta.saldo) : d.saldoDevedor;
  const plano = planoAtual(visao);
  const r = plano.dividas.find((x) => x.id === d.id);
  const serie = d.serieId ? visao.lancamentos.find((v) => v.serie?.id === d.serieId)?.serie : undefined;
  const antigo = !conta && !d.quitadaEm && d.saldoEm < visao.hoje.slice(0, 8) + '01';

  const salvar = (mudanca: Partial<Divida>, texto: string) => gravar([alterar('dividas', { ...d, ...mudanca })], texto, [alterar('dividas', d)]);

  return (
    <>
      <Cartao style={{ alignItems: 'center', paddingVertical: 24 }}>
        <Texto tom="apoio">{d.quitadaEm ? 'Quitada' : conta ? `Saldo negativo em ${conta.conta.nome}` : `Saldo em ${dataCurta(d.saldoEm)}`}</Texto>
        <Texto tipo="numero" ajustar centro>{valor.inteiro(d.quitadaEm ? 0 : saldo)}</Texto>
        <Texto tipo="apoio" centro>{NOMES_TIPO[d.tipo]} · {percentual(d.jurosMes)} ao mês · parcela {valor.cheio(d.parcelaMinima)}</Texto>
        {!d.quitadaEm && r && (
          <Texto centro>
            {r.quitadaEm
              ? `No plano de hoje, acaba em ${mesFalado(r.quitadaEm, hoje).toLowerCase()}, com ${valor.cheio(r.juros!)} de juros até lá.`
              : 'Com o orçamento de hoje, os juros consomem o pagamento e ela não acaba. Aumentar a parcela ou o extra muda isso.'}
          </Texto>
        )}
        {d.quitadaEm && <Texto centro>Quitada em {mesFalado(d.quitadaEm, hoje).toLowerCase()}. Uma a menos!</Texto>}
      </Cartao>

      {!d.quitadaEm && !conta && (
        <Cartao>
          <Texto tipo="secao" titulo>Atualizar o saldo</Texto>
          {antigo && <Texto tom="amarelo">Este saldo é de {dataCurta(d.saldoEm)}. Vale conferir no app do banco.</Texto>}
          <CampoValor rotulo="Quanto falta hoje" valor={novoSaldo ?? saldo} onChange={setNovoSaldo} dica="O valor que o banco mostra para quitar, depois do pagamento deste mês." />
          <Botao titulo="Salvar saldo" desligado={novoSaldo === null}
            onPress={() => { void salvar({ saldoDevedor: novoSaldo ?? saldo, saldoEm: visao.hoje }, 'Saldo atualizado.').then((ok) => ok && setNovoSaldo(null)); }} />
        </Cartao>
      )}

      {serie && <Botao tipo="suave" titulo={`Ver as parcelas de ${serie.descricao}`} onPress={() => router.push(`/serie/${serie.id}`)} />}
      <Botao tipo="suave" titulo="Ver plano de quitação" onPress={() => router.push('/plano')} />
      {d.quitadaEm
        ? <Botao tipo="texto" titulo="Ainda não quitei" onPress={() => void salvar({ quitadaEm: null }, 'Dívida de volta no plano.')} />
        : <Botao tipo="texto" titulo="Marcar como quitada" onPress={() => void salvar({ quitadaEm: visao.hoje, saldoDevedor: 0, saldoEm: visao.hoje }, `${d.nome} quitada. Que alívio!`)} />}
      {excluindo ? (
        <Cartao tom="vermelhoSuave">
          <Texto>Excluir {d.nome} do plano? As parcelas nas contas a pagar continuam lá.</Texto>
          <Botao tipo="perigo" titulo="Excluir" onPress={() => { void salvar({ excluido: true }, 'Dívida excluída.').then((ok) => ok && fechar()); }} />
          <Botao tipo="texto" titulo="Manter" onPress={() => setExcluindo(false)} />
        </Cartao>
      ) : <Botao tipo="texto" icone={Trash2} titulo="Excluir do plano" onPress={() => setExcluindo(true)} />}
    </>
  );
}

function Formulario({ d, serieId, pronto }: { d?: Divida; serieId?: string | undefined; pronto?: () => void }) {
  const visao = useVisao();
  const valor = useValor();
  const gravar = useGravar();
  const sugerida = serieId ? parcelamentosSemDivida(visao).find((s) => s.serie.id === serieId) : undefined;
  const [base] = useState<Divida>(() => d ?? {
    ...novaDivida(visao.hoje),
    ...(sugerida ? {
      nome: sugerida.serie.descricao, serieId: sugerida.serie.id, parcelaMinima: sugerida.serie.valor,
      saldoDevedor: saldoPelasParcelas(sugerida.serie.valor, sugerida.faltam, 0),
    } : {}),
  });
  const [nome, setNome] = useState(base.nome);
  const [tipo, setTipo] = useState<TipoDivida>(base.tipo);
  const [saldo, setSaldo] = useState(base.saldoDevedor);
  const [juros, setJuros] = useState(base.jurosMes ? percentual(base.jurosMes).replace('%', '') : '');
  const [parcela, setParcela] = useState(base.parcelaMinima);
  const contas = visao.contas.filter((c) => c.conta.tipo !== 'reserva');
  const [contaId, setContaId] = useState(base.contaId ?? (tipo === 'chequeEspecial' ? contas[0]?.conta.id ?? null : null));
  const [erros, setErros] = useState(false);
  const taxa = juros.trim() === '' ? 0 : lerPercentual(juros);
  const cheque = tipo === 'chequeEspecial';
  const ok = nome.trim() !== '' && taxa !== null && taxa <= 5000 && (!cheque || contaId !== null);

  const salvar = async () => {
    if (!ok) { setErros(true); return; }
    const divida: Divida = {
      ...base, nome: nome.trim(), tipo, jurosMes: taxa!, parcelaMinima: parcela, contaId: cheque ? contaId : null,
      ...(cheque ? {} : saldo !== base.saldoDevedor || !d ? { saldoDevedor: saldo, saldoEm: visao.hoje } : {}),
    };
    if (!(await gravar([alterar('dividas', divida)], d ? 'Dívida salva.' : `${divida.nome} no plano.`))) return;
    if (pronto) pronto();
    else router.replace(`/divida/${divida.id}`);
  };

  return (
    <>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={80} placeholder="Empréstimo Sicoob, cheque especial…"
        erro={erros && !nome.trim() ? 'Dê um nome à dívida.' : null} />
      <Opcoes rotulo="Tipo" valor={tipo} onChange={(t) => { setTipo(t); if (t === 'chequeEspecial' && !contaId) setContaId(contas[0]?.conta.id ?? null); }}
        opcoes={(Object.keys(NOMES_TIPO) as TipoDivida[]).map((t) => ({ valor: t, titulo: NOMES_TIPO[t] }))} />
      {cheque ? (
        <View style={{ gap: 6 }}>
          <Texto tipo="forte">Conta do cheque especial</Texto>
          {contas.length ? (
            <Opcoes rotulo="Conta do cheque especial" valor={contaId} onChange={setContaId} opcoes={contas.map((c) => ({ valor: c.conta.id, titulo: c.conta.nome }))} />
          ) : <Texto tom="vermelho">Cadastre a conta em Mais › Contas e saldos.</Texto>}
          <Texto tipo="apoio">O saldo devedor acompanha o saldo negativo da conta; não precisa digitar.</Texto>
        </View>
      ) : (
        <CampoValor rotulo="Quanto falta" valor={saldo} onChange={setSaldo} dica="O valor para quitar hoje, no app do banco, depois do pagamento deste mês." />
      )}
      <Campo rotulo="Juros ao mês (%)" value={juros} onChangeText={setJuros} inputMode="decimal" placeholder="2,99"
        dica="Está no contrato ou no app do banco como “taxa de juros a.m.”. Sem juros, deixe em branco."
        erro={erros && (taxa === null || taxa > 5000) ? 'Escreva como 2,99 (de 0 a 50).' : null} />
      <CampoValor rotulo={cheque ? 'Quanto você paga por mês (pode ser zero)' : 'Parcela mínima por mês'} valor={parcela} onChange={setParcela} />
      {sugerida && taxa !== null && taxa > 0 && (
        <Botao tipo="suave" titulo={`Estimar o saldo pelas ${sugerida.faltam} parcelas: ${valor.cheio(saldoPelasParcelas(parcela, sugerida.faltam, taxa))}`}
          onPress={() => setSaldo(saldoPelasParcelas(parcela, sugerida.faltam, taxa))} />
      )}
      {sugerida && <Texto tipo="apoio">As {sugerida.faltam} parcelas continuam nas contas a pagar; aqui elas só entram no plano.</Texto>}
      <Botao titulo={d ? 'Salvar' : 'Colocar no plano'} onPress={() => void salvar()} />
    </>
  );
}
