import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFolego, useGravar, useVisao } from '../contexto';
import { novoId } from '../dominio/ids';
import { gravar as alterar, type Categoria } from '../dominio/tipos';
import { Botao, Campo, Cartao, ICONES, IconeCategoria, Interruptor, Tela, Texto, useCorCategoria } from '../ui/kit';
import { CORES_CATEGORIA } from '../ui/tema';

const NOME_ICONE: Record<string, string> = {
  casa: 'Casa', saude: 'Saúde', familia: 'Família', carro: 'Carro', banco: 'Banco', cartao: 'Cartão', filhos: 'Filhos', servicos: 'Serviços',
  lazer: 'Festa', outros: 'Outros', dinheiro: 'Dinheiro', compras: 'Compras', academia: 'Academia', estudo: 'Estudo', pet: 'Pet', viagem: 'Viagem', comida: 'Comida',
};

export default function Categorias() {
  const { categorias } = useVisao();
  const { cores } = useFolego();
  const [editando, setEditando] = useState<Categoria | null>(null);
  if (editando) return <Formulario inicial={editando} pronto={() => setEditando(null)} />;
  return (
    <Tela titulo="Categorias" voltar>
      <Cartao style={{ gap: 0 }}>
        {categorias.map((c) => (
          <Pressable key={c.id} role="button" aria-label={`Editar ${c.nome}`} onPress={() => setEditando(c)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 }}>
            <IconeCategoria icone={c.icone} cor={c.cor} />
            <Texto tipo="forte" style={{ flex: 1 }}>{c.nome}</Texto>
            {c.essencial && <View style={{ borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2, backgroundColor: cores.marcaSuave }}><Texto tipo="apoio" tom="marca">Essencial</Texto></View>}
          </Pressable>
        ))}
      </Cartao>
      <Botao titulo="Nova categoria" onPress={() => setEditando({
        id: novoId(), excluido: false, nome: '', icone: 'outros', cor: 'petroleo', essencial: false, arquivada: false,
        ordem: Math.max(0, ...categorias.map((c) => c.ordem)) + 1,
      })} />
    </Tela>
  );
}

function Formulario({ inicial, pronto }: { inicial: Categoria; pronto: () => void }) {
  const { cores } = useFolego();
  const corDe = useCorCategoria();
  const gravar = useGravar();
  const [c, setC] = useState(inicial);
  const salvar = async (x: Categoria, texto: string) => {
    if (await gravar([alterar('categorias', { ...x, nome: x.nome.trim() })], texto)) pronto();
  };
  return (
    <Tela titulo={inicial.nome || 'Nova categoria'} voltar>
      <Campo rotulo="Nome" value={c.nome} onChangeText={(nome) => setC({ ...c, nome })} maxLength={60} />
      <Interruptor titulo="Essencial" dica="Entra na conta da sua reserva de emergência" valor={c.essencial} onChange={(essencial) => setC({ ...c, essencial })} />
      <Texto tipo="forte">Ícone</Texto>
      <View role="radiogroup" aria-label="Ícone" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {Object.keys(ICONES).map((i) => (
          <Pressable key={i} role="radio" aria-checked={c.icone === i} aria-label={NOME_ICONE[i] ?? i} onPress={() => setC({ ...c, icone: i })}
            style={{ borderRadius: 28, padding: 3, borderWidth: 2, borderColor: c.icone === i ? cores.marca : 'transparent' }}>
            <IconeCategoria icone={i} cor={c.cor} />
          </Pressable>
        ))}
      </View>
      <Texto tipo="forte">Cor</Texto>
      <View role="radiogroup" aria-label="Cor" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {Object.keys(CORES_CATEGORIA).map((cor) => (
          <Pressable key={cor} role="radio" aria-checked={c.cor === cor} aria-label={cor} onPress={() => setC({ ...c, cor })}
            style={{ borderRadius: 24, padding: 3, borderWidth: 2, borderColor: c.cor === cor ? cores.marca : 'transparent' }}>
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: corDe(cor) }} />
          </Pressable>
        ))}
      </View>
      <Botao titulo="Salvar" desligado={!c.nome.trim()} onPress={() => void salvar(c, 'Categoria salva.')} />
      <Botao tipo="texto" titulo="Cancelar" onPress={pronto} />
      {inicial.nome !== '' && <Botao tipo="texto" titulo="Arquivar" onPress={() => void salvar({ ...inicial, arquivada: true }, 'Arquivada. Os lançamentos antigos continuam com ela.')} />}
    </Tela>
  );
}
