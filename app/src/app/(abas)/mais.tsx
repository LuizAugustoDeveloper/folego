import { router, type Href } from 'expo-router';
import { ChevronRight, CloudCheck, CloudOff, CreditCard, FileSpreadsheet, Landmark, ListOrdered, LockKeyhole, LogOut, Palette, SlidersHorizontal, Tags, Users, type LucideIcon } from '../../ui/icones';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { loja, useEstado, useFolego } from '../../contexto';
import { Botao, Cartao, Opcoes, Tela, Texto } from '../../ui/kit';
import { Conexao } from '../../ui/Navegacao';

const ITENS: { titulo: string; texto: string; icone: LucideIcon; rota: Href }[] = [
  { titulo: 'Cartões', texto: 'Compras, faturas e limite', icone: CreditCard, rota: '/cartoes' },
  { titulo: 'Dívidas', texto: 'Saldo, juros e plano de quitação', icone: ListOrdered, rota: '/dividas' },
  { titulo: 'Importar planilha', texto: 'Trazer suas contas do Excel', icone: FileSpreadsheet, rota: '/importar' },
  { titulo: 'Contas e saldos', texto: 'Banco, carteira e reserva', icone: Landmark, rota: '/contas' },
  { titulo: 'Cálculo do disponível', texto: 'Margem, aporte e receitas previstas', icone: SlidersHorizontal, rota: '/ajustes' },
  { titulo: 'Categorias', texto: 'Nome, ícone, cor e quais são essenciais', icone: Tags, rota: '/categorias' },
  { titulo: 'Clientes', texto: 'De onde vêm suas receitas', icone: Users, rota: '/clientes' },
  { titulo: 'Senha', texto: 'Trocar a senha de acesso', icone: LockKeyhole, rota: '/senha' },
];

export default function Mais() {
  const { cores, tema, mudarTema } = useFolego();
  const { conexao, pendentes, nome } = useEstado();
  const [perdas, setPerdas] = useState(0);
  const emDia = conexao === 'em-dia' && !pendentes;
  return (
    <Tela titulo="Mais">
      <Conexao />
      <Cartao style={{ gap: 0 }}>
        {ITENS.map((i) => (
          <Pressable key={i.titulo} role="link" onPress={() => router.push(i.rota)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
            <i.icone size={24} color={cores.marca} />
            <View style={{ flex: 1 }}>
              <Texto tipo="forte">{i.titulo}</Texto>
              <Texto tipo="apoio">{i.texto}</Texto>
            </View>
            <ChevronRight size={20} color={cores.apoio} />
          </Pressable>
        ))}
      </Cartao>
      <Cartao>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Palette size={22} color={cores.marca} />
          <Texto tipo="forte">Aparência</Texto>
        </View>
        <Opcoes rotulo="Aparência" valor={tema} onChange={mudarTema}
          opcoes={[{ valor: 'sistema', titulo: 'Igual ao aparelho' }, { valor: 'claro', titulo: 'Clara' }, { valor: 'escuro', titulo: 'Escura' }]} />
      </Cartao>
      <Cartao>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {emDia ? <CloudCheck size={22} color={cores.verde} /> : <CloudOff size={22} color={cores.amarelo} />}
          <Texto style={{ flex: 1 }}>
            {emDia ? 'Tudo salvo no servidor' : pendentes ? `${pendentes} ${pendentes === 1 ? 'alteração espera' : 'alterações esperam'} envio` : 'Sem conexão com o servidor'}
          </Texto>
        </View>
        {!emDia && <Botao tipo="suave" titulo="Sincronizar agora" ocupado={conexao === 'enviando'} onPress={() => void loja.sincronizar()} />}
      </Cartao>
      {perdas > 0 ? (
        <Cartao tom="vermelhoSuave">
          <Texto tipo="forte">{perdas === 1 ? 'Uma alteração ainda não subiu.' : `${perdas} alterações ainda não subiram.`}</Texto>
          <Texto>Se você sair agora, elas se perdem.</Texto>
          <Botao titulo="Ficar" onPress={() => setPerdas(0)} />
          <Botao tipo="perigo" titulo="Sair e perder" onPress={() => void loja.sair(true)} />
        </Cartao>
      ) : (
        <Botao tipo="texto" icone={LogOut} titulo={`Sair da conta de ${nome.split(' ')[0]}`} onPress={() => void loja.sair().then(setPerdas)} />
      )}
    </Tela>
  );
}
