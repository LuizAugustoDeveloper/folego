import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useGravar, useValor, useVisao } from '../contexto';
import { novoId } from '../dominio/ids';
import { gravar as alterar, type Conta, type TipoConta } from '../dominio/tipos';
import { Botao, Campo, CampoValor, Cartao, Interruptor, Opcoes, Tela, Texto } from '../ui/kit';

const TIPO: Record<TipoConta, string> = { corrente: 'Conta do banco', carteira: 'Dinheiro na carteira', reserva: 'Reserva' };

export default function Contas() {
  const { tipo } = useLocalSearchParams<{ tipo?: string }>();
  const visao = useVisao();
  const valor = useValor();
  const [editando, setEditando] = useState<Conta | 'nova' | null>(tipo === 'reserva' ? 'nova' : null);
  if (editando)
    return <Formulario key={editando === 'nova' ? 'nova' : editando.id} conta={editando === 'nova' ? null : editando} tipoInicial={tipo === 'reserva' ? 'reserva' : 'corrente'} pronto={() => setEditando(null)} />;
  return (
    <Tela titulo="Contas e saldos" voltar>
      {visao.contas.map(({ conta, saldo }) => (
        <Pressable key={conta.id} role="button" aria-label={`Editar ${conta.nome}`} onPress={() => setEditando(conta)}>
          <Cartao style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Texto tipo="forte">{conta.nome}</Texto>
              <Texto tipo="apoio">{TIPO[conta.tipo]}</Texto>
            </View>
            <Texto tipo="secao" tom={saldo < 0 ? 'vermelho' : 'texto'}>{valor.cheio(saldo)}</Texto>
          </Cartao>
        </Pressable>
      ))}
      <Botao titulo="Nova conta" onPress={() => setEditando('nova')} />
      {visao.contas.length > 0 && <Botao tipo="suave" titulo="Conferir saldo" onPress={() => router.push('/conferir')} />}
    </Tela>
  );
}

function Formulario({ conta, tipoInicial, pronto }: { conta: Conta | null; tipoInicial: TipoConta; pronto: () => void }) {
  const { hoje } = useVisao();
  const gravar = useGravar();
  const [nome, setNome] = useState(conta?.nome ?? (tipoInicial === 'reserva' ? 'Reserva' : ''));
  const [tipo, setTipo] = useState<TipoConta>(conta?.tipo ?? tipoInicial);
  const [saldo, setSaldo] = useState(0);
  const [negativo, setNegativo] = useState(false);
  const [limite, setLimite] = useState(conta?.limiteChequeEspecial ?? 0);
  const [confirmar, setConfirmar] = useState(false);
  const salvar = async () => {
    const c: Conta = {
      ...(conta ?? { id: novoId(), excluido: false, saldoInicial: negativo ? -saldo : saldo, saldoInicialEm: hoje }),
      nome: nome.trim(), tipo, limiteChequeEspecial: tipo === 'corrente' ? limite : 0,
    };
    if (await gravar([alterar('contas', c)], 'Conta salva.')) pronto();
  };
  return (
    <Tela titulo={conta ? 'Editar conta' : 'Nova conta'} voltar>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={80} placeholder="Inter, Sicoob, carteira…" />
      <Opcoes rotulo="Tipo" valor={tipo} onChange={setTipo} opcoes={(Object.keys(TIPO) as TipoConta[]).map((t) => ({ valor: t, titulo: TIPO[t] }))} />
      {!conta && (
        <>
          <CampoValor rotulo="Saldo agora" valor={saldo} negativo={negativo} onChange={setSaldo} />
          {tipo === 'corrente' && <Interruptor titulo="Está negativo" dica="Usando o cheque especial" valor={negativo} onChange={setNegativo} />}
        </>
      )}
      {tipo === 'corrente' && <CampoValor rotulo="Limite do cheque especial" valor={limite} onChange={setLimite} dica="Só para você lembrar. Ele nunca conta como dinheiro disponível." />}
      <Botao titulo="Salvar" desligado={!nome.trim()} onPress={() => void salvar()} />
      <Botao tipo="texto" titulo="Cancelar" onPress={pronto} />
      {conta && (confirmar ? (
        <Cartao tom="vermelhoSuave">
          <Texto>O saldo de {conta.nome} deixa de contar no disponível. As contas já pagas por ela continuam pagas.</Texto>
          <Botao tipo="perigo" titulo="Excluir conta" onPress={() => void gravar([alterar('contas', { ...conta, excluido: true })], 'Conta excluída.', [alterar('contas', conta)]).then((ok) => { if (ok) pronto(); })} />
        </Cartao>
      ) : <Botao tipo="texto" titulo="Excluir conta" onPress={() => setConfirmar(true)} />)}
    </Tela>
  );
}
