import { router } from 'expo-router';
import { useState } from 'react';
import { useEstado, useGravar, useVisao } from '../contexto';
import { novoId } from '../dominio/ids';
import { gravar as alterar } from '../dominio/tipos';
import { Botao, Campo, CampoValor, Interruptor, Tela, Texto } from '../ui/kit';

export default function PrimeirosPassos() {
  const { nome } = useEstado();
  const { hoje, config } = useVisao();
  const gravar = useGravar();
  const [conta, setConta] = useState('');
  const [saldo, setSaldo] = useState(0);
  const [negativo, setNegativo] = useState(false);
  const [margem, setMargem] = useState(0);
  const comecar = async () => {
    const ok = await gravar([
      alterar('contas', {
        id: novoId(), excluido: false, nome: conta.trim(), tipo: 'corrente', saldoInicial: negativo ? -saldo : saldo, saldoInicialEm: hoje, limiteChequeEspecial: 0,
      }),
      alterar('configuracoes', { ...config, margemSeguranca: margem, primeirosPassosFeitos: true }),
    ]);
    if (ok) router.replace('/');
  };
  return (
    <Tela titulo={`Oi, ${nome.split(' ')[0]}`}>
      <Texto tom="apoio">Duas perguntas e o Fôlego já responde quanto dá para gastar.</Texto>
      <Campo rotulo="Qual conta você mais usa?" value={conta} onChangeText={setConta} placeholder="Inter, Sicoob, Itaú…" maxLength={80} />
      <CampoValor rotulo="Quanto tem nela agora?" valor={saldo} negativo={negativo} onChange={setSaldo} />
      <Interruptor titulo="Está negativo" dica="Usando o cheque especial" valor={negativo} onChange={setNegativo} />
      <CampoValor rotulo="Quanto você quer sempre ver sobrando?" valor={margem} onChange={setMargem} dica="É a sua margem de segurança. Pode ficar zero e mudar depois." />
      <Botao titulo="Começar" desligado={!conta.trim()} onPress={() => void comecar()} />
      <Texto tipo="apoio" centro>Tem suas contas numa planilha do Excel? Depois de começar, use Mais &gt; Importar planilha.</Texto>
    </Tela>
  );
}
