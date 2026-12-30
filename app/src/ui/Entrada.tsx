import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, loja } from '../contexto';
import { SemConexao } from '../dados/api';
import { escolheServidor, guardarServidor } from '../dados/plataforma';
import { Botao, Campo, Tela, Texto, fechar } from './kit';

/** Entrar, criar o acesso (o primeiro ou com convite) ou, com `deNovo`, retomar a sessão sem perder o que está no aparelho. */
export function Entrada({ deNovo }: { deNovo?: boolean }) {
  const [estado, setEstado] = useState<{ precisaCadastro: boolean; pedeCodigo: boolean; aceitaConvite?: boolean; recuperaSenha?: boolean } | null>(null);
  const [modo, setModo] = useState<'entrar' | 'convite' | 'pedirCodigo' | 'novaSenha'>('entrar');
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
  const cadastro = !deNovo && (!!estado?.precisaCadastro || modo === 'convite');
  const pedindo = !cadastro && modo === 'pedirCodigo';
  const novaSenha = !cadastro && modo === 'novaSenha';
  const irPara = (m: typeof modo) => { setErro(null); setF({ ...f, senha: '', codigo: '' }); setModo(m); };

  const enviar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      if (pedindo) {
        await api.pedirCodigo(f.email);
        irPara('novaSenha');
        return;
      }
      await loja.receber(cadastro ? await api.cadastrar(f) : novaSenha ? await api.redefinirSenha(f) : await api.entrar(f.email, f.senha));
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
      {pedindo && <Texto tipo="apoio">Mandamos um código para o seu e-mail, e com ele você cria uma senha nova.</Texto>}
      {novaSenha && (
        <>
          <Texto tipo="apoio">Se este e-mail tiver acesso, o código chega em instantes. Vale olhar também a caixa de spam.</Texto>
          <Campo rotulo="Código do e-mail" value={f.codigo} onChangeText={(codigo) => setF({ ...f, codigo })} autoComplete="one-time-code" inputMode="numeric" />
        </>
      )}
      {!pedindo && <Campo
        rotulo={novaSenha ? 'Senha nova' : 'Senha'} value={f.senha} onChangeText={(senha) => setF({ ...f, senha })} secureTextEntry autoCapitalize="none"
        autoComplete={cadastro || novaSenha ? 'new-password' : 'current-password'} onSubmitEditing={() => void enviar()}
        {...(cadastro || novaSenha ? { dica: 'Pelo menos 10 caracteres, com letras e números.' } : {})}
      />}
      {cadastro && estado?.pedeCodigo && <Campo rotulo="Código de convite" dica="Quem cuida deste Fôlego passa o código para você." value={f.codigo} onChangeText={(codigo) => setF({ ...f, codigo })} autoCapitalize="none" />}
      {erro && <View role="alert"><Texto tom="vermelho">{erro}</Texto></View>}
      <Botao titulo={cadastro ? 'Criar acesso' : pedindo ? 'Enviar código' : novaSenha ? 'Salvar e entrar' : 'Entrar'} ocupado={ocupado} desligado={!f.email || (!pedindo && !f.senha) || (novaSenha && !f.codigo)} onPress={() => void enviar()} />
      {modo === 'entrar' && !estado?.precisaCadastro && estado?.recuperaSenha && <Botao tipo="texto" titulo="Esqueci minha senha" onPress={() => irPara('pedirCodigo')} />}
      {modo === 'entrar' && !deNovo && !estado?.precisaCadastro && estado?.aceitaConvite && <Botao tipo="texto" titulo="Tenho um convite" onPress={() => irPara('convite')} />}
      {novaSenha && <Botao tipo="texto" titulo="Pedir outro código" onPress={() => irPara('pedirCodigo')} />}
      {modo !== 'entrar' && <Botao tipo="texto" titulo={cadastro ? 'Já tenho acesso' : 'Voltar para entrar'} onPress={() => irPara('entrar')} />}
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
