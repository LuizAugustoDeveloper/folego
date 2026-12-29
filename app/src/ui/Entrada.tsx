import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, loja } from '../contexto';
import { SemConexao } from '../dados/api';
import { escolheServidor, guardarServidor } from '../dados/plataforma';
import { Botao, Campo, Tela, Texto, fechar } from './kit';

/** Entrar, criar o acesso (o primeiro ou com convite) ou, com `deNovo`, retomar a sessão sem perder o que está no aparelho. */
export function Entrada({ deNovo }: { deNovo?: boolean }) {
  const [estado, setEstado] = useState<{ precisaCadastro: boolean; pedeCodigo: boolean; aceitaConvite?: boolean } | null>(null);
  const [convidado, setConvidado] = useState(false);
  const [servidor, setServidor] = useState(api.base);
  const [mudarServidor, setMudarServidor] = useState(false);
  const [f, setF] = useState({ nome: '', email: '', senha: '', codigo: '' });
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const verificar = async () => {
    try {
      setErro(null);
      setEstado(await api.estado());
    } catch {
      setEstado(null);
      setErro('Não consegui falar com o servidor.');
    }
  };
  useEffect(() => { void verificar(); }, []);
  const cadastro = !deNovo && (!!estado?.precisaCadastro || convidado);

  const enviar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      await loja.receber(cadastro ? await api.cadastrar(f) : await api.entrar(f.email, f.senha));
      if (deNovo) fechar();
    } catch (e) {
      setErro(e instanceof SemConexao ? 'Sem conexão com o servidor. Tente de novo em instantes.' : (e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Tela largura={420} {...(deNovo ? { titulo: 'Entrar de novo', voltar: true } : {})}>
      {!deNovo && (
        <View style={{ paddingVertical: 32, gap: 8 }}>
          <Texto tipo="numero" tom="marca" titulo>Fôlego</Texto>
          <Texto tom="apoio">{cadastro ? 'Crie seu acesso. Só você vê os seus dados.' : 'Suas contas, com calma.'}</Texto>
        </View>
      )}
      {cadastro && <Campo rotulo="Seu nome" value={f.nome} onChangeText={(nome) => setF({ ...f, nome })} autoComplete="name" />}
      <Campo rotulo="E-mail" value={f.email} onChangeText={(email) => setF({ ...f, email })} autoComplete="email" inputMode="email" autoCapitalize="none" />
      <Campo
        rotulo="Senha" value={f.senha} onChangeText={(senha) => setF({ ...f, senha })} secureTextEntry autoCapitalize="none"
        autoComplete={cadastro ? 'new-password' : 'current-password'} onSubmitEditing={() => void enviar()}
        {...(cadastro ? { dica: 'Pelo menos 10 caracteres, com letras e números.' } : {})}
      />
      {cadastro && estado?.pedeCodigo && <Campo rotulo="Código de convite" dica="Quem cuida deste Fôlego passa o código para você." value={f.codigo} onChangeText={(codigo) => setF({ ...f, codigo })} autoCapitalize="none" />}
      {erro && <View role="alert"><Texto tom="vermelho">{erro}</Texto></View>}
      <Botao titulo={cadastro ? 'Criar acesso' : 'Entrar'} ocupado={ocupado} desligado={!f.email || !f.senha} onPress={() => void enviar()} />
      {!deNovo && !estado?.precisaCadastro && estado?.aceitaConvite && (
        <Botao tipo="texto" titulo={convidado ? 'Já tenho acesso' : 'Tenho um convite'} onPress={() => { setErro(null); setConvidado(!convidado); }} />
      )}
      {escolheServidor && !deNovo && (mudarServidor ? (
        <>
          <Campo rotulo="Endereço do servidor" value={servidor} onChangeText={setServidor} autoCapitalize="none" inputMode="url" />
          <Botao tipo="suave" titulo="Usar este servidor" onPress={() => {
            api.base = servidor.trim().replace(/\/+$/, '');
            void guardarServidor(api.base).then(verificar);
          }} />
        </>
      ) : <Botao tipo="texto" titulo="Mudar servidor" onPress={() => setMudarServidor(true)} />)}
    </Tela>
  );
}
