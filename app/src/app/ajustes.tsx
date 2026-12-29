import { useState } from 'react';
import { useGravar, useVisao } from '../contexto';
import { gravar as alterar } from '../dominio/tipos';
import { Botao, CampoValor, Interruptor, Tela, fechar } from '../ui/kit';

export default function Ajustes() {
  const { config } = useVisao();
  const gravar = useGravar();
  const [c, setC] = useState(config);
  const salvar = async () => { if (await gravar([alterar('configuracoes', c)], 'Ajustes salvos.', [alterar('configuracoes', config)])) fechar(); };
  return (
    <Tela titulo="Cálculo do disponível" voltar>
      <CampoValor rotulo="Margem de segurança" valor={c.margemSeguranca} onChange={(margemSeguranca) => setC({ ...c, margemSeguranca })} dica="Um valor que você prefere sempre ver sobrando na conta." />
      <CampoValor rotulo="Guardar na reserva por mês" valor={c.aporteMensal} onChange={(aporteMensal) => setC({ ...c, aporteMensal })} dica="Sai do disponível até você guardar." />
      <CampoValor rotulo="Avisar quando ficar abaixo de, por dia" valor={c.alertaPorDia} onChange={(alertaPorDia) => setC({ ...c, alertaPorDia })} dica="Abaixo disso, o semáforo fica amarelo." />
      <Interruptor titulo="Contar receitas previstas" dica="Desligado, só entra o que o cliente confirmou." valor={c.incluirPrevistas} onChange={(incluirPrevistas) => setC({ ...c, incluirPrevistas })} />
      <Botao titulo="Salvar" onPress={() => void salvar()} />
    </Tela>
  );
}
