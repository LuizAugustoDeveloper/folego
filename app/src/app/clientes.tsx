import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useGravar, useValor, useVisao } from '../contexto';
import { novoId } from '../dominio/ids';
import { gravar as alterar, type Fonte } from '../dominio/tipos';
import { Botao, Campo, Cartao, Interruptor, Tela, Texto, Vazio } from '../ui/kit';

export default function Clientes() {
  const { fontes, lancamentos } = useVisao();
  const valor = useValor();
  const [editando, setEditando] = useState<Fonte | null>(null);
  if (editando) return <Formulario inicial={editando} pronto={() => setEditando(null)} />;
  const atrasado = (id: string) => lancamentos.filter((v) => v.l.fonteId === id && v.situacao === 'atrasado').reduce((s, v) => s + v.restante, 0);
  return (
    <Tela titulo="Clientes" voltar>
      {fontes.length === 0 && <Vazio titulo="Nenhum cliente ainda" texto="Você também pode criar um ao lançar uma receita." />}
      {fontes.map((f) => (
        <Pressable key={f.id} role="button" aria-label={`Editar ${f.nome}`} onPress={() => setEditando(f)}>
          <Cartao style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Texto tipo="forte">{f.nome}</Texto>
              {f.principal && <Texto tipo="apoio">Cliente principal</Texto>}
            </View>
            {atrasado(f.id) > 0 && <Texto tipo="apoio" tom="vermelho">Atrasado: {valor.cheio(atrasado(f.id))}</Texto>}
          </Cartao>
        </Pressable>
      ))}
      <Botao titulo="Novo cliente" onPress={() => setEditando({ id: novoId(), excluido: false, nome: '', principal: false, observacao: null })} />
    </Tela>
  );
}

function Formulario({ inicial, pronto }: { inicial: Fonte; pronto: () => void }) {
  const gravar = useGravar();
  const [f, setF] = useState(inicial);
  const salvar = async (x: Fonte, texto: string, volta?: Fonte) => {
    if (await gravar([alterar('fontes', x)], texto, volta && [alterar('fontes', volta)])) pronto();
  };
  return (
    <Tela titulo={inicial.nome || 'Novo cliente'} voltar>
      <Campo rotulo="Nome" value={f.nome} onChangeText={(nome) => setF({ ...f, nome })} maxLength={120} />
      <Interruptor titulo="É o cliente principal" valor={f.principal} onChange={(principal) => setF({ ...f, principal })} />
      <Campo rotulo="Observação (opcional)" value={f.observacao ?? ''} onChangeText={(t) => setF({ ...f, observacao: t || null })} maxLength={500} multiline />
      <Botao titulo="Salvar" desligado={!f.nome.trim()} onPress={() => void salvar({ ...f, nome: f.nome.trim() }, 'Cliente salvo.')} />
      <Botao tipo="texto" titulo="Cancelar" onPress={pronto} />
      {inicial.nome !== '' && <Botao tipo="texto" titulo="Excluir" onPress={() => void salvar({ ...inicial, excluido: true }, 'Cliente excluído.', inicial)} />}
    </Tela>
  );
}
