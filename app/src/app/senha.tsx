import { useState } from 'react';
import { api, useFolego } from '../contexto';
import { Botao, Campo, Tela, Texto, fechar } from '../ui/kit';

export default function Senha() {
  const { avisar } = useFolego();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const salvar = async () => {
    setOcupado(true);
    try {
      await api.trocarSenha(atual, nova);
      avisar('Senha trocada. Os outros aparelhos vão pedir para entrar de novo.');
      fechar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Tela titulo="Trocar senha" voltar>
      <Campo rotulo="Senha atual" value={atual} onChangeText={setAtual} secureTextEntry autoComplete="current-password" autoCapitalize="none" />
      <Campo rotulo="Senha nova" value={nova} onChangeText={setNova} secureTextEntry autoComplete="new-password" autoCapitalize="none" dica="Pelo menos 10 caracteres, com letras e números." />
      {erro && <Texto tom="vermelho">{erro}</Texto>}
      <Botao titulo="Trocar senha" ocupado={ocupado} desligado={!atual || !nova} onPress={() => void salvar()} />
    </Tela>
  );
}
