import { useState } from 'react';
import { View } from 'react-native';
import { useGravar, useValor, useVisao } from '../contexto';
import { ajustarSaldo, registrarPagamento } from '../dominio/acoes';
import { contaPadrao } from '../dominio/consultas';
import { somarDias } from '../dominio/datas';
import { reais } from '../dominio/dinheiro';
import { Botao, Caixinha, CampoValor, Cartao, Interruptor, Opcoes, Tela, Texto, Vazio, fechar } from '../ui/kit';
import { tituloDe } from '../ui/Linha';

/**
 * Iguala o saldo do app ao do banco. Antes de lançar a diferença, pergunta quais contas recentes já
 * foram pagas ou recebidas: senão elas seriam descontadas duas vezes, aqui e quando marcadas depois.
 */
export default function Conferir() {
  const visao = useVisao();
  const valor = useValor();
  const gravar = useGravar();
  const [contaId, setContaId] = useState(contaPadrao(visao)?.id ?? null);
  const alvo = visao.contas.find((c) => c.conta.id === contaId);
  const [real, setReal] = useState(Math.abs(alvo?.saldo ?? 0));
  const [negativo, setNegativo] = useState((alvo?.saldo ?? 0) < 0);
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  if (!alvo) return <Tela titulo="Conferir saldo" voltar><Vazio titulo="Falta uma conta" texto="Cadastre em Mais > Contas e saldos." /></Tela>;

  const saldoReal = negativo ? -real : real;
  const recentes = visao.lancamentos.filter((v) => v.restante > 0 && v.l.vencimento <= somarDias(visao.hoje, 2));
  const escolhidos = recentes.filter((v) => marcados.has(v.l.id));
  const comMarcados = escolhidos.reduce((s, v) => s + (v.l.natureza === 'pagar' ? -v.restante : v.restante), alvo.saldo);
  const diferenca = saldoReal - comMarcados;

  const salvar = async () => {
    const a = [
      ...escolhidos.flatMap((v) => registrarPagamento(v, { contaId: alvo.conta.id, valor: v.restante, data: visao.hoje, quitar: false }).alteracoes),
      ...ajustarSaldo(alvo.conta.id, comMarcados, saldoReal, visao.hoje),
    ];
    if (await gravar(a, 'Saldo conferido.')) fechar();
  };
  return (
    <Tela titulo="Conferir saldo" voltar>
      {visao.contas.length > 1 && (
        <Opcoes rotulo="Conta" valor={contaId} opcoes={visao.contas.map((c) => ({ valor: c.conta.id, titulo: c.conta.nome }))}
          onChange={(id) => {
            const s = visao.contas.find((c) => c.conta.id === id)!.saldo;
            setContaId(id); setReal(Math.abs(s)); setNegativo(s < 0); setMarcados(new Set());
          }} />
      )}
      <CampoValor grande autoFocus rotulo="Quanto o banco mostra agora" valor={real} negativo={negativo} onChange={setReal} dica={`Aqui está ${valor.cheio(alvo.saldo)}`} />
      <Interruptor titulo="Está negativo" dica="Usando o cheque especial" valor={negativo} onChange={setNegativo} />
      {recentes.length > 0 && alvo.conta.tipo !== 'reserva' && saldoReal !== alvo.saldo && (
        <Cartao>
          <Texto tipo="secao">Alguma destas já aconteceu?</Texto>
          <Texto tipo="apoio">Marque para não descontar duas vezes.</Texto>
          <View>
            {recentes.map((v) => (
              <Caixinha key={v.l.id} titulo={tituloDe(v)} detalhe={valor.cheio(v.l.natureza === 'pagar' ? -v.restante : v.restante, true)} valor={marcados.has(v.l.id)}
                onChange={(ligar) => { const m = new Set(marcados); if (ligar) m.add(v.l.id); else m.delete(v.l.id); setMarcados(m); }} />
            ))}
          </View>
        </Cartao>
      )}
      <Texto centro tom="apoio">
        {diferenca === 0 ? 'Bateu certinho.' : diferenca < 0 ? `Vou lançar ${reais(-diferenca)} como gastos do dia a dia.` : `Vou lançar ${reais(diferenca)} como entrada não identificada.`}
      </Texto>
      <Botao titulo={diferenca === 0 && !escolhidos.length ? 'Está certo' : 'Salvar'} onPress={() => void salvar()} />
    </Tela>
  );
}
